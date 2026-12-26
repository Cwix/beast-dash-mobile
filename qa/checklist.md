# T23: full test on both platforms

Result per platform: `ok`, `FAIL <note>` or `n/a`. Nothing stays empty.

**Where**: E = Android emulator, S = iOS simulator, P = real phone only. "E S" can be done on both without a phone.
**Commands**: `A` = `qa/run-android.sh`, `I` = `qa/run-ios.sh`. `fx x` is the same as `curl http://127.0.0.1:8799/_x`.

## Setup

1. Fixture server, in the app repo: `node tools/fixtures.js 8799`. Restart it before each section: chats, pairings and switches reset only then. Never port 8787.
2. Emulator address: `http://10.0.2.2:8799`. Do not use `A reverse` for the fixture server: a reversed port goes over adb and stays up in airplane mode.
3. Simulator address: `http://127.0.0.1:8799`, after `I tunnel 8799`. `I untunnel 8799` at the end.
4. Pairing codes: `BEAST234` works, `EXPD2345` is expired, `FULL2345` says too many devices. 30 wrong codes give "too many tries".
5. Real server copy (steps marked R): `bun qa/real-server.ts`. It prints the address and a code. Emulator: `A reverse <port>` and address `http://127.0.0.1:<port>` (the server refuses the host `10.0.2.2`). Simulator: `I tunnel <port>`.
6. Release builds take HTTPS only, and the fixture server is plain HTTP. See "Open before the run".
7. After a run: `A reset`, `I reset`.

## A. Connect and pairing

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 1 | Fresh install, open ("Connect to Beast Dash"). In "Address" enter a wrong address (`abc def`), then an unreachable one, then `http://` in a release build, and tap "Connect". | none | A clear message for each: not a web address, can't reach, must start with https. | E S | FAIL `abc def` says "Can't reach", not "not a web address"; unreachable ok; https part not run | not run |
| 2 | Enter the address with `EXPD2345`, then `FULL2345` in "Pairing code". | none | "Wrong or expired code", then "Too many paired devices". The address stays filled. | E S | ok | not run |
| 3 | Enter `BEAST234`. | none | "Connecting…", then the "Chats" list opens with "Live". | E S | ok | ok |
| 4 | `A restart` / `I restart`. | none | No second pairing, the list comes back. | E S | | |
| 5 | Open with the server asking for a newer app; then the same with an older server. | `fx 'api?api=5&apiMin=2'`, then `fx 'api?api=0'` (check `MIN_SERVER_API` first), restart the app each time | "Update the app" with "Try again" and "Open in browser", nothing is sent; then "Update the server". `fx posts` stays empty. | E S | | |

## B. List and states

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 6 | Look at the list, compare with `~/Downloads/beast-web-ref-chat-list-*.png`. `shot list`. | none | Name, state word with colour, age. Order is fixed, not by state. Waiting chats are marked. Touch targets at least 44 pt. | E S | | |
| 7 | R: with no chats yet, open the app. | R | An empty list that says so, no spinner that never ends. | E S | | |
| 8 | R: `chat hello`, then `label <session> <120 characters without spaces>`. | R | The long name is cut or wraps, nothing overlaps, back and menu stay reachable. | E S | | |
| 9 | `A home`, wait 60 min (`I home` on the simulator), then front. Lock the phone for an hour on a real one. | none | Old data is marked stale first (grey dots, "Connecting… showing saved data · saved <time>"), "Live" within 2 s, nothing old shown as live. | E S P | | |
| 10 | `A kill`, `A airplane on`, `A start`. Simulator: `I stop`, `I untunnel 8799`, `I start`. | none | Last list and last chats from the device, "Connecting… showing saved data" or "Offline", grey dots. Back online it becomes "Live" by itself. | E S | | |
| 11 | With the list open: `A airplane on`, 60 s, `off`. Simulator: untunnel, 60 s, tunnel. Real phone: airplane mode. | none | "Offline", then "Live" again without a tap. | E S P | | |
| 12 | With a chat open: `A wifi off` (moves to mobile data), then `on`. Real phone: leave Wi-Fi for mobile data and back. | none | Reconnects, no stuck answer, no doubled text. | E P | | |
| 13 | Open a chat, then make the streams silent. Wait 60 s. | `fx hang` | Within 45 s (events) and 40 s (live) the link stops saying "Live" and a new connection is made. | E S | | |
| 14 | Cut the streams; then lose one patch. | `fx drop`, then `fx gap` | Retry after 1, 2, 5, 10 s. After the gap the list is right again (full state), states match the web. | E S | | |

## C. Long chat and rendering

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 15 | Open `atlas-shop` (2000 turns) with and without cache. | none | Opens at the end; under 300 ms from cache, under 1 s without. | E S P | | |
| 16 | Scroll up and fling while older turns load, 10 pages (`A flings 30`). | `fx 'slow?ms=1500'` | The row under the finger does not jump (at most 1 pt). No duplicate or missing numbers. Past the file boundary (turn 600) it continues. | E S P | | |
| 17 | Open `tide-table` (200 KB answer), scroll through it. | none | No freeze over 100 ms, headings and lists right. | E S P | | |
| 18 | `A gfx-reset`, `A flings 30`, `A gfx` on the release build in `atlas-shop`. | none | 95th percentile at most 16 ms, at most 5 % late frames. | E | | n/a |
| 19 | Open `atlas-shop #2`. Compare with the `chat-markdown` and `chat-code` reference pictures. Scroll code and table sideways, tap "Copy" on a code block and "Copy table", long press a message, tap a link, open a tool line and "Close" it. | none | Bold, italic, lists, quote, table, code right; image loads without moving the list; copy puts the exact text; only http/https links open. | E S | | |

## D. Live answer

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 20 | Open `Search with filters` (it starts streaming) and stay at the end. | none | Text grows, tools appear, "working · <time>" under the answer; the finished turn replaces it with no flash and no double text. | E S | | |
| 21 | Send a message, scroll up while the answer grows. A row above changes height: open a tool line. Then tap the back-to-end button. | none | What is being read moves 0 pt; the button returns to the end and follows again. | E S P | | |
| 22 | In the middle of an answer cut the stream. Then again in the middle of another one go `home` for 30 s and back. | `fx drop` | The new snapshot replaces the live text, nothing doubled or stuck; the finished turn is there. | E S | | |
| 23 | R: `/clear` sent during an answer. | R | The old turn and its live text go away, no error. If the copy cannot produce it, mark `n/a` and name the unit test in `tests/live.test.ts`. | E S | | |

## E. Send, queue, stop, drafts

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 24 | Type in one chat, go to another, come back, `restart`. | none | One draft per chat, kept. Box grows to 6 lines then scrolls; compare with the `composer` reference. Text readable on dark. | E S | | |
| 25 | `fx 'posts?clear=1'`, double tap "Send". Then send the same text twice on purpose. | `fx 'slow?ms=3000'` | Double tap gives one write. Sending twice on purpose gives two. | E S | | |
| 26 | Send with the answer lost; then lost and not taken. | `fx lost`, then `fx 'lost?taken=0'` | First: "Not confirmed" and then "sent" from the transcript, one write in `fx posts`. Second: stays "Not confirmed" until "Send again". Never repeated by itself. | E S | | |
| 27 | Send, and at once `A force-stop` / `I kill`. Start again. | `fx 'slow?ms=5000'` | The message and draft survive; no second write by itself. | E S | | |
| 28 | Send with a server error. | `fx 'fail?status=409'`, then `fx fail` | Marked "not sent" or the error shows in red above the box, the text is back in the box, nothing lost. | E S | | |
| 29 | While a chat works: tap "Send"; long press "Send" to queue two; "Send now", "Edit", "Remove" on queued rows; tap "Stop". | none | Each does what it says, one write each, "Stop" is separate from "Send". | E S | "Stop" ok, one write; queue rows not run | "Stop" ok, one write; queue rows not run |
| 30 | With a draft, take the token away. | `fx unpair` | Connect screen, address kept. After `BEAST234` the draft is still there. | E S | address kept, pairs again; draft not run | address kept, pairs again; draft not run |

## F. Requests and questions

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 31 | `atlas-api`: read the request, tap "Allow". Restart the server, type in "Message with Deny (optional)" and tap "Deny". | none | Whole command readable; one `/api/hl-answer` with the right `rid` each time. | E S | ok | FAIL the keyboard hides the message field and "Deny" until you scroll; both writes right |
| 32 | `Plan the new docs site`: pick several, one choice, "Your own answer", tap "Send answers". Also "Skip". | none | All answers in one write, matching what was picked. | E S | picks and "Send answers" ok, one write; own answer and "Skip" not run | picks and "Send answers" ok, one write; own answer and "Skip" not run |
| 33 | Keep the request on screen, answer it from the "laptop", then tap the old button. Repeat with the write failing as answered. | `A laptop allow` / `I laptop allow`; `fx 'fail?status=409&error=no%20such%20request'` | The card changes at once, a late tap does nothing; 409 shows "Already answered". | E S | | |
| 34 | `atlas-api` with its request on screen: (a) cut the connection and wait until it is live again; (b) replace the request with a finger over Allow, then tap; (c) stop the chat's runner, then bring it back; (d) remove the chat. Restart the server after (d). | (a) `fx hang`; (b) `fx ask`; (c) `fx gone`, then `fx 'gone?back=1'`; (d) `fx 'gone?forgotten=1'` | (a) "Allow" and "Deny" are off until the link is "Live" again. (b) The new command replaces the old card; a tap meant for the old one never allows the new one, so `fx posts` has no `/api/hl-answer` with the new `rid` until it is tapped on purpose. (c) "Allow" and "Deny" are off while it is gone, and the same request is back after it. (d) The chat leaves the list, no crash and no endless spinner. | E S | | |

## G. Photos, files, voice, new chat, settings

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 35 | Tap "+", then "Photos" for a 12 MP photo and "Files" for a 60 MB file (`A push-file`, `I add-media` for the photo), tap "Send". "Cancel" one send, make one upload fail and tap "Try again". | `fx fail` before an upload | Progress shown, send waits, retry works, text kept, image reduced to 1568 px JPEG without location. | E S | | |
| 36 | Tap "+", then "Camera", and take a photo. Refuse the permission once. | none | Photo attaches; a refusal explains itself, no crash. | E P | | |
| 37 | Dictate: tap "Mic", talk, tap "Stop mic". Do it while the chat is working too, so "Stop" shows next to it. With a failing server; then with a call or `home` in the middle; then a very short one. | `fx 'fail?status=503'` | Text lands in the box; 503 offers "Try again" with the recording kept; short one sends nothing. The emulator has no audio input. | P | | |
| 38 | "New chat": search in "Find a project…", pick, "Start in <project>", with and without "First message (optional)". Then "Menu": "Rename" and "Save name", "Copy last answer", "Open in browser". | none | One `/api/chat-new`, last used project first; menu actions work (rename needs R to show the new name). | E S | | |
| 39 | "Settings": version, "Open the web dashboard", "Disconnect", then "Delete and disconnect" (try "Cancel" once). | none | Back to the connect screen; no token left; push off. | E S | | |

## H. Sizes, input, back, accessibility

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 40 | Steps 6, 19, 24, 31 again at small and tablet width (`A size small`, `A size tablet`; `I types`, then `SIMULATOR=... SIMULATOR_TYPE=...`), and `A rotate landscape`. | none | Nothing cut off or unreachable. Rotation keeps place and draft. | E S | | |
| 41 | Largest text: `A font 2.0`, `I font accessibility-extra-extra-extra-large`. Steps 6, 24, 31, 32. | none | Readable, buttons reachable, long command scrolls. | E S | | |
| 42 | Keyboard: open it on a chat scrolled up, switch keyboard language, attach a hardware keyboard, record with `record`. | none | Gap to the text box at most 1 pt at rest, 8 pt moving; the read position holds. | E S P | | |
| 43 | Android: Back with the keyboard open, on the chat, on the list, 20 times. iOS: swipe back during a scroll. | none | Keyboard first, then list, then out; same chat and draft on return. | E S P | | |
| 44 | TalkBack and VoiceOver on "Send", "Stop", "Stop mic", "Allow", "Deny". `A labels` lists the labels without TalkBack. | none | Each is read with a clear name and works with a double tap. | E (labels) P | | |

## I. Push (T19, T20, T21)

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 45 | Open the first chat, or tap "Turn notifications on" in "Settings"; refuse once, then allow. | R | Asked at the right moment; a device entry on the server. | E P | | |
| 46 | Send a request push with the app open on that chat, open elsewhere, in background, killed. Tap it. | R, or `I push <payload from lib/apns.js>` | No push for the chat on screen; a tap opens the right chat; Back goes to the list. | E P (S: tap only) | | |
| 47 | Locked phone: Allow, Deny, reply from the notification. Then for a request already answered on the laptop. | R | Needs unlock, one answer with `since`; the old one shows a failure notification. | E P | | |
| 48 | `A doze on`, push; `A wipe` then pair again; pair to a second server copy. | R | Push arrives or late but arrives; a new endpoint replaces the old; the other server's push still decrypts or is cleanly gone. | E P | | |
| 49 | iPhone: update over the old shell without pairing again, then pair; remove the old device entry in the web Settings. | R | Before pairing no crash and no wrong answer; push keeps working for the new entry. | P | n/a | |
| 50 | Phone without Play services. | R | Settings says push is not possible. | P (or an AOSP image, not set up) | | n/a |

## J. Demo

Run on a fresh install with no server. No fixture server is needed.

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 51 | On "Connect to Beast Dash" tap "Try the demo". | none | The "Chats" list opens with "Demo", "Leave demo", "Live" and the demo chats. No permission prompt for notifications. | E S | | |
| 52 | Open "Add a weekly forecast", let the answer finish. Type a message and tap "Send". | none | "Demo" and "Leave demo" stay on the chat, the answer grows and finishes. No "Menu", "+" or "Mic". | E S | | |
| 53 | Open "Add due dates to tasks", tap "Allow". In "Sort photos into folders" answer both questions and tap "Send answers". | none | The card closes and the chat goes on by itself. | E S | | |
| 54 | Open "Settings" in the demo. | none | "Leave demo" is there. No notifications button, "Open the web dashboard" or "Disconnect". | E S | | |
| 55 | Tap "Leave demo" while an answer is growing, then "Try the demo" again. Repeat from the list and from "Settings". | none | One tap goes back to "Connect to Beast Dash". The new demo starts clean: no sent messages or drafts from before. No crash. | E S | | |
| 56 | After leaving the demo, pair with `BEAST234` (step 3). | fixture server | Only the server's chats, no demo chat, draft or name. Notifications work as in step 45. | E S | | |
| 57 | `A airplane on` (real phone: airplane mode), release build, then steps 51, 52, 53 and 55. | none | The same as online, never "Offline". | E P | | |

## Open before the run

- Release builds are HTTPS only. For steps against the fixture server use a debug build, or put the server behind a real certificate (`tailscale serve` on a spare port, which needs the owner's go). Steps 1 (last part), 15, 18 and 42 must be on the release build.
- A real phone needs that HTTPS address for every step.
- `tools/fixtures.js` has no switch for an empty list, a long name or `/clear`. `fx ask` and `fx gone` work on `claude-atlas-api` unless `?session=<name>` says otherwise; `fx ask` needs a chat with an open request.
- Device-side options of `run-android.sh` were not checked: run `A device-help` first and compare.
- `run-ios.sh` options were not checked against the Mac: run `I simctl-help` first and compare.
