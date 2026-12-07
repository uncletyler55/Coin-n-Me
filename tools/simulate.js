// Weekly simulation: replays the recorded 1-minute history through the dashboard's own 15-minute logic (index.html),
// then tests prediction theories against what the market did next. Usage: node tools/simulate.js [repoDir]
// Writes data/sim/sim_YYYY-MM-DD.json and data/sim/latest.json (the page shows the latest).
'use strict';
const fs = require('fs'), path = require('path'), REPO = path.resolve(process.argv[2] || '.');
process.env.TZ = process.env.TZ || 'America/New_York';
const el = () => new Proxy({ style: {}, classList: { toggle() {}, add() {}, remove() {} }, dataset: {}, addEventListener() {}, appendChild() {}, prepend() {}, remove() {}, querySelectorAll: () => [], clientWidth: 0, clientHeight: 0 }, { get(t, k) { if (k in t) return t[k]; if (k === 'textContent' || k === 'innerHTML' || k === 'value' || k === 'name') return ''; if (typeof k === 'symbol' || k === 'then') return undefined; return el(); }, set(t, k, v) { t[k] = v; return true; } });
const els = {}; globalThis.document = { getElementById: id => els[id] || (els[id] = el()), querySelectorAll: () => [], querySelector: () => null, addEventListener() {}, createElement: el, body: el(), hidden: true };
globalThis.window = globalThis; globalThis.location = { protocol: 'file:', hostname: '', pathname: '/' }; globalThis.ResizeObserver = class { observe() {} }; globalThis.setInterval = () => 0;
globalThis.WebSocket = class { constructor() { this.readyState = 0; } send() {} close() {} }; globalThis.indexedDB = { open() { const r = {}; setTimeout(() => r.onerror && r.onerror()); return r; } };
globalThis.Notification = { permission: 'denied' }; const ls = {}; globalThis.localStorage = { getItem: k => ls[k] ?? null, setItem: (k, v) => { ls[k] = String(v); }, removeItem: k => { delete ls[k]; } }; globalThis.sessionStorage = globalThis.localStorage;
if (!globalThis.navigator) Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'sim' }, configurable: true });
globalThis.__ENGINE = true;
globalThis.fetch = async u => { u = String(u); if (!/^https?:/.test(u)) { try { const t = fs.readFileSync(path.join(REPO, u.split('?')[0]), 'utf8'); return { ok: true, status: 200, text: async () => t, json: async () => JSON.parse(t) }; } catch (e) { return { ok: false, status: 404, text: async () => '', json: async () => ({}) }; } } throw new Error('offline (simulation uses recorded data only)'); };
const html = fs.readFileSync(path.join(REPO, 'index.html'), 'utf8');
let js = html.slice(html.indexOf('<script>') + 8, html.lastIndexOf('</script>')).trimEnd().slice(0, -1);
js += '\nglobalThis.__A={cache,cache1m,slotData,agg5,COINS,parseCSV,rowC,loadSlotReadings};\n}';
new Function(js)();

const sg = x => x > 0 ? 'LONG' : x < 0 ? 'SHORT' : null, flipC = c => c === 'LONG' ? 'SHORT' : c === 'SHORT' ? 'LONG' : null;
const pval = (h, n) => { if (!n) return 1; const z = Math.abs(h - n / 2) / Math.sqrt(n / 4); const t = 1 / (1 + 0.2316419 * z), d = 0.3989423 * Math.exp(-z * z / 2); return 2 * d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274)))); };
(async () => {
  await new Promise(r => setTimeout(r, 200)); const A = globalThis.__A, D = {};
  for (const [id, sym] of A.COINS) {
    const dir = path.join(REPO, 'data/candles_1m'), c = [];
    for (const f of fs.readdirSync(dir).filter(f => f.startsWith(sym + '_')).sort()) c.push(...A.parseCSV(fs.readFileSync(path.join(dir, f), 'utf8')).map(A.rowC).filter(x => x.t));
    const m = new Map(); for (const x of c) m.set(x.t, x); const c1 = [...m.values()].sort((a, b) => a.t - b.t);
    A.cache1m[id] = { c: c1, at: Date.now() }; A.cache[id] = { c5: A.agg5(c1).slice(-288), at: Date.now(), f5: {}, src: 'sim' };
  }
  await A.loadSlotReadings(true);
  for (const [id, sym] of A.COINS) { const c1 = A.cache1m[id].c, idx = new Map(c1.map((x, i) => [x.t, i]));
    D[sym] = A.slotData(id).map(x => { const i = idx.get(x.S - 60000), back = k => c1[Math.max(0, i - k + 1)]; return { S: x.S, mk: x.m.call, mv: x.m.mv, fv: x.fv, prev: x.prev, lead: x.lead, r5: i == null ? 0 : c1[i].c / back(5).o - 1, r15: i == null ? 0 : c1[i].c / back(15).o - 1, r60: i == null ? 0 : c1[i].c / back(60).o - 1 }; }); }
  const all = Object.entries(D).flatMap(([sym, a]) => a.map(s => ({ sym, ...s }))).sort((a, b) => a.S - b.S), half = Math.floor(all.length / 2);
  if (!all.length) { console.log('simulation: no recorded slots yet, nothing to replay'); process.exit(0); }
  const res = [], score = (name, rows, extra) => { const P = rows.filter(r => r[0]); const n = P.length, h = P.filter(r => r[0] === r[1]).length; if (n < 30) return; const g = P.reduce((a, r) => a + (r[0] === r[1] ? 1 : -1) * Math.abs(r[2]), 0) / n; res.push({ name, n, right: h, pct: +(h / n * 100).toFixed(1), p: +pval(h, n).toFixed(3), avgMovePct: +g.toFixed(4), ...(extra || {}) }); };
  let calls = {}; try { for (const r of A.parseCSV(fs.readFileSync(path.join(REPO, 'data/calls/auto_calls.csv'), 'utf8'))) calls[r.coin + '|' + r.slot_ms] = r.call; } catch (e) {}
  score('App official calls (as logged)', all.map(s => [calls[s.sym + '|' + s.S], s.mk, s.mv]));
  for (const k of [...new Set(all.flatMap(s => s.fv.map(f => f.k)))].sort()) score('Signal: ' + k, all.map(s => { const f = s.fv.find(f => f.k === k && Math.abs(f.v) >= 0.05); return [f ? sg(f.v) : null, s.mk, s.mv]; }));
  score('Fade the last 5 min', all.map(s => [sg(-s.r5), s.mk, s.mv]));
  score('Follow the last 5 min', all.map(s => [sg(s.r5), s.mk, s.mv]));
  score('Repeat the previous slot', all.map(s => [s.prev, s.mk, s.mv])); score('Reverse the previous slot', all.map(s => [flipC(s.prev), s.mk, s.mv]));
  score('Follow the last 1 h', all.map(s => [sg(s.r60), s.mk, s.mv])); score('Fade the last 1 h', all.map(s => [sg(-s.r60), s.mk, s.mv]));
  score('Leader coin last 5 min', all.map(s => [s.lead, s.mk, s.mv]));
  const fadeH = a => { const P = a.filter(s => sg(-s.r5)); return P.length ? +(P.filter(s => sg(-s.r5) === s.mk).length / P.length * 100).toFixed(1) : null; };
  const fade = { firstHalf: fadeH(all.slice(0, half)), secondHalf: fadeH(all.slice(half)), byCoin: Object.fromEntries(Object.keys(D).map(c => [c, fadeH(all.filter(s => s.sym === c))])) };
  const avg = all.reduce((a, s) => a + Math.abs(s.mv), 0) / all.length;
  let learned = {}; try { const st = JSON.parse(fs.readFileSync(path.join(REPO, 'data/engine/state.json'), 'utf8')), t = JSON.parse(st.cld_tune); for (const [c, v] of Object.entries(t.c || {})) learned[c] = Object.entries(v.m || {}).filter(([, w]) => w < 0).map(([k, w]) => `${k} ×${w}`); } catch (e) {}
  const out = { at: new Date().toISOString(), from: new Date(all[0].S).toISOString(), to: new Date(all[all.length - 1].S).toISOString(), slots: all.length, marketUpPct: +(all.filter(s => s.mk === 'LONG').length / all.length * 100).toFixed(1),
    avgMovePct: +avg.toFixed(3), breakEvenPctAtFutureFees: +(50 + 0.125 / avg / 2 * 100).toFixed(0), fadeLast5: fade, flippedSignalsNow: learned, theories: res.sort((a, b) => b.pct - a.pct),
    note: 'Each slot uses only data from before it. p < 0.05 means unlikely to be chance for that one test; with ~30 tests, expect 1–2 false positives.' };
  fs.mkdirSync(path.join(REPO, 'data/sim'), { recursive: true });
  fs.writeFileSync(path.join(REPO, 'data/sim', `sim_${out.at.slice(0, 10)}.json`), JSON.stringify(out, null, 1)); fs.writeFileSync(path.join(REPO, 'data/sim/latest.json'), JSON.stringify(out, null, 1));
  console.log(`simulation: ${out.slots} slots, top theory ${res.length ? `${res[0].name} ${res[0].pct}% (p=${res[0].p})` : 'none (too few slots)'}, fade-5 ${fade.firstHalf}% / ${fade.secondHalf}%`);
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
