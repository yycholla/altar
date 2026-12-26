#!/bin/bash
# Exercise the CLI with real Git transfers and a stand-in for GitHub.
set -euo pipefail
bin=$(realpath "${1:-./altar}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_STATE_HOME="$tmp/state" XDG_CONFIG_HOME="$tmp/config"
job="$XDG_STATE_HOME/altar/jobs/demo/job.json"
mkdir -p "$(dirname "$job")" "$tmp/bin"
git init -q --bare -b master "$tmp/server"
git init -q -b local "$tmp/repo"
cd "$tmp/repo"
git config user.name Altar
git config user.email test@example.invalid
git config commit.gpgsign false
git commit --allow-empty -qm base
base=$(git rev-parse HEAD)
git remote add team "$tmp/server"
git push -qu team local:master
git commit --allow-empty -qm earlier
earlier=$(git rev-parse HEAD)
git commit --allow-empty -qm candidate
commit=$(git rev-parse HEAD)
git commit --allow-empty -qm later
cat > "$job" <<JSON
{"id":"demo","repo":"$PWD","base":"$base","task":"fixture","status":"committed","why":"","branch":"altar/demo","commit":"$commit","cost_usd":0,"turns":1,"into":"local","outcome":"pass"}
JSON
preview() { "$bin" remote demo --json; }
publish() { "$bin" remote demo --publish "$1" --json; }
reject() { if "$@"; then exit 1; fi; }
tip() { git --git-dir="$tmp/server" rev-parse "refs/heads/$1"; }
reject preview
sed -i s/committed/merged/ "$job"
git branch --unset-upstream
reject preview
git branch -u team/master
plan=$(preview)
test "$(jq -r .action <<<"$plan")" = 'Push review branch'
token=$(jq -er .token <<<"$plan")
reject publish bad
test "$(git --git-dir="$tmp/server" branch --list | wc -l)" = 1
publish "$token"
head=altar/publish-${commit:0:16}
test "$(tip "$head")" = "$commit"
test "$(tip master)" = "$base"
# Recognize a GitHub URL during discovery only. All Git traffic stays local.
cat > "$tmp/bin/git" <<'SH'
#!/bin/bash
if [[ $1 == remote && $2 == get-url ]]; then echo https://github.com/example/project.git; exit; fi
exec /usr/bin/git "$@"
SH
cat > "$tmp/bin/gh" <<'SH'
#!/bin/bash
case "$1 $2" in
  'api --hostname') [[ $4 == repos/example/project/branches/master ]] || exit 1; echo "$PROTECTION";;
  'pr list') if [[ -f "$XDG_STATE_HOME/link" ]]; then cat "$XDG_STATE_HOME/link"; fi;;
  'pr create') [[ "$*" == *"--base master --head altar/publish-"* ]] || exit 1
    echo https://github.com/example/project/pull/1 | tee "$XDG_STATE_HOME/link";;
  *) exit 1;;
esac
SH
chmod +x "$tmp/bin/"*
export PATH="$tmp/bin:$PATH" PROTECTION=true
git push -q team --delete "$head"
plan=$(preview)
test "$(jq -r .action <<<"$plan")" = 'Push and open PR'
token=$(jq -er .token <<<"$plan")
git push -q team "$base:refs/heads/$head"
reject publish "$token"
test "$(tip "$head")" = "$base"
git push -q team --delete "$head"
reject env PROTECTION=false "$bin" remote demo --publish "$token"
publish "$token" | grep -F 'pull/1'
test "$(tip "$head")" = "$commit"
test "$(tip master)" = "$base"
publish "$token" | grep -F 'pull/1'
export PROTECTION=false
token=$(preview | jq -er .token)
git push -q team "$earlier:master"
reject publish "$token"
test "$(tip master)" = "$earlier"
token=$(preview | jq -er .token)
publish "$token"
test "$(tip master)" = "$commit"
preview | jq -e '.token == "" and (.summary | contains("Already contains"))'
# Refuse a different destination and a divergent target.
git remote set-url --push team "$tmp/elsewhere"
PATH=${PATH#*:}
reject preview
git config --unset remote.team.pushurl
other=$(git commit-tree HEAD^{tree} -p "$base" -m divergent)
git --git-dir="$tmp/server" update-ref refs/heads/master "$base" "$commit"
git push -q team "$other:master"
reject preview
test "$(tip master)" = "$other"
