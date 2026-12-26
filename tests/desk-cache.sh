#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
dir=$(mktemp -d)
trap 'rm -rf -- "$dir"' EXIT
export BLOOD_PKG_CACHE="$dir/new cache" BLOOD_OFFLINE=1
export PATH="$dir:$PATH"
mkdir -p "$dir/source/git"
touch "$dir/source/git/metadata"
for hash in $(sed -n 's/.*hash: "blake3:\([0-9a-f]*\)".*/\1/p' desk/package.lock); do
    mkdir "$dir/source/$hash"
    touch "$dir/source/$hash/package.blood"
done
verify=$(awk -F'"' '/name: "verify"/ {found=1} found && /hash:/ {print substr($2,8); exit}' desk/package.lock)
test -n "$verify"
cat > "$dir/blood" <<'SH'
#!/bin/bash
set -eu
test "$*" = 'pkg fetch --offline'
test -f package.blood
test -f package.lock
test -f "$BLOOD_PKG_CACHE/git/metadata"
test ! -f "$BLOOD_PKG_CACHE/corrupt"
SH
chmod +x "$dir/blood"
prepare=tools/prepare-desk-cache
mv "$dir/source/$verify" "$dir/held"
if "$prepare" --import "$dir/source" 2>"$dir/error"; then exit 1; fi
grep -q "Missing desk dependency verify .*$verify" "$dir/error"
test ! -e "$BLOOD_PKG_CACHE"
mv "$dir/held" "$dir/source/$verify"
touch "$dir/source/corrupt"
if "$prepare" --import "$dir/source"; then exit 1; fi
test ! -e "$BLOOD_PKG_CACHE"
rm "$dir/source/corrupt"
"$prepare" --import "$dir/source"
"$prepare" --offline
if "$prepare" --import "$dir/source" 2>"$dir/error"; then exit 1; fi
grep -q 'already exists' "$dir/error"
test -f "$BLOOD_PKG_CACHE/$verify/package.blood"
