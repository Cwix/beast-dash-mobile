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

free_name() {
  local out="$HOME/Downloads/$1-$(date +%F).$2" n=2
  while [ -e "$out" ]; do
    out="$HOME/Downloads/$1-$(date +%F)-$n.$2"
    n=$((n + 1))
  done
  echo "$out"
}

version_code() {
  sed -n 's/^ *versionCode = \([0-9]*\)$/\1/p' "$ROOT/android/app/build.gradle.kts"
}

OTA_BASES="$HOME/.local/share/beast-dash-mobile/ota"

keep_base() {
  mkdir -p "$OTA_BASES/$1-$(version_code)"
  rsync -a "$2/fingerprint.json" "$2/embedded.hbc" "$2/embedded-manifest.json" "$OTA_BASES/$1-$(version_code)/"
  echo "Base files for updates: $OTA_BASES/$1-$(version_code)"
}

newest_base() {
  local base
  base="$(find "$OTA_BASES" -mindepth 1 -maxdepth 1 -name "$1-*" 2>/dev/null | sort | tail -1)"
  [ -n "$base" ] || { echo "No base files of a store build for $1 in $OTA_BASES" >&2; return 1; }
  echo "$base"
}

fx() {
  curl -sf "$FIXTURES/_${1:?switch, for example drop or slow?ms=3000}"
  echo
}

laptop() {
  token="$(curl -sf -H 'content-type: application/json' -d '{"code":"BEAST234","label":"laptop","kind":"tool"}' "$FIXTURES/api/pair" | sed -n 's/.*"token":"\([^"]*\)".*/\1/p')"
  curl -sf -H "authorization: Bearer $token" -H 'content-type: application/json' \
    -d "{\"session\":\"claude-atlas-api\",\"rid\":\"req-permission-1\",\"decision\":\"${1:?allow or deny}\"}" "$FIXTURES/api/hl-answer"
  echo
}
