# Coin-n-Me: Crypto Live Dashboard

Live BTC, ETH and SOL dashboard with 15-minute and swing (days–weeks) long/short calls, a chart-pattern knowledge base, and a data collector that runs in the cloud.

**Live page:** https://uncletyler55.github.io/Coin-n-Me/ (once GitHub Pages is on, see below)

## What's here

| File | What it is |
|---|---|
| `index.html` | The dashboard. It runs entirely in your browser and fetches live prices from Coinbase (with Binance.US and CoinGecko as backups). |
| Chat (in `index.html`) | **Ask the agent** button: *Logic* mode answers long/short questions from the dashboard's own analysis for free. *Claude* mode sends that analysis to Claude with your question, using your own Anthropic API key, which stays in your browser and is never stored in this repo. |
| `crypto_collector.py` | Saves 5-minute and hourly candles, market stats and news as CSV files. Python 3.8+, no extra packages. |
| `.github/workflows/collect.yml` | Runs the collector on GitHub's servers every 30 minutes and saves the results into `data/`. |
| `data/` | The collected data: `candles_5m/`, `candles_1h/`, `markets/`, `news/`. |
| `pattern_backtest.py` | Pattern detector and backtester, with no look-ahead and with fees and slippage. Example: `python pattern_backtest.py --data data --tf 15` (uses the 1-minute history too; `--tf 240` needs about 5 weeks of hourly candles before it has enough) |
| `crypto_pattern_knowledge_base.md`, `crypto_patterns.json` | Trading rules learned from four videos, with what each video taught kept separate from added assumptions. |

## Always online

- **The page** is served by GitHub Pages, so it's reachable from any device at the link above.
- **The data** keeps building around the clock through the GitHub Actions workflow, even when every computer is off. Each run grabs the last ~25 hours of 5-minute candles, so a late or skipped run doesn't leave gaps.
- **Calls, grading, alerts and the self-tuning** run inside the page, so they happen while the page is open somewhere: a phone, a laptop, or a computer left on with the tab open. Their history is stored in that browser. Use the page's **Data recorder** to save it to files.

## Turning on the link (one-time)

1. Settings → General → Danger Zone → **Change visibility** → Public. Free GitHub Pages needs a public repo. The repo contains no passwords or keys.
2. Settings → **Pages** → Build and deployment → Source: *Deploy from a branch* → Branch: `main`, folder `/ (root)` → Save.
3. After about a minute, the link above works.

## Checking the collector

Open the **Actions** tab → *Collect market data*. Each run shows what was saved, and **Run workflow** starts one by hand. In a private repo, each run uses about 1 of the free 2,000 Actions minutes per month; public repos aren't limited. GitHub may pause scheduled workflows in repos with no activity for a long time. It shows a notice, and one click re-enables it.

## Disclaimer

For research and paper trading only. Nothing here places trades, and nothing here is financial advice. Short-term crypto price direction is close to a coin flip, so check the dashboard's own graded record before trusting any call.
