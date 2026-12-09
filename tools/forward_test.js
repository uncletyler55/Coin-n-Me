// Forward test: pre-registered rules, a prediction written for every new 15-minute slot before its outcome exists,
// scored only after the slot closes. Run by run_loop.sh about 20 s after each boundary (after engine.js).
//
// Trade (executable): the prediction for slot S is written ~S+20 s from data up to the close of minute S-1,
// entered at the open of minute S+1 and exited at the close of minute S+15 (return R). Net = pos*R - c.
// Portfolio: 1/3 of capital per coin; a coin with no position earns 0.
// J = mean portfolio net per slot (bps). 95% CI: circular block bootstrap, 32-slot (8 h) blocks.
// The protocol (rules, dates, costs, success rule) is in data/forward/protocol.json and is never rewritten.
// Files: data/forward/predictions.csv (append-only, committed each slot), data/forward/summary.json.
'use strict';
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..'), DIR = path.join(ROOT, 'data', 'forward');
const PROTO = path.join(DIR, 'protocol.json'), PRED = path.join(DIR, 'predictions.csv'), SUM = path.join(DIR, 'summary.json');
const PIDS = { BTC: 'BTC-USD', ETH: 'ETH-USD', SOL: 'SOL-USD' }, COINS = Object.keys(PIDS);
// Watch-only coins (added 2026-12-08): recorded and scored in addendum 16, never part of the frozen rules or addenda 1-15.
const PIDS_W = { XRP: 'XRP-USD', HYPE: 'HYPE-USD' }, WATCH = Object.keys(PIDS_W), PID_ALL = { ...PIDS, ...PIDS_W };
const LS = [3, 5, 10], TS = [30, 55, 90], TAUS = [0.001, 0.0025, 0.004];
const GRID = LS.flatMap(L => TS.flatMap(T => TAUS.map(tau => ({ L, T, tau }))));
const MIN = 60000, SLOT = 15 * MIN, DAY = 86400e3;
fs.mkdirSync(DIR, { recursive: true });

/* ---------- protocol: written once, then frozen ---------- */
function protocol() {
  if (fs.existsSync(PROTO)) return JSON.parse(fs.readFileSync(PROTO, 'utf8'));
  const start = Math.ceil((Date.now() + 2 * MIN) / SLOT) * SLOT;
  const p = {
    registered_utc: new Date().toISOString(), start_utc: new Date(start).toISOString(), end_utc: new Date(start + 30 * DAY).toISOString(),
    trade: 'enter open of minute S+1, exit close of minute S+15; signals use minutes up to S-1 only; prediction written at about S+20 s',
    portfolio: '1/3 capital per coin (BTC, ETH, SOL); a coin with no position earns 0',
    costs_bps_round_trip: [12.5, 15, 17.5],
    rules: {
      'Walk-forward pick': 'each UTC day, choose among the 27 pullback-in-trend settings (L in 3,5,10 min; T in 30,55,90 min; tau 0.10/0.25/0.40%) or cash, maximizing J at 12.5 bps on every earlier slot whose exit is known (all recorded 1-minute history); fixed for that day',
      'Trend 5/55 tau 0.25%': 'position = sign(g) if |g| >= 0.25% and the 5-min pullback points the other way, else cash; g = C(S-6)/O(S-60) - 1',
      'Trend 10/30 tau 0.40%': 'same rule with L=10, T=30, tau=0.40% (best on the Oct-Nov data in hindsight)',
      'Fade last 5 min': 'position = -sign(C(S-1)/O(S-5) - 1) every slot',
      'App official call': "the dashboard's locked official LONG/SHORT for the slot (engine state), every slot",
      'Cash': 'no position'
    },
    primary: 'Walk-forward pick at 12.5 bps',
    success_rule: 'at end_utc, a rule counts as working only if the lower end of its 95% CI for net bps per portfolio slot at 12.5 bps is above 0. Interim numbers are informational; nothing is stopped or changed early.'
  };
  fs.writeFileSync(PROTO, JSON.stringify(p, null, 1));
  return p;
}

/* ---------- candles ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
function loadLocal() {   // all recorded 1-minute candles: minute -> [open, close]
  const out = {}; for (const c of [...COINS, ...WATCH]) out[c] = new Map();
  for (const sub of ['archive_1m', 'candles_1m']) {
    const d = path.join(ROOT, 'data', sub); if (!fs.existsSync(d)) continue;
    for (const f of fs.readdirSync(d).sort()) { const c = f.split('_')[0]; if (!out[c] || !f.endsWith('.csv')) continue;
      const lines = fs.readFileSync(path.join(d, f), 'utf8').split('\n'), h = lines[0].split(','), io = h.indexOf('open'), ic = h.indexOf('close'), iv = h.indexOf('volume'), ih = h.indexOf('high'), il = h.indexOf('low');
      for (const line of lines.slice(1)) { const x = line.split(','); if (x.length <= ic) continue;
        const t = Date.parse(x[0].slice(0, 19) + 'Z') / MIN; if (t) out[c].set(t, [+x[io], +x[ic], iv >= 0 ? +x[iv] : 0, ih >= 0 ? +x[ih] : Math.max(+x[io], +x[ic]), il >= 0 ? +x[il] : Math.min(+x[io], +x[ic])]); } } }
  return out;
}
async function fetchRecent(c, map, from) {   // newest candles from Coinbase (only closed minutes are kept)
  const now = Math.floor(Date.now() / MIN);
  for (let a = from; a < now; a += 300) { const b = Math.min(a + 300, now);
    for (let k = 0; k < 3; k++) { try { const r = await fetch(`https://api.coinbase.com/api/v3/brokerage/market/products/${PID_ALL[c]}/candles?start=${a * 60}&end=${b * 60}&granularity=ONE_MINUTE`);
      if (r.ok) { for (const x of (await r.json()).candles || []) { const t = +x.start / 60; if (t < now) map.set(t, [+x.open, +x.close, +x.volume, +x.high, +x.low]); } break; } } catch (e) {} await sleep(800); }
    await sleep(150); }
}

/* ---------- rules ---------- */
const ret = (m, a, b) => { const o = m.get(a), c = m.get(b); return o && c ? c[1] / o[0] - 1 : null; };
function trendPos(m, S, { L, T, tau }) {   // S in minutes
  const p = ret(m, S - L, S - 1), g = ret(m, S - L - T, S - L - 1);
  if (p == null || g == null || !g) return null;
  return Math.abs(g) >= tau && Math.sign(p) === -Math.sign(g) ? Math.sign(g) : 0;
}
const outcome = (m, S) => ret(m, S + 1, S + 15);
function choosePick(cd, dayStartMin, cost = 12.5) {   // walk-forward: validation = slots whose exit (S+16) is known by the day's start
  let best = { cfg: 'cash', J: 0 };
  const slots = new Set(); for (const c of COINS) for (const t of cd[c].keys()) if (t % 15 === 0 && t + 16 <= dayStartMin) slots.add(t);
  const S = [...slots]; if (!S.length) return best;
  for (const cfg of GRID) { let tot = 0, n = 0;
    for (const s of S) { let port = 0, any = false;
      for (const c of COINS) { const R = outcome(cd[c], s); if (R == null) continue; any = true; const p = trendPos(cd[c], s, cfg); if (p) port += p * R - cost / 1e4; }
      if (any) { tot += port / 3; n++; } }
    const J = n ? tot / n * 1e4 : -Infinity; if (J > best.J) best = { cfg, J };
  }
  return best;
}

/* ---------- predictions log ---------- */
const HEAD = 'slot_utc,slot_ms,coin,rule,position,made_utc,detail\n';
function readPred() { if (!fs.existsSync(PRED)) return []; return fs.readFileSync(PRED, 'utf8').trim().split('\n').slice(1).filter(Boolean).map(l => { const x = l.split(','); return { slot_utc: x[0], S: +x[1], coin: x[2], rule: x[3], pos: +x[4], made: x[5], detail: x.slice(6).join(',') }; }); }
function lockedCalls(S, list = COINS) { try { const s = JSON.parse(fs.readFileSync(path.join(ROOT, 'data', 'engine', 'state.json'), 'utf8')); const l = JSON.parse(s.cld_locks_v1 || '{}'); const o = {}; for (const c of list) { const x = (l[c] || {})[S]; if (x && x.side) o[c] = x.side === 'LONG' ? 1 : x.side === 'SHORT' ? -1 : 0; } return o; } catch (e) { return {}; } }

/* ---------- scoring ---------- */
function bootCI(x, block = 32, reps = 2000) {
  const n = x.length; if (n < 8) return [null, null]; const b = Math.min(block, Math.max(1, n >> 2)), nb = Math.ceil(n / b); let seed = 7;
  const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648; const ms = [];
  for (let r = 0; r < reps; r++) { let s = 0, k = 0; for (let j = 0; j < nb && k < n; j++) { const st = Math.floor(rnd() * n); for (let i = 0; i < b && k < n; i++, k++) s += x[(st + i) % n]; } ms.push(s / n); }
  ms.sort((a, b) => a - b); return [ms[Math.floor(0.025 * reps)], ms[Math.floor(0.975 * reps)]];
}


/* ---------- addendum 1: last-hour LONG (registered separately; the original protocol above is unchanged) ---------- */
const ADD1 = path.join(DIR, 'addendum_1_last_hour_long.json'), ADD1_RULE = 'Last-hour LONG (3-4 PM ET)';
function etParts(ms) { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', weekday: 'short', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(ms)).map(x => [x.type, x.value])); return { wd: p.weekday, h: +p.hour % 24, m: +p.minute }; }
function addendum1() {
  if (fs.existsSync(ADD1)) return JSON.parse(fs.readFileSync(ADD1, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-03-06T21:00:00.000Z',
    rule: 'Every weekday (Mon-Fri, US Eastern time), go LONG BTC, ETH and SOL at the 3:00 PM ET slot.',
    trade: 'prediction written ~3:00:20 PM ET, before 3:01; enter at the open of the 3:01 PM minute, exit at the close of the 4:00 PM minute (60-minute hold). 1/3 of capital per coin.',
    why: 'Last hour of the US stock session averaged +5.6 bps (Apr-Sep) and +11.2 bps (Oct-Dec) per coin-trade before fees, up 54-56% of the time; found by looking at both periods, so this test decides.',
    costs_bps_round_trip: [0, 4, 12.5],
    success_rule: 'at end_utc, counts as working only if the lower end of the 95% CI of the mean daily net return (average of the 3 coins, per weekday) is above 0 at the given fee. About 60 weekdays; nothing changes early.' };
  fs.writeFileSync(ADD1, JSON.stringify(a, null, 1)); return a;
}

/* ---------- addendum 2: volume-led calls (registered separately; 15-minute trades scored like the main rules) ---------- */
const ADD2 = path.join(DIR, 'addendum_2_volume.json'), ADD2_RULES = ['Volume: fade one-sided 15-min volume', 'Volume + price agree: fade'];
function addendum2() {
  if (fs.existsSync(ADD2)) return JSON.parse(fs.readFileSync(ADD2, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-01-06T01:45:00.000Z',
    rules: { [ADD2_RULES[0]]: 'dollar volume on up-closing minutes / (up + down) over minutes S-15..S-1: >= 60% -> SHORT, <= 40% -> LONG, else no call',
             [ADD2_RULES[1]]: 'fade the sign of (up-minute $ volume - down-minute $ volume) over S-15..S-1, only when the 15-min price move points the same way; else no call' },
    backtest: 'right 52.1% / 52.0% (first) and 52.2% / 52.6% (second) on Apr-Sep / Oct-Dec; about equal to the price fade',
    trade: 'same as the main forward test: enter open of S+1, exit close of S+15; 1/3 per coin; scored in the main table at 12.5/15/17.5 bps',
    success_rule: 'same as the main protocol, judged at end_utc' };
  fs.writeFileSync(ADD2, JSON.stringify(a, null, 1)); return a;
}
function volSides(m, S) { let up = 0, dn = 0, n = 0; for (let t = S - 15; t <= S - 1; t++) { const x = m.get(t); if (!x) continue; n++; const usd = (x[2] || 0) * x[1]; if (x[1] > x[0]) up += usd; else if (x[1] < x[0]) dn += usd; } return n >= 13 ? { up, dn } : null; }

/* ---------- addendum 3: "Stuck in a box" on 1-hour candles (Video 9), registered separately; trades with a stop and a target ---------- */
const ADD3 = path.join(DIR, 'addendum_3_box.json'), ADD3_RULE = 'Stuck in a box (1-hour)', BOX_FEE = 0.00125, BOX_MAX_MIN = 72 * 60;
function addendum3() {
  if (fs.existsSync(ADD3)) return JSON.parse(fs.readFileSync(ADD3, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-06-07T20:00:00.000Z',
    rule: 'At each UTC hour, for the hour that just closed: it breaks the lowest low (highest high) of the 24 hours before it but closes back inside, as a bullish (bearish) candle closing in the top (bottom) 30% of its range; and the 24-hour range (high-low)/close is at or below its median over the previous 30 days (a box). Then LONG (SHORT).',
    trade: 'prediction written ~20 s after the hour; enter at the open of the 2nd minute; stop 0.05% beyond the signal hour\'s wick; target the other side of the prior 24-hour range; checked minute by minute (stop counted first if both hit in the same minute); closed at market after 72 hours. Trades whose entry is not between stop and target are void.',
    backtest: '1-hour candles: Apr-Sep 174 trades, won 29.9%, +0.09R before fees, -0.12R after; Oct-Dec 34 trades, won 41.2%, +0.45R before, +0.24R after. Not significant.',
    fee_round_trip: '0.125%, counted in R (fee x entry / risk)',
    success_rule: 'at end_utc, counts as working only if the lower end of the 95% CI of the average R per trade after fees is above 0. Nothing changes early.' };
  fs.writeFileSync(ADD3, JSON.stringify(a, null, 1)); return a;
}
function hourBar(m, h0) { let o = null, hi = -Infinity, lo = Infinity, c = null, n = 0;
  for (let t = h0; t < h0 + 60; t++) { const x = m.get(t); if (!x) continue; if (o == null) o = x[0]; c = x[1]; hi = Math.max(hi, x[3]); lo = Math.min(lo, x[4]); n++; }
  return n >= 50 ? { o, h: hi, l: lo, c } : null; }
function boxSignal(m, H0) {   // H0 = first minute of the hour that just closed
  const bars = []; for (let i = 0; i <= 31 * 24 + 24; i++) bars.push(hourBar(m, H0 - 60 * i));
  const width = j => { let lo = Infinity, hi = -Infinity, k = 0; for (let i = j + 1; i <= j + 24; i++) { const b = bars[i]; if (!b) continue; k++; lo = Math.min(lo, b.l); hi = Math.max(hi, b.h); } return k >= 20 && bars[j] ? { lo, hi, w: (hi - lo) / bars[j].c } : null; };
  const b = bars[0], cur = width(0); if (!b || !cur || !(b.h > b.l)) return null;
  const ws = []; for (let j = 1; j <= 720; j++) { const x = width(j); if (x) ws.push(x.w); } if (ws.length < 168) return null;
  ws.sort((a, c) => a - c); const med = ws[ws.length >> 1]; if (!(cur.w <= med)) return null;
  const rng = b.h - b.l;
  if (b.l < cur.lo && b.c > cur.lo && b.c > b.o && b.c - b.l >= 0.7 * rng) return { pos: 1, stop: b.l * 0.9995, target: cur.hi };
  if (b.h > cur.hi && b.c < cur.hi && b.c < b.o && b.h - b.c >= 0.7 * rng) return { pos: -1, stop: b.h * 1.0005, target: cur.lo };
  return null; }
function scoreBox(m, Smin, pos, stop, target, nowMin) {
  const ex = m.get(Smin + 1); if (!ex) return Smin + 2 <= nowMin ? { status: 'void' } : { status: 'open' }; const e = ex[0];
  if (!(pos === 1 ? stop < e && e < target : target < e && e < stop)) return { status: 'void' };
  const risk = Math.abs(e - stop), feeR = BOX_FEE * e / risk; let last = null;
  for (let t = Smin + 1; t <= Math.min(nowMin - 1, Smin + BOX_MAX_MIN); t++) { const x = m.get(t); if (!x) continue; last = x;
    const hs = pos === 1 ? x[4] <= stop : x[3] >= stop, ht = pos === 1 ? x[3] >= target : x[4] <= target;
    if (hs) return { status: 'closed', R: -1, feeR, how: 'stop' }; if (ht) return { status: 'closed', R: Math.abs(target - e) / risk, feeR, how: 'target' }; }
  if (nowMin - 1 >= Smin + BOX_MAX_MIN && last) return { status: 'closed', R: pos * (last[1] - e) / risk, feeR, how: '72h' };
  return { status: 'open' }; }

/* ---------- addendum 4: key moments only (registered separately). Key swing = the 30-min move before the slot is >= 2 sd of
   30-min moves at slot starts over the previous 7 days; call = fade it. Scored per trade at a 15-minute and a 4-hour hold. ---------- */
const ADD4 = path.join(DIR, 'addendum_4_key_moments.json'), ADD4_RULE = 'Key moment';
function addendum4() {
  if (fs.existsSync(ADD4)) return JSON.parse(fs.readFileSync(ADD4, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-03-07T05:00:00.000Z',
    rule: 'At each 15-minute slot, per coin: if the 30-minute move before the slot (open of S-30 to close of S-1) is at least 2 sd of the same 30-minute moves measured at every slot start over the previous 7 days, call the opposite direction. No call otherwise.',
    trade: 'prediction written ~20 s after the slot starts; enter at the open of minute S+1; exit at the close of minute S+15 (15-minute hold) and, separately, S+240 (4-hour hold); 1 position per coin per key moment.',
    backtest: 'key-swing slots, Apr-Sep / Oct-Dec: 15-min hold right 53.7% / 52.5%, about -0.0 / +2.0 bps before fees; 4-hour hold right 53.9% / 56.1%, +4.8 / +8.2 bps before fees (-7.7 / -4.3 after 0.125%; +0.8 / +4.2 at 0.04%).',
    fees_bps_round_trip: [0, 4, 12.5],
    success_rule: 'at end_utc, for each hold, counts as working at a fee level only if the lower end of the 95% CI of the average net return per trade is above 0. Nothing changes early.' };
  fs.writeFileSync(ADD4, JSON.stringify(a, null, 1)); return a;
}
function keySignal(m, S) { const r30 = ret(m, S - 30, S - 1); if (r30 == null) return null; const xs = [];
  for (let k = 1; k <= 672; k++) { const v = ret(m, S - 15 * k - 30, S - 15 * k - 1); if (v != null) xs.push(v); }
  if (xs.length < 96) return null; const mu = xs.reduce((a, b) => a + b, 0) / xs.length, sd = Math.sqrt(xs.reduce((a, b) => a + (b - mu) ** 2, 0) / (xs.length - 1));
  const z = r30 / sd; return Math.abs(z) >= 2 ? { pos: z > 0 ? -1 : 1, z } : null; }

/* ---------- addendum 5: key moments split by the direction of the stretch (registered separately; uses addendum 4's calls, no new predictions).
   Hypothesis from Kalshi results Oct-Dec: fading a spike UP (call DOWN) is right more often than fading a DROP (call UP). ---------- */
const ADD5 = path.join(DIR, 'addendum_5_spike_vs_drop.json'), ADD5_RULE = 'Key moments: after a spike up vs after a drop';
function addendum5() {
  if (fs.existsSync(ADD5)) return JSON.parse(fs.readFileSync(ADD5, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-03-07T05:00:00.000Z',
    rule: "Take addendum 4's key-moment calls made at or after start_utc. Group A: the 30-min move before the slot was UP, so the call is DOWN. Group B: the move was DOWN, so the call is UP. Score each call on the 15-minute window's direction (open of minute S to close of minute S+14, as Coinbase Predictions settles). Reported for all key moments and for the first 5 a day (one per slot, most stretched coin, US Eastern day).",
    backtest: 'Kalshi results, key moments (calm+busy subset), Oct-Dec: after spike up 63.8% (n=199), after drop 53.1% (n=307). Apr-Sep (same subset): 48.9% vs 57.6%, the opposite, so this is unconfirmed.',
    success_rule: 'At end_utc, Group A counts as better only if its right-% minus Group B right-% has a 95% interval (normal approximation for two proportions) entirely above 0, for all key moments. A group counts as beating a 52c price only if the lower end of its own 95% Wilson interval is above 53.75% (52c plus Kalshis 1.75c taker fee). Nothing changes early.' };
  fs.writeFileSync(ADD5, JSON.stringify(a, null, 1)); return a;
}
const BE52 = 100 * (0.52 + 0.07 * 0.52 * 0.48);   // 53.75%: break-even hit rate at a 52c price after Kalshi's taker fee (amended 2026-12-08)
function wilson(k, n) { if (!n) return [null, null]; const z = 1.96, p = k / n, d = 1 + z * z / n, c = (p + z * z / (2 * n)) / d, h = z * Math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / d; return [+(100 * (c - h)).toFixed(1), +(100 * (c + h)).toFixed(1)]; }

/* ---------- addendum 6: swing risk (registered separately; scores a fixed formula against the app's official call, no new predictions).
   Swing = the official call for the window ends wrong. Risk is computed from candles up to minute 1 / minute 3 of the window with
   coefficients frozen at registration (fit on Apr-Dec 2026 Coinbase 1-minute data). ---------- */
const ADD6 = path.join(DIR, 'addendum_6_swing_risk.json'), ADD6_RULE = 'Swing risk (minute 1 and minute 3)';
const SWR = { m1: { c: -0.0371, m: -0.4145, z: -0.0655 }, m3: { c: -0.0484, m: -0.8414, z: -0.0481 } };
function addendum6() {
  if (fs.existsSync(ADD6)) return JSON.parse(fs.readFileSync(ADD6, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-03-07T05:00:00.000Z', coefficients: SWR,
    rule: "For every slot S at or after start_utc with an 'App official call' (pos = +1 LONG / -1 SHORT): sd1 = sd of 1-minute returns (close/open-1) over minutes S-1440..S-1 (>= 600 values); z = 30-min stretch score as in addendum 4 (|z| capped at 6); mk = pos*(close(S+k-1)/open(S)-1)/(sd1*sqrt(k)), capped at +/-6, for k=1 and k=3; risk_k = 1/(1+exp(-(c + m*mk + z*|z|))) with the frozen coefficients. Swing = pos * (close(S+14)/open(S)-1) < 0; windows with no move are dropped.",
    backtest: 'Oct-Dec 2026 hold-out (model fit Apr-Sep): minute-1 AUC 0.630, Brier 0.2377 vs 0.2499 flat; minute-3 AUC 0.719, Brier 0.2144. Before the window: AUC 0.514 (no skill).',
    success_rule: 'At end_utc: the minute-3 risk counts as working if the Brier improvement over a flat 48% forecast (flat minus model) has a 95% lower bound above 0, resampling whole ET days with all coins together. Minute 1 is judged the same way, separately. Nothing changes early.' };
  fs.writeFileSync(ADD6, JSON.stringify(a, null, 1)); return a;
}
function zFull(m, S) { const r30 = ret(m, S - 30, S - 1); if (r30 == null) return null; const xs = [];
  for (let k = 1; k <= 672; k++) { const v = ret(m, S - 15 * k - 30, S - 15 * k - 1); if (v != null) xs.push(v); }
  if (xs.length < 96) return null; const mu = xs.reduce((a, b) => a + b, 0) / xs.length, sd = Math.sqrt(xs.reduce((a, b) => a + (b - mu) ** 2, 0) / (xs.length - 1));
  return sd > 0 ? r30 / sd : null; }
function sd1Before(m, S) { const xs = []; for (let t = S - 1440; t < S; t++) { const x = m.get(t); if (x && x[0] > 0) xs.push(x[1] / x[0] - 1); }
  if (xs.length < 600) return null; const mu = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - mu) ** 2, 0) / (xs.length - 1)); }
function swingRiskAt(m, S, pos, k, z, sd1) { const o = m.get(S), c = m.get(S + k - 1); if (!o || !c || !(sd1 > 0)) return null;
  const mk = Math.max(-6, Math.min(6, pos * (c[1] / o[0] - 1) / (sd1 * Math.sqrt(k)))), b = k === 3 ? SWR.m3 : SWR.m1, az = Math.min(6, Math.abs(z || 0));
  return 1 / (1 + Math.exp(-(b.c + b.m * mk + b.z * az))); }

// Strip any Kalshi fields from the S+60 research files before the recorder commits (Kalshi capture was switched off 2026-12-08;
// a listener still running older code could write them until its run hands over). Keeps only the Coinbase flow fields.
function sanitizeS60() { const d = path.join(ROOT, 'data', 'stream'); if (!fs.existsSync(d)) return;
  const keep = ['S', 'sym', 'captured_ms', 'taker_buy_usd', 'taker_sell_usd', 'trades', 'F', 'flow_complete', 'px'];
  for (const f of fs.readdirSync(d).filter(f => /^s60_.*\.json$/.test(f))) { try { const p = path.join(d, f), j = JSON.parse(fs.readFileSync(p, 'utf8'));
    if (!(j.rows || []).some(r => Object.keys(r).some(k => !keep.includes(k)))) continue;
    j.rows = j.rows.map(r => Object.fromEntries(keep.map(k => [k, r[k] ?? null]))); fs.writeFileSync(p, JSON.stringify(j)); } catch (e) {} } }
try { sanitizeS60(); } catch (e) {}

/* ---------- addendum 7: key moments in fear markets (registered separately; uses addendum 4's key-moment calls, no new predictions).
   Fear market = the coin's 6-hour realized volatility over the last 7 days is at least 1.5x its level over the last 75 days. ---------- */
const ADD7 = path.join(DIR, 'addendum_7_fear_market.json'), ADD7_RULE = 'Key moments in fear markets';
function addendum7() {
  if (fs.existsSync(ADD7)) return JSON.parse(fs.readFileSync(ADD7, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-03-07T05:00:00.000Z',
    rule: "Take addendum 4's key-moment calls made at or after start_utc. For the call's coin, build 6-hour closes at UTC 00:00/06:00/12:00/18:00 boundaries (close of the minute before each boundary), using only boundaries before the slot. ratio = sd of the last 28 six-hour returns / sd of the last 300 (at least 120). Fear market = ratio >= 1.5. Score each call on the 15-minute window direction (open of minute S to close of minute S+14). Report fear and calm groups, for all key moments and for the first 5 a day (one per slot, most stretched coin, ET day).",
    backtest: 'Coinbase direction: fear-market key moments right 65.6% (n=64, Apr-Sep) and 70.9% (n=127, Oct-Dec); calm 55.4% / 52.7%. Kalshi settlement: 60.5% (n=76) / 64.6% (n=82). An earlier 90-day definition gave 46.9% in Apr-Sep, so the result depends on the definition.',
    success_rule: 'At end_utc, fear-market key moments count as working if the lower end of their 95% Wilson interval is above 55.75% (53.75% break-even at a 52c price after Kalshi fee, plus the ~2-point gap by which Coinbase direction has run above settlement). Fear minus calm is reported with its own 95% interval. Nothing changes early.' };
  fs.writeFileSync(ADD7, JSON.stringify(a, null, 1)); return a;
}
function fearRatio(m, S) { const B = Math.floor(S / 360) * 360, cl = [];
  for (let j = 0; j <= 301; j++) { const x = m.get(B - 360 * j - 1); cl.push(x ? x[1] : null); }
  const r = []; for (let j = 0; j < 301; j++) if (cl[j] != null && cl[j + 1] != null && cl[j + 1] > 0) r.push(cl[j] / cl[j + 1] - 1); else r.push(null);
  const sd = a => { const v = a.filter(x => x != null); if (v.length < 2) return null; const mu = v.reduce((p, q) => p + q, 0) / v.length; return { sd: Math.sqrt(v.reduce((p, q) => p + (q - mu) ** 2, 0) / (v.length - 1)), n: v.length }; };
  const s7 = sd(r.slice(0, 28)), sL = sd(r.slice(0, 300)); if (!s7 || s7.n < 20 || !sL || sL.n < 120 || !(sL.sd > 0)) return null; return s7.sd / sL.sd; }

/* ---------- addendum 8: key moments that call UP on a down day (registered separately; uses addendum 4's key-moment calls, no new predictions).
   Down day = the coin's return from the open of minute S-1440 to the close of minute S-1 is below -1%. ---------- */
const ADD8 = path.join(DIR, 'addendum_8_up_on_down_day.json'), ADD8_RULE = 'Key moments: UP call on a down day';
function addendum8() {
  if (fs.existsSync(ADD8)) return JSON.parse(fs.readFileSync(ADD8, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-03-07T05:00:00.000Z',
    rule: "Take addendum 4's key-moment calls made at or after start_utc. Group A: the call is UP (a 30-minute drop being faded) and the coin's 24-hour return R(S-1440, S-1) is below -1%. Group B: all other key moments. Score each on the 15-minute window direction (open of minute S to close of minute S+14). Reported for all key moments and for the first 5 a day (one per slot, most stretched coin, ET day).",
    backtest: 'Coinbase direction: UP call on a down day right 59.5% (n=689, Apr-Sep) / 55.2% (n=467, Oct-Dec) for all key moments; 61.2% (n=188) / 61.5% (n=91) for the first 5 a day. Found as the best of 6 trend-by-side slices, so likely somewhat overstated.',
    success_rule: 'At end_utc, Group A counts as working if the lower end of its 95% Wilson interval is above 55.75% (53.75% break-even at a 52c price after Kalshi fee, plus the ~2-point gap by which Coinbase direction has run above settlement), judged on all key moments and separately on the first 5 a day. Group A minus Group B is reported with its own 95% interval. Nothing changes early.' };
  fs.writeFileSync(ADD8, JSON.stringify(a, null, 1)); return a;
}

/* ---------- addendum 9: key moments by group (descriptive; uses addendum 4's calls and the definitions of addenda 7 and 8; no decision attached).
   A = UP call while the coin's 24h return < -1%; F = 6-hour volatility ratio >= 1.5. Groups: A and F, A only, F only, neither. ---------- */
const ADD9 = path.join(DIR, 'addendum_9_four_groups.json'), ADD9_RULE = 'Key moments by group (A = UP on a down day, F = fear market)';
function addendum9() {
  if (fs.existsSync(ADD9)) return JSON.parse(fs.readFileSync(ADD9, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-03-07T05:00:00.000Z',
    rule: "Take addendum 4's key-moment calls made at or after start_utc. A: the call is UP and R(S-1440, S-1) < -1% (as addendum 8). F: 6-hour volatility ratio >= 1.5 (as addendum 7). Each call goes in exactly one group: A and F, A only, F only, neither. Score on the 15-minute window direction. Reported for all key moments and for the first 5 a day.",
    backtest: 'Coinbase direction, all key moments, Apr-Sep / Oct-Dec: A and F n=6 / 71.9% (n=64); A only 59.6% (n=683) / 52.6% (n=403); F only 63.3% (n=60) / 66.7% (n=78); neither 53.1% (n=1901) / 52.8% (n=564).',
    success_rule: 'Descriptive only: no pass/fail decision. Used to see whether the strength of addenda 7 and 8 comes from their overlap.' };
  fs.writeFileSync(ADD9, JSON.stringify(a, null, 1)); return a;
}

/* ---------- addendum 10: Rule 5 (first 5 key moments a day, skip "neither") vs the same number of first-5 calls picked at random ----------
   Decision order (frozen): one coin per slot (largest |z|); rank slots within the ET day; keep ranks 1-5; then Rule 5 keeps the call if A or F
   (definitions of addenda 8 and 7). Benchmark: each day, the same number of calls drawn at random from that day's first-5 calls (seed = date). */
const ADD10 = path.join(DIR, 'addendum_10_rule5.json'), ADD10_RULE = 'Rule 5: first 5 a day, skip "neither"';
function addendum10() {
  if (fs.existsSync(ADD10)) return JSON.parse(fs.readFileSync(ADD10, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-03-07T05:00:00.000Z',
    rule: "From addendum 4's key-moment calls at or after start_utc: per slot keep the coin with the largest |z|; rank slots in time order within the ET day; keep ranks 1-5 (a slot counts toward the five even if it is later skipped). Rule 5 keeps the call if A (UP call and R(S-1440,S-1) < -1%) or F (6-hour volatility ratio >= 1.5); otherwise it skips. Benchmark: for each ET day, draw the same number of calls as Rule 5 kept from that day's ranks 1-5 uniformly at random without replacement, seeded by the date string (deterministic). Score both on the 15-minute window direction (open of minute S to close of minute S+14).",
    modeled_net: 'Per bet: (win - 0.02) - 0.52 - 0.07*0.52*0.48, i.e. a 52c contract, Kalshi taker fee and a 2-point settlement adjustment. A model only: real all-in prices come from the bet journal.',
    backtest: 'Coinbase direction: Rule 5 60.7% (n=206, Apr-Sep) / 64.2% (n=106, Oct-Dec); first 5 a day 56.9% / 58.0%. Out-of-sample (groups chosen on Apr-Sep): 62.5% (n=88, Oct-Dec).',
    success_rule: 'At end_utc: if Rule 5 has fewer than 200 scored calls, the result is inconclusive. Otherwise Rule 5 counts as working only if (a) the paired whole-day bootstrap lower 95% bound of (Rule 5 hit rate - benchmark hit rate) is above 0 and (b) the whole-day bootstrap lower 95% bound of its modeled net per bet is above 0. Nothing changes early.' };
  fs.writeFileSync(ADD10, JSON.stringify(a, null, 1)); return a;
}
const ADD11 = path.join(DIR, 'addendum_11_rule5_cap8.json'), ADD11_RULE = 'Rule 5 variant: first 8 a day, skip "neither"';
function addendum11() {
  if (fs.existsSync(ADD11)) return JSON.parse(fs.readFileSync(ADD11, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-03-07T05:00:00.000Z',
    rule: "From addendum 4's key-moment calls at or after start_utc: per slot keep the coin with the largest |z|; rank slots in time order within the ET day; keep ranks 1-8 (a slot counts toward the eight even if it is later skipped). Rule 5 keeps the call if A (UP call and R(S-1440,S-1) < -1%) or F (6-hour volatility ratio >= 1.5); otherwise it skips. Benchmark: for each ET day, draw the same number of calls as Rule 5 kept from that day's ranks 1-8 uniformly at random without replacement, seeded by the date string (deterministic). Score both on the 15-minute window direction (open of minute S to close of minute S+14).",
    modeled_net: 'Per bet: (win - 0.02) - 0.52 - 0.07*0.52*0.48, i.e. a 52c contract, Kalshi taker fee and a 2-point settlement adjustment. A model only: real all-in prices come from the bet journal.',
    backtest: 'Coinbase direction: first 8 skip neither 61.0% (n=236, Apr-Sep) / 63.8% (n=149, Oct-Dec); vs same-count random first-8 +4.2 pts (95% -1.3 to +10.3) / +3.4 pts (-3.2 to +10.6). Registered as a variant of addendum 10.',
    success_rule: 'At end_utc: if Rule 5 has fewer than 200 scored calls, the result is inconclusive. Otherwise Rule 5 counts as working only if (a) the paired whole-day bootstrap lower 95% bound of (Rule 5 hit rate - benchmark hit rate) is above 0 and (b) the whole-day bootstrap lower 95% bound of its modeled net per bet is above 0. Nothing changes early.' };
  fs.writeFileSync(ADD11, JSON.stringify(a, null, 1)); return a;
}
function seededShuffle(arr, seedStr) { let h = 2166136261; for (const ch of seedStr) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const rnd = () => { h = (Math.imul(h ^ (h >>> 15), 2246822507) + 0x6D2B79F5) >>> 0; return h / 4294967296; };
  const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }

/* ---------- addendum 12: Rule 5 profit test (registered separately; primary profit measure for Rule 5; addendum 10 is kept unchanged) ----------
   Same selection as addendum 10. Per call: net = win - 0.02 - 0.51, i.e. a paper fill at the 51c all-in cap with Coinbase direction as the
   win signal and a 2-point settlement adjustment. Real all-in costs and official settlements are not available to the recorder (Kalshi data
   restrictions; the bet journal stays in the user's browser), so this is a modeled measure and says so. */
const ADD12 = path.join(DIR, 'addendum_12_rule5_profit.json'), ADD12_RULE = 'Rule 5 profit test (modeled, 51c all-in)';
function addendum12() {
  if (fs.existsSync(ADD12)) return JSON.parse(fs.readFileSync(ADD12, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-12-08T05:00:00.000Z',
    rule: "Selection as addendum 10 (one coin per slot, ranks 1-5 within the ET day counted before filtering, keep A or F). Every selected call is a paper fill at the 51c all-in cap. net = win - 0.02 - 0.51 per call, win = 15-minute window direction on Coinbase (open of minute S to close of minute S+14). Calls with missing data are counted and listed, not scored. Expected-wins comparison: for each ET day with k Rule 5 calls and accuracy r among all scored rank 1-5 calls that day, expected wins = k*r; gain = Rule 5 accuracy - sum(expected)/sum(k).",
    looks: 'Stop flag checked only at 100, 200 and 300 scored calls: flag if the one-sided 98.33% upper bound of mean net (whole-day bootstrap, 2,000 resamples) is below 0. A flag is reported, and logging continues.',
    final: 'At end_utc: Rule 5 counts as profitable on this model if the one-sided 95% lower bound of mean net per call (whole-day bootstrap) is above 0; otherwise inconclusive or not shown. March 7, 2027 is a descriptive interim only.',
    limits: 'Modeled: Coinbase direction and a fixed 51c cost stand in for official settlement and executable all-in prices. Real-money results come only from the user\'s bet journal.' };
  fs.writeFileSync(ADD12, JSON.stringify(a, null, 1)); return a;
}

/* ---------- addendum 13: shadow rule from the outside equation review (descriptive comparison, no decision attached) ----------
   Same as Rule 5 but A uses the 24h move BEFORE the triggering 30-minute window: r_pre = O(S-30)/O(S-1440) - 1 < -1%.
   Backtest (Coinbase direction): shadow 59.8% (122/204) vs Rule 5 61.5% (174/283); the 79 calls only Rule 5 takes were 65.8%. */
const ADD13 = path.join(DIR, 'addendum_13_shadow_rpre.json'), ADD13_RULE = 'Shadow: Rule 5 with the down day measured before the trigger';
function addendum13() {
  if (fs.existsSync(ADD13)) return JSON.parse(fs.readFileSync(ADD13, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-12-08T05:00:00.000Z',
    rule: "Selection as addendum 12. Shadow keeps a call if (UP call and O(S-30)/O(S-1440)-1 < -1%) or F. Reports Rule 5 and the shadow on identical dates: calls, hit rate, modeled net per call and per calendar day at 51c all-in with a 2-point adjustment, and the calls where they disagree.",
    backtest: 'Shadow 59.8% (n=204) vs Rule 5 61.5% (n=283); Apr-Sep 55.9% vs 59.9%, Oct-Dec 65.1% vs 64.2%. Calls only Rule 5 takes: 79, 65.8%.',
    success_rule: 'Descriptive only. Rule 5 stays the betting rule unless a separately registered test says otherwise.' };
  fs.writeFileSync(ADD13, JSON.stringify(a, null, 1)); return a;
}

/* ---------- addendum 14: candidate add-on, first key moment of the ET day (descriptive comparison; registered before new data) ----------
   Found 2026-12-08 after looking at Apr-Dec data: first key moments of the day were right 61.2% / 60.3%; those Rule 5 skips 65.2% (n=112) / 58.3% (n=36).
   Rule 5 + add-on: 62.2% (431 bets) vs Rule 5 61.5% (283). Candidate only: Rule 5 stays the betting rule. */
const ADD14 = path.join(DIR, 'addendum_14_first_of_day.json'), ADD14_RULE = 'Candidate: Rule 5 + first key moment of the day';
function addendum14() {
  if (fs.existsSync(ADD14)) return JSON.parse(fs.readFileSync(ADD14, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-12-08T05:00:00.000Z',
    rule: "Selection as addendum 12 (one coin per slot, ET-day ranks, ranks 1-5). Add-on: the rank-1 call of each ET day when it is not a Rule 5 call. Reports Rule 5, the add-on alone and the combination on identical dates: calls, hit rate (Coinbase window direction) and modeled net per call at 51c all-in with a 2-point adjustment.",
    backtest: 'Add-on alone 63.5% (n=148); combination 62.2% (n=431), +9.18c/bet vs Rule 5 +8.48c (n=283). In-sample discovery.',
    success_rule: 'At end_utc the add-on counts as worth adding only if its own one-sided 95% lower bound of modeled net per call (whole-day bootstrap) is above 0 with at least 100 add-on calls. Otherwise inconclusive. Nothing changes early.' };
  fs.writeFileSync(ADD14, JSON.stringify(a, null, 1)); return a;
}

/* ---------- addendum 15: official-call diagnostics (descriptive; found 2026-12-08 on Apr-Dec data) ----------
   Tier = |r15| / sd(r15 at the previous 672 slot starts): strong (key moment or >= 2), medium (1-2), weak (< 1).
   Backtest: strong 55.0% / 54.2%, medium 54.6% / 50.5%, weak 51.3% / 51.2%. Flagged setup: UP call, weak tier, last hour +0.3% to +1%:
   right 46.3% / 47.7%. Checked on fresh data before anything changes. */
const ADD15 = path.join(DIR, 'addendum_15_call_diagnostics.json'), ADD15_RULE = 'Official call diagnostics (confidence tiers, weak UP in a rising hour)';
function addendum15() {
  if (fs.existsSync(ADD15)) return JSON.parse(fs.readFileSync(ADD15, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-03-07T05:00:00.000Z',
    rule: "For every 'App official call' at or after start_utc: r15 = R(S-15,S-1); sd15 = sd of r15 at the previous 672 slot starts (>= 96 values); tier strong if the slot is a key moment (|z| >= 2, as addendum 4) or |r15|/sd15 >= 2, medium if 1-2, weak if < 1. Flag: UP call, weak tier, and R(S-60,S-1) between +0.3% and +1%. Score on the 15-minute window direction.",
    backtest: 'Tiers: strong 55.0% / 54.2%, medium 54.6% / 50.5%, weak 51.3% / 51.2%. Flagged UP setup 46.3% (n=2,076) / 47.7% (n=765).',
    success_rule: 'Descriptive. The flagged setup counts as confirmed only if, with at least 300 flagged calls, the upper 95% Wilson bound of its hit rate is below 50%.' };
  fs.writeFileSync(ADD15, JSON.stringify(a, null, 1)); return a;
}
function sd15Before(m, S) { const xs = []; for (let k = 1; k <= 672; k++) { const v = ret(m, S - 15 * k - 15, S - 15 * k - 1); if (v != null) xs.push(v); }
  if (xs.length < 96) return null; const mu = xs.reduce((a, b) => a + b, 0) / xs.length; return Math.sqrt(xs.reduce((a, b) => a + (b - mu) ** 2, 0) / (xs.length - 1)); }

/* ---------- addendum 16: watch-only coins XRP and HYPE (descriptive; registered 2026-12-08) ----------
   Records the dashboard's locked official call and the key-moment signal (as addendum 4, |z| >= 2) for XRP and HYPE every slot.
   They are not part of the one-coin-per-slot selection, Rule 5 or any bet. Purpose: enough fresh data to decide later whether to add them. */
const ADD16 = path.join(DIR, 'addendum_16_watch_coins.json'), ADD16_RULES = ['Watch: official call', 'Watch: key moment'], ADD16_NAME = 'Watch-only coins XRP and HYPE';
function addendum16() {
  if (fs.existsSync(ADD16)) return JSON.parse(fs.readFileSync(ADD16, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-03-07T05:00:00.000Z', coins: WATCH,
    rule: "Every slot S: 'Watch: official call' = the dashboard's locked official LONG/SHORT for XRP and HYPE (engine state); 'Watch: key moment' = addendum 4's key-moment signal on that coin's own 1-minute Coinbase candles (call against the 30-min stretch when |z| >= 2). Score on the 15-minute window direction R(S, S+14); flat windows dropped.",
    success_rule: 'Descriptive only. Adding a coin to the key-moment selection or Rule 5 would need its own registration after at least 150 watch key moments per coin, with the lower 95% Wilson bound of the hit rate above 51% (break-even at 51c all-in).' };
  fs.writeFileSync(ADD16, JSON.stringify(a, null, 1)); return a;
}

/* ---------- addendum 17: extra signals for XRP and HYPE (registered 2026-12-08; user chose separate betting signals) ----------
   Uses addendum 16's 'Watch: key moment' predictions. Per coin: its first 5 key moments of the ET day; bet only if A (UP call and
   24h return < -1%) or F (fear ratio >= 1.5). Backtest Apr 30 - Dec 8: XRP 53.6% (224), HYPE 53.5% (260). Price limit 49c all-in. */
const ADD17 = path.join(DIR, 'addendum_17_extra_signals.json'), ADD17_NAME = 'Extra signals XRP and HYPE (separate from Rule 5)';
function addendum17() {
  if (fs.existsSync(ADD17)) return JSON.parse(fs.readFileSync(ADD17, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-03-07T05:00:00.000Z', coins: WATCH, price_limit_all_in: 0.49,
    rule: "From addendum 16's 'Watch: key moment' calls, per coin: keep that coin's first 5 key moments of the ET day; bet only if (call UP and R(S-1440,S-1) < -1%) or fear ratio >= 1.5 (as addendum 7). Score on R(S,S+14); flat windows dropped. Modeled net per bet = win - 0.02 - 0.49.",
    backtest: 'Apr 30 - Dec 8 2026, Coinbase direction: XRP 53.6% (n=224, +0.6c at 51c), HYPE 53.5% (n=260, +0.5c; Oct-Dec 50.5%). In-sample.',
    success_rule: 'At end_utc, per coin: worth keeping only if at least 150 calls and the lower 95% Wilson bound of the hit rate is above 51% (2-pt settlement cut + 49c). Otherwise drop that coin\'s extra signal. Nothing changes early.' };
  fs.writeFileSync(ADD17, JSON.stringify(a, null, 1)); return a;
}

/* ---------- addendum 18: 5-minute RSI(7) extreme fade (found 2026-12-08 testing an RSI course; in-sample, ~10 variants tried) ----------
   RSI(7, Wilder) on 5-minute closes (each close = the 1-minute close at S-1-5k), value at slot start S. Fade: RSI > 90 -> DOWN, RSI < 10 -> UP.
   Backtest Apr 30 - Dec 8, BTC/ETH/SOL, Coinbase direction: 62.3% (n=408; Apr-Sep 62.3%, Oct-Dec 62.1%); 85/15 59.1% (n=1412); 93/7 54.0% (n=139). */
const ADD18 = path.join(DIR, 'addendum_18_rsi7_5m.json'), ADD18_RULE = 'Candidate: 5-min RSI(7) extreme fade (>90 DOWN, <10 UP)', ADD18_WIDE = 'Candidate: 5-min RSI(7) wide fade (>85 DOWN, <15 UP)';
function addendum18() {
  if (fs.existsSync(ADD18)) return JSON.parse(fs.readFileSync(ADD18, 'utf8'));
  const a = { registered_utc: new Date().toISOString(), start_utc: new Date().toISOString(), end_utc: '2027-03-07T05:00:00.000Z', coins: COINS,
    rule: "RSI(7) with Wilder smoothing on 5-minute closes C_k = close of minute S-1-5k (k = 120..0, oldest first); value at S. Predict at S: RSI > 90 -> DOWN, RSI < 10 -> UP (main); RSI > 85 / < 15 (wide). Score on R(S, S+14); flat windows dropped.",
    backtest: 'Apr 30 - Dec 8 2026, BTC/ETH/SOL: >90/<10 62.3% (n=408, 1.8/day); >85/<15 59.1% (n=1412); >93/<7 54.0% (n=139); >80/<20 57.4%. Overlaps key moments (297 of 408). In-sample, about 10 RSI variants tried. Same-sample check on archived Kalshi windows (295 matched): Coinbase 59.3% vs Kalshi settlement 52.5%, -1.4c a bet at the minute-1 price.',
    success_rule: 'At end_utc: the main rule counts as confirmed only if at least 150 calls and the lower 95% Wilson bound of its Coinbase-direction hit rate is above 58% (51c all-in plus the ~7-point Coinbase-to-Kalshi gap measured for these calls). Otherwise not confirmed. Nothing changes early.' };
  fs.writeFileSync(ADD18, JSON.stringify(a, null, 1)); return a;
}
function rsi7_5m(m, S) { const cl = []; for (let k = 120; k >= 0; k--) { const x = m.get(S - 1 - 5 * k); if (!x) return null; cl.push(x[1]); }
  const al = 1 / 7; let up = null, dn = null;
  for (let i = 1; i < cl.length; i++) { const d = cl[i] - cl[i - 1], u = Math.max(d, 0), v = Math.max(-d, 0); up = up == null ? u : up + al * (u - up); dn = dn == null ? v : dn + al * (v - dn); }
  return dn === 0 ? 100 : 100 - 100 / (1 + up / dn); }

(async () => {
  const P = protocol(), start = Date.parse(P.start_utc), end = Date.parse(P.end_utc), now = Date.now();
  const cd = loadLocal(); const fromMin = Math.floor((now - 150 * MIN) / MIN);
  for (const c of [...COINS, ...WATCH]) await fetchRecent(c, cd[c], fromMin);
  let preds = readPred(); const have = new Set(preds.map(p => p.S + '|' + p.coin + '|' + p.rule));
  if (!fs.existsSync(PRED)) fs.writeFileSync(PRED, HEAD);

  // 1) predict the current slot (only if its outcome cannot be known yet and it is inside the test window)
  const Sms = Math.floor(now / SLOT) * SLOT, S = Sms / MIN, rows = [];
  if (Sms >= start && Sms < end && Date.now() < Sms + 55 * 1000) {   // must be written before minute S+1 opens (S+60 s); checked after the candle download, not before
    const day = Math.floor(Sms / DAY) * DAY; const pickPath = path.join(DIR, 'picks.json');
    const picks = fs.existsSync(pickPath) ? JSON.parse(fs.readFileSync(pickPath, 'utf8')) : {};
    const dk = new Date(day).toISOString().slice(0, 10);
    if (!picks[dk]) { const b = choosePick(cd, day / MIN); picks[dk] = { chosen: b.cfg, validation_J_bps: +b.J.toFixed(3), made_utc: new Date().toISOString() }; fs.writeFileSync(pickPath, JSON.stringify(picks, null, 1)); }
    const pick = picks[dk].chosen, app = lockedCalls(Sms), made = new Date().toISOString(), su = new Date(Sms).toISOString().slice(0, 16) + 'Z';
    for (const c of COINS) { const m = cd[c]; if (!m.has(S - 1)) continue;
      const fade = ret(m, S - 5, S - 1);
      const out = {
        'Walk-forward pick': pick === 'cash' ? 0 : trendPos(m, S, pick),
        'Trend 5/55 tau 0.25%': trendPos(m, S, { L: 5, T: 55, tau: 0.0025 }),
        'Trend 10/30 tau 0.40%': trendPos(m, S, { L: 10, T: 30, tau: 0.004 }),
        'Fade last 5 min': fade == null ? null : -Math.sign(fade),
        'App official call': app[c] ?? null };
      { const A2 = addendum2(); if (Sms >= Date.parse(A2.start_utc) - SLOT && Sms < Date.parse(A2.end_utc)) { const v = volSides(m, S), p15 = ret(m, S - 15, S - 1);
        if (v && v.up + v.dn > 0) { const sh = v.up / (v.up + v.dn); out[ADD2_RULES[0]] = sh >= 0.6 ? -1 : sh <= 0.4 ? 1 : 0;
          const nv = Math.sign(v.up - v.dn); out[ADD2_RULES[1]] = p15 != null && nv && Math.sign(p15) === nv ? -nv : 0; } } }
      for (const [rule, pos] of Object.entries(out)) { if (pos == null || have.has(Sms + '|' + c + '|' + rule)) continue;
        rows.push([su, Sms, c, rule, pos, made, rule === 'Walk-forward pick' ? (pick === 'cash' ? 'cash' : `L${pick.L}/T${pick.T}/tau${pick.tau * 100}%`) : ''].join(',')); }
    }
    { const A1 = addendum1(), e = etParts(Sms);
      if (Sms >= Date.parse(A1.start_utc) - SLOT && Sms < Date.parse(A1.end_utc) && e.h === 15 && e.m === 0 && !['Sat', 'Sun'].includes(e.wd))
        for (const c of COINS) if (!have.has(Sms + '|' + c + '|' + ADD1_RULE)) rows.push([su, Sms, c, ADD1_RULE, 1, made, 'hold 60 min'].join(',')); }
    { const A3 = addendum3();
      if (Sms % 3600000 === 0 && Sms >= Date.parse(A3.start_utc) - SLOT && Sms < Date.parse(A3.end_utc))
        for (const c of COINS) { if (have.has(Sms + '|' + c + '|' + ADD3_RULE)) continue; let sg = null; try { sg = boxSignal(cd[c], S - 60); } catch (e) {}
          if (sg) rows.push([su, Sms, c, ADD3_RULE, sg.pos, made, `stop ${sg.stop.toPrecision(8)} target ${sg.target.toPrecision(8)}`].join(',')); } }
    { const A4 = addendum4();
      if (Sms >= Date.parse(A4.start_utc) - SLOT && Sms < Date.parse(A4.end_utc))
        for (const c of COINS) { if (have.has(Sms + '|' + c + '|' + ADD4_RULE)) continue; let k = null; try { k = keySignal(cd[c], S); } catch (e) {}
          if (k) rows.push([su, Sms, c, ADD4_RULE, k.pos, made, `z ${k.z.toFixed(2)}`].join(',')); } }
    { const A16 = addendum16();
      if (Sms >= Date.parse(A16.start_utc) - SLOT && Sms < Date.parse(A16.end_utc)) { const appW = lockedCalls(Sms, WATCH);
        for (const c of WATCH) { const m = cd[c]; if (!m.has(S - 1)) continue;
          if (appW[c] && !have.has(Sms + '|' + c + '|' + ADD16_RULES[0])) rows.push([su, Sms, c, ADD16_RULES[0], appW[c], made, ''].join(','));
          let k = null; try { k = keySignal(m, S); } catch (e) {}
          if (k && !have.has(Sms + '|' + c + '|' + ADD16_RULES[1])) rows.push([su, Sms, c, ADD16_RULES[1], k.pos, made, `z ${k.z.toFixed(2)}`].join(',')); } } }
    { const A18 = addendum18();
      if (Sms >= Date.parse(A18.start_utc) - SLOT && Sms < Date.parse(A18.end_utc))
        for (const c of COINS) { let v = null; try { v = rsi7_5m(cd[c], S); } catch (e) {} if (v == null) continue;
          for (const [rule, hi] of [[ADD18_RULE, 90], [ADD18_WIDE, 85]]) { if (have.has(Sms + '|' + c + '|' + rule)) continue; const pos = v > hi ? -1 : v < 100 - hi ? 1 : 0; if (pos) rows.push([su, Sms, c, rule, pos, made, `rsi ${v.toFixed(1)}`].join(',')); } } }
    if (rows.length) fs.appendFileSync(PRED, rows.join('\n') + '\n');
    preds = readPred();
  }

  // 2) score every prediction whose exit is known
  const rules = [...Object.keys(P.rules), ...(fs.existsSync(ADD2) ? ADD2_RULES : [])], costs = P.costs_bps_round_trip, nowMin = Math.floor(now / MIN);
  const bySlot = new Map();   // slot -> {rule -> {coin -> pos}}
  for (const p of preds) { if (p.S / MIN + 16 > nowMin) continue; const s = bySlot.get(p.S) || {}; (s[p.rule] ||= {})[p.coin] = p.pos; bySlot.set(p.S, s); }
  const slots = [...bySlot.keys()].sort((a, b) => a - b), summary = {};
  for (const cost of costs) { const res = {};
    for (const rule of rules) { const port = []; let trades = 0, tsum = 0, wins = 0, avail = 0;
      for (const s of slots) { let v = 0; const pos = (bySlot.get(s)[rule]) || {};
        for (const c of COINS) { const R = outcome(cd[c], s / MIN); if (R == null) continue; avail++; const q = rule === 'Cash' ? 0 : (pos[c] || 0);
          if (q) { const net = q * R - cost / 1e4; v += net; trades++; tsum += net; if (q * R > 0) wins++; } }
        port.push(v / 3 * 1e4); }
      const mean = port.length ? port.reduce((a, b) => a + b, 0) / port.length : null, ci = bootCI(port);
      res[rule] = { slots: port.length, net_bps_per_slot: mean == null ? null : +mean.toFixed(3), ci95: ci.map(x => x == null ? null : +x.toFixed(3)),
        trades, net_bps_per_trade: trades ? +(tsum / trades * 1e4).toFixed(2) : null, direction_right_pct: trades ? +(100 * wins / trades).toFixed(1) : null,
        coverage_pct: avail ? +(100 * trades / avail).toFixed(1) : 0, working_so_far: ci[0] != null && ci[0] > 0 };
    }
    summary[cost + ' bps'] = res; }
  const pk = fs.existsSync(path.join(DIR, 'picks.json')) ? JSON.parse(fs.readFileSync(path.join(DIR, 'picks.json'), 'utf8')) : {};
  const out = { updated_utc: new Date().toISOString(), start_utc: P.start_utc, end_utc: P.end_utc, finished: now >= end + 16 * MIN,
    scored_slots: slots.length, protocol_sha256: crypto.createHash('sha256').update(fs.readFileSync(PROTO)).digest('hex'), today_pick: pk[new Date().toISOString().slice(0, 10)] || null, results: summary };
  { const A1 = addendum1(), byDay = new Map(); let n = 0, wins = 0;
    for (const p of preds) { if (p.rule !== ADD1_RULE || p.S / MIN + 61 > nowMin) continue; const R = ret(cd[p.coin], p.S / MIN + 1, p.S / MIN + 60); if (R == null) continue;
      n++; if (R > 0) wins++; const d = byDay.get(p.S) || []; d.push(R); byDay.set(p.S, d); }
    const days = [...byDay.values()].map(v => v.reduce((a, b) => a + b, 0) / v.length * 1e4), res = {};
    for (const fee of A1.costs_bps_round_trip) { const x = days.map(v => v - fee), m = x.length ? x.reduce((a, b) => a + b, 0) / x.length : null;
      const sd = x.length > 1 ? Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1)) : null, se = sd != null ? sd / Math.sqrt(x.length) : null;
      res[fee + ' bps'] = { mean_daily_net_bps: m == null ? null : +m.toFixed(2), ci95: se == null ? [null, null] : [+(m - 1.96 * se).toFixed(2), +(m + 1.96 * se).toFixed(2)], working_so_far: se != null && m - 1.96 * se > 0 }; }
    out.addenda = { ...(out.addenda || {}), [ADD1_RULE]: { registered_utc: A1.registered_utc, end_utc: A1.end_utc, weekdays_scored: days.length, trades: n, up_pct: n ? +(100 * wins / n).toFixed(1) : null, results: res } }; }
  { const A3 = addendum3(), done = [], open = []; let voids = 0;
    for (const p of preds) { if (p.rule !== ADD3_RULE) continue; const mm = /stop ([\d.e+-]+) target ([\d.e+-]+)/.exec(p.detail); if (!mm) continue;
      const r = scoreBox(cd[p.coin], p.S / MIN, p.pos, +mm[1], +mm[2], nowMin); if (r.status === 'void') voids++; else if (r.status === 'open') open.push(p.coin + ' ' + p.slot_utc); else done.push(r); }
    const R = done.map(x => x.R), N = done.map(x => x.R - x.feeR), mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    const mN = mean(N), sd = N.length > 1 ? Math.sqrt(N.reduce((a, b) => a + (b - mN) ** 2, 0) / (N.length - 1)) : null, se = sd != null ? sd / Math.sqrt(N.length) : null;
    out.addenda = out.addenda || {};
    out.addenda[ADD3_RULE] = { registered_utc: A3.registered_utc, end_utc: A3.end_utc, trades_closed: done.length, trades_open: open.length, open_now: open, void: voids,
      won_pct: done.length ? +(100 * done.filter(x => x.R > 0).length / done.length).toFixed(1) : null,
      avg_R_before_fees: R.length ? +mean(R).toFixed(3) : null, avg_R_after_fees: mN == null ? null : +mN.toFixed(3),
      ci95_after_fees: se == null ? [null, null] : [+(mN - 1.96 * se).toFixed(3), +(mN + 1.96 * se).toFixed(3)], working_so_far: se != null && mN - 1.96 * se > 0 }; }
  { const A4 = addendum4(), byHold = {};
    for (const [lab, H] of [['15 min', 15], ['4 h', 240]]) { const g = [];
      for (const p of preds) { if (p.rule !== ADD4_RULE || p.S / MIN + H + 1 > nowMin) continue; const R = ret(cd[p.coin], p.S / MIN + 1, p.S / MIN + H); if (R != null && R !== 0) g.push(p.pos * R * 1e4); }
      const res = { trades: g.length, won_pct: g.length ? +(100 * g.filter(x => x > 0).length / g.length).toFixed(1) : null };
      for (const fee of A4.fees_bps_round_trip) { const x = g.map(v => v - fee), m = x.length ? x.reduce((a, b) => a + b, 0) / x.length : null;
        const sd = x.length > 1 ? Math.sqrt(x.reduce((a, b) => a + (b - m) ** 2, 0) / (x.length - 1)) : null, se = sd != null ? sd / Math.sqrt(x.length) : null;
        res[fee + ' bps'] = { avg_net_bps: m == null ? null : +m.toFixed(2), ci95: se == null ? [null, null] : [+(m - 1.96 * se).toFixed(2), +(m + 1.96 * se).toFixed(2)], working_so_far: se != null && m - 1.96 * se > 0 }; }
      byHold[lab] = res; }
    { // derived subset (user rule from 2026-12-07 23:27 UTC): only the first 5 key moments of each US Eastern day, all coins together
      const etDay = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' }), seen = {}, first5 = [];
      const bySlot4 = {}; for (const p of preds.filter(p => p.rule === ADD4_RULE)) { const zz = +((/z (-?[\d.]+)/.exec(p.detail) || [])[1] || 0), b = bySlot4[p.S]; if (!b || Math.abs(zz) > b.z) bySlot4[p.S] = { p, z: Math.abs(zz) }; }   // one per slot: most stretched
      for (const { p } of Object.values(bySlot4).sort((a, b) => a.p.S - b.p.S)) { const dd = etDay(p.S); seen[dd] = (seen[dd] || 0) + 1; if (seen[dd] <= 5) first5.push(p); }
      const g = []; for (const p of first5) { if (p.S / MIN + 16 > nowMin) continue; const R = ret(cd[p.coin], p.S / MIN, p.S / MIN + 14); if (R != null && R !== 0) g.push(p.pos * R > 0 ? 1 : 0); }
      byHold['first 5 a day (window direction)'] = { trades: g.length, won_pct: g.length ? +(100 * g.reduce((a, b) => a + b, 0) / g.length).toFixed(1) : null }; }
    const pending = preds.filter(p => p.rule === ADD4_RULE && p.S / MIN + 241 > nowMin).length;
    out.addenda = out.addenda || {};
    out.addenda[ADD4_RULE + 's only'] = { registered_utc: A4.registered_utc, end_utc: A4.end_utc, calls: preds.filter(p => p.rule === ADD4_RULE).length, still_open_4h: pending, by_hold: byHold }; }
  { const A5 = addendum5(), st = Date.parse(A5.start_utc), etDay = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const kp = preds.filter(p => p.rule === ADD4_RULE && p.S >= st - SLOT && p.S < Date.parse(A5.end_utc));
    const best = {}; for (const p of kp) { const zz = Math.abs(+((/z (-?[\d.]+)/.exec(p.detail) || [])[1] || 0)); if (!best[p.S] || zz > best[p.S].z) best[p.S] = { p, z: zz }; }
    const seen = {}, f5 = []; for (const { p } of Object.values(best).sort((a, b) => a.p.S - b.p.S)) { const dd = etDay(p.S); seen[dd] = (seen[dd] || 0) + 1; if (seen[dd] <= 5) f5.push(p); }
    const split = {};
    for (const [lab, set] of [['all key moments', kp], ['first 5 a day', f5]]) { const g = { A: [0, 0], B: [0, 0] };
      for (const p of set) { if (p.S / MIN + 16 > nowMin) continue; const R = ret(cd[p.coin], p.S / MIN, p.S / MIN + 14); if (R == null || R === 0) continue; const k = p.pos < 0 ? 'A' : 'B'; g[k][1]++; if (p.pos * R > 0) g[k][0]++; }
      const r = ([k, n]) => ({ calls: n, right_pct: n ? +(100 * k / n).toFixed(1) : null, ci95: wilson(k, n), beats_52c: n ? wilson(k, n)[0] > BE52 : false });
      const [ka, na] = g.A, [kb, nb] = g.B; let diff = null;
      if (na && nb) { const pa = ka / na, pb = kb / nb, se = Math.sqrt(pa * (1 - pa) / na + pb * (1 - pb) / nb), dd = 100 * (pa - pb); diff = { pts: +dd.toFixed(1), ci95: [+(dd - 196 * se).toFixed(1), +(dd + 196 * se).toFixed(1)], spike_up_better: dd - 196 * se > 0 }; }
      split[lab] = { 'after a spike up (call DOWN)': r(g.A), 'after a drop (call UP)': r(g.B), difference: diff }; }
    out.addenda = out.addenda || {};
    out.addenda[ADD5_RULE] = { registered_utc: A5.registered_utc, end_utc: A5.end_utc, split }; }
  { const A6 = addendum6(), st = Date.parse(A6.start_utc), en = Date.parse(A6.end_utc), etDay = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const rows = [];
    for (const p of preds) { if (p.rule !== 'App official call' || !p.pos || p.S < st - SLOT || p.S >= en || p.S / MIN + 16 > nowMin) continue;
      const m = cd[p.coin], S = p.S / MIN, R = ret(m, S, S + 14); if (R == null || R === 0) continue;
      const sd1 = sd1Before(m, S), z = zFull(m, S); if (sd1 == null) continue;
      const r1 = swingRiskAt(m, S, p.pos, 1, z, sd1), r3 = swingRiskAt(m, S, p.pos, 3, z, sd1); if (r1 == null || r3 == null) continue;
      rows.push({ day: etDay(p.S), y: p.pos * R < 0 ? 1 : 0, r1, r3 }); }
    const brier = (k, set) => set.reduce((a, r) => a + (r[k] - r.y) ** 2, 0) / set.length, flat = set => set.reduce((a, r) => a + (0.48 - r.y) ** 2, 0) / set.length;
    const res = { scored: rows.length, swing_pct: rows.length ? +(100 * rows.reduce((a, r) => a + r.y, 0) / rows.length).toFixed(1) : null };
    for (const k of ['r1', 'r3']) { if (!rows.length) { res[k === 'r1' ? 'minute 1' : 'minute 3'] = null; continue; }
      const imp = set => flat(set) - brier(k, set), days = [...new Set(rows.map(r => r.day))], byDay = Object.fromEntries(days.map(d => [d, rows.filter(r => r.day === d)]));
      const bs = []; let seed = 7; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
      for (let i = 0; i < 1000 && days.length > 1; i++) { const smp = []; for (let j = 0; j < days.length; j++) smp.push(...byDay[days[Math.floor(rnd() * days.length)]]); bs.push(imp(smp)); }
      bs.sort((a, b) => a - b);
      const bucket = (lo, hi) => { const g = rows.filter(r => r[k] >= lo && r[k] < hi); return { calls: g.length, actual_swing_pct: g.length ? +(100 * g.reduce((a, r) => a + r.y, 0) / g.length).toFixed(1) : null }; };
      res[k === 'r1' ? 'minute 1' : 'minute 3'] = { brier: +brier(k, rows).toFixed(4), brier_flat_48: +flat(rows).toFixed(4), improvement: +imp(rows).toFixed(4),
        ci95: bs.length ? [+bs[24].toFixed(4), +bs[974].toFixed(4)] : [null, null], working_so_far: bs.length ? bs[24] > 0 : false,
        by_risk: { 'under 35%': bucket(0, 0.35), '35-50%': bucket(0.35, 0.5), '50-65%': bucket(0.5, 0.65), '65% and up': bucket(0.65, 1.01) } }; }
    out.addenda = out.addenda || {};
    out.addenda[ADD6_RULE] = { registered_utc: A6.registered_utc, end_utc: A6.end_utc, swing_risk: res }; }
  { const A7 = addendum7(), st = Date.parse(A7.start_utc), en = Date.parse(A7.end_utc), etDay = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const kp = preds.filter(p => p.rule === ADD4_RULE && p.S >= st - SLOT && p.S < en);
    const best = {}; for (const p of kp) { const zz = Math.abs(+((/z (-?[\d.]+)/.exec(p.detail) || [])[1] || 0)); if (!best[p.S] || zz > best[p.S].z) best[p.S] = { p, z: zz }; }
    const seen = {}, f5 = new Set(); for (const { p } of Object.values(best).sort((a, b) => a.p.S - b.p.S)) { const dd = etDay(p.S); seen[dd] = (seen[dd] || 0) + 1; if (seen[dd] <= 5) f5.add(p); }
    const groups = { all: { fear: [0, 0], calm: [0, 0], unknown: 0 }, first5: { fear: [0, 0], calm: [0, 0], unknown: 0 } };
    for (const p of kp) { if (p.S / MIN + 16 > nowMin) continue; const S = p.S / MIN, R = ret(cd[p.coin], S, S + 14); if (R == null || R === 0) continue;
      const fr = fearRatio(cd[p.coin], S), win = p.pos * R > 0 ? 1 : 0;
      for (const [g, inG] of [['all', true], ['first5', f5.has(p)]]) { if (!inG) continue; if (fr == null) { groups[g].unknown++; continue; } const k = fr >= 1.5 ? 'fear' : 'calm'; groups[g][k][1]++; groups[g][k][0] += win; } }
    const fmt = ([k, n]) => ({ calls: n, right_pct: n ? +(100 * k / n).toFixed(1) : null, ci95: wilson(k, n), beats_break_even: n ? wilson(k, n)[0] > 55.75 : false });
    const res = {}; for (const [g, v] of Object.entries(groups)) { const [kf, nf] = v.fear, [kc, nc] = v.calm; let diff = null;
      if (nf && nc) { const pf = kf / nf, pc = kc / nc, se = Math.sqrt(pf * (1 - pf) / nf + pc * (1 - pc) / nc), dd = 100 * (pf - pc); diff = { pts: +dd.toFixed(1), ci95: [+(dd - 196 * se).toFixed(1), +(dd + 196 * se).toFixed(1)] }; }
      res[g === 'all' ? 'all key moments' : 'first 5 a day'] = { fear: fmt(v.fear), calm: fmt(v.calm), fear_minus_calm: diff, no_volatility_data: v.unknown }; }
    out.addenda = out.addenda || {};
    out.addenda[ADD7_RULE] = { registered_utc: A7.registered_utc, end_utc: A7.end_utc, fear: res }; }
  { // Call-log labels for future learning (benchmark = always UP): Freeze = both right, Jump = official right & benchmark wrong,
    // Swing = benchmark right & official wrong, Both wrong. Rebuilt every run from the app's locked official calls; scored on window direction.
    const etP = ms => Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date(ms)).map(x => [x.type, x.value]));
    const LAB = ['Freeze', 'Jump', 'Swing', 'Both wrong'], z0 = () => Object.fromEntries([...LAB.map(l => [l, 0]), ['calls', 0]]);
    const byDay = {}, byBlock = {}, byTrend = {}, byCoin = {};
    for (const p of preds) { if (p.rule !== 'App official call' || !p.pos || p.S / MIN + 16 > nowMin) continue;
      const m = cd[p.coin], S = p.S / MIN, R = ret(m, S, S + 14); if (R == null || R === 0) continue;
      const up = R > 0, lab = p.pos > 0 ? (up ? 'Freeze' : 'Both wrong') : (up ? 'Swing' : 'Jump'), e = etP(p.S), day = `${e.year}-${e.month}-${e.day}`, h = (+e.hour % 24);
      const blk = `${Math.floor(h / 3) * 3}`.padStart(2, '0') + ':00', r24 = ret(m, S - 1440, S - 1), tr = r24 == null ? 'unknown' : r24 > 0.01 ? '24h up >1%' : r24 < -0.01 ? '24h down >1%' : '24h flat';
      for (const [M, k] of [[byDay, day], [byBlock, blk], [byTrend, tr], [byCoin, p.coin]]) { const o = M[k] ||= z0(); o[lab]++; o.calls++; } }
    const lab = { updated_utc: new Date().toISOString(), benchmark: 'always UP', definitions: { Freeze: 'official UP, market up (both right)', Jump: 'official DOWN, market down (official right, benchmark wrong)', Swing: 'official DOWN, market up (benchmark right, official wrong)', 'Both wrong': 'official UP, market down' },
      backtest_shares_pct: { 'Apr-Sep': { Freeze: 26.0, Jump: 26.1, Swing: 23.9, 'Both wrong': 24.0 }, 'Oct-Dec': { Freeze: 25.6, Jump: 25.7, Swing: 23.1, 'Both wrong': 25.6 } },
      by_day: byDay, by_3h_block_et: byBlock, by_24h_trend: byTrend, by_coin: byCoin };
    const LD = path.join(ROOT, 'data', 'learning'); fs.mkdirSync(LD, { recursive: true }); fs.writeFileSync(path.join(LD, 'call_log_labels.json'), JSON.stringify(lab, null, 1));
    out.call_log_labels = { by_day: byDay }; }
  { const A8 = addendum8(), st = Date.parse(A8.start_utc), en = Date.parse(A8.end_utc), etDay = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const kp = preds.filter(p => p.rule === ADD4_RULE && p.S >= st - SLOT && p.S < en);
    const best = {}; for (const p of kp) { const zz = Math.abs(+((/z (-?[\d.]+)/.exec(p.detail) || [])[1] || 0)); if (!best[p.S] || zz > best[p.S].z) best[p.S] = { p, z: zz }; }
    const seen = {}, f5 = new Set(); for (const { p } of Object.values(best).sort((a, b) => a.p.S - b.p.S)) { const dd = etDay(p.S); seen[dd] = (seen[dd] || 0) + 1; if (seen[dd] <= 5) f5.add(p); }
    const G = { all: { A: [0, 0], B: [0, 0], unknown: 0 }, first5: { A: [0, 0], B: [0, 0], unknown: 0 } };
    for (const p of kp) { if (p.S / MIN + 16 > nowMin) continue; const S = p.S / MIN, m = cd[p.coin], R = ret(m, S, S + 14); if (R == null || R === 0) continue;
      const r24 = ret(m, S - 1440, S - 1), win = p.pos * R > 0 ? 1 : 0;
      for (const [g, inG] of [['all', true], ['first5', f5.has(p)]]) { if (!inG) continue; if (r24 == null) { G[g].unknown++; continue; } const k = p.pos > 0 && r24 < -0.01 ? 'A' : 'B'; G[g][k][1]++; G[g][k][0] += win; } }
    const fmt = ([k, n]) => ({ calls: n, right_pct: n ? +(100 * k / n).toFixed(1) : null, ci95: wilson(k, n), beats_break_even: n ? wilson(k, n)[0] > 55.75 : false });
    const res = {}; for (const [g, v] of Object.entries(G)) { const [ka, na] = v.A, [kb, nb] = v.B; let diff = null;
      if (na && nb) { const pa = ka / na, pb = kb / nb, se = Math.sqrt(pa * (1 - pa) / na + pb * (1 - pb) / nb), dd = 100 * (pa - pb); diff = { pts: +dd.toFixed(1), ci95: [+(dd - 196 * se).toFixed(1), +(dd + 196 * se).toFixed(1)] }; }
      res[g === 'all' ? 'all key moments' : 'first 5 a day'] = { 'UP call on a down day': fmt(v.A), 'other key moments': fmt(v.B), difference: diff, no_24h_data: v.unknown }; }
    out.addenda = out.addenda || {};
    out.addenda[ADD8_RULE] = { registered_utc: A8.registered_utc, end_utc: A8.end_utc, groups: res }; }
  { const A9 = addendum9(), st = Date.parse(A9.start_utc), en = Date.parse(A9.end_utc), etDay = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const kp = preds.filter(p => p.rule === ADD4_RULE && p.S >= st - SLOT && p.S < en);
    const best = {}; for (const p of kp) { const zz = Math.abs(+((/z (-?[\d.]+)/.exec(p.detail) || [])[1] || 0)); if (!best[p.S] || zz > best[p.S].z) best[p.S] = { p, z: zz }; }
    const seen = {}, f5 = new Set(); for (const { p } of Object.values(best).sort((a, b) => a.p.S - b.p.S)) { const dd = etDay(p.S); seen[dd] = (seen[dd] || 0) + 1; if (seen[dd] <= 5) f5.add(p); }
    const names = ['A and F', 'A only', 'F only', 'neither'], mk = () => ({ ...Object.fromEntries(names.map(x => [x, [0, 0]])), unknown: 0 }), G = { all: mk(), first5: mk() };
    for (const p of kp) { if (p.S / MIN + 16 > nowMin) continue; const S = p.S / MIN, m = cd[p.coin], R = ret(m, S, S + 14); if (R == null || R === 0) continue;
      const r24 = ret(m, S - 1440, S - 1), fr = fearRatio(m, S), win = p.pos * R > 0 ? 1 : 0;
      for (const [g, inG] of [['all', true], ['first5', f5.has(p)]]) { if (!inG) continue; if (r24 == null || fr == null) { G[g].unknown++; continue; }
        const a = p.pos > 0 && r24 < -0.01, f = fr >= 1.5, k = a && f ? 'A and F' : a ? 'A only' : f ? 'F only' : 'neither'; G[g][k][1]++; G[g][k][0] += win; } }
    const fmt = ([k, n]) => ({ calls: n, right_pct: n ? +(100 * k / n).toFixed(1) : null, ci95: wilson(k, n) });
    const res = {}; for (const [g, v] of Object.entries(G)) res[g === 'all' ? 'all key moments' : 'first 5 a day'] = { ...Object.fromEntries(names.map(x => [x, fmt(v[x])])), no_data: v.unknown };
    out.addenda = out.addenda || {};
    out.addenda[ADD9_RULE] = { registered_utc: A9.registered_utc, end_utc: A9.end_utc, groups: res, descriptive: true }; }
  { const A10 = addendum10(), st = Date.parse(A10.start_utc), en = Date.parse(A10.end_utc), etDay = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const kp = preds.filter(p => p.rule === ADD4_RULE && p.S >= st - SLOT && p.S < en);
    const best = {}; for (const p of kp) { const zz = Math.abs(+((/z (-?[\d.]+)/.exec(p.detail) || [])[1] || 0)); if (!best[p.S] || zz > best[p.S].z) best[p.S] = { p, z: zz }; }
    const byDay = {}; for (const { p } of Object.values(best).sort((a, b) => a.p.S - b.p.S)) { const dd = etDay(p.S); (byDay[dd] ||= []); if (byDay[dd].length < 5) byDay[dd].push(p); }
    const NET = w => (w - 0.02) - 0.52 - 0.07 * 0.52 * 0.48, days = []; let unknown = 0;
    for (const [dd, list] of Object.entries(byDay)) { const scored = [];
      for (const p of list) { if (p.S / MIN + 16 > nowMin) continue; const S = p.S / MIN, m = cd[p.coin], R = ret(m, S, S + 14); if (R == null || R === 0) continue;
        const r24 = ret(m, S - 1440, S - 1), fr = fearRatio(m, S); if (r24 == null || fr == null) { unknown++; continue; }
        scored.push({ win: p.pos * R > 0 ? 1 : 0, keep: (p.pos > 0 && r24 < -0.01) || fr >= 1.5 }); }
      const kept = scored.filter(x => x.keep), bench = seededShuffle(scored, dd).slice(0, kept.length);
      days.push({ dd, r: kept.map(x => x.win), b: bench.map(x => x.win), all: scored.map(x => x.win) }); }
    const flat = k => days.flatMap(d => d[k]), mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    const R5 = flat('r'), BM = flat('b'), F5 = flat('all');
    let seed = 99; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, gain = [], net = [];
    const used = days.filter(d => d.r.length); for (let i = 0; i < 1000 && used.length > 1; i++) { const smp = []; for (let j = 0; j < used.length; j++) smp.push(used[Math.floor(rnd() * used.length)]);
      const r = smp.flatMap(d => d.r), b = smp.flatMap(d => d.b); gain.push(mean(r) - mean(b)); net.push(mean(r.map(NET))); }
    gain.sort((a, b) => a - b); net.sort((a, b) => a - b); const q = (a, i) => a.length ? +(100 * a[i]).toFixed(2) : null;
    out.addenda = out.addenda || {};
    out.addenda[ADD10_RULE] = { registered_utc: A10.registered_utc, end_utc: A10.end_utc, rule5: {
      rule5: { calls: R5.length, right_pct: R5.length ? +(100 * mean(R5)).toFixed(1) : null, ci95: wilson(R5.reduce((a, b) => a + b, 0), R5.length) },
      benchmark_same_count: { calls: BM.length, right_pct: BM.length ? +(100 * mean(BM)).toFixed(1) : null, ci95: wilson(BM.reduce((a, b) => a + b, 0), BM.length) },
      first5_all: { calls: F5.length, right_pct: F5.length ? +(100 * mean(F5)).toFixed(1) : null },
      gain_pts_ci95: [q(gain, 24), q(gain, 974)], modeled_net_cents_per_bet: R5.length ? +(100 * mean(R5.map(NET))).toFixed(2) : null, modeled_net_ci95: [q(net, 24), q(net, 974)],
      no_data: unknown, status: R5.length < 200 ? `collecting (${R5.length} of 200 calls)` : (gain.length && gain[24] > 0 && net[24] > 0 ? 'working so far' : 'not shown yet') } }; }
  { const A11 = addendum11(), st = Date.parse(A11.start_utc), en = Date.parse(A11.end_utc), etDay = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const kp = preds.filter(p => p.rule === ADD4_RULE && p.S >= st - SLOT && p.S < en);
    const best = {}; for (const p of kp) { const zz = Math.abs(+((/z (-?[\d.]+)/.exec(p.detail) || [])[1] || 0)); if (!best[p.S] || zz > best[p.S].z) best[p.S] = { p, z: zz }; }
    const byDay = {}; for (const { p } of Object.values(best).sort((a, b) => a.p.S - b.p.S)) { const dd = etDay(p.S); (byDay[dd] ||= []); if (byDay[dd].length < 8) byDay[dd].push(p); }
    const NET = w => (w - 0.02) - 0.52 - 0.07 * 0.52 * 0.48, days = []; let unknown = 0;
    for (const [dd, list] of Object.entries(byDay)) { const scored = [];
      for (const p of list) { if (p.S / MIN + 16 > nowMin) continue; const S = p.S / MIN, m = cd[p.coin], R = ret(m, S, S + 14); if (R == null || R === 0) continue;
        const r24 = ret(m, S - 1440, S - 1), fr = fearRatio(m, S); if (r24 == null || fr == null) { unknown++; continue; }
        scored.push({ win: p.pos * R > 0 ? 1 : 0, keep: (p.pos > 0 && r24 < -0.01) || fr >= 1.5 }); }
      const kept = scored.filter(x => x.keep), bench = seededShuffle(scored, dd).slice(0, kept.length);
      days.push({ dd, r: kept.map(x => x.win), b: bench.map(x => x.win), all: scored.map(x => x.win) }); }
    const flat = k => days.flatMap(d => d[k]), mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    const R5 = flat('r'), BM = flat('b'), F5 = flat('all');
    let seed = 99; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, gain = [], net = [];
    const used = days.filter(d => d.r.length); for (let i = 0; i < 1000 && used.length > 1; i++) { const smp = []; for (let j = 0; j < used.length; j++) smp.push(used[Math.floor(rnd() * used.length)]);
      const r = smp.flatMap(d => d.r), b = smp.flatMap(d => d.b); gain.push(mean(r) - mean(b)); net.push(mean(r.map(NET))); }
    gain.sort((a, b) => a - b); net.sort((a, b) => a - b); const q = (a, i) => a.length ? +(100 * a[i]).toFixed(2) : null;
    out.addenda = out.addenda || {};
    out.addenda[ADD11_RULE] = { registered_utc: A11.registered_utc, end_utc: A11.end_utc, rule5: {
      rule5: { calls: R5.length, right_pct: R5.length ? +(100 * mean(R5)).toFixed(1) : null, ci95: wilson(R5.reduce((a, b) => a + b, 0), R5.length) },
      benchmark_same_count: { calls: BM.length, right_pct: BM.length ? +(100 * mean(BM)).toFixed(1) : null, ci95: wilson(BM.reduce((a, b) => a + b, 0), BM.length) },
      first5_all: { calls: F5.length, right_pct: F5.length ? +(100 * mean(F5)).toFixed(1) : null },
      gain_pts_ci95: [q(gain, 24), q(gain, 974)], modeled_net_cents_per_bet: R5.length ? +(100 * mean(R5.map(NET))).toFixed(2) : null, modeled_net_ci95: [q(net, 24), q(net, 974)],
      no_data: unknown, status: R5.length < 200 ? `collecting (${R5.length} of 200 calls)` : (gain.length && gain[24] > 0 && net[24] > 0 ? 'working so far' : 'not shown yet') } }; }
  { const A12 = addendum12(), st = Date.parse(A12.start_utc), en = Date.parse(A12.end_utc), etDay = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const kp = preds.filter(p => p.rule === ADD4_RULE && p.S >= st - SLOT && p.S < en);
    const best = {}; for (const p of kp) { const zz = Math.abs(+((/z (-?[\d.]+)/.exec(p.detail) || [])[1] || 0)); if (!best[p.S] || zz > best[p.S].z) best[p.S] = { p, z: zz }; }
    const byDay = {}; for (const { p } of Object.values(best).sort((a, b) => a.p.S - b.p.S)) { const dd = etDay(p.S); (byDay[dd] ||= []); if (byDay[dd].length < 5) byDay[dd].push(p); }
    const days = []; let missing = 0, pending = 0;
    for (const [dd, list] of Object.entries(byDay)) { const all = [], r5 = [];
      for (const p of list) { if (p.S / MIN + 16 > nowMin) { pending++; continue; } const S = p.S / MIN, m = cd[p.coin], R = ret(m, S, S + 14);
        const r24 = ret(m, S - 1440, S - 1), fr = fearRatio(m, S); if (R == null || R === 0 || r24 == null || fr == null) { missing++; continue; }
        const win = p.pos * R > 0 ? 1 : 0; all.push(win); if ((p.pos > 0 && r24 < -0.01) || fr >= 1.5) r5.push(win); }
      if (all.length) days.push({ dd, all, r5 }); }
    const NETc = w => w - 0.02 - 0.51, R5 = days.flatMap(d => d.r5), nets = R5.map(NETc), mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
    const used = days.filter(d => d.r5.length);
    const boot = (calls) => { let seed = 1234; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, out = [];
      const pool = []; let n = 0; for (const d of used) { if (n >= calls) break; const take = d.r5.slice(0, calls - n); pool.push(take.map(NETc)); n += take.length; }
      if (pool.length < 2) return null; for (let i = 0; i < 2000; i++) { const smp = []; for (let j = 0; j < pool.length; j++) smp.push(...pool[Math.floor(rnd() * pool.length)]); out.push(mean(smp)); }
      return out.sort((a, b) => a - b); };
    const looks = {}; for (const L of [100, 200, 300]) { if (R5.length < L) { looks[L] = 'not reached'; continue; } const b = boot(L); looks[L] = b ? (b[Math.floor(0.9833 * b.length)] < 0 ? 'STOP FLAG: upper bound below 0' : 'no flag') : 'too few days'; }
    const all = boot(R5.length), expK = used.reduce((a, d) => a + d.r5.length * mean(d.all), 0), K = used.reduce((a, d) => a + d.r5.length, 0);
    const finalDone = Date.now() >= en, lo = all ? all[Math.floor(0.05 * all.length)] : null;
    out.addenda = out.addenda || {};
    out.addenda[ADD12_RULE] = { registered_utc: A12.registered_utc, end_utc: A12.end_utc, profit: {
      calls: R5.length, right_pct: R5.length ? +(100 * mean(R5)).toFixed(1) : null, mean_net_cents: nets.length ? +(100 * mean(nets)).toFixed(2) : null,
      lower95_one_sided_cents: lo == null ? null : +(100 * lo).toFixed(2), total_net_dollars: +nets.reduce((a, b) => a + b, 0).toFixed(2),
      expected_wins_gain_pts: K ? +(100 * (mean(R5) - expK / K)).toFixed(1) : null, missing_data: missing, pending,
      looks, status: finalDone ? (lo != null && lo > 0 ? 'profitable on this model' : 'inconclusive') : `collecting (${R5.length} calls; interim only until ${A12.end_utc.slice(0, 10)})` } }; }
  { const A13 = addendum13(), st = Date.parse(A13.start_utc), en = Date.parse(A13.end_utc), etDay = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const kp = preds.filter(p => p.rule === ADD4_RULE && p.S >= st - SLOT && p.S < en);
    const best = {}; for (const p of kp) { const zz = Math.abs(+((/z (-?[\d.]+)/.exec(p.detail) || [])[1] || 0)); if (!best[p.S] || zz > best[p.S].z) best[p.S] = { p, z: zz }; }
    const byDay = {}; for (const { p } of Object.values(best).sort((a, b) => a.p.S - b.p.S)) { const dd = etDay(p.S); (byDay[dd] ||= []); if (byDay[dd].length < 5) byDay[dd].push(p); }
    const g = { r5: [], sh: [], onlyR5: [], onlySh: [] }; let missing = 0;
    for (const list of Object.values(byDay)) for (const p of list) { if (p.S / MIN + 16 > nowMin) continue; const S = p.S / MIN, m = cd[p.coin], R = ret(m, S, S + 14);
      const r24 = ret(m, S - 1440, S - 1), a0 = m.get(S - 1440), a1 = m.get(S - 30), fr = fearRatio(m, S);
      if (R == null || R === 0 || r24 == null || !a0 || !a1 || fr == null) { missing++; continue; }
      const win = p.pos * R > 0 ? 1 : 0, F = fr >= 1.5, inR5 = (p.pos > 0 && r24 < -0.01) || F, inSh = (p.pos > 0 && a1[0] / a0[0] - 1 < -0.01) || F;
      if (inR5) g.r5.push(win); if (inSh) g.sh.push(win); if (inR5 && !inSh) g.onlyR5.push(win); if (inSh && !inR5) g.onlySh.push(win); }
    const days = Math.max(1, (Math.min(Date.now(), en) - st) / DAY), f = a => ({ calls: a.length, right_pct: a.length ? +(100 * a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : null, net_cents_per_call: a.length ? +(100 * a.reduce((x, y) => x + y - 0.53, 0) / a.length).toFixed(2) : null, net_dollars_per_day: +(a.reduce((x, y) => x + y - 0.53, 0) / days).toFixed(3) });
    out.addenda = out.addenda || {};
    out.addenda[ADD13_RULE] = { registered_utc: A13.registered_utc, end_utc: A13.end_utc, groups: { 'side by side': { 'Rule 5': f(g.r5), 'shadow (pre-trigger down day)': f(g.sh), 'only Rule 5': f(g.onlyR5), 'only shadow': f(g.onlySh) } }, missing_data: missing, descriptive: true }; }
  { const A14 = addendum14(), st = Date.parse(A14.start_utc), en = Date.parse(A14.end_utc), etDay = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const kp = preds.filter(p => p.rule === ADD4_RULE && p.S >= st - SLOT && p.S < en);
    const best = {}; for (const p of kp) { const zz = Math.abs(+((/z (-?[\d.]+)/.exec(p.detail) || [])[1] || 0)); if (!best[p.S] || zz > best[p.S].z) best[p.S] = { p, z: zz }; }
    const byDay = {}; for (const { p } of Object.values(best).sort((a, b) => a.p.S - b.p.S)) { const dd = etDay(p.S); (byDay[dd] ||= []); if (byDay[dd].length < 5) byDay[dd].push(p); }
    const r5 = [], add = [], addDays = []; let missing = 0;
    for (const [dd, list] of Object.entries(byDay)) { const dayAdd = [];
      list.forEach((p, i) => { if (p.S / MIN + 16 > nowMin) return; const S = p.S / MIN, m = cd[p.coin], R = ret(m, S, S + 14), r24 = ret(m, S - 1440, S - 1), fr = fearRatio(m, S);
        if (R == null || R === 0 || r24 == null || fr == null) { missing++; return; }
        const win = p.pos * R > 0 ? 1 : 0, inR5 = (p.pos > 0 && r24 < -0.01) || fr >= 1.5;
        if (inR5) r5.push(win); else if (i === 0) { add.push(win); dayAdd.push(win - 0.53); } });
      if (dayAdd.length) addDays.push(dayAdd); }
    let lo = null; if (addDays.length > 1) { let seed = 4321; const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648, bs = [];
      for (let i = 0; i < 2000; i++) { const smp = []; for (let j = 0; j < addDays.length; j++) smp.push(...addDays[Math.floor(rnd() * addDays.length)]); bs.push(smp.reduce((a, b) => a + b, 0) / smp.length); }
      bs.sort((a, b) => a - b); lo = bs[Math.floor(0.05 * bs.length)]; }
    const f = a => ({ calls: a.length, right_pct: a.length ? +(100 * a.reduce((x, y) => x + y, 0) / a.length).toFixed(1) : null, net_cents_per_call: a.length ? +(100 * a.reduce((x, y) => x + y - 0.53, 0) / a.length).toFixed(2) : null });
    out.addenda = out.addenda || {};
    out.addenda[ADD14_RULE] = { registered_utc: A14.registered_utc, end_utc: A14.end_utc, groups: { 'side by side': { 'Rule 5': f(r5), 'add-on (first of day, not Rule 5)': f(add), 'Rule 5 + add-on': f(r5.concat(add)) } },
      addon_lower95_cents: lo == null ? null : +(100 * lo).toFixed(2), missing_data: missing, descriptive: true }; }
  { const A15 = addendum15(), st = Date.parse(A15.start_utc), en = Date.parse(A15.end_utc);
    const T = { strong: [0, 0], medium: [0, 0], weak: [0, 0] }, F = { flagged: [0, 0], other_up: [0, 0] }; let missing = 0;
    for (const p of preds) { if (p.rule !== 'App official call' || !p.pos || p.S < st - SLOT || p.S >= en || p.S / MIN + 16 > nowMin) continue;
      const m = cd[p.coin], S = p.S / MIN, R = ret(m, S, S + 14), r15 = ret(m, S - 15, S - 1), r60 = ret(m, S - 60, S - 1), sd = sd15Before(m, S), z = zFull(m, S);
      if (R == null || R === 0 || r15 == null || r60 == null || !(sd > 0)) { missing++; continue; }
      const win = p.pos * R > 0 ? 1 : 0, az = Math.abs(r15 / sd), tier = (z != null && Math.abs(z) >= 2) || az >= 2 ? 'strong' : az >= 1 ? 'medium' : 'weak';
      T[tier][1]++; T[tier][0] += win;
      if (p.pos > 0) { const k = tier === 'weak' && r60 > 0.003 && r60 <= 0.01 ? 'flagged' : 'other_up'; F[k][1]++; F[k][0] += win; } }
    const fmt = ([k, n]) => ({ calls: n, right_pct: n ? +(100 * k / n).toFixed(1) : null, ci95: wilson(k, n) });
    out.addenda = out.addenda || {};
    out.addenda[ADD15_RULE] = { registered_utc: A15.registered_utc, end_utc: A15.end_utc, groups: { 'confidence tiers': { strong: fmt(T.strong), medium: fmt(T.medium), weak: fmt(T.weak) },
      'UP calls': { 'weak UP in a rising hour (flagged)': fmt(F.flagged), 'other UP calls': fmt(F.other_up) } }, missing_data: missing, descriptive: true }; }
  { const A16 = addendum16(), G = {};
    for (const p of preds) { if (!ADD16_RULES.includes(p.rule) || !p.pos || p.S / MIN + 16 > nowMin) continue; const m = cd[p.coin]; if (!m) continue;
      const R = ret(m, p.S / MIN, p.S / MIN + 14); if (R == null || R === 0) continue;
      const g = ((G[p.rule] ||= {})[p.coin] ||= [0, 0]); g[1]++; g[0] += p.pos * R > 0 ? 1 : 0; }
    const fmt = ([k, n]) => ({ calls: n, right_pct: n ? +(100 * k / n).toFixed(1) : null, ci95: wilson(k, n) }), grp = {};
    for (const r of ADD16_RULES) { grp[r] = {}; for (const c of WATCH) grp[r][c] = fmt((G[r] || {})[c] || [0, 0]); }
    out.addenda = out.addenda || {};
    out.addenda[ADD16_NAME] = { registered_utc: A16.registered_utc, end_utc: A16.end_utc, groups: grp, descriptive: true }; }
  { const A17 = addendum17(), st = Date.parse(A17.start_utc), en = Date.parse(A17.end_utc), etDay = ms => new Date(ms).toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
    const res = {};
    for (const c of WATCH) { const byDay = {};
      for (const p of preds.filter(p => p.rule === ADD16_RULES[1] && p.coin === c && p.S >= st - SLOT && p.S < en).sort((a, b) => a.S - b.S)) { const d = etDay(p.S); (byDay[d] ||= []); if (byDay[d].length < 5) byDay[d].push(p); }
      let k = 0, nn = 0, skipK = 0, skipN = 0, unknown = 0;
      for (const list of Object.values(byDay)) for (const p of list) { if (p.S / MIN + 16 > nowMin) continue; const S = p.S / MIN, m = cd[c], R = ret(m, S, S + 14); if (R == null || R === 0) continue;
        const r24 = ret(m, S - 1440, S - 1), fr = fearRatio(m, S); if (r24 == null || fr == null) { unknown++; continue; }
        const w = p.pos * R > 0 ? 1 : 0; if ((p.pos > 0 && r24 < -0.01) || fr >= 1.5) { nn++; k += w; } else { skipN++; skipK += w; } }
      res[c] = { bets: { calls: nn, right_pct: nn ? +(100 * k / nn).toFixed(1) : null, ci95: wilson(k, nn), net_c_per_bet: nn ? +(100 * (k / nn - 0.02 - 0.49)).toFixed(2) : null },
        skipped: { calls: skipN, right_pct: skipN ? +(100 * skipK / skipN).toFixed(1) : null, ci95: wilson(skipK, skipN) }, no_data: unknown }; }
    out.addenda = out.addenda || {};
    out.addenda[ADD17_NAME] = { registered_utc: A17.registered_utc, end_utc: A17.end_utc, groups: res }; }
  { const A18 = addendum18(), G = {};
    for (const p of preds) { if ((p.rule !== ADD18_RULE && p.rule !== ADD18_WIDE) || !p.pos || p.S / MIN + 16 > nowMin) continue; const m = cd[p.coin]; if (!m) continue;
      const R = ret(m, p.S / MIN, p.S / MIN + 14); if (R == null || R === 0) continue; const g = ((G[p.rule] ||= {})[p.coin] ||= [0, 0]); g[1]++; g[0] += p.pos * R > 0 ? 1 : 0; }
    const fmt = ([k, n]) => ({ calls: n, right_pct: n ? +(100 * k / n).toFixed(1) : null, ci95: wilson(k, n) }), grp = {};
    for (const r of [ADD18_RULE, ADD18_WIDE]) { const t = [0, 0]; grp[r] = {}; for (const c of COINS) { const v = (G[r] || {})[c] || [0, 0]; grp[r][c] = fmt(v); t[0] += v[0]; t[1] += v[1]; } grp[r].all = fmt(t); }
    out.addenda = out.addenda || {};
    out.addenda['5-min RSI(7) extreme fade (candidate)'] = { registered_utc: A18.registered_utc, end_utc: A18.end_utc, groups: grp }; }
  fs.writeFileSync(SUM, JSON.stringify(out, null, 1));
  console.log(`forward test: ${rows.length} new predictions, ${slots.length} scored slots`);
})();
