#!/bin/bash
# Run after building ./altar. Exercise the launcher without a display or a listening port.
set -euo pipefail
root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT
bin="$root/install dir"
mkdir -p "$bin/tools"
cp ./altar "$bin/"
cd "$root"
cat > "$bin/altar-web" <<'SCRIPT'
#!/bin/bash
printf '%s\0' "$@"
cat >&2
exit 17
SCRIPT
chmod +x "$bin/altar-web"
cp "$bin/altar-web" "$bin/altar-desk"
cp "$bin/altar-web" "$bin/tools/altar-flow"

check() {
    local verb=$1 status=0
    shift
    printf '%s\0' "$@" >expected
    "$bin/altar" "$verb" "$@" <<<hello >out 2>err || status=$?
    [[ $status == 17 ]]
    cmp expected out
    grep -qx hello err
}
check desk 'job name'
check web --port 8790 --user first --user second --operator 'a; echo b'
check flow --repo "$root" --dry-run

# A missing app must not resolve to a program from the caller's project.
mv "$bin/altar-web" .
status=0
PATH="$root:$PATH" "$bin/altar" web >out 2>err || status=$?
[[ $status == 2 ]]
grep -Fq "$bin/altar-web" err
