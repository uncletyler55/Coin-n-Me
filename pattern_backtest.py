#!/usr/bin/env python3
"""
Chart-pattern detector and backtester for BTC, ETH and SOL on 15-minute candles.

Implements the rules in crypto_pattern_knowledge_base.md / crypto_patterns.json:
  patterns   double top/bottom, triple top/bottom, head & shoulders (and inverse),
             ascending/descending triangle, bull/bear flag and pennant,
             symmetrical triangle, ascending/descending/horizontal channel, rising/falling wedge
             (these last six are traded in the direction they break, as the second course teaches)
  tags       key_level (pattern at a major swing level), with_trend (break in the prior trend's
             direction), slanted (head & shoulders whose neckline already shows a lower low / higher high);
             the report shows each tag's effect, to test the second course's "higher quality" claims
  entries    T0 neckline break (baseline), T1 break & retest with hammer / shooting star,
             T2 first pullback, T6 build-up after breakdown (head & shoulders family),
             BO breakout close (triangles, flags, pennants), tagged T3 when a build-up precedes it
  BN         bounce: rejection candle at a major support/resistance level, target the opposite level (third video)
  PB50       discounted pullback (fourth video): price on the trend side of the 50 EMA, 3+ candle pullback that
             retraced >= 50% of the last impulse into an earlier swing level, then an engulfing candle
  targets    default "best": the farther of the measured move and the next major level ahead (fixes the
             low reward:risk found earlier); --target measured restores the old behaviour
  not coded  cup & handle, T4, T5, T7 (documented in the knowledge base; need higher-timeframe levels)

No look-ahead: pivots become usable only k bars after they form, signals are filled at the next bar's open,
and a bar that touches both stop and target counts as a stop. Fees and slippage are charged on every fill.
Run --selftest to check the look-ahead guarantee on synthetic data.

Data: the crypto_data folder written by crypto_collector.py / the dashboard recorder (candles_5m/*.csv),
or the dashboard's "Download everything (JSON)" file.

Usage:
  python pattern_backtest.py --data crypto_data              all three coins
  python pattern_backtest.py --json crypto-dashboard-data_....json
  python pattern_backtest.py --data crypto_data --fee 0.006   use your real fee per side (0.6% here)
  python pattern_backtest.py --data crypto_data --min-rr 1.5  skip trades with reward under 1.5x risk
  python pattern_backtest.py --data crypto_data --tf 240   swing test on 4-hour candles (from hourly files)
  python pattern_backtest.py --data crypto_data --tight-stops   tighter stops on retest / pullback entries
  python pattern_backtest.py --selftest
Outputs: a summary table, plus backtest_trades.csv and backtest_summary.csv.
Research and paper trading only: this never places orders.
"""
import argparse, csv, glob, json, os, random, statistics as stt, sys
from collections import defaultdict
from datetime import datetime, timezone

P = dict(pivot_k=3, zz_atr=1.5, major_zz_atr=4.0, key_level_atr=1.0, line_flat=0.02, line_fit_atr=0.75, converge=0.7, atr=20, stop_atr=1.0, tol_atr=0.5, tol_pct=0.0025, brk_atr=0.1, retest_atr=0.5, retest_bars=12,
         max_wait=48, max_hold=96, min_trough_atr=1.5, top_gap=(8, 120), hs_head_atr=1.0, hs_shoulder_atr=1.5,
         hs_neck_slope=0.3, tri_min_span=20, tri_slope_atr=0.05, pole_atr=3.0, pole_bars=12, cons_bars=(5, 30),
         cons_frac=0.5, contraction=0.7, buildup_bars=6, buildup_atr=1.5, vol_x=1.5, fee=0.0010, slip=0.0002,
         min_stop_cost_x=4.0, min_rr=0.0, target_mode="best", bounce_cool=12, retest_stop_atr=1.0, prior_bars=48, prior_atr=2.0, train_frac=0.7, baseline_draws=20)
SYMS = ["BTC", "ETH", "SOL"]


# ---------------- data ----------------
def parse_t(s):
    return int(datetime.strptime(s, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc).timestamp() * 1000)


def load_5m_dir(base, sym, sub="candles_5m"):
    rows = {}
    for p in glob.glob(os.path.join(base, sub, f"{sym}_*.csv")):
        with open(p, newline="", encoding="utf-8") as f:
            for r in csv.DictReader(f):
                try:
                    rows[parse_t(r["time_utc"])] = (float(r["open"]), float(r["high"]), float(r["low"]), float(r["close"]), float(r["volume"] or 0))
                except (KeyError, ValueError):
                    pass
    return [(t,) + rows[t] for t in sorted(rows)]


def load_5m_with_1m(base, sym):
    """5-minute candles from the saved 5-minute files, filled out with the (longer) 1-minute history the cloud engine keeps.
    The 5-minute files win where both exist. A final 5-minute bucket that isn't complete yet is dropped."""
    b = defaultdict(list)
    for x in load_5m_dir(base, sym, "candles_1m"):
        b[x[0] // 300000 * 300000].append(x)
    keys = sorted(b)
    if keys and len(b[keys[-1]]) < 5:
        keys.pop()
    rows = {}
    for t in keys:
        g = sorted(b[t])
        rows[t] = (t, g[0][1], max(x[2] for x in g), min(x[3] for x in g), g[-1][4], sum(x[5] for x in g))
    for x in load_5m_dir(base, sym):
        rows[x[0]] = x
    return [rows[t] for t in sorted(rows)]


def load_5m_json(path, sym):
    d = json.load(open(path, encoding="utf-8"))
    rows = {int(c["t"]): (c["o"], c["h"], c["l"], c["c"], c.get("v", 0)) for c in d.get("candles_5m", {}).get(sym, [])}
    return [(t,) + rows[t] for t in sorted(rows)]


def resample(c5, minutes=15, base=5):
    """base-minute candles → minutes; buckets missing a base candle are dropped (no partial candles)."""
    ms, need, b = minutes * 60000, minutes // base, defaultdict(list)
    for x in c5:
        b[x[0] // ms * ms].append(x)
    out = []
    for t in sorted(b):
        g = sorted(b[t])
        if len(g) >= need:
            out.append(dict(t=t, o=g[0][1], h=max(x[2] for x in g), l=min(x[3] for x in g), c=g[-1][4], v=sum(x[5] for x in g)))
    return out


# ---------------- indicators (each value at i uses bars <= i only) ----------------
def rolling_mean(xs, n):
    out, s = [], 0.0
    for i, x in enumerate(xs):
        s += x
        if i >= n:
            s -= xs[i - n]
        out.append(s / min(i + 1, n))
    return out


def indicators(b):
    n = len(b)
    tr = [b[0]["h"] - b[0]["l"]] + [max(b[i]["h"] - b[i]["l"], abs(b[i]["h"] - b[i - 1]["c"]), abs(b[i]["l"] - b[i - 1]["c"])) for i in range(1, n)]
    I = dict(atr=rolling_mean(tr, P["atr"]), atr5=rolling_mean(tr, 5), sma20=rolling_mean([x["c"] for x in b], 20))
    k, e, ema = 2 / 51, b[0]["c"] if b else 0, []
    for x in b:
        e = x["c"] * k + e * (1 - k)
        ema.append(e)
    I["ema50"] = ema
    I["vmed"] = [stt.median([b[j]["v"] for j in range(max(0, i - 96), i)]) if i > 0 else 0 for i in range(n)]
    return I


def pivots(b, k):
    """Swing highs/lows. Each pivot carries the bar where it becomes known (i + k)."""
    out = []
    for i in range(k, len(b) - k):
        if all(b[i]["h"] > b[j]["h"] for j in range(i - k, i)) and all(b[i]["h"] >= b[j]["h"] for j in range(i + 1, i + k + 1)):
            out.append(dict(kind="H", i=i, p=b[i]["h"], known=i + k))
        if all(b[i]["l"] < b[j]["l"] for j in range(i - k, i)) and all(b[i]["l"] <= b[j]["l"] for j in range(i + 1, i + k + 1)):
            out.append(dict(kind="L", i=i, p=b[i]["l"], known=i + k))
    return out


def hammer(x, bull):
    body, rng = abs(x["c"] - x["o"]), x["h"] - x["l"]
    if rng <= 0:
        return False
    body = max(body, rng * 0.02)
    up, lo = x["h"] - max(x["c"], x["o"]), min(x["c"], x["o"]) - x["l"]
    if bull:
        return lo >= 2 * body and up <= 0.5 * body and x["c"] >= x["l"] + rng * 2 / 3
    return up >= 2 * body and lo <= 0.5 * body and x["c"] <= x["l"] + rng / 3


def slope(pts):
    n = len(pts)
    if n < 2:
        return 0.0
    mx, my = sum(p[0] for p in pts) / n, sum(p[1] for p in pts) / n
    sxx = sum((p[0] - mx) ** 2 for p in pts)
    return sum((p[0] - mx) * (p[1] - my) for p in pts) / sxx if sxx else 0.0


# ---------------- detection: bar-by-bar, causal ----------------
def detect(b, I):
    """Returns signals: dict(pattern, tech, side, sig=i, stop, target, vol_ok). Uses only bars <= sig."""
    n = len(b)
    seq, active, signals, seen = [], [], [], set()
    zz = dict(dir=1, i=0, p=b[0]["h"]) if n else None   # causal ZigZag: a swing is known once price reverses zz_atr*ATR
    zzM, majors, bounce_last, pb_done = (dict(dir=1, i=0, p=b[0]["h"]) if n else None), [], {}, set()   # wider ZigZag for major (key) levels

    def trend_dir(i):
        j = i - P["prior_bars"]
        if j < 0:
            return 0
        d = b[i]["c"] - b[j]["c"]
        return 1 if d >= P["prior_atr"] * I["atr"][i] else -1 if d <= -P["prior_atr"] * I["atr"][i] else 0

    def at_key(price, before):
        return any(abs(m["p"] - price) <= P["key_level_atr"] * I["atr"][t] for m in majors if m["known"] < before)
    tol = lambda i: max(P["tol_atr"] * I["atr"][i], P["tol_pct"] * b[i]["c"])
    flag_cool = -1

    def prior_trend(i, up):
        j = i - P["prior_bars"]
        if j < 0:
            return False
        return (b[i]["h"] - b[j]["c"] >= P["prior_atr"] * I["atr"][i]) if up else (b[j]["c"] - b[i]["l"] >= P["prior_atr"] * I["atr"][i])

    def next_level(side, price, A_):
        ahead = [m["p"] for m in majors if m["known"] <= t and side * (m["p"] - price) > 0.5 * A_]
        return (min(ahead) if side > 0 else max(ahead)) - side * 0.25 * A_ if ahead else None

    def emit(ins, sgl):
        wt = ins.get("trend0", 0)
        sgl.update(key_level=ins.get("key_level"), with_trend=(None if wt == 0 else wt == sgl["side"]), slanted=ins.get("slanted"))
        sd_, px, A_ = sgl["side"], b[t]["c"], I["atr"][t]
        sgl["target_type"] = sgl.get("target_type", "measured")
        if sgl["target_type"] == "measured" and P["target_mode"] != "measured":
            lvl = next_level(sd_, px, A_)
            if lvl is not None and (P["target_mode"] == "level" or sd_ * (lvl - sgl["target"]) > 0):
                sgl.update(target=lvl, target_type="next_level")
        signals.append(sgl)

    def add(inst):
        key = (inst["pattern"], inst["key"])
        if key not in seen:
            seen.add(key)
            start = inst.get("start", inst["key"])
            inst.update(state="formed", born=t, brk=None, trend0=trend_dir(start))
            ref = inst.get("extreme", inst["neck"](t)) if inst["family"] != "two" else None
            inst["key_level"] = at_key(ref, start) if ref is not None else None
            active.append(inst)

    for t in range(n):
        A = I["atr"][t]
        # --- ZigZag swing points (known at bar t, never earlier) ---
        new = []
        th = P["zz_atr"] * A
        if zz["dir"] > 0:
            if b[t]["h"] >= zz["p"]:
                zz.update(i=t, p=b[t]["h"])
            elif zz["p"] - b[t]["l"] >= th:
                new.append(dict(kind="H", i=zz["i"], p=zz["p"], known=t))
                zz.update(dir=-1, i=t, p=b[t]["l"])
        else:
            if b[t]["l"] <= zz["p"]:
                zz.update(i=t, p=b[t]["l"])
            elif b[t]["h"] - zz["p"] >= th:
                new.append(dict(kind="L", i=zz["i"], p=zz["p"], known=t))
                zz.update(dir=1, i=t, p=b[t]["h"])
        thM = P["major_zz_atr"] * A
        if zzM["dir"] > 0:
            if b[t]["h"] >= zzM["p"]:
                zzM.update(i=t, p=b[t]["h"])
            elif zzM["p"] - b[t]["l"] >= thM:
                majors.append(dict(kind="H", i=zzM["i"], p=zzM["p"], known=t))
                zzM.update(dir=-1, i=t, p=b[t]["l"])
        else:
            if b[t]["l"] <= zzM["p"]:
                zzM.update(i=t, p=b[t]["l"])
            elif b[t]["h"] - zzM["p"] >= thM:
                majors.append(dict(kind="L", i=zzM["i"], p=zzM["p"], known=t))
                zzM.update(dir=1, i=t, p=b[t]["h"])
        for p in new:
            seq.append(p)
            s = seq[-5:]
            for bear in (True, False):
                X, Y = ("H", "L") if bear else ("L", "H")
                ext = (lambda a: max(a)) if bear else (lambda a: min(a))
                # head & shoulders (5 pivots)
                if len(s) == 5 and [q["kind"] for q in s] == [X, Y, X, Y, X]:
                    ls, t1, hd, t2, rs = s
                    sg = 1 if bear else -1
                    neck = lambda x, t1=t1, t2=t2: t1["p"] + (t2["p"] - t1["p"]) * (x - t1["i"]) / max(1, t2["i"] - t1["i"])
                    if (sg * (hd["p"] - (ls["p"] if bear else ls["p"])) >= P["hs_head_atr"] * A and sg * (hd["p"] - rs["p"]) >= P["hs_head_atr"] * A
                            and abs(ls["p"] - rs["p"]) <= P["hs_shoulder_atr"] * A
                            and abs(t2["p"] - t1["p"]) / max(1, t2["i"] - t1["i"]) * 10 <= P["hs_neck_slope"] * A
                            and prior_trend(ls["i"], bear)):
                        add(dict(pattern="head_shoulders" if bear else "inverse_head_shoulders", key=hd["i"], side=-sg, neck=neck,
                                 height=abs(hd["p"] - neck(hd["i"])), invalid=hd["p"], extreme=hd["p"], family="hs", start=ls["i"],
                                 slanted=(t2["p"] < t1["p"]) if bear else (t2["p"] > t1["p"])))
                        continue
                    # triple top/bottom
                    tops = [ls["p"], hd["p"], rs["p"]]
                    if max(tops) - min(tops) <= tol(t) and all(P["top_gap"][0] <= c["i"] - a["i"] <= P["top_gap"][1] for a, c in ((ls, hd), (hd, rs))):
                        lv = min(t1["p"], t2["p"]) if bear else max(t1["p"], t2["p"])
                        if abs(ext(tops) - lv) >= P["min_trough_atr"] * A and prior_trend(ls["i"], bear):
                            add(dict(pattern="triple_top" if bear else "triple_bottom", key=rs["i"], side=-sg, neck=lambda x, lv=lv: lv,
                                     height=abs(ext(tops) - lv), invalid=ext(tops) + sg * 0.5 * A, extreme=ext(tops), family="multi"))
                            continue
                # double top/bottom (last 3 pivots)
                s3 = seq[-3:]
                if len(s3) == 3 and [q["kind"] for q in s3] == [X, Y, X]:
                    a, m, c = s3
                    sg = 1 if bear else -1
                    if (abs(a["p"] - c["p"]) <= tol(t) and P["top_gap"][0] <= c["i"] - a["i"] <= P["top_gap"][1]
                            and sg * (ext([a["p"], c["p"]]) - m["p"]) >= P["min_trough_atr"] * A and prior_trend(a["i"], bear)):
                        add(dict(pattern="double_top" if bear else "double_bottom", key=c["i"], side=-sg, neck=lambda x, lv=m["p"]: lv,
                                 height=abs(ext([a["p"], c["p"]]) - m["p"]), invalid=ext([a["p"], c["p"]]) + sg * 0.5 * A,
                                 extreme=ext([a["p"], c["p"]]), family="multi"))
            # ascending / descending triangle
            w = seq[-8:]
            for asc in (True, False):
                flat, ris = ("H", "L") if asc else ("L", "H")
                fl = [q for q in w if q["kind"] == flat]
                if len(fl) < 2:
                    continue
                cl = [fl[-1]]
                for q in reversed(fl[:-1]):
                    if abs(q["p"] - cl[-1]["p"]) <= tol(t):
                        cl.append(q)
                    else:
                        break
                if len(cl) < 2:
                    continue
                first = min(q["i"] for q in cl)
                rs_ = [q for q in w if q["kind"] == ris and q["i"] > first]
                mono = all((rs_[j + 1]["p"] > rs_[j]["p"]) if asc else (rs_[j + 1]["p"] < rs_[j]["p"]) for j in range(len(rs_) - 1))
                if len(rs_) >= 2 and mono and t - first >= P["tri_min_span"]:
                    sl = slope([(q["i"], q["p"]) for q in rs_])
                    if (sl if asc else -sl) >= P["tri_slope_atr"] * A:
                        R = max(q["p"] for q in cl) if asc else min(q["p"] for q in cl)
                        add(dict(pattern="ascending_triangle" if asc else "descending_triangle", key=first, side=1 if asc else -1,
                                 neck=lambda x, R=R: R, height=abs(R - rs_[0]["p"]), invalid=rs_[-1]["p"] - (0.5 * A if asc else -0.5 * A),
                                 stop_ref=rs_[-1]["p"], family="tri", lows=len(rs_)))
            # symmetrical triangle, channels, wedges: two fitted lines through the last 6 swings
            w6 = seq[-6:]
            hs_, ls_ = [(q["i"], q["p"]) for q in w6 if q["kind"] == "H"], [(q["i"], q["p"]) for q in w6 if q["kind"] == "L"]
            if len(w6) == 6 and len(hs_) >= 2 and len(ls_) >= 2 and t - w6[0]["i"] >= P["tri_min_span"]:
                sh, sl2 = slope(hs_), slope(ls_)
                mxh, myh = sum(x for x, _ in hs_) / len(hs_), sum(y for _, y in hs_) / len(hs_)
                mxl, myl = sum(x for x, _ in ls_) / len(ls_), sum(y for _, y in ls_) / len(ls_)
                up_ = lambda x, sh=sh, mx=mxh, my=myh: my + sh * (x - mx)
                lo_ = lambda x, sl2=sl2, mx=mxl, my=myl: my + sl2 * (x - mx)
                fit = max([abs(y - up_(x)) for x, y in hs_] + [abs(y - lo_(x)) for x, y in ls_]) <= P["line_fit_atr"] * A
                w0, w1 = up_(w6[0]["i"]) - lo_(w6[0]["i"]), up_(t) - lo_(t)
                fh, flt = abs(sh) <= P["line_flat"] * A, abs(sl2) <= P["line_flat"] * A
                name = None
                if fit and w0 > 0 and w1 > 0:
                    if fh and flt:
                        name = "horizontal_channel"
                    elif not fh and not flt and sh * sl2 > 0 and abs(sh - sl2) <= 0.25 * max(abs(sh), abs(sl2)):
                        name = "ascending_channel" if sh > 0 else "descending_channel"
                    elif w1 < P["converge"] * w0:
                        if sh < -P["line_flat"] * A and sl2 > P["line_flat"] * A:
                            name = "symmetrical_triangle"
                        elif sh > 0 and sl2 > sh:
                            name = "rising_wedge"
                        elif sl2 < 0 and sh < sl2:
                            name = "falling_wedge"
                if name:
                    add(dict(pattern=name, key=w6[0]["i"], side=0, neck=lambda x: 0, height=w0, invalid=float("nan"),
                             family="two", up=up_, lo=lo_, start=w6[0]["i"], hi_last=max(y for _, y in hs_[-1:]), lo_last=min(y for _, y in ls_[-1:])))
        # --- flags / pennants (bar level) ---
        if t > flag_cool and t >= P["cons_bars"][1] + P["pole_bars"] + 1:
            for bull in (True, False):
                best = None
                for nb in range(P["cons_bars"][0], P["cons_bars"][1] + 1):
                    c0 = t - nb + 1
                    cons = b[c0:t + 1]
                    pole = b[c0 - P["pole_bars"]:c0]
                    Ap = I["atr"][c0 - 1]
                    if bull:
                        start, end = min(x["l"] for x in pole), max(x["h"] for x in pole)
                        if pole.index(min(pole, key=lambda x: x["l"])) > pole.index(max(pole, key=lambda x: x["h"])):
                            continue
                    else:
                        start, end = max(x["h"] for x in pole), min(x["l"] for x in pole)
                        if pole.index(max(pole, key=lambda x: x["h"])) > pole.index(min(pole, key=lambda x: x["l"])):
                            continue
                    size = abs(end - start)
                    hi, lo = max(x["h"] for x in cons), min(x["l"] for x in cons)
                    if size < P["pole_atr"] * Ap or hi - lo > P["cons_frac"] * size or I["atr5"][t] > P["contraction"] * I["atr"][t]:
                        continue
                    if (bull and (lo < end - 0.5 * size or hi > end + tol(t))) or (not bull and (hi > end + 0.5 * size or lo < end - tol(t))):
                        continue
                    sh, sl_ = slope([(c0 + j, x["h"]) for j, x in enumerate(cons)]), slope([(c0 + j, x["l"]) for j, x in enumerate(cons)])
                    pennant = sh < 0 < sl_
                    flag = (sh <= 0 and sl_ <= 0) if bull else (sh >= 0 and sl_ >= 0)
                    if pennant or flag:
                        best = (nb, c0, hi, lo, size, pennant)
                if best:
                    nb, c0, hi, lo, size, pennant = best
                    name = ("bull_" if bull else "bear_") + ("pennant" if pennant else "flag")
                    lv = hi if bull else lo
                    add(dict(pattern=name, key=c0, side=1 if bull else -1, neck=lambda x, lv=lv: lv, height=size,
                             invalid=(lo if bull else hi), stop_ref=(lo if bull else hi), family="flag"))
                    flag_cool = t + 3
        # --- bounce at a major level: rejection candle at support/resistance, target the opposite level ---
        fired = set()
        for m in majors[-12:]:
            if m["known"] >= t:
                continue
            sd_ = 1 if m["kind"] == "L" else -1
            if sd_ in fired:
                continue
            x_, p_ = b[t], m["p"]
            touch = (x_["l"] <= p_ + 0.5 * A and x_["l"] >= p_ - A and x_["c"] > p_) if sd_ > 0 else (x_["h"] >= p_ - 0.5 * A and x_["h"] <= p_ + A and x_["c"] < p_)
            key = (m["i"], sd_)
            if touch and hammer(x_, sd_ > 0) and t - bounce_last.get(key, -99) > P["bounce_cool"]:
                tg = next_level(sd_, x_["c"], A)
                if tg is not None:
                    bounce_last[key] = t
                    fired.add(sd_)
                    ins_ = dict(pattern="level_bounce", trend0=trend_dir(t), key_level=True)
                    emit(ins_, dict(pattern="level_bounce", tech="BN", side=sd_, sig=t,
                                    stop=(min(x_["l"], p_) - A) if sd_ > 0 else (max(x_["h"], p_) + A),
                                    target=tg, target_type="opposite_level",
                                    vol_ok=I["vmed"][t] > 0 and x_["v"] >= P["vol_x"] * I["vmed"][t]))
        # --- PB50: discounted pullback into a look-left level, engulfing trigger (fourth video) ---
        if t >= 60 and len(seq) >= 3:
            for sd_ in (1, -1):
                if sd_ * (b[t]["c"] - I["ema50"][t]) < 0:
                    continue
                exts = [q for q in seq if q["kind"] == ("H" if sd_ > 0 else "L")]
                if not exts:
                    continue
                ex = exts[-1]
                bases = [q for q in seq if q["kind"] == ("L" if sd_ > 0 else "H") and q["i"] < ex["i"]]
                if not bases:
                    continue
                bs = bases[-1]
                pk = ex["i"]
                for i2 in range(ex["i"] + 1, t):
                    if (b[i2]["h"] > b[pk]["h"]) if sd_ > 0 else (b[i2]["l"] < b[pk]["l"]):
                        pk = i2
                if (pk, sd_) in pb_done or t - pk < 4:
                    continue
                Hh, Ll = (b[pk]["h"], bs["p"]) if sd_ > 0 else (bs["p"], b[pk]["l"])
                imp = Hh - Ll
                pbb = b[pk + 1:t]
                against = sum(1 for q in pbb if ((q["c"] < q["o"]) if sd_ > 0 else (q["c"] > q["o"])))
                ext_ = min(q["l"] for q in b[pk + 1:t + 1]) if sd_ > 0 else max(q["h"] for q in b[pk + 1:t + 1])
                mv = (b[pk]["h"] - ext_) if sd_ > 0 else (ext_ - b[pk]["l"])
                retr = ((Hh - ext_) if sd_ > 0 else (ext_ - Ll)) / imp if imp > 0 else 0
                lvls = [q["p"] for q in seq if q["i"] < bs["i"]] + [m["p"] for m in majors if m["known"] < t]
                lvl = min(lvls, key=lambda p_: abs(p_ - ext_)) if lvls else None
                pv, cu = b[t - 1], b[t]
                eng = (pv["c"] < pv["o"] and cu["c"] > cu["o"] and cu["o"] <= pv["c"] and cu["c"] >= pv["o"]) if sd_ > 0 else \
                      (pv["c"] > pv["o"] and cu["c"] < cu["o"] and cu["o"] >= pv["c"] and cu["c"] <= pv["o"])
                if against >= 3 and mv >= A and retr >= 0.5 and lvl is not None and abs(lvl - ext_) <= 0.5 * A and eng:
                    pb_done.add((pk, sd_))
                    emit(dict(pattern="pb50", trend0=sd_, key_level=True),
                         dict(pattern="pb50", tech="PB50", side=sd_, sig=t,
                              stop=(min(lvl, ext_, cu["l"]) - 0.5 * A) if sd_ > 0 else (max(lvl, ext_, cu["h"]) + 0.5 * A),
                              target=(Hh - 0.1 * A) if sd_ > 0 else (Ll + 0.1 * A), target_type="impulse_swing",
                              vol_ok=I["vmed"][t] > 0 and cu["v"] >= P["vol_x"] * I["vmed"][t]))
        # --- step active instances ---
        for ins in active:
            if ins["state"] == "dead":
                continue
            if ins["family"] == "two":
                c = b[t]["c"]
                if t - ins["born"] > P["max_wait"]:
                    ins["state"] = "dead"
                    continue
                u, l_ = ins["up"](t), ins["lo"](t)
                if c - u >= P["brk_atr"] * A:
                    ins.update(side=1, neck=lambda x, lv=u: lv, family="tri", stop_ref=ins["lo_last"], invalid=l_ - 0.5 * A)
                elif l_ - c >= P["brk_atr"] * A:
                    ins.update(side=-1, neck=lambda x, lv=l_: lv, family="tri", stop_ref=ins["hi_last"], invalid=u + 0.5 * A)
                else:
                    continue
                ins["key_level"] = at_key(ins["neck"](t), ins["start"])
            sd, c, x = ins["side"], b[t]["c"], b[t]
            lv = ins["neck"](t)
            fam = ins["family"]
            px = (x["h"] if sd < 0 else x["l"]) if fam == "hs" else c   # H&S: any trade past the head; others: a close
            if sd * (ins["invalid"] - px) > 0 and (fam in ("tri", "flag") or ins["state"] == "formed"):
                ins["state"] = "dead"
                continue
            if ins["state"] == "formed":
                if t - ins["born"] > P["max_wait"]:
                    ins["state"] = "dead"
                elif sd * (c - lv) >= P["brk_atr"] * A:
                    ins.update(state="broken", brk=t, level=lv, pb_ext=None, pb_started=False, run_ext=x["l"] if sd < 0 else x["h"])
                    vol_ok = I["vmed"][t] > 0 and x["v"] >= P["vol_x"] * I["vmed"][t]
                    ins["vol_ok"] = vol_ok
                    tgt = lv + sd * ins["height"]
                    if ins["family"] in ("hs", "multi"):
                        emit(ins, dict(pattern=ins["pattern"], tech="T0", side=sd, sig=t, stop=ins["extreme"] - sd * P["stop_atr"] * A, target=tgt, vol_ok=vol_ok))
                    else:
                        pre = b[max(0, t - P["buildup_bars"]):t]
                        bu = pre and max(q["h"] for q in pre) - min(q["l"] for q in pre) <= P["buildup_atr"] * A
                        emit(ins, dict(pattern=ins["pattern"], tech="T3" if bu else "BO", side=sd, sig=t,
                                            stop=ins["stop_ref"] - sd * P["stop_atr"] * A, target=tgt, vol_ok=vol_ok))
                continue
            # broken: T1 retest, T2 first pullback, T6 build-up (head & shoulders family)
            age = t - ins["brk"]
            if age > P["max_wait"]:
                ins["state"] = "dead"
                continue
            lv, tgt = ins["level"], ins["level"] + sd * ins["height"]
            if ins["family"] in ("hs", "multi") and sd * (lv - c) > ins["height"]:
                ins["state"] = "dead"   # failed breakdown went all the way back
                continue
            if age <= P["retest_bars"] and not ins.get("t1") and abs((x["h"] if sd < 0 else x["l"]) - lv) <= P["retest_atr"] * A \
                    and hammer(x, sd > 0) and sd * (c - lv) > 0:
                ins["t1"] = True
                emit(ins, dict(pattern=ins["pattern"], tech="T1", side=sd, sig=t, stop=(x["h"] if sd < 0 else x["l"]) - sd * P["retest_stop_atr"] * A,
                                    target=tgt, vol_ok=ins["vol_ok"]))
            if not ins.get("t2"):
                ext_now = x["l"] if sd < 0 else x["h"]
                if not ins["pb_started"]:
                    if sd * (ext_now - ins["run_ext"]) > 0:
                        ins["run_ext"] = ext_now
                    elif sd * (b[t - 1]["l" if sd > 0 else "h"] - x["l" if sd > 0 else "h"]) > 0:
                        ins.update(pb_started=True, pb_ext=x["h"] if sd < 0 else x["l"])
                else:
                    ins["pb_ext"] = max(ins["pb_ext"], x["h"]) if sd < 0 else min(ins["pb_ext"], x["l"])
                    if sd * (c - ins["run_ext"]) >= P["brk_atr"] * A:
                        ins["t2"] = True
                        emit(ins, dict(pattern=ins["pattern"], tech="T2", side=sd, sig=t, stop=ins["pb_ext"] - sd * P["retest_stop_atr"] * A,
                                            target=tgt, vol_ok=ins["vol_ok"]))
            if ins["family"] == "hs" and not ins.get("t6") and age >= 4:
                win = b[t - 3:t + 1]
                hi, lo = max(q["h"] for q in win), min(q["l"] for q in win)
                if hi - lo <= P["buildup_atr"] * A and abs(I["sma20"][t] - c) <= 0.5 * A:
                    ins.setdefault("bu", (hi, lo))
                if "bu" in ins:
                    hi, lo = ins["bu"]
                    if sd * (c - (lo if sd < 0 else hi)) >= P["brk_atr"] * A:
                        ins["t6"] = True
                        emit(ins, dict(pattern=ins["pattern"], tech="T6", side=sd, sig=t, stop=(hi if sd < 0 else lo) - sd * P["stop_atr"] * A,
                                            target=tgt, vol_ok=ins["vol_ok"]))
        active = [q for q in active if q["state"] != "dead"]
    return signals


# ---------------- trade simulation (uses bars after the signal only) ----------------
def simulate(b, s, entry_i, stop, target):
    sd = s
    if entry_i >= len(b):
        return None
    e = b[entry_i]["o"] * (1 + sd * P["slip"])
    risk = sd * (e - stop)
    if risk <= 0 or sd * (target - e) <= 0:
        return None
    if risk < P["min_stop_cost_x"] * e * 2 * (P["fee"] + P["slip"]):
        return "too_tight"
    if P["min_rr"] > 0 and (sd * (target - e) - e * 2 * (P["fee"] + P["slip"])) < P["min_rr"] * risk:
        return "low_rr"   # reward after costs below min_rr x risk (third video: reward vs risk check)
    for j in range(entry_i, min(len(b), entry_i + P["max_hold"])):
        x = b[j]
        hit_s = (x["l"] <= stop) if sd > 0 else (x["h"] >= stop)
        hit_t = (x["h"] >= target) if sd > 0 else (x["l"] <= target)
        if hit_s:   # stop first when both touch (pessimistic)
            px = min(stop, x["o"]) if sd > 0 else max(stop, x["o"])
            return finish(e, px, sd, risk, j - entry_i + 1, "stop")
        if hit_t:
            return finish(e, target, sd, risk, j - entry_i + 1, "target")
    j = min(len(b), entry_i + P["max_hold"]) - 1
    if j < entry_i or j == len(b) - 1 and entry_i + P["max_hold"] > len(b):
        return None   # not finished yet: don't score open trades
    return finish(e, b[j]["c"], sd, risk, j - entry_i + 1, "time")


def finish(e, px, sd, risk, bars, why):
    px = px * (1 - sd * P["slip"])
    pnl = sd * (px - e) - P["fee"] * (e + px)
    return dict(entry=e, exit=px, R=pnl / risk, bars=bars, exit_reason=why)


def baseline(b, I, sd, risk_atr, rr, rng):
    out = []
    for _ in range(P["baseline_draws"]):
        i = rng.randrange(60, max(61, len(b) - P["max_hold"] - 2))
        e = b[i + 1]["o"]
        A = I["atr"][i]
        mr, P["min_rr"] = P["min_rr"], 0.0   # baseline copies the trade's own R distances, so no RR filter here
        r = simulate(b, sd, i + 1, e - sd * risk_atr * A, e + sd * risk_atr * A * rr)
        P["min_rr"] = mr
        if isinstance(r, dict):
            out.append(r["R"])
    return out


def backtest(bars_by_sym):
    trades, skipped, rng = [], defaultdict(int), random.Random(7)
    for sym, b in bars_by_sym.items():
        if len(b) < 200:
            print(f"{sym}: only {len(b)} 15-min candles, need at least 200: skipped")
            continue
        I = indicators(b)
        cut = int(len(b) * P["train_frac"])
        for s in detect(b, I):
            r = simulate(b, s["side"], s["sig"] + 1, s["stop"], s["target"])
            if r == "too_tight":
                skipped["stop tighter than 4x round-trip cost"] += 1
                continue
            if r == "low_rr":
                skipped[f"reward under {P['min_rr']}x risk after costs"] += 1
                continue
            if not r:
                skipped["no fill / still open"] += 1
                continue
            A = I["atr"][s["sig"]]
            risk_atr = abs(r["entry"] - s["stop"]) / A if A else 1
            rr = abs(s["target"] - r["entry"]) / abs(r["entry"] - s["stop"])
            bl = baseline(b, I, s["side"], risk_atr, rr, rng)
            trades.append(dict(coin=sym, pattern=s["pattern"], tech=s["tech"], side="long" if s["side"] > 0 else "short",
                               time_utc=datetime.fromtimestamp(b[s["sig"]]["t"] / 1000, tz=timezone.utc).strftime("%Y-%m-%d %H:%M"),
                               split="test" if s["sig"] >= cut else "train", vol_ok=s["vol_ok"], key_level=s.get("key_level"),
                               with_trend=s.get("with_trend"), slanted=s.get("slanted"), target_type=s.get("target_type"), stop=s["stop"], target=s["target"],
                               baseline_R=stt.mean(bl) if bl else None, rr=round(rr, 3), **r))
    return trades, skipped


def summarize(ts):
    if not ts:
        return None
    R = [t["R"] for t in ts]
    eq, peak, dd = 0, 0, 0
    for r in R:
        eq += r
        peak = max(peak, eq)
        dd = min(dd, eq - peak)
    gw, gl = sum(r for r in R if r > 0), -sum(r for r in R if r < 0)
    bl = [t["baseline_R"] for t in ts if t["baseline_R"] is not None]
    return dict(n=len(R), win=sum(r > 0 for r in R) / len(R) * 100, avgR=stt.mean(R), pf=gw / gl if gl else float("inf"),
                maxdd=dd, bars=stt.mean(t["bars"] for t in ts), base=stt.mean(bl) if bl else float("nan"),
                rr=stt.median(t["rr"] for t in ts if "rr" in t) if any("rr" in t for t in ts) else float("nan"))


def report(trades, skipped, out_dir="."):
    groups = defaultdict(list)
    for t in trades:
        groups[(t["pattern"], t["tech"])].append(t)
    hdr = f"{'pattern':24}{'entry':6}{'n':>5}{'win%':>7}{'avgR':>7}{'medRR':>7}{'PF':>6}{'maxDD':>7}{'random':>8}{'vol n':>7}{'vol R':>7}{'test n':>8}{'test R':>8}"
    print("\n" + hdr + "\n" + "-" * len(hdr))
    rows = []
    for key in sorted(groups):
        g = groups[key]
        a, v, te = summarize(g), summarize([t for t in g if t["vol_ok"]]), summarize([t for t in g if t["split"] == "test"])
        print(f"{key[0]:24}{key[1]:6}{a['n']:>5}{a['win']:>7.1f}{a['avgR']:>7.2f}{a['rr']:>7.2f}{min(a['pf'], 99):>6.2f}{a['maxdd']:>7.1f}{a['base']:>8.2f}"
              f"{(v['n'] if v else 0):>7}{(v['avgR'] if v else float('nan')):>7.2f}{(te['n'] if te else 0):>8}{(te['avgR'] if te else float('nan')):>8.2f}"
              + ("   <- under 30 test trades: too few to judge" if not te or te["n"] < 30 else ""))
        rows.append(dict(pattern=key[0], entry=key[1], trades=a["n"], win_pct=round(a["win"], 1), avg_R=round(a["avgR"], 3), median_reward_risk=round(a["rr"], 2),
                         profit_factor=round(min(a["pf"], 99), 2), max_drawdown_R=round(a["maxdd"], 2), random_baseline_R=round(a["base"], 3),
                         volume_confirmed_trades=v["n"] if v else 0, volume_confirmed_avg_R=round(v["avgR"], 3) if v else "",
                         test_trades=te["n"] if te else 0, test_avg_R=round(te["avgR"], 3) if te else ""))
    print("\nQuality tags (claims from the second course), edge = avg R minus random-entry R on the same trades:")
    print(f"{'tag':34}{'with n':>8}{'edge':>8}{'test':>8}{'without n':>11}{'edge':>8}{'test':>8}")
    def edge(ts):
        d = [t["R"] - t["baseline_R"] for t in ts if t["baseline_R"] is not None]
        return (stt.mean(d) if d else float("nan"))
    for tag, label in (("key_level", "pattern at a major level"), ("with_trend", "break in the prior trend direction"),
                       ("slanted", "H&S with slanted neckline"), ("vol_ok", "breakout volume 1.5x median")):
        yes, no = [t for t in trades if t.get(tag) is True], [t for t in trades if t.get(tag) is False]
        ty, tn = [t for t in yes if t["split"] == "test"], [t for t in no if t["split"] == "test"]
        print(f"{label:34}{len(yes):>8}{edge(yes):>8.2f}{edge(ty):>8.2f}{len(no):>11}{edge(no):>8.2f}{edge(tn):>8.2f}")
    for why, c in skipped.items():
        print(f"skipped: {c} signals ({why})")
    if trades:
        low = sum(t["rr"] < 1 for t in trades) / len(trades) * 100
        print(f"\nReward vs risk: median {stt.median(t['rr'] for t in trades):.2f}; {low:.0f}% of trades risk more than they target."
              + (" Such trades need a high win rate just to break even; try --min-rr 1.0 or 1.5 (third video's check)." if low > 50 else ""))
    print(f"\nCosts used: fee {P['fee']*100:.2f}% per side, slippage {P['slip']*100:.3f}% per fill. R is after costs.")
    print("avgR > random baseline in the TEST split, with 30+ trades, is the minimum bar before paper trading a setup.")
    if trades:
        with open(os.path.join(out_dir, "backtest_trades.csv"), "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(trades[0].keys()))
            w.writeheader()
            w.writerows(trades)
        with open(os.path.join(out_dir, "backtest_summary.csv"), "w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
            w.writeheader()
            w.writerows(rows)
        print("Wrote backtest_trades.csv and backtest_summary.csv")


# ---------------- self-test ----------------
def synth(seed, plant=True, n=1400):
    rng = random.Random(seed)
    path, p, base = [], 100.0, 100.0
    for i in range(n):
        o = p
        if plant:   # repeating double top: up 80, down 30, up 30 (to the same high), down 60, flat 150
            ph = i % 350
            base += 0.12 if ph < 80 else -0.15 if ph < 110 else 0.15 if ph < 140 else -0.18 if ph < 200 else 0.0
            p = base + rng.gauss(0, 0.06)
        else:
            p = max(1, p + rng.gauss(0, 0.12))
        path.append(dict(t=1_700_000_000_000 + i * 900000, o=o, h=max(o, p) + abs(rng.gauss(0, 0.06)),
                         l=min(o, p) - abs(rng.gauss(0, 0.06)), c=p, v=100 + rng.random() * 50))
    return path


def selftest():
    ok = True
    b = synth(1)
    full = detect(b, indicators(b))
    for T in (500, 800, 1100):
        part = detect(b[:T], indicators(b[:T]))
        a = {(s["pattern"], s["tech"], s["sig"], round(s["stop"], 6)) for s in full if s["sig"] < T - 1}
        c = {(s["pattern"], s["tech"], s["sig"], round(s["stop"], 6)) for s in part if s["sig"] < T - 1}
        same = a == c
        ok &= same
        print(f"look-ahead check, cut at bar {T}: {'PASS' if same else 'FAIL'} ({len(a)} signals before the cut)")
    pats = defaultdict(int)
    for s in full:
        pats[s["pattern"] + "/" + s["tech"]] += 1
    print("signals on planted double-top / flag data:", dict(sorted(pats.items())))
    found = any(s["pattern"] in ("double_top", "triple_top", "head_shoulders") for s in full)
    print("planted bearish reversal detected:", "PASS" if found else "FAIL")
    ok &= found
    rw = {f"RW{k}": synth(10 + k, plant=False, n=3000) for k in range(3)}
    trades, skipped = backtest(rw)
    s = summarize(trades)
    if s:
        print(f"random-walk data (no real patterns): {s['n']} trades, avg {s['avgR']:.2f}R vs random entries {s['base']:.2f}R "
              f"(should be close to each other and to zero or below after costs)")
    print("SELFTEST", "PASSED" if ok else "FAILED")
    return ok


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", help="crypto_data folder (candles_5m/*.csv)")
    ap.add_argument("--json", help="dashboard 'Download everything' JSON file")
    ap.add_argument("--coins", default="BTC,ETH,SOL")
    ap.add_argument("--tf", type=int, default=15, choices=[15, 60, 240, 1440],
                    help="candle size in minutes: 15 (from 5-min files) or 60 / 240 / 1440 for swing testing (from hourly files)")
    ap.add_argument("--fee", type=float, help="fee per side as a fraction, e.g. 0.001 = 0.1%%")
    ap.add_argument("--slip", type=float, help="slippage per fill as a fraction")
    ap.add_argument("--target", choices=["best", "measured", "level"], help="best (default): the farther of the measured move and the next major level; measured: old behaviour; level: always the next major level")
    ap.add_argument("--tight-stops", action="store_true", help="retest (T1) and first-pullback (T2) entries: stop 0.25 ATR beyond the candle / pullback instead of 1 ATR")
    ap.add_argument("--min-rr", type=float, help="skip trades whose reward after costs is below this multiple of risk, e.g. 1.5")
    ap.add_argument("--min-stop-x", type=float, help="skip trades whose stop is closer than this many round-trip costs (default 4)")
    ap.add_argument("--selftest", action="store_true")
    a = ap.parse_args()
    if a.fee is not None:
        P["fee"] = a.fee
    if a.slip is not None:
        P["slip"] = a.slip
    if a.target:
        P["target_mode"] = a.target
    if a.tight_stops:
        P["retest_stop_atr"] = 0.25
    if a.min_rr is not None:
        P["min_rr"] = a.min_rr
    if a.min_stop_x is not None:
        P["min_stop_cost_x"] = a.min_stop_x
    if a.selftest:
        sys.exit(0 if selftest() else 1)
    if not a.data and not a.json:
        ap.error("give --data crypto_data or --json file (or --selftest)")
    bars = {}
    for sym in a.coins.split(","):
        if a.tf == 15:
            c5 = load_5m_with_1m(a.data, sym) if a.data else load_5m_json(a.json, sym)
            bars[sym] = resample(c5)
            print(f"{sym}: {len(c5)} 5-min candles → {len(bars[sym])} complete 15-min candles")
        else:
            if not a.data:
                ap.error("--tf 60/240/1440 needs --data (the collector's candles_1h files)")
            c1 = load_5m_dir(a.data, sym, "candles_1h")
            bars[sym] = resample(c1, a.tf, 60)
            print(f"{sym}: {len(c1)} hourly candles → {len(bars[sym])} complete {a.tf}-min candles")
    if a.tf >= 240:   # swing timeframes: patterns take longer to form and play out; time limits scale to days
        P.update(max_wait=30, max_hold=60 if a.tf == 240 else 20, prior_bars=30 if a.tf == 240 else 20, retest_bars=8)
        print("Swing timeframe: wait up to 30 candles for a break, hold up to", P["max_hold"], "candles.")
    trades, skipped = backtest(bars)
    report(trades, skipped)


if __name__ == "__main__":
    main()
