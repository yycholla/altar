#!/bin/bash
# Run the factory controls inside the offline gate, without a host user bus.
set -euo pipefail
if ! getent passwd "$(id -u)" >/dev/null; then
    passwd=$(mktemp)
    trap 'rm -f -- "$passwd"' EXIT
    printf 'altar:x:%s:%s::%s:/bin/sh\n' "$(id -u)" "$(id -g)" "$HOME" > "$passwd"
    bwrap --dev-bind / / --ro-bind "$passwd" /etc/passwd -- "$0" "$@"
    exit
fi
exec tests/integration "$@"
