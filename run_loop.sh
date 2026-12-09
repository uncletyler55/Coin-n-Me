#!/usr/bin/env bash
# Keeps the recorder running 24/7: one GitHub Actions run loops for ~5 h 40 min, then starts its replacement.
# Every 15-minute slot: ~75 s before the boundary save the pre-slot readings (order book, CVD, open interest, funding);
# ~20 s after the boundary collect candles/news, log calls, learn, and commit the data.
set -u
END=$(( $(date +%s) + 5*3600 + 40*60 ))
git config user.name "crypto-collector[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
# Save and push the slot's data. Self-healing (2026-12-08): a merge conflict on a data file once left a rebase half-done,
# and every later push failed silently for hours. Now: clean up any half-done rebase/stash first, keep the recorder's own
# version of conflicting files (-X theirs = our local data commit during a rebase), and drop unsaved listener writes rather
# than block (the listener rewrites its files every minute).
heal() {
  # resolve any conflicted file with the recorder's own version (in a rebase or a stash-pop conflict, "theirs" = local data)
  for f in $(git diff --name-only --diff-filter=U); do git checkout -q --theirs -- "$f" 2>/dev/null && git add -- "$f"; done
  if [ -d .git/rebase-merge ] || [ -d .git/rebase-apply ]; then GIT_EDITOR=true git rebase --continue >/dev/null 2>&1 || git rebase --abort >/dev/null 2>&1 || true; fi
  git merge --abort >/dev/null 2>&1 || true
  git reset -q >/dev/null 2>&1 || true                      # unstage, keep the files as they are
  git stash list | grep -q autostash && git stash drop -q >/dev/null 2>&1 || true
}
commit() {
  if [ -d .git/rebase-merge ] || [ -d .git/rebase-apply ] || [ -n "$(git diff --name-only --diff-filter=U)" ]; then echo "commit: repairing a half-done sync"; heal; fi
  git add -A data
  if git diff --cached --quiet; then echo "nothing new"; return; fi
  git commit -q -m "data: $(TZ=America/New_York date +'%Y-%m-%d %H:%M %Z')"
  for i in 1 2 3 4; do
    git add -A data >/dev/null 2>&1; git diff --cached --quiet || git commit -q -m "data: late writes"
    git checkout -q -- data/stream 2>/dev/null || true       # drop the listener's unsaved writes for this sync
    if git fetch -q origin main && git rebase -q -X theirs origin/main && git push -q origin HEAD:main; then return; fi
    echo "commit: sync attempt $i failed, repairing"; heal; sleep $(( 5 * i ))
  done
  echo "commit: could not push this slot; will retry next slot"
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
