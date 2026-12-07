# More patterns in BTC/ETH/SOL 15-minute data: found on Apr–Sep 2026, checked on Oct–Dec

Trade window as in the forward test: from the open of the slot's 2nd minute to 15 minutes later. Inputs use only earlier minutes.

## Patterns that hold up (about size and timing, not direction)
**1. Volatility clusters.** The last hour's realized volatility predicts how big the next 15-minute move will be.

| Coin | Spearman (Apr–Sep / Oct–Dec) | Avg size, quietest → busiest fifth, Apr–Sep (bps) | Same, Oct–Dec | Moves > 25 bps, quietest → busiest fifth, Oct–Dec |
|---|---|---|---|---|
| BTC | 0.39 / 0.48 | 6.3 → 22.7 | 6.6 → 39.3 | 3.0% → 51.5% |
| ETH | 0.37 / 0.43 | 8.5 → 28.3 | 8.8 → 40.3 | 4.1% → 52.1% |
| SOL | 0.36 / 0.39 | 11.1 → 34.1 | 13.2 → 45.5 | 12.3% → 59.8% |

With fees of 12.5 bps per round trip, a quiet-hour slot typically moves only about 6–13 bps in total. Even a perfect call there barely covers fees.

**2. Time of day.** Moves are biggest 13:00–16:00 UTC (8–11 AM ET, the US open) and smallest about 07:00–11:00 UTC (2–6 AM ET).
The hour-by-hour profile correlates 0.89 between the two periods.

**3. Weekends are quieter.** Average move size on weekends vs weekdays: 0.68 (Apr–Sep), 0.87 (Oct–Dec).

**4. The three coins move as one.** 15-min return correlations: BTC–ETH 0.88 / 0.88, BTC–SOL 0.81 / 0.83, ETH–SOL 0.84 / 0.88.
All three go the same direction in 71.2% / 72.6% of slots. Three calls the same way are close to one bet, not three.

## Patterns that did not hold up (direction)
- **Fading extreme moves (> 3 sd in 15 min):** right 53.8% (Apr–Sep, 899 events) and 50.1% (Oct–Dec, 393 events). Gross -2.4 / -1.0 bps per trade, so no edge.
- **Funding hours (00/08/16 UTC):** the slot after the hour was +1.7 bps (t 2.49) in Apr–Sep but -0.26 bps (t -0.22) in Oct–Dec. The slot before went from t 0.72 to t 2.23. The effect flips between periods: noise.
- **Trend vs mean reversion (variance ratios):** near 1 at 1 h and 4 h in both periods, with signs that change by coin and period. Moves neither reliably extend nor undo.

## Order-book / buy-sell flow / funding readings
The saved pre-slot readings currently start 2026-12-06 22:30 UTC: 48 coin-slots with a known outcome, about 4 hours. That is too few to test. The forward test and the recorder keep collecting them; a meaningful first check needs roughly 2–3 weeks.
