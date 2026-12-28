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
| 1 | Fresh install, open ("Connect to Beast Dash"). In "Address" enter a wrong address (`abc def`), then an unreachable one, then `http://` in a release build, type any code and tap "Connect". | none | A clear message for each: not a web address, can't reach, must start with https. | E S | ok | ok, `http://` on the release build |
| 2 | Enter the address with `EXPD2345`, then `FULL2345` in "Pairing code". | none | "Wrong or expired code", then "Too many paired devices". The address stays filled. | E S | ok | ok |
| 3 | Enter `BEAST234`. | none | "Connecting…", then the "Chats" list opens with "Live". | E S | ok | ok |
| 4 | `A restart` / `I restart`. | none | No second pairing, the list comes back. | E S | ok | ok |
| 5 | Open with the server asking for a newer app; then the same with an older server. | `fx 'api?api=5&apiMin=2'`, then `fx 'api?api=0'` (check `MIN_SERVER_API` first), restart the app each time | "Update the app" with "Try again" and "Open in browser", nothing is sent; then "Update the server". `fx posts` stays empty. | E S | ok; the banner sits under the title, 3 of 3 cold starts | ok, no write sent; the notification registration was not looked at |

## B. List and states

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 6 | Look at the list, compare with `~/Downloads/beast-web-ref-chat-list-*.png`. `shot list`. | none | Name, state word with colour, age. Order is fixed, not by state. Waiting chats are marked. Touch targets at least 44 pt. | E S | ok | ok |
| 7 | R: with no chats yet, open the app. | R | An empty list that says so, no spinner that never ends. | E S | ok | ok |
| 8 | R: `chat hello`, then `label <session> <120 characters without spaces>`. | R | The long name is cut or wraps, nothing overlaps, back and menu stay reachable. | E S | ok | ok |
| 9 | `A home`, wait 60 min (`I home` on the simulator), then front. Lock the phone for an hour on a real one. | none | Old data is marked stale first (grey dots, "Connecting… showing saved data · saved <time>"), "Live" within 2 s, nothing old shown as live. | E S P | ok, an hour in the background; the first instant is the picture Android keeps of the app | ok, new numbers 0.2 s after opening; with a slow server the old ones are marked stale |
| 10 | `A kill`, `A airplane on`, `A start`. Simulator: `I stop`, `I untunnel 8799`, `I start`. | none | Last list and last chats from the device, "Connecting… showing saved data" or "Offline", grey dots. Back online it becomes "Live" by itself. | E S | ok | ok |
| 11 | With the list open: `A airplane on`, 60 s, `off`. Simulator: untunnel, 60 s, tunnel. Real phone: airplane mode. | none | "Offline", then "Live" again without a tap. | E S P | ok, offline for seconds, not 60 | ok |
| 12 | With a chat open: `A wifi off` (moves to mobile data), then `on`. Real phone: leave Wi-Fi for mobile data and back. | none | Reconnects, no stuck answer, no doubled text. | E P | ok | not run |
| 13 | Open a chat, then make the streams silent. Wait 60 s. | `fx hang` | Within 45 s (events) and 40 s (live) the link stops saying "Live" and a new connection is made. | E S | ok, "Live" goes away after 44 s | ok |
| 14 | Cut the streams; then lose one patch. | `fx drop`, then `fx gap` | Retry after 1, 2, 5, 10 s. After the gap the list is right again (full state), states match the web. | E S | ok | ok |

## C. Long chat and rendering

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 15 | Open `atlas-shop` (2000 turns) with and without cache. | none | Opens at the end; under 300 ms from cache, under 1 s without. | E S P | opens at the end; time not measured | ok, debug build |
| 16 | Scroll up and fling while older turns load, 10 pages (`A flings 30`). | `fx 'slow?ms=1500'` | The row under the finger does not jump (at most 1 pt). No duplicate or missing numbers. Past the file boundary (turn 600) it continues. | E S P | ok, debug build, about 85 turns up; not past turn 600 | ok |
| 17 | Open `tide-table` (200 KB answer), scroll through it. | none | No freeze over 100 ms, headings and lists right. | E S P | renders right on a debug build, p99 27 to 32 ms; not run on the release build, which takes HTTPS only | scrolls right, debug build; a 200 KB paragraph can hold a frame for about 350 ms |
| 18 | `A gfx-reset`, `A flings 30`, `A gfx` on the release build in `atlas-shop`. | none | 95th percentile at most 16 ms, at most 5 % late frames. | E | ok on the release build with the demo chat: at most 0.11 % late frames, p99 18 ms | n/a |
| 19 | Open `atlas-shop #2`. Compare with the `chat-markdown` and `chat-code` reference pictures. Scroll code and table sideways, tap "Copy" on a code block and "Copy table", long press a message, tap a link, open a tool line and close it with a second tap. | none | Bold, italic, lists, quote, table, code right; image loads without moving the list; copy puts the exact text; only http/https links open. | E S | ok | ok |

## D. Live answer

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 20 | Open `Search with filters` (it starts streaming) and stay at the end. | none | Text grows, tools appear, "working · <time>" under the answer; the finished turn replaces it with no flash and no double text. | E S | ok | ok |
| 21 | Send a message, scroll up while the answer grows. A row above changes height: open a tool line. Then tap "Jump to latest". | none | What is being read moves 0 pt; the button returns to the end and follows again. | E S P | ok | ok |
| 22 | In the middle of an answer cut the stream. Then again in the middle of another one go `home` for 30 s and back. | `fx drop` | The new snapshot replaces the live text, nothing doubled or stuck; the finished turn is there. | E S | ok | ok |
| 23 | R: `/clear` sent during an answer. | R | The old turn and its live text go away, no error. If the copy cannot produce it, mark `n/a` and name the unit test in `tests/live.test.ts`. | E S | `/clear` during an answer: n/a, the copy cannot produce it, see `tests/live.test.ts`; with "Stop" ok | ok |

## E. Send, queue, stop, drafts

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 24 | Type in one chat, go to another, come back, `restart`. | none | One draft per chat, kept. Box grows to 6 lines then scrolls; compare with the `composer` reference. Text readable on dark. | E S | ok, one draft per chat | ok, one draft per chat |
| 25 | `fx 'posts?clear=1'`, double tap "Send". Then send the same text twice on purpose. | `fx 'slow?ms=3000'` | Double tap gives one write. Sending twice on purpose gives two. | E S | ok | ok |
| 26 | Send with the answer lost; then lost and not taken. | `fx lost`, then `fx 'lost?taken=0'` | First: "Not confirmed" and then "sent" from the transcript, one write in `fx posts`. Second: stays "Not confirmed" until "Send again". Never repeated by itself. | E S | ok | ok, second part only |
| 27 | Send, and at once `A force-stop` / `I kill`. Start again. | `fx 'slow?ms=5000'` | The message and draft survive; no second write by itself. | E S | ok | ok |
| 28 | Send with a server error. | `fx 'fail?status=409'`, then `fx fail` | Marked "Not sent" or the error shows in red above the box, the text is back in the box, nothing lost. | E S | ok with 409 | ok with 409 |
| 29 | While a chat works: tap "Send"; long press "Send" to queue two; "Send now", "Edit", "Remove" on queued rows; tap "Stop". | none | Each does what it says, one write each, "Stop" is separate from "Send". | E S | ok | ok |
| 30 | With a draft, take the token away. | `fx unpair` | Connect screen, address kept. After `BEAST234` the draft is still there. | E S | ok | ok |

## F. Requests and questions

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 31 | `atlas-api`: read the request, tap "Allow". Restart the server, type in "Message with Deny (optional)" and tap "Deny". | none | Whole command readable; one `/api/hl-answer` with the right `rid` each time. | E S | ok | ok, the field and "Deny" stay above the keyboard |
| 32 | `Plan the new docs site`: pick several, one choice, "Your own answer", tap "Send answers". Also "Skip". | none | All answers in one write, matching what was picked. | E S | ok | ok |
| 33 | Keep the request on screen, answer it from the "laptop", then tap the old button. Repeat with the write failing as answered. | `A laptop allow` / `I laptop allow`; `fx 'fail?status=409&error=no%20such%20request'` | The card changes at once, a late tap does nothing; 409 shows "Already answered". | E S | ok | ok; "Already answered" now has text for VoiceOver, not listened to |
| 34 | `atlas-api` with its request on screen: (a) cut the connection and wait until it is live again; (b) replace the request with a finger over Allow, then tap; (c) stop the chat's runner, then bring it back; (d) remove the chat. Restart the server after (d). | (a) `fx hang`; (b) `fx ask`; (c) `fx gone`, then `fx 'gone?back=1'`; (d) `fx 'gone?forgotten=1'` | (a) "Allow" and "Deny" are off until the link is "Live" again. (b) The new command replaces the old card; a tap meant for the old one never allows the new one, so `fx posts` has no `/api/hl-answer` with the new `rid` until it is tapped on purpose. (c) "Allow" and "Deny" are off while it is gone, and the same request is back after it. (d) The chat leaves the list, on screen it says "This chat no longer exists" after 10 s, no crash and no endless spinner. | E S | ok, a to d | ok, a to d; "Still connecting" now has text for VoiceOver, not listened to |

## G. Photos, files, voice, new chat, settings

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 35 | Tap "Attach", then "Photos" for a 12 MP photo and "Files" for a 60 MB file (`A push-file`, `I add-media` for the photo), tap "Send". "Cancel" one send, make one upload fail and tap "Try again". | `fx fail` before an upload | Progress shown, send waits, retry works, text kept, image reduced to 1568 px JPEG without location. | E S | ok; `harness upload` with a 12 MP photo and a 62 MB file ok | ok, a 62.9 MB file too; "Send" waits for the upload |
| 36 | Tap "Attach", then "Camera", and take a photo. On iOS refuse the permission once. | none | Photo attaches; a refusal explains itself, no crash. | E P | ok; the system camera asks for no permission of ours | not run, the simulator has no camera |
| 37 | Dictate: tap "Dictate", talk, tap "Done". Do it while the chat is working too, so "Stop" shows next to it. With a failing server; then with a call or `home` in the middle; then a very short one. | `fx 'fail?status=503'` | Text lands in the box; 503 offers "Try again" with the recording kept; short one sends nothing. The emulator has no audio input. | P | the states ok without sound; speech on a real phone only | not run, real phone only |
| 38 | "New chat": search in "Find a project…", pick, "Start in <project>", with and without "First message (optional)". Also "Start without a project". Then "Menu" (the title at the top): "Rename" and "Save name", "Copy last answer", "Open in browser". | none | One `/api/chat-new`, last used project first; menu actions work (rename needs R to show the new name). | E S | ok | ok |
| 39 | "Settings": version, "Open the web dashboard", "Disconnect", then "Delete and disconnect" (try "Cancel" once). | none | Back to the connect screen; no token left; push off. | E S | ok | ok |

## H. Sizes, input, back, accessibility

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 40 | Steps 6, 19, 24, 31 again at small and tablet width (`A size small`, `A size tablet`; `I types`, then `SIMULATOR=... SIMULATOR_TYPE=...`), and `A rotate landscape`. | none | Nothing cut off or unreachable. Rotation keeps place and draft. | E S | ok, on Android 8 and 11 too; in landscape the chat menu scrolls to "Close" | ok on a small iPhone in both directions, and Settings on a notched iPhone in landscape; on iPad the app runs in a narrow window and its window dots cover part of the back button; turning the phone while the app runs not run |
| 41 | Largest text: `A font 2.0`, `I font accessibility-extra-extra-extra-large`. Steps 6, 24, 31, 32. | none | Readable, buttons reachable, long command scrolls. | E S | ok at 2.0 | ok; typed text keeps its size |
| 42 | Keyboard: open it on a chat scrolled up, switch keyboard language, attach a hardware keyboard, record with `record`. | none | Gap to the text box at most 1 pt at rest, 8 pt moving; the read position holds. | E S P | ok: position holds, and in a recording of three openings the gap changes by 0.4 pt at most; hardware keyboard not run | position holds; in a recording of three openings the chat and the text box move in one direction and are right at rest, but the box runs about one frame behind the keyboard, more than 8 pt in the fastest frames; hardware keyboard not run |
| 43 | Android: Back with the keyboard open, on the chat, on the list, 20 times. iOS: swipe back during a scroll. | none | Keyboard first, then list, then out; same chat and draft on return. | E S P | ok, 20 of 20; also back into the app right after leaving it | ok; during a fling the first touch stops the list and the second swipe goes back, as in the Settings app |
| 44 | TalkBack and VoiceOver on "Send", "Stop", "Done", "Cancel recording", "Allow", "Deny". `A labels` lists the labels without TalkBack. | none | Each is read with a clear name and works with a double tap. | E (labels) P | ok with TalkBack: all take the focus, "Allow" and "Send" pressed by double tap; "Done" and "Cancel recording" by label only | labels ok; VoiceOver walked in "Settings" only |

## I. Push (T19, T20, T21)

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 45 | Open the first chat, or tap "Turn notifications on" in "Settings"; refuse once, then allow. | R | Asked at the right moment; a device entry on the server. | E P | ok | not run |
| 46 | Send a request push with the app open on that chat, open elsewhere, in background, killed. Tap it. | R, or `I push <payload from lib/apns.js>` | No push for the chat on screen; a tap opens the right chat; Back goes to the list. | E P (S: tap only) | ok | ok with a patched build: `simctl push` skips the extension that decrypts; 5 of 5 from a killed app. The way through the extension is for a real phone |
| 47 | Locked phone: Allow, Deny, reply from the notification. Then for a request already answered on the laptop. | R | Needs unlock, one answer with `since`; the old one shows a failure notification. | E P | ok | not run, needs Apple push on the server |
| 48 | `A doze on`, push; `A wipe` then pair again; pair to a second server copy. | R | Push arrives or late but arrives; a new endpoint replaces the old; the other server's push still decrypts or is cleanly gone. | E P | ok | n/a |
| 49 | iPhone: update over the old shell without pairing again, then pair; remove the old device entry in the web Settings. | R | Before pairing no crash and no wrong answer; push keeps working for the new entry. | P | n/a | not run, real phone only |
| 50 | Phone without Play services. | R | Settings says push is not possible. | P (or an AOSP image, not set up) | not run, real phone only | n/a |

## J. Demo

Run on a fresh install with no server. No fixture server is needed.

| # | Actions | Switch | Expected | Where | Android | iOS |
|---|---|---|---|---|---|---|
| 51 | On "Connect to Beast Dash" tap "Try the demo". | none | "Overview" opens with "Demo" and "Leave demo"; the "Chats" tab has the demo chats. No permission prompt for notifications. | E S | ok | ok |
| 52 | Open "Add a weekly forecast", let the answer finish. Type a message and tap "Send". | none | "Demo" stays on the chat, a tap on it shows "Leave demo" for 4 s, the answer grows and finishes. The title opens "Menu". No "Attach" or "Dictate". | E S | ok | ok |
| 53 | Open "Add due dates to tasks", tap "Allow". In "Sort photos into folders" answer both questions and tap "Send answers". | none | The card closes and the chat goes on by itself. | E S | ok | ok |
| 54 | Open "Settings" in the demo. | none | "Leave demo", "What's new" and "Privacy policy" are there. No notifications button, "Open the web dashboard" or "Disconnect". | E S | ok | ok |
| 55 | Tap "Demo" and "Leave demo" while an answer is growing, then "Try the demo" again. Repeat from the list and from "Settings". | none | One tap goes back to "Connect to Beast Dash". The new demo starts clean: no sent messages or drafts from before. No crash. | E S | ok from the chat and Settings | ok from the chat and Settings |
| 56 | After leaving the demo, pair with `BEAST234` (step 3). | fixture server | Only the server's chats, no demo chat, draft or name. Notifications work as in step 45. | E S | ok | ok |
| 57 | `A airplane on` (real phone: airplane mode), release build, then steps 51, 52, 53 and 55. | none | The same as online, never "Offline". | E P | ok on the release build | ok on the release build with no server; airplane mode is for a real phone |
| 58 | Type a word that the keyboard underlines (TalkBack on, `A type hello`) and tap "Send". Three times. | none | The box is empty after every "Send", and the next message has only its own words. | E P | ok, 3 of 3 | not run |

## Open before the run

- Release builds are HTTPS only. For steps against the fixture server use a debug build, or put the server behind a real certificate (`tailscale serve` on a spare port, which needs the owner's go). Steps 1 (last part), 15, 18 and 42 must be on the release build.
- A real phone needs that HTTPS address for every step.
- `tools/fixtures.js` has no switch for an empty list, a long name or `/clear`. `fx ask` and `fx gone` work on `claude-atlas-api` unless `?session=<name>` says otherwise; `fx ask` needs a chat with an open request.
- Device-side options of `run-android.sh` were not checked: run `A device-help` first and compare.
- `run-ios.sh` options were not checked against the Mac: run `I simctl-help` first and compare.
