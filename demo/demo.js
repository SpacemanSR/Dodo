/* Demo page glue: a pretend document window. Switching documents changes the context; Dodo may go on his own. */
(function () {
  'use strict';
  const g = window.gofer, S = g.demo.state;
  const docs = [
    { title: 'LANTERN_KEEPER_pitch.docx - Word', context: 'LANTERN KEEPER pitch', h: 'LANTERN//KEEPER — publisher pitch', body: ['The hook: you play a lighthouse keeper who restores old lenses to rescue ships.', 'Every rescue leaves a lens behind, and that lens becomes the next level.', 'Need: the palette notes and the original design doc before Monday.'] },
    { title: 'Juniper & Rye sponsorship email - Gmail - Google Chrome', context: 'Juniper Rye sponsorship harvest market', h: 'Re: Juniper & Rye x Harvest Night Market', body: ['Hi, thanks for the overview. Can you send the stall layout and the activation budget?', 'We would want our name on the main stage between sets.'] },
    { title: 'level_design_brainstorm.txt - Notepad', context: 'level design tidal steps brainstorm', h: 'Level design brainstorm', body: ['What if levels are steps, not rooms?', 'Each step down costs something you carried.'] }
  ];
  let cur = -1, autoTimer = null;
  const $ = (id) => document.getElementById(id);
  function show(i, auto) {
    cur = i; const d = docs[i];
    S.title = d.title; S.context = d.context;
    $('doctitle').textContent = d.title;
    $('docbody').innerHTML = '<h1></h1>' + d.body.map(() => '<p></p>').join('') + '<p class="dim"></p>';
    $('docbody').querySelector('p.dim').textContent = S.on.autoMode ? 'Give him a few seconds. If he thinks of something, he\u2019ll slip away and wait on his perch with it. Rest your pointer on him to see what it is.' : 'He stays put until you call him: click him, or press Ctrl+Alt+B. Try \u201cthe market stuff\u201d, then drag what he brings into this window. Or just rub your pointer up and down on him.';
    $('docbody').querySelector('h1').textContent = d.h;
    $('docbody').querySelectorAll('p:not(.dim)').forEach((p, k) => { p.textContent = d.body[k]; });
    clearTimeout(autoTimer);
    if (!auto) return;
    autoTimer = setTimeout(() => { if (S.live) g.noticed(); else if (S.on.autoMode && window.__gofer.state() === 'idle') g.emit('auto-trip', {}); }, S.live ? 1200 : 3500);
  }
  function openFile(d) {
    S.title = d.name; $('doctitle').textContent = d.name + ' (opened by Dodo)';
    $('docbody').innerHTML = '<h1></h1><p></p><p class="dim"></p>';
    $('docbody').querySelector('h1').textContent = d.name;
    $('docbody').querySelector('p').textContent = d.text;
    $('docbody').querySelector('p.dim').textContent = d.dir;
  }
  $('btnSwitch').addEventListener('click', () => show((cur + 1) % docs.length, true));
  $('btnAsk').addEventListener('click', () => g.emit('listen', {}));
  document.addEventListener('keydown', (e) => { const k = S.keys.listenKey.name.split('+'); if (e.ctrlKey === k.includes('Ctrl') && e.altKey === k.includes('Alt') && e.shiftKey === k.includes('Shift') && String.fromCharCode(e.keyCode) === k[k.length - 1]) { e.preventDefault(); if (S.out) { S.out = false; g.emit('gone', { on: false, quick: true }); g.emit('panel', g.panelStateNow()); } g.emit('listen', {}); } });
  g.on('open-doc', openFile);
  // Carry: in the browser the file follows your pointer; on Windows it is a real file drag into any app
  const win = $('docwin'), held = $('held'), him = () => window.__gofer.where();
  { const x = held.querySelector('canvas').getContext('2d'); window.Creature.drawPaper(x, 36, 12, 0.05, 2.7); }
  g.on('carry-start', ({ ids, names }) => {
    held.hidden = false; held.querySelector('span').textContent = names.length > 1 ? names.length + ' files' : '';
    const over = (e) => { const r = win.getBoundingClientRect(); return e.clientX > r.left && e.clientX < r.right && e.clientY > r.top && e.clientY < r.bottom; };
    const move = (e) => { held.style.transform = 'translate(' + (e.clientX - 10) + 'px,' + (e.clientY - 8) + 'px)'; win.classList.toggle('over', over(e)); };
    const done = (e) => {
      window.removeEventListener('mousemove', move, true); window.removeEventListener('mouseup', done, true); window.removeEventListener('keydown', esc, true); held.hidden = true; win.classList.remove('over');
      const inDoc = !!e && over(e); if (inDoc) { const a = $('attach'), tip = a.querySelector('.tip'); if (tip) tip.remove(); for (const n of names) { const f = document.createElement('span'); f.className = 'file'; f.textContent = n; a.appendChild(f); } }
      g.carryEnd(ids, inDoc);
    };
    const esc = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); done(null); } };
    held.style.transform = 'translate(-99px,-99px)'; window.addEventListener('mousemove', move, true); window.addEventListener('mouseup', done, true); window.addEventListener('keydown', esc, true);
  });
  // the window of switches is the app's own
  const pb = $('panelBox'); let panelIn = false;
  const openPanel = () => { if (!panelIn) { $('panelFrame').srcdoc = PANEL_PAGE; panelIn = true; } else g.panelGet().then((s) => g.emit('panel', s)); pb.showModal(); };
  const tell = (s) => { if (panelIn) $('panelFrame').contentWindow.postMessage({ panel: s }, '*'); }; g.on('panel', tell);
  window.addEventListener('message', (e) => { const m = e.source === $('panelFrame').contentWindow && e.data && e.data.dodo; if (!m) return; if (m.get) g.panelGet().then(tell); else if (m.key) g.panelSet(m.key, m.on); else g.panelDo(m.what, m.arg); });
  g.on('open-panel', openPanel); g.on('close-panel', () => pb.close()); $('btnPanel').addEventListener('click', openPanel);
  pb.addEventListener('click', (e) => { if (e.target === pb) pb.close(); });
  g.on('switched', ({ key, on }) => { if (key === 'live') $('btnLive').setAttribute('aria-pressed', on); if (key === 'autoMode') { $('btnAuto').setAttribute('aria-pressed', on); show(cur, on); } });
  $('btnAuto').addEventListener('click', () => g.panelSet('autoMode', !S.on.autoMode));
  $('btnSet').addEventListener('click', () => { if (window.__gofer.state() === 'idle') window.__gofer.runTrip('set', 'the market stuff', [], { subject: 'market' }); });
  // Talk, played back: the real thing runs a speech model on your PC
  let telling = 0;
  $('btnTalk').addEventListener('click', async () => {
    if (window.__gofer.state() !== 'idle') return; const me = ++telling, ask = $('ask'), ear = $('askEar'), wait = (ms) => new Promise((r) => setTimeout(r, ms));
    g.demo.toast('Played back for this demo. On Windows you hold Ctrl+Alt+B and he really listens, on your PC.', 4200); g.emit('listen', {}); await wait(900);
    ask.classList.add('hearing', 'ears'); $('askMic').classList.remove('hidden'); ear.textContent = 'Listening. Let go when you\u2019ve said it.';
    for (let i = 0; i < 26; i++) { await wait(80); if (me !== telling || window.__gofer.state() !== 'ask') { ask.classList.remove('hearing', 'ears'); return; } ask.style.setProperty('--level', (Math.abs(Math.sin(i * 1.3)) * 0.8).toFixed(2)); }
    ask.classList.remove('hearing'); ear.textContent = 'Writing it down\u2026'; await wait(350); if (window.__gofer.state() !== 'ask') { ask.classList.remove('ears'); return; }
    $('askInput').value = 'bring me the lantern stuff'; $('askInput').dispatchEvent(new Event('input', { bubbles: true })); ask.classList.add('ears'); ear.textContent = 'Did I hear you right? Enter or Go sends me.'; $('askInput').focus();
  });
  g.on('tally', (t) => { $('tally').textContent = t.seen || t.unseen ? 'On his own: kept ' + t.kept + ' of ' + t.seen + ' you looked at' + (t.unseen ? ', ' + t.unseen + ' never looked at' : '') : 'On his own: nothing yet'; });
  $('btnLive').addEventListener('click', () => { const on = !S.live; g.setLive(on); $('btnLive').setAttribute('aria-pressed', on); if (on) { clearTimeout(autoTimer); setTimeout(() => g.noticed(), 1500); } });
  // every phase, on demand
  const box = $('phases'), P = window.Creature.PHASES;
  const flight = document.createElement('button'); flight.type = 'button'; flight.textContent = 'The whole flight'; flight.addEventListener('click', () => { if (window.__gofer.state() === 'idle') window.__gofer.runTrip('task', 'lantern palette', []); }); box.appendChild(flight);
  for (const n of Object.keys(P)) { if (['fly', 'crouch', 'leap', 'flare', 'land', 'wait', 'offer', 'rest'].includes(n)) continue; const b = document.createElement('button'); b.type = 'button'; b.textContent = P[n].label; b.addEventListener('click', () => (n === 'bliss' ? showScratch() : n === 'doze' ? nap() : n === 'wake' || n === 'roused' ? nap(n) : window.__gofer.play(n))); box.appendChild(b); }
  // Browsers keep a page silent until you click in it. Any click will do; the button says so, and plays three notes so you know it worked.
  const snd = $('btnSound'), heard = () => window.__gofer.sound.ready();
  function soundButton() { const on = heard() && S.on.hum; snd.classList.toggle('wants', !heard()); snd.setAttribute('aria-pressed', on); snd.textContent = !heard() ? 'Turn his sound on' : S.on.hum ? 'Sound on' : 'Sound off'; }
  let told = 0;
  const unlock = () => { if (!heard()) window.__gofer.sound.unlock().then(() => { soundButton(); if (told) $('toast').classList.remove('show'); }).catch(() => {}); };
  let said = ''; for (const t of ['pointerdown', 'keydown']) window.addEventListener(t, () => { said = snd.textContent; }, true); // what the button offered as you pressed it; read before the unlock below can change it
  for (const t of ['pointerdown', 'mousedown', 'touchend', 'click', 'keydown']) window.addEventListener(t, unlock, true);
  snd.addEventListener('click', () => { window.__gofer.sound.unlock().then(() => { g.panelSet('hum', said !== 'Sound on'); said = ''; soundButton(); if (S.on.hum) window.__gofer.sound.play([4, 6, 8]); }).catch(() => {}); });
  g.on('switched', ({ key }) => { if (key === 'hum') soundButton(); });
  g.on('muted', () => { if (Date.now() - told < 6000) return; told = Date.now(); g.demo.toast('He\u2019s humming, but your browser keeps pages silent until you click. Click anywhere once to hear him.', 5000); });

  // the same gesture you'd make, played for you
  function showScratch() {
    if (window.__gofer.state() !== 'idle') return; const t0 = performance.now(), [x, y] = window.__gofer.where(), move = (mx, my) => window.dispatchEvent(new MouseEvent('mousemove', { clientX: mx, clientY: my, bubbles: true }));
    const iv = setInterval(() => { const t = performance.now() - t0; if (t > 4200) { clearInterval(iv); move(200, 400); return; } move(x + (t > 2100 ? 4 : 2), y - (t > 2100 ? 44 : 24) + Math.sin(t / 48) * 9); }, 14);
  }
  // both ways of waking start from asleep
  let naps = 0;
  async function nap(then) {
    const G = window.__gofer, me = ++naps; if (G.state() !== 'idle') return; G.play('doze');
    if (!then) { g.demo.toast('Pass your pointer over him, rest it on him, or call him. Each wakes him differently.', 5200); return; }
    await new Promise((r) => setTimeout(r, 2400)); if (me !== naps || G.state() !== 'idle' || G.pose() !== 'doze') return; if (then === 'wake') G.play('wake'); else g.emit('listen', {});
  }
  $('btnSleep').addEventListener('click', () => nap());
  $('btnPhases').addEventListener('click', () => { box.hidden = !box.hidden; $('btnPhases').setAttribute('aria-expanded', !box.hidden); });
  show(0, false);
})();
