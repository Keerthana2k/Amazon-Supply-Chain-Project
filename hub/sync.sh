#!/usr/bin/env bash
# One update of the central database. It lives on the branch "live-data", which always holds a single commit,
# so the repository does not grow. If anything fails, the last good copy stays online.
set -uo pipefail
cd "$(dirname "$0")/.."
root=$PWD
mkdir -p work/hub
if git fetch -q --depth 1 origin live-data 2>/dev/null; then
  git show FETCH_HEAD:central.db > work/hub/new.db && mv work/hub/new.db work/hub/central.db
fi
python hub/run.py || { echo "The central database was not updated."; exit 0; }
[ "${1:-}" = "local" ] && exit 0
out=$(mktemp -d)
cp site/data/hub/* work/hub/central.db "$out/"
export GIT_INDEX_FILE="$out.index" GIT_AUTHOR_NAME=commit-clock GIT_AUTHOR_EMAIL=actions@users.noreply.github.com GIT_COMMITTER_NAME=commit-clock GIT_COMMITTER_EMAIL=actions@users.noreply.github.com
(cd "$out" && git --git-dir="$root/.git" --work-tree="$out" add -A .) &&
  commit=$(git commit-tree "$(git write-tree)" -m "Live data, $(date -u +%FT%H:%MZ)") &&
  git push -q --force origin "$commit:refs/heads/live-data" || echo "The live data was not published."
exit 0
