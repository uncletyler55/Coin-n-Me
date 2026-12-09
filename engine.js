// Cloud call engine: runs the dashboard's own 15-minute logic (from index.html) in Node on GitHub Actions,
// so a LONG/SHORT call is logged for every coin and every 15-minute slot even when no browser is open.
// Each slot's call uses only data from before the slot (same walk-forward the page uses), then it is graded
// against the market's own call for that slot. Results: data/calls/auto_calls.csv (append-only).
// Learned settings (signal weights, method choice) persist in data/engine/state.json.
'use strict';
process.env.TZ = process.env.TZ || 'America/New_York';   // times in logs and alerts in US Eastern, like the page
const fs = require('fs'), path = require('path');
const DIR = process.argv[2] || 'data';
const STATE = path.join(DIR, 'engine', 'state.json'), CSV = path.join(DIR, 'calls', 'auto_calls.csv');
const KEEP = ['cld_tune', 'cld_meth', 'cld_linkw', 'cld_auto_v1', 'cld_ntfy_last', 'cld_locks_v1'];

// --- minimal browser stand-ins: the page's drawing code runs but draws nothing ---
const el = () => new Proxy({ style: {}, classList: { toggle() {}, add() {}, remove() {} }, dataset: {}, addEventListener() {}, appendChild() {}, prepend() {}, remove() {}, querySelectorAll: () => [], clientWidth: 0, clientHeight: 0 },
  { get(t, k) { if (k in t) return t[k]; if (k === 'textContent' || k === 'innerHTML' || k === 'value' || k === 'name') return ''; if (typeof k === 'symbol' || k === 'then') return undefined; return el(); }, set(t, k, v) { t[k] = v; return true; } });
const els = {};
globalThis.document = { getElementById: id => els[id] || (els[id] = el()), querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, createElement: el, body: el(), hidden: true };
globalThis.window = globalThis;
globalThis.location = { protocol: 'file:', href: 'file:///engine' };   // 'file:' = don't try to read the repo over HTTP
globalThis.ResizeObserver = class { observe() {} };
globalThis.setInterval = () => 0;                                       // no timers: one pass per run
globalThis.WebSocket = class { constructor() { this.readyState = 0; } send() {} close() {} };  // live stream not needed here
globalThis.indexedDB = { open() { const r = {}; setTimeout(() => r.onerror && r.onerror()); return r; } };
globalThis.Notification = { permission: 'denied', requestPermission: async () => 'denied' };
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opt) => { const u = String(url); if (!/^https?:/i.test(u)) { try { const t = fs.readFileSync(path.join(process.cwd(), u.split('?')[0]), 'utf8'); return { ok: true, status: 200, text: async () => t, json: async () => JSON.parse(t) }; } catch (e) { return { ok: false, status: 404, text: async () => '', json: async () => ({}) }; } } return realFetch(url, opt); };
globalThis.__ENGINE = true;
if (!globalThis.navigator) Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'engine' }, configurable: true });
let saved = {};
try { saved = JSON.parse(fs.readFileSync(STATE, 'utf8')); } catch (e) {}
const ls = { ...saved };
globalThis.localStorage = { getItem: k => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: k => { delete ls[k]; } };

// --- 1-minute history: backfill up to 7 UTC days from Coinbase's public candles and keep one CSV per coin per day ---
const M1 = path.join(DIR, 'candles_1m'), HIST_DAYS = 7, PIDS = { BTC: 'BTC-USD', ETH: 'ETH-USD', SOL: 'SOL-USD', XRP: 'XRP-USD', HYPE: 'HYPE-USD' };
const M1HEAD = 'time_utc,time_local,open,high,low,close,volume,source';
const dayOf = t => new Date(t).toISOString().slice(0, 10);
const ET_FMT = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const etLocal = t => ET_FMT.format(new Date(t));   // 'YYYY-MM-DD HH:MM' in US Eastern (EST/EDT)
function readDay(sym, d) { try { return fs.readFileSync(path.join(M1, `${sym}_${d}.csv`), 'utf8').trim().split(/\r?\n/).slice(1).filter(Boolean); } catch (e) { return []; } }
function writeDay(sym, d, candles) {
  const m = new Map();
  for (const l of readDay(sym, d)) m.set(l.slice(0, 20), l);
  for (const c of candles) { const iso = new Date(c.t).toISOString().slice(0, 19) + 'Z'; m.set(iso, [iso, etLocal(c.t), c.o, c.h, c.l, c.c, c.v, 'Coinbase'].join(',')); }
  fs.mkdirSync(M1, { recursive: true });
  fs.writeFileSync(path.join(M1, `${sym}_${d}.csv`), M1HEAD + '\n' + [...m.keys()].sort().map(k => m.get(k)).join('\n') + '\n');
  return m.size;
}
async function cb1m(pid, startMs, endMs) {
  const u = `https://api.coinbase.com/api/v3/brokerage/market/products/${pid}/candles?start=${Math.floor(startMs / 1000)}&end=${Math.floor(endMs / 1000)}&granularity=ONE_MINUTE`;
  const r = await fetch(u); if (!r.ok) throw new Error('HTTP ' + r.status); const j = await r.json();
  return (j.candles || []).map(x => ({ t: +x.start * 1000, o: +x.open, h: +x.high, l: +x.low, c: +x.close, v: +x.volume })).filter(x => x.t);
}
async function backfill() {
  const now = Date.now(), today = dayOf(now); let req = 0, days = 0;
  for (const [sym, pid] of Object.entries(PIDS)) for (let k = HIST_DAYS; k >= 1; k--) {
    const d = dayOf(now - k * 86400e3); if (readDay(sym, d).length >= 1430) continue;      // that day is already complete
    const d0 = Date.parse(d + 'T00:00:00Z'), got = [];
    for (let a = d0; a < d0 + 86400e3; a += 300 * 60000) { try { got.push(...await cb1m(pid, a, Math.min(a + 300 * 60000, d0 + 86400e3))); } catch (e) {} req++; await new Promise(r => setTimeout(r, 150)); }
    if (got.length) { writeDay(sym, d, got); days++; }
  }
  console.log(`1-minute backfill: ${days} coin-days filled with ${req} requests`);
}


// --- pre-slot snapshot (run ~1 minute before each :00 :15 :30 :45): the readings the next slot's call would see, saved for learning ---
const SNAP_MODE = process.argv.includes('--snapshot');
async function snapshot(E) {
  const now = Date.now(), S = Math.ceil(now / 900000) * 900000, SCSV = path.join(DIR, 'slots', `readings_${new Date(S).toISOString().slice(0, 7)}.csv`);
  const head = 'slot_utc,slot_ms,coin,taken_utc,book_mix,book_imb_0.25,book_imb_0.5,book_imb_1,spread_bps,cvd_buy_usd,cvd_sell_usd,cvd_ratio,cvd_cover,open_interest,mark_price,funding_8h';
  fs.mkdirSync(path.dirname(SCSV), { recursive: true }); if (!fs.existsSync(SCSV)) fs.writeFileSync(SCSV, head + '\n');
  try { await E.loadOI(); } catch (e) {}
  const rows = [];
  for (const [id, sym, , , pid] of E.COINS) {
    await E.bookPoll(id, true); const st = E.bookStats(id);
    // aggressive buys/sells over the last 15 min from Coinbase public trades ('side' is the maker's side, so maker SELL = taker buy)
    let buy = 0, sell = 0, cover = 0;
    try { const seen = new Map(); let end = Math.floor(now / 1000), oldestSeen = Infinity;
      const add = (key, t, v, s) => { seen.set(key, { t, v, s }); if (t < oldestSeen) oldestSeen = t; };
      for (let k = 0; k < 15; k++) {   // newest 1,000 trades per request; page back until the 15 minutes are covered
        const r = await realFetch(`https://api.coinbase.com/api/v3/brokerage/market/products/${pid}/ticker?limit=1000&end=${end}`); if (!r.ok) break;
        const j = await r.json(), before = seen.size;
        let oldest = Infinity;
        for (const x of j.trades || []) { const t = Date.parse(x.time); if (t && t < oldest) oldest = t; if (t && t <= now && t >= now - 900000) add(x.trade_id, t, +x.price * +x.size, x.side); }
        if (seen.size === before || !isFinite(oldest) || oldest <= now - 900000) break;
        end = Math.floor(oldest / 1000); await new Promise(r => setTimeout(r, 120)); }
      // the Advanced Trade endpoint can't page back; fill the rest of the 15 minutes from Coinbase Exchange trades (cursor paging, also maker side)
      let after = null;
      for (let k = 0; k < 60 && oldestSeen > now - 900000; k++) {
        const r = await realFetch(`https://api.exchange.coinbase.com/products/${pid}/trades?limit=1000${after ? '&after=' + after : ''}`); if (!r.ok) break;
        const arr = await r.json(); if (!Array.isArray(arr) || !arr.length) break;
        let oldest = Infinity;
        for (const x of arr) { const t = Date.parse(x.time); if (t && t < oldest) oldest = t; if (t && t <= now && t >= now - 900000) add('x' + x.trade_id, t, +x.price * +x.size, String(x.side).toUpperCase()); }
        after = r.headers.get('cb-after'); if (!after || oldest <= now - 900000) break;
        await new Promise(r => setTimeout(r, 110)); }
      const tr = [...seen.values()].filter(x => x.v > 0);
      for (const x of tr) { if (x.s === 'SELL') buy += x.v; else if (x.s === 'BUY') sell += x.v; }
      if (tr.length) cover = Math.min(1, (now - tr.reduce((m, x) => Math.min(m, x.t), Infinity)) / 900000); } catch (e) {}
    const o = E.OI[sym], f = E.FUND.pred[sym] && E.FUND.pred[sym].HlPerp, mix = st ? 0.2 * st.bands[0].imb + 0.5 * st.bands[1].imb + 0.3 * st.bands[2].imb : null;
    rows.push([new Date(S).toISOString().slice(0, 16) + 'Z', S, sym, new Date().toISOString().slice(0, 19) + 'Z', mix == null ? '' : mix.toFixed(4), st ? st.bands[0].imb.toFixed(4) : '', st ? st.bands[1].imb.toFixed(4) : '', st ? st.bands[2].imb.toFixed(4) : '', st ? st.spread.toFixed(3) : '',
      Math.round(buy), Math.round(sell), buy + sell ? ((buy - sell) / (buy + sell)).toFixed(4) : '', cover.toFixed(2), o ? o.oi : '', o ? o.px : '', f ? f.r8.toFixed(7) : ''].join(','));
  }
  fs.appendFileSync(SCSV, rows.join('\n') + '\n');
  // on-chain check: Uniswap v3 pool prices and 15-min swap flow on Ethereum (read-only), next to the Coinbase price
  try { const U = await E.uniRead(), UCSV = path.join(DIR, 'onchain', `uniswap_${new Date(S).toISOString().slice(0, 7)}.csv`);
    fs.mkdirSync(path.dirname(UCSV), { recursive: true });
    if (!fs.existsSync(UCSV)) fs.writeFileSync(UCSV, 'slot_utc,slot_ms,coin,taken_utc,block,block_utc,pool,uniswap_price,coinbase_price,gap_bps,swaps_15m,buy_usd_15m,sell_usd_15m\n');
    const ur = Object.entries(U.coins).filter(([, c]) => !c.error).map(([sym, c]) => { const id = E.UNI_POOLS[sym].id, st = E.bookStats(id), cb = st && st.bb && st.ba ? (st.bb + st.ba) / 2 : E.nowPx(id);   // Coinbase order-book mid
      return [new Date(S).toISOString().slice(0, 16) + 'Z', S, sym, new Date(U.at).toISOString().slice(0, 19) + 'Z', U.block, new Date(U.blockTime).toISOString().slice(0, 19) + 'Z', c.pool,
        c.price.toFixed(2), cb ? cb.toFixed(2) : '', cb ? ((c.price / cb - 1) * 1e4).toFixed(1) : '', c.swaps ?? '', Math.round(c.buyUsd), Math.round(c.sellUsd)].join(','); });
    if (ur.length) fs.appendFileSync(UCSV, ur.join('\n') + '\n'); console.log(`uniswap check saved: ${ur.length}`);
  } catch (e) { console.error('uniswap check failed', e.message); }
  console.log(`pre-slot readings for ${new Date(S).toISOString().slice(11, 16)}Z saved: ${rows.length}`);
}

// --- load the page's script and expose what the engine needs ---
const html = fs.readFileSync(path.join(__dirname, 'index.html'), 'utf8');
let js = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>')).trimEnd();
if (!js.endsWith('}')) throw new Error('unexpected script layout');
js = js.slice(0, -1) + '\nglobalThis.__E={extraQueue,extraVerdict,EXTRA,EXTRA_CAP,EXTRA_ALLIN_CAP,keyQueue,KEY_CAP,pmMaxPrice,PM_KEY_HIT,PM_ALLIN_CAP,keyGroup,loadFear6,get FEAR6(){return FEAR6},swingSignal,uniRead,UNI_POOLS,nowPx,get busy(){return busy},get autoLog(){return autoLog},recTick,refresh,cache,cache1m,methSel,bookPoll,bookStats,COINS,FUND,loadFunding,get swLog(){return swLog},swingTick,loadSwing,OI,loadOI,recNow,call15,fmtP,get alog(){return alog}};\n}';
(async () => { if (!SNAP_MODE) { try { await backfill(); } catch (e) { console.error('backfill failed', e.message); } } new Function(js)(); main().catch(e => { console.error(e); process.exit(1); }); })();

async function main() {
  const E = globalThis.__E, t0 = Date.now();
  if (SNAP_MODE) { await new Promise(r => setTimeout(r, 300)); try { await E.loadFunding(true); } catch (e) {} await snapshot(E); process.exit(0); }
  await new Promise(r => setTimeout(r, 500));
  while (E.busy && Date.now() - t0 < 150000) await new Promise(r => setTimeout(r, 500));   // the page's start-up refresh
  const got = Object.entries(E.cache1m).map(([id, v]) => `${id} ${v && v.c ? v.c.length : 0} one-minute candles`).join(', ');
  console.log('data:', got || 'none');
  E.recTick();                                       // walk-forward + log every finished slot not logged yet
  for (const [id] of E.COINS) { try { E.call15(id); } catch (e) {} }   // fix this slot's official call (same one the page shows)

  // save the live 1-minute candles into today's and yesterday's files
  for (const [id, sym] of E.COINS) { const c = (E.cache1m[id] && E.cache1m[id].c) || [], now = Date.now();
    for (const d of [dayOf(now - 86400e3), dayOf(now)]) { const part = c.filter(x => dayOf(x.t) === d && x.t + 60000 <= now); if (part.length) writeDay(sym, d, part); } }

  // official order book snapshot (Coinbase public product book) for the record; the page streams it live
  const BCSV = path.join(DIR, 'book', `book_${new Date().toISOString().slice(0, 10)}.csv`);
  fs.mkdirSync(path.dirname(BCSV), { recursive: true });
  if (!fs.existsSync(BCSV)) fs.writeFileSync(BCSV, 'time_utc,coin,mid,spread_bps,bids_usd_0.5pct,asks_usd_0.5pct,imbalance_0.25pct,imbalance_0.5pct,imbalance_1pct,buy_wall,sell_wall,source\n');
  let nb = 0;
  for (const [id, sym] of E.COINS) {
    await E.bookPoll(id, true); const st = E.bookStats(id); if (!st) continue; nb++;
    const b = st.bands;
    fs.appendFileSync(BCSV, [new Date().toISOString().slice(0, 19) + 'Z', sym, st.mid.toFixed(6), st.spread.toFixed(3), b[1].bid.toFixed(0), b[1].ask.toFixed(0), b[0].imb.toFixed(4), b[1].imb.toFixed(4), b[2].imb.toFixed(4), st.wb ? st.wb.p.toFixed(6) : '', st.wa ? st.wa.p.toFixed(6) : '', 'coinbase_product_book'].join(',') + '\n');
  }
  console.log(`order book snapshots saved: ${nb}`);

  // futures funding rates (Hyperliquid, Binance, Bybit via Hyperliquid's public API; Coinbase International)
  if (!Object.keys(E.FUND.pred).length) { try { await E.loadFunding(true); } catch (e) {} }
  const FCSV = path.join(DIR, 'funding', `funding_${new Date().toISOString().slice(0, 7)}.csv`);
  fs.mkdirSync(path.dirname(FCSV), { recursive: true });
  if (!fs.existsSync(FCSV)) fs.writeFileSync(FCSV, 'time_utc,coin,venue,rate,interval_h,rate_8h_pct,apr_pct,next_funding_utc\n');
  const ft = new Date().toISOString().slice(0, 16) + 'Z', names = { HlPerp: 'Hyperliquid', BinPerp: 'Binance', BybitPerp: 'Bybit' }, fr = [];
  for (const [, sym] of E.COINS) {
    for (const [k, x] of Object.entries(E.FUND.pred[sym] || {})) fr.push([ft, sym, names[k], x.r, x.ih, (x.r8 * 100).toFixed(5), (x.apr * 100).toFixed(2), x.next ? new Date(x.next).toISOString().slice(0, 16) + 'Z' : ''].join(','));
    const c = E.FUND.intx[sym]; if (c) fr.push([ft, sym, 'Coinbase International', c.r, c.ih, (c.r8 * 100).toFixed(5), (c.apr * 100).toFixed(2), ''].join(','));
  }
  if (fr.length) fs.appendFileSync(FCSV, fr.join('\n') + '\n');
  console.log(`funding rates saved: ${fr.length}`);

  // swing recommendation for this 15-minute slot (LONG/SHORT with entry, stop, target); the page merges and grades these
  try { await E.loadSwing(false); E.swingTick(); } catch (e) {}
  const SCSV = path.join(DIR, 'calls', 'swing_calls.csv');
  fs.mkdirSync(path.dirname(SCSV), { recursive: true });
  let sText = ''; try { sText = fs.readFileSync(SCSV, 'utf8'); } catch (e) {}
  if (!sText) fs.writeFileSync(SCSV, 'coin,slot,time_utc,call,method,setup,entry,stop,target,score,low_confidence\n');
  const sHave = new Set(sText.trim().split(/\r?\n/).slice(1).map(l => { const v = l.split(','); return v[0] + '|' + v[1]; }));
  const sw = E.swLog.filter(x => x.q && !sHave.has(x.sym + '|' + x.slot)).map(x => [x.sym, x.slot, new Date(x.t).toISOString().slice(0, 19) + 'Z', x.side, `"${String(x.method || '').replace(/"/g, "'")}"`, `"${String(x.type || '').replace(/"/g, "'")}"`, x.entry, x.stop, x.target, x.score, x.low ? 1 : 0].join(','));
  if (sw.length) fs.appendFileSync(SCSV, sw.join('\n') + '\n');
  console.log(`swing calls saved: ${sw.length}`);

  // open interest (Hyperliquid) every run, so the page and the replay have its history
  try { if (!Object.keys(E.OI).length) await E.loadOI(); } catch (e) {}
  const OCSV = path.join(DIR, 'derivs', `oi_${new Date().toISOString().slice(0, 7)}.csv`);
  fs.mkdirSync(path.dirname(OCSV), { recursive: true });
  if (!fs.existsSync(OCSV)) fs.writeFileSync(OCSV, 'time_utc,coin,open_interest,mark_price,oi_usd,funding_hourly,source\n');
  const orows = Object.entries(E.OI).map(([sym, o]) => [new Date(o.t).toISOString().slice(0, 19) + 'Z', sym, o.oi, o.px, Math.round(o.usd), o.fund, 'hyperliquid'].join(','));
  if (orows.length) fs.appendFileSync(OCSV, orows.join('\n') + '\n');
  console.log(`open interest saved: ${orows.length}`);

  // phone alerts through ntfy (free, no account): set a GitHub secret NTFY_TOPIC to a hard-to-guess name and subscribe to it in the ntfy app.
  // Default: alerts, setups and key moments only. NTFY_MODE=calls also sends every slot's three calls in one message.
  const topic = (process.env.NTFY_TOPIC || '').trim();
  if (topic) {
    const send = async (title, body, prio, tags, click) => { try { const q = new URLSearchParams({ title, priority: String(prio), tags }); if (click) q.set('click', click);   // query params, so titles with ▲ ▼ · are safe (HTTP headers must be Latin-1)
      const r = await realFetch('https://ntfy.sh/' + encodeURIComponent(topic) + '?' + q, { method: 'POST', body }); return r.ok; } catch (e) { return false; } };
    const last = +(ls.cld_ntfy_last || 0), S0 = Math.floor(Date.now() / 900000) * 900000, msgs = [];
    const CORE3 = ['BTC', 'ETH', 'SOL'];   // XRP and HYPE are watch-only (2026-12-08): recorded, never alerted
    for (const a of E.alog.filter(a => a.t > last && Date.now() - a.t < 30 * 60000 && CORE3.includes(a.sym))) msgs.push(['Alert: ' + a.sym, a.msg, 4, 'rotating_light']);
    const setups = [];
    for (const [id, sym] of E.COINS) { const R = E.recNow[id]; if (!R || !CORE3.includes(sym)) continue;
      if (R.SS && R.SS.state === 'ready') setups.push(`${sym} ${R.SS.dir > 0 ? 'LONG' : 'SHORT'} sweep setup: ${R.SS.why}`);
      if (R.BF && R.BF.state === 'ready') setups.push(`${sym} ${R.BF.dir > 0 ? 'LONG' : 'SHORT'} Bollinger fade: ${R.BF.why}`); }
    if (S0 > last) {
      if (setups.length) msgs.push(['Setup ready', setups.join('\n'), 4, 'dart']);
      // key moments (the priority calls): a slot that opens after a 30-min move >= 2 sd; sent whenever one happens
      try { if (E.keyQueue(Math.floor(Date.now() / 900000) * 900000).some(x => x.S === Math.floor(Date.now() / 900000) * 900000)) await E.loadFear6(); } catch (e) {}   // fear reading for the Rule 5 verdict
      { const S1 = Math.floor(Date.now() / 900000) * 900000, Q = E.keyQueue(S1);   // only the first KEY_CAP key moments of the day (ET); one message each, ready to act on
        const hm = t => new Date(t).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
        const NAME = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana' }, late = Math.floor((Date.now() - S1) / 60000);
        Q.forEach((x, i) => { if (x.S !== S1 || i >= E.KEY_CAP) return; const q = E.swingSignal(E.cache1m[x.id].c, S1), side = x.dir > 0 ? 'UP' : 'DOWN';
          // Rule 5 (candidate, forward-test addendum 10): bet only if UP on a down day (A) or fear market (F); skip "neither"
          let g = null; try { g = E.keyGroup(x.id, S1, q); } catch (e) {}
          const r5 = !g || !g.known ? null : (g.A || g.F), grp = !g || !g.known ? 'group unknown (data missing)' : g.A && g.F ? 'UP on a down day + fear market' : g.A ? 'UP on a down day' : g.F ? 'fear market' : 'neither strong type';
          if (r5 === false) { msgs.push([`${x.sym} ${side} · key moment ${i + 1} of ${E.KEY_CAP} · Rule 5: SKIP`,
            [`Window ${hm(S1)}–${hm(S1 + 900000)} ET. Rule 5 says skip: this key moment is ${grp}.`, `"Neither" key moments were right about 53% in backtests and lost money after fees in both periods.`].join('\n'),
            3, 'no_entry_sign', 'https://uncletyler55.github.io/Coin-n-Me/', { S: S1, sym: x.sym, side, rank: i + 1, verdict: 'SKIP', group: grp }]); return; }
          msgs.push([`${x.sym} ${x.dir > 0 ? '▲' : '▼'} ${side} · key moment ${i + 1} of ${E.KEY_CAP} · ${r5 ? 'Rule 5: BET' : 'Rule 5: check card'}`,
            [`Window ${hm(S1)}–${hm(S1 + 900000)} ET. ${r5 ? `Rule 5 says bet: ${grp} (candidate rule, being forward-tested).` : `Rule 5 verdict unavailable: ${grp}. Check the card.`}`,
             `Coinbase app → Predictions → ${NAME[x.sym] || x.sym} → 15 min → buy ${side}.`,
             `Worth it only up to ${Math.round(100 * E.PM_ALLIN_CAP)}¢ ALL-IN per contract: the total on the order preview (price + fees + markup). Higher than that: skip.`,
             late >= 3 ? `This alert is ${late} min late: skip it unless the price is still under that limit.` : `Bet now: every minute you wait costs about 0.3¢ per contract.`,
             `Why: last 30 min ${q.r30 > 0 ? '+' : ''}${(q.r30 * 100).toFixed(2)}% (${Math.abs(q.z).toFixed(1)}× normal); fading it. Key moments were right about 53% on Kalshi results. Roughly break-even, so keep bets small.`].join('\n'),
            5, x.dir > 0 ? 'arrow_up' : 'arrow_down', 'https://uncletyler55.github.io/Coin-n-Me/', { S: S1, sym: x.sym, side, rank: i + 1, verdict: r5 ? 'BET' : 'CHECK', group: grp }]); }); }
      // extra signals (XRP, HYPE; separate from Rule 5, unproven): only "Extra: BET" is sent, at normal priority
      try { const S1 = Math.floor(Date.now() / 900000) * 900000, hm = t => new Date(t).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' }), late = Math.floor((Date.now() - S1) / 60000);
        for (const id of E.EXTRA) { const C1 = E.cache1m[id]; if (!C1 || !C1.c) continue; const q = E.swingSignal(C1.c, S1); if (!q || !q.key) continue;
          try { await E.loadFear6(); } catch (e) {}
          const v = E.extraVerdict(id, S1, q); if (!v || !v.bet) continue; const sym = { ripple: 'XRP', hyperliquid: 'HYPE' }[id], side = q.dir > 0 ? 'UP' : 'DOWN', cap = Math.round(100 * E.EXTRA_ALLIN_CAP);
          const grp = v.g.A && v.g.F ? 'UP on a down day + fear market' : v.g.A ? 'UP on a down day' : 'fear market';
          msgs.push([`EXTRA ${sym} ${q.dir > 0 ? '▲' : '▼'} ${side} · ${v.n} of ${E.EXTRA_CAP} · unproven`,
            [`Window ${hm(S1)}–${hm(S1 + 900000)} ET. Extra signal (separate from Rule 5): ${grp}.`,
             `Coinbase app → Predictions → ${sym === 'HYPE' ? 'Hyperliquid' : 'XRP'} → 15 min → buy ${side}.`,
             `Only up to ${cap}¢ ALL-IN per contract (stricter than Rule 5). Backtest about 53.5% right: close to break-even, keep it small.`,
             late >= 3 ? `This alert is ${late} min late: skip unless the price is still under ${cap}¢.` : 'Being forward-tested (addendum 17).'].join('\n'),
            3, q.dir > 0 ? 'arrow_up' : 'arrow_down', 'https://uncletyler55.github.io/Coin-n-Me/', { S: S1, sym, side, rank: v.n, verdict: 'EXTRA BET', group: grp }]); } } catch (e) {}
      if ((process.env.NTFY_MODE || 'keys') === 'calls') {
        const lines = E.COINS.filter(c => CORE3.includes(c[1])).map(([id, sym]) => { const k = E.call15(id); return k ? `${sym} ${k.side} · entry ${E.fmtP(k.entry)} · stop ${E.fmtP(k.stop)} · target ${E.fmtP(k.target)}` : `${sym}: no call`; });
        const hm = t => new Date(t).toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });
        msgs.push([`15-min calls ${hm(S0)}–${hm(S0 + 900000)} ET`, lines.join('\n'), 2, 'chart_with_upwards_trend']);
      }
    }
    let sent = 0; const alog = [];
    for (const [t, b, p, g, k, meta] of msgs) { const ok = await send(t, b, p, g, k); if (ok) sent++;
      if (meta) alog.push([new Date(meta.S).toISOString().slice(0, 16) + 'Z', meta.S, meta.sym, meta.rank, meta.side, meta.verdict, JSON.stringify(meta.group), ok ? 'sent' : 'failed', new Date().toISOString()].join(',')); }
    // alert status log (for the forward test: every key-moment alert, BET/SKIP verdict and whether it went out). No message text or topic is stored.
    if (alog.length) { try { const f = path.join(DIR, 'forward', 'alert_log.csv'); if (!fs.existsSync(f)) fs.writeFileSync(f, 'slot_utc,slot_ms,coin,rank,side,rule5,group,status,logged_utc\n'); fs.appendFileSync(f, alog.join('\n') + '\n'); } catch (e) {} }
    if (sent === msgs.length) ls.cld_ntfy_last = String(Date.now());
    console.log(`phone alerts sent: ${sent}${sent < msgs.length ? ` (${msgs.length - sent} failed, will retry next run)` : ''}`);
  }

  // append new calls to the CSV (never rewrite old rows)
  fs.mkdirSync(path.dirname(CSV), { recursive: true });
  const head = 'coin,slot_ms,slot_utc,call,method,market,correct,confidence';
  let have = new Set(), text = '';
  try { text = fs.readFileSync(CSV, 'utf8'); for (const l of text.trim().split(/\r?\n/).slice(1)) { const v = l.split(','); have.add(v[0] + '|' + v[1]); } } catch (e) {}
  const rows = E.autoLog.filter(x => !have.has(x.sym + '|' + x.S)).sort((a, b) => a.S - b.S)
    .map(x => [x.sym, x.S, new Date(x.S).toISOString().slice(0, 16) + 'Z', x.call, `"${String(x.m || '').replace(/"/g, "'")}"`, x.mk, x.ok ? 1 : 0, x.conf == null ? '' : x.conf].join(','));
  if (!text) fs.writeFileSync(CSV, head + '\n');
  if (rows.length) fs.appendFileSync(CSV, rows.join('\n') + '\n');

  // daily summary (US Eastern days), rebuilt from the full call record; the day in progress is left out
  try {
    const all = fs.readFileSync(CSV, 'utf8').trim().split(/\r?\n/).slice(1).map(l => { const v = l.match(/("[^"]*"|[^,]*)(,|$)/g).map(x => x.replace(/,$/, '').replace(/^"|"$/g, '')); return { coin: v[0], S: +v[1], call: v[3], mk: v[5], ok: v[6] === '1' }; });
    const etDay = t => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(t));
    const today = etDay(Date.now()), g = {};
    all.sort((a, b) => a.S - b.S);
    for (const x of all) { const d = etDay(x.S); if (d >= today) continue; const k = d + '|' + x.coin; const o = g[k] || (g[k] = { d, coin: x.coin, n: 0, w: 0, ln: 0, lw: 0, sn: 0, sw: 0, ws: 0, ls: 0, cw: 0, cl: 0 }); o.n++; if (x.ok) o.w++; o.cw = x.ok ? o.cw + 1 : 0; o.cl = x.ok ? 0 : o.cl + 1; o.ws = Math.max(o.ws, o.cw); o.ls = Math.max(o.ls, o.cl); if (x.call === 'LONG') { o.ln++; if (x.ok) o.lw++; } else { o.sn++; if (x.ok) o.sw++; } }
    const lines = Object.values(g).sort((a, b) => (a.d + a.coin).localeCompare(b.d + b.coin)).map(o => [o.d, o.coin, o.n, o.w, (o.w / o.n * 100).toFixed(1), o.lw, o.ln, o.sw, o.sn, o.ws, o.ls].join(','));
    fs.writeFileSync(path.join(DIR, 'calls', 'daily_summary.csv'), 'date_et,coin,calls,right,pct_right,long_right,long_calls,short_right,short_calls,longest_win_streak,longest_loss_streak\n' + lines.join('\n') + (lines.length ? '\n' : ''));
    console.log(`daily summary: ${lines.length} coin-days`);
  } catch (e) { console.error('daily summary failed', e.message); }

  // weekly simulation: replay the recorded week through this same logic and test prediction theories (results shown on the page)
  try { const lp = path.join(DIR, 'sim', 'latest.json'); let age = Infinity; try { age = Date.now() - Date.parse(JSON.parse(fs.readFileSync(lp, 'utf8')).at); } catch (e) {}
    if (age > 7 * 86400e3) { require('child_process').execFileSync(process.execPath, [path.join(__dirname, 'tools', 'simulate.js'), path.resolve(DIR, '..')], { stdio: 'inherit', timeout: 240000 }); } } catch (e) { console.error('simulation failed', e.message); }

  // keep only the small learned settings (the CSV is the record)
  const out = {};
  for (const k of KEEP) if (k in ls) out[k] = ls[k];
  if (out.cld_auto_v1) { try { out.cld_auto_v1 = JSON.stringify(JSON.parse(out.cld_auto_v1).slice(-600)); } catch (e) { delete out.cld_auto_v1; } }
  fs.mkdirSync(path.dirname(STATE), { recursive: true });
  fs.writeFileSync(STATE, JSON.stringify(out));
  const all = E.autoLog.slice(-288), w = all.filter(x => x.ok).length;
  console.log(`logged ${rows.length} new slot calls; last ${all.length} calls ${all.length ? Math.round(w / all.length * 100) : 0}% right; methods ${JSON.stringify(E.methSel)}`);
  process.exit(0);
}
