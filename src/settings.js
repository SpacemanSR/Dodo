'use strict';
const fs = require('fs');
const path = require('path');
const os = require('os');

function defaults() {
  const home = os.homedir();
  return {
    // folders Dodo may dig through
    roots: [path.join(home, 'Documents'), path.join(home, 'Desktop')],
    never: [],                  // folders he must leave alone, wherever they are
    nameOnly: [],               // files that crashed his search once; he goes by their names and never opens them again
    hideFull: true,             // he leaves while something is full screen on his screen
    hideCapture: false,         // keep him out of recordings and screen shares
    // go looking on his own when you settle on a document
    autoMode: false,            // off until you say so; after ten files you kept he offers, once
    offered: false,
    // the three tools (see docs/behavior.md)
    carry: true,                // drag a file straight out of his beak, the card or the nest
    sets: true,                 // "bring me the Riverfest stuff" brings everything that belongs together
    hum: false,                 // hear a soft piano note for each stroke when you scratch him; off, the notes float silently
    talk: false,                // hold the listen key and speak; heard on this computer, never saved
    autoCooldownMin: 4,         // minimum minutes between flights of his own
    autoSettleSec: 20,          // how long you stay in one window before it counts as "working on it"
    autoTargetPrecision: 0.6,   // finds of his own should be kept at least this often; the bar self-adjusts to meet it
    semantic: true,             // search by meaning (downloads a 23 MB model once, runs locally)
    searchLog: false,           // write a readable record of every search (searches.log) for checking his work
    holdMin: 10,                // how long he stands on his perch with something you haven't looked at
    presentTimeoutSec: 14,      // how long the card waits before it counts as a soft no
    eyelineFrac: 0.22,          // where on the right edge he sits (fraction of screen height)
    displayId: null,            // which screen he lives on (null = primary)
    listenKey: 'CommandOrControl+Alt+B', // gets him up to listen; press again to send him with what you typed
    liveKey: 'CommandOrControl+Alt+L',   // starts and ends a live session
    keyWarned: null,            // the shortcut he has already told you is taken
    pace: 'moderate',           // round trip, not counting the search: 'quick' (about 2 s), 'moderate' (about 4 s) or 'gliding' (about 6 s)
    maxEmbedChunks: 60000,      // cap on passages indexed by meaning (newest files first)
    firstRun: true
  };
}

/* Anything that listens or acts by itself starts off. The file holds only what was changed, so a better default in
   a later version reaches everyone who never touched that switch. (Files from before 0.5 list every setting; those are
   taken as choices, so an upgrade never switches something off that you were using.) */
class Settings {
  constructor(file) { this.file = file; this.own = {}; this.load(); }
  load() { try { const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')); if (raw && typeof raw === 'object') this.own = raw; } catch (e) { /* first run, or an unreadable file: defaults */ } }
  save() { try { fs.mkdirSync(path.dirname(this.file), { recursive: true }); fs.writeFileSync(this.file, JSON.stringify(this.own, null, 2)); } catch (e) { /* ignore */ } }
  /* just: values for this run only, never written down */
  get(k) { return this.just && k in this.just ? this.just[k] : this.own[k] !== undefined ? this.own[k] : defaults()[k]; }
  set(k, v) { if (this.just) delete this.just[k]; this.own[k] = v; this.save(); }
}

module.exports = { Settings, defaults };
