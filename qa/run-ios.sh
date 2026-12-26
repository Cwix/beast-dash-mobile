#!/usr/bin/env bash
set -euo pipefail

QA="$(cd "$(dirname "$0")" && pwd)"
ROOT="$(dirname "$QA")"
[ -n "${BD_LOCKED:-}" ] || exec env BD_LOCKED=1 flock -o /tmp/beast-mobile-ios.lock "$QA/run-ios.sh" "$@"

APP_ID=com.milanblaz.beastdash
SIMULATOR="${SIMULATOR:-Beast Mobile}"
SIMULATOR_TYPE="${SIMULATOR_TYPE:-com.apple.CoreSimulator.SimDeviceType.iPhone-17}"
PORT="${PORT:-8799}"
FIXTURES="http://127.0.0.1:$PORT"
[ "$PORT" != 8787 ] || { echo "8787 is the live dashboard" >&2; exit 1; }

usage() {
  cat >&2 <<'EOF'
Usage: qa/run-ios.sh <command> [args]
  install <Beast.app path on the Mac> | uninstall | start | stop | restart | home | front | kill
  tunnel <port> | untunnel <port>
  font <content size> | appearance dark|light | contrast enabled|disabled
  grant|revoke|reset-permission <service> | push <payload.json> | open <url> | paste <text> | add-media <file>
  shot <screen> | record <name> [seconds] | types | simctl-help
  fx <switch> | laptop allow|deny
  reset
Small phone or tablet: SIMULATOR="Beast Small" SIMULATOR_TYPE=<id from 'types'> qa/run-ios.sh start
EOF
  exit 1
}

cmd="${1:-}"
[ -n "$cmd" ] || usage
shift

case "$cmd" in
  fx)
    curl -sf "$FIXTURES/_${1:?switch, for example drop or slow?ms=3000}"
    echo
    exit 0
    ;;
  laptop)
    token="$(curl -sf -H 'content-type: application/json' -d '{"code":"BEAST234","label":"laptop","kind":"tool"}' "$FIXTURES/api/pair" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')"
    curl -sf -H "authorization: Bearer $token" -H 'content-type: application/json' \
      -d "{\"session\":\"claude-atlas-api\",\"rid\":\"req-permission-1\",\"decision\":\"${1:?allow or deny}\"}" "$FIXTURES/api/hl-answer"
    echo
    exit 0
    ;;
esac

CONF="${CONF:-$ROOT/scripts/local.conf}"
[ -f "$CONF" ] || CONF="$ROOT/../beast-dash-mobile/scripts/local.conf"
[ -f "$CONF" ] || { echo "scripts/local.conf with MAC=user@host is missing" >&2; exit 1; }
. "$CONF"
[ -n "${MAC:-}" ] || { echo "MAC is not set in $CONF" >&2; exit 1; }

remote() {
  ssh "$MAC" "$1"
}

simctl() {
  remote "xcrun simctl $(printf '%q ' "$@")"
}

simulator() {
  UDID="$(simctl list devices available | sed -n "s/^ *$SIMULATOR (\([0-9A-F-]*\)).*/\1/p" | head -1)"
  [ -n "$UDID" ] || UDID="$(simctl create "$SIMULATOR" "$SIMULATOR_TYPE")"
  simctl bootstatus "$UDID" -b >&2
}

free_name() {
  local out="$HOME/Downloads/$1-$(date +%F).$2" n=2
  while [ -e "$out" ]; do
    out="$HOME/Downloads/$1-$(date +%F)-$n.$2"
    n=$((n + 1))
  done
  echo "$out"
}

upload() {
  local to="/tmp/beast-qa-$(basename "$1")"
  scp -q "$1" "$MAC:$to"
  echo "$to"
}

case "$cmd" in
  tunnel)
    ssh -f -N -M -S "/tmp/beast-qa-tunnel-${1:?port}" -o ExitOnForwardFailure=yes -R "$1:127.0.0.1:$1" "$MAC"
    exit 0
    ;;
  untunnel)
    ssh -S "/tmp/beast-qa-tunnel-${1:?port}" -O exit "$MAC"
    exit 0
    ;;
  types)
    simctl list devicetypes
    exit 0
    ;;
  simctl-help)
    for sub in create bootstatus install uninstall launch terminate ui privacy push openurl pbcopy addmedia io status_bar; do
      echo "== $sub"
      remote "xcrun simctl help $sub" 2>&1 || true
    done
    exit 0
    ;;
esac

simulator

case "$cmd" in
  install) simctl install "$UDID" "${1:?path of Beast.app on the Mac}" ;;
  uninstall) simctl uninstall "$UDID" "$APP_ID" ;;
  start|front) simctl launch "$UDID" "$APP_ID" ;;
  stop|kill) simctl terminate "$UDID" "$APP_ID" ;;
  restart) simctl launch --terminate-running-process "$UDID" "$APP_ID" ;;
  home) simctl launch "$UDID" com.apple.Preferences ;;
  font) simctl ui "$UDID" content_size "${1:?for example large or accessibility-extra-extra-extra-large}" ;;
  appearance) simctl ui "$UDID" appearance "${1:?dark or light}" ;;
  contrast) simctl ui "$UDID" increase_contrast "${1:?enabled or disabled}" ;;
  grant|revoke) simctl privacy "$UDID" "$cmd" "${1:?for example microphone or photos}" "$APP_ID" ;;
  reset-permission) simctl privacy "$UDID" reset "${1:?service}" "$APP_ID" ;;
  push) simctl push "$UDID" "$APP_ID" "$(upload "${1:?payload file}")" ;;
  open) simctl openurl "$UDID" "${1:?url}" ;;
  paste) printf '%s' "${1:?text}" | ssh "$MAC" "xcrun simctl pbcopy $UDID" ;;
  add-media) simctl addmedia "$UDID" "$(upload "${1:?file}")" ;;
  shot)
    out="$(free_name "beast-app-${1:?screen}-ios" png)"
    simctl io "$UDID" screenshot /tmp/beast-qa-shot.png >&2
    scp -q "$MAC:/tmp/beast-qa-shot.png" "$out"
    echo "$out"
    ;;
  record)
    out="$(free_name "beast-app-${1:?name}-ios" mp4)"
    seconds="${2:-10}"
    remote "xcrun simctl io $UDID recordVideo --force /tmp/beast-qa.mp4 & pid=\$!; sleep $(printf '%q' "$seconds"); kill -INT \$pid; wait \$pid" >&2
    scp -q "$MAC:/tmp/beast-qa.mp4" "$out"
    echo "$out"
    ;;
  reset)
    simctl ui "$UDID" content_size large
    simctl ui "$UDID" appearance dark
    simctl ui "$UDID" increase_contrast disabled
    ;;
  *) usage ;;
esac
