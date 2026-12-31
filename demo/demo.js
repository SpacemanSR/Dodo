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
    $('docbody').innerHTML = '<h1></h1>' + d.body.map(() => '<p></p>').join('') + '<p class="dim">Give him a few seconds. If he thinks of something, he\u2019ll slip away and wait on his perch with it. Rest your pointer on him to see what it is.</p>';
    $('docbody').querySelector('h1').textContent = d.h;
    $('docbody').querySelectorAll('p:not(.dim)').forEach((p, k) => { p.textContent = d.body[k]; });
    clearTimeout(autoTimer);
    if (!auto) return;
    autoTimer = setTimeout(() => { if (S.live) g.noticed(); else if (window.__gofer.state() === 'idle') g.emit('auto-trip', {}); }, S.live ? 1200 : 3500);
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
  document.addEventListener('keydown', (e) => { if (e.ctrlKey && e.altKey && e.key.toLowerCase() === 'b') { e.preventDefault(); g.emit('listen', {}); } });
  g.on('open-doc', openFile);
  g.on('tally', (t) => { $('tally').textContent = t.seen || t.unseen ? 'On his own: kept ' + t.kept + ' of ' + t.seen + ' you looked at' + (t.unseen ? ', ' + t.unseen + ' never looked at' : '') : 'On his own: nothing yet'; });
  $('btnLive').addEventListener('click', () => { const on = !S.live; g.setLive(on); $('btnLive').setAttribute('aria-pressed', on); if (on) { clearTimeout(autoTimer); setTimeout(() => g.noticed(), 1500); } });
  // every phase, on demand
  const box = $('phases'), P = window.Creature.PHASES;
  const flight = document.createElement('button'); flight.type = 'button'; flight.textContent = 'The whole flight'; flight.addEventListener('click', () => { if (window.__gofer.state() === 'idle') window.__gofer.runTrip('task', 'lantern palette', []); }); box.appendChild(flight);
  for (const n of Object.keys(P)) { if (['fly', 'crouch', 'leap', 'flare', 'land', 'wait', 'offer', 'rest'].includes(n)) continue; const b = document.createElement('button'); b.type = 'button'; b.textContent = P[n].label; b.addEventListener('click', () => window.__gofer.play(n)); box.appendChild(b); }
  $('btnPhases').addEventListener('click', () => { box.hidden = !box.hidden; $('btnPhases').setAttribute('aria-expanded', !box.hidden); });
  show(0, true);
})();
