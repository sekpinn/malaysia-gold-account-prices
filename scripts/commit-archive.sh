#!/usr/bin/env bash
set -euo pipefail
git config user.name "github-actions[bot]"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
if [ ! -d archive ]; then exit 0; fi
git add archive/ data/health.json
if [ -d history ]; then git add -- history/bank-prices.csv history/gold-benchmark.csv; fi
if git diff --cached --quiet; then echo "No change"; exit 0; fi
git commit -m "data: $(TZ=Asia/Kuala_Lumpur date '+%Y-%m-%d %H:%M') MYT"
for attempt in 1 2 3; do
  if git pull --rebase && git push; then exit 0; fi
  sleep 2
done
exit 1
