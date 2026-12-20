#!/usr/bin/env bash
# Builds the darwin-arm64 server archive of this fork into fork/feed, laid out as a t3 release feed.
set -euo pipefail

version="${1:?usage: fork/build.sh <version>, such as 0.1.18-preview.20261220.1}"
if [[ ! "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+-preview\.[0-9]{8}\.[0-9]+$ ]]; then
  echo "Fork versions use the preview track, such as 0.1.18-preview.20261220.1, so t3 lets nightly switch to them." >&2
  exit 1
fi

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
export PATH="$root/node_modules/.bin:$PATH"
if [[ "$(node -v)" != "v$(node -p 'require("./package.json").engines.node')" ]]; then
  echo "Use Node $(node -p 'require("./package.json").engines.node'), for example with: nvm use" >&2
  exit 1
fi
if [[ ! -f .env ]]; then
  echo "Missing .env with T3CODE_RELAY_URL, T3CODE_CLERK_PUBLISHABLE_KEY and T3CODE_CLERK_CLI_OAUTH_CLIENT_ID, see the README." >&2
  exit 1
fi

# Release builds stamp the version into every package manifest. Undone on exit so the tree stays clean.
restore() { git checkout --quiet -- $(git diff --name-only -- '*package.json'); }
trap restore EXIT
node scripts/update-release-package-versions.ts "$version"

export APP_VERSION="$version"
export T3CODE_TELEMETRY_CHANNEL=dev
vp run --filter t3 build
node apps/server/scripts/cli.ts build-exe

cargo build --locked --release --manifest-path native/resource-monitor/Cargo.toml
monitor="$(mktemp -d)"
mkdir -p "$monitor/darwin-arm64"
cp native/resource-monitor/target/release/t3-resource-monitor "$monitor/darwin-arm64/"

out="fork/feed/v$version"
rm -rf "$out"
node scripts/build-cli-archive.ts --platform mac --arch arm64 --version "$version" \
  --resource-monitor-dir "$monitor" --output-dir "$out"
(cd "$out" && shasum -a 256 t3-*.tar.gz > SHA256SUMS)
echo "Built $out. Install it with fork/install.sh $version"
