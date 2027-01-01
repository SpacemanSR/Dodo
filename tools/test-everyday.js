'use strict';
/* The five additions of beta 2, checked where they can be checked without a window. tools/smoke.js checks the window side.
     node tools/test-everyday.js [fixtures] [model] */
const path = require('path'), fs = require('fs'), os = require('os');
const { Engine } = require('../src/engine/engine'), { Log } = require('../src/log'), { under } = require('../src/paths'), Keys = require('../src/keys'), { Health, scrub } = require('../src/health'), { Settings } = require('../src/settings');
delete process.env.GOFER_DEBUG;
const src = process.argv[2] || path.join(__dirname, '..', 'tests', 'fixtures'), modelDir = process.argv[3] || path.join(__dirname, '..', 'model');
const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dodo-everyday-')); fs.cpSync(src, work, { recursive: true });
const D = path.join(work, 'Documents'), data = path.join(work, 'data'); fs.mkdirSync(data);
let failed = 0; const ok = (c, m) => { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) failed++; };
const holds = (dir, word) => fs.readdirSync(dir).filter((f) => fs.statSync(path.join(dir, f)).isFile() && fs.readFileSync(path.join(dir, f)).includes(Buffer.from(word)));

(async () => {
  console.log('\nThe runners-up');
  const e = new Engine({ dbFile: path.join(data, 'gofer.db'), modelDir, roots: [D, path.join(work, 'Desktop')], log: () => {} }); e.init(); await e.scan(); await e.embedder.load(); await e.embedIdle();
  const ask = (task, x) => e.search(Object.assign({ mode: 'task', task }, x)), r = await ask('harvest market'), p = r.proposal, others = p.others;
  ok(others.length >= 1 && others.length <= 3 && !others.some((o) => o.path === p.path), 'the card gets up to three others: ' + others.map((o) => o.name).join(', '));
  ok(!e.history().length, 'showing them teaches him nothing');
  e.outcome(others[0].id, 'accept'); let h = e.history(); const of = (id) => h.find((x) => x.id === id);
  ok(of(others[0].id) && of(others[0].id).outcome === 'accept' && of(p.id) && of(p.id).outcome === 'retry', 'taking one says it was right, and that the one in his beak was not');
  ok(h.length === 2 && e.summary().total === 2 && e.summary().kept === 1, 'the rest stay unjudged, and the count is one kept of two');
  const back = e.withdraw(p.id); h = e.history(); ok(back.withdrawn && !of(p.id) && of(others[0].id), 'going back to the first one lifts its no and keeps your yes');
  ok(e.outcome('123-abc~1', 'accept') === null && e.outcome(others[1] ? others[1].id : 'x~2', 'ignore') === null, 'an unknown one, or one you let fade, is not recorded');
  const mine = await e.search({ mode: 'live', title: 'x', cleanTitle: 'harvest market pitch' }); ok(!mine.found || !(mine.proposal.others || []).length, 'his own ideas come alone: no list you did not ask for');
  const odd = await ask('asteroid tower defense roguelike'); ok(odd.proposal.others.every((o) => o.prob >= odd.proposal.prob * 0.25) && !(await ask('podcast')).proposal.others.length, 'nothing far weaker than the find is offered');

  console.log('\nNever look in here');
  ok(under('C:\\Users\\a\\Documents\\x.txt', 'c:\\users\\a\\documents') && !under('C:\\Users\\a\\Documents2\\x.txt', 'C:\\Users\\a\\Documents') && under('C:\\x', 'C:\\') && under('/a/b', '/a/') && under('tests\\fixtures\\Documents\\a.txt', 'tests/fixtures/Documents') && !under('C:\\', 'C:\\x'), 'folders are compared by whole names, whichever way the slashes lean');
  const taxes = path.join(D, 'Taxes'), form = path.join(taxes, 'form_wombat.txt'); fs.mkdirSync(path.join(taxes, 'old'), { recursive: true }); fs.writeFileSync(form, 'The numbatincome was high this year, and the pangolindeduction was not.'); fs.writeFileSync(path.join(taxes, 'old', 'more_wombat.txt'), 'older numbatincome papers'); fs.mkdirSync(path.join(D, 'Taxes2')); fs.writeFileSync(path.join(D, 'Taxes2', 'kept_quoll.txt'), 'a different folder about quolls');
  const log = new Log(data); await e.scan(); await e.embedIdle(); const f = await ask('numbatincome'); log.proposal(f.proposal); log.outcome(f.proposal.id, 'accept'); log.debug('fetch task', 'numbatincome', f.proposal.name); e.outcome(f.proposal.id, 'accept'); e.opened(form, Date.now() - 9e6, 'focus');
  const near = await e.search({ mode: 'task', task: 'quolls', currentPath: form, title: 'form_wombat.txt' }); e.outcome(near.proposal.id, 'accept'); e.db.exec('PRAGMA wal_checkpoint(FULL);');
  ok(f.found && holds(data, 'numbatincome').length && holds(data, 'form_wombat').length, 'first he knows the folder like any other');
  e.setFolders({ never: [taxes] }); log.forgetUnder((x) => under(x, taxes), []);
  const after = await ask('numbatincome'); ok(!after.found || !under(after.proposal.path, taxes), 'then he brings nothing from it, by words or by meaning');
  for (const [w, what] of [['numbatincome', 'what was in the files'], ['pangolindeduction', 'not even one word of it'], ['form_wombat', 'their names, and when you opened them']]) { const left = holds(data, w); ok(!left.length, 'gone from the disk: ' + what + (left.length ? ' STILL IN ' + left.join(', ') : '')); }
  ok((await ask('quolls')).proposal.name === 'kept_quoll.txt', 'a folder whose name only starts the same is untouched');
  e.opened(form, Date.now(), 'focus'); ok(!e.db.prepare('SELECT 1 FROM opens WHERE path = ?').get(form), 'opening a file there is not noted');
  await e.scan(); e._enqueue(form); ok(!e.db.prepare('SELECT 1 FROM docs WHERE path = ?').get(form) && !e._queue.size, 'neither a new scan nor the folder watcher brings it back');
  const d = await e.diagnose({ path: form, request: { task: 'taxes' } }); ok(d.verdict === 'never' && /Taxes/.test(d.message), 'show him a file there and he says why he never brought it');
  const c = e.folders(); ok(c.length === 2 && c[0].count > 5 && c[1].count >= 1 && c.reduce((n, x) => n + x.count, 0) === e.docCount(), 'each folder is listed with its number of files: ' + c.map((x) => x.count).join(' + '));
  e.setFolders({ never: [] }); await e.scan(); ok(e.db.prepare('SELECT 1 FROM docs WHERE path = ?').get(form), 'allow him back and he reads it again');
  const extra = path.join(work, 'Extra'); fs.mkdirSync(extra); fs.writeFileSync(path.join(extra, 'late_bilby.txt'), 'added while he was busy'); const running = e.scan({ full: true }); e.setFolders({ roots: [D, extra], never: [taxes] }); e.scan(); await running;
  ok(e.db.prepare('SELECT 1 FROM docs WHERE name = ?').get('late_bilby.txt') && !e.db.prepare('SELECT 1 FROM docs WHERE path = ?').get(form) && e.folders().length === 2, 'changing the folders while he is still reading works too');

  console.log('\nShortcuts');
  const press = (s) => { const k = s.split('+'), last = k.pop(), code = last === 'Space' ? 32 : /^F\d+$/.test(last) ? 111 + +last.slice(1) : last.length === 1 ? last.charCodeAt(0) : 9; return Keys.fromPress({ ctrl: k.includes('Ctrl'), alt: k.includes('Alt'), shift: k.includes('Shift'), meta: k.includes('Win'), keyCode: code }); };
  ok(press('Ctrl+Alt+K').accel === 'CommandOrControl+Alt+K' && press('Ctrl+F9').accel === 'CommandOrControl+F9' && press('Ctrl+Shift+Space').accel === 'CommandOrControl+Shift+Space' && press('Alt+Win+7').accel === 'Alt+Super+7', 'sensible ones are taken');
  ok(['Ctrl+C', 'K', 'Shift+A', 'F5', 'Alt+F4', 'Ctrl+Alt+Tab'].every((k) => press(k).error), 'ones that would break other programs are turned down, each with a reason');
  ok(Keys.name('CommandOrControl+Alt+B') === (process.platform === 'darwin' ? 'Cmd' : 'Ctrl') + '+Alt+B' && Keys.vk('Alt+Super+F9') === 120 && Keys.vk('CommandOrControl+Alt+B') === 66 && Keys.vk('A+Space') === 32, 'he writes them the usual way, and knows which key to listen for');

  console.log('\nThe problem report');
  const me = os.userInfo().username, bad = ["ENOENT: no such file or directory, open 'C:\\Users\\" + me + "\\Documents\\Divorce papers.docx'", 'Error: cannot read C:\\Users\\Some One\\secret plan.pdf', 'TypeError: x is undefined\n    at Engine.scan (C:\\Users\\Some One\\AppData\\Local\\Programs\\dodo\\resources\\app\\src\\engine\\engine.js:212:14)', 'bad zip /home/' + me + '/Documents/payroll list.xlsx', 'could not parse "my private request"', 'watch error budget_2026.xlsx EPERM', '\\\\server\\share\\hr\\salaries.csv is gone'];
  const clean = bad.map(scrub); ok(!clean.some((t) => /Divorce|secret|plan|Some One|payroll|private|budget|salaries|server/i.test(t)) && (me.length < 3 || me === 'root' || !clean.some((t) => t.includes(me))), 'errors lose every path, file name and quotation');
  ok(/engine\.js:212/.test(clean[2]) && /Engine\u00b7scan/.test(clean[2]) && /ENOENT/.test(clean[0]) && /EPERM/.test(clean[5]), '…and keep what helps to fix them: ' + clean[2]);
  const hf = path.join(data, 'health.json'), he = new Health(hf); for (let i = 0; i < 3; i++) he.note('His search stopped', 'code 9'); he.note('His window crashed', bad[1]);
  const t = new Health(hf).report([['Version', '1']]); ok(/\(3 times\)/.test(t) && /His window crashed/.test(t) && !/secret/.test(t), 'what went wrong survives a restart, and repeats are counted once');
  he.forget(); ok(!fs.existsSync(hf) && /Nothing on record/.test(he.report([])), 'Erase clears it');

  console.log('\nSettings');
  const sf = path.join(data, 's.json'), s = new Settings(sf); ok(s.get('hideFull') === true && s.get('hideCapture') === false && s.get('never').length === 0, 'he makes way for full screen from the start; hiding from recordings is yours to switch on');
  s.just = { roots: ['x'] }; s.set('pace', 'quick'); ok(s.get('roots')[0] === 'x' && !/"x"/.test(fs.readFileSync(sf, 'utf8')), 'test folders never end up in your settings');
  const nameOnly = new Engine({ dbFile: path.join(data, 'n.db'), modelDir, semantic: false, roots: [path.join(work, 'Desktop')], nameOnly: [path.join(work, 'Desktop', 'todo.txt')], log: () => {} }); const read = []; nameOnly.onReading = (x) => x && read.push(path.basename(x)); nameOnly.init(); await nameOnly.scan();
  ok(nameOnly.db.prepare("SELECT 1 FROM docs WHERE name = 'todo.txt'").get() && !read.includes('todo.txt'), 'a file that crashed him once is never opened again, only known by name'); nameOnly.close();

  e.close(); fs.rmSync(work, { recursive: true, force: true });
  console.log(failed ? '\n' + failed + ' FAILED' : '\nALL CHECKS PASSED'); process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
