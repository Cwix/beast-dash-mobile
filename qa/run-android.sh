#!/usr/bin/env bash
set -euo pipefail

QA="$(cd "$(dirname "$0")" && pwd)"
[ -n "${BD_LOCKED:-}" ] || exec env BD_LOCKED=1 flock -o /tmp/beast-mobile-android.lock "$QA/run-android.sh" "$@"

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export PATH="$ANDROID_HOME/platform-tools:$PATH"
APP_ID=com.milanblaz.beastdash
AVD=medium_phone
PORT="${PORT:-8799}"
FIXTURES="http://127.0.0.1:$PORT"
[ "$PORT" != 8787 ] || { echo "8787 is the live dashboard" >&2; exit 1; }

usage() {
  cat >&2 <<'EOF'
Usage: qa/run-android.sh <command> [args]
  install <apk> | uninstall | wipe | start | stop | restart | home | front | kill | force-stop
  back | enter | recents | lock | wake | tap <x> <y> | swipe <x1> <y1> <x2> <y2> [ms] | type <text> | flings <seconds>
  airplane on|off | wifi on|off | data on|off | doze on|off
  font <scale> | size small|tablet|reset | rotate portrait|landscape
  grant|revoke <permission> | reverse <port> | unreverse
  gfx-reset | gfx | record <name> [seconds] | shot <screen> | labels | logs | push-file <file>
  fx <switch> | laptop allow|deny
  reset | device-help
EOF
  exit 1
}

running() {
  for serial in $(adb devices | awk '$1 ~ /^emulator-/ && $2 == "device" { print $1 }'); do
    if [ "$(adb -s "$serial" emu avd name | head -1 | tr -d '\r')" = "$AVD" ]; then
      echo "$serial"
      return
    fi
  done
}

device() {
  SERIAL="${SERIAL:-$(running)}"
  if [ -z "$SERIAL" ]; then
    "$HOME/bin/emu" "$AVD" >&2
    for _ in $(seq 1 120); do
      SERIAL="$(running)"
      [ -z "$SERIAL" ] || break
      sleep 2
    done
  fi
  [ -n "$SERIAL" ] || { echo "The emulator $AVD did not start" >&2; exit 1; }
  timeout 300 adb -s "$SERIAL" shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 1; done'
}

on() { adb -s "$SERIAL" "$@"; }
sh_() { on shell "$@"; }

free_name() {
  local out="$HOME/Downloads/$1-$(date +%F).$2" n=2
  while [ -e "$out" ]; do
    out="$HOME/Downloads/$1-$(date +%F)-$n.$2"
    n=$((n + 1))
  done
  echo "$out"
}

start_app() { sh_ am start -W -n "$APP_ID/.MainActivity"; }

toggle() {
  case "$1" in
    on) echo enable ;;
    off) echo disable ;;
    *) usage ;;
  esac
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

device

case "$cmd" in
  install) on install -r "${1:?apk}" ;;
  uninstall) on uninstall "$APP_ID" ;;
  wipe) sh_ pm clear "$APP_ID" ;;
  start|front) start_app ;;
  stop|force-stop) sh_ am force-stop "$APP_ID" ;;
  restart) sh_ am force-stop "$APP_ID" && start_app ;;
  home) sh_ input keyevent KEYCODE_HOME ;;
  kill)
    sh_ input keyevent KEYCODE_HOME
    sleep 2
    sh_ am kill "$APP_ID"
    ! sh_ pidof "$APP_ID" || { echo "The app is still running" >&2; exit 1; }
    ;;
  back) sh_ input keyevent KEYCODE_BACK ;;
  enter) sh_ input keyevent KEYCODE_ENTER ;;
  recents) sh_ input keyevent KEYCODE_APP_SWITCH ;;
  lock) sh_ input keyevent KEYCODE_SLEEP ;;
  wake) sh_ input keyevent KEYCODE_WAKEUP && sh_ wm dismiss-keyguard ;;
  tap) sh_ input tap "${1:?x}" "${2:?y}" ;;
  swipe) sh_ input swipe "${1:?x1}" "${2:?y1}" "${3:?x2}" "${4:?y2}" "${5:-300}" ;;
  type)
    text="${1:?text}"
    sh_ input text "$(printf '%q' "${text// /%s}")"
    ;;
  flings)
    read -r w h < <(sh_ wm size | tail -1 | sed 's/.*: //' | tr 'x\r' '  ')
    end=$(($(date +%s) + ${1:?seconds}))
    while [ "$(date +%s)" -lt "$end" ]; do
      for _ in 1 2 3; do sh_ input swipe $((w / 2)) $((h * 3 / 10)) $((w / 2)) $((h * 7 / 10)) 80; done
      for _ in 1 2 3; do sh_ input swipe $((w / 2)) $((h * 7 / 10)) $((w / 2)) $((h * 3 / 10)) 80; done
    done
    ;;
  airplane) sh_ cmd connectivity airplane-mode "$(toggle "${1:-}")" ;;
  wifi) sh_ svc wifi "$(toggle "${1:-}")" ;;
  data) sh_ svc data "$(toggle "${1:-}")" ;;
  doze)
    case "${1:-}" in
      on) sh_ dumpsys battery unplug && sh_ dumpsys deviceidle force-idle ;;
      off) sh_ dumpsys deviceidle unforce && sh_ dumpsys battery reset ;;
      *) usage ;;
    esac
    ;;
  font) sh_ settings put system font_scale "${1:?scale, 1.0 to 2.0}" ;;
  size)
    case "${1:-}" in
      small) sh_ wm size 720x1280 && sh_ wm density 320 ;;
      tablet) sh_ wm size 1600x2560 && sh_ wm density 320 ;;
      reset) sh_ wm size reset && sh_ wm density reset ;;
      *) usage ;;
    esac
    ;;
  rotate)
    case "${1:-}" in
      portrait) turn=0 ;;
      landscape) turn=1 ;;
      *) usage ;;
    esac
    sh_ settings put system accelerometer_rotation 0
    sh_ settings put system user_rotation "$turn"
    ;;
  grant|revoke) sh_ pm "$cmd" "$APP_ID" "android.permission.${1:?for example POST_NOTIFICATIONS or RECORD_AUDIO}" ;;
  reverse) on reverse "tcp:${1:?port}" "tcp:$1" ;;
  unreverse) on reverse --remove-all ;;
  gfx-reset) sh_ dumpsys gfxinfo "$APP_ID" reset >/dev/null ;;
  gfx) sh_ dumpsys gfxinfo "$APP_ID" | grep -E 'Total frames|Janky frames|percentile' ;;
  record)
    out="$(free_name "beast-app-${1:?name}-android" mp4)"
    sh_ screenrecord --time-limit "${2:-10}" /sdcard/beast-qa.mp4
    on pull /sdcard/beast-qa.mp4 "$out" >/dev/null
    sh_ rm /sdcard/beast-qa.mp4
    echo "$out"
    ;;
  shot)
    out="$(free_name "beast-app-${1:?screen}-android" png)"
    on exec-out screencap -p >"$out"
    echo "$out"
    ;;
  labels)
    sh_ uiautomator dump /sdcard/beast-qa.xml >/dev/null
    on exec-out cat /sdcard/beast-qa.xml | tr '>' '\n' | sed -n 's/.* text="\([^"]*\)".*content-desc="\([^"]*\)".*clickable="true".*bounds="\([^"]*\)".*/\3 text="\1" label="\2"/p'
    sh_ rm /sdcard/beast-qa.xml
    ;;
  logs) on logcat -d --pid="$(sh_ pidof "$APP_ID" | tr -d '\r')" ;;
  push-file)
    file="${1:?file}"
    on push "$file" "/sdcard/Download/$(basename "$file")"
    sh_ am broadcast -a android.intent.action.MEDIA_SCANNER_SCAN_FILE -d "file:///sdcard/Download/$(basename "$file")" >/dev/null
    ;;
  reset)
    sh_ cmd connectivity airplane-mode disable
    sh_ svc wifi enable
    sh_ svc data enable
    sh_ dumpsys deviceidle unforce
    sh_ dumpsys battery reset
    sh_ settings put system font_scale 1.0
    sh_ settings put system accelerometer_rotation 0
    sh_ settings put system user_rotation 0
    sh_ wm size reset
    sh_ wm density reset
    on reverse --remove-all
    ;;
  device-help)
    for tool in input 'cmd connectivity' svc wm am pm settings 'dumpsys gfxinfo -h' 'dumpsys deviceidle' 'screenrecord --help' 'uiautomator' 'logcat --help'; do
      echo "== $tool"
      case "$tool" in
        *-h|*help) sh_ "$tool" 2>&1 || true ;;
        *) sh_ "$tool help" 2>&1 || true ;;
      esac
    done
    ;;
  *) usage ;;
esac
