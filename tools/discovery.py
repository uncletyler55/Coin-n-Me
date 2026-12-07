"""Search for better 15-min-to-4-hour rules on BTC/ETH/SOL 1-minute candles, with a fixed discovery -> check protocol.

Written before the discovery data (Apr-Sep 2026) was looked at.
Trade (executable, same as the live forward test): decide at minute D from minutes <= D-1, enter at the open of D+1,
exit at the close of D+H. Decisions every H minutes (aligned to UTC). Portfolio: 1/3 capital per coin, flat coin = 0.
Net per decision = (1/3) * sum_coins [pos*R - c*|pos|].  c = 12.5 bps taker round trip (primary); 4 bps maker = what-if.
Rule families (all decided before seeing the data):
  A  pullback-in-trend: L in {3,5,10}, T in {30,55,90}, tau in {0.10,0.25,0.40}%, hold H in {15,60,240}
  B  momentum / reversal: r = return over the last K in {15,60,240,1440} min; trade sign(r) or -sign(r)
     when |r| >= k * sigma (k in {0,0.5,1,2}; sigma = std of r at this rule's decision times over the prior 7 days); H in {15,60,240}
  C  BTC lead-lag (ETH, SOL only): d = BTC return - coin return over the last m in {1,3,5,15} min; trade sign(d) (catch-up)
     or -sign(d), when |d| >= tau in {0.10,0.20,0.40}%; H in {15,60}
  D  hour of day: H=60; trade the sign of the mean return of the same UTC hour over the prior 30 days when |t| >= 1 or 2
Discovery pass (Apr-Sep): Newey-West z of net per decision at 12.5 bps >= 3.73 (Bonferroni, 0.05 / ~230 rules, two-sided).
Check pass (Oct 1 - Dec 6, run once): lower end of the 95% block-bootstrap CI of net per decision at 12.5 bps > 0.
"""
import csv, glob, os, math, datetime
import numpy as np, pandas as pd

COINS = ('BTC', 'ETH', 'SOL')
Z_BONF = 3.73

def load(dirs):
    rows = {c: {} for c in COINS}
    for d in dirs:
        for f in sorted(glob.glob(os.path.join(d, '*.csv'))):
            c = os.path.basename(f).split('_')[0]
            if c not in rows: continue
            df = pd.read_csv(f, usecols=['time_utc', 'open', 'close'])
            ts = pd.to_datetime(df['time_utc'].str.slice(0, 19), utc=True)
            t = ((ts - pd.Timestamp(0, tz='UTC')) // pd.Timedelta(minutes=1)).to_numpy()
            for ti, o, cl in zip(t, df['open'].to_numpy(), df['close'].to_numpy()): rows[c][int(ti)] = (o, cl)
    t0 = min(min(r) for r in rows.values()); t1 = max(max(r) for r in rows.values())
    n = t1 - t0 + 1
    O = np.full((n, 3), np.nan); C = np.full((n, 3), np.nan)
    for j, c in enumerate(COINS):
        k = np.fromiter(rows[c].keys(), dtype=np.int64) - t0; v = np.array(list(rows[c].values()))
        O[k, j] = v[:, 0]; C[k, j] = v[:, 1]
    return t0, O, C

class Data:
    def __init__(self, dirs, lo=None, hi=None):
        self.t0, self.O, self.C = load(dirs)
        self.n = len(self.O)
        self.lo = lo; self.hi = hi
    def W(self, a, b):   # return from open of minute a to close of minute b (index arrays), NaN if missing
        ok = (a >= 0) & (b < self.n) & (a <= b)
        out = np.full((len(a), 3), np.nan)
        out[ok] = self.C[b[ok]] / self.O[a[ok]] - 1
        return out
    def decisions(self, H):
        first = (-self.t0) % H
        D = np.arange(first + 1500, self.n - H - 1, H)    # warm-up of 1500 min for the longest lookbacks
        tm = D + self.t0
        if self.lo is not None: D = D[tm >= self.lo]; tm = D + self.t0
        if self.hi is not None: D = D[tm + H + 1 <= self.hi]
        return D

def sigma_gate(D, r, H, days=7):
    s = pd.DataFrame(r).rolling(int(days * 1440 / H), min_periods=int(1440 / H)).std().shift(1).to_numpy()
    return s

def rules(data):
    """Yields (family, name, H, D, pos[nD,3])."""
    for H in (15, 60, 240):
        D = data.decisions(H)
        for L in (3, 5, 10):
            p = data.W(D - L, D - 1)
            for T in (30, 55, 90):
                g = data.W(D - L - T, D - L - 1)
                for tau in (0.001, 0.0025, 0.004):
                    pos = np.where((np.abs(g) >= tau) & (np.sign(p) == -np.sign(g)), np.sign(g), 0.0)
                    yield 'A', f'pullback L{L} T{T} tau{tau*100:.2f}% H{H}', H, D, np.nan_to_num(pos)
        for K in (15, 60, 240, 1440):
            r = data.W(D - K, D - 1); sg = sigma_gate(D, r, H)
            for k in (0, 0.5, 1, 2):
                gate = (np.abs(r) >= k * sg) if k else np.ones_like(r, bool)
                for sgn, nm in ((1, 'momentum'), (-1, 'reversal')):
                    pos = np.where(gate & ~np.isnan(r), sgn * np.sign(r), 0.0)
                    yield 'B', f'{nm} K{K} gate{k}sd H{H}', H, D, np.nan_to_num(pos)
    for H in (15, 60):
        D = data.decisions(H)
        for m in (1, 3, 5, 15):
            r = data.W(D - m, D - 1); d = r[:, [0]] - r
            for tau in (0.001, 0.002, 0.004):
                for sgn, nm in ((1, 'catch-up'), (-1, 'anti')):
                    pos = np.where(np.abs(d) >= tau, sgn * np.sign(d), 0.0); pos[:, 0] = 0
                    yield 'C', f'BTC lead {nm} m{m} tau{tau*100:.2f}% H{H}', H, D, np.nan_to_num(pos)
    H = 60; D = data.decisions(H); R = data.W(D + 1, D + H)
    hour = ((D + data.t0) // 60) % 24
    for tmin in (1, 2):
        pos = np.zeros_like(R)
        for h in range(24):
            idx = np.where(hour == h)[0]
            x = pd.DataFrame(R[idx])
            mu = x.rolling(30, min_periods=15).mean().shift(1).to_numpy(); sd = x.rolling(30, min_periods=15).std().shift(1).to_numpy()
            t = mu / (sd / np.sqrt(30))
            pos[idx] = np.where(np.abs(t) >= tmin, np.sign(mu), 0.0)
        yield 'D', f'hour-of-day t>={tmin} H60', H, D, np.nan_to_num(pos)

def score(data, H, D, pos, cost_bps):
    R = data.W(D + 1, D + H)
    ok = ~np.isnan(R)
    pos = np.where(ok, pos, 0.0); Rz = np.nan_to_num(R)
    tr = pos * Rz - cost_bps / 1e4 * np.abs(pos)
    port = tr.sum(1) / 3 * 1e4
    return port, tr.sum(1) * 1e4, (pos != 0).sum(1), ok.sum(1)

def nw_se(x, lags):
    x = x - x.mean(); n = len(x); s = x @ x / n
    for k in range(1, min(lags, n - 1) + 1): s += 2 * (1 - k / (lags + 1)) * (x[k:] @ x[:-k]) / n
    return math.sqrt(max(s, 0) / n)

def boot(port, tsum, tcnt, block, reps=3000, seed=11):
    n = len(port); rng = np.random.default_rng(seed); block = max(1, min(block, n // 4)); nb = math.ceil(n / block)
    st = rng.integers(0, n, size=(reps, nb)); idx = ((st[:, :, None] + np.arange(block)) % n).reshape(reps, -1)[:, :n]
    m = port[idx].mean(1); tc = tcnt[idx].sum(1); ts = tsum[idx].sum(1)
    pt = np.where(tc > 0, ts / np.maximum(tc, 1), np.nan)
    return np.percentile(m, [2.5, 97.5]), (np.nanpercentile(pt, [2.5, 97.5]) if np.isfinite(pt).any() else [np.nan, np.nan])

def evaluate(data, H, D, pos, cost):
    port, ts, tc, av = score(data, H, D, pos, cost)
    per_day = 1440 / H; trades = int(tc.sum())
    se = nw_se(port, int(per_day)); z = port.mean() / se if se > 0 else 0.0
    ci, cit = boot(port, ts, tc, int(per_day))
    return {'decisions': len(port), 'days': round(len(port) / per_day, 1), 'net_bps_per_decision': port.mean(), 'net_bps_per_day': port.mean() * per_day,
            'ci95_per_day': (ci[0] * per_day, ci[1] * per_day), 'z_nw': z, 'trades': trades,
            'net_bps_per_trade': ts.sum() / trades if trades else np.nan, 'ci95_per_trade': tuple(cit), 'coverage_pct': 100 * trades / max(1, av.sum())}
