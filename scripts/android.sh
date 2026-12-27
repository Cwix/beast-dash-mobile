#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
[ -n "${BD_LOCKED:-}" ] || exec env BD_LOCKED=1 flock -o /tmp/beast-mobile-android.lock "$ROOT/scripts/android.sh" "$@"

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export PATH="$HOME/.bun/bin:$ANDROID_HOME/platform-tools:$PATH"
APP_ID=com.milanblaz.beastdash
AVD=medium_phone
BUILD_TOOLS="$ANDROID_HOME/build-tools/36.0.0"
READELF="$ANDROID_HOME/ndk/29.0.14206865/toolchains/llvm/prebuilt/linux-x86_64/bin/llvm-readelf"
cd "$ROOT"

running() {
  for serial in $(adb devices | awk '$1 ~ /^emulator-/ && $2 == "device" { print $1 }'); do
    if [ "$(adb -s "$serial" emu avd name | head -1 | tr -d '\r')" = "$AVD" ]; then
      echo "$serial"
      return
    fi
  done
}

device() {
  SERIAL="$(running)"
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

check_pages() {
  local apk="$1" libs abis lib align
  "$BUILD_TOOLS/zipalign" -c -P 16 4 "$apk"
  libs="$(mktemp -d)"
  unzip -q "$apk" 'lib/*' -d "$libs"
  abis="$(ls "$libs/lib" | sort | tr '\n' ' ')"
  [ "$abis" = "arm64-v8a x86_64 " ] || { echo "Unexpected ABIs: $abis" >&2; exit 1; }
  for lib in "$libs"/lib/*/*.so; do
    for align in $("$READELF" -lW "$lib" | awk '$1 == "LOAD" { print $NF }'); do
      (( align >= 0x4000 )) || { echo "Not aligned to 16 KB: ${lib#"$libs"/} ($align)" >&2; exit 1; }
    done
  done
  echo "16 KB pages: $(ls "$libs"/lib/*/*.so | wc -l) libraries aligned, ABIs $abis"
  rm -rf "$libs"
}

case "${1:-}" in
  harness)
    device
    # A release build has the upload key's signature, and the debug build cannot replace it.
    adb -s "$SERIAL" shell run-as "$APP_ID" true 2>/dev/null || adb -s "$SERIAL" uninstall "$APP_ID" >/dev/null || true
    [ $# -gt 1 ] || set -- harness '^(?!.*/upload)'
    bun run nitro-ui test --platform android --device "$SERIAL" "${@:2}"
    ;;
  release)
    bun run nitro-ui android --build-only --release
    APK="$(bun -e 'console.log((await Bun.file(".nitro/android/apks/release.json").json()).elements[0].outputFile)')"
    check_pages "$APK"
    device
    adb -s "$SERIAL" install -r "$APK" || { adb -s "$SERIAL" uninstall "$APP_ID"; adb -s "$SERIAL" install "$APK"; }
    adb -s "$SERIAL" shell am start -W -S -n "$APP_ID/.MainActivity"
    echo "Release APK: $APK"
    ;;
  bundle)
    bun run nitro-ui prepare
    (cd android && ./gradlew :app:bundleRelease)
    AAB="$ROOT/android/app/build/outputs/bundle/release/app-release.aab"
    jarsigner -verify "$AAB" | grep -q '^jar verified' || { echo "The bundle is not signed" >&2; exit 1; }
    echo "Release bundle: $AAB"
    ;;
  shot)
    [ -n "${2:-}" ] || { echo "Usage: scripts/android.sh shot <name>" >&2; exit 1; }
    device
    OUT="$HOME/Downloads/$2-$(date +%F).png"
    N=2
    while [ -e "$OUT" ]; do
      OUT="$HOME/Downloads/$2-$(date +%F)-$N.png"
      N=$((N + 1))
    done
    adb -s "$SERIAL" exec-out screencap -p > "$OUT"
    echo "$OUT"
    ;;
  *)
    echo "Usage: scripts/android.sh harness|release|bundle|shot <name>" >&2
    exit 1
    ;;
esac
