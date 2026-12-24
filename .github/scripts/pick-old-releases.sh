#!/usr/bin/env bash
# Which installer releases the nightly cleanup may delete.
#   pick-old-releases.sh RELEASES_FILE FEED_FILE PINNED_TAG KEEP
# RELEASES_FILE: lines "created_at tag size", newest first.
# FEED_FILE: the update feed's text. PINNED_TAG: the last good release
# (site/updates/printer/last-good.txt), the one to go back to.
# Prints "keep TAG why" or "delete TAG" for every release. Never deletes the
# newest KEEP, the release the feed names, or the pinned one.
set -euo pipefail
releases="$1"; feed="$(cat "$2")"; pinned="$3"; keep="$4"
version="$(printf '%s\n' "$feed" | sed -n 's/^version:[[:space:]]*//p' | head -n1 | tr -d "\r\"'")"
current="printer-v$version"
n=0
while read -r _ tag _; do
  [ -n "$tag" ] || continue
  n=$((n + 1))
  if [ "$n" -le "$keep" ]; then echo "keep $tag one of the newest $keep"; continue; fi
  if [ "$tag" = "$current" ] || printf '%s\n' "$feed" | grep -qF "/$tag/"; then echo "keep $tag the update feed names it"; continue; fi
  if [ -n "$pinned" ] && [ "$tag" = "$pinned" ]; then echo "keep $tag the last good release"; continue; fi
  echo "delete $tag"
done < "$releases"
