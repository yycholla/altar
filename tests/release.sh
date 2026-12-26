#!/bin/bash
# Exercise the built CLI with disposable state and real Git refs.
set -euo pipefail
bin=$(realpath "${1:-./altar}")
installer=$(realpath "$(dirname "$0")/../tools/install-release")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_CONFIG_HOME="$tmp/config" XDG_STATE_HOME="$tmp/state"
job="$XDG_STATE_HOME/altar/jobs/demo/job.json"
policy="$XDG_CONFIG_HOME/altar/policy.json"
mkdir -p "$(dirname "$job")" "$(dirname "$policy")"
git init -q -b main "$tmp/repo"
cd "$tmp/repo"
git config user.name Altar
git config user.email test@example.invalid
git config commit.gpgsign false
printf 'Package { name: "tiny", entry: "tiny.main", caps: [.Stdio], test_caps: [.Stdio] }\n' > package.blood
printf 'namespace tiny\n\npub fn double(x: u64) -> u64 { x * 2 }\n' > lib.blood
printf 'namespace tiny.lib_tests\n\ntest "double" { assert tiny.double(2) == 4 }\n' > lib_tests.blood
printf 'namespace tiny\n\npub fn main() -> u8 { if double(2) == 4 { 0 } else { 1 } }\n' > main.blood
git add .
git commit -qm base
base=$(git rev-parse HEAD)
git switch -qc altar/demo
echo '// candidate' >> lib.blood
if [[ ${MULTI:-0} == 1 ]]; then
    cat > altar.json <<'JSON'
{"checks":[{"name":"adopted","run":"blood build -o tool && cp tool worker && mkdir -p web/js && echo hello > web/js/main.js"}],"release":{"check":"adopted","programs":["tool","worker"],"assets":["web"]}}
JSON
else
    echo '{"checks":[{"name":"adopted","run":"test -f main.blood"}]}' > altar.json
fi
git add altar.json
git commit -qam candidate
candidate=$(git rev-parse HEAD)
git switch -q main
cat > "$job" <<JSON
{"id":"demo","repo":"$PWD","base":"$base","task":"fixture","status":"committed","why":"","branch":"altar/demo","commit":"$candidate","cost_usd":0,"turns":1,"into":"main","outcome":"pass"}
JSON
expect_code() {
    local expected=$1 code=0
    shift
    "$bin" "$@" || code=$?
    test "$code" = "$expected"
}
expect_code 2 release demo v1
expect_code 2 release demo ../unsafe
set_policy() {
    if [[ ${SIGNED:-0} == 1 ]]; then
        printf '{"guard":["lib.blood"],"signing_key":"%s/key"}\n' "$tmp" > "$policy"
    else
        echo '{"guard":["lib.blood"]}' > "$policy"
    fi
}
trust=()
if [[ ${SIGNED:-0} == 1 ]]; then
    ssh-keygen -q -t ed25519 -N '' -f "$tmp/key"
    echo "altar $(cat "$tmp/key.pub")" > "$tmp/trusted"
    trust=(--signers "$tmp/trusted")
fi
set_policy
expect_code 3 rejudge demo
expect_code 0 merge demo --approve --reason "Reviewed lib"
echo '{}' > "$policy"
expect_code 2 release demo changed
set_policy
# An uncommitted edit must not leak into the bundle.
echo broken > main.blood
"$bin" release demo v1 > "$tmp/bundle" &
builder=$!
for ((i=0; i<500; i++)); do
    if grep -q '"version":"v1"' "$(dirname "$job")/release.json" && grep -q '"error":""' "$(dirname "$job")/release.json"; then break; fi
    sleep 0.02
done
expect_code 2 release demo competing
wait "$builder"
bundle=$(cat "$tmp/bundle")
test ! -e "$XDG_STATE_HOME/altar/releases/demo/competing"
grep -q '"version":"v1"' "$(dirname "$job")/release.json"
grep -q '"error":""' "$(dirname "$job")/release.json"
"$installer" "$tmp/install" --bundle "$bundle" "${trust[@]}"
if [[ ${SIGNED:-0} == 1 ]]; then
    grep -q '"reproduced": true' "$bundle/provenance.json"
    ssh-keygen -q -t ed25519 -N '' -f "$tmp/next"
    echo "altar $(cat "$tmp/next.pub")" >> "$tmp/trusted"
    "$installer" "$tmp/install" --bundle "$bundle" "${trust[@]}"
    cp "$tmp/key.pub" "$tmp/trusted.revoked"
    if "$installer" "$tmp/install" --bundle "$bundle" "${trust[@]}"; then exit 1; fi
    mv "$tmp/trusted.revoked" "$tmp/retired-test"
    cp -r "$bundle" "$tmp/forged"
    echo ' ' >> "$tmp/forged/provenance.json"
    (cd "$tmp/forged" && sha256sum $(cut -c67- SHA256SUMS) > new && mv new SHA256SUMS)
    if "$installer" "$tmp/install" --bundle "$tmp/forged" "${trust[@]}"; then exit 1; fi
fi
if [[ ${MULTI:-0} == 1 ]]; then
    "$tmp/install/current/tool"
    "$tmp/install/current/worker"
    grep -qx hello "$tmp/install/current/web/js/main.js"
    test ! -x "$tmp/install/current/web/js/main.js"
else
    "$tmp/install/current/program"
fi
(cd "$bundle" && sha256sum -c SHA256SUMS)
python3 - "$bundle" "$candidate" <<'PY'
import json, sys, pathlib
p = json.loads((pathlib.Path(sys.argv[1]) / "provenance.json").read_text())
inventory = json.loads((pathlib.Path(sys.argv[1]) / 'inventory.json').read_text())
assert [x['name'] for x in inventory['executables']] == p['programs']
assert inventory['executables'][0]['bytes'] > 0
sbom=json.loads((pathlib.Path(sys.argv[1]) / 'sbom.cdx.json').read_text())
assert sbom['bomFormat']=='CycloneDX' and sbom['specVersion']=='1.6'
assert [x['name'] for x in sbom['components'] if x['type']=='application']==p['programs']
assert p['commit'] == sys.argv[2] and p['version'] == 'v1' and p['job'] == 'demo'
assert p['integrated_checks'] == ['adopted']
assert p['outcome'] == 'ask' and p['validated_at'] >= p['merged_at']
PY
expect_code 2 release demo v1
if [[ ${SIGNED:-0} == 1 ]]; then
    cat > "$tmp/apply" <<'HOOK'
#!/bin/sh
echo "$ALTAR_EVENT" >> events
if test -f "interrupt-$ALTAR_EVENT"; then
    rm "interrupt-$ALTAR_EVENT"
    kill -KILL "$PPID"
fi
HOOK
    cat > "$policy.deploy.json" <<JSON
{"installer":"$installer","environments":{
 "stage":{"repo":"$PWD","prefix":"$tmp/stage","signers":"$tmp/trusted","health":["/usr/bin/true"]},
 "prod":{"from":"stage","repo":"$PWD","prefix":"$tmp/prod","signers":"$tmp/trusted","adapter":["/bin/sh","$tmp/apply"],"health":["/usr/bin/grep","-q","v1","current/provenance.json"]}
}}
JSON
    expect_code 2 deploy demo v1 --environment prod
    test ! -e "$tmp/prod/current"
    expect_code 0 deploy demo v1 --environment stage
    expect_code 0 deploy demo v1 --environment prod
    old=$(readlink "$tmp/prod/current")
    # Emulate another signed build that fails only in prod.
    cp -r "$bundle" "$(dirname "$bundle")/v2"
    (
        cd "$(dirname "$bundle")/v2"
        sed -i 's/"version": "v1"/"version": "v2"/' provenance.json
        sha256sum $(cut -c67- SHA256SUMS) > new && mv new SHA256SUMS
        rm SHA256SUMS.sig
        ssh-keygen -Y sign -f "$tmp/key" -n altar-release SHA256SUMS
    )
    expect_code 0 deploy demo v2 --environment stage
    expect_code 2 deploy demo v2 --environment prod
    test "$old" = "$(readlink "$tmp/prod/current")"
    test "$(tail -1 "$tmp/prod/events")" = rollback
    grep -q '"outcome":"reverted"' "$job"
    test "$(cat "$tmp/prod/.healthy")" = "$(basename "$old")"
    touch "$tmp/prod/interrupt-activate" "$tmp/prod/interrupt-rollback"
    expect_code 2 deploy demo v2 --environment prod
    grep -q activating "$tmp/prod/.pending"
    expect_code 2 deploy demo v2 --environment prod
    grep -q rolling_back "$tmp/prod/.pending"
    expect_code 2 deploy demo v2 --environment prod
    test ! -f "$tmp/prod/.pending"
    test "$(readlink "$tmp/prod/current")" = "$old"
    test "$(grep -l reverted "$tmp/prod/deployments/"*.json | wc -l)" = 2
    mv "$(dirname "$bundle")/v2" "$tmp/simulated"
fi
git commit -qm moved --allow-empty
expect_code 2 release demo v2
grep -q "target branch has moved" "$(dirname "$job")/release.json"
test ! -e "$XDG_STATE_HOME/altar/releases/demo/v2"
