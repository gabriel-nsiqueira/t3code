#!/usr/bin/env bash
# Installs a version built by fork/build.sh through t3 update, served from fork/feed on a local port.
set -euo pipefail

version="${1:?usage: fork/install.sh <version>}"
root="$(cd "$(dirname "$0")/.." && pwd)"
feed="$root/fork/feed"
[[ -f "$feed/v$version/SHA256SUMS" ]] || { echo "No build of $version in $feed, run fork/build.sh $version first." >&2; exit 1; }

port=8781
python3 -m http.server "$port" --bind 127.0.0.1 --directory "$feed" >/dev/null 2>&1 &
server=$!
trap 'kill $server' EXIT
sleep 1

# No --yes: the service keeps running until it is restarted, so a session running on it is not cut off.
T3CODE_RELEASE_BASE_URL="http://127.0.0.1:$port" t3 update "$version" "${@:2}"
