#!/bin/bash
set -euo pipefail
installer=$(realpath "$(dirname "$0")/../tools/install-release")
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
prefix="$tmp/install"
bundle="$tmp/bundle"
mkdir "$bundle"
cd "$bundle"
printf 'Package { name: "demo" }\n' > package.blood
printf '{}\n' > provenance.json
touch runtime.txt
publish() {
    printf '#!/bin/sh\necho %s\n' "$1" > program
    sha256sum program package.blood runtime.txt provenance.json > SHA256SUMS
    "$installer" "$prefix" --bundle "$bundle"
}
if "$installer" "$prefix" --rollback; then exit 1; fi
publish old
test "$("$prefix/current/program")" = old
publish new
test "$("$prefix/current/program")" = new
echo tampered >> program
if "$installer" "$prefix" --bundle "$bundle"; then exit 1; fi
test "$("$prefix/current/program")" = new
"$installer" "$prefix" --rollback
test "$("$prefix/current/program")" = old
mkdir -p page/js
echo content > page/js/main.js
printf '#!/bin/sh\necho primary\n' > app
printf '#!/bin/sh\necho secondary\n' > worker
mv program "$tmp/rejected"
echo '{"programs":["app","worker"],"assets":["page"]}' > provenance.json
sha256sum app package.blood page/js/main.js provenance.json runtime.txt worker > SHA256SUMS
"$installer" "$prefix" --bundle "$bundle"
test "$("$prefix/current/app")" = primary
test "$("$prefix/current/worker")" = secondary
test ! -x "$prefix/current/page/js/main.js"
cmp page/js/main.js "$prefix/current/page/js/main.js"
ln -s /etc/passwd page/unsafe
if "$installer" "$prefix" --bundle "$bundle"; then exit 1; fi
unlink page/unsafe
echo modified >> page/js/main.js
if "$installer" "$prefix" --bundle "$bundle"; then exit 1; fi
"$installer" "$prefix" --rollback
test "$("$prefix/current/program")" = old
