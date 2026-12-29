# Beast Dash mobile

The Beast Dash phone app ("Beast") for iPhone and Android, built with NitroUI 0.8.0. It is a native client of a Beast
Dash server: an overview with plans, and the chats, with send, queue, stop, side chat, photos and files, dictation,
Allow/Deny, questions, new chat and push. It also shows the server's Downloads folder and saves files from it to the
phone. It connects over Tailscale and HTTPS, paired with a code or a QR code. Everything else stays on the web dashboard.

## Layout

| Path | What is there |
|---|---|
| `src/core/` | plain TypeScript, with the demo in `demo.ts` and `demo/` |
| `src/platform/` | NitroUI and native modules turned into the `Ports` that core asks for |
| `src/ui/` | screens and rows |
| `Modules/` | local native modules |
| `ios/`, `android/` | committed native projects owned by the app |
| `scripts/` | device and release scripts |
| `tests/` | `bun test` tests, device harness tests, end-to-end tests |
| `tools/`, `fixtures/` | fixture server and its data |

The import rules between these are in [CLAUDE.md](CLAUDE.md#module-boundary).

## Setup

- `bun install`.
- For iOS, `scripts/local.conf` with `MAC=user@host` of a Mac you can reach over ssh, and `TEAM_ID` for a signed
  archive. It is ignored by git; see [CLAUDE.md](CLAUDE.md#commands) for the other keys.
- Before SDK work, see [AGENTS.md](AGENTS.md).

## Build and test

| Command | What it does |
|---|---|
| `bun run check` | typecheck and `bun test tests`. No device. |
| `scripts/android.sh harness` | harness tests on the emulator |
| `scripts/android.sh release` | release APK, 16 KB page check, install and start on the emulator |
| `scripts/ios.sh harness` | harness tests on the simulator, on the Mac |
| `scripts/ios.sh release` | release build on the simulator |
| `scripts/ios.sh test` | Swift tests in `ios/Tests` |
| `scripts/android.sh shot <name>`, `scripts/ios.sh shot <name>` | screenshot into `~/Downloads` |
| `bun run gate` | `check`, both harness runs, both release builds |

The harness runs leave out the `upload` test, which needs a person: add `harness upload` to the command to run it.

## Release

The app is in testing only: TestFlight and Google Play testing.

The version stays the same, so users learn about an update from **What's new**. Before an upload raise `versionCode` and
add an entry with the same number at the top of `RELEASES` in `src/core/news.ts` (a test compares them), in words a user
understands. Put the same text into "What to Test" of TestFlight and the release notes of Google Play.

| Platform | Steps |
|---|---|
| iOS | `scripts/ios.sh archive`, then `scripts/ios.sh upload`, which sends that archive to TestFlight |
| Android | `scripts/android.sh bundle` makes the signed AAB; upload it in the Play Console |

The upload pushes the tag `build-<versionCode>`. When no GitHub release exists for it after 15 minutes, a workflow publishes
one from `news.ts` and announces it in Slack.

Signing keys and `signing.properties` stay outside the repo. Versions, build numbers and the ids that must not change
are in [CLAUDE.md](CLAUDE.md#fixed-ids).

## Fixture server

`node tools/fixtures.js [port]` serves made-up chats on `127.0.0.1` (port 8799 by default, pairing code `BEAST234`).
Tests use it, or the throwaway copy of the dashboard that `tools/real-server.ts` starts from `../beast-dashboard`, and
never a live dashboard.

## Demo mode

**Try the demo** on the connect screen opens the app with made-up chats and no server. Notifications are not available
in it. **Leave demo** in Settings goes back.

## Contributing

Fork the repo, make a branch and open a pull request. Small, focused fixes are the easiest to merge. For anything
bigger, open an [issue](https://github.com/zbla92/beast-dash-mobile/issues) first.

You need [Bun](https://bun.sh), and no dashboard: the fixture server and the demo stand in for one. Run `bun run check`
before you open the pull request. For a change on a screen, also run the app with `bun start` and
`bun run android --device <serial>`, or `bun run ios --device <UDID>` on a Mac with Xcode, and add a screenshot. Leave
the version, the build numbers and the ids as they are.

The server is a separate repo: [beast-dashboard](https://github.com/zbla92/beast-dashboard).

## License

[MIT](LICENSE).
