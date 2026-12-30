#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/build/signed"
ARCHIVE="$WORK/Beast.xcarchive"
APP="$ARCHIVE/Products/Applications/NitroUI.app"
APP_ID=com.milanblaz.beastdash
export PATH="/usr/bin:$PATH:$HOME/.bun/bin"
. "$ROOT/scripts/local.conf"
[ -n "${TEAM_ID:-}" ] || { echo "TEAM_ID is not set in scripts/local.conf" >&2; exit 1; }

value() {
  /usr/libexec/PlistBuddy -c "Print :$2" "$1"
}

check() {
  local bundle entitlements
  codesign --verify --deep --strict "$APP"
  for bundle in "$APP" "$APP/PlugIns/BeastPush.appex"; do
    entitlements="$WORK/$(basename "$bundle").plist"
    codesign -d --entitlements - --xml "$bundle" 2>/dev/null > "$entitlements"
    value "$entitlements" aps-environment > /dev/null
    [ "$(value "$entitlements" keychain-access-groups:0)" = "$TEAM_ID.$APP_ID" ]
    [ "$(value "$bundle/Info.plist" CFBundleShortVersionString)" = 0.3.0 ]
    [ "$(value "$bundle/Info.plist" CFBundleVersion)" = "$BUILD" ]
    echo "Signed: $(value "$bundle/Info.plist" CFBundleIdentifier) 0.3.0 ($BUILD), push $(value "$entitlements" aps-environment), shared keychain group"
  done
  for key in NSAppTransportSecurity NSBonjourServices NSLocalNetworkUsageDescription; do
    if value "$APP/Info.plist" "$key" > /dev/null 2>&1; then
      echo "$key is in the release Info.plist" >&2
      exit 1
    fi
  done
}

case "${1:-}" in
  archive)
    BUILD="$(date +%s)"
    rm -rf "$WORK"
    mkdir -p "$WORK"
    xcodebuild archive -quiet \
      -project "$ROOT/ios/NitroUI.xcodeproj" \
      -scheme NitroUI \
      -destination 'generic/platform=iOS' \
      -archivePath "$ARCHIVE" \
      -allowProvisioningUpdates \
      DEVELOPMENT_TEAM="$TEAM_ID" \
      CURRENT_PROJECT_VERSION="$BUILD"
    check
    OBJECTS="$(xcodebuild -showBuildSettings -project "$ROOT/ios/NitroUI.xcodeproj" -scheme NitroUI 2>/dev/null | sed -n 's/^ *OBJROOT = //p' | head -1)"
    OTA="$OBJECTS/ArchiveIntermediates/NitroUI/IntermediateBuildFilesPath/NitroUI.build/Release-iphoneos/NitroUI.build/DerivedSources/ota"
    cmp "$OTA/fingerprint.json" "$APP/fingerprint.json"
    cp -R "$OTA" "$WORK/ota"
    ;;
  upload)
    [ -d "$ARCHIVE" ] || { echo "No archive: run scripts/ios.sh archive first" >&2; exit 1; }
    [ -z "${ASC_KEY_ID:-}" ] || [ -n "${ASC_ISSUER_ID:-}" ] || { echo "ASC_KEY_ID is set but ASC_ISSUER_ID is not, set it in scripts/local.conf" >&2; exit 1; }
    cat > "$WORK/ExportOptions.plist" <<PLIST
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>method</key>
	<string>app-store-connect</string>
	<key>destination</key>
	<string>upload</string>
	<key>teamID</key>
	<string>$TEAM_ID</string>
	<key>signingStyle</key>
	<string>automatic</string>
	<key>manageAppVersionAndBuildNumber</key>
	<false/>
</dict>
</plist>
PLIST
    AUTH=(-allowProvisioningUpdates)
    [ -z "${ASC_KEY_ID:-}" ] || AUTH+=(
      -authenticationKeyPath "$HOME/.appstoreconnect/private_keys/AuthKey_$ASC_KEY_ID.p8"
      -authenticationKeyID "$ASC_KEY_ID"
      -authenticationKeyIssuerID "$ASC_ISSUER_ID"
    )
    xcodebuild -exportArchive \
      -archivePath "$ARCHIVE" \
      -exportPath "$WORK/export" \
      -exportOptionsPlist "$WORK/ExportOptions.plist" \
      "${AUTH[@]}"
    echo "Uploaded build $(value "$APP/Info.plist" CFBundleVersion)"
    ;;
  *)
    echo "Usage: scripts/ios-sign.sh archive|upload" >&2
    exit 1
    ;;
esac
