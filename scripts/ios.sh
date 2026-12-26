#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[ -n "${BD_LOCKED:-}" ] || exec env BD_LOCKED=1 flock -o /tmp/beast-mobile-ios.lock "$ROOT/scripts/ios.sh" "$@"

case "${1:-}" in
  harness|release) ;;
  shot) [ -n "${2:-}" ] || { echo "Usage: scripts/ios.sh shot <name>" >&2; exit 1; } ;;
  archive|upload)
    echo "scripts/ios.sh $1 is not set up yet: it needs signing" >&2
    exit 1
    ;;
  *)
    echo "Usage: scripts/ios.sh harness|release|shot <name>|archive|upload" >&2
    exit 1
    ;;
esac

[ -f "$ROOT/scripts/local.conf" ] || { echo "scripts/local.conf with MAC=user@host is missing" >&2; exit 1; }
. "$ROOT/scripts/local.conf"
[ -n "${MAC:-}" ] || { echo "MAC is not set in scripts/local.conf" >&2; exit 1; }

WORKTREE="$(basename "$ROOT")"
WORKTREE="${WORKTREE#beast-dash-mobile}"
WORKTREE="${WORKTREE#-}"
DIR="beast-dash-mobile-${WORKTREE:-main}"
SIMULATOR="Beast Mobile"

remote() {
  ssh "$MAC" "export PATH=\"\$HOME/.bun/bin:\$PATH\"; $1"
}

simulator() {
  UDID="$(remote "xcrun simctl list devices available" | sed -n "s/^ *$SIMULATOR (\([0-9A-F-]*\)).*/\1/p" | head -1)"
  [ -n "$UDID" ] || UDID="$(remote "xcrun simctl create '$SIMULATOR' com.apple.CoreSimulator.SimDeviceType.iPhone-17")"
  remote "xcrun simctl bootstatus $UDID -b"
}

sync() {
  rsync -a --delete \
    --exclude=.git --exclude=node_modules --exclude=.nitro --exclude=xcuserdata \
    --exclude=/scripts/local.conf --exclude=/android/.gradle --exclude=/android/.kotlin \
    --exclude=build --exclude=.cxx --exclude=nitrogen/generated \
    "$ROOT/" "$MAC:$DIR/"
  remote "cd $DIR && bun install --frozen-lockfile"
}

case "$1" in
  harness)
    sync
    simulator
    remote "cd $DIR && bun run nitro-ui test --platform ios --device $UDID $([ $# -lt 2 ] || printf '%q ' "${@:2}")"
    ;;
  release)
    sync
    simulator
    remote "cd $DIR && bun run nitro-ui ios --release --device $UDID"
    ;;
  shot)
    simulator
    OUT="$HOME/Downloads/$2-$(date +%F).png"
    N=2
    while [ -e "$OUT" ]; do
      OUT="$HOME/Downloads/$2-$(date +%F)-$N.png"
      N=$((N + 1))
    done
    remote "xcrun simctl io $UDID screenshot /tmp/$DIR-shot.png"
    scp -q "$MAC:/tmp/$DIR-shot.png" "$OUT"
    echo "$OUT"
    ;;
esac
