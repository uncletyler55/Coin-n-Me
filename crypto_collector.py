#!/usr/bin/env python3
"""
Crypto data collector for BTC, ETH and SOL.

Runs on your own computer and keeps collecting while the dashboard page is closed.
Saves everything as CSV files into a folder (default: ./crypto_data next to this script),
using the same layout the dashboard's "Data recorder" writes, so both can share one folder.

  crypto_data/
    candles_5m/BTC_2026-12-06.csv   5-minute candles, one file per coin per UTC day
    candles_1h/BTC_2026-12.csv      hourly candles, one file per coin per month
    markets/markets_2026-12-06.csv  price, market cap, 24h volume, 1h/24h/7d change (every 5 min)
    news/news_2026-12-06.csv        crypto headlines (CoinDesk, Cointelegraph, Decrypt)
    collector.log                   what happened on each run

Re-running never duplicates rows: each file is merged by time and rewritten.

Usage (only Python 3.8+ needed, no extra packages):
  python crypto_collector.py            keep running, collect every 5 minutes (Ctrl+C to stop)
  python crypto_collector.py --once     collect once and exit (for Task Scheduler / cron)
  python crypto_collector.py --dir D:\\my_data   save somewhere else

Live data from Coinbase Exchange (falls back to Binance.US, then CoinGecko) and CoinGecko.
"""
import argparse, csv, io, json, os, sys, time, logging
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from urllib.request import Request, urlopen

try:  # time_local is US Eastern (EST/EDT) everywhere, including GitHub's UTC servers
    from zoneinfo import ZoneInfo
    EASTERN = ZoneInfo("America/New_York")
except Exception:  # Python 3.8, or Windows without the tzdata package: fall back to this computer's clock
    EASTERN = None

COINS = [  # symbol, CoinGecko id, Coinbase product, Binance.US symbols
    ("BTC", "bitcoin", "BTC-USD", ["BTCUSD", "BTCUSDT"]),
    ("ETH", "ethereum", "ETH-USD", ["ETHUSD", "ETHUSDT"]),
    ("SOL", "solana", "SOL-USD", ["SOLUSD", "SOLUSDT"]),
    # watch-only (2026-12-08): recorded, not part of the betting rules
    ("XRP", "ripple", "XRP-USD", ["XRPUSD", "XRPUSDT"]),
    ("HYPE", "hyperliquid", "HYPE-USD", []),
]
FEEDS = [
    ("CoinDesk", "https://www.coindesk.com/arc/outboundfeeds/rss/"),
    ("Cointelegraph", "https://cointelegraph.com/rss"),
    ("Decrypt", "https://decrypt.co/feed"),
]
CANDLE_HDR = ["time_utc", "time_local", "open", "high", "low", "close", "volume", "source"]
MARKET_HDR = ["time_utc", "coin", "time_local", "price", "market_cap", "volume_24h", "chg_1h_pct", "chg_24h_pct", "chg_7d_pct"]
NEWS_HDR = ["published_utc", "title", "source", "link"]
UA = {"User-Agent": "crypto-collector/1.0 (personal dashboard)", "Accept": "application/json, application/xml, text/xml, */*"}

log = logging.getLogger("collector")


# ---------- helpers ----------
def get(url, as_json=True, timeout=20):
    with urlopen(Request(url, headers=UA), timeout=timeout) as r:
        data = r.read()
    return json.loads(data) if as_json else data


def iso(ms):
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def local(ms):
    return datetime.fromtimestamp(ms / 1000, tz=EASTERN).strftime("%Y-%m-%d %H:%M")


def utc_day(ms):
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).strftime("%Y-%m-%d")


def utc_month(ms):
    return datetime.fromtimestamp(ms / 1000, tz=timezone.utc).strftime("%Y-%m")


def merge_write(path, header, rows, key_cols=1):
    """Merge rows into a CSV keyed by the first key_cols columns, newest data wins; atomic rewrite."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    existing = {}
    if os.path.exists(path):
        with open(path, newline="", encoding="utf-8") as f:
            rd = csv.reader(f)
            next(rd, None)
            for row in rd:
                if row:
                    existing[tuple(row[:key_cols])] = row
    before = len(existing)
    for row in rows:
        existing[tuple(str(x) for x in row[:key_cols])] = [str(x) for x in row]
    tmp = path + ".tmp"
    with open(tmp, "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(header)
        for k in sorted(existing):
            w.writerow(existing[k])
    os.replace(tmp, path)
    return len(existing) - before


# ---------- sources ----------
def candles_coinbase(product, gran):
    d = get(f"https://api.exchange.coinbase.com/products/{product}/candles?granularity={gran}")
    if not isinstance(d, list) or not d:
        raise ValueError("empty")
    return sorted(({"t": int(t) * 1000, "o": float(o), "h": float(h), "l": float(l), "c": float(c), "v": float(v)}
                   for t, l, h, o, c, v in d), key=lambda x: x["t"])


def candles_binance(symbols, interval):
    for s in symbols:
        try:
            d = get(f"https://api.binance.us/api/v3/klines?symbol={s}&interval={interval}&limit=500")
            if isinstance(d, list) and d:
                return [{"t": int(k[0]), "o": float(k[1]), "h": float(k[2]), "l": float(k[3]), "c": float(k[4]), "v": float(k[5])} for k in d]
        except Exception:
            pass
    raise ValueError("no pair")


def candles_gecko_5m(cg_id):
    d = get(f"https://api.coingecko.com/api/v3/coins/{cg_id}/market_chart?vs_currency=usd&days=1")
    buckets = {}
    for t, p in d["prices"]:
        k = int(t // 300000 * 300000)
        b = buckets.get(k)
        if not b:
            buckets[k] = {"t": k, "o": p, "h": p, "l": p, "c": p, "v": 0.0}
        else:
            b["h"], b["l"], b["c"] = max(b["h"], p), min(b["l"], p), p
    out = [buckets[k] for k in sorted(buckets)]
    for i in range(1, len(out)):
        out[i]["o"] = out[i - 1]["c"]
        out[i]["h"], out[i]["l"] = max(out[i]["h"], out[i]["o"]), min(out[i]["l"], out[i]["o"])
    return out


def fetch_candles(coin, minutes):
    sym, cg_id, product, bn = coin
    tries = [("Coinbase", lambda: candles_coinbase(product, minutes * 60)),
             ("Binance.US", lambda: candles_binance(bn, "5m" if minutes == 5 else "1h"))]
    if minutes == 5:
        tries.append(("CoinGecko", lambda: candles_gecko_5m(cg_id)))
    for name, fn in tries:
        try:
            return fn(), name
        except Exception as e:
            log.debug("%s %sm from %s failed: %s", sym, minutes, name, e)
    return None, None


def fetch_news():
    items = []
    for src, url in FEEDS:
        try:
            root = ET.fromstring(get(url, as_json=False))
            for it in root.iter("item"):
                title = " ".join((it.findtext("title") or "").split())
                link = (it.findtext("link") or "").strip()
                pub = it.findtext("pubDate")
                if not title or not pub:
                    continue
                try:
                    ms = parsedate_to_datetime(pub).timestamp() * 1000
                except Exception:
                    continue
                items.append([iso(ms), title, src, link])
        except Exception as e:
            log.debug("news %s failed: %s", src, e)
    return items


# ---------- one collection pass ----------
def collect(base, state):
    now = time.time()
    # the in-progress candle is skipped so saved candles are final
    cut5 = int(now // 300 * 300) * 1000
    for coin in COINS:
        sym = coin[0]
        rows, src = fetch_candles(coin, 5)
        if rows:
            done = [c for c in rows if c["t"] < cut5]
            by_day = {}
            for c in done:
                by_day.setdefault(utc_day(c["t"]), []).append(
                    [iso(c["t"]), local(c["t"]), c["o"], c["h"], c["l"], c["c"], c["v"], src])
            added = sum(merge_write(os.path.join(base, "candles_5m", f"{sym}_{d}.csv"), CANDLE_HDR, r) for d, r in by_day.items())
            log.info("%s 5-min: %d new candles (%s)", sym, added, src)
        else:
            log.warning("%s 5-min: no source reachable", sym)

    if now - state.get("hourly", 0) >= 3600:
        cut1 = int(now // 3600 * 3600) * 1000
        for coin in COINS:
            sym = coin[0]
            rows, src = fetch_candles(coin, 60)
            if rows:
                by_m = {}
                for c in rows:
                    if c["t"] < cut1:
                        by_m.setdefault(utc_month(c["t"]), []).append(
                            [iso(c["t"]), local(c["t"]), c["o"], c["h"], c["l"], c["c"], c["v"], src])
                added = sum(merge_write(os.path.join(base, "candles_1h", f"{sym}_{m}.csv"), CANDLE_HDR, r) for m, r in by_m.items())
                log.info("%s hourly: %d new candles (%s)", sym, added, src)
        state["hourly"] = now

    try:
        ids = ",".join(c[1] for c in COINS)
        d = get(f"https://api.coingecko.com/api/v3/coins/markets?vs_currency=usd&ids={ids}&price_change_percentage=1h,24h,7d")
        sym_of = {c[1]: c[0] for c in COINS}
        ms = now * 1000
        rows = [[iso(ms), sym_of[x["id"]], local(ms), x.get("current_price"), x.get("market_cap"), x.get("total_volume"),
                 x.get("price_change_percentage_1h_in_currency"), x.get("price_change_percentage_24h_in_currency"),
                 x.get("price_change_percentage_7d_in_currency")] for x in d if x.get("id") in sym_of]
        merge_write(os.path.join(base, "markets", f"markets_{utc_day(ms)}.csv"), MARKET_HDR, rows, key_cols=2)
        log.info("markets: snapshot saved")
    except Exception as e:
        log.warning("markets: %s", e)

    if now - state.get("news", 0) >= 900:
        items = fetch_news()
        by_day = {}
        for r in items:
            by_day.setdefault(r[0][:10], []).append(r)
        added = sum(merge_write(os.path.join(base, "news", f"news_{d}.csv"), NEWS_HDR, r, key_cols=2) for d, r in by_day.items())
        log.info("news: %d new headlines", added)
        state["news"] = now


def main():
    ap = argparse.ArgumentParser(description="Collect BTC/ETH/SOL market data into CSV files.")
    ap.add_argument("--dir", default=os.path.join(os.path.dirname(os.path.abspath(__file__)), "crypto_data"))
    ap.add_argument("--once", action="store_true", help="collect once and exit (for schedulers)")
    ap.add_argument("--verbose", action="store_true")
    a = ap.parse_args()
    os.makedirs(a.dir, exist_ok=True)
    logging.basicConfig(level=logging.DEBUG if a.verbose else logging.INFO, format="%(asctime)s  %(message)s",
                        handlers=[logging.StreamHandler(sys.stdout), logging.FileHandler(os.path.join(a.dir, "collector.log"), encoding="utf-8")])
    state_path = os.path.join(a.dir, ".collector_state.json")
    try:
        state = json.load(open(state_path))
    except Exception:
        state = {}
    log.info("Saving to %s", a.dir)
    while True:
        try:
            collect(a.dir, state)
            json.dump(state, open(state_path, "w"))
        except Exception as e:
            log.exception("collection pass failed: %s", e)
        if a.once:
            break
        # wake 20 s after each 5-minute mark, when the last candle has closed
        wait = 300 - (time.time() % 300) + 20
        log.info("next collection in %d s", wait)
        try:
            time.sleep(wait)
        except KeyboardInterrupt:
            log.info("stopped")
            break


if __name__ == "__main__":
    try:
        main()
    except KeyboardInterrupt:
        pass
