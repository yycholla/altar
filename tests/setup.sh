#!/bin/bash
# Exercise the installed CLI without a user bus or a Tailscale account.
set -euo pipefail
tmp=$(mktemp -d)
trap 'rm -rf -- "$tmp"' EXIT
export XDG_CONFIG_HOME="$tmp/config" PATH="$tmp:$PATH" LOG="$tmp/log"
export XDG_STATE_HOME="$tmp/my state"
app="$tmp/My 100% Desk"
mkdir -p "$app/altar-page"
cp ./altar "$app/"
cat > "$tmp/systemctl" <<'SH'
#!/bin/sh
echo "${0##*/} $*" >> "$LOG"
if [ "$1 $2" = "--user restart" ] && [ "${FAIL_START:-}" = 1 ]; then
    echo "listener failed" >&2
    exit 1
fi
SH
chmod +x "$tmp/systemctl"
ln -s systemctl "$tmp/tailscale"
unit="$XDG_CONFIG_HOME/systemd/user/altar-web.service"
setup=("$app/altar" setup --user owner --operator worker --port 9876)
"${setup[@]}" --tailscale --dry-run > "$tmp/preview"
grep -Fq 'tailscale serve --bg --https=10443 http://127.0.0.1:9876' "$tmp/preview"
if "${setup[@]}" 2>"$tmp/error"; then exit 1; fi
grep -q 'missing .*altar-web' "$tmp/error"
[[ ! -e $LOG && ! -e $unit ]]
touch "$app/altar-page/index.html.gz"
ln -s /usr/bin/true "$app/altar-web"
"${setup[@]}"
grep -Fq 'My 100%% Desk/altar-web" --systemd --port 9876 --user owner --operator worker' "$unit"
grep -Fxq "Environment=\"XDG_STATE_HOME=$tmp/my state\"" "$unit"
grep -Fxq "Environment=\"XDG_CONFIG_HOME=$tmp/config\"" "$unit"
diff - "$LOG" <<'END'
systemctl --user daemon-reload
systemctl --user enable altar-web.service
systemctl --user restart altar-web.service
END
if FAIL_START=1 "${setup[@]}" --tailscale 2>"$tmp/error"; then exit 1; fi
grep -q 'listener failed' "$tmp/error"
! grep -q tailscale "$LOG" || exit 1
"${setup[@]}" --tailscale --https 443
[[ $(tail -1 "$LOG") == 'tailscale serve --bg --https=443 http://127.0.0.1:9876' ]]
echo custom > "$unit"
if "${setup[@]}" 2>"$tmp/error"; then exit 1; fi
grep -q 'refusing to replace' "$tmp/error"
[[ $(cat "$unit") == custom ]]
