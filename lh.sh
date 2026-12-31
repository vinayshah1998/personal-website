#!/usr/bin/env bash
# Lighthouse Performance, median of 3 runs on mobile and desktop, then the mobile fixes biggest first.
# Usage: ./lh.sh <url> [out-dir]. Set CHROME_PATH if Chrome isn't on the default path.
set -e; URL=$1; OUT=${2:-.lh}; mkdir -p "$OUT"
for f in mobile desktop; do
  for i in 1 2 3; do
    npx -y lighthouse@latest "$URL" --only-categories=performance --quiet \
      --chrome-flags="--headless=new" --output=json --output-path="$OUT/$f-$i.json" \
      $([ $f = desktop ] && echo --preset=desktop)
  done
  echo "$f median: $(for i in 1 2 3; do jq '.categories.performance.score*100|round' "$OUT/$f-$i.json"; done | sort -n | sed -n 2p)"
done
echo "--- mobile fixes, biggest first ---"
jq -r '[.audits[] | select(.score!=null and .score<1 and .metricSavings!=null)]
  | sort_by(-((.metricSavings.LCP//0)+(.metricSavings.FCP//0)+(.metricSavings.TBT//0)))
  | .[] | "\(.id) \(.metricSavings) \(.title)"' "$OUT/mobile-3.json"
