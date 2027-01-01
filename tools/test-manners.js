'use strict';
/* The promises in docs/behavior.md, checked against the engine itself.
     node tools/test-manners.js [fixtures] [model]
   Rule 1 (he waits until you look) is about the window, so tools/smoke.js checks that part. */
const path = require('path'), fs = require('fs'), os = require('os');
const { Engine } = require('../src/engine/engine');
const { Log } = require('../src/log');
delete process.env.GOFER_DEBUG;

const src = process.argv[2] || path.join(__dirname, '..', 'tests', 'fixtures'), modelDir = process.argv[3] || path.join(__dirname, '..', 'model');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dodo-manners-')); fs.cpSync(src, work, { recursive: true });
const D = path.join(work, 'Documents'), data = path.join(work, 'data'); fs.mkdirSync(data);
let failed = 0; const ok = (c, m) => { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) failed++; };
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const holds = (dir, word) => fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile() && fs.readFileSync(path.join(dir, f)).includes(Buffer.from(word)));

(async () => {
  const trace = path.join(data, 'searches.log');
  const mk = (o) => new Engine(Object.assign({ dbFile: path.join(data, 'gofer.db'), modelDir, roots: [D, path.join(work, 'Desktop')], traceFile: trace, log: () => {} }, o));
  let e = mk(); e.init(); await e.scan(); await e.embedder.load(); await e.embedIdle();
  const pitch = path.join(D, 'Projects', 'harvest_market_pitch.txt'), podcast = path.join(D, 'Projects', 'podcast_prep_notes.txt'), show = path.join(D, 'Projects', 'Riverfest_run_of_show.docx');
  const on = (doc) => ({ mode: 'live', title: path.basename(doc) + ' - Notepad', cleanTitle: path.basename(doc).replace(/\.\w+$/, ''), currentPath: doc });
  const brings = async (doc) => { const r = await e.search(on(doc)); return r.found ? r.proposal : null; };
  const wouldBring = (doc, p) => !e.refused(e._ctxKey(on(doc))).includes(p.toLowerCase());
  const age = (id, days) => e.db.prepare('UPDATE proposals SET outcome_ts = outcome_ts - ? WHERE id = ?').run(days * 86400000, id);

  console.log('\nRule 2: a no changes what he brings next');
  const first = await brings(pitch); e.outcome(first.id, 'dismiss');
  const next = await brings(pitch);
  ok(!next || next.path !== first.path, 'turned down here → not brought here again (' + first.name + ' → ' + (next ? next.name : 'nothing') + ')');
  ok(wouldBring(podcast, first.path), 'one no is about this document, not every document');
  const asked = await e.search({ mode: 'task', task: path.basename(first.path).replace(/\.\w+$/, '').replace(/_/g, ' ') });
  ok(asked.found && asked.proposal.path === first.path, 'ask for it by name and he still brings it');
  const again = await e.search(Object.assign(on(podcast), { exclude: (await e.search(on(podcast))).top.map((t) => t.path).filter((p) => p !== first.path) }));
  if (again.found && again.proposal.path === first.path) { e.outcome(again.proposal.id, 'dismiss'); ok(!wouldBring(show, first.path), 'a second no, on another document → he stops bringing it on his own anywhere'); } else ok(false, 'could not stage the second no');
  e.outcome(asked.proposal.id, 'accept'); ok(wouldBring(pitch, first.path), 'keep it once and the slate is clean');
  const t = await e.search({ mode: 'task', task: 'lighthouse puzzle game' }); e.outcome(t.proposal.id, 'retry');
  ok(wouldBring(pitch, t.proposal.path), '"not this one" to a request says nothing about your documents');

  console.log('\nNever looked at is not a no');
  const before = e.ranker.toJSON(), u0 = e.summary().uninvited;
  const quiet = await brings(show); e.outcome(quiet.id, 'unseen'); const u1 = e.summary().uninvited;
  ok(same(e.ranker.toJSON().w, before.w) && e.ranker.trainedOn === before.trainedOn, 'he learns nothing from it');
  ok(u1.seen === u0.seen && u1.kept === u0.kept && u1.unseen === u0.unseen + 1, 'it is counted on its own, outside the approval rate');
  ok(!wouldBring(show, quiet.path), 'he does not nag with it the same day'); age(quiet.id, 1.1); ok(wouldBring(show, quiet.path), '…but it may come back tomorrow');

  console.log('\nUndo: the last one was right after all');
  for (let i = 0; i < 18; i++) { const r = await e.search({ mode: 'task', task: ['harvest market deck', 'notes on the tides', 'questions for the interview episode'][i % 3] }); e.outcome(r.proposal.id, i % 4 === 3 ? 'retry' : 'accept'); }
  ok(e.ranker.trainedOn >= 15, 'he has learned from ' + e.ranker.trainedOn + ' answers');
  const w0 = e.ranker.toJSON(), s0 = e.summary();
  const right = (await e.search({ mode: 'task', task: 'arcade shooter where old satellites become towers' })).proposal; e.outcome(right.id, 'retry');
  ok(!same(e.ranker.toJSON().w, w0.w), '"not this one" does teach him something');
  const r1 = e.withdraw(right.id);
  ok(r1.exact && same(e.ranker.toJSON(), w0), 'undo puts every weight back exactly where it was');
  ok(same(e.summary(), s0), 'and the record shows no wrong file');
  e.outcome(right.id, 'accept'); ok(e.summary().kept === s0.kept + 1, 'then keeping it counts as kept, once');
  const w1 = e.ranker.toJSON(); const r2 = e.withdraw(right.id); e.outcome(right.id, 'ignore');
  ok(r2.kept && same(e.ranker.toJSON(), w1), 'calling back a file you kept, then closing it, leaves the yes standing');
  const a = (await e.search({ mode: 'task', task: 'notes on the tides' })).proposal; e.outcome(a.id, 'retry'); const b = (await e.search({ mode: 'task', task: 'harvest market deck' })).proposal; e.outcome(b.id, 'accept');
  const r3 = e.withdraw(a.id), relearned = e.ranker.toJSON().w; e.retrain({ fresh: true });
  ok(r3.withdrawn && !r3.exact && same(relearned, e.ranker.toJSON().w) && !e.history().some((h) => h.id === a.id), 'an older no can be undone too: he relearns from the record without it');
  const un = await brings(podcast); e.outcome(un.id, 'dismiss'); const blocked = !wouldBring(podcast, un.path); e.withdraw(un.id); ok(blocked && wouldBring(podcast, un.path), 'undoing "no thanks" lifts the refusal');

  console.log('\nRule 3: his notes on you stay yours');
  const typed = 'quokkatyped', copied = 'narwhalcopied', titled = 'ocelottitled', opened = path.join(D, 'axolotlopened.txt');
  const log = new Log(data); const secret = { title: titled + ' - Word', cleanTitle: titled, focusedText: 'We owe the ' + typed + ' vendor stalls and musicians for the harvest market before Friday, says the budget.', clip: copied + ' bakery partnership' };
  for (const mode of ['live', 'auto', 'task']) { const r = await e.search(Object.assign({ mode, task: mode === 'task' ? 'market budget' : null }, secret)); if (r.found) { log.proposal(r.proposal, { cleanTitle: titled, process: 'WINWORD', focusedSrc: 'x' }); log.outcome(r.proposal.id, 'dismiss'); e.outcome(r.proposal.id, 'dismiss'); } }
  e.db.exec('PRAGMA wal_checkpoint(FULL);');
  for (const [w, what] of [[typed, 'what you typed'], [copied, 'what you copied'], [titled, 'the window you were in']]) { const f = holds(data, w); ok(!f.length, what + ' is in none of his files' + (f.length ? ': ' + f.join(', ') : '')); }
  const own = fs.readFileSync(trace, 'utf8'); ok(/request:\s+"market budget"/.test(own) && /not written here/.test(own), 'the search log still shows your own requests and his reasoning');
  e.opened(opened, Date.now(), 'focus'); e.db.exec('PRAGMA wal_checkpoint(FULL);'); ok(holds(data, 'axolotlopened').length > 0, 'the history of opened files is there until you erase it');
  const learned = e.ranker.toJSON().w; e.forget(); log.forget([trace]);
  ok(!holds(data, 'axolotlopened').length && e.summary().total === 0 && !fs.existsSync(trace), 'erase really removes it from the disk, not just the list');
  ok(same(e.ranker.toJSON().w, learned) && e.docCount() > 0, 'his general sense of what is useful and the file index survive');
  // the check above must be able to fail: with the developer switch on, the same words do get written
  e.close(); e = mk({ keepDetail: true }); e.init(); await e.embedder.load(); await e.search(Object.assign({ mode: 'live' }, secret)); e.db.exec('PRAGMA wal_checkpoint(FULL);');
  ok(holds(data, typed).length > 0, '(control: with developer detail on, the test does see typed text)'); e.close();

  console.log('\nThe Set: files that belong together');
  const SetWords = require('../src/setwords');
  const says = { 'bring me the Riverfest stuff': 'Riverfest', 'everything for the lantern game': 'lantern game', 'can you please pull up all my docs for the harvest market?': 'harvest market', 'market budget': null, 'notes on the tides': null, 'the run of show': null, 'everything': null };
  ok(Object.entries(says).every(([q, want]) => SetWords.subject(q) === want), 'he can tell a request for a set from a request for one file');
  const data2 = path.join(work, 'data2'); fs.mkdirSync(data2); e = mk({ dbFile: path.join(data2, 'gofer.db'), traceFile: null }); e.init(); await e.scan(); await e.embedder.load(); await e.embedIdle();
  const names = (g) => (g.found ? g.set.items.map((i) => i.name) : []), budget = path.join(D, 'Projects', 'market_budget.xlsx');
  ok(!(await e.gather({ subject: 'zebra crossing' })).found, 'nothing that fits → he says so rather than bringing a random armful');
  const alone = names(await e.gather({ subject: 'riverfest' })); ok(alone.includes('Riverfest_run_of_show.docx') && !alone.includes('podcast_prep_notes.txt'), 'with no history he brings what carries the name (' + alone.join(', ') + ')');
  const day = Date.now() - 9 * 86400000; for (let i = 0; i < 3; i++) { e.opened(show, day + i * 86400000); e.opened(podcast, day + i * 86400000 + 180000); }
  const g = await e.gather({ subject: 'riverfest' }); ok(names(g).includes('podcast_prep_notes.txt') && g.set.items.length <= 5, 'what you keep opening alongside it comes too (' + names(g).join(', ') + ')');
  const s1 = e.summary(), odd = g.set.items.find((i) => i.path === podcast); e.outcome(odd.id, 'dismiss');
  ok(same(e.summary().uninvited, s1.uninvited) && !e.refused(e._ctxKey(on(show))).includes(podcast.toLowerCase()), 'saying one doesn\u2019t belong is not a refusal, and stays out of his approval rate');

  console.log('\nTalk: names from your own files');
  const hears = { 'Bring me the river-fist stuff.': 'bring me the riverfest stuff', 'Markett budget,': 'market budget', 'the notes from the podcast interview': 'the notes from the podcast interview', 'rules for the card game': 'rules for the card game', 'Bring it back,': 'bring it back', 'find the sponsor contract': 'find the sponsor contract' };
  for (const [said, want] of Object.entries(hears)) { const got = e.heard(said).text; ok(got === want, '"' + said + '" \u2192 "' + got + '"'); }

  console.log('\nCarry');
  const c1 = (await e.search({ mode: 'task', task: 'market budget' })).proposal, k0 = e.summary().kept; e.outcome(c1.id, 'carry');
  ok(c1.path === budget && e.summary().kept === k0 + 1, 'a file you dragged off him counts as kept'); e.close();

  console.log('\nSwitches');
  const { Settings } = require('../src/settings'), sf = path.join(data2, 'settings.json');
  let st = new Settings(sf); ok(!['hum', 'talk', 'autoMode', 'searchLog'].some((k) => st.get(k)) && ['carry', 'sets', 'semantic'].every((k) => st.get(k)), 'a new copy listens to nothing, goes nowhere on his own and logs nothing');
  st.set('talk', true); ok(fs.readFileSync(sf, 'utf8').replace(/\s/g, '') === '{"talk":true}', 'only what you changed is written down');
  fs.writeFileSync(sf, JSON.stringify({ autoMode: true, searchLog: true, semantic: false })); st = new Settings(sf); ok(st.get('autoMode') && st.get('searchLog') && !st.get('semantic'), 'someone upgrading keeps the switches they had');

  ok(fs.readFileSync(path.join(__dirname, '..', 'docs', 'creature.js'), 'utf8') === fs.readFileSync(path.join(__dirname, '..', 'src', 'renderer', 'creature.js'), 'utf8'), 'the download page draws the same bird as the app (node demo/build.js)');

  // nothing in the app talks to a network except the updater and the model download used when running from source
  const net = /require\(['"](?:node:)?(?:https?|net|dgram|tls|http2|ws|axios|node-fetch)['"]\)|(?<![.\w])fetch\(|XMLHttpRequest|WebSocket|sendBeacon|electron-updater/;
  const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((x) => (x.isDirectory() ? walk(path.join(d, x.name)) : [path.join(d, x.name)]));
  const talk = walk(path.join(__dirname, '..', 'src')).filter((f) => /\.(js|html|ps1)$/.test(f) && net.test(fs.readFileSync(f, 'utf8'))).map((f) => path.basename(f)).sort();
  ok(same(talk, ['embedder.js', 'main.js']), 'only the updater and the model download can reach a network (' + talk.join(', ') + ')');

  fs.rmSync(work, { recursive: true, force: true });
  console.log(failed ? '\n' + failed + ' FAILED' : '\nALL MANNERS CHECKS PASSED'); process.exitCode = failed ? 1 : 0;
})().catch((err) => { console.error(err); process.exit(1); });
