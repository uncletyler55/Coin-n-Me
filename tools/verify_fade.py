"""Independent check of the 'fade the last 5 minutes' result. Uses only data/candles_1m/*.csv (no dashboard code).
Definitions (UTC, one-minute candles with open o and close c at minute start t):
  slots S = every 15-minute boundary (t % 900 == 0) where the 15 candles S..S+14 min and the 5 candles S-5..S-1 min all exist
  y(S)    = sign(c[S+14m] - o[S])            market direction of the slot (+1 up, -1 down; 0 = flat, dropped)
  r5(S)   = c[S-1m] / o[S-5m] - 1            move over the 5 minutes before the slot
  yhat(S) = -sign(r5(S))                     fade: predict the opposite (0 = no move, dropped)
  hit     = [yhat == y];  accuracy p_hat = hits / n
  z       = (hits - n/2) / sqrt(n/4);  two-sided p = erfc(|z| / sqrt(2))
  95% CI  = p_hat +/- 1.96 * sqrt(p_hat (1 - p_hat) / n)
Usage: python3 tools/verify_fade.py [repo_dir]"""
import csv, glob, math, os, sys, datetime
repo = sys.argv[1] if len(sys.argv) > 1 else '.'
def ts(s): return int(datetime.datetime.strptime(s, '%Y-%m-%dT%H:%M:%SZ').replace(tzinfo=datetime.timezone.utc).timestamp())
tot_h = tot_n = 0; rows = []
for coin in ('BTC', 'ETH', 'SOL'):
    c = {}
    for f in sorted(glob.glob(os.path.join(repo, 'data', 'candles_1m', f'{coin}_*.csv'))):
        for r in csv.DictReader(open(f)): c[ts(r['time_utc'])] = (float(r['open']), float(r['close']))
    if not c: continue
    h = n = 0; t0, t1 = min(c), max(c)
    for S in range((t0 // 900 + 1) * 900, t1, 900):
        need = [S + 60 * k for k in range(-5, 15)]
        if not all(t in c for t in need): continue
        y = math.copysign(1, c[S + 840][1] - c[S][0]) if c[S + 840][1] != c[S][0] else 0
        r5 = c[S - 60][1] / c[S - 300][0] - 1
        yhat = -math.copysign(1, r5) if r5 != 0 else 0
        if y == 0 or yhat == 0: continue
        n += 1; h += (yhat == y)
    rows.append((coin, h, n)); tot_h += h; tot_n += n
def line(lab, h, n):
    p = h / n; z = (h - n / 2) / math.sqrt(n / 4); pv = math.erfc(abs(z) / math.sqrt(2)); ci = 1.96 * math.sqrt(p * (1 - p) / n)
    print(f'{lab:4} hits={h} n={n} accuracy={p*100:.2f}% z={z:.2f} p={pv:.4f} 95%CI=[{(p-ci)*100:.2f}%, {(p+ci)*100:.2f}%]')
for r in rows: line(*r)
line('ALL', tot_h, tot_n)
