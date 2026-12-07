# Walk-forward search for the pullback-in-trend rule (BTC, ETH, SOL, 15-minute slots)

## Definitions
- Slot S = each 15-minute boundary (UTC). Enter at the open of minute S, exit at the close of minute S+14; R = C(S+14)/O(S) − 1.
- Pullback p = C(S−1)/O(S−L) − 1. Trend g = C(S−L−1)/O(S−L−T) − 1 (the T minutes just before the pullback window).
- Rule θ=(L,T,τ): position = sign(g) when |g| ≥ τ and the pullback points the other way; otherwise cash.
- Grid: L ∈ {3,5,10} min, T ∈ {30,55,90} min, τ ∈ {0.10%, 0.25%, 0.40%} (27 settings) plus cash.
- Trade net = pos·R − c. Portfolio: 1/3 of capital per coin; a flat coin earns 0.
- J(θ;c) = mean portfolio net per 15-minute slot, in bps.
- Walk-forward: each UTC day is a test block. θ is chosen to maximise J on every earlier slot whose exit is already known, then held fixed for that day. The first 2 days are warm-up.
- 95% CI: circular block bootstrap (8-hour blocks, 5,000 resamples); Newey-West (16 lags) in the JSON as a check.

## Exploratory (original recorded dates, reused): 2026-12-01 00:00 to 2026-12-07 01:15 UTC, 7 test days
These dates were looked at before, so these numbers are exploratory only.

**Round-trip cost 12.5 bps**

| Rule | Net bps / portfolio slot | 95% CI | Net bps / trade | 95% CI | Trades | Coverage |
|---|---|---|---|---|---|---|
| cash | +0.00 | [+0.00, +0.00] | — | — | 0 | 0.0% |
| ungated fade 5 min | -9.89 | [-14.46, -5.41] | -9.98 | [-14.58, -5.45] | 1727 | 99.1% |
| pre-specified 5/55, tau 0.25% | -2.35 | [-4.84, +0.49] | -6.25 | [-13.48, +1.24] | 656 | 37.6% |
| walk-forward selected | +0.25 | [-1.13, +1.96] | +1.85 | [-10.14, +13.69] | 232 | 13.3% |

**Round-trip cost 15.0 bps**

| Rule | Net bps / portfolio slot | 95% CI | Net bps / trade | 95% CI | Trades | Coverage |
|---|---|---|---|---|---|---|
| cash | +0.00 | [+0.00, +0.00] | — | — | 0 | 0.0% |
| ungated fade 5 min | -12.36 | [-16.93, -7.89] | -12.48 | [-17.08, -7.95] | 1727 | 99.1% |
| pre-specified 5/55, tau 0.25% | -3.29 | [-5.77, -0.49] | -8.75 | [-15.98, -1.26] | 656 | 37.6% |
| walk-forward selected | -0.88 | [-1.83, -0.11] | -14.38 | [-18.86, -10.47] | 106 | 6.1% |

**Round-trip cost 17.5 bps**

| Rule | Net bps / portfolio slot | 95% CI | Net bps / trade | 95% CI | Trades | Coverage |
|---|---|---|---|---|---|---|
| cash | +0.00 | [+0.00, +0.00] | — | — | 0 | 0.0% |
| ungated fade 5 min | -14.84 | [-19.41, -10.38] | -14.98 | [-19.58, -10.45] | 1727 | 99.1% |
| pre-specified 5/55, tau 0.25% | -4.24 | [-6.69, -1.47] | -11.25 | [-18.48, -3.76] | 656 | 37.6% |
| walk-forward selected | +0.00 | [+0.00, +0.00] | — | — | 0 | 0.0% |

## Confirmation (fresh held-out dates, run once): 2026-10-03 00:00 to 2026-11-29 00:00 UTC, 57 test days
Oct 1 – Nov 28 1-minute candles, never used by the app or any earlier analysis. They are held out but earlier in time, not forward.

**Round-trip cost 12.5 bps**

| Rule | Net bps / portfolio slot | 95% CI | Net bps / trade | 95% CI | Trades | Coverage |
|---|---|---|---|---|---|---|
| cash | +0.00 | [+0.00, +0.00] | — | — | 0 | 0.0% |
| ungated fade 5 min | -13.06 | [-13.73, -12.41] | -13.23 | [-13.91, -12.56] | 16206 | 98.7% |
| pre-specified 5/55, tau 0.25% | -3.25 | [-3.69, -2.85] | -13.30 | [-14.72, -11.87] | 4006 | 24.4% |
| walk-forward selected | +0.00 | [+0.00, +0.00] | — | — | 0 | 0.0% |

**Round-trip cost 15.0 bps**

| Rule | Net bps / portfolio slot | 95% CI | Net bps / trade | 95% CI | Trades | Coverage |
|---|---|---|---|---|---|---|
| cash | +0.00 | [+0.00, +0.00] | — | — | 0 | 0.0% |
| ungated fade 5 min | -15.53 | [-16.20, -14.88] | -15.73 | [-16.41, -15.06] | 16206 | 98.7% |
| pre-specified 5/55, tau 0.25% | -3.85 | [-4.32, -3.44] | -15.80 | [-17.22, -14.37] | 4006 | 24.4% |
| walk-forward selected | +0.00 | [+0.00, +0.00] | — | — | 0 | 0.0% |

**Round-trip cost 17.5 bps**

| Rule | Net bps / portfolio slot | 95% CI | Net bps / trade | 95% CI | Trades | Coverage |
|---|---|---|---|---|---|---|
| cash | +0.00 | [+0.00, +0.00] | — | — | 0 | 0.0% |
| ungated fade 5 min | -18.00 | [-18.67, -17.34] | -18.23 | [-18.91, -17.56] | 16206 | 98.7% |
| pre-specified 5/55, tau 0.25% | -4.46 | [-4.96, -4.03] | -18.30 | [-19.72, -16.87] | 4006 | 24.4% |
| walk-forward selected | +0.00 | [+0.00, +0.00] | — | — | 0 | 0.0% |

At every cost, the walk-forward chose cash on all 57 fresh days: no setting ever had positive validation J.
