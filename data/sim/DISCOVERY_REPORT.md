# Search for better rules: discovery on Apr–Sep 2026, then check on Oct–Dec

The protocol was committed to GitHub (tools/discovery.py, commit 050844b) before the Apr–Sep data was downloaded.

## Sanity replay of the live forward test's rules (Oct 1 – Dec 6, 66 days, same trade definition as live)
Gross bps per trade (before fees): Trend 5/55 +0.60, Trend 10/30 +3.47, Fade last 5 min +0.20.
After 12.5 bps fees all three lose money, with 95% ranges entirely below zero.

## Discovery (Apr 1 – Sep 30, 183 days, never looked at before)
227 rules in 4 families: pullback-in-trend at 15/60/240-min holds, momentum and reversal with volatility gates,
BTC lead-lag for ETH/SOL, hour of day. The pass bar was a Newey-West z ≥ 3.73 (Bonferroni over 227 rules).

| family   |   rules |   best_gross_z |   best_net_bps_day_12_5 |   median_gross_bps_trade |
|:---------|--------:|---------------:|------------------------:|-------------------------:|
| A        |      81 |           1.36 |                   -5.65 |                    -1.07 |
| B        |      96 |           1.6  |                   -0.46 |                     0    |
| C        |      48 |           1.44 |                    0.82 |                     0    |
| D        |       2 |           0.34 |                  -11.8  |                    -0.23 |

- Rules passing at 12.5 bps (taker): **0**. At 4 bps (maker what-if): **0**. With no fees at all: **0**.
- The largest gross z was 1.60; about 3.3 is what chance alone gives as the best of 227 rules.
- The only rules with a positive net were BTC lead-lag variants with 36 trades or fewer in 6 months, all with z < 1.

Nothing passed discovery, so by the protocol nothing went on to the Oct–Dec check or into the forward test.
Full table: discovery_all_rules.csv.
