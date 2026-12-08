// Live listener: runs the dashboard's own live-stream code (from index.html) in Node on GitHub Actions for the whole
// recorder run, so the readings a browser tab collects continuously (order-book pressure, taker buy/sell flow (CVD),
// OKX liquidations) are captured 24/7 without the page being open.
// Every minute it saves the last reading taken before each 15-minute slot to data/stream/readings_YYYY-MM-DD.json
// (same fields as the page's data/page files). The page and the cloud engine load both folders.
// Also logs, at S+60 s, Coinbase taker flow over [S, S+60 s) for research (data/stream/s60_*.json).
// Needs Node 22+ (built-in WebSocket). Usage: node tools/live_listener.js <data dir> <seconds to run>
'use strict';
process.env.TZ = process.env.TZ || 'America/New_York';
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..'), DIR = path.resolve(process.argv[2] || 'data'), RUN_S = +(process.argv[3] || 3600);
const OUT = path.join(DIR, 'stream'); fs.mkdirSync(OUT, { recursive: true });
if (typeof WebSocket === 'undefined') { console.error('live listener: this Node has no WebSocket (needs Node 22+)'); process.exit(1); }

// --- minimal browser stand-ins (as in engine.js), but with real timers and real WebSockets ---
const el = () => new Proxy({ style: {}, classList: { toggle() {}, add() {}, remove() {}, contains: () => false }, dataset: {}, addEventListener() {}, appendChild() {}, prepend() {}, remove() {}, querySelectorAll: () => [], clientWidth: 0, clientHeight: 0 },
  { get(t, k) { if (k in t) return t[k]; if (k === 'textContent' || k === 'innerHTML' || k === 'value' || k === 'name') return ''; if (typeof k === 'symbol' || k === 'then') return undefined; return el(); }, set(t, k, v) { t[k] = v; return true; } });
const els = {};
globalThis.document = { getElementById: id => els[id] || (els[id] = el()), querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, createElement: el, body: el(), hidden: true };
globalThis.window = globalThis;
globalThis.location = { protocol: 'file:', href: 'file:///listener', hostname: '', pathname: '/' };
globalThis.ResizeObserver = class { observe() {} };
globalThis.indexedDB = { open() { const r = {}; setTimeout(() => r.onerror && r.onerror()); return r; } };
globalThis.Notification = { permission: 'denied', requestPermission: async () => 'denied' };
if (!globalThis.navigator) Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'listener' }, configurable: true });
const ls = {};
globalThis.localStorage = { getItem: k => (k in ls ? ls[k] : null), setItem: (k, v) => { ls[k] = String(v); }, removeItem: k => { delete ls[k]; } };
globalThis.sessionStorage = globalThis.localStorage;
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, opt) => { const u = String(url); if (!/^https?:/i.test(u)) { try { const t = fs.readFileSync(path.join(ROOT, u.split('?')[0]), 'utf8'); return { ok: true, status: 200, text: async () => t, json: async () => JSON.parse(t) }; } catch (e) { return { ok: false, status: 404, text: async () => '', json: async () => ({}) }; } } return realFetch(url, opt); };
globalThis.__LISTENER = true;
process.on('uncaughtException', e => console.error('listener error (continuing):', e && e.message));
process.on('unhandledRejection', e => console.error('listener rejection (continuing):', e && e.message));

// --- load the page's script; expose the live readings ---
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
let js = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>')).trimEnd();
if (!js.endsWith('}')) throw new Error('unexpected script layout');
js = js.slice(0, -1) + '\nglobalThis.__L={get bookHist(){return bookHist},get cvdHist(){return cvdHist},srcLog,COINS,CVD,nowPx};\n}';
new Function(js)();
const L = globalThis.__L;

// --- every minute: save the pre-slot readings of the last 6 hours, merged into one file per UTC day ---
function save() {
  const since = Date.now() - 6 * 3600e3, byDay = {};
  for (const [, sym] of L.COINS) {
    const B = L.bookHist[sym] || {}, C = L.cvdHist[sym] || {};
    for (const S of new Set([...Object.keys(B), ...Object.keys(C)].map(Number))) {
      if (!(S >= since) || S > Date.now() + 900000) continue;
      const b = B[S], c = C[S], r = { S, sym, mix: b ? b.mix : null, d5: b ? b.d5 : null, r15: c ? c.r15 : null, r60: c ? c.r60 : null, liq: c ? c.liq : null, src: 'cloud-stream' };
      if (r.mix == null && r.r15 == null && r.r60 == null && r.liq == null) continue;
      (byDay[new Date(S).toISOString().slice(0, 10)] ||= []).push(r);
    }
  }
  let n = 0;
  for (const [d, rows] of Object.entries(byDay)) {
    const f = path.join(OUT, `readings_${d}.json`); let cur = { rows: [] };
    try { cur = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {}
    const m = new Map((cur.rows || []).map(x => [x.sym + '|' + x.S, x]));
    for (const r of rows) { const o = m.get(r.sym + '|' + r.S) || {}; m.set(r.sym + '|' + r.S, Object.fromEntries(Object.entries({ ...o, ...r }).map(([k, v]) => [k, v == null ? o[k] ?? null : v]))); n++; }
    const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ rows: [...m.values()].sort((a, b) => a.S - b.S || a.sym.localeCompare(b.sym)) })); fs.renameSync(tmp, f);
  }
  const st = {}; for (const k of ['Coinbase live stream', 'Coinbase Exchange live stream', 'Coinbase order book stream', 'OKX liquidations']) if (L.srcLog[k]) st[k] = { ok: !!L.srcLog[k].ok, at: new Date(L.srcLog[k].at || 0).toISOString() };
  fs.writeFileSync(path.join(OUT, 'status.json'), JSON.stringify({ updated_utc: new Date().toISOString(), rows_saved: n, sources: st }, null, 1));
}
setInterval(() => { try { save(); } catch (e) { console.error('save failed', e.message); } }, 60000);
// --- research log at S+60 s (decision time of the "revised logic" challenger; paper only, no bets) ---
// For every coin and every slot: aggressive (taker) buy/sell USD volume on Coinbase in [S, S+60 s) and the trade price at S+60 s.
// Saved to data/stream/s60_YYYY-MM-DD.json. Kalshi quotes are NOT fetched (Kalshi's Developer Agreement limits storing and sharing
// API data to members' own trading; switched off 2026-12-08 before any capture ran). Key moments are joined from data/forward/predictions.csv.
const s60done = new Set();
async function captureS60(S) {
  const at = Date.now(), rows = [];
  for (const [id, sym] of L.COINS) {
    const a = L.CVD[id] || [], b = a.find(x => x.t === S) || null, buy = b ? b.buy : 0, sell = b ? b.sell : 0;
    rows.push({ S, sym, captured_ms: at, taker_buy_usd: +buy.toFixed(2), taker_sell_usd: +sell.toFixed(2), trades: b ? b.n : 0,
      F: buy + sell > 0 ? +((buy - sell) / (buy + sell)).toFixed(4) : null, flow_complete: !!(b && b.n > 0 && L.srcLog['Coinbase live stream'] && L.srcLog['Coinbase live stream'].ok),
      px: (() => { try { return L.nowPx(id); } catch (e) { return null; } })() });
  }
  const f = path.join(OUT, `s60_${new Date(S).toISOString().slice(0, 10)}.json`); let cur = { rows: [] };
  try { cur = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) {}
  const mp = new Map((cur.rows || []).map(x => [x.sym + '|' + x.S, x])); for (const r of rows) mp.set(r.sym + '|' + r.S, r);
  const tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify({ rows: [...mp.values()].sort((a, b) => a.S - b.S || a.sym.localeCompare(b.sym)) })); fs.renameSync(tmp, f);
}
setInterval(() => { const S = Math.floor((Date.now() - 60000) / 900000) * 900000, late = Date.now() - (S + 60000);
  if (late >= 0 && late < 30000 && !s60done.has(S)) { s60done.add(S); captureS60(S).catch(e => console.error('s60 capture failed', e.message)); } }, 1000);

setTimeout(() => { try { save(); } catch (e) {} console.log('live listener: stopping after', RUN_S, 's'); process.exit(0); }, RUN_S * 1000);
console.log('live listener: started, running', RUN_S, 's');
