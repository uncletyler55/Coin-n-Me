#!/usr/bin/env bash
# Keeps the recorder running 24/7: one GitHub Actions run loops for ~5 h 40 min, then starts its replacement.
# Every 15-minute slot: ~75 s before the boundary save the pre-slot readings (order book, CVD, open interest, funding);
# ~20 s after the boundary collect candles/news, log calls, learn, and commit the data.
set -u
END=$(( $(date +%s) + 5*3600 + 40*60 ))
git config user.name "crypto-collector[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
commit() {
  git add data
  if git diff --cached --quiet; then echo "nothing new"; return; fi
  git commit -q -m "data: $(TZ=America/New_York date +'%Y-%m-%d %H:%M %Z')"
  for i in 1 2 3; do git pull -q --rebase --autostash && git push -q && return; sleep 5; done
}
# live listener: the page's own live streams (order book, taker flow, liquidations), running for the whole run
mkdir -p data/stream
timeout $(( END - $(date +%s) )) node tools/live_listener.js data $(( END - $(date +%s) - 30 )) > "${RUNNER_TEMP:-/tmp}/listener.log" 2>&1 &
while [ "$(date +%s)" -lt "$END" ]; do
  now=$(date +%s); next=$(( (now/900 + 1) * 900 )); pre=$(( next - 75 ))
  if [ "$now" -lt "$pre" ]; then sleep $(( pre - now )); fi
  node engine.js data --snapshot || echo "snapshot failed"
  now=$(date +%s); post=$(( next + 20 ))
  if [ "$now" -lt "$post" ]; then sleep $(( post - now )); fi
  node tools/forward_test.js || echo "forward test failed"     # pre-registered forward test: rule predictions, written before minute S+1
  python crypto_collector.py --once --dir data || echo "collector failed"
  node engine.js data || echo "engine failed"
  node tools/forward_test.js || echo "forward test failed"     # adds the app's locked call if still in time, and scores closed slots
  commit
done
# hand over to a fresh run so recording never stops (workflow_dispatch is allowed with the built-in token)
gh api -X POST "repos/${GITHUB_REPOSITORY}/actions/workflows/collect.yml/dispatches" -f ref="${GITHUB_REF_NAME:-main}" && echo "started the next run"
