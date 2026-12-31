# How Dodo behaves

This is the project's design document. When code and this page disagree, one of them is a bug.

## The idea

**Dodo is a character with a job.** Desktop helpers went extinct because they were faces attached to a help system: take the face away and nothing was lost. Dodo's body does work. An empty perch means he's looking. A file in his beak means he found something. Your answer to that file is the whole interface. Take him away and you lose the status display.

### What the record shows

- **Clippy** interrupted, gave everyone the same advice, and ignored "no." Looking back, Office's Steven Sinofsky called deciding *when* to show help the hardest part. ([Office Watch](https://office-watch.com/2026/microsoft-clippy-history-copilot/))
- **Mico**, the face Microsoft gave Copilot's voice mode in October 2025, was taken out of it on August 18, 2026 and kept as a tutor. ([The Next Web](https://thenextweb.com/news/microsoft-copilot-mico-retired-features-killed-app-merge))

### What we take from it

This part is our reading, not something either source says. The mistake wasn't having a character. It was a character that arrived without being asked, carried nothing, and couldn't be told no. The three rules below are those three mistakes turned around.

## Rule 1: he waits at the edge until you look

He may go looking on his own. He may not show you anything on his own.

- **You're about to send him:** press Ctrl+Alt+B or click him, and he gets up and listens. He holds what you type for as long as you like and leaves only on your word: Enter, Go, or the key again.
- **You sent him:** he takes the room he needs. He flies into the screen, comes back out toward you, lands, and opens the card.
- **His idea:** he slips away right at his perch, never comes closer than his own size, and stands there with the file. No card, no words, no sound, no countdown.
- **Looking** means resting the pointer on him for about a third of a second, or clicking him. Brushing past doesn't count.
- **You never look:** after 10 minutes he puts it away. That is recorded as *unseen*. It isn't a no, and he learns nothing from it.
- **In a live session,** lesser finds go into the nest under his perch. Each egg is one find. You see a count; the names open when you look.
- **While he waits he only breathes.** With nothing to do he lies on his belly; a small fidget about once a minute, and after five quiet minutes he dozes.

## Rule 2: a no changes what he brings next

- **No thanks** means he won't bring that file on his own for that document for 30 days.
- **Two noes,** on any documents, and he stops bringing it on his own anywhere for 30 days.
- **Keep looking** is also a no to the file, and sends him straight back out.
- **Keeping the file** once clears its record.
- **When you ask, everything is on the table.** Refusals only limit his own ideas.

### Undo

Sometimes you wave a file off and then realize it was the right one. Tell him to go back: **Go back to…** on the card, **Undo** after "No thanks," **Bring back** in his menu, Ctrl+Z, or typing "bring it back."

- He takes back what he's holding and returns with the one before it.
- The verdict on that file is withdrawn. It was never a wrong file, so nothing is learned from it. If it was the last thing he learned from, every weight returns to exactly what it was; if other answers came after, he relearns from the record without it.
- The file he was holding gets no verdict either.
- Calling back a file you kept never turns the yes into a no.

## Rule 3: his notes on you stay yours

- **What you type, what you copy, and which window you're in are used in memory and never written down.** The document or page you were on is stored as a scrambled fingerprint, enough to recognize it again.
- **What he does keep:** the index of your files, which of your files you opened and when, what he brought you, which of your files was open at the time, what you said, and the requests you typed to him.
- **Erase what he's noted about me…** in his menu deletes that history from the disk. The file index and his general sense of what's useful stay.
- **There is no reporting feature, and there won't be one.** If Dodo is ever used at a company, an administrator may choose which folders he reads. Nobody but the person at the desk gets to see what he noticed about them. A helper that reports on you is surveillance.

Limits worth being honest about: these files sit in your Windows profile, so someone with administrator access to your PC can open them. Running with `GOFER_DEBUG=1` turns detailed notes back on, for development only.

## The number to prove

**Of the finds he brought on his own that you looked at, how many did you keep?** It's in his menu: *On his own: kept 6 of the 9 you looked at · 2 never looked at.*

He raises his own bar to aim for at least 60%. If the number stays low, better animation won't fix it; the finding has to get better, or he should stay home.

## Where each promise is checked

| Promise | Check |
|---|---|
| Rule 1: waits, ignores a passing pointer, opens when looked at, puts it away | `tools/smoke.js` (the real window) and `tools/click-test.ps1` (real mouse on Windows) |
| Rule 2: refusals and what clears them | `tools/test-manners.js` |
| Undo restores his learning exactly | `tools/test-manners.js`, `tools/smoke.js` |
| Rule 3: nothing you type, copy or open a window on reaches the disk; erase really erases; only the updater and the model download can reach a network | `tools/test-manners.js` |

## His phases

Drawn and animated in `src/renderer/creature.js` (`PHASES`). Each phase sets targets for the same few joints, and a spring on each joint carries him there: the head leads, the body follows, the tail arrives last. He winds up before he moves, squashes and stretches without changing size, and flies one unbroken curve. He blinks like a bird: a third eyelid flicks sideways from the beak corner, often twice, usually as his head moves; when he sleeps, the lower lid rises. New phases should follow the same rules.

| Phase | When |
|---|---|
| Resting on his belly, looking around, preening, ruffling, dozing | Nothing to do |
| Getting up, listening | You called him; he nods as you type |
| Ready | He has your request and is waiting for your word |
| Winding up, taking off, flying into the screen | He's been sent, or had an idea |
| A speck circling far away | You sent him and the search is taking a while |
| Flying back out toward you, coming in, landing, settling down | The search is done |
| Waiting | Rule 1 |
| Offering the file | The card is open |
| Happy / turned down / nothing found | Your answer, or his |
| Double take | Undo: he's going back for the last one |
| Putting a find in the nest | Live session |
| Reading | Going through your folders for the first time |
| Perking up / being moved | You woke him, started a session, or are dragging him |
