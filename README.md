# Dodo

A little bird who lives on the right edge of your screen. He flies off for the file you were about to go looking for, and waits until you look.

He used to be called Skitter. How he behaves, and why, is in **[docs/behavior.md](docs/behavior.md)**: he waits at the edge until you look, a no changes what he brings next, and his notes on you stay yours. To meet him without installing anything, open `demo/dodo-demo.html` in a browser.

## Using him

| Do this | He does this |
|---|---|
| Click him, or press Ctrl+Alt+B | Gets up off his belly and listens. He stays put while you type, and holds your request even if you click back into your work |
| Press Enter or Go, or Ctrl+Alt+B again | Flies into the screen, comes back out with a file and lands (about 4 s plus the search; quicker or slower under Pace in his menu) |
| Click the card | Opens the file |
| Right-click the card | Shows it in Explorer |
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
| He didn't find it | Right-click › "He missed a file", pick the file: he says why, fixes what he can, and learns |
| Right-click him, or the tray icon | Settings, folders, bring back the last one, erase his notes, how often you keep what he brings |

**Live sessions.** Switch one on when you start working. He checks again a few seconds after you settle on a document or pause typing. A match that clears his bar gets a flight (at most one every 90 s) and waits on his perch; a decent one goes into the nest, three at most. Nothing is suggested twice in a session, never the file you have open. Ends with Ctrl+Alt+L, the menu, or after 30 minutes with nothing changing.

**Going on his own.** When you stay on one document for 20 s, he works out which file it is, reads it and the text around your cursor, and searches. He only goes if the match clears a bar that adjusts itself so that at least 60% of the finds you look at are ones you keep. At most one every 4 minutes.

**What he reads.** Documents, Desktop and Downloads by default (Windows' real locations, including OneDrive). Text of Office, PDF, text and code files; everything else (images, video, project files) by name, and "deck", "spreadsheet", "picture", "video" etc. match those file types. Online-only OneDrive files are indexed by name without downloading them.

**Privacy.** Everything runs on your computer; the meaning-search model ships inside the app. The only network traffic is the update check against GitHub Releases (direct-download installs only). What you type and copy, and the windows you visit, are never written to disk; password fields are never read. Full policy: `docs/privacy.html`.

## How it works

```
main process ── overlay window (the bird, preview card, nest)
     │       ── context: winhelper.ps1 (window events + UI Automation text), clipboard, Windows Recent
     │
     └── engine process (utilityProcess)
            SQLite (node:sqlite, FTS5)   docs, keyword index, text chunks, int8 vectors, opens, proposals
            folder watcher               live add / change / delete
            embedder                     all-MiniLM-L6-v2 on ONNX Runtime (WebAssembly), newest files first
            search                       keywords ∪ meaning ∪ opened-together → learned ranker
            ranker                       logistic regression on 11 features, trained from what you keep,
                                         plus a precision-targeted bar for going on his own
```

**Search log.** Every search is written in plain English to `searches.log` (right-click › Open search log; `logs\searches.log` in the project folder when run from source): the words looked up, the pieces the meaning model cut your request into, the passages it judged closest with their similarity, and the ranking with the reasons. For searches he made on his own it shows his reasoning and leaves out what you were working on. Untick "Keep a search log" to stop it.

Data lives in `%APPDATA%\Dodo`: `gofer.db`, `settings.json`, `proposals.jsonl` (a readable log of every fetch), `gofer.log`, `models/`.

## Developing

```
npm install
npm start                                   # run the app
node tools/test-engine.js <fixtures> <model> # engine checks
node tools/test-findability.js              # files he used to miss (names, types, sizes, folders)
node tools/test-manners.js                  # the promises in docs/behavior.md: refusals, undo, privacy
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

## Releasing

See **RELEASING.md**. Pushing a version tag makes the GitHub Actions pipeline (`.github/workflows/release.yml`) test, build, sign, smoke-test and publish Dodo, and build the Microsoft Store package. The model is pinned by `model.lock.json` and verified on every build. Run `docs/test-checklist.md` on a real PC before the first public release. The privacy policy is `docs/privacy.html`, served by GitHub Pages.
