// One-off: download Coinbase 1-minute candles for a date range into data/archive_1m/ (UTC days).
// Kept apart from data/candles_1m so the dashboard, the replay and the weekly simulation never load them:
// these dates are held out for out-of-sample confirmation. Usage: node tools/fetch_archive.js 2026-10-01 2026-11-28
'use strict';
const fs = require('fs'), path = require('path');
const [from, to, folder = 'archive_1m'] = process.argv.slice(2); const OUT = path.join(__dirname, '..', 'data', folder);
const PIDS = { BTC: 'BTC-USD', ETH: 'ETH-USD', SOL: 'SOL-USD', XRP: 'XRP-USD', HYPE: 'HYPE-USD' }; fs.mkdirSync(OUT, { recursive: true });
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function get(pid, a, b) { for (let k = 0; k < 4; k++) { try { const r = await fetch(`https://api.coinbase.com/api/v3/brokerage/market/products/${pid}/candles?start=${a / 1000}&end=${b / 1000}&granularity=ONE_MINUTE`); if (r.ok) return ((await r.json()).candles || []); } catch (e) {} await sleep(1000 * (k + 1)); } return []; }
(async () => {
  let days = 0, rows = 0;
  for (let d = Date.parse(from + 'T00:00:00Z'); d <= Date.parse(to + 'T00:00:00Z'); d += 86400e3) {
    const ds = new Date(d).toISOString().slice(0, 10);
    for (const [sym, pid] of Object.entries(PIDS)) {
      const f = path.join(OUT, `${sym}_${ds}.csv`); if (fs.existsSync(f) && fs.readFileSync(f, 'utf8').split('\n').length > 1400) continue;
      const m = new Map();
      for (let a = d; a < d + 86400e3; a += 300 * 60000) { for (const x of await get(pid, a, Math.min(a + 300 * 60000, d + 86400e3))) m.set(+x.start, x); await sleep(120); }
      const lines = [...m.keys()].sort((p, q) => p - q).map(s => { const x = m.get(s), iso = new Date(s * 1000).toISOString().slice(0, 19) + 'Z'; return [iso, x.open, x.high, x.low, x.close, x.volume].join(','); });
      fs.writeFileSync(f, 'time_utc,open,high,low,close,volume\n' + lines.join('\n') + '\n'); days++; rows += lines.length;
    }
    console.log(ds, 'done');
  }
  console.log(`archive: ${days} coin-days, ${rows} candles`);
})();
