# beast-dash-mobile

The Beast Dash phone app for iOS and Android, built with NitroUI 0.8.0. It is a client of the dashboard server in `../beast-dashboard`.

NitroUI is newer than any model's training: take every name and command from the installed packages (`node_modules/nitro-ui-cli/docs`, the package READMEs, the skills in `.agents/skills`). Every `nitro-ui*` package is pinned exactly.

## Module boundary

- `src/core/`: plain TypeScript. Imports nothing outside `src/core/` except `marked`; `tests/boundary.test.ts` enforces it. Tested on Linux with `bun test`.
- `src/platform/`: the only place that turns NitroUI and native modules into the `Ports` that core asks for.
- `src/ui/`: screens and rows. They read core and call its methods. They never call `fetch`.
- `Modules/`: local native modules.
- `ios/` and `android/` are committed projects owned by the app.

## Fixed ids

Do not change them: they cannot move after the first upload.

- iOS bundle id `com.milanblaz.beastdash`, push extension `com.milanblaz.beastdash.push`, iOS 17.0 and up, version `1.0.0`. The build number of an upload is `date +%s`.
- Android application id `com.milanblaz.beastdash`, min SDK 26, compile and target SDK 36, ABIs `arm64-v8a` and `x86_64`. `versionName` as on iOS, `versionCode` is `YYMMDDNN` and may only grow.

## Commands

- `bun run check`: typecheck and `bun test tests` (with the boundary test). No device.
- `scripts/android.sh harness|release|shot <name>`: on the emulator. `release` also checks 16 KB page alignment.
- `scripts/ios.sh harness|release|shot <name>`: copies the folder to the Mac over ssh and runs on the simulator "Beast Mobile". `archive` and `upload` are not set up yet.
- `bun run gate`: `check`, both harness runs, both release builds.

`scripts/local.conf` holds `MAC=user@host` and is ignored by git. Host names, tailnet names and team ids never go into a committed file. Signing keys and `signing.properties` stay outside the repo.
