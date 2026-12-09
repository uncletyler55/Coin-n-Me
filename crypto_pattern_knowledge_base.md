# Chart Pattern Knowledge Base — BTC, ETH, SOL on 15-minute data

**Sources** (both transcripts supplied by the user):
- **[VIDEO]**: *The Ultimate Chart Patterns Trading Course (Expert In 1 Hour)*, Rayner Teo, https://www.youtube.com/watch?v=sWTnFS10tdQ. Sections 1–5 use its timestamps.
- **[VIDEO 2]**: a Wisetrade chart-patterns episode, about 37 minutes, title and URL not given in the transcript. Section 9 uses its timestamps. Its full entry and stop-loss rules are in a paid guide that the video promotes, so they aren't available here.
- **[VIDEO 3]**: a short introductory explainer on swing trading, about 7 minutes, stock examples, title and URL not given in the transcript. Section 10 uses its timestamps.
- **[VIDEO 4]**: a 16-minute swing-trading strategy video (pullbacks in a trend, the 50 EMA, "look left" levels, Fibonacci discount, engulfing entries), title and URL not given. Section 12 uses its timestamps. It includes promotion for a broker and a paid trading room, and claims about the presenter's results that the video doesn't back with data.
**Companion files:** `crypto_patterns.json` (machine-readable rules) · `pattern_backtest.py` (detector + backtester).
**Status:** research notes for backtesting and paper trading only. No real trades.

## How to read this document

Every rule is tagged with where it came from:

| Tag | Meaning |
|---|---|
| **[VIDEO]** | Taught in the first course, paraphrased. |
| **[VIDEO 2]** | Taught in the second course, paraphrased. |
| **[VIDEO 3]** | Taught in the swing-trading explainer, paraphrased. |
| **[VIDEO 4]** | Taught in the pullback swing-strategy video, paraphrased. |
| **[ADDED]** | My own conclusion, assumption or translation into numbers. It is **not** from the video and has not been tested yet. |

- The video gives **no win rates**, and none are given here. Every number below is a starting parameter to be tested, not a known edge.
- The video's examples are on daily, 8-hour and 4-hour charts of forex, oil and BTC. The 15-minute crypto adaptation is all **[ADDED]**.
- The presenter stresses that "confirmed" only means "completed": nothing is guaranteed, losing trades are normal, and every pattern should be treated as a probability. He also says his own example charts were hand-picked to illustrate the ideas.
- **Volume is not covered in the video at all.** Every volume rule here is **[ADDED]**.

---

## 1. Shared building blocks

These definitions are reused by every pattern. All parameter values are **[ADDED]** defaults, stored in `crypto_patterns.json`.

### 1.1 Timeframes (15-minute adaptation) [ADDED]

| Role | Video example | Crypto adaptation |
|---|---|---|
| Trend and areas of value | Daily or weekly | **4-hour**, made from hourly candles |
| Pattern | Daily or 8-hour | **15-minute**, plus 1-hour for larger patterns |
| Entry trigger | 8-hour or 4-hour | **15-minute** (optionally 5-minute) |

- **[VIDEO]** Find the context (trend and area of value) on a higher timeframe, then drop to a lower timeframe for a tighter entry. Examples used: daily to 8-hour (47:16, 54:09), weekly support behind a daily pattern (53:15), daily to 4-hour (1:13:44).
- **[ADDED]** Crypto trades 24/7, so there is no true daily close. Candle boundaries are UTC.

### 1.2 Swing points (pivots)

- **[ADDED]** Swing highs and lows come from a **ZigZag** with a 1.5 × ATR20 threshold. A swing high is recorded only after price has fallen at least 1.5 ATR from that high, and a swing low is the mirror image. Tested alternative: simple fractals (a high above the *k* bars on either side). On noisy 15-minute data these produced so many tiny swings that real double tops weren't next to each other in the swing sequence, and the self-test failed. ZigZag fixed that.
- **[ADDED]** **No look-ahead:** a swing point only becomes *known* on the bar where the reversal threshold is crossed, which is later than the swing itself. Detection code must not use it before then. This is the most common source of fake backtest results. `pattern_backtest.py --selftest` checks it by running detection on data cut off at several points and confirming that the earlier signals don't change.

### 1.3 ATR and level tolerance

- **[VIDEO]** Stops go a distance beyond the structure, sized by a **20-period ATR using a simple average**. Example: the stop is the trigger candle's high plus one ATR (50:05–51:22). "1 ATR above/below" is used throughout the strategy section.
- **[ADDED]** Two prices count as "the same level" if they are within `0.5 × ATR20`, or within 0.25% of each other, whichever is larger.
- **[ADDED]** A **breakout** is a candle that closes beyond the level by at least `0.1 × ATR20`. A wick through the level alone does not count.

### 1.4 Trend [VIDEO concept, ADDED numbers]

- **[VIDEO]** An uptrend is a series of higher highs and higher lows, and a downtrend is lower highs and lower lows (6:44, 10:28). A pattern is only "suspicious" or "confirmed" once its neckline breaks. Before that, the existing trend still stands (1:45, 4:20).
- **[ADDED]** Trend is up when, over the last 4 confirmed pivots, highs and lows are both rising and price is above the 50-period average on the higher timeframe. Down is the mirror image. Otherwise the trend is "range".

### 1.5 Support, resistance and "area of value"

- **[VIDEO]** An area of value is a place on the chart where buying or selling pressure could come in, such as support or resistance (47:07). Old support can become resistance after a break, and old resistance can become support (3:16, 5:24). The more times a level is tested, the more stop orders build up just beyond it. When price breaks through, those stops and breakout traders add fuel to the move (29:12–29:45, 34:01–34:40, 1:02:34–1:03:07).
- **[ADDED]** A level is a cluster of at least 2 confirmed pivots within tolerance. It gets stronger with each touch and with how recently it was tested. On 15-minute charts, areas of value are taken from 1-hour and 4-hour pivots.

### 1.6 Entry-trigger candles

- **[VIDEO]** **Hammer** (bullish): price trades well below the open, then buyers push it back to close near the high. **Shooting star** (bearish): the opposite (5:41–5:49, 49:02–49:25). The entry is at the **next candle's open** (3:24, 49:34).
- **[ADDED]** Measured as follows:
  - **Hammer:** the lower wick is at least 2 × the body, the upper wick is at most 0.5 × the body, and the close is in the top third of the candle's range.
  - **Shooting star:** the mirror image.
  - **Bullish rejection** (a more general trigger): a wick through the level, then a close back on the other side of it.

### 1.7 Build-up (volatility contraction)

- **[VIDEO]** A tight consolidation just under resistance (or just over support) is a sign of strength. It gives a nearby place for a tight stop, and the longer price is squeezed, the stronger the eventual breakout tends to be (13:29–14:36, 24:05–24:29, 36:15–36:56). Volatility swings between quiet and active periods, so a quiet period suggests a big move is coming (36:23–36:56, 1:03:49–1:04:12).
- **[ADDED]** A build-up is the last *n* bars (default 6 to 16) where:
  - the total range (highest high minus lowest low) is at most `1.5 × ATR20` measured at the start of the build-up,
  - short-term volatility has shrunk: `ATR5 / ATR20` is at most 0.7,
  - and the build-up sits within `1 × ATR20` of the level.

### 1.8 Volume confirmation [ADDED — not in the video]

- A breakout is "volume-confirmed" when the breakout candle's volume is at least 1.5 × the median volume of the last 96 candles (24 hours of 15-minute candles).
- A build-up is healthier when volume inside it falls (the average of the last half is below the first half).
- On a retest, volume should be lower than on the breakout itself.
- These rules are hypotheses. The backtester reports results with and without the volume filter so the difference can be measured.

### 1.9 Prices that come up repeatedly

| Name | Rule | Tag |
|---|---|---|
| Neckline | Double or triple top: the lowest low between the tops. Head and shoulders: the line through the two troughs between the shoulders and the head. | [VIDEO] concept (1:53, 7:15); [ADDED] the exact formula |
| Pattern height | From the head or tops to the neckline | [VIDEO] (11:24–12:26) |
| Measured-move target | Neckline ± pattern height. This is the same as the "2.0" level on a trend-based Fibonacci extension. | [VIDEO] (11:31–12:19, 16:14–16:54, 57:26–58:38, 1:12:02–1:12:36) |
| Flag or pennant target | Breakout point + the length of the move before the flag | [VIDEO] (38:48–39:44) |
| Swing target | Just before the nearest swing high (for longs) or swing low (for shorts) | [VIDEO] (3:24, 5:57, 31:20, 56:15) |

---

## 2. Entry techniques (reused across patterns)

| ID | Technique | What the video says | Measurable rule [ADDED] |
|---|---|---|---|
| **T0** | Neckline break | **[VIDEO]** Don't do this on its own. False breaks are common, and a stop on the far side of the pattern is too wide (2:35–2:51, 8:31–8:46, 1:07:49–1:08:47). | Kept only as a **baseline** to compare the other techniques against. Enter at the next open after a close beyond the neckline. Stop 1 ATR beyond the far side of the pattern. |
| **T1** | Break and retest | **[VIDEO]** Let price break the level, come back to test it from the other side, then enter on a trigger candle (shooting star or hammer). Stop 1 ATR beyond the trigger's extreme. Target just before the recent swing (2:59–3:24, 5:24–5:57, 31:04–31:20). | After a breakout, wait up to 12 bars for price to come back within 0.5 ATR of the level. Then wait for a trigger candle (1.6) that closes on the breakout side. Enter at the next open. |
| **T2** | First pullback | **[VIDEO]** After the break, wait for the *first* pullback (often a small flag). Enter when price breaks the pullback's low (for shorts). The stop goes above the pullback's high, which is much tighter (9:02–9:49). | After a breakout, find the first counter-move pivot. Enter on a close beyond the pullback's extreme. Stop 1 ATR beyond the pullback's opposite extreme. |
| **T3** | Breakout from a build-up | **[VIDEO]** Trade the breakout only when there's a tight consolidation at the level. The stop goes beyond the build-up's far side, which keeps it small (13:05–14:53, 24:36–24:43, 26:41–27:13). | Build-up (1.7) at the level, then a stop order at the build-up's high (for longs). Stop 1 ATR below the build-up's low. |
| **T4** | Rejection before the neckline | **[VIDEO]** In a downtrend, at a higher-timeframe resistance, the second top of a forming double top shows a rejection (shooting star). Short before the neckline breaks. Take half profit at the neckline and the rest at the extreme swing low (46:35–52:42). | Higher-timeframe trend down, second top within tolerance of the first and inside a higher-timeframe area of value, then a shooting star. Target 1 is the neckline (50% of the position). Target 2 is the next major swing. |
| **T5** | False break of the swing extreme | **[VIDEO]** At a higher-timeframe area of value, price pokes below a swing low, then closes back above it. Go long (55:27–56:23). | A low below the swing low by more than 0.1 ATR, then a close back above it within 1–2 bars. Enter at the next open. Stop 1 ATR below the new low. |
| **T6** | Build-up after a breakdown (moving-average catch-up) | **[VIDEO]** After a head-and-shoulders breakdown, wait for the 20-period average to catch up with price while price consolidates (a possible bear flag). Short on a break of the build-up's low. Stop 1 ATR above its high. Exit when price closes above the 20 MA, or at the measured target (1:08:55–1:12:43). | Breakdown, then at least 4 bars of build-up, then the 20-period average within 0.5 ATR of price, then a close below the build-up's low. |
| **T7** | Trend-reversal breakout | **[VIDEO]** An ascending triangle that has lasted at least 80 candles, sitting at higher-timeframe support after a downtrend, with a build-up at the right edge. Place a buy stop above the recent swing high. Stop 1 ATR below the swing low, which is also protected by the rising trendline. Don't settle for 1:1 reward. Trail with the 50-period average (1:00:06–1:07:21). | As described. The 80-candle minimum is from the video. On 15-minute candles, 80 bars is 20 hours **[ADDED]**. |

**Exits.** The video uses three kinds:
- **Fixed targets:** the swing target or the measured move.
- **Scaling out:** half at target 1, then hold the rest. Once target 1 is banked, the worst outcome on the rest is roughly break-even (59:11–59:27).
- **Trailing:** exit on a close past the 50-period average after reversal patterns (38:31–38:39, 1:05:54), or past the 20-period average in the build-up strategy (1:11:53).

---

## 3. Risk management

**[VIDEO]**
- Risk only a small fraction of the account per trade. One percent is described as ideal (1:15:30–1:15:38).
- Size stops from structure plus ATR. A tighter stop that is still logical gives better reward for the risk (9:42, 13:12, 56:53–57:02).
- Losing trades happen even when the analysis is right, and the course ends on one deliberately (1:15:06–1:15:30).
- Plan the targets in advance. Taking partial profit makes holding the rest psychologically easier (59:43–59:50).

**[ADDED] for this system**
- **Position size** = (account × 1%) ÷ (distance from entry to stop + expected costs).
- **[VIDEO]** In passing, the presenter notes that a breakout entry may fill slightly worse than planned because of slippage (1:06:01–1:06:09). Fees aren't discussed.
- **Costs [ADDED]:** include exchange fees on both sides and slippage on every fill.
  - Defaults: 0.10% fee per side and 0.02% slippage per fill. **Replace these with your exchange's actual fee tier.**
  - **Warning:** on 15-minute crypto charts, a typical 15-minute move is often only a few tenths of a percent. Round-trip costs can eat a large part of the expected profit. Patterns with stops tighter than about 4× the round-trip cost should be skipped.
- **Daily loss limit:** stop at −3R per day (R = the amount risked on one trade). This matches the dashboard.
- **Volatility filter:** skip new entries when `ATR20` is more than 2.5× its 7-day median (shock or news), or less than 0.4× (spread and fees dominate).
- **Correlation:** BTC, ETH and SOL often move together. Treat simultaneous signals in the same direction as one combined risk position (for example, 1% split across them), not three separate 1% risks.

---

## 4. Pattern catalogue

Every pattern uses the same 10-point template. "Mirror" means the same rules with highs and lows, and up and down, swapped.

### 4.1 Double top — bearish reversal

1. **Name:** Double top (two tests of a high that both fail).
2. **Formation [VIDEO]** (1:30–2:20): an uptrend, then a pullback, then a retest of the high, then another pullback. Until the neckline breaks, the market is still bullish.
3. **Detection [ADDED]:**
   - Prior trend: up.
   - Two confirmed swing highs, H1 and H2, within the level tolerance, 8 to 120 bars apart.
   - The trough between them, T, is at least `1.5 × ATR20` below the lower of H1 and H2. The neckline is T.
   - H2 must not exceed H1 by more than the tolerance.
4. **Confirmation [VIDEO]:** a close below the neckline. **[ADDED]** A higher-timeframe resistance at H1/H2 adds weight. So does volume on the second top that is no higher than on the first.
5. **Entries:**
   - T1 retest of the neckline with a shooting star **[VIDEO]**
   - T4 rejection at the second top before the neckline **[VIDEO]**
   - T2 first pullback, from the general techniques **[ADDED applicability]**
6. **Invalidation:** **[ADDED]** a close above `max(H1, H2) + 0.5 × ATR`, or a close back above the neckline after the breakdown (a failed breakdown).
7. **Exits:** **[VIDEO]** take part at the neckline for T4 entries. Final target: the recent or extreme swing low, or the measured move (neckline minus pattern height).
8. **Failure scenarios [VIDEO]:** price breaks the neckline and quickly reverses (2:42). The neckline itself acts as support and bounces price (51:37–51:54). **[ADDED]** On 15-minute charts, a single wick through the neckline is noise.
9. **Pseudocode:**
   ```
   on each bar t:                       # only pivots confirmed at or before t
     H = last two confirmed swing highs (H1, H2)
     if trend_htf != DOWN_OR_RANGE_AT_TOP and trend_ltf != UP: continue
     if |H1-H2| > tol or bars(H1,H2) not in [8,120]: continue
     T = min(low between H1,H2); if min(H1,H2)-T < 1.5*ATR: continue
     state = FORMING
     if close[t] < T - 0.1*ATR: state = BROKEN → arm T1/T2 watchers
     if shooting_star[t] and high[t] within tol of H1 and htf_resistance: arm T4
     if close[t] > max(H1,H2)+0.5*ATR: state = INVALID
   ```
10. **Backtest:** event study on every detected instance. Compare T0, T1, T2 and T4 on the same instances. Record whether the measured-move target or the stop was hit first. Report results with and without the higher-timeframe filter. Hold out the most recent 30% of data for out-of-sample testing (see Section 5).

### 4.2 Double bottom — bullish reversal
Mirror of 4.1 **[VIDEO 4:05–6:05]**. Key points:
- **[VIDEO]** While the lower highs are still intact, the market is still in a downtrend. A close above the neckline (resistance) completes the pattern.
- **[VIDEO]** Don't trust the first close above it. Prefer the retest, entering on a hammer. Stop 1 ATR below the low. Target just before the recent high.
- **[VIDEO]** Detailed example in Strategy 2, using T5 at higher-timeframe support (52:52–59:50).
- Detection, invalidation and pseudocode are the mirror of 4.1 **[ADDED]**.

### 4.3 Head and shoulders — bearish reversal

1. **Name:** Head and shoulders.
2. **Formation [VIDEO]** (6:21–8:22): an uptrend, then three peaks where the middle one (the head) is the highest. The right shoulder fails to reach the head's high, which shows buyers weakening. The shoulders **don't have to be symmetrical**: the left shoulder can last much longer than the right.
3. **Detection [ADDED]:**
   - Five confirmed pivots in order: high LS, low T1, high HD, low T2, high RS.
   - HD is above both LS and RS by at least `1 × ATR20`.
   - LS and RS are within `1.5 × ATR` of each other. This is looser than for double tops, because the video allows lopsided shoulders.
   - The neckline is the line through T1 and T2. Its slope must be at most `0.3 × ATR` per 10 bars.
   - Prior trend: up.
4. **Confirmation [VIDEO]:** a close below the neckline (7:23). **[ADDED]** Rising volume on the breakdown.
5. **Entries:**
   - **[VIDEO]** Do **not** short the bare break with a stop above the head, because that stop is too wide (8:31–8:54, 1:07:49–1:08:47).
   - **[VIDEO]** Use T1 (break and retest), T2 (first pullback, 9:02–9:49) or T6 (build-up after the moving-average catch-up, Strategy 4).
6. **Invalidation [VIDEO]:** price rallies past the head (1:08:21–1:08:38). **[ADDED]** Also invalid if price closes back above the neckline after breaking it, without a retest failure.
7. **Exits [VIDEO]:**
   - Trail with the 20-period average for T6 entries.
   - Or use the measured move: neckline minus the head height, the "2.0" extension (1:12:02–1:12:36).
8. **Failure scenarios:** **[VIDEO]** the neckline gets retested and holds as support. **[ADDED]** On 15-minute crypto charts, the right shoulder often turns into a range, and the neckline breaks only on a wick.
9. **Pseudocode:**
   ```
   P = last 5 confirmed pivots alternating H,L,H,L,H
   if not (HD > max(LS,RS)+ATR and |LS-RS| <= 1.5*ATR): continue
   neck(t) = line(T1,T2)(t)
   if close[t] < neck(t) - 0.1*ATR: BROKEN; arm T1,T2,T6
   if high[t] > HD: INVALID
   ```
10. **Backtest:** as for 4.1. Also compare T6 against T1 on the same instances, and the measured-move exit against the 20-period-average trailing exit.

### 4.4 Inverse head and shoulders — bullish reversal
Mirror of 4.3 **[VIDEO 10:04–15:02]**.
- **[VIDEO]** Price projection: the neckline plus the distance from the head to the neckline gives a likely stopping point. Worked example: head at 50, neckline at 100, target 150 (11:24–12:26).
- **[VIDEO]** A breakout entry is acceptable **only if** there's a build-up just under the neckline. That gives a nearby swing low for the stop (T3, 12:57–14:53). Otherwise use T1 or T2.
- **[VIDEO]** The pattern carries more weight when it sits on higher-timeframe support (53:07–53:53).

### 4.5 Triple top — bearish reversal
- **[VIDEO 15:09–18:52]** A variation of the head and shoulders and of the double top: three tests of a high inside an uptrend. Until a close below the neckline, the presenter still leans towards buying. The measured move applies: tops at 200, neckline at 150, target 100 (16:14–16:54). Use T1 or T2, not a short at the bare break with a stop above the highs.
- **[ADDED] Detection:** three confirmed swing highs within tolerance. The second and third are each 8 to 120 bars after the one before. The neckline is the lowest low between the first and third. Otherwise the same as 4.1.
- **[ADDED] Invalidation:** a close above the highest top plus 0.5 ATR.

### 4.6 Triple bottom — bullish reversal
- **[VIDEO 19:00–21:34]** Mirror of 4.5: three failed attempts to push lower, then a break above the neckline.
- **[VIDEO]** One example entry: the first pullback after the break, as a small flag. Go long on a break of its high, with the stop below its low, which is tight.
- **[VIDEO]** Repeats that "confirmed" is just jargon, and a false break can still follow.

### 4.7 Cup and handle — bullish continuation

1. **Name:** Cup and handle.
2. **Formation [VIDEO]** (21:45–24:52): in an uptrend, one pullback lasts **much longer** than the ones before it (the cup). A rally then fails just under the prior high, and a small, tight pullback follows (the handle). The handle's low stays above the cup's swing low.
3. **Detection [ADDED]:**
   - Uptrend.
   - The cup lasts at least 2 × the median duration of the last 3 pullbacks, and its depth is at least `2 × ATR`.
   - The rim is the left high (H0), and the right side recovers to within tolerance of H0.
   - The handle is a build-up (1.7) whose depth is at most 50% of the cup's depth, and whose low is above the cup's low plus half the cup's depth.
   - The resistance level is the rim.
4. **Confirmation [VIDEO]:** a break above the rim or resistance.
5. **Entries [VIDEO]:** T3, the breakout from the tight handle, with the stop below the handle's low (24:05–24:43). T1 and T2 are also allowed.
6. **Invalidation [ADDED]:** the handle's low falls below the middle of the cup, or price closes below the cup's low.
7. **Exits [ADDED]:** the measured move (rim plus cup depth) or the swing target. The video doesn't give a specific target for this pattern.
8. **Failure scenarios [ADDED]:** a handle that's too deep or too long turns into a range. A breakout without a volume rise often fails.
9. **Pseudocode:**
   ```
   find H0 (rim), cup low C after H0, recovery R within tol of H0
   require dur(H0→R) >= 2*median(prior_pullback_durations) and H0-C >= 2*ATR
   handle = buildup after R with depth <= 0.5*(H0-C)
   long_stop_order = max(handle.high, H0) ; stop = handle.low - ATR
   ```
10. **Backtest:** relatively few instances on 15-minute charts, so pool BTC, ETH and SOL and widen the history. Report the number of instances separately, because small samples are unreliable.

### 4.8 Inverted cup and handle — bearish continuation
Mirror of 4.7 **[VIDEO 24:52–27:13]**.
- **[VIDEO]** The weak rally during the handle can't take out the prior swing high, which signals that sellers are in control.
- **[VIDEO]** Short the break of the tight build-up's low. Without the build-up, the only logical stop would be far away above the swing high.

### 4.9 Ascending triangle — bullish continuation (and reversal)

1. **Name:** Ascending triangle. It's the presenter's favourite pattern (27:21).
2. **Formation [VIDEO]** (27:37–30:08):
   - A flat resistance with **higher lows** pressing into it.
   - Buyers keep buying just under resistance, which shows they expect higher prices.
   - Shorts' stop orders pile up above resistance, and they fuel the breakout when it comes.
   - At least two higher lows are needed. The presenter **prefers three** (30:33–30:48).
   - The horizontal line is less subjective to draw than a slanted one.
3. **Detection [ADDED]:**
   - At least 2 confirmed swing highs within tolerance of each other. The resistance R is their average.
   - At least 2 (preferably 3) confirmed swing lows, each higher than the last, with a rising regression line through them. The slope must be at least `0.05 × ATR` per bar.
   - The pattern spans at least 20 bars.
   - Prior trend: up for the continuation version.
   - **Reversal version:** the pattern spans **at least 80 bars**, sits at higher-timeframe support, and follows a downtrend **[VIDEO 1:01:54–1:03:40]**.
4. **Confirmation [VIDEO]:** a break above resistance. **[ADDED]** A volume rise on the breakout, and a build-up at the right edge of the triangle.
5. **Entries [VIDEO]:**
   - T1: retest of the old resistance, entering on a hammer.
   - T3/T7: a buy stop above resistance or the recent swing high. The stop goes below the last higher low, where it's protected by both the trendline and the swing low (31:28–32:42).
6. **Invalidation [ADDED]:** a close below the rising trendline minus 0.5 ATR, or below the last higher low.
7. **Exits [VIDEO]:** the swing target for T1 entries. For the reversal version, trail with the 50-period average rather than aiming for 1:1 (1:05:21–1:07:21).
8. **Failure scenarios [ADDED]:** too few touches, so it's really just a range. A breakout without a build-up or volume. A breakout straight into a higher-timeframe resistance.
9. **Pseudocode:**
   ```
   highs = confirmed pivot highs in window; R = cluster(highs, tol) with ≥2 members
   lows  = confirmed pivot lows after first R touch; require ≥2 (pref 3) strictly rising
   slope = regress(lows); require slope >= 0.05*ATR/bar
   if close[t] > R + 0.1*ATR: BROKEN_UP → T3 entry at next open (or stop-order fill)
   stop = last_higher_low - ATR
   reversal_variant = span >= 80 bars and htf_support and prior_trend == DOWN
   ```
10. **Backtest:** test the continuation and reversal versions separately. Compare 2 versus 3 or more higher lows, since the presenter's preference for three is a claim that can be tested.

### 4.10 Descending triangle — bearish continuation
Mirror of 4.9 **[VIDEO 32:51–35:34]**.
- **[VIDEO]** Flat support with lower highs pressing into it. Each bounce is weaker than the last.
- **[VIDEO]** Long traders' stops cluster below support, and breakout sellers join in when it breaks.
- **[VIDEO]** Any of T1, T2 or T0/T3 can be used.

### 4.11 Bullish pennant — bullish continuation
- **[VIDEO 35:34–39:53]**
  - An uptrend, then a small converging triangle (lower highs and higher lows) as volatility shrinks.
  - Enter on a close above the falling upper trendline. Stop below the recent swing low.
  - Exits: trail with the 50-period average, **or** the measured move (the prior move's length added to the breakout area). Example: a 20-dollar prior move from a level of 50 gives a target of 70.
- **[ADDED] Detection:**
  - The flagpole is a move of at least `3 × ATR` within 12 bars.
  - The pennant lasts 5 to 30 bars. The regression slope of its highs is negative and of its lows is positive.
  - Its total range is at most 50% of the pole, and `ATR5/ATR20` is at most 0.7.
  - The breakout is a close above the upper line plus 0.1 ATR.
- **[ADDED] Invalidation:** a close below the pennant's low, or the pennant retracing more than 50% of the pole.

### 4.12 Bull flag — bullish continuation
- **[VIDEO 39:53–40:56]** Same idea as the pennant, but the consolidation is a parallel channel sloping slightly down. Enter on a break of the flag's high (a buy stop, or wait for a close). The stop goes below the flag's low.
- **[ADDED] Detection:**
  - The pole is as in 4.11.
  - The flag's highs and lows have regression slopes of the same sign (negative or flat for a bull flag) within ±30% of each other.
  - Their R² is at least 0.5, and the flag retraces at most 50% of the pole.

### 4.13 Bearish pennant — bearish continuation
Mirror of 4.11 **[VIDEO 41:04–42:52]**. The presenter again stresses that a completed pattern is only a probability: trading deals in probabilities, never certainty.

### 4.14 Bear flag — bearish continuation
Mirror of 4.12 **[VIDEO 42:52–43:24]**. A bear flag also forms during the T6 build-up in Strategy 4 **[VIDEO 1:09:45–1:10:00]**.

---

## 5. Backtesting method [ADDED]

The video only shows hand-picked example charts, and says so (52:10), so it gives no testable performance figures. These are the rules the backtester follows:

1. **Data:** 5-minute candles from `crypto_collector.py` or the dashboard's data recorder, grouped into 15-minute candles. Hourly files are grouped into 4-hour candles for context. Only completed candles are used.
2. **No look-ahead:**
   - A bar-by-bar loop only sees bars up to *t*.
   - Pivots become usable *k* bars after the bar they're on.
   - The higher-timeframe trend at *t* uses only completed 4-hour candles.
   - Signals are filled at the **next bar's open**, plus slippage.
3. **Fills:** if one bar touches both the stop and the target, assume the **stop** was hit first (the pessimistic choice). Stop orders fill at the stop price or worse, if the bar opens past it (a gap).
4. **Costs:** a fee on every fill (`fee_pct` on both sides) plus `slippage_pct` per fill. Results are reported in R after costs.
5. **Metrics for each pattern × technique × coin:**
   - number of trades, win rate, average R, expectancy (R per trade), profit factor
   - maximum drawdown in R, and average holding time
   - share of trades that hit target 1
6. **Baselines** that each setup must beat:
   - a random entry in the same direction with the same stop and target distances, repeated many times
   - T0 (the naive neckline break) on the same instances
7. **Splits:**
   - Walk-forward: tune parameters only on the oldest 70% of the data, then report the newest 30% untouched.
   - Re-tune on a rolling window, and never on the data being scored.
8. **Sample size:** don't judge any setup until it has **at least 30 trades** out of sample. Report confidence intervals (for example, a bootstrap of the R values).
9. **Multiple testing:** with 14 patterns × 8 techniques × 3 coins, some combinations will look good by chance. Prefer setups that work across all three coins and across both halves of the data.
10. **Continuous improvement loop:** backtest, then paper trade live with the dashboard and recorder, then compare live paper results with the backtest. Only change parameters through the walk-forward process. Log every change, as the dashboard's adjustment log already does.

---

## 6. What `pattern_backtest.py` implements [ADDED]

| Implemented | Not coded yet (documented above only) |
|---|---|
| Double top/bottom, triple top/bottom, head and shoulders and inverse, ascending/descending triangle, bull/bear flag, bull/bear pennant, and from the second course: symmetrical triangle, ascending/descending/horizontal channel, rising/falling wedge | Cup and handle, inverted cup and handle, the right-shoulder early entry |
| Entries: T0 (baseline), T1, T2, T6 (head-and-shoulders family), BO / T3 (triangles, flags, pennants) | T4, T5, T7. These need higher-timeframe levels, so they're the next step. |
| Fees, slippage, stop-first fills, next-open entries, time exit after 96 bars (24 h), 70/30 time split, random-entry baseline, volume-confirmed subset | Partial exits and trailing exits (it uses a single measured-move target for now) |

**Self-test results:**
- Look-ahead check: passed at 3 cut points.
- The planted double tops in synthetic data were detected.
- On 20 random-walk series with no real patterns (593 trades), pattern trades and random entries had the same average R after costs: the difference was +0.008R ± 0.059 (2 standard errors). So the backtester shows no built-in bias toward patterns.

## 7. Using this with the dashboard [ADDED]

- The dashboard's 15-minute drive grade works as a filter for these patterns. A breakout entry (T3, T7, or the pennant and flag breaks) is more consistent with an A–C drive in the same direction. Retest entries (T1, T5) usually happen *against* the short-term drive, so the drive grade should be checked after the trigger candle rather than before.
- The 1.5× volume threshold matches the dashboard's spike rule of 3× the median, but is deliberately lower, since a breakout doesn't need a spike.
- Patterns found here should become one more signal for the benchmark to grade, not something that overrides the risk controls.

---

## 9. Second course: what it adds [VIDEO 2]

### 9.1 New or different ideas

| # | Idea | What the second video says | How the app uses it [ADDED] |
|---|---|---|---|
| 1 | **Lines are zones, not exact prices** | Called the most important concept in the video: markets are imperfect, so treat drawn lines as approximate areas. Waiting for textbook-perfect patterns means missing most of the good trades (22:24–23:08). | Every level already uses an ATR-based tolerance. The new key-level factor uses zones half an ATR wide. |
| 2 | **Trend continuation pattern** | Higher highs and higher lows is a bullish continuation, and lower highs and lower lows a bearish one. Either way, not a sideways market (10:39–11:53). | Dashboard factor **Market structure**. |
| 3 | **Trend change pattern** | After an uptrend, a lower low marks a trend change (variation 1). A lower high followed by a lower low is the second form (variation 2). Downtrends are the mirror image (12:06–13:53). | **Market structure** scores variation 2 more strongly than variation 1 (±0.9 vs ±0.6). |
| 4 | **Pattern at a key level gets more weight** | A double top or bottom at an existing support or resistance attracts both level traders and pattern traders, which helps the momentum. The video says this raises trade quality (3:40–5:53). | Dashboard factor **Key level**. In the backtester, a `key_level` tag compares results with and without it. |
| 5 | **A reaction is not a trade** | A long-wick candle at a level only shows a reaction, and price can still break through. Look *inside* that candle on a lower timeframe for a trend-change pattern before acting (6:38–8:52, 34:22–35:43). | **Key level** gives only a small lean for simply being at a level, and more for a wick rejection. The call also needs **Market structure** and the 15-minute drive to agree. |
| 6 | **Head and shoulders with a slanted neckline** | When the neckline already shows a lower low (or, for the inverse, a higher high), the trend change is fully formed, not just starting. The video calls this higher quality (14:52–16:16). | In the backtester, a `slanted` tag compares results with and without it. |
| 7 | **Early, aggressive entry at the right shoulder** | Extend the left shoulder's level. When price returns there and wick candles form, look on a lower timeframe for a reversal pattern (in the example, a descending triangle) and enter on its break (17:59–19:51). | Not coded yet. It needs a multi-timeframe pattern search. |
| 8 | **Symmetrical triangle, three channels, two wedges** | Each can form in a bullish or bearish market. Trade the direction the pattern breaks: a break with the trend is a continuation, a break against it is a reversal (20:15–30:22). | Added to the backtester. A `with_trend` tag compares continuation and reversal breaks. |
| 9 | **Pullback entries at a confluence area** | Instead of the breakout, wait for a pullback to the broken level. Better still where several things line up: the new support or resistance, the pattern's trendline, a moving average and a Fibonacci level. Then enter on a short-term trend change (30:32–32:38, 33:48–35:43). | The **Key level** factor scores a retest of a recently broken level (old resistance acting as support, and the mirror). The backtester's T1 and T2 entries already handle retests and pullbacks. |
| 10 | **Breakout and pullback stops sit in different places** | Stated several times as very important, but the actual rules are only in the paid guide (6:23–6:38, 31:31–31:39, 36:07–36:16). | Not available. The app keeps the first course's rule (1 ATR beyond the structure). |
| 11 | **Price often pulls back right after a break** | After a breakout, price often dips slightly before the real move. That's why the video takes the entry on a lower timeframe after the break (35:43–35:59). | This supports the first course's break-and-retest and first-pullback entries. |

### 9.2 Where the two courses disagree

- **Bare neckline-break entries:** the first course says don't take them alone (false breaks, wide stops). The second lists them as a valid first variation (3:01–3:40, 16:49–17:24). The backtester's T0 lets the data settle this.
- **Triangles:** the first course treats the ascending triangle as bullish (and the descending as bearish). The second says any triangle can form in a bullish or bearish market, and you trade whichever way it breaks (20:47–21:50). The backtester follows the first course for ascending and descending triangles, and the second for the new two-line patterns.

### 9.3 Measurement plan for the second course's claims [ADDED]

The second course gives no numbers either. Its "higher quality" claims become questions the backtester answers. For each tag, it reports the **edge**: average R minus the random-entry baseline on the same trades, overall and on the held-out test split.

| Claim | Tag | Supported if… |
|---|---|---|
| Patterns at key levels are higher quality | `key_level` | Edge with the tag beats edge without it, in the test split and on at least 2 of 3 coins |
| Slanted-neckline head and shoulders is higher quality | `slanted` | As above. Instances are rare, so pool all coins and expect wide uncertainty. |
| Trading with the trend vs reversals | `with_trend` | Reports both; the video treats both as valid |
| Volume confirmation (first-course addition) | `vol_ok` | As above |

On synthetic random-walk data, every tag's edge came out close to zero, as it should.

## 10. Swing-trading basics [VIDEO 3]

This video is a general introduction for stocks, where a swing trade lasts days to weeks. Applying it to 15-minute crypto is **[ADDED]**. Its main value here is that it states the risk rules plainly.

### 10.1 What the video teaches

| Topic | What the video says [VIDEO 3] | Timestamp |
|---|---|---|
| What swing trading is | Trading the moves between peaks and troughs: buy near a trough and sell near the peak, or short the peak and close at the trough. The term is now used loosely for most short-term trading. | 0:45–1:19 |
| Trade with the bigger trend | Take the up-swings in an uptrend and the down-swings in a downtrend. In a sideways market, both directions can be traded. | 1:19–1:30 |
| Decide three things before entering | When to get in, when to get out, and how big the position is. | 1:30–1:41 |
| Ways to find entries and exits | Support and resistance, price patterns such as flags and triangles, or indicators such as moving averages and oscillators, which give more objective signals. | 1:41–2:02 |
| Support and resistance | Think of them as floors and ceilings where price tends to turn within the bigger trend. | 2:07–2:16 |
| **Bounce entry** | Price reaches a support or resistance level and turns back. The target is the previous opposite level: entering on a bounce off support, aim for the last resistance. Example: a stock bounced near its previous low of about $170, with a target at the prior high of about $200. | 2:16–2:53 |
| **Breakout entry** | Price moves through support or resistance. The target is the height of the range (resistance minus support) added beyond the broken level: above resistance for longs, below support for shorts. Example: a $38–44 range broke upward, giving a target near $50. | 2:59–3:33 |
| Plan two exits | Decide in advance where you get out if it works (target) and if it doesn't (stop). In the breakout example, the stop is $43, just under the old resistance. | 3:40–4:07 |
| **Stop orders can fill worse than planned** | A triggered stop order becomes a market order, so the fill can be well away from the stop price. | 4:17–4:29 |
| **Position size** | Shares = (account × risk %) ÷ (entry price − stop price). Example: a $50,000 account risking 1% is $500. With $2 between entry and stop, that's 250 shares. One method among several, to be adjusted to your own risk tolerance. | 4:29–5:12 |
| **Reward vs risk** | Compare what you could make with what you could lose before entering. Risking $2 to make $5 is reasonable. Risking $2 to make $1 may not be worth it. The examples ignore fees and slippage. | 5:22–5:47 |
| Target risks | Price may shoot past the target (you miss the extra) or stall just short of it and reverse (you miss the gain if you only exit at the target). | 5:54–6:22 |
| Trailing stops | Moving the stop up as price rises locks in gains, but leaning entirely on stops can still miss gains or fill badly. | 6:22–6:38 |
| Practice first | Pick the techniques that suit you, work out money management for your risk tolerance, and paper trade before using real money. | 6:38–6:55 |

### 10.2 How it lines up with the other two courses

- **Agrees with both:**
  - risk 1% per trade (same as the first course)
  - size the position from the stop distance
  - trade with the trend
  - targets from the range height (the first course's measured move)
  - trailing stops (the first course's moving-average trail)
  - paper trading first
- **New, compared with the first two:**
  - the **bounce** entry, with its target at the previous opposite level
  - an explicit **reward-vs-risk check** before entering
  - the warning that **stop orders fill as market orders**
  - the two named target risks (overshoot and falling short)

### 10.3 What it changes in the app [ADDED]

**Built into the dashboard:**

| Lesson | How it's applied |
|---|---|
| Target the previous opposite level (bounce) or the range height past the broken level (breakout) | The target is now just before the next key level ahead. If there's none, it's the range height past the level price just broke. If neither exists, it's 2 × the risk. The card shows which rule set the target. |
| Compare reward with risk before entering | A new **Minimum reward : risk** setting (default 1.5) blocks calls whose reward after fees and slippage is too small. It shows as a ✓ / ✗ filter chip on the card. |
| Costs | New **Fee per side** (default 0.1%) and **Slippage** (default 0.05%) settings. Both count in the reward-to-risk check, the position size (risk = stop distance + round-trip costs), the "gain at target after costs" figure, and the paper results. |
| Stop orders fill as market orders | Paper grading fills a stop at the stop price minus the slippage setting. |
| Move the stop up to lock in gains | After the trade is up by the amount risked, the stop moves to break-even and then trails 1 ATR behind the best price. Results are labelled **trailed** or **breakeven**. |
| Position size = account × risk % ÷ stop distance | Already in place. It now includes costs, then scales for signal strength and volatility, and caps at your maximum position. |

**Built into the backtester:**

| Lesson | How it's applied |
|---|---|
| Bounce entry | New **BN** entry: a hammer or shooting star at a major swing level that closes back on the near side. The stop goes 1 ATR beyond the candle and the level, and the target is the next major level on the other side. Tested on a planted support level: it fired once per touch and targeted the resistance above. |
| Targets | `--target best` (default) uses the farther of the measured move and the next major level. `measured` restores the old behaviour, and `level` always targets the next major level. |
| Reward vs risk | `--min-rr`, plus a `medRR` column for every setup. |

**What the tests showed:**
- **Targets weren't the main problem.** On 6 random-walk series, switching to `best` targets barely moved the median reward-to-risk (0.48 → 0.49). The edge over random entries went from +0.005 to +0.073 ± 0.094, which is within noise. The next major level is usually *closer* than the measured target.
- **The real cause is wide stops** on retest and pullback entries (T1, T2), which come in after part of the move has already happened. A next step is to test tighter stops for those entries (for example, just beyond the retest candle instead of 1 ATR past it), and to compare `--min-rr 1.0` and `1.5` on real data.
- **The dashboard's own calls** now use the same reward-to-risk check. In an integration test, a LONG with a target at the next level (1.41R after costs) was blocked at the default 1.5 minimum, and allowed at 1.0. At a 0.6% fee per side, the costs exceeded the whole reward, so the call was blocked.

**Tighter stops on retest and pullback entries (tested afterwards):** `--tight-stops` puts the T1 and T2 stops 0.25 ATR beyond the candle or pullback, instead of 1 ATR. On the same 15-minute random-walk test:
- Median reward-to-risk only rose from 0.26 to 0.36.
- Far more signals were skipped for stops too tight relative to fees, leaving 25 trades instead of 88.
- The win rate fell from 40% to 32%, and the average result fell from −0.14R to −0.37R.

On 15-minute candles, a tight stop gets hit by normal noise and costs. **The default stays at 1 ATR.** The option stays for comparison on real data, and on 4-hour or daily candles (`--tf 240 --tight-stops`), where noise and fees are smaller relative to the move.

**Not applied:** the video's "trade with the bigger trend". It would mean using daily or 4-hour trend, which conflicts with the app's current rule that only the 15-minute cycle counts. A swing mode would be the place for it.

## 11. Swing mode in the dashboard [ADDED]

Swing mode applies the three courses on the timeframes they were taught on: daily and 6-hour charts (4-hour when the data comes from Binance.US), with a 3–10 day outlook.

| Part | Rule | Source |
|---|---|---|
| Daily trend | Swing structure on daily candles (ZigZag at 2 ATR), price vs the 50-day average, and the 20-day vs the 50-day | [VIDEO 2] trend definitions; averages [ADDED] |
| Key levels | Zones built from daily and 6-hour swings over months, half a daily ATR wide. Daily swings count double. | [VIDEO 2] lines as zones |
| Patterns (6-hour) | Double top/bottom, head and shoulders (flagged when the neckline is slanted), ascending/descending/symmetrical triangle, range, channels, wedges | [VIDEO], [VIDEO 2] |
| Setups | Bounce or rejection at a level (needs a wick), breakout or breakdown (a 6-hour close beyond the level, with or without higher volume), pullback to a level that just broke | [VIDEO 3], [VIDEO], [VIDEO 2] |
| Call | Always LONG or SHORT (user rule). Calls are *low confidence* and sized at 25% when any of these apply: no setup in the call's direction, a weak score (under ±20), against the daily trend, or reward under the swing minimum (default 2×). | User rule; [VIDEO 3] reward vs risk and trend |
| Stop and target | Stop beyond the setup's level and the last candle, plus 1 six-hour ATR. Target just before the next level at least one ATR away, otherwise the range height past the break, otherwise 2.5 × the risk. | [VIDEO], [VIDEO 3] |
| Grading | One call per coin per 6-hour candle while the page is open. Graded on first touch of target or stop within 10 days (stop first if both are hit in the same candle, and stops fill worse by the slippage setting), plus the direction after 3 days. Saved to `swing_calls` files. | [ADDED] |

**Backtester:** `--tf 240` or `--tf 1440` tests the patterns on 4-hour or daily candles built from the collector's hourly files. On 400 days of synthetic hourly data at 4-hour candles:
- Only 2 signals were skipped for stops too tight relative to fees, against 1,670 on 15-minute data.
- The median reward-to-risk rose to 0.82, from 0.48 on 15-minute data.

The data is random, so this says nothing about real-market edge. It does show the cost and geometry advantage of swing timeframes.

**User rule: no "no trade".** From now on, every 15-minute and swing call is LONG or SHORT. Failed checks lower the confidence and cut the size to 25% instead of skipping the trade, and the daily loss limit now also only cuts size. **Caveat [ADDED]:** forcing a call on every slot includes the weakest signals in the accuracy numbers. Compare low- and normal-confidence results separately before trusting either.

**Low vs normal confidence are now scored separately** in the 15-minute scorecard, the benchmark table, the 15-minute card records and the swing cards. The 90% target and the tuning hold check use normal-confidence calls only, so forced calls don't drag down the number the system is judged by. The risk settings panel now shows in both modes.

## 12. Pullback swing strategy [VIDEO 4]

### 12.1 What the video teaches

| Topic | What the video says [VIDEO 4] | Timestamp |
|---|---|---|
| Swing trading | Hold trades for several days for larger moves, on 1-hour, 4-hour or daily charts. It fits around work and needs patience. The presenter trades many markets (including Bitcoin) so there is usually a setup somewhere. | 0:52–2:14 |
| Follow the trend | Mark swing highs and lows. A trend is a series of impulses (strong moves) and pullbacks. In an uptrend, buy the pullbacks: buy low, sell high, repeatedly. | 2:22–3:12 |
| **50 EMA as a trend filter** | Add a 50-period exponential moving average. Price above it: look only for buys. Price below it: look only for sells. The EMA can also act as support during pullbacks. | 3:20–4:18 |
| **What counts as a pullback** | Roughly three decent-sized candles in a row against the trend that move price back meaningfully. One or two candles, or a shallow dip, isn't a pullback. | 4:18–5:13 |
| **Look left for the level** | To time the end of a pullback, look left for a level that previously held price (support in an uptrend). The EMA there adds confluence. Enter at that level. | 5:13–6:01 |
| Stop and target | Stop below the support level or below the wick that tested it. Conservative target: the recent resistance (the last swing high). In a strong trend, aim higher, expecting that high to break. | 6:01–6:27 |
| **Flip zone** | Old resistance that price broke, retested as support. Short sellers who were wrong exit at break-even there, and traders who missed the breakout buy there, which often produces a strong move. | 6:33–7:29 |
| **Discounted price (Fibonacci 50%)** | Draw a Fibonacci retracement from the swing low to the swing high of the last impulse. Buy only once the pullback has retraced **below 50%** ("discount"). Buying above 50% ("premium") risks bigger drawdowns or getting stopped out. | 7:38–10:22 |
| Skip what doesn't qualify | In the walkthrough, a pullback reached a flip zone but never got below 50%, so no trade was taken, even though price then rose. Missing some winners is the price of rules that aim to win more often than lose. | 11:31–13:25 |
| **Entry trigger: bullish engulfing** | At the level, in the discount zone, wait for a green candle whose body engulfs the previous red candle's body (bodies only, not wicks), then enter. | 13:49–14:15 |
| Example trade | Level used as resistance twice, then support; discount zone; engulfing candle; stop below the EMA; target the recent swing high. Held about a day on the 1-hour chart. | 13:25–15:33 |

### 12.2 Measurable rules [ADDED]

| Rule | Measurement |
|---|---|
| Trend filter | Close above the 50 EMA → longs only, below → shorts only (on the setup timeframe) |
| Impulse | The last swing low → swing high leg (uptrend), from the ZigZag swings |
| Pullback | At least 3 consecutive candles closing against the trend, with a combined move of at least 1 ATR |
| Discount | Pullback has retraced at least 50% of the impulse: price ≤ swing high − 0.5 × (swing high − swing low). Premium is above that. |
| Look-left level | A key level zone (Section 1.5) inside the discount zone, or within 0.5 ATR of it. A flip zone is a level that was resistance and is now below price after a break. |
| EMA confluence | The 50 EMA within 0.5 ATR of the level |
| Bullish engulfing | Previous candle red, current green, current open ≤ previous close and current close ≥ previous open (bodies only). Mirror for bearish. |
| Stop | Below the level zone or the trigger candle's low (whichever is lower), minus a small buffer (0.25–0.5 ATR) |
| Target | Conservative: just below the impulse's swing high. Strong trend: the swing high plus part of the impulse, or a trailing stop. |

### 12.3 How it relates to the other courses and the app

- **Agrees with:**
  - trading with the trend ([VIDEO 3])
  - levels as zones and "look left" ([VIDEO 2])
  - flip zones = break and retest ([VIDEO] T1, [VIDEO 2] pullback entries)
  - targets at the recent swing ([VIDEO])
- **New:**
  - the 50 EMA as the trend filter on the entry chart
  - a measurable definition of a pullback (about 3 candles)
  - the **50% Fibonacci discount rule**
  - the **engulfing candle** as the trigger
  - a stop below the EMA
- **Already in the app:** Swing mode has a trend filter (daily structure plus 20/50-day averages), multi-month key levels, bounce-with-wick and pullback-to-broken-level setups, and next-level targets.
- **Now in Swing mode:**
  - a **1-hour chart** with the 50 EMA, the impulse's 0%, 50% and 100% lines, and a shaded discount zone
  - a **PB50 checklist**: trend by the 1-hour 50 EMA, a 3+ candle pullback of at least 1 ATR, a discount past 50%, a look-left level or flip zone where the pullback ended, an engulfing trigger on the last *completed* candle, and EMA confluence as a bonus
  - a new **"Discounted pullback (PB50)"** setup, preferred when all 5 core rules pass, with the stop 0.5 ATR beyond the level or pullback extreme and the target at the impulse's swing (or past it in a strong trend)
  - a new factor, **1-hour pullback (PB50)**
- **Low-confidence flags:** a call is low confidence if it goes against the 1-hour 50 EMA, if price never reached a discount, or if there's no trigger candle (engulfing or long wick).
- **In the backtester:** a **PB50** entry, with no look-ahead (`--tf 60` or `--tf 240`).
- **Tests:**
  - On a planted setup, the checklist passed 5 of 5 and the backtester signalled on the engulfing bar.
  - A shallow 26% pullback correctly failed.
  - On random-walk hourly data, PB50 lost about the same as random entries (−0.09R vs −0.08R on 4-hour), as it should, since that data has no real patterns.
- **Bugs fixed during testing:** the first version measured the discount from the current price (after the trigger had already bounced) instead of from the pullback's extreme, and counted the wrong candles as the pullback when the swing high was the latest high.
- **Conflict with a user rule:** the video skips trades that don't reach the discount zone. The app's rule is "no no-trades", so if applied, a missed discount would make the call low-confidence (25% size) instead of skipping it.
- **Evidence:** the video's results claims (biggest wins, highest win rate) are not supported by any statistics in the video. The rules above should be tested like everything else: the backtester on `--tf 60` / `--tf 240`, and the swing call record.

## 13. Per-coin method competition (15-minute calls) [ADDED]

**Why:** accuracy was too low with one shared set of signal weights for all coins, tuned on only about 18 slots per coin (5 hours of 1-minute data).

**What changed:**
- **More data:** the app now keeps about 25 hours of 1-minute candles per coin, fetched in pages, so the replay has about 90–100 slots per coin.
- **Five competing methods per coin:**
  - *Weighted signals*: the existing score.
  - *Learned model*: a logistic regression trained on that coin's own signal values, regularised (L2 penalty).
  - *Momentum*: follow the last 15 minutes.
  - *Mean reversion*: fade the last 15 minutes.
  - *Leader coin*: ETH follows BTC's last 5 minutes, BTC follows ETH, and SOL follows ETH.
- **Walk-forward scoring:** each slot is predicted only from slots before it. The learned model is retrained on earlier slots every 6 slots. Accuracy is measured on the 48 most recent slots.
- **Selection:** each coin uses the method with the best recent accuracy, needs at least 20 scored slots, and switches only when another method is 3 or more points better. The live call uses the chosen method, and the card shows which one and its accuracy. If that accuracy is under 55%, the call is low confidence.

**Tests on planted data:**
- **BTC** with alternating 15-minute moves: weighted signals 0/48 (they follow trends), while mean reversion, the learned model and the leader method each got 48/48.
- **ETH** copying BTC 15 minutes later: the same result. It switched to the learned model and the live call worked.
- **SOL** as pure noise: every method scored 46–58%, and it kept its current method.

These planted patterns are far cleaner than real markets.

**Bug found and fixed:** since the "no no-trades" change, the 15-minute call added a check to its filter list before the list was created, which crashed the 15-minute recommendations. It's fixed now, and recommendation calls are covered by tests again.

**User rule (2026-12-06): no fee or slippage settings in the dashboard.** The settings were removed, and the dashboard now assumes zero trading costs in targets, reward-to-risk, sizing and paper results. **Caveat [ADDED]:** real trades still pay fees and slippage, so paper results will look better than live trading would, most of all on 15-minute calls, where costs can equal much of a typical move. The backtester still has `--fee` and `--slip` options, so costs can be checked there.

## 14. Coverage check against the request

| Requested item | Where |
|---|---|
| Every pattern discussed (14) | §4.1–4.14 |
| Bullish and bearish, continuation and reversal | Each heading, and `crypto_patterns.json` → `type`, `bias` |
| Support and resistance | §1.5 |
| Breakouts and fakeouts | §1.3, T0, T1, T5, the failure scenarios in each pattern |
| Entries and exits | §2 and points 5 and 7 of each pattern |
| Stop-loss placement | §1.3, §2, §3 |
| Take-profit targets | §1.9, §2 Exits |
| Volume confirmation | §1.8 — **not in the video; all [ADDED]** |
| Risk management | §3 |
| Invalidation | Point 6 of each pattern |
| Pseudocode | Point 9 of each pattern; full code in `pattern_backtest.py` |
| Backtesting | §5 and point 10 of each pattern |

## Swing method replacement [ADDED]
- Six swing methods compete per coin: Full analysis (weighted score), Trend following (50/20-day averages), Momentum (10-day direction), Mean reversion (5-day average), Channel breakout (5-day high/low), Leader coin (BTC↔ETH, SOL follows ETH).
- Each method makes a LONG/SHORT call at past 6-hour closes every 12 hours (last 24 calls, no look-ahead: only candles closed at that time). A call is correct if price is on its side 3 days later.
- User rule: if the method in use is wrong on more than 75% of its recent calls (minimum 8 graded), it is replaced by the method with the highest correct rate. Replacements are logged on the page.
- Live swing calls record which method made them and are marked ✓/✗ after 3 days.
- Simulator [ADDED]: when the method in use is wrong on more than 25% of recent calls, the page tests 34 single methods (momentum, mean reversion, breakout channels, average crosses, leader coin at several lookbacks), then 3-way and 5-way majority votes of the best 10. Ranked on the older half of ~100 past calls (every 12 h over ~50 days), and adopted only if also ≤25% wrong on the newer half. Not reached → current method stays; reruns on every data refresh. Caveat: searching many methods can find one that fit the past by luck; the held-out half limits but does not remove this.

## Video 5: one-timeframe 15-minute strategy (bias → sweep → entry)
- [VIDEO 5] Use only the 15-minute chart. Bias: eyeball roughly the last day of 15-minute price action. Three answers: up, down, or consolidating. Consolidating → do not trade that market.
- [VIDEO 5] Don't buy every dip or fair value gap. Wait for a liquidity sweep: price takes out a resting low (where stops sit, e.g. the previous day's low) with one quick candle, then reverses aggressively. The presenter says a sweep comes before every big move (his claim, not tested).
- [VIDEO 5] Entry: once bias and sweep are in place "any entry will do"; easiest is a fair value gap that forms after the sweep in the bias direction. Stop fixed beyond the sweep, never moved. Target 3:1 (2:1 fine); the most to aim for is the next liquidity (old highs for longs).
- [ADDED] App rules: bias = straight-line fit of the last 24 h of 15-min closes (trend if fit ≥35% and move ≥2 ATR). Consolidating → low confidence, 25% size (user rule: every call is LONG or SHORT). Liquidity = 15-min swing lows/highs (2 candles each side) and the first-half-of-day extreme. Sweep = a candle in the last 4 h trades through a level for the first time and it or the next candle closes back. FVG = three-candle gap after the sweep in the bias direction. Adds the "Sweep + fair value gap (15-min)" signal (weight 1.5: ready ±1, late ±0.6, sweep only ±0.4, failed sweep ∓0.3) and the "15-min chart trending" check. When the call matches a ready setup: stop just beyond the sweep (0.1 ATR), fixed (no break-even or trailing), target 3R capped at the farthest liquidity ahead. The signal is replayed in the self-grading and method competition, so its weight adjusts with results.

## Video 6: Bollinger "extreme fade" (15-minute tops and bottoms)
- [VIDEO 6] Bollinger Bands: 20-period SMA (basis) with bands at ±2 and ±3 standard deviations. The textbook "touch the 2-SD band = overbought/oversold" fails in strong trends, where price hugs the band.
- [VIDEO 6] Rule 1: a candle closes at/beyond the 3-SD band (rubber band stretched). Not a trade yet: big moves (e.g. news) can keep going.
- [VIDEO 6] Rule 2 (confirmation): a later candle closes back inside the 2-SD band → trade the reversal. Emergency stop just past the swing extreme; trail it as the trade works. Exit at a small fixed move, the 20 SMA, or the opposite 2-SD band. Avoid trading just before big data releases.
- [VIDEO 6] Presenter's caveats: trading with the trend is more profitable and less stressful; strategy built and traded on forex only, other markets untested. Risk/reward is often modest.
- [ADDED] App rules: 15-min candles from 5-min data. Stretch must be in the last 4 hours. Confirmation also needs the candle to turn (close better than the one before), since a steady slide can slip back inside widening bands without turning. Stop = extreme since the stretch ± 0.25 ATR; target = 20 SMA, or the opposite 2-SD band when the SMA is less than 1× risk away. Signal "Bollinger extreme fade (15-min)" weight 1.2: ready ±1 (±0.6 if against the 15-min trend from Video 5), failed ∓0.3, otherwise 0. Not handled: economic news calendar. Replayed in self-grading, so its weight adjusts with results.

## SOL ↔ ETH link weight option [ADDED]
- User option in the "How they move together" panel: Off / 0.5× / 1× / 2× / 3× (saved in the browser). Scales the link signal in SOL and ETH calls in both modes; self-tuning can still adjust it.
- 15-minute: existing "ETH link" / "SOL link" signal (1-minute correlation, beta, who-moves-first lag up to 5 min, catch-up within the cycle), base weight 1.
- Swing: new "ETH link (swing)" / "SOL link (swing)" signal on 6-hour candles: ~15-day correlation and beta; 60% catch-up (gap between the coin's 5-day move and beta × the other coin's) + 40% follow (other coin's last day), scaled by correlation, ×0.3 below r = 0.3. Base weight 1.5. Uses only candles closed at each past call time.
- Reminder: SOL does not run on Ethereum; the link is statistical (same traders, both follow BTC).

## Every-slot calls and the 90% plan [ADDED]
- User rule: a LONG/SHORT call for every coin every 15 minutes; target 90% correct; keep adjusting until reached.
- Automatic slot log: for each finished 15-minute slot, the call the dashboard would have made from data before the slot, with the per-coin method picked from the 48 slots before it (no look-ahead in the method choice). Frozen once logged. Backfills from ~25 h of 1-minute data whenever the page opens; the GitHub Actions engine (engine.js, every 15 min) runs the same page code in Node and appends to data/calls/auto_calls.csv, which the page merges.
- Caveat: the signal weights used for backfilled slots are the current learned weights, which were tuned on earlier live results.
- Plan panel: accuracy vs 90%, per-coin method, signal re-weighting, hourly auto-tune, signal hit rates, accuracy by call strength, and data still missing (order book, funding rates, open interest, longer 1-minute history).
- Bug fixed: replay crashed when the 1-minute history started earlier than the 5-minute history (fewer than 3 five-minute candles before a slot), which could stop the per-coin method competition from updating.

## Official order book (Coinbase) [ADDED]
- Source: Coinbase Advanced Trade public market data (no login). Live: `level2` WebSocket channel on wss://advanced-trade-ws.coinbase.com (own connection, separate from the price stream; snapshot then incremental updates, new_quantity = new size, "0" removes the level; sequence_num gaps force a resync). Fallback every 10 s and in the cloud engine: REST GET /api/v3/brokerage/market/product_book?product_id=…&limit=1000.
- Measures: mid, spread (bps), dollar bids vs asks within ±0.25/0.5/1% and imbalance (bids−asks)/(bids+asks), walls (0.05% price bins within ±1% with ≥4× the median bin), 5-minute change in the 0.5% imbalance (reading from 4–6 min earlier).
- Signal "Order book pressure" (15-min calls, weight 1.2): 0.75·tanh(2.5·mix) + 0.25·tanh(4·Δ5m), mix = 0.2·imb0.25 + 0.5·imb0.5 + 0.3·imb1. Only used when the book is under 30 s old.
- Learning: the last reading within 2 min before each slot start is stored (browser, 7 days) so the replay, method competition and auto-tune can weigh the signal. No history exists before this was added, so its weight starts untested. The cloud engine saves snapshots to data/book/book_YYYY-MM-DD.csv every run (taken just after a slot starts, so not used for that slot's call).
- Caveat: resting orders can be pulled at any time (spoofing); book pressure is a short-lived hint, not a guarantee.

## Futures funding rates [ADDED]
- Sources (public, no login): Hyperliquid info API (POST https://api.hyperliquid.xyz/info) `predictedFundings` = next funding for Hyperliquid, Binance and Bybit perps; `fundingHistory` = Hyperliquid hourly funding (8 days loaded). Coinbase International: GET https://api.international.coinbase.com/api/v1/instruments/{SYM}-PERP/funding (values over 1% per hour are treated as implausible and skipped, since the docs don't state units). Cloud engine saves all of it to data/funding/funding_YYYY-MM.csv every run; the page falls back to that file if a source is blocked.
- Normalised to % per 8 hours (Hyperliquid pays hourly; Binance/Bybit usually every 8 h; interval taken from the API when given).
- Meaning: positive = longs pay shorts (long side crowded); negative = shorts crowded. Used as a contrarian signal: v = −(0.6·z-part + 0.4·level-part), z-part counts only beyond 1× the 7-day standard deviation (full at 3×), level-part only above ~20% a year (full at 60%).
- Weights: "Futures funding" 0.6 in 15-min calls (replayed hourly history, no look-ahead, so the self-grading learns it); "Futures funding (crowding)" 1.0 in swing calls.

## Per-coin tuning [ADDED]
- User choice: tune BTC, ETH and SOL separately. Each coin has its own signal weights, trade bar and 90% status (accuracy from its every-slot calls over the last 24 h, or its official calls if fewer than 20).
- A wrong call re-weights only that coin's signals and raises only that coin's bar, and only while that coin is under 90%. Hourly auto-tune runs per coin on that coin's older slots and is kept only if it does better on that coin's newer slots. The walk-forward method competition and the automatic slot calls use each coin's own weights.
- Starting point: the previous shared settings, copied to each coin.

## Swing recommendation every 15 minutes [ADDED]
- User rule: swing mode gives a LONG/SHORT recommendation for each coin every 15-minute slot. The forming daily, 6-hour and 1-hour candles are updated to the live price first, so each slot's call uses the current price (the setups themselves still come from closed candles).
- Each slot's call is logged with entry, stop and target and graded two ways: direction after 3 days (✓/✗ on the card) and target-or-stop first within 10 days. Kept 21 days.
- Cloud engine writes the current slot's swing calls to data/calls/swing_calls.csv every run; the page merges them, so slots are covered while the page is closed (when GitHub runs the job).
- Expect the call to change rarely between slots: swing signals move with daily and 6-hour candles, not 15-minute ones.

## Changes 2026-12-06 evening [ADDED]
- User removed low/normal confidence: every call (15-min and swing) is full size; the checks under each call are shown for information only and no longer cut size. Scorecard/benchmark normal/low rows removed. Note: the daily loss limit used to act through low confidence (25% size); it is now informational only.
- User removed the 15-min "Momentum (follow last 15 min)" and "Mean reversion (fade last 15 min)" methods and the "follow the last 15 min" benchmark baseline. Remaining per-coin methods: Weighted signals, Learned model, Leader coin. (The separate 5-minute price forecaster keeps its own methods.)
- Official call log: today's every-slot calls since local midnight (backfilled), each checked against the market's direction for that slot; resets at midnight; yesterday summarized (per coin accuracy, LONG vs SHORT accuracy, up/down slots, longest right streak, best/worst hour, main method); 14-day daily table. Cloud engine rebuilds data/calls/daily_summary.csv (US Eastern days) every run.
- Swing cards (user): the headline call is now the next-15-minute LONG/SHORT for each coin, fixed at the start of each 15-min slot (the official call logged then, or the first call seen in the slot) and replaced when the next slot starts; shows entry/stop/target, method, top two supporting signals, today's 15-min record and the last 16 ✓/✗. The 3–10 day analysis is kept below it as "3–10 day view" (and still drives the swing chart, analysis panel and the 3–10 day record).

## 7 days of 1-minute history [ADDED]
- Cloud engine backfills up to 7 UTC days of 1-minute candles from Coinbase's public candles (300 per request, ~5 per coin-day) and saves data/candles_1m/SYM_YYYY-MM-DD.csv; each run merges the live ~25 h into today's and yesterday's files.
- The page loads those files (past days once, today every 30 min) and keeps up to 8 days in memory. The replay builds 5-minute candles from the 1-minute history, uses the same windows as live calls (last 1,500 one-minute and 288 five-minute candles before each slot), and caches each finished slot. Walk-forward learned model: trained on the 400 slots before each point, refit every 12 slots.
- Effect: method competition, auto-tune, signal hit rates and the official call log draw on ~7 days (~670 slots per coin) instead of ~1 day. Past slots logged on the first run use the current learned weights.

## Analyst checklist added to the app (Dec 6, 2026) [ADDED]
- CVD (taker flow): from Coinbase Advanced Trade market_trades, whose `side` is the MAKER's side (maker SELL = aggressive buy). Dollar buys vs sells per minute; signal "CVD (taker flow)" (weight 1) = tanh(3·(0.6·r15 + 0.4·r60)), r = (buys−sells)/(buys+sells); needs ≥60% of the window covered by live trades. Reading saved before each slot (browser, 7 days) for the replay.
- Open interest: Hyperliquid metaAndAssetCtxs (public). Signal "Open interest" (weight 1): sign of the 1-hour price move × size of the 1-hour OI change (full at 1%), ×0.9 if OI rose (new positions), ×0.35 if it fell (closing). Labels: new longs / short covering / new shorts / longs closing. Cloud engine saves OI every run to data/derivs/oi_YYYY-MM.csv, so the replay has 15-minute OI history.
- Liquidations: OKX public WebSocket `liquidation-orders` (USDT perps; contract sizes BTC 0.01, ETH 0.1, SOL 1). Signal "Liquidations" (weight 0.6): (long − short liquidated $)/(total) × min(1, total / big), big = $3M BTC, $1.5M ETH, $0.6M SOL per hour; contrarian (long flush leans up). Live in the browser only; may be blocked in some regions.
- Fees & break-even card (information only; calls unaffected): presets from exchange fee pages (Coinbase spot new 0.50/0.90, $10K+ 0.35/0.75; Coinbase US futures Advanced 1 0.065/0.08, Advanced 2 0.055/0.07; Kraken spot new 0.40/0.80, $10K+ 0.22/0.38), limit-order share, trades/month, tool cost → cost per round trip, monthly cost, break-even % of account, and a fee-inclusive replay of every official 15-min call over the loaded history.
- Limit-entry hint on each 15-min call: best bid (long) / best ask (short) from the live book, with the maker-vs-taker saving.
- Phone alerts: cloud engine posts to ntfy.sh if the GitHub secret NTFY_TOPIC is set (topic = password, pick something unguessable). Default: one message per slot with the three calls (low priority) plus setups (sweep, Bollinger fade) and alerts (trend swings, volume spikes) at high priority; NTFY_MODE=setups sends only setups and alerts.
- One official call per slot (user: link 15-minute and swing mode): the call fixed at the start of each 15-min slot (the official logged call, or the first call seen in the slot, saved in the browser so a reload keeps it) is the headline in 15-minute mode, swing mode, the chat, "Dashboard says" in Your calls, and phone alerts. If live signals flip mid-slot, the 15-min card notes it as counting from the next slot. The official call log records the live official call when one exists, otherwise the replayed call. The cloud engine also fixes and remembers each slot's call. The 3–10 day swing call remains as a labeled longer-term view.

## 24/7 market recording for learning [ADDED]
- GitHub's cron schedule never fired for this repo (only manual runs). Fix: run_loop.sh keeps one Actions run going ~5 h 40 min, then starts the next run with workflow_dispatch (allowed for the built-in token). The cron stays as a backup.
- Each 15-minute slot: ~75 s before the boundary, `engine.js --snapshot` saves pre-slot readings to data/slots/readings_YYYY-MM.csv (order book mix and imbalances, spread, CVD from Coinbase public trades over the last 15 min with coverage, Hyperliquid open interest and mark price, funding per 8 h). ~20 s after the boundary: collector (candles, markets, news), engine (1-min candles, order book snapshot, funding, OI, calls, swing calls, daily summary, alerts), commit.
- Learning use: the page and the cloud engine load the readings (only those taken before their slot, within 5 min) into the replay whenever the browser has no reading of its own, so order book, CVD and OI history feed the method competition, learned model, auto-tune and signal hit rates on every device. OI readings also extend the OI history.
- Learning every 15 minutes (user): each finished slot updates that coin's signal weights once (signals that pointed the market's way ×(1+0.08·|v|), others ×(1−0.08·|v|), clamped 0.25–3; wrong call raises the coin's bar +1, right call lowers it 0.5, min 10), only slots finished in the last 45 min, skipped while a coin is at 90%. Replaces the per-graded-live-call update (no double learning). Auto-tune per coin every 15 min (was hourly). Per-coin walk-forward models retrain each slot. The cloud recorder does all of this 24/7; the page adopts the cloud's newer learned settings (data/engine/state.json, every 10 min), so every device uses the same learned model. Each lesson is written to the Adjustment log.
- Cloud ↔ page sharing (user): cloud → page already automatic (learned weights from data/engine/state.json, the cloud's official calls for slots the page didn't see start, pre-slot readings, 1-min history, call log). Page → cloud (optional, needs a fine-grained GitHub token limited to Coin-n-Me with Contents: Read and write, kept in the browser): every 30 min the page merges its own pre-slot readings (live-stream order book mix and 5-min change, continuous CVD r15/r60, OKX liquidations) and the official calls it showed into data/page/readings_YYYY-MM-DD.json via the GitHub contents API (retries on conflicts). The cloud engine and every page load these; replay priority: this browser → shared device readings → cloud snapshot. This gives the cloud liquidation data it can't collect itself.

## Simulation findings and changes (Dec 6, 2026) [ADDED]
- Simulation of 2,273 recorded slots (Nov 29–Dec 6) through the app's own logic: fading the last 5-min move was right 53.0% (p=0.004), stable across halves (52.6/53.5%) and coins (BTC 51.9, ETH 52.9, SOL 54.4); the app's momentum signals (Last 5 min 46.5%, Price vs VWAP 46.9%, 15-min direction 47.4%, leader coin 46.8%) pointed the wrong way; official calls 51.0% (not significant). Avg 15-min move 0.391% → ~66% needed to beat Coinbase futures fees trading every slot.
- Changes: (1) signal weights may go negative (flipped): per-slot learning is now additive (±0.06·|v|, range −2…3) and auto-tune also tries −1 and −0.5, kept only if better on newer slots; scores normalise by total |weight|. On the real week auto-tune flipped BTC's Market structure and Price vs VWAP. (2) New per-coin method "Fade last 5 min" (opposite of the last closed 5-min candle); on the last 48 slots ETH and SOL picked it. (3) tools/simulate.js re-runs the simulation weekly from the cloud engine → data/sim/latest.json, shown in the "Weekly simulation" card.

## Forward test (registered 2026-12-07 01:42 UTC)
- Protocol frozen in data/forward/protocol.json (start 2026-12-07 01:45 UTC, end 2027-01-06 01:45 UTC, 30 days).
- Rules: walk-forward pick (27 pullback-in-trend settings or cash, re-chosen daily from known exits), trend 5/55 tau 0.25%, trend 10/30 tau 0.40%, fade last 5 min, the app's official call, cash.
- Each slot: prediction written ~S+20 s from data up to minute S-1; trade = open of minute S+1 to close of minute S+15; costs 12.5/15/17.5 bps; equal 1/3 per coin.
- Pass rule: at the end date, lower 95% block-bootstrap bound of net bps per portfolio slot at 12.5 bps > 0. No early stopping or changes.
- Context: on held-out Oct-Nov data every setting lost after costs and the walk-forward chose cash every day.

## On-chain check (Uniswap v3, Ethereum mainnet), added 2026-12-07
- Read-only through public nodes (publicnode, llamarpc, 1rpc). Uses only eth_call slot0() and eth_getLogs Swap events; no wallet, nothing is signed.
- ETH: USDC/WETH 0.05% pool 0x88e6A0c2dDD26FEEb64F039a2c41296FcB3f5640 (token0 USDC). BTC: WBTC/USDC 0.3% pool 0x99ac8cA7087fA4A2A1FB6357269965A2014ABc35 (token0 WBTC). SOL is not checked: there is no deep pool on Ethereum.
- Price = (sqrtPriceX96/2^96)^2 * 10^(dec0-dec1) gives token1 per token0. Swap flow over the last 75 blocks (~15 min): USDC into the pool = coin bought.
- Dashboard panel: the gap to Coinbase counts as agreeing within 25 bps (ETH) or 60 bps (BTC). The cloud saves each pre-slot reading to data/onchain/uniswap_YYYY-MM.csv for later learning.

## Working patterns added to the call cards (2026-12-07), advisory only
- Expected 15-min move = 0.365 × sqrt(sum of squared 1-min returns over the last 60 min). Calibrated on Apr–Sep (k ≈ 0.365 for BTC, ETH and SOL), checked on Oct–Dec: predicted ~31 bps → actual ~30 bps; predicted ~7 bps → actual ~8 bps.
- Gate vs 12.5 bps round-trip fees: ≥ 25 bps "big enough to trade", 12.5–25 "thin", < 12.5 "too quiet: skip". On Oct–Dec, slots expected ≥ 25 bps moved 37–42 bps on average vs 13–18 bps for the rest.
- Time notes: busiest 8–11 AM ET (US open); quietest 2–6 AM ET; weekends smaller.
- One-bet note when all three official calls point the same way (the coins move together ~72% of slots).
- The official LONG/SHORT is unchanged, so the forward test's "App official call" rule stays as registered.

## Volume patterns (2026-12-07), Apr–Sep found / Oct–Dec checked
- Minute of the hour: volume peaks at :00 (1.31× / 1.33× an average minute) and :30 (1.21× / 1.18×), stays high for :01–:06, and is lowest at :56–:58 (~0.85×). Slot-boundary minutes average 1.16× the rest. The profile correlates 0.86 between periods.
- Hour of day (ET): heaviest 9–11 AM (7–8.6% of the day's volume each hour, US open); lightest overnight (~2.5–3%).
- Buyer share by hour (up-minute volume proxy) and average move by hour do NOT repeat between periods (correlations −0.31 and −0.39).
- First hour of the US stock session (9:30–10:30 ET, weekdays) vs last hour (3–4 PM ET): first hour −2.9 / −19.9 bps (t −0.3 / −1.0); last hour +5.7 / +15.0 bps, up on 55.0% / 61.7% of weekdays (t 1.45 / 2.03). Same direction in both periods but weak; needs a forward test.
- Volume predicts move size (Spearman 0.23–0.35) but not direction; one-sided volume leans slightly the other way next (the same reversal pattern).
- Dashboard: "Volume, minute by minute (last 60 min)" panel added.

## Forward test addendum 1: last-hour LONG (registered 2026-12-07 14:54 UTC)
- Weekdays only: LONG BTC, ETH and SOL, with the prediction written at the 3:00 PM ET slot; enter at the 3:01 PM open, exit at the 4:00 PM close. 1/3 of capital per coin.
- Scored at 0, 4 and 12.5 bps fees as the mean daily net (average of the 3 coins); runs to 2027-03-06 (~60 weekdays). Passes only if the lower 95% CI bound is above 0 at a given fee.
- File: data/forward/addendum_1_last_hour_long.json. The original forward-test protocol is unchanged.

## Volume-led calls (2026-12-07); forward-test addendum 2 registered 15:19 UTC
- Buy share = dollar volume on up-closing minutes / (up + down) over the last 15 minutes. >= 60% -> SHORT, <= 40% -> LONG: right 52.1% (Apr–Sep) / 52.0% (Oct–Dec), calls in ~62% of slots, ~0 bps per call before fees.
- Other variants: buy share over 5 min 51.1/51.8; fade net volume every slot 51.4/51.2; only busy volume 51.5/51.5; only quiet volume 51.0/51.6; volume and price agree 52.2/52.6 (best, but about equal to the price fade's 51.9/52.7).
- Conclusion: volume gives the same ~52% reversal lean as price, not a stronger one. Shown as a "Volume call" line on each card; the official call is unchanged.

## Cloud live listener (2026-12-07)
- tools/live_listener.js runs the page's own live-stream code (Coinbase taker trades → CVD, Coinbase level2 order book, OKX liquidations) in Node 22 for the whole recorder run.
- Every minute it saves each coin's last reading before every 15-minute slot to data/stream/readings_YYYY-MM-DD.json (fields mix, d5, r15, r60, liq), and connection health to data/stream/status.json.
- The page and the engine load data/stream first, then data/page (browser readings) fills in or overrides field by field. The page no longer needs to be open for these readings.

## Video 7: Kalshi 15-minute BTC contracts: buy "undervalued" contracts after a liquidity sweep + fair value gap
What the video says:
- [VIDEO 7] Kalshi's 15-minute Bitcoin markets sell "up" and "down" contracts that pay $1 if they win. The price (e.g. 5¢) is the market's implied probability.
- [VIDEO 7] Don't trade every window. Wait for a turnaround moment: a liquidity sweep (price fakes one way, taking out resting orders above a high or below a low), then a fair value gap forming the other way.
- [VIDEO 7] At that moment the contract in the new direction is cheap (5–6¢). If the turn holds it redeems at $1 (~20x); you can also sell early when it reprices (5¢ → 16–50¢).
- [VIDEO 7] Best sweep: one that takes out resting support/resistance; then wait for the FVG confirmation. After the sweep + FVG, keep betting that direction for the following candles.
- [VIDEO 7] Claims: "absolute certainty" from FVGs; turned $1,000 into $200,000. The second half promotes a prop-firm challenge ($599 for $50,000 of capital, 90/10 split) through an affiliate link with a discount and a private group.

What our data says (rule fixed before testing; 1-minute candles; Apr–Sep found / Oct–Dec checked) [ADDED]:
- Rule: a minute's wick takes out the lowest low (highest high) of the previous 60 minutes but closes back inside = sweep; a bullish (bearish) 1-minute FVG within the next 5 minutes = signal; call LONG (SHORT) from the next minute's open.
- To the end of the current 15-minute slot: right 50.5% (15,093 signals) / 50.8% (5,589). Not better than a coin flip (p 0.25 / 0.22).
- Over the next 15 minutes: right 52.0% / 52.0%, about +0.1 / +0.6 bps per signal before fees. The same small reversal lean found everywhere else, not "absolute certainty".
- The 5¢ contract math: a contract priced at 5¢ is fairly priced if it wins 5% of the time. It only pays on average if the real chance is clearly above 5% plus fees. A ~52% vs 50% lean barely moves that. A 20x payoff is what a 5% shot pays when it hits (about 1 time in 20), so videos showing only the hits look like a strategy even when the price was fair.
- Kalshi contracts were not available in our data, so whether its 15-minute contracts are mispriced at sweep moments is untested. That would need Kalshi's own price history.
- Caution: the prop-firm section is paid promotion (affiliate link). Challenge fees are a cost whether or not you pass.
- In the app: the 15-minute calls already include a "Sweep + fair value gap (15-min)" signal (from Video 5), and the per-coin learning weights it by its own record. Nothing new was switched on from Video 7.

## Video 8: Fair value gap masterclass: liquidity chain, respect vs inversion, two entry models
What the video says:
- [VIDEO 8] Liquidity chain: price keeps rotating between external liquidity (stops resting above swing highs and below swing lows) and internal liquidity (fair value gaps inside the range): swing point → FVG → swing point.
- [VIDEO 8] FVG = three-candle sequence with a big middle candle where candle 1's and candle 3's wicks don't overlap. Key levels: top (premium), bottom (discount), midpoint. FVGs act as magnets: price tends to come back to fill them.
- [VIDEO 8] Respect: price returns into a bullish FVG, holds the midpoint and rejects up → buyers in control, keep buying. Mirror for bearish.
- [VIDEO 8] Disrespect / inversion (IFVG): price closes straight through the gap's far side → the gap flips role (a bullish FVG becomes resistance); with a change of character it can mark a reversal. FVGs at market extremes carry higher priority; a break may only be a deeper pullback if fresh unfilled gaps remain below.
- [VIDEO 8] Model 1 (1-hour + 5-minute): 1-hour sweep of a key swing high/low with a fast return inside the range → 5-minute change of character with strong displacement → limit order at the midpoint of the fresh FVG in that leg; stop a few pips beyond the swing; target the nearest liquidity, higher-timeframe liquidity, or a fixed 2.5–3R. Add a second entry at the next fresh FVG if it keeps running.
- [VIDEO 8] Model 2 (1-hour/5-minute or 4-hour/15-minute): at least three higher-timeframe breaks of structure one way, then a change of character → discount FVG in that leg → wait for at least 50% of the gap to fill → lower-timeframe bearish FVG flips into a bullish IFVG with a structure shift → buy limit at the IFVG's top; target liquidity.

What our data says (5-minute candles built from 1-minute data; Apr–Sep found / Oct–Dec checked; rules fixed before testing) [ADDED]:
- Gaps found: 40,259 / 13,097. Price came back into the gap within 4 hours 90.5% / 89.6% of the time. But these gaps sit right next to price, and most nearby price levels get revisited within hours anyway, so this doesn't show they attract price more than any other level. Untested against a same-distance baseline.
- Respect (first return holds the gap and closes past the midpoint) → continuation: right 49.0% / 49.3% over the next 15 min, 48.5% / 50.3% over 60 min. No edge.
- Inversion (first return closes through the far side) → keep going that way: right 48.2% / 47.7% over 15 min, 48.7% / 47.7% over 60 min. Slightly worse than a coin flip: after breaking through a gap, price more often comes back. This matches the reversal lean found everywhere else, the opposite of the video's claim.
- Not tested yet: the full multi-timeframe models (1-hour sweep + 5-minute change of character + midpoint limit with 2.5–3R targets; three breaks of structure + 50% fill + IFVG). Note on R targets: at 2.5R a trade must win more than 1/3.5 = 28.6% of the time just to break even before fees.
- In the app: nothing new was switched on. The "Sweep + fair value gap (15-min)" signal from Video 5 already exists and is weighted per coin by its own record.

## Video 9: Three simple swing strategies (catch the wave, fade the move, stuck in a box)
What the video says:
- [VIDEO 9] Swing trading = catch one big move, e.g. buy at support and exit at resistance, before the market turns and takes the profit back.
- [VIDEO 9] 1. Catch the wave: find a trend that respects the 50 moving average (lower highs/lows for a downtrend). Wait for a pullback to the 50 MA, then a rejection candle (e.g. a doji followed by a big candle away from the MA, an evening star). Enter, stop a few pips beyond the recent swing high (low), target the most recent swing low (high). Works best on trends with deeper pullbacks.
- [VIDEO 9] 2. Fade the move (counter-trend): a strong move into a key support; price breaks below it, then a strong bullish rejection candle closes back above. Buy on the next candle; stop below the support or the candle's low; target the last swing high before the drop. Mirror at resistance.
- [VIDEO 9] 3. Stuck in a box: in a sideways range, wait for a false break of support (or resistance) and a strong rejection candle back inside. Enter on the next candle open; stop beyond the rejection candle; target the other side of the box, or a bit before it.

What our data says (1-hour candles built from 1-minute data; Apr–Sep found / Oct–Dec checked; rules fixed before testing; target hit before stop, counted cautiously if both happen in the same hour; max 72 hours; fees 0.125% per round trip, expressed in R) [ADDED]:
- Rules used: (1) 50-hour MA sloping with the trade, the hour pokes to the MA and closes as a strong candle (body ≥ 50% of range) away from it; stop beyond the last 5 hours' extreme, target the last 20 hours' extreme. (2) and (3): the hour breaks the prior 24-hour low (high) and closes back inside in the top (bottom) 30% of its range; stop beyond that hour's wick, target the other side of the 24-hour range. (2) also needs a 12-hour move of at least 2 sd into the level; (3) needs a 24-hour range narrower than usual.
- 1. Catch the wave: 336 / 104 trades, won 41.1% / 39.4%, average −0.13R / −0.07R before fees and −0.29R / −0.22R after. Loses in both periods.
- 2. Fade the move: only 34 / 14 trades, won 20.6% / 14.3%, average −0.24R / −0.72R before fees. Loses; too few trades to be sure.
- 3. Stuck in a box: 174 / 34 trades, won 29.9% / 41.2%, average +0.09R / +0.45R before fees and −0.12R / +0.24R after (t −0.87 / +0.75). The only one with a positive average, but it flips sign after fees and isn't statistically different from zero. Worth watching, not proven.
- Fees take 0.08–0.19R per trade here because the stops are tight (median fee 13–19% of the risk for strategies 1 and 3), so tight-stop swing setups need a large edge.
- In the app: nothing new switched on. Swing mode keeps its existing pullback method.

## Forward test addendum 3: "Stuck in a box" (1-hour), registered 2026-12-07 18:21 UTC
- File: data/forward/addendum_3_box.json. Runs to 2027-06-07; checked at every UTC hour for BTC, ETH and SOL.
- Signal on the hour that just closed: false break of the prior 24-hour low (high), closing back inside as a strong candle (top/bottom 30% of its range), while the 24-hour range is at or below its 30-day median.
- Trade: enter at the open of the 2nd minute after the hour; stop 0.05% beyond the signal hour's wick; target the other side of the 24-hour range; checked minute by minute; closed after 72 hours. Scored in R, before and after the 0.125% fee.
- The live code was replayed over Oct–Dec before registering: 34 trades, 41.2% won, +0.45R before / +0.24R after fees, matching the backtest.
- Pass rule: lower end of the 95% CI of average R after fees above 0 at the end date.

## Video 10: Polymarket BTC up/down: 4-hour context, Fibonacci 61.8–78.6% zone, 15-minute execution
What the video says:
- [VIDEO 10] On Polymarket's BTC up/down markets, buy "undervalued" shares in likely reversal conditions (e.g. 30¢ → $1 = ~3x, 5¢ → 20x). Needs time, so it's aimed at the 4-hour or daily markets rather than 15-minute ones.
- [VIDEO 10] Three timeframes: 4-hour = context/map (trend or retracement); daily = the prediction window; 15-minute = execution (look for a liquidity sweep, a fair value gap and a break of structure).
- [VIDEO 10] Fibonacci on the last big move (start to tip): longs belong between the 61.8% and 78.6% retracement ("fairest value"). A bounce is expected there; closes beyond 78.6% → expect another hard move against the original trend.
- [VIDEO 10] FVGs are usually filled about halfway (50%); price is drawn to unfilled gaps and old resistance turned support.
- [VIDEO 10] When price dumps hard, most people buy "down" shares, so "up" shares get cheap; buy those at the expected reversal level.
- [VIDEO 10] Claims: $50 → $200,000+ in about 12 months; "no way you won't make money" once you can spot sweeps, FVGs and breaks of structure. Large part is promotion for a prop firm (one-step challenge, $37–$363) plus a paid private group with Polymarket "arbitrage bots" and signals.

What our data says (4-hour candles built from 1-minute data; Apr–Sep found / Oct–Dec checked; rules fixed before testing) [ADDED]:
- Rules: a swing high/low = the extreme of the 6 candles on each side (known only 6 candles = 24 h later). Leg = swing low → swing high (or high → low) of at least 5%. After it's confirmed: the first 4-hour close inside the 61.8–78.6% retracement = "golden zone" (trade the original direction); the first close beyond 78.6% = "broke 78.6" (trade the other way).
- Golden zone: 81 / 25 signals. Next day right 46.9% / 64.0% (neither significant; opposite directions). Next 3 days right 54.3% / 64.0%, average −0.04% / +1.2%. Reached the 38.2% level before the leg's start was taken out 56.6% / 56.0% of the time (small samples; not significant).
- Broke 78.6 (expect another dump): next day right 43.8% / 38.9%; 3 days 35.9% / 55.6%. Not supported; if anything price more often came back.
- Read: few signals (about 100 legs in 8 months across 3 coins), results inconsistent between periods. The golden zone's ~56% bounce rate is a weak maybe, not proven.
- "Undervalued shares": a 5¢ or 30¢ price is the market's probability; it only pays if the real chance is higher than the price plus fees. Showing only winning flips makes any strategy look good.
- Caution: prop-firm and private-group promotion (affiliate). "Arbitrage bots" sold in a paid group are not evidence of an edge.
- In the app: nothing switched on. Fibonacci levels aren't part of the 15-minute calls; swing mode keeps its existing method.

## Official 15-minute call changed to "Swing fade" (2026-12-07, user request: day context + key swings + best moments)
- Tested at slot starts (enter at the 2nd minute, 15-minute hold), Apr–Sep / Oct–Dec:
  - fade the last 15 min, every slot: 51.9% / 52.7%;
  - key-swing slots only (30-min move ≥ 2 sd): 53.7% / 52.5%, about 6% of slots;
  - with the 24-h trend 49.5% / 54.7%, against it 55.5% / 51.4%; with today's move 49.6% / 54.0%, against 55.1% / 52.6%. The day's trend flips, so it's shown as context only;
  - stronger swings (≥ 3 sd) 52.4% / 50.4%, no better;
  - combined (key-swing fade when stretched, else fade last 15 min): 51.9% / 52.7%.
- Previous official call (per-coin method competition): ~50.7% over 2,400+ logged calls.
- Now: method "Swing fade" is fixed for BTC, ETH and SOL (no switching); the other methods are still scored for comparison. Cards show a "Key swing moment" badge and a day-context line (today since midnight ET, last 24 h).
- Check on recorded Dec 1–7 candles: 51.7% over 1,921 slots; key-swing slots 11% of slots, 58.8% right.
- The forward test notes the change time (data/forward/notes.json).

## Volume spikes through the day (2026-12-07), Apr–Sep found / Oct–Dec checked
- Spike = a minute whose dollar volume is ≥ 3× the median of the previous 60 minutes. About 600 per day across the 3 coins (~200 per coin), so they're common at this threshold.
- When: most in the 8–10 AM ET window (9 AM hour: 40.6 / 42.7 per day across coins vs ~17–20 in the 11 AM–2 PM hours). The hour profile repeats (correlation 0.93). Spikes are slightly more common at slot starts (8.1% / 8.2% of spikes vs 6.7% if random).
- Buy vs sell: 47.7% / 46.9% of spike minutes close up (spikes lean to selling minutes). The share by hour does NOT repeat (correlation −0.3), so there's no reliable "buyers' hour".
- Overbought/oversold (30-min move ≥ +2 sd / ≤ −2 sd): a minute is a spike 30.5% / 25.3% of the time when overbought and 30.6% / 32.5% when oversold, vs 13.3% / 12.5% normally. Spikes come with stretched prices.
- Does a spike at a stretched price mark the turn? Next 15 min turned back: overbought + spike 51.7% / 57.0% vs no spike 52.0% / 54.8%; oversold + spike 58.5% / 55.8% vs no spike 56.9% / 51.3%. Mixed; average move about −5 to +3 bps. The spike doesn't reliably add to the stretched-move turn signal.
- Dashboard: the volume panel shows spikes today vs typical by this time, spikes this hour vs typical, and the latest spikes with size, direction and an overbought/oversold tag.

## Video 11: Starting over with $1,000: swing trading, trend + volume, sizing and cutting losers
What the video says (a 22-year stock trader; daily charts):
- [VIDEO 11] Swing trade, don't day trade: 30–60 minutes a day on daily charts. Judge results in percent, not dollars; the same process scales with the account.
- [VIDEO 11] Chart: 25/50/100/200-day moving averages, a trend indicator (his own) and volume vs its 30-day average. Trade in the trend indicator's "sweet spot" (the trend turning from oversold through the middle); start trades early in a move ("the runway"), don't chase moves that already ran.
- [VIDEO 11] Volume = fuel: a move needs volume behind it; watch volume come back toward its average for a turn. Watch engulfing candles and long wicks (reversals within the day).
- [VIDEO 11] Pick stocks with beta about 1.5–1.75: enough movement to profit, not 3x-levered chaos. Keep a short watchlist (5 names) and learn how they behave. Stay out over earnings.
- [VIDEO 11] Risk: no more than 20% of the account in one trade (5 positions). Stop: 3–5% trailing (or none on slow daily swings). Expect to lose 30–40% of trades; cut losers early when the trend turns; let winners run (example: planned 5–8%, made ~27%).
- [VIDEO 11] Second half promotes a Patreon community and a paid course.

How it maps to our coins [ADDED]:
- Sizing: 20% per trade on $10,000 = $2,000. BTC, ETH and SOL move together ~72% of slots, so three same-way calls behave like one position.
- Losing 30–40% of trades is normal; our best-tested calls are right ~52–53%, so long losing streaks are expected.
- "Follow the trend / volume confirms" doesn't hold on our coins at 15 minutes to 1 week (trend following lost; volume predicts size, not direction). Beta and earnings rules are for stocks.

Backtest: key-swing calls with a trailing stop (rules fixed before running; Apr–Sep pick, Oct–Dec check) [ADDED]:
- Trades: the app's key-swing calls: a slot opens after a 30-minute move ≥ 2 sd (of 30-min moves at slot starts over the prior 7 days); fade it, entering at the 2nd minute's open. 2,618 trades (Apr–Sep) / 1,086 (Oct–Dec).
- Exits: trailing stop 0.25%, 0.5%, 1%, 3% or none; maximum hold 15 min, 1 h or 4 h. Checked minute by minute; a minute's low (high) is checked against the stop before its high (low) can raise the trail. Fee 0.125% per round trip (0.04% limit-order what-if).
- Result: no setup made money after 0.125% fees in either period. Best on Apr–Sep: 4-hour hold, no stop, +4.8 bps gross / −7.7 bps net per trade; on Oct–Dec the same setup made +8.2 gross / −4.3 net.
- Trailing stops did cap the losers (0.25% trail: average loss −15.5 bps vs −33 bps with no stop at 15 min), but they also cut the winners and the win rate fell to ~37–44%, so the gross edge stayed near zero (−0.9 to +3.3 bps).
- At the 0.04% limit-order fee the 4-hour, no-stop version came out +0.8 / +4.2 bps per trade: small, and only if limit orders reliably fill.
- Conclusion: capping losses doesn't turn the key-swing calls profitable after fees; the small edge is in direction, not in the shape of the wins and losses. The 4-hour hold had the largest gross move and is the only one worth watching.

## Key moments are now the priority calls (2026-12-07)
- Key moment = a 15-minute slot that opens right after a 30-minute move ≥ 2 sd of 30-min moves at slot starts over the previous 7 days; call = fade that move. About 6% of slots in Apr–Sep (~17 a day across the 3 coins).
- Cards: "KEY MOMENT ▲ LONG / ▼ SHORT" only at those slots; otherwise "No key moment: skip" with the routine lean shown small. Each card also shows key moments over the last 7 days and how often they were right.
- Official call log, method and forward-test "App official call" still cover every slot (the lean), so nothing breaks; the key-moment record is separate.
- Forward test addendum 4 (registered 2026-12-07 20:23 UTC, to 2027-03-07): key moments only, scored per trade at 15-minute and 4-hour holds at 0 / 4 / 12.5 bps fees. Replay of the live code over Oct 8 – Dec 6: 15 min 52.6% right, +2.1 bps; 4 h 55.3% right, +7.2 bps before fees.
- Profit check (backtest): 15-minute hold loses after 0.125% fees (−12.5 / −10.5 bps); 4-hour hold −7.7 / −4.3 bps after 0.125%, +0.8 / +4.2 at a 0.04% limit-order fee. Only the 4-hour hold with limit orders has a chance of being profitable.
- Phone alerts (if NTFY_TOPIC is set): by default only alerts, setups and key moments; NTFY_MODE=calls also sends every slot.

## The app is for prediction markets (15-minute BTC/ETH/SOL up/down windows), not trades (2026-12-07)
- Up/down windows settle on direction only: UP if the price at the end of the window is above the price at its start. Move size and per-trade bps fees don't matter; what matters is the hit rate vs the contract price plus the platform fee.
- Scored that way (call made from data before the window opens; start = open of the window's first minute, end = close of its last minute), Apr–Sep / Oct–Dec:
  - key moments (fade a 30-min move ≥ 2 sd): 55.25% (95% CI 53.3–57.2, 2,608 calls) / 54.99% (52.0–58.0, 1,082 calls), about 14–16 a day across the 3 coins;
  - stronger key moments (≥ 2.5 sd): 54.3% / 55.9%; not better;
  - routine slots (fade last 15 min): 52.0% / 51.2%.
- Kalshi fees (checked Dec 2026): taker = round up(0.07 × contracts × P × (1−P)), 1.75¢ per contract at 50¢; resting (maker) orders pay nothing unless the series charges 0.0175 × P × (1−P). Polymarket introduced its own fee formula on 2026-03-30; it varies by category.
- Break-even: buy price p must satisfy p + 0.07·p(1−p) ≤ hit rate. Key moments (55%): worth up to ~53¢ with the taker fee, 55¢ with no fee; at 50¢ about +3.3¢ expected per contract (~6% of the cost). Routine slots (51–52%): about break-even at 50¢ after the fee, so skip.
- Unknown: the actual contract price at the start of a key-moment window. If the market already prices the bounce (e.g. UP at 55¢+), the edge is gone. Checking needs Kalshi's own price history.
- Cards now: "KEY MOMENT · ▲ UP / ▼ DOWN" with "worth buying up to X¢"; otherwise "No key moment: skip". The trading-style expected-move/fee line was removed from the cards.

## Real Kalshi prices test (2026-12-07): see data/kalshi/RESULTS.md
- Key moments on Kalshi's own results: right 53.3% / 53.1% (not 55%); our side cost ~51–52¢ a minute into the window.
- After the taker fee: +0.87¢ / −0.40¢ per contract (CIs include 0). No fee: +2.5¢ / +1.2¢. Buying only at ≤ 50¢: +1.0¢ / +2.7¢ (not significant).
- Cards updated: key moments now assume 53% and show "worth buying up to ~51¢" (taker fee) / 53¢ (no fee).

## Daily cap: 5 key-moment calls a day (user rule, 2026-12-07)
- At most 5 key-moment calls per US Eastern day across BTC, ETH and SOL; resets at midnight ET. The first 5 of the day count.
- One call per 15-minute slot: when several coins hit a key moment in the same slot, only the most stretched one (largest |z|) is the call (the coins move together ~72% of the time).
- Cards show "call N of 5 today"; after 5, "Daily limit reached (5/5): skip"; other coins in a taken slot say "Skip: X is this slot's call". No-key cards show the day's count.
- Phone alerts (if set) follow the same cap. The forward test adds a derived "first 5 a day" line (window direction right %) under the key-moments test.

## Macro backdrop and volume (2026-12-08)
- Context (news, Dec 2026): crypto rout on AI/quantum encryption fears (BTC below $42,000 on Dec 5; >$2B of long liquidations in an hour); US lost 6,000 jobs in November with a Fed hike expected Dec 9; US–Iran war since Feb 28, 2026 (oil shock, Strait of Hormuz); Russia–Ukraine war in its fifth year. Reports in 2026 of foreign official sellers (central banks, Gulf states) cutting US Treasury holdings to defend currencies/pay for oil, though other analyses found overall foreign holdings still near records.
- Our data (Apr 16 – Dec 7, daily, BTC/ETH/SOL; volume relative to its 30-day median):
  - volume rises with the size of the day's move (Spearman 0.39), in either direction: down >5% days 2.27x median volume, up >5% days 2.22x, flat days 0.87x. Big down days are NOT heavier than big up days (ratio 1.02, p 0.79).
  - weekends trade about half the weekday volume (0.54x vs 1.08x).
  - Dec 4 (rout + jobs report): BTC −13.7% on 4.8x volume, ETH −10.9% on 3.0x, SOL −15.5% on 3.5x. Dec 5: 2.1–2.9x. Jul 8 (Iran deal "over" comment): BTC/ETH 0.9x, SOL 1.5x, barely a volume event.
- Implication: global/economic shocks show up as volume and volatility bursts (bigger moves, wider swings), not as a steady sell-volume bias. Key-moment calls were less reliable in high-volatility (fear) stretches (~50–53% vs 55–60% in calm).

## Swings: benchmark right, official call wrong (2026-12-08)
- Dashboard: in the official call log, every slot where the market's own call (benchmark) was right and the official call was wrong is marked SWING (amber), showing the benchmark direction; the day's swing count is shown. The log is visible in focus view.
- Swing rate: real official log 49.0% (2,771 calls, Nov 29–Dec 8); the current rule replayed 47.9% (Apr–Sep, 49,654) / 48.5% (Oct–Dec, 17,544).
- What came before swings (minutes before the slot; Apr–Sep replay / Oct–Dec replay / real log):
  - Fair value = 15-minute VWAP. Calls pointing AWAY from fair value (e.g. LONG while price is already above VWAP) were swings 50.0% / 51.7% / 52.1%; calls pointing back TOWARD fair value 47.4% / 47.7% / 45.8% (p 1.7e-6 / 9.4e-6 / 0.0012). The old official logic made 51% of its calls away from fair value; the current rule ~20%.
  - Volume: 2–4x normal → fewer swings (46.1% / 47.5% / 46.6%); under 0.5x → more (48.8% / 49.7% / 51.0%).
  - Unfilled 1-minute fair value gap on the call's side → more swings (49.1% / 50.8% / 52.1%); gap against the call → fewer (47.5% / 48.0% / 45.5%).
  - Key moments (|z| ≥ 2) → fewer swings (44.3% / 44.9% / 48.3%).
  - Best mix (toward fair value, no gap on the call's side, volume ≥ 1x; ~27–38% of calls): swings 46.9% / 46.9% / 42.8%.
- Kalshi check (settled on Kalshi's own result, 4,877 matched windows): the fair-value pattern did NOT carry over. Key moments toward fair value were right 53.2% vs 54.4% away; routine windows 49.8% toward vs 54.6% away (284 calls; not significant). The pattern is real on exchange prices but unproven for prediction-market settlement, so it isn't used to skip calls.

## Are Kalshi 15-minute prices fair? (2026-12-08; all minute 2–14 prices in 5,124 windows, both sides)
| Price band | Avg price | Won | Per contract after taker fee |
|---|---|---|---|
| ≤5¢ | 1.6¢ | 1.2% | −0.49¢ |
| 5–10¢ | 7.5¢ | 6.4% | −1.63¢ |
| 10–20¢ | 15.5¢ | 14.3% | −2.05¢ |
| 20–35¢ | 28.1¢ | 27.3% | −2.18¢ |
| 35–50¢ | 43.0¢ | 42.9% | −1.90¢ |
| 50–65¢ | 58.0¢ | 56.4% | −3.31¢ |
| 65–80¢ | 72.9¢ | 72.1% | −2.22¢ |
| 80–90¢ | 85.5¢ | 84.9% | −1.47¢ |
| 90–95¢ | 92.8¢ | 92.9% | −0.36¢ |
| 95–100¢ | 98.4¢ | 98.4% | −0.08¢ |
- Prices are close to fair at every level; cheap contracts win slightly less often than their price implies (a mild longshot bias). Buying at the ask at any price lost money after the taker fee. "Undervalued 5¢ shares" (Videos 7 and 10) are not undervalued on average.
- Kalshi notes weekly scheduled maintenance 3–5 AM ET with trading paused; key moments in that window can't be traded.

## The user bets on Coinbase Predictions (2026-12-08)
- Coinbase's prediction markets are Kalshi's markets (same contracts, prices and settlement), routed through Coinbase Financial Markets. All Kalshi tests here apply directly.
- Cost: Coinbase adds its own broker markup on top of Kalshi's fee; no published schedule, so the order preview shows the total. The break-even price for a ~53% call is therefore below the ~51¢ worked out for Kalshi's fee alone. Cards now say "worth buying only up to ~51¢ including all fees" and point to the order preview.
- Reviews list no API or historical-data access for Coinbase predictions; consistent with the public product list showing no prediction products.

## Calm + busy tag: tested and dropped (2026-12-08)
- Kalshi key-moment results, 6-hour volatility measure (7-day vs 75-day) and volume ≥ 2× normal.
- Among windows the page can label: "calm + busy" right 53.2% (Apr–Sep) / 57.3% (Oct–Dec); the rest right 55.4% / 59.2%.
- The earlier "rest ≈ 49%" figure came from windows with no volatility data, not from "Weaker" ones.
- Fear-market key moments: 60.5% (n=76) / 64.6% (n=82). Too few to rely on, but they are not worse.
- Selling pressure in "Weaker" moments was not higher. Share of volume on falling minutes: 50% (Apr–Sep), 47% (Oct–Dec), against 50% / 54% for "Best".
- In Oct–Dec, Weaker moments followed rises more often than drops (43% drops). Moves were bigger: 1.84% over 30 minutes vs 1.66%.
- Result: tag removed from the card.

## Buying key moments later in the window: tested on Kalshi prices (2026-12-08)
- Idea: since the low/high after a key-moment spike usually comes 20+ minutes in, wait and buy later at a better price.
- Data: 3,649 key-moment windows; taker fee included.
- Buying our side at minute 1: right 53.3% / 53.1%, paid 50.8c / 51.8c, +0.87c / -0.40c per contract (Apr–Sep / Oct–Dec).
- Waiting makes it worse. At minute 5: paid 52.4c / 54.4c, -0.40c / -2.65c. At minute 10: -1.84c / -2.17c.
- Buying only after price kept moving the spike's way makes contracts cheaper, but the hit rate falls about as fast as the price. The window settles against its opening price, so the bounce has to get all the way back above it.
- Minute 2 after a further move: +2.40c ±2.7 / +3.69c ±4.3. That is within noise and one of 13 variants tried.
- Verdict: Kalshi prices the in-window move accurately. Earliest is best; no in-window entry beat minute 1.

## Swings: when the official call misses (2026-12-08)
- Swing = the benchmark (the market's actual direction) was right and the official call was wrong. Data: official calls rebuilt Apr–Dec, 70,354 slots.
- About 48% of official calls are swings: a median 135 (Apr–Sep) / 140 (Oct–Dec) a day across 3 coins. Single days ranged 36–61%.
- Fewer swings:
  - key moments: 45.0% / 45.2%, vs 48.1% / 48.9% for routine calls;
  - bigger 30-min moves: |z| > 3 gives 45%, |z| < 0.5 gives 49%;
  - price near its 24-hour high (46.4% / 45.7%) or low (45.3% / 48.1%);
  - price more than 0.3% off the 15-min VWAP (43.5–47%).
- Time of day: small effects only. Noon–6 PM ET runs 46.5–48%; 6–9 AM and 6 PM–midnight in Oct–Dec run 50%.
- Volume before the slot: weak (46–49%).
- Volume DURING the window: the strongest link. More than 4× normal gives 56% swings; under 1× gives 45%. Surging volume means the move continues, and the fade misses. It is only known afterwards; the S+60 flow log may show it early.
- Swings do not cluster. After a swing, the next slot (same coin) is a swing 46.3% / 47.6% of the time, vs 49.4% / 49.7% after a hit.
- Page: the call log now shows swings today as X of N official calls, per coin and by 3-hour block, plus a Swings column in the 14-day table.

## Strategy D added to the card (2026-12-08)
- Rule: bet every key moment with no daily limit and no one-per-slot limit, but only when the price is at an extreme:
  - bottom or top 10% of its 24-hour range, or
  - more than 0.3% from its 15-min VWAP.
- Buy only up to 51¢. The call direction is the same fade as the key moment.
- Backtest on Kalshi prices, minute-1 ask, taker fee:
  - Apr–Sep: 672 bets, +2.17¢/bet, +$14.57 at 1 contract;
  - Oct–Dec: 264 bets, +4.23¢/bet, +$11.15.
  - Both 95% ranges include a loss.
  - The 5-a-day version of the same filter flipped to −$7.39 in Oct–Dec.
- The card shows a "Strategy D" line on key moments, including ones the main rule skips because of the daily limit or another coin taking the slot.

## Swing risk: can a swing be seen coming? (2026-12-08)
- Data: Coinbase 1-minute candles only. Trained on Apr–Sep, tested on Oct–Dec (19,525 slots).
- Before the window opens, nothing predicts a swing. The tested features were stretch, key moment, 24-hour extreme, VWAP gap, prior volume and hour. Result: AUC 0.514, where 0.5 means no skill.
- From minute 1, the move so far relative to the call predicts it:
  - minute 1: AUC 0.630; calls given 65%+ risk swung 70.5%;
  - minute 3: AUC 0.719; 65%+ risk swung 76.0%; under 35% risk swung 24.1%.
- Volume in the first minutes adds almost nothing once the move is known.
- Caveat: the market price moves with this too. The first-minute move did not beat the Kalshi minute-1 price, so this is a warning, not an extra edge.
- Live use: the card shows "Swing risk" from minute 1 and says "don't chase" at 55%+.
- Forward-test addendum 6 scores the frozen formula on every official call after registration. Success rule: the Brier improvement over a flat 48% guess must have a 95% lower bound above 0, resampling by day.

## Combined backtest of all rules, Coinbase window direction (2026-12-08)
- Data: Apr–Sep / Oct–Dec, with day-bootstrap 95% ranges. Coinbase direction runs about 2 points above Kalshi settlement for key moments.
- Every official call: 52.1% / 51.3%. All key moments: 55.0% / 54.8%.
- Main rule, first 5 key moments a day: 56.9% / 58.0%. First 8 a day: 56.7% / 59.1%.
- Key moments ranked 6th or later in the day: 54.0% / 52.3%. Earlier key moments do better in both periods.
- Strategy D: 56.4% / 54.6%, no better than the main rule in Oct–Dec.
- After a spike up vs after a drop: 51.7% vs 58.5% in Apr–Sep, flipped to 56.3% vs 53.7% in Oct–Dec. Unstable.
- Fear-market key moments (6-hour vol ratio ≥ 1.5): 65.6% (n=64) / 70.9% (n=127). Kalshi showed 60.5% / 64.6%.
  - Both data sets and both periods agree, but the samples are small.
  - The 90-day definition gave 46.9% in Apr–Sep, so the result depends on the definition.
- |z| ≥ 3: 54.9% / 54.9%, no gain. Noon–6 PM ET: 56.2% / 64.4%, inconsistent.
- Minute-3 confirmation (price already moving with the call): 73–75%. The contract price at minute 3 already reflects this, so it gives no edge.

## Call-log labels vs an always-UP benchmark (2026-12-08)
- Labels:
  - Freeze: official UP and the market went up (both right).
  - Jump: official DOWN and the market went down (official right, benchmark wrong).
  - Swing: official DOWN and the market went up (benchmark right, official wrong).
  - Both wrong: official UP and the market went down.
- This replaces the earlier meaning of "swing", which counted every official miss.
- Backtest shares (Apr–Sep / Oct–Dec): Freeze 26.0 / 25.6%, Jump 26.1 / 25.7%, Swing 23.9 / 23.1%, Both wrong 24.0 / 25.6%. Per day across 3 coins: about 74 Freeze, 74 Jump, 66 Swing, 68–72 Both wrong.
- Trend 1, consistent in both periods: after a 24-hour rise of more than 1%, Jump goes up to 28.5 / 29.0%. Official DOWN calls were right 53.3 / 55.8%, UP calls only 50.7 / 47.8%.
- Trend 2: after a 24-hour drop of more than 1%, Freeze goes up to 27.8 / 27.1%.
- Key moments: Freeze 28.5 / 30.4%. In Oct–Dec, Swing fell to 18.9%.
- Time of day, volume before the slot and weekday vs weekend: small or inconsistent differences.
- Recorded for future learning: the forward test rebuilds data/learning/call_log_labels.json every slot, with counts by day, 3-hour ET block, 24-hour trend and coin.

## Forward-test addendum 7, bet journal, Kalshi capture off (2026-12-08)
- Addendum 7: key moments in fear markets.
  - Fear = the 6-hour volatility ratio, 7-day vs 75-day, is at least 1.5.
  - Success: the 95% Wilson lower bound is above 55.75% (break-even plus the Coinbase-vs-settlement gap).
- Bet journal on the page: stored only in the browser. It records the real all-in cost per contract and compares the hit rate with the price paid.
- Kalshi quotes switched off in the S+60 log because of Kalshi's Developer Agreement.
  - 15 rows had been captured. Their Kalshi fields were stripped from the current file; older commits still hold them.
  - The forward test strips any Kalshi fields from S+60 files until the listener hands over to the new code.

## 24-hour trend x key moments: "UP on a down day" (2026-12-08)
- Key moments, "skip UP calls after a 24-hour rise": flips between periods. In Oct–Dec the skipped calls were 75% right (n=12). Not usable.
- UP call on a down day (key moment calls UP, coin down more than 1% over 24 hours), Coinbase direction:
  - all key moments: 59.5% (n=689) / 55.2% (n=467);
  - first 5 a day: 61.2% (n=188) / 61.5% (n=91);
  - for comparison, the first 5 a day overall: 56.9% / 58.0%.
- This was the best of 6 slices tested, so it is likely somewhat overstated.
- Now forward-test addendum 8. It must clear a 55.75% lower 95% bound. The card shows an "UP on a down day" tag.

## Backtest of the new findings combined (2026-12-08)
- Method: Coinbase window direction, Apr–Sep / Oct–Dec. EV per contract assumes a 2-point settlement gap, a 52¢ price and Kalshi's taker fee.
- Current rule, first 5 a day: 56.9% / 58.0%, +1.1¢ / +2.3¢ per contract; above 55.75% in 5 of 9 months.
- UP on a down day, all key moments: 59.5% / 55.2%, +3.8¢ / −0.5¢; 7/9 months.
- Fear-market key moments: 62.1% (n=66) / 69.0% (n=142), +6.4¢ / +13.3¢; 3/4 months.
- UP on a down day OR fear market: 59.8% / 56.9%, +4.1¢ / +1.1¢, about 4–9 bets a day; 8/9 months.
- First 5 a day, UP on a down day only: 61.2% / 61.5%, +5.4¢ / +5.8¢, about 1.1–1.4 bets a day; 7/9 months.
- Key moments that are NEITHER: 53.1% / 52.8%, −2.6¢ / −2.9¢ per contract; 3/9 months. They lose money after fees.
- Caveat: "UP on a down day" was found in this same data. Treat it as a hypothesis until forward-test addenda 7 and 8 confirm it.

## Four key-moment groups and cautious price limits (2026-12-08)
- Groups (each key moment in exactly one), Coinbase direction, all key moments, Apr–Sep / Oct–Dec:
  - A and F: n=6 / 71.9% (n=64);
  - A only: 59.6% (n=683) / 52.6% (n=403);
  - F only: 63.3% (n=60) / 66.7% (n=78);
  - neither: 53.1% (n=1901) / 52.8% (n=564).
- A's strong Oct–Dec result came mostly from its overlap with fear markets. On its own it was 52.6% in Oct–Dec.
- Cautious hit rate (lower 95% day-bootstrap bound, minus 2 points, worse period): 45–49% for every group except A and F (59%, one period only).
- A fixed cautious price limit was rejected. A contract that is cheap at minute 1 is cheap because the market expects it to lose: Kalshi contracts at 50¢ or less won 41–44%.
- The 51¢ limit stays. The card shows the group with its backtest rates. Forward-test addendum 9 logs all four groups, descriptive only.

## Rule 5 forward test (addendum 10) and card line (2026-12-08)
- Rule 5: within the first 5 key moments of the ET day, bet only if A (UP on a down day) or F (fear market); skip "neither".
- Decision order, frozen:
  1. Keep one coin per slot, the one with the largest |z|.
  2. Rank the slots within the day and keep ranks 1–5. A slot counts toward the five even if it is later skipped.
  3. Apply A or F.
- Benchmark: each day, the same number of calls drawn at random from that day's first-5 calls, with a seed set by the date.
- Success rule: below 200 Rule 5 calls the result is inconclusive. Otherwise it needs both a paired whole-day lower 95% bound above 0 for the accuracy gain and a lower bound above 0 for modeled net per bet (52¢ price, Kalshi fee, 2-point settlement adjustment).
- Card: a "Rule 5: BET / SKIP" line on key moments within the day's first 5. It is a candidate only; the official call is unchanged.
- Source of the test design: an outside Rule 5 assessment. Its minute-10 "last five minutes" forecast was not adopted, because bets pay on the whole window.

## Rule 5 vs same-count random picks, and candidate improvements (2026-12-08)
- Method: rows need fear data, so Apr–Sep has n=177. Paired whole-day bootstrap.
- Rule 5 vs the same number of random first-5 calls:
  - Apr–Sep: 59.9% vs 57.6%, gain +2.3 pts (95% −3.4 to +8.8);
  - Oct–Dec: 64.2% vs 58.5%, gain +5.7 pts (95% −4.3 to +15.0).
  - Neither gain is proven. Random first-5 picks were already 57.6–58.5% right, so most of the accuracy comes from the cap.
- First 8 a day, skip neither: 61.0% (n=236) / 63.8% (n=149). Modeled net +5.3¢ / +8.0¢; net lower bound about 0. Promising.
- No daily cap: Oct–Dec falls to 57.7%. Counting only eligible calls toward the 5: 59.7% / 61.6%, slightly worse.
- Fear cut-off 1.3–1.7: every value gave 60–64% in both periods. Robust; keep 1.5.
- Down-day cut-off: 1% is fine; larger cut-offs flip between periods.
- Splits by coin, and DOWN calls inside Rule 5: noise or too few calls.

## Logic update: Rule 5 in alerts, cap-8 variant, refreshed documents (2026-12-08)
- Phone alerts: each of the first 5 key moments is labeled.
  - "Rule 5: BET" (urgent, with price limit) for A or F.
  - "Rule 5: SKIP" (quiet, priority 3) for neither.
  - "check card" if the group data is missing.
- Forward-test addendum 11: Rule 5 with a cap of 8 a day, same design and success rule as addendum 10. Switch caps only if 11 beats 10 on fresh data.
- docs/Coin-n-Me-Model-Logic.docx (updated logic) and docs/Coin-n-Me-Backtest-New-Findings.docx (backtest report) are stored in the repo.

## Audit fixes: price basis, calendar, profit test (2026-12-08)
- Price limit is now defined as 51¢ ALL-IN per contract, the total on Coinbase's order preview.
  - Earlier code computed 51¢ as the ask before fees (about 52.75¢ all-in) while saying "including all fees".
  - The card and alerts are updated.
- Rule 5 backtest restated on one all-in basis:
  - 283 calls over 223 calendar days (1.27 a day), 174 wins (61.5%);
  - +8.48¢ per call at 51¢ all-in (+$24.01 total); +7.48¢ at 52¢ all-in (+$21.18);
  - worst drawdown $3.77 / $3.86.
  - The 13 days missing from the earlier 210-day count had no key moment, mostly Saturdays.
- Forward-test addendum 12 is the main Rule 5 profit test.
  - Paper fills at 51¢ all-in: net = win − 0.02 − 0.51.
  - Checks at 100, 200 and 300 calls, with a one-sided 98.33% upper-bound stop flag.
  - Final verdict on Dec 8, 2027: one-sided 95% lower bound above 0, otherwise inconclusive.
  - It reports the gain over expected wins (k × the day's first-5 accuracy). Addendum 10 is unchanged.
- The "stop rule never triggered falsely" claim is retracted: 9 overlapping replays cannot estimate a false-stop rate.
- Alert log: data/forward/alert_log.csv records each key-moment alert's Rule 5 verdict and send status. No message text or topic is stored.

## Old vs new logic, same days and basis (2026-12-08)
- Basis: Apr 30–Dec 8, 223 calendar days, Coinbase direction minus 2 points, fixed all-in cost.
- Every official call: 51.7%, −1.26¢/bet at 51¢ all-in. Break-even all-in 49.7¢.
- All key moments: 55.5%, +2.49¢/bet, +$82.81 total. Break-even 53.5¢.
- OLD, first 5 a day: 57.2% (923 bets), +4.20¢/bet, +$38.81 total, worst drawdown $5.21. Break-even 55.2¢.
- NEW, Rule 5: 61.5% (283 bets), +8.48¢/bet, +$24.01 total, worst drawdown $3.77. Break-even 59.5¢.
- The 640 calls Rule 5 drops: 55.3% right, +2.31¢/bet at 51¢ all-in. Break-even 53.3¢.
- New minus old total: −$14.80 (95% −$38.70 to +$9.56).
- So Rule 5 makes less money only if fills really happen at 51¢ all-in. It doubles the edge per bet and survives about 4¢ more of price or markup.
- On Kalshi, minute-1 asks averaged 50.8–51.8¢; with the fee that is about 52.6–53.6¢ all-in before Coinbase's markup. That is roughly where the dropped calls stop paying.

## Equation review applied (2026-12-08)
- Rank effect (C4) withdrawn.
  - Busy days (reached rank 6): ranks 1–5 were 55.2% / 52.0%, ranks 6–8 were 55.4% / 62.4%.
  - Quiet days (≤ 5 key slots): 61.5% (n=174) / 68.4% (n=98). Busy days: 52–55%.
  - Rule 5 was 73.2% on quiet days (n=82) and 56.7% on busy days (n=201).
  - Whether a day is quiet is only known at its end. It needs a decision-time proxy, registered prospectively.
- Day-boundary sensitivity: counting the day from UTC midnight gives Rule 5 58.4% (n=286) vs 61.5% (n=283) from ET midnight, with 205 calls overlapping. ET stays frozen.
- Contiguous block bootstrap (1, 7, 14 and 28 days): hit rate 56–67%. Modeled net at 51¢ all-in with a 2-point haircut has a lower bound of +3.0¢ to +4.5¢ (in-sample).
- Dropping any single fear episode leaves Rule 5 at 60.4–62.2%.
- Shadow rule with A measured on the 24h move before the trigger (r_pre = O(S−30)/O(S−1440) − 1): 59.8% (n=204) vs Rule 5 61.5%. The 79 calls only Rule 5 takes were 65.8%. Logged as forward-test addendum 13, descriptive.
- C3, non-key calls only: 51.5% (n=59,395).
- C5/C11: "neither" across all one-per-slot key moments is 53.8% (n=1,158). The first-5 calls Rule 5 drops are 55.2% (n=639).
- C9, exact Rule 5 union on Oct–Dec: 68/106 = 64.2%.
- Flat key-moment windows: 13 of 3,336, dropped from scoring.
- Bet journal now records placed vs skipped signals (skipped for price, missed, other). It reports the price gate's pass rate and how the skipped-for-price calls turned out. P&L counts placed bets only.

## Quiet-day effect is mostly outcome leakage; first-of-day key moments (2026-12-08)
- Hit rate by key moments AFTER the call:
  - none for the rest of the ET day: 71.5% / 68.3%; 6 or more: 51.9% / 51.7%;
  - none in the next 2 hours: 72.0% / 73.4%; 4 or more: 43.6% / 43.2%.
- Mechanism: fades that win are followed by fewer key moments (1.53 in the next 2h) than fades that lose (2.17). A "quiet day" is partly the result of the call, so the quiet-day effect (Rule 5 73% vs 57%) cannot be used. C4's replacement hypothesis is withdrawn too.
- Decision-time proxies tested: key moments in the previous 24h, previous 6h, and yesterday. No clean gradient; none reproduces the hindsight effect.
- Usable and consistent: the first key moment of the ET day was 61.2% (n=147) / 60.3% (n=63), vs 55.8% / 55.0% for all key moments.
- Inside Rule 5, first-of-day and isolated calls do NOT help (54.8%, 57.1%).
- First-of-day calls that are not Rule 5 calls: 65.2% (n=112) / 58.3% (n=36).
- Rule 5 + first-of-day add-on: 62.2% (431 bets; 61.9% / 62.7%), +9.18¢/bet at 51¢ all-in with a 2-point haircut, vs Rule 5 +8.48¢ (283 bets).
- The add-on was found after looking at this data. It is a candidate for prospective registration only.
- Registered 2026-12-08 as forward-test addendum 14 (descriptive). It counts as worth adding only if the add-on's own lower 95% bound of modeled net is above 0 with at least 100 calls, by Dec 8, 2027.

## Recorder stall and fix (2026-12-08)
- The cloud recorder stopped saving at 18:45 ET. Its GitHub run stayed "in progress" for about 3 hours without pushing.
- Likely cause: a data file was edited outside the recorder (Kalshi fields stripped from the S+60 file). The recorder's own unsaved changes then hit a conflict in its pull with autostash, which left the file unresolved (UU), and every later push failed.
- Fix 1: run_loop.sh now repairs any half-done sync before saving. It keeps the recorder's version of conflicting files, retries with a fetch plus a rebase that prefers its own data, and never blocks on listener writes. Tested on a scratch repo with both conflict types; the recorder's data was kept and pushed both times.
- Fix 2: new workflow watchdog.yml runs every 30 min. If the last recorder save is 40+ min old, it cancels the stuck run, starts a fresh one and sends a phone alert (if NTFY_TOPIC is set).
- Fix 3: the page shows a banner when the forward-test summary is 40+ min old.
- Rule: never edit recorder-written data files from outside the recorder.
- Today's record before the stall (midnight to 18:45 ET): official call 55.7% (210); key moments 2 of 2 (ETH UP 10:00, SOL DOWN 13:15; both would be Rule 5 BET calls); labels Freeze 58, Jump 59, Swing 45, Both wrong 48.

## Why "both wrong" happens (official UP, market down), 2026-12-08
- Data: Apr–Dec, 35,439 official UP calls. Both-wrong rate 48.0% (Apr–Sep) / 49.9% (Oct–Dec).
- About 80% of both-wrong calls were weak UP calls fading a tiny dip (less than 1 normal 15-min move). The other ~18%: the drop kept going.
- Confidence tiers (size of the move being faded, vs sd of r15 at the previous 672 slot starts):
  - strong (key moment or 2× or more): 55.0% / 54.2%;
  - medium (1–2×): 54.6% / 50.5%;
  - weak (under 1×): 51.3% / 51.2%, a coin flip; 78% of all calls.
- Fewer both-wrong calls when:
  - the drop being faded was bigger: under −3× gives 39.6% / 49.3%;
  - the last hour was falling (42–49%);
  - the other two coins fell too (42.9% / 47.1%);
  - it was a key moment (41.5% / 46.3%).
- Most consistent warning sign: an UP call after a small dip (under 1×) while the last hour was rising +0.3% to +1%. Right only 46.3% (n=2,076) / 47.7% (n=765). The mirror for DOWN calls was not consistent (49.6% / 53.6%).
- Call log now shows: a tier tag on each cell, a "why" line on both-wrong cells, today's both-wrong reasons, and today's accuracy by tier.
- Forward-test addendum 15 (descriptive) tracks the tiers and the flagged setup to Mar 7, 2027.
  - The flagged setup counts as confirmed only if, with 300+ flagged calls, the upper 95% bound of its hit rate is below 50%.
- A test run on Dec 8 alone gave the flagged setup 7/12 right, the opposite of the backtest. Tiny sample.

## $100 starting plan test (Rule 5, 51¢ all-in), 2026-12-08
- Simulations resample the backtest's daily bet counts (~1.27 bets a day). The flaw list rests on them.
- Historical order from $100, with wins cut by 2 points for settlement:
  - 2% per bet: median $219 (5–95%: $187–$258), worst drop 12%;
  - 10% per bet: median $2,047, worst drop 53%.
  - This is in-sample, so it is optimistic.
- 3 months from $100, 10–90% range, with the chance of a 30%+ drop:

| True hit rate | 2% per bet | 5% per bet | 10% per bet |
|---|---|---|---|
| 59.5% (backtest's edge) | $107–$176, 0% | $113–$406, 28% | $101–$1,193, 86% |
| 53% | $85–$133, 3% | $59–$203, 65% | $29–$321, 97% |

- At 2% of $100 (3 contracts), the expected profit is about $10 a month, if the edge is real.
- Losing streaks:
  - 5 losses in a row within 3 months has a 53% chance even if the edge is real;
  - the backtest's longest streak was 6;
  - the worst day was 5 losses (−$7.65 at 3 contracts).
- Flaws found:
  - the edge is unproven;
  - 1% of $100 is 1 contract (51¢), below Coinbase's apparent $1 minimum;
  - 10% and 20% are too risky;
  - there was no rule for when to stop;
  - how often a 51¢ all-in fill is actually available is unknown.
- Changes to the helper:
  - stakes never go below the $1 minimum;
  - the first 30 bets are fixed at 2 contracts;
  - it says pause when the balance is down 25%, or when 50+ bets show no edge;
  - it shows the 3-month ranges;
  - the order ticket uses the same stake rule.

## XRP and HYPE added as watch-only coins (2026-12-08)
- Coinbase products: XRP-USD, and HYPE-USD (Coinbase spot since Feb 5, 2026).
- On the page:
  - live cards, charts, order book and official calls;
  - a "WATCH ONLY" key-moment card;
  - columns in the call log, left out of every total and label count.
- Not part of the key-moment selection, Rule 5, the order ticket, the bet journal or phone alerts. BTC, ETH and SOL are unchanged.
- The recorder saves their 1-minute candles, order book and S+60 flow.
- Forward-test addendum 16 (descriptive, to Mar 7, 2027) scores their official calls and key moments.
- Bar for a later move to betting: 150+ watch key moments per coin, with the lower 95% Wilson bound above 51%.
- No backtest yet: there is no history for them in the repo. Next step is the archive workflow for Apr 30–Dec 8.
- OKX liquidation data still covers BTC, ETH and SOL only.

## XRP and HYPE backtest (Apr 30 – Dec 8, 2026; Coinbase 1-minute data; same key-moment and Rule 5 definitions)
- Data:
  - backfilled by the archive workflow;
  - HYPE has 3.3% of minutes with no trades, filled as unchanged price; the other coins have 0.1%.
- Rule 5 on each coin alone, 51¢ all-in with a 2-point settlement cut:

| Coin | Hit | Calls | Net per bet |
|---|---|---|---|
| BTC | 58.4% | 233 | +5.4¢ |
| ETH | 61.0% | 251 | +8.0¢ |
| SOL | 58.2% | 237 | +5.2¢ |
| XRP | 53.6% | 224 | +0.6¢ (95% CI includes 47%) |
| HYPE | 53.5% | 260 | +0.5¢ (Oct–Dec 50.5%) |

- All key moments: XRP 53.4%, HYPE 54.6%, against 54.6–56.9% for the core three. HYPE fell to 50.3% in Oct–Dec.
- Adding them to the one-per-slot selection makes Rule 5 worse:

| Selection | Hit | Calls | Net per bet |
|---|---|---|---|
| BTC/ETH/SOL | 61.5% | 286 | +8.5¢ |
| + XRP | 59.5% | — | +6.5¢ |
| + HYPE | 57.4% | — | +4.4¢ |
| All five | 56.5% | 331 | +3.5¢ |

  - HYPE wins the most slots because it moves the most, but those wins are weaker.
- Decision: keep XRP and HYPE watch-only. The settlement gap (BRTI vs Coinbase) for XRP and HYPE is unmeasured.

## XRP and HYPE extra signals (user choice 2026-12-08)
- The rule is the same as Rule 5, applied to each coin by itself: that coin's first 5 key moments of the ET day, bet only if A (UP on a down day) or F (fear market).
- These signals are kept separate from Rule 5. The 5-a-day queue and the totals stay BTC/ETH/SOL.
- Price limit: 49¢ all-in. The backtest hit rate is ~53.5%, so 49¢ leaves a 2-point settlement cut plus a 2-point margin.
- What the page and recorder do:
  - "EXTRA SIGNAL" card, with an order ticket on Extra BET;
  - bet journal entries can be XRP or HYPE, with the reason "Extra signal (XRP/HYPE)";
  - phone alert at priority 3, for Extra BET only.
- Forward-test addendum 17 runs to Mar 7, 2027. Each coin's extra signal is kept only if it reaches 150+ calls with the lower 95% Wilson bound above 51%.

## Video: RSI free course (about 48 min), summarized 2026-12-08
Summary in my own words.
- **What RSI is:** a 0–100 momentum gauge, measuring how strong recent candles are compared with earlier ones. It is relative strength, not a price level. It mostly sits between 30 and 70.
- **Overbought (>70) and oversold (<30):** the video warns against using these alone as sell/buy signals. In strong trends RSI can stay overbought or oversold for a long time, and fading it loses money.
- **Divergence** is the video's main beginner strategy:
  - Regular bullish: price makes a lower low, RSI makes a higher low. Signals a reversal up.
  - Regular bearish: price makes a higher high, RSI makes a lower high. Signals a reversal down.
  - Hidden bullish: price makes a higher low, RSI makes a lower low. Signals the uptrend continuing.
  - Hidden bearish: price makes a lower high, RSI makes a higher high. Signals the downtrend continuing.
  - Bullish types compare lows; bearish types compare highs.
  - The video says to combine divergence with other evidence (a chart pattern such as a falling wedge, candlestick patterns, market structure) before trading.
- **Settings:**
  1. OHLC4 source (the average of open, high, low and close) gives a smoother RSI and clearer divergences.
  2. Shorter length (7–9) reacts faster. Length 2 is too jumpy.
  3. Longer length (about 28) suits bigger swings.
  4. 90/10 bands mark "emotional extremes": a warning to be careful and to watch for reversal candles, not a signal by itself.
  5. Bollinger bands on the RSI show the expected range. RSI breaking outside the band means a big move is likely, but the direction is uncertain.
- **Example trade in the video:** bullish divergence plus a falling-wedge breakout. Entry on the breakout candle, stop below the pattern's low, target about 2× the risk.
- **Caution:** these are chart-reading rules shown on hand-picked examples, with no tested win rates. Results from testing them on our 15-minute data follow below.

### RSI ideas tested on our data (BTC/ETH/SOL, Apr 30 – Dec 8, next 15-min window, Coinbase direction; market up 49.5%)
- **Fading overbought/oversold works on our 15-minute horizon,** the opposite of the video's warning, which is about holding through trends.
  - RSI14 on 15-min bars, >70 / <30: 55.2% (n=5,387).
  - RSI7 15-min, >80 / <20: 55.8%.
  - RSI2 at 90/10: 54.5%, but about 69 calls a day.
  - These are routine-strength edges, similar to key moments (55.5%).
- **Best: RSI(7) on 5-min bars, >90 fade DOWN, <10 fade UP.**
  - 62.3% (n=408, 1.8 a day); Apr–Sep 62.3%, Oct–Dec 62.1%.
  - Both sides work: >90 → DOWN 63.4%, <10 → UP 61.3%.
  - By coin: SOL 68.6%, ETH 60.9%, BTC 58.6%.
  - Every month was 56–72%, except December so far (45%, n=11).
  - One call per slot, first 5 a day: 63.5% (n=285).
  - Its windows move about 2× normal (0.38% against 0.18%).
- **Caution: the 90/10 threshold looks like a peak.** 80/20 gives 57.4%, 85/15 59.1%, but 93/7 drops to 54.0% (n=139) and 95/5 to 55.8% (n=52). About 10 RSI variants were tried, so expect lower results live.
- **Overlap with key moments:** 297 of the 408 are also key moments (59.3%). RSI extremes that are not key moments: 70.3% (n=111, small).
- **Divergence (5-min, last 3 hours, simple swing rule):** bullish 50.7%, bearish 51.8%. No edge at this horizon.
  - Key moments with a divergence pointing against the call: 49.5% (n=313); agreeing: 55.6% (n=180). Possibly a skip filter; small samples.
- **RSI outside its own Bollinger band:** the next window moves 26% more (0.225% against 0.179%), as the video says. Fading it gives 54.8%.
- **RSI extreme as a filter on key moments:** no real change (56.2% with, 55.1% without).
- **Next step:** forward-test addendum 18 tracks the 5-min RSI(7) fade at 90/10 and 85/15 until Mar 7, 2027.
  - Confirmed only if 150+ calls with the lower 95% Wilson bound above 53%.
  - Not on the page or in the betting rules.

### RSI(7) review (ChatGPT PDF) checked on the same sample, 2026-12-08
- Archived Kalshi windows (data/kalshi, Apr–Dec) cover key moments plus 1,500 random windows. 295 of the 408 RSI calls are matched.
- **RSI 90/10:**
  - Coinbase direction 59.3%, but Kalshi settlement **52.5%** (95% CI 46.8–58.2).
  - Average minute-1 price 52.4¢, giving −1.4¢ a bet.
  - Buying only at ≤51¢ all-in: 124 bets right 37.1%, −1.0¢.
  - **Not useful for betting.** ChatGPT's 54.3% (different sample) agrees.
- **Why the gap is bigger than 2 points:**
  - The Kalshi strike sits against the fade: median −2.5 bps against the Coinbase open, and −9.5 bps on the windows that flipped.
  - Disagreements are one-sided: 21 Coinbase wins became Kalshi losses, and only 1 the other way.
  - Small Coinbase wins (median 4 bps) get erased.
- **Rule 5 on the same basis** (273 matched):
  - Coinbase 62.3%, Kalshi **56.8%** (50.8–62.5); Apr–Sep 56.5%, Oct–Dec 57.3%.
  - +3.0¢ a bet at the minute-1 price.
  - Buying only at ≤51¢ all-in: 109 bets right 45.9% at an average 38.2¢, **+6.1¢**.
  - The edge holds, but the gap is ~5.5 points, not 2. The helper's q changed from 59.5% to 56.8% (Kelly ~12% at 51¢).
  - 3-month ranges from $100: 2% gives $97–$157; 5% gives $86–$303 (42% chance of a 30%+ drop); 10% gives $60–$693.
- **Key moments overall:** Coinbase 56.0%, Kalshi 53.5%.
- **XRP/HYPE extra signals:** about 53.5% on Coinbase prices. With a ~5-point settlement gap they are likely below break-even. No Kalshi data for those coins.
- **ChatGPT's adaptive thresholds** (7-day percentiles) were worse: Oct–Dec 55.8%. Keep fixed 90/10 only as a forward-test benchmark.
- **Compliance:** data/kalshi (stored Kalshi API data, 11.5 MB) is in the public repo, which goes against the Developer Agreement note. Ask about removing it.

### What price does after RSI overbought/oversold (BTC/ETH/SOL, Apr 30 – Dec 8, Coinbase 1-min; tested 2026-12-08)
- **Small reversals usually, big continuations sometimes.**
  - After the RSI first enters an extreme, price moves back over the next 30 min 55–59% of the time; the typical (median) move back is +4 to +7 bps.
  - The rare continuations are huge: the worst 10% average −114 to −157 bps.
  - So the average move is about zero (−2.7 to +1.1 bps), even though most cases reverse.
- **How long it lasts:**

| Signal | Entries per day | Extreme spell, median (90th pct) | Back to RSI 50, median |
|---|---|---|---|
| 5-min RSI7 90/10 | 3.6 | 5 min (20) | 60 min |
| 5-min RSI14 70/30 | 21.7 | 10 min (35) | 90 min |
| 15-min RSI14 70/30 | 7.7 | 30 min (114) | 270 min |

- **The video's warning is confirmed for persistent extremes.**
  - If 5-min RSI7 has stayed beyond 90/10 for 4+ bars (20+ min), price keeps going: it reverses only 42% in the next 15 min and 38% in the next 60 min (−6 bps).
  - Measured from bars 1–3 of the spell it still reverses 56–58%.
  - In hindsight, spells lasting 3+ bars were followed by a −46 to −51 bps continuation over the hour after entry. This uses information not known at entry, so it is description only.
- **Fade the move against the day's trend, not with it.** An extreme against the 24h trend (e.g. oversold on an up day) reversed better: 62% and +8.9 bps (n=133), against 59% and −0.7 bps with the trend (5-min RSI7). The same direction holds for 15-min RSI14 (+3.1 against vs −3.5 with).
- **The oversold side worked better than the overbought side** for 5-min RSI7 (fade UP 62%, +6.9 bps; fade DOWN 57%, −5.3 bps). Since Oct the 30-min average is negative (−4.9 bps), so this is not stable.
- **"Stabilising" means the trend stops, not the noise.**
  - After an extreme, the 30-min price range shrinks to about 0.6–0.8× the range before (5-min RSI7: 1.03% → 0.63%); random times give 0.98×.
  - Minute-to-minute volatility barely changes (0.96–1.02×).
  - The price stops trending and chops around about as much as before.
- **Ideas to use (untested as rules, all known at the time):**
  - Skip fades once RSI has stayed extreme 20+ min.
  - Prefer extremes against the 24h trend.
  - Expect a sideways next 30 min rather than a clean reversal.
  - Settlement on Kalshi cuts small reversals (see the same-sample check above).

### The two RSI ideas tested as filters (Apr 30 – Dec 8; Coinbase direction plus Kalshi settlement on the archived windows), 2026-12-08
- **Rule 1: skip a fade when 5-min RSI7 has been extreme 20+ min on the stretch side.** It almost never applies at a key moment: 29 of 1,787 key moments and 6 of 283 Rule 5 calls.
  - Key moments it would skip: Kalshi 48.3%, too few to tell.
  - Rule 5 calls it would skip were right 4 of 6.
  - Rule 5 with it: 56.6% Kalshi (267), against a 56.8% baseline. **No help; rejected.**
- **Rule 2: prefer calls that go with the 24h trend** (the stretch is a pullback against the day). This is the opposite of what works for key moments.
  - Key moments, call with the day: Kalshi 52.4% (536), −0.3¢.
  - Key moments, call against the day: Kalshi 53.9% (1,198), +1.0¢; at ≤51¢, +3.1¢.
  - Rule 5 is already almost all against-the-day (269 of 283, through its "UP on a down day" group). The 14 with-the-day calls were 10/14, too few to use.
  - The RSI-spell pattern (n=133) does not carry over to 30-min key moments. **Rejected.**
- **Conclusion:** neither rule improves Rule 5. Keep Rule 5 as it is. Keep RSI as descriptive context only.

## Overnight recorder review (Dec 8 11 PM – Dec 9 9 AM ET)
- **Recorder:** every 15-minute slot was saved, with no gaps. Forward-test addenda 7–17 are all registered.
- **Steady rally, no key moments.**
  - 24h moves: BTC +4.2%, ETH +2.0%, SOL +3.7%, HYPE +7.9%.
  - The rally came as a slow grind, so no BTC/ETH/SOL slot reached |z| ≥ 2. The largest were 1.7–1.8, and the 7-day sd of 30-min moves is high (~1%) after a volatile week.
  - Result: no Rule 5 calls and no alerts since Dec 8 1:15 PM ET.
  - Lesson: trend days without sharp spikes give no bets, and that is correct behavior, not a fault.
- **Official calls vs always-UP:**
  - Dec 8: official 142/243 (58.4%), benchmark 118/243 (48.6%).
  - Dec 9 so far, a rally: official 51/104 (49%), benchmark 59/104 (56.7%).
  - The fade-style official calls fall behind always-UP on grind-up days.
- **Addendum 15 (first ~120 calls):**
  - Weak tier 50.9% (110); strong 2/2; medium 3/7.
  - Flagged weak-UP-in-a-rising-hour calls 37.5% (16) against other UP calls 67.5% (40). Same direction as the backtest; tiny sample.
- **Addendum 6 (swing risk):** working so far. With 134 scored, the minute-1 Brier score beats a flat 48% guess (CI above zero). The 50–65% risk bucket swung 55.9% and the under-35% bucket 33%.
- **XRP/HYPE:**
  - Official calls: XRP 46.2% (39), HYPE 42.5% (40).
  - HYPE had 3 watch key moments (all DOWN, during its +7.9% day): 2 scored, both right. The extra-signal filter skipped them ("neither" group).
- **Key moments only (addendum 4):** 2 of 2 right so far (Dec 8 ETH and SOL). Far too few to judge.
