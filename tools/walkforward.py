"""Walk-forward parameter search for the pullback-in-trend rule on recorded 1-minute candles (BTC, ETH, SOL).

Definitions (all times UTC; c[t] = (open, close) of the one-minute candle starting at minute t):
  Slot S            every 15-minute boundary. Enter at O(S), exit at C(S+14): the exit is known at S+15 min.
  Slot return       R(S)  = C(S+14) / O(S) - 1
  Pullback (L)      p(S)  = C(S-1) / O(S-L) - 1                      move over the L minutes just before S
  Trend (T)         g(S)  = C(S-L-1) / O(S-L-T) - 1                  the T minutes just before the pullback window
  Gated rule th=(L,T,tau): position = sign(g) if |g| >= tau and sign(p) = -sign(g), else 0 (cash)
                    i.e. buy a pullback inside an up-trend, sell a bounce inside a down-trend.
  Ungated fade      position = -sign(p) with L = 5 (benchmark).   Cash: position = 0 (benchmark).
  Trade net         pos * R - c * |pos|, c = round-trip cost (12.5, 15, 17.5 bps).
  Portfolio slot    equal capital per coin (1/3 each); a coin with no position (or no data) holds cash.
                    portfolio net(S) = (1/3) * sum_coins [ pos * R - c * |pos| ]
  Objective         J(th; c) = mean over portfolio slots of portfolio net, in bps.
  Coverage          trades / coin-slots with data.

Walk-forward: test blocks are UTC days. For a block starting at B, the candidates (27 gated settings + cash) are
scored on every earlier coin-slot whose exit S+15 min <= B (expanding window); the best J is fixed for the whole block.
Confidence intervals on the test series: circular block bootstrap (block = 32 slots = 8 h, 5,000 resamples), which
keeps serial and cross-coin dependence inside blocks; Newey-West (Bartlett, 16 lags) for the per-slot mean as a check.
Usage: python3 tools/walkforward.py <candles_dir> [label] [--min-train-days 2] [--json out.json]
"""
import csv, glob, os, sys, json, math, datetime
import numpy as np

LS, TS, TAUS = (3, 5, 10), (30, 55, 90), (0.0010, 0.0025, 0.0040)
COSTS = (12.5, 15.0, 17.5)
CONFIGS = [(L, T, tau) for L in LS for T in TS for tau in TAUS]
COINS = ('BTC', 'ETH', 'SOL')

def load(dirpath):
    data = {}
    for coin in COINS:
        rows = {}
        for f in sorted(glob.glob(os.path.join(dirpath, f'{coin}_*.csv'))):
            for r in csv.DictReader(open(f)):
                t = int(datetime.datetime.strptime(r['time_utc'][:19] + 'Z', '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=datetime.timezone.utc).timestamp()) // 60
                rows[t] = (float(r['open']), float(r['close']))
        data[coin] = rows
    return data

def build(data):
    """One record per (slot, coin): slot return and the signals each setting needs."""
    allt = [t for d in data.values() for t in d]
    t0, t1 = min(allt), max(allt)
    first = (t0 // 15 + 1) * 15
    slots = list(range(first, t1 - 14, 15))
    maxback = max(LS) + max(TS)
    R = np.full((len(slots), 3), np.nan)
    P = {L: np.full((len(slots), 3), np.nan) for L in LS}
    G = {(L, T): np.full((len(slots), 3), np.nan) for L in LS for T in TS}
    for j, coin in enumerate(COINS):
        c = data[coin]
        for i, S in enumerate(slots):
            if S not in c or S + 14 not in c: continue
            R[i, j] = c[S + 14][1] / c[S][0] - 1
            for L in LS:
                if S - 1 in c and S - L in c: P[L][i, j] = c[S - 1][1] / c[S - L][0] - 1
                for T in TS:
                    a, b = S - L - 1, S - L - T
                    if a in c and b in c: G[(L, T)][i, j] = c[a][1] / c[b][0] - 1
    return np.array(slots), R, P, G

def positions(R, P, G, cfg):
    if cfg == 'cash': return np.zeros_like(R)
    if cfg == 'fade5':
        pos = -np.sign(P[5])
    else:
        L, T, tau = cfg
        g, p = G[(L, T)], P[L]
        pos = np.where((np.abs(g) >= tau) & (np.sign(p) == -np.sign(g)) & (np.sign(g) != 0), np.sign(g), 0.0)
    return np.where(np.isnan(pos) | np.isnan(R), 0.0, pos)

def series(R, pos, c_bps):
    """Per-slot portfolio net (bps), per-slot trade pnl sum (bps) and trade count."""
    c = c_bps / 1e4
    Rz = np.nan_to_num(R)
    trade = pos * Rz - c * np.abs(pos)                     # per coin-slot, fraction
    port = trade.sum(axis=1) / 3 * 1e4                     # bps of portfolio per slot
    return port, trade.sum(axis=1) * 1e4, (pos != 0).sum(axis=1)

def J(R, pos, c_bps, mask):
    port, _, _ = series(R, pos, c_bps)
    return port[mask].mean() if mask.any() else -np.inf

def bootstrap(port, tsum, tcnt, block=32, reps=5000, seed=7):
    n = len(port); rng = np.random.default_rng(seed)
    if n < block * 2: block = max(1, n // 4)
    nb = math.ceil(n / block)
    starts = rng.integers(0, n, size=(reps, nb))
    idx = ((starts[:, :, None] + np.arange(block)[None, None, :]) % n).reshape(reps, -1)[:, :n]
    ms = port[idx].mean(axis=1)
    tc = tcnt[idx].sum(axis=1); ts = tsum[idx].sum(axis=1)
    pt = np.where(tc > 0, ts / np.maximum(tc, 1), np.nan)
    return np.percentile(ms, [2.5, 97.5]), np.nanpercentile(pt, [2.5, 97.5])

def newey_west(x, lags=16):
    x = x - x.mean(); n = len(x); g0 = (x @ x) / n; s = g0
    for k in range(1, min(lags, n - 1) + 1):
        s += 2 * (1 - k / (lags + 1)) * (x[k:] @ x[:-k]) / n
    se = math.sqrt(max(s, 0) / n); return se

def summarize(port, tsum, tcnt, avail):
    trades = int(tcnt.sum())
    ci_slot, ci_trade = bootstrap(port, tsum, tcnt)
    se = newey_west(port)
    return {'slots': int(len(port)), 'net_bps_per_slot': round(float(port.mean()), 3),
            'ci95_slot_block_bootstrap': [round(float(v), 3) for v in ci_slot],
            'ci95_slot_newey_west': [round(float(port.mean() - 1.96 * se), 3), round(float(port.mean() + 1.96 * se), 3)],
            'trades': trades, 'net_bps_per_trade': round(float(tsum.sum() / trades), 2) if trades else None,
            'ci95_trade_block_bootstrap': [round(float(v), 2) for v in ci_trade] if trades else None,
            'coverage_pct': round(100 * trades / max(1, int(avail)), 2)}

def run(dirpath, label, min_train_days=2):
    slots, R, P, G = build(load(dirpath))
    exit_t = slots + 15                                   # minute when each slot's exit is known
    days = sorted(set(slots // 1440))
    out = {'label': label, 'from': None, 'to': None, 'results': {}}
    avail_all = (~np.isnan(R)).sum(axis=1)
    for c in COSTS:
        res = {}
        # fixed rules over the whole test period (same test days as the walk-forward, for comparison)
        test_mask = slots // 1440 >= days[0] + min_train_days
        for name, cfg in [('cash', 'cash'), ('ungated fade 5 min', 'fade5'), ('pre-specified 5/55, tau 0.25%', (5, 55, 0.0025))]:
            pos = positions(R, P, G, cfg); port, ts, tc = series(R, pos, c)
            res[name] = summarize(port[test_mask], ts[test_mask], tc[test_mask], avail_all[test_mask].sum())
        # walk-forward selection
        allpos = {cfg: positions(R, P, G, cfg) for cfg in CONFIGS + ['cash']}
        wf_pos = np.zeros_like(R); picks = []
        for d in days[min_train_days:]:
            B = d * 1440
            val = exit_t <= B                               # only trades whose exits are already known
            block = slots // 1440 == d
            best = max(allpos, key=lambda k: (J(R, allpos[k], c, val), 0 if k == 'cash' else 1))
            wf_pos[block] = allpos[best][block]
            picks.append({'test_day': datetime.datetime.fromtimestamp(B * 60, datetime.timezone.utc).strftime('%Y-%m-%d'),
                          'chosen': best if best == 'cash' else {'L': best[0], 'T': best[1], 'tau_pct': best[2] * 100},
                          'validation_J_bps': round(float(J(R, allpos[best], c, val)), 3), 'validation_slots': int(val.sum())})
        port, ts, tc = series(R, wf_pos, c)
        res['walk-forward selected'] = summarize(port[test_mask], ts[test_mask], tc[test_mask], avail_all[test_mask].sum())
        res['walk-forward selected']['picks'] = picks
        # in-sample grid (for reference only: chosen with hindsight on the same dates)
        grid = []
        for cfg in CONFIGS:
            p2, t2, c2 = series(R, allpos[cfg], c)
            grid.append({'L': cfg[0], 'T': cfg[1], 'tau_pct': cfg[2] * 100, 'J_bps': round(float(p2[test_mask].mean()), 3), 'trades': int(c2[test_mask].sum()),
                         'net_bps_per_trade': round(float(t2[test_mask].sum() / max(1, c2[test_mask].sum())), 2)})
        res['grid_in_sample'] = sorted(grid, key=lambda g: -g['J_bps'])
        out['results'][f'{c} bps'] = res
    tm = slots[slots // 1440 >= days[0] + min_train_days]
    fmt = lambda m: datetime.datetime.fromtimestamp(int(m) * 60, datetime.timezone.utc).strftime('%Y-%m-%d %H:%M')
    out['from'], out['to'] = fmt(tm[0]), fmt(tm[-1] + 15)
    out['data_from'] = fmt(slots[0]); out['test_days'] = len(days) - min_train_days
    return out

if __name__ == '__main__':
    args = sys.argv[1:]; d = args[0]; label = args[1] if len(args) > 1 and not args[1].startswith('--') else ''
    mtd = int(args[args.index('--min-train-days') + 1]) if '--min-train-days' in args else 2
    o = run(d, label, mtd)
    if '--json' in args: json.dump(o, open(args[args.index('--json') + 1], 'w'), indent=1)
    print(json.dumps({k: v for k, v in o.items() if k != 'results'}))
    for cost, res in o['results'].items():
        print(f'\n== round-trip cost {cost} ==')
        for name in ['cash', 'ungated fade 5 min', 'pre-specified 5/55, tau 0.25%', 'walk-forward selected']:
            r = res[name]
            print(f"{name:32} slot {r['net_bps_per_slot']:+8.3f} bps CI{r['ci95_slot_block_bootstrap']} NW{r['ci95_slot_newey_west']} | trade {r['net_bps_per_trade']} CI{r['ci95_trade_block_bootstrap']} | trades {r['trades']} cov {r['coverage_pct']}%")
        print('   picks:', '; '.join(f"{p['test_day']}→{p['chosen'] if p['chosen']=='cash' else (p['chosen']['L'],p['chosen']['T'],p['chosen']['tau_pct'])}" for p in res['walk-forward selected']['picks']))
        print('   in-sample best 3:', res['grid_in_sample'][:3])
