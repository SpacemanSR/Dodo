# Dodo

A little bird who lives on the right edge of your screen. He flies off for the file you were about to go looking for, and waits until you look.

He used to be called Skitter. How he behaves, and why, is in **[docs/behavior.md](docs/behavior.md)**: he waits at the edge until you look, a no changes what he brings next, and his notes on you stay yours. To meet him without installing anything, open `docs/demo.html` in a browser. `docs/index.html` is the download page and `docs/guide.html` the one-page guide for testers.

## Using him

| Do this | He does this |
|---|---|
| Click him, or press Ctrl+Alt+B | Gets up off his belly and listens. He stays put while you type, and holds your request even if you click back into your work |
| Press Enter or Go, or Ctrl+Alt+B again | Flies into the screen, comes back out with a file and lands (about 4 s plus the search; quicker or slower under What Dodo can do) |
| Hold Ctrl+Alt+B and say it (switch Talk on first) | Shows you the words he heard, and waits for your go |
| Ask for "the Riverfest stuff" or "everything for the pitch" | Brings every file that goes with it and lays them out in his nest. Open all, or take them one by one |
| Drag the file out of his beak, or drag his card or a nest row | Puts a copy of the file wherever you let go: a mail, a chat, an upload box, a folder |
| Click the card | Opens the file |
| Right-click the card | Shows it in Explorer |
| One of the files listed under it | Opens that one instead, and he learns the first was wrong |
| "Not this one" on the card | Goes back for the next best |
| "Go back to…" on the card, Ctrl+Z, or type "bring it back" | Undo: returns with the last file, and doesn't count it as a wrong one |
| He's standing there with a file you didn't ask for | Rest the pointer on him, or click him, to see it. Or don't: he'll put it away |
| "No thanks" on a file you didn't ask for | He won't bring it for that document again. "Undo" takes that back |
| "Keep looking" | Not that one, but go on |
| Click him while the card is up | Card steps aside, task box opens for a new job |
| Ignore the card / press Esc | The card fades after 14 s |
| Right-click › Start live session, or Ctrl+Alt+L | He works alongside you. Good finds wait in his nest as eggs; a strong one he brings to his perch (green light on the perch = on) |
| Rest the pointer on him or the nest | The names of what's in the nest open. Click one for its card; × drops it |
| Drag him up or down | Moves his perch |
| Rub the pointer up and down on him, quickly | It turns into a little hand, and notes float out of his beak while you scratch him. Switch on Piano notes to hear them |
| Right-click › Step out for an hour | He flies off. He also leaves by himself while something is full screen. His shortcut still calls him |
| He's asleep | Rest the pointer on him and he wakes. Call him and he's up at once |
| He didn't find it | Right-click › "He missed a file", pick the file: he says why, fixes what he can, and learns |
| Right-click him, or the tray icon | His menu: What Dodo can do, live session, bring back the last one, how often you keep what he brings |

**What Dodo can do.** Right-click him for one window with every switch and what it does. Anything that listens or acts by itself starts off: Talk, going looking on his own, live sessions, the search log, starting with Windows. After you've kept ten of his files he offers, once, to start looking on his own.

**Live sessions.** Switch one on when you start working. He checks again a few seconds after you settle on a document or pause typing. A match that clears his bar gets a flight (at most one every 90 s) and waits on his perch; a decent one goes into the nest, three at most. Nothing is suggested twice in a session, never the file you have open. Ends with Ctrl+Alt+L, the menu, or after 30 minutes with nothing changing.

**Going on his own** (off until you switch it on). When you stay on one document for 20 s, he works out which file it is, reads it and the text around your cursor, and searches. He only goes if the match clears a bar that adjusts itself so that at least 60% of the finds you look at are ones you keep. At most one every 4 minutes.

**What he reads.** Documents, Desktop and Downloads by default (Windows' real locations, including OneDrive). Add and remove folders under What Dodo can do, and list the ones he should never look in. Text of Office, PDF, text and code files; everything else (images, video, project files) by name, and "deck", "spreadsheet", "picture", "video" etc. match those file types. Online-only OneDrive files are indexed by name without downloading them.

**Talk.** English only. It needs a microphone, and Windows' microphone privacy setting has to allow desktop apps. It's a small model and gets some words wrong, so he corrects names against your own files and always shows you the words first.

**When something breaks.** He restarts himself after a crash. Right-click › Copy problem report puts his version, switches and recent errors on your clipboard, without file names, for you to paste into an email.

**Shortcuts.** Ctrl+Alt+B calls him and Ctrl+Alt+L starts a live session. Change either under What Dodo can do. If another program already uses one, he tells you.

**Carry.** Windows won't let an ordinary program drop a file onto one that runs as administrator, so that one drag won't work.

**Privacy.** Everything runs on your computer; the meaning-search and speech models ship inside the app. The microphone is on only while you hold the key, and the sound is never saved. The only network traffic is the update check against GitHub Releases (direct-download installs only). What you type and copy, and the windows you visit, are never written to disk; password fields are never read. Full policy: `docs/privacy.html`.

## How it works

```
main process ── overlay window (the bird, preview card, nest)
     │       ── context: winhelper.ps1 (window events + UI Automation text), clipboard, Windows Recent
     │
     ├── ears (utilityProcess, only while Talk is in use)
     │      Moonshine tiny (English) on sherpa-onnx (WebAssembly)
     │
     └── engine process (utilityProcess)
            SQLite (node:sqlite, FTS5)   docs, keyword index, text chunks, int8 vectors, opens, proposals
            folder watcher               live add / change / delete
            embedder                     all-MiniLM-L6-v2 on ONNX Runtime (WebAssembly), newest files first
            search                       keywords ∪ meaning ∪ opened-together → learned ranker
            ranker                       logistic regression on 11 features, trained from what you keep,
                                         plus a precision-targeted bar for going on his own
```

**Search log** (off until you switch it on under What Dodo can do). Every search is written in plain English to `searches.log` (right-click › More › Open search log; `logs\searches.log` in the project folder when run from source): the words looked up, the pieces the meaning model cut your request into, the passages it judged closest with their similarity, and the ranking with the reasons. For searches he made on his own it shows his reasoning and leaves out what you were working on.

Data lives in `%APPDATA%\Dodo`: `gofer.db`, `settings.json`, `proposals.jsonl` (a readable log of every fetch), `gofer.log`, `models/`.

## Developing

```
npm install
npm start                                   # run the app
node tools/test-engine.js <fixtures> <model> # engine checks
node tools/test-findability.js              # files he used to miss (names, types, sizes, folders)
node tools/test-manners.js                  # the promises in docs/behavior.md: refusals, undo, privacy
node tools/fetch-voice.js                   # pinned, verified speech model into ./voice (needed for Talk)
node tools/test-voice.js                    # does he hear recorded requests correctly?
node tools/eval.js --db "%APPDATA%\Dodo\gofer.db"            # replay your own history
node tools/eval.js --roots <dir> --cases tools/cases/fixtures.json
node tools/fetch-model.js                   # pinned, verified model into ./model
node tools/build-win.js                     # installer + zip on Windows; zip elsewhere
node tools/smoke.js --dev                   # launch, fetch, wait, undo, nest; saves screenshots (or pass a Dodo.exe path)
node tools/make-icons.js                    # redraw every icon from the bird on screen
node demo/build.js                          # rebuild the browser demo
makensis -DSRC=release/win-unpacked -DVERSION=0.5.0 -DOUTFILE=dist/Dodo-Setup-0.5.0.exe -DICON=buildres/icon.ico tools/installer.nsi
```

Run `tools/eval.js` before shipping any ranking change; ship only if top-1 doesn't drop. Set `GOFER_DEBUG=1` to get full detail back in the logs (window titles, typed text) while developing.

Inside the code some plumbing still carries his first name, Gofer: the `gofer:` messages, `GOFER_` switches, `gofer.db` and `gofer.log`.

## Other people's work inside

Moonshine tiny, English (MIT, © 2025 Useful Sensors, Inc., license shipped in `voice/LICENSE`) · sherpa-onnx (Apache 2.0) · all-MiniLM-L6-v2 (Apache 2.0) · ONNX Runtime (MIT). Moonshine's models for other languages carry a non-commercial license, so don't add one without checking.

## Releasing

See **RELEASING.md**. Pushing a version tag makes the GitHub Actions pipeline (`.github/workflows/release.yml`) test, build, sign, smoke-test and publish Dodo, and build the Microsoft Store package. The two models are pinned by `model.lock.json` and `voice.lock.json` and verified on every build. Run `docs/test-checklist.md` on a real PC before the first public release. The privacy policy is `docs/privacy.html`, served by GitHub Pages.
