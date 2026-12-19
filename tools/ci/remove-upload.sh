#!/usr/bin/env bash
# Deletes an uploaded game zip from the upload branch once the build has read it, so a visitor's game
# does not stay publicly visible in the repository longer than needed. Never fails the build: whatever is
# left behind is removed by the daily cleanup (.github/workflows/cleanup.yml).
#
#   GH_TOKEN   token that may write to the repository contents
#   REPO       owner/name
#   ZIP_PATH   games/<name>.zip
#   ZIP_REF    the branch holding the zip
#
# Uses the GitHub CLI (`gh`), which every GitHub-hosted runner has.
set -uo pipefail

if [[ ! "${ZIP_PATH:-}" =~ ^games/[A-Za-z0-9._-]+\.zip$ ]] || [[ "${ZIP_PATH:-}" == *..* ]] \
   || [[ ! "${ZIP_REF:-}" =~ ^[A-Za-z0-9._/-]+$ ]] || [[ "${ZIP_REF:-}" == *..* ]] || [[ "${ZIP_REF:-}" == -* ]]; then
  echo "Nothing to remove (no valid zip path / branch)."
  exit 0
fi

UNIT="${RETRY_SLEEP_UNIT:-3}"
for attempt in 1 2 3 4; do
  if ! SHA="$(gh api "repos/$REPO/contents/$ZIP_PATH?ref=$ZIP_REF" --jq .sha 2>&1)"; then
    if grep -q "HTTP 404" <<<"$SHA"; then
      echo "$ZIP_PATH is already gone."
      exit 0
    fi
    sleep $((attempt * UNIT))  # a hiccup on GitHub's side: try again
    continue
  fi
  if gh api -X DELETE "repos/$REPO/contents/$ZIP_PATH" -f message="Remove $ZIP_PATH (build finished)" -f sha="$SHA" -f branch="$ZIP_REF" >/dev/null 2>&1; then
    echo "Removed $ZIP_PATH from $ZIP_REF."
    exit 0
  fi
  sleep $((attempt * UNIT))  # another build committed at the same moment: try again
done
echo "::warning::Could not remove $ZIP_PATH from $ZIP_REF. The daily cleanup will."
exit 0
