# Key moments vs real Kalshi 15-minute markets (KXBTC15M / KXETH15M / KXSOL15M)

Data: Kalshi's public market data for 5,204 windows (all 3,704 key-moment windows Apr–Dec 2026 plus a random 1,500 routine windows); markets found for 5,125, minute prices for 5,124.
Rules fixed before the download: buy our side at the end of the window's first minute (UP = yes ask; DOWN = 1 − yes bid), also tested at minute 2 and at the mid (best case); settle on Kalshi's own result; taker fee 0.07 × P × (1 − P) per contract.

- Kalshi's result matched the Coinbase start-to-end direction in 93.5% of windows (Kalshi settles on the CF Benchmarks index averaged over the last minute).
- Key moments were right 53.3% (Apr–Sep, 2,569) / 53.1% (Oct–Dec, 1,080) on Kalshi's results, vs 55% on Coinbase.
- Our side cost 50.8¢ / 51.8¢ on average at the minute-1 ask: the market had already moved part of the way.
- Expected value per contract after the taker fee, minute-1 ask: +0.87¢ (95% CI −0.98 to +2.72) / −0.40¢ (−3.31 to +2.51). Minute-2 ask: +0.38¢ / −1.42¢. Mid (best case): +1.79¢ / +0.15¢. With no fee: +2.48¢ / +1.22¢.
- Buying only when our side cost ≤ 50¢ (about 45–48% of key windows): +0.99¢ (−1.73 to +3.71) / +2.70¢ (−1.67 to +7.07). Not significant.
- Routine windows: −2.42¢ / +0.59¢ after the fee.
- Median bid-ask spread a minute in: 1¢. At the very open the book is empty (ask 100¢, bid 1¢), so the first realistic price is during minute 1.

Conclusion: the key-moment edge is real on Coinbase prices, but Kalshi's prices and settlement shrink it to about break-even after the taker fee. Best case (no fee, buying ≤ 50¢) is around +1 to +3¢ per contract and not statistically proven. The forward test keeps tracking it.
