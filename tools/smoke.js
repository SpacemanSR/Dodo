'use strict';
/* Launch the packaged app in an isolated data folder, let it index the test fixtures, send Dodo on a
   meaning-only fetch, and check what came back. Saves screenshots for the run artifacts.
     node tools/smoke.js [path to Dodo.exe]     (default: release/win-unpacked/Dodo.exe)
     node tools/smoke.js --dev                   (run from source with the local Electron) */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const ROOT = path.join(__dirname, '..');
const dev = process.argv.includes('--dev');
const exe = dev ? null : (process.argv[2] || path.join(ROOT, 'release', 'win-unpacked', 'Dodo.exe'));
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'gofer-smoke-'));
const shots = path.join(ROOT, 'smoke-shots');
fs.mkdirSync(shots, { recursive: true });
const fixtures = path.join(ROOT, 'tests', 'fixtures');

const env = Object.assign({}, process.env, {
  GOFER_USERDATA: path.join(work, 'data'), GOFER_SMOKE: shots,
  GOFER_ROOTS: [path.join(fixtures, 'Documents'), path.join(fixtures, 'Desktop')].join(path.delimiter), NODE_OPTIONS: ''
});
if (dev && fs.existsSync(path.join(ROOT, 'model', 'model_quantized.onnx'))) env.GOFER_MODEL_DIR = path.join(ROOT, 'model');

const cmd = dev ? process.execPath : exe;
const cmdArgs = dev ? [path.join(ROOT, 'node_modules', 'electron', 'cli.js'), '--no-sandbox', ROOT] : [];
if (!dev && !fs.existsSync(exe)) { console.error('not found: ' + exe); process.exit(1); }
console.log('launching ' + (dev ? 'dev app' : exe));
// Talk hears a recording instead of a microphone
cmdArgs.push('--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + path.join(ROOT, 'tests', 'voice', 'riverfest-stuff.wav'));
// …and Chromium keeps a list of every address it asks for
const netLog = path.join(work, 'net.json'); cmdArgs.push('--log-net-log=' + netLog);
const child = spawn(cmd, cmdArgs, { env, stdio: 'ignore' });
const timer = setTimeout(() => { console.error('timed out after 450 s'); child.kill(); }, 450000);

child.on('exit', (code) => {
  clearTimeout(timer);
  const logFile = path.join(work, 'data', 'gofer.log');
  const log = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
  fs.writeFileSync(path.join(shots, 'gofer.log'), log);
  const lines = log.split('\n');
  const grab = (re) => lines.filter((l) => re.test(l)).map((l) => l.slice(25));
  console.log('\n--- what happened ---');
  grab(/engine init|scan done|embedder|context helper|\[ctx\]|fetch task|presenting after|\[smoke\] (stats|talk)|openedAfter|failed|error/i).slice(0, 50).forEach((l) => console.log('  ' + l));
  grab(/\[smoke\] (this PC|runners|full screen|step out|shortcut|folders|crash|freeze|search crash|copied|report|everyday|js error|panel js)|main un|renderer gone|overlay stopped|engine exited|\[out\]|\[full\]/).forEach((l) => console.log('  ' + l.slice(0, 600)));
  const saw = (re) => re.test(log);
  const net = fs.existsSync(netLog) ? fs.readFileSync(netLog, 'utf8') : null, asked = net == null ? null : [...new Set((net.match(/"url":"[^"]+"/g) || []).map((x) => x.slice(7, -1)))].filter((u) => /^(https?|wss?):/.test(u));
  const strays = asked && asked.filter((u) => !/^https:\/\/(api\.)?github\.com\//.test(u)); if (asked) console.log('  addresses asked for: ' + (asked.join(', ') || 'none'));
  const checks = [
    ['nothing goes online except the update check', !!strays && net.length > 1000 && strays.length === 0],
    ['engine started and indexed the fixtures', /scan done: 1\d docs/.test(log)],
    ['meaning search loaded the bundled model', /embedder ready/.test(log)],
    ['meaning-only request found the budget', /fetch task .*→ market_budget\.xlsx/.test(log)],
    ['card was presented', /presenting after \d+ ms; mode present/.test(log)],
    ['the fetch was kept and logged for learning', /"kept":[1-9]/.test(log)],
    ['PDF text was read inside the app (not just its name)', (() => { try { const { DatabaseSync } = require('node:sqlite'); const db = new DatabaseSync(path.join(work, 'data', 'gofer.db'), { readOnly: true }); const r = db.prepare("SELECT MIN(content) c, COUNT(*) n FROM docs WHERE ext = '.pdf'").get(); db.close(); return r.n > 0 && r.c === 1; } catch (e) { return false; } })()],
    ['rule 1: an uninvited find lands and stays quiet', saw(/uninvited: landed true quiet true mode waiting/)],
    ['rule 1: brushing past him opens nothing', saw(/brushed past: still waiting true/)],
    ['rule 1: looking at him opens the card', saw(/looked: card open true/)],
    ['rule 1: never looked at, he puts it away', saw(/never looked: put away true/)],
    ['rule 1: the nest shows eggs, not names, until you look', saw(/nest: eggs [1-3] names hidden true/) && saw(/nest: names shown on look true/)],
    ['rule 2: "No thanks" sends him back to rest, not off again', saw(/said no: back to rest true/)],
    ['undo brings the last file back, unmarked, with his learning restored', saw(/undo: brought back true was marked true mark gone true learning restored true/)],
    ['listen key: he holds a request until told to go', saw(/listen key: held the request true left when told true brought market_budget\.xlsx/)],
    ['back at rest he lies on his belly', saw(/at rest he lies down (rest|peer|preen|ruffle)/)],
    ['asleep: a passing pointer gets one opened eye, resting on him wakes him, a call has him up at once', saw(/asleep: passed over wake doze \| rested on wake (rest|peer|preen|ruffle) \| called roused listen box at once true/)],
    ['a scratch: quick strokes bring the hand, the notes and the piano; crossing him does not; leaving ends it', saw(/scratch: crossing starts nothing true scratching true bliss cursor none notes [2-9]\d* sound true [\d.]+ \| hand gone true sigh .*nothing opened true/)],
    ['a scratch with Piano notes off floats notes in silence', saw(/muted true notes [1-9]\d* sound false/)],
    ['the count keeps "never looked at" apart from "no"', (() => { const m = log.match(/"uninvited":\{"seen":(\d+),"kept":(\d+),"unseen":(\d+)/); return !!m && +m[1] === 1 && +m[2] === 0 && +m[3] >= 1; })()],
    ['quiet by default: piano notes, Talk, his own trips, live sessions, the log and auto-start are off', (() => { const m = log.match(/panel: starts as (\{.*?\})/); if (!m) return false; const s = JSON.parse(m[1]); return s.carry && s.sets && !s.hum && s.semantic && !s.talk && !s.autoMode && !s.live && !s.searchLog && !s.autostart && s.hideFull && !s.hideCapture; })()],
    ['the panel: clicking a switch changes it and saves it', saw(/after two clicks \{.*"talk":true.*"searchLog":true.*\} saved \[true,true\]/)],
    ['Talk: a tap of the key never opens the microphone', saw(/a tap only opens the box true mic stayed off true/)],
    ['Talk: he hears the request, gets the name right, and still waits for go', saw(/mic on while held true off after true heard "bring me the riverfest stuff" still waiting for go true/)],
    ['Talk: go sends him for it', saw(/talk: brought Riverfest_run_of_show\.docx, todo\.txt/) && saw(/set: put away true/)],
    ['Carry: the file itself is handed over, and counts as kept', saw(/carry: handed over true counted true/)],
    ['The Set: several files laid out in the nest', saw(/set: laid out true files [3-5]/)],
    ['The Set: all of it can be carried at once', saw(/set: all of it can be carried true nest empty after true/)],
    ['The Set: one click opens every file', (() => { const m = log.match(/one click opened (\d+) of (\d+)/); return !!m && +m[1] > 1 && m[1] === m[2]; })()],
    ['feedback opens a form with only his version, Windows and his two counts filled in', saw(/feedback: carries numbers,setup,template,version \| Kept \d+ of \d+ fetches\. On his own: kept \d+ of the \d+ looked at\. \| no paths true in the menu true/)],
    ['the offer to go looking on his own comes once, and changes nothing by itself', saw(/offer: shown once true still off until you say so true/)],
    ['runners-up: one click opens the right one, and teaches him both ways', saw(/runners-up: listed [1-3] opened the one clicked true it was right true the first was not true/)],
    ['full screen: he leaves, stops drawing, comes when called, finishes the job, leaves again, and returns when it ends', saw(/full screen: he left true and stopped drawing true came when called true did the job true stayed while I looked true left again true back when it ended true (rest|peer|preen|ruffle|settle)/)],
    ['step out: he flies off, and comes back when told', saw(/step out: menu Step out for an hour \/ Come back now flew off first true gone true back at once true resting idle true/)],
    ['shortcut: press a new one and it is his; careless or double ones are refused', saw(/shortcut: Ctrl\+C refused true the other one refused true changed to Ctrl\+Alt\+K saved CommandOrControl\+Alt\+K he says Ctrl\+Alt\+K registered true/)],
    ['shortcut: Esc changes nothing', saw(/shortcut: Esc changes nothing true true/)],
    ['shortcut: if another program has it, he says so, and tries again by himself', saw(/shortcut: taken by another program true the panel warns true he says so true and it mends itself true/)],
    ['folders: counted, left alone, and allowed back', saw(/folders: counted \d+ fewer after true brings nothing from it true listed Games explains true logs cleared true all back true/)],
    ['what you last copied reaches him as a hint', saw(/copied: he sees it true/)],
    ['his window crashes: a new one opens by itself and works', saw(/crash: a new window true after ([0-9]|[12]\d|30) s, says "Sorry, I fell off my perch.*" and works true/)],
    ['his window freezes: he notices within half a minute, gets up, and never raises a false alarm', saw(/freeze: noticed true after (1\d|2\d|3[0-5]) s, and he works again true \| never a false alarm true/)],
    ['his search crashes: your question survives, and the file that did it stays closed', saw(/search crash: the question survived true .* left closed true searching again true/)],
    ['the problem report has the crashes and no names', saw(/report: has the crashes true the version true no file names true no folders true in the menu true not taken for your work true/)]
  ];
  console.log('\n--- checks ---');
  let ok = true;
  for (const [name, pass] of checks) { console.log((pass ? '  PASS ' : '  FAIL ') + name); if (!pass) ok = false; }
  const helper = /context helper ready \(event-driven\)/.test(log) ? 'event-driven (window events + cursor text)' : /falling back to polling|context helper exited/.test(log) ? 'fallback (titles only)' : 'not observed';
  console.log('  INFO context helper: ' + helper + (process.platform === 'win32' ? '' : ' (Windows only)'));
  console.log('\nscreenshots + log: ' + shots);
  if (!ok) { console.log('\n--- the end of his log ---'); lines.filter((l) => !/\[zones\]/.test(l)).slice(-40).forEach((l) => console.log('  ' + l.slice(11, 500))); }
  process.exit(ok && code === 0 ? 0 : 1);
});
