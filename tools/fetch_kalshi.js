// Fetches Kalshi's 15-minute up/down markets (KXBTC15M / KXETH15M / KXSOL15M) for the windows in data/kalshi/windows.csv:
// the market (result, strike) and its 1-minute candles (yes bid/ask, traded price) from 2 minutes before the window opens to its end.
// Read-only public market data; no account or key. Usage: node tools/fetch_kalshi.js [limit]
'use strict';
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..', 'data', 'kalshi'), OUT = path.join(DIR, 'kalshi_windows.jsonl');
const BASE = 'https://api.elections.kalshi.com/trade-api/v2', SER = { BTC: 'KXBTC15M', ETH: 'KXETH15M', SOL: 'KXSOL15M' };
const LIMIT = +(process.argv[2] || 0), sleep = ms => new Promise(r => setTimeout(r, ms));
const MON = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
function eventTicker(coin, closeUnix) {   // series-YYMONDDHHMM with the window's close time in US Eastern
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', year: '2-digit', month: 'numeric', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date(closeUnix * 1000)).map(x => [x.type, x.value]));
  return `${SER[coin]}-${p.year}${MON[+p.month - 1]}${p.day}${String(+p.hour % 24).padStart(2, '0')}${p.minute}`; }
let calls = 0;
async function get(url) {
  for (let k = 0; k < 6; k++) { calls++;
    try { const r = await fetch(url, { headers: { Accept: 'application/json' } });
      if (r.status === 429) { await sleep(2000 * (k + 1)); continue; }
      if (r.status === 404) return { status: 404, j: null };
      const t = await r.text(); let j = null; try { j = JSON.parse(t); } catch (e) {}
      return { status: r.status, j, t: j ? null : t.slice(0, 200) }; }
    catch (e) { await sleep(1000 * (k + 1)); } }
  return { status: 0, j: null };
}
const num = x => x == null || x === '' ? null : +x;
(async () => {
  fs.mkdirSync(DIR, { recursive: true });
  const lines = fs.readFileSync(path.join(DIR, 'windows.csv'), 'utf8').trim().split('\n'), head = lines[0].split(',');
  let W = lines.slice(1).map(l => Object.fromEntries(l.split(',').map((v, i) => [head[i], v])));
  const done = new Set(fs.existsSync(OUT) ? fs.readFileSync(OUT, 'utf8').trim().split('\n').filter(Boolean).map(l => { const o = JSON.parse(l); return o.coin + '|' + o.start; }) : []);
  W = W.filter(w => !done.has(w.coin + '|' + w.start_unix)); if (LIMIT) W = W.slice(0, LIMIT);
  console.log(`windows to fetch: ${W.length} (already have ${done.size})`);
  let n = 0, found = 0;
  for (const w of W) {
    const start = +w.start_unix, close = start + 900, ev = eventTicker(w.coin, close), rec = { coin: w.coin, start, our_call: w.our_call, key: +w.key, z: w.z === '' ? null : +w.z, period: w.period, coinbase_result: w.coinbase_result, event: ev };
    let m = null, src = null;
    for (const [p, s] of [[`/markets?event_ticker=${ev}`, 'live'], [`/historical/markets?event_ticker=${ev}`, 'historical']]) {
      const r = await get(BASE + p); const arr = r.j && r.j.markets; if (arr && arr.length) { m = arr[0]; src = s; break; } }
    if (m) {
      found++;
      Object.assign(rec, { ticker: m.ticker, src, result: m.result, floor_strike: num(m.floor_strike), open_time: m.open_time, close_time: m.close_time, title: m.title || m.yes_sub_title || null });
      const q = `start_ts=${start - 120}&end_ts=${close}&period_interval=1`;
      let r = await get(`${BASE}/series/${SER[w.coin]}/markets/${m.ticker}/candlesticks?${q}`);
      if (!(r.j && r.j.candlesticks && r.j.candlesticks.length)) r = await get(`${BASE}/historical/markets/${m.ticker}/candlesticks?${q}`);
      const cs = (r.j && r.j.candlesticks) || [];
      const g = (o, k) => o ? (o[k + '_dollars'] ?? o[k]) : null;   // live endpoint: *_dollars; historical: plain names
      rec.candles = cs.map(c => ({ t: c.end_period_ts, bid_o: num(g(c.yes_bid, 'open')), bid_c: num(g(c.yes_bid, 'close')), ask_o: num(g(c.yes_ask, 'open')), ask_c: num(g(c.yes_ask, 'close')),
        px_o: num(g(c.price, 'open')), px_mean: num(g(c.price, 'mean')), px_c: num(g(c.price, 'close')), vol: num(c.volume_fp ?? c.volume) }));
      rec.candle_status = r.status; if (process.env.KALSHI_RAW) rec.raw = cs.slice(0, 4);
    }
    fs.appendFileSync(OUT, JSON.stringify(rec) + '\n'); n++;
    if (n % 200 === 0) console.log(`${n}/${W.length} done, ${found} markets found, ${calls} requests`);
    await sleep(80);
  }
  console.log(`finished: ${n} windows, ${found} markets found, ${calls} requests`);
})();
