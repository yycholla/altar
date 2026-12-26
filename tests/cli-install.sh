#!/bin/bash
# Run after building ./altar. No writes to the real home or system PATH.
set -euo pipefail
cli=$PWD/altar
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export HOME="$tmp/home with spaces"
bin="$HOME/.local/bin"
cd "$tmp"
reject() {
    if "$@" >out 2>err; then
        echo "unexpected success: $*" >&2
        exit 1
    fi
    test -s err
}
"$cli" install --help | grep -q 'altar install'
test ! -e "$bin/altar"
reject "$cli" update
reject "$cli" install --bin-dir invalid:path
"$cli" install >out
grep -q 'export PATH=' out
cmp "$cli" "$bin/altar"
export PATH="$bin:$PATH"
altar recipe postgres >/dev/null
"$cli" install >out
grep -q 'Already installed' out
if grep -q 'export PATH=' out; then exit 1; fi

cp "$cli" 'new build'
printf newer >>'new build'
altar update --from 'new build'
cmp 'new build' "$bin/altar"
reject "$cli" install
reject altar update --from /bin/true
printf '\177ELFaltar-cli-install-v1' >broken
chmod +x broken
reject altar update --from broken
cmp 'new build' "$bin/altar"
"$cli" update
cmp "$cli" "$bin/altar"

"$cli" install --bin-dir custom
cmp "$cli" custom/altar
rm custom/altar
ln -s "$bin/altar" custom/altar
reject "$cli" update --bin-dir custom
test -L custom/altar
rm custom/altar
cp /bin/true custom/altar
reject "$cli" install --bin-dir custom
reject "$cli" update --bin-dir custom
cmp /bin/true custom/altar
