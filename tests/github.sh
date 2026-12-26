#!/bin/bash
# Host Git uses a bare remote. Only GitHub HTTP and the paid agent are simulated.
set -euo pipefail
bin=$(realpath "${1:-./altar}")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state"
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Altar
git config user.email test@example.invalid
git config commit.gpgsign false
echo 'Package { name: "tiny", caps: [.Stdio], test_caps: [.Stdio] }' > package.blood
printf 'namespace tiny\n\npub fn double(x: u64) -> u64 { x * 2 }\n' > lib.blood
printf 'namespace tiny.lib_tests\n\ntest "double" { assert tiny.double(2) == 4 }\n' > lib_tests.blood
echo base > answer
git add .
git commit -qm base
mkdir -p "$XDG_CONFIG_HOME/altar"
echo fake-token-for-local-test > "$XDG_CONFIG_HOME/altar/claude-token"
cat > "$tmp/stub" <<'STUB'
#!/bin/sh
read -r request
test -e remote-only || exit 1
echo changed >> answer
echo '{"type":"result","subtype":"success","is_error":false,"result":"Test report","total_cost_usd":0.25,"num_turns":1}'
STUB
mkdir "$tmp/bin"
export PATH="$tmp/bin:$PATH" SERVER="$tmp/server"
git init -q --bare -b master "$SERVER"
git branch -m master
git remote add origin "$SERVER"
git push -qu origin master
initial=$(git rev-parse HEAD)
touch remote-only
git add .
git commit -qm remote
remote=$(git rev-parse HEAD)
git push -q origin master
git switch -qc other
git branch -f master "$initial"
cat > "$tmp/bin/git" <<'SH'
#!/bin/bash
if [[ $1 == remote && $2 == get-url ]]; then echo git@github.com:example/test.git; exit; fi
exec /usr/bin/git "$@"
SH
cat > "$tmp/bin/gh" <<'SH'
#!/bin/bash
set -eu
cd "$SERVER"
if [[ $1 == pr && $2 == view ]]; then
    head=$(sed -n "${3}p" created)
    echo "{\"headRefOid\":\"$(git rev-parse "$head")\",\"reviewDecision\":\"APPROVED\",\"comments\":[{\"body\":\"Looks good\",\"author\":{\"login\":\"test\"}}]}"
    exit
fi
case $4 in
  repos/example/test) echo '{"allow_merge_commit":true}';;
  repos/example/test/pulls\?*) echo '[]';;
  repos/example/test/pulls)
    test "$7" = -f && test "$8" = base=master
    head=${6#head=}
    echo "$head" >>created
    n=$(wc -l <created)
    echo "{\"number\":$n}";;
  repos/example/test/pulls/*/merge)
    n=${4%/merge}; n=${n##*/}
    head=$(sed -n "${n}p" created)
    sha=$(git rev-parse "$head")
    test "$8" = "sha=$sha"
    if [[ -f reject ]]; then echo 'checks pending' >&2; exit 1; fi
    git update-ref refs/heads/master "$sha"
    echo "$sha" >"merged$n"
    echo '{"merged":true}';;
  repos/example/test/pulls/*)
    n=${4##*/}
    head=$(sed -n "${n}p" created)
    merged=null; landed=null
    if [[ -f merged$n ]]; then merged='"today"'; landed="\"$(cat "merged$n")\""; fi
    echo "{\"number\":$n,\"state\":\"open\",\"comments\":2,\"merged_at\":$merged,\"merge_commit_sha\":$landed,\"html_url\":\"https://github.com/example/test/pull/$n\",\"head\":{\"ref\":\"$head\",\"sha\":\"$(git rev-parse "$head")\",\"repo\":{\"full_name\":\"example/test\"}},\"base\":{\"ref\":\"master\",\"sha\":\"stale\"}}";;
  *) exit 1;;
esac
SH
chmod +x "$tmp/stub" "$tmp/bin/"*
altar() { bwrap --bind / / --dev /dev --proc /proc --ro-bind "$tmp/stub" /usr/bin/claude -- "$bin" "$@"; }
run() {
    altar run 'Write answer' --agent claude --budget 2 --json "$@" > "$tmp/out"
    jq '.job.forge' "$tmp/out"
    jq -e '.job.forge.status=="open"' "$tmp/out" >/dev/null
    job=$(jq -r .job.id "$tmp/out")
    commit=$(jq -r .job.commit "$tmp/out")
}
run
test "$(jq -r .job.base "$tmp/out")" = "$remote"
test "$(git rev-parse master)" = "$initial"
run --after "$job"
test "$(wc -l < "$SERVER/created")" = 1
jq -e '.job.forge.discussion[0] | contains("Looks good")' "$tmp/out"
head=$(head -1 "$SERVER/created")
git --git-dir="$SERVER" update-ref "refs/heads/$head" "$remote"
if altar merge "$job"; then exit 1; fi
git --git-dir="$SERVER" update-ref "refs/heads/$head" "$commit"
altar pr-refresh "$job"
if altar queue "$job"; then exit 1; fi
touch "$SERVER/reject"
if altar merge "$job"; then exit 1; fi
test "$(git rev-parse master)" = "$initial"
rm "$SERVER/reject"
altar merge "$job"
test "$(git rev-parse master)" = "$commit"
git switch -q master
run --after "$job"
test "$(wc -l < "$SERVER/created")" = 2
# A squash merge on GitHub has its own SHA. Local edits must survive.
squash=$(git commit-tree "$commit^{tree}" -p HEAD -m squash)
git push -q origin "$squash:master"
echo "$squash" > "$SERVER/merged2"
echo dirty >> answer
altar pr "$job" --json | jq -e '.revisions[-1] | .status=="merged" and (.forge.synced|not)'
grep -q dirty answer
git restore answer
altar pr "$job" --json | jq -e '.revisions[-1].forge.synced'
test "$(git rev-parse HEAD)" = "$squash"

# Three PRs start on one target. Altar keeps them current by itself, one at a time.
cat > "$tmp/stub" <<'STUB'
#!/bin/sh
read -r request
case "$request" in
    *"no longer fits on master"*) echo both > first ;;
    *"Write one"*) echo one > first ;;
    *"Write two"*) echo two > second ;;
    *"Write three"*) echo three > first ;;
    *"Write four"*) echo four > fourth ;;
esac
echo '{"type":"result","subtype":"success","is_error":false,"result":"Test report","total_cost_usd":0.25,"num_turns":1}'
STUB
jobs="$XDG_STATE_HOME/altar/jobs"
start() { altar run "Write $1" --agent claude --budget 2 --json > "$tmp/out"; jq -r .job.id "$tmp/out"; }
count() { ls "$jobs" | wc -l; }
after() { jq -r --arg id "$1" 'select(.after==$id) | .id' "$jobs"/*/job.json; }
one=$(start one) two=$(start two) three=$(start three)
before=$(count) opened=$(wc -l < "$SERVER/created")
altar pr-refresh "$two"
test "$(count)" = "$before"
altar merge "$one"
altar pr-refresh "$two"
second=$(after "$two")
jq -e --arg tip "$(git rev-parse master)" '.base==$tip and .rebased!="" and .given=="" and .outcome=="pass" and .forge.status=="open" and (.forge.moved|not)' "$jobs/$second/job.json"

# The third would only lose its verdict again when the second merges.
altar pr-refresh "$three"
test "$(count)" = "$((before+1))"
jq -e '.forge.moved and (.forge.note|contains("ready to merge"))' "$jobs/$three/job.json"
altar merge "$second"
altar pr-refresh "$three" & altar pr-refresh "$three" & wait
third=$(after "$three")
test "$(count)" = "$((before+2))"
jq -e '.given!="" and .outcome=="pass" and .forge.note==""' "$jobs/$third/job.json"
altar merge "$third"
test "$(git show master:first) $(git show master:second)" = "both two"
test "$(wc -l < "$SERVER/created")" = "$opened"

# Switched off, it only says that the target moved.
four=$(start four)
git commit -q --allow-empty -m moved
git push -q origin master
altar set auto_rebase off
altar pr-refresh "$four"
test -z "$(after "$four")"
jq -e '.forge.moved and (.forge.summary|contains("target moved"))' "$jobs/$four/job.json"
altar set auto_rebase default

# An agent that fails is not started again by itself. The change still stands.
altar pr-refresh "$four"
altar merge "$(after "$four")"
five=$(start one)
git pull -q --ff-only origin master
echo elsewhere > first
git commit -qam conflict
git push -q origin master
printf '#!/bin/sh\nexit 1\n' > "$tmp/stub"
altar pr-refresh "$five" || true
failed=$(after "$five")
jq -e '.status=="failed" and .rebased!=""' "$jobs/$failed/job.json"
before=$(count)
altar pr-refresh "$five"
altar pr-refresh "$failed"
test "$(count)" = "$before"
