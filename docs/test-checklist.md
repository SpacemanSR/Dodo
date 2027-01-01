# Dodo — Windows release checklist (about 15 minutes)

Run on a real Windows 10/11 PC before the first public release, and again whenever the context helper, installer or updater changes. The automated pipeline covers indexing, search, the trip and the card; this covers what only a real desktop can.

Before you start: quit Dodo, set the environment variable `GOFER_DEBUG=1`, start him again, and open `%APPDATA%\Dodo\gofer.log` in Notepad. Without that switch the log leaves out window titles and file names on purpose. Unset it when you're done.

## Install
- [ ] Run `Dodo-Setup-x.y.z.exe`. It installs without an admin prompt and Dodo appears on his perch at the right edge.
- [ ] On a signed build, the publisher shown in the SmartScreen / UAC dialog is your name, not "Unknown publisher". (A "Windows protected your PC" warning can still appear on early releases while reputation builds.)
- [ ] Start menu and desktop shortcuts exist and show his icon.
- [ ] Settings › Apps lists Dodo with version and publisher.
- [ ] On a PC that had Skitter: Skitter is gone from Settings › Apps, his menu still shows the old number of fetches, and "Start with Windows" is ticked only if it was before.

## Context helper (the part CI can't test)
- [ ] Log shows `context helper ready (event-driven)`. If it says `falling back to polling`, copy the lines after it into an issue.
- [ ] Right-click Dodo: the menu says `Context: live`.
- [ ] Open a Word document from your Documents folder. Log shows `[fg] WINWORD | <name> → <full path>` (the arrow means he resolved the file).
- [ ] Same for a PDF in Edge or Acrobat, and a `.md` or `.txt` in Notepad or VS Code.
- [ ] Type a few sentences in Word, wait 20 seconds, then click Dodo and ask for something related. The card's reason may say "Close to what you're working on".
- [ ] Click into a password box (e.g. a website login) and wait 20 seconds. Dodo never sets out because of it, and nothing from it appears in `proposals.jsonl`.

## Listening
- [ ] Ctrl+Alt+B: he gets up and the box opens with the cursor in it.
- [ ] Type a request, then click into another app and keep working. The box stays, says he's holding it, and your typing goes to your app.
- [ ] Ctrl+Alt+B again: he leaves with that request. Repeat with Enter and with the Go button.
- [ ] Ctrl+Alt+B, then click away without typing: the box closes and he lies back down.

## Talk (needs a real microphone and a real voice; CI only has a recording)
- [ ] Right-click › What Dodo can do › switch Talk on. Hold Ctrl+Alt+B: the microphone button turns red within half a second, and Windows' own microphone icon appears by the clock.
- [ ] Ask for a file whose name is unusual. Let go: the words appear, the name is spelled the way your file spells it, and he waits. Tap the key: he goes.
- [ ] Windows' microphone icon is gone as soon as you let go. A quick tap never shows it.
- [ ] Hold the key in silence: he says he didn't catch that.
- [ ] Try it with music or a fan going, and with a second person's voice. Note what he gets wrong.
- [ ] Settings › Privacy & security › Microphone off: he says Windows won't let him use it, rather than sitting there.

## Carry and The Set
- [ ] Drag a file out of his beak into a new mail (Outlook or Gmail in a browser), a chat (Slack, Discord or Teams) and an upload box on a web page. It attaches each time, and the original stays where it was.
- [ ] Drag it onto the desktop: a copy appears.
- [ ] Drag it back onto him, and separately press Esc halfway: the card is still there and nothing was recorded.
- [ ] Ask for "the … stuff" about something you're working on. The nest opens with the files you'd have picked, more or less. Note what's missing and what doesn't belong.
- [ ] Drag the heading into a mail: all of them attach. Ask again, "Open all": each opens in its own app.

## What Dodo can do
- [ ] On a new PC the window opens by itself once, asks about starting with Windows at the top, and that switch is off.
- [ ] Every switch does what its sentence says, and is still set after a restart.
- [ ] After ten kept files he offers to go looking on his own, inside the box you opened. He never asks again.

## Out of your way (a real game, a real call, a second screen; CI only has one plain window)
- [ ] Play a video full screen in your browser, run a slide show, and start a game. He's gone within a second each time and back within a second after.
- [ ] With two screens, play something full screen on the other one: he stays. Then work on the second screen while the video plays on his: he stays away.
- [ ] Maximize a window on a screen without a taskbar: he stays.
- [ ] Press his shortcut during a full-screen video: he comes, brings the file, and leaves again a few seconds after the card closes.
- [ ] Switch on "Stay out of recordings and screen shares", then share your screen in Zoom, Teams or Discord and record with OBS. You see him; they don't.

## Going on his own
- [ ] Work in one document for a minute with "Go looking on his own" switched on. Either he goes and brings something related, or the log says `auto: stayed put (best … < bar …)`. Both are correct; a wrong pick is fine but note it.
- [ ] When he comes back he stands on his perch with the file. No card opens by itself. Nothing in the app you're using loses focus.
- [ ] Move the pointer quickly across him: nothing opens. Rest it on him: the card opens.
- [ ] "No thanks": he bows, says which document he won't bring it for, and offers Undo.
- [ ] Undo: he does a double take, leaves, and comes back with that file.
- [ ] He doesn't go again within 4 minutes.
- [ ] He never brings back the document you have open.

## Live session
- [ ] Ctrl+Alt+L (or right-click › Start live session): a green light appears on his perch and the status says the session started.
- [ ] Open three related documents in turn, a minute or so each. He makes at most one flight per 90 seconds; other finds appear as eggs in his nest.
- [ ] Rest the pointer on him or the nest: the file names open, in the same colors as the eggs. Click one: its card appears without a flight. × removes one.
- [ ] He never suggests the document you have open, or the same file twice.
- [ ] Ctrl+Alt+L again: the light goes out and the status shows minutes, found and kept.

## The card
- [ ] Click the card: the file opens in its usual app.
- [ ] Right-click the card: Explorer opens with the file selected.
- [ ] Click Dodo while the card is up: the card steps aside and the task box opens.
- [ ] Click "Not this one" on the card: he goes back and returns a different file. Its card offers "Go back to…": click it, and the first file returns.
- [ ] Click him, type "bring it back", press Enter: same thing.
- [ ] Open a file from the card, then click Dodo again: the task box opens and takes your typing.
- [ ] Ignore the card: it fades after about 14 seconds.
- [ ] Clicks anywhere else on the screen pass through to your apps (including where he flies, while he's flying).

## Screens, start-up, updates
- [ ] With two monitors: right-click › "Move Dodo to the screen with the mouse" moves him.
- [ ] Change display scaling (125% / 150%): he stays on the edge, crisp, and clickable.
- [ ] Sign out and back in: Dodo doesn't start. Switch on "Start with Windows", sign out and in: he does.
- [ ] Updates: install version N, publish N+1, wait a few minutes (or restart Dodo). The menu shows "Restart to update to N+1"; clicking it relaunches on N+1.

## Files
- [ ] If your Documents folder is in OneDrive, the log's `folders:` line shows the OneDrive path, and he finds a file from it.
- [ ] Ask for an image or video by words in its name. He brings it.
- [ ] With OneDrive Files On-Demand, online-only files are found by name and are NOT downloaded (their cloud icon stays a cloud).
- [ ] Right-click › "He missed a file" on a file outside your folders offers to add the folder; after adding, he finds it.
- [ ] Save a new document into Documents with a distinctive word in it. Within a few seconds he can fetch it by that word.
- [ ] Delete it. He no longer brings it back.
- [ ] Right-click › More shows meaning search progress reaching 100% on a normal Documents folder within an hour or so.

## His notes
- [ ] With `GOFER_DEBUG` unset, work for a few minutes, then search `gofer.log`, `searches.log` and `proposals.jsonl` for something you typed. It isn't there.
- [ ] What Dodo can do › Erase… › Erase: the menu goes back to "No fetches yet" and the logs start over.

## Uninstall
- [ ] Settings › Apps › Dodo › Uninstall removes the program, the shortcuts and the start-up entry. `%APPDATA%\Dodo` remains (by design, per the privacy policy).
