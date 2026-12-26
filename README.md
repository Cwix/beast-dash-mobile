# Beast Dash mobile

The Beast Dash phone app ("Beast") for iOS and Android, built with NitroUI 0.8.0. It is a native client of a Beast Dash
server: the list of chats and the chats, with send, queue, stop, photos and files, dictation, Allow/Deny, questions, new
chat and push. It connects over Tailscale and HTTPS, paired with a code. Everything else stays on the web dashboard.

## Setup

- `bun install`. Every `nitro-ui*` package is pinned exactly.
- `scripts/local.conf` with `MAC=user@host`, for the iOS scripts. It is ignored by git. Host names, tailnet names and
  team ids never go into a committed file. Signing keys and `signing.properties` stay outside the repo.

## Build and test

| Command | What it does |
|---|---|
| `bun run check` | typecheck and `bun test tests`, with the module boundary test. No device. |
| `scripts/android.sh harness` | harness tests on the emulator, without `upload`, which needs a person: `scripts/android.sh harness upload` |
| `scripts/android.sh release` | release APK, 16 KB page check, install and start on the emulator |
| `scripts/android.sh shot <name>` | screenshot of the emulator into `~/Downloads` |
| `scripts/ios.sh harness` | copies the folder to the Mac over ssh, harness tests on the simulator "Beast Mobile" |
| `scripts/ios.sh release` | the same copy, release build on the simulator |
| `scripts/ios.sh shot <name>` | screenshot of the simulator into `~/Downloads` |
| `bun run gate` | `check`, both harness runs, both release builds |

## Release

- iOS: `scripts/ios.sh archive` and `scripts/ios.sh upload` sign a build and send it to TestFlight.
- Android: the release APK comes from `scripts/android.sh release`. There is no command for a Play bundle yet.
- Version `0.3.0` on both. The iOS build number is `date +%s`; the Android `versionCode` is `YYMMDDNN` and may only
  grow.
- The ids are fixed after the first upload: `com.milanblaz.beastdash` (iOS and Android) and
  `com.milanblaz.beastdash.push` (iOS push extension).

## Layout

| Path | What is there |
|---|---|
| `src/core/` | plain TypeScript; imports nothing outside itself except `marked` |
| `src/platform/` | the only place that turns NitroUI and native modules into the `Ports` that core asks for |
| `src/ui/` | screens and rows; they read core and call its methods, never `fetch` |
| `Modules/` | local native modules |
| `ios/`, `android/` | committed native projects owned by the app |
| `scripts/` | device scripts |
| `tests/` | tests run by `bun test`, and the harness tests |
| `tools/`, `fixtures/` | fixture server and its data; tests never use a live dashboard |
