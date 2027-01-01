/* The page behind "What Dodo can do": one switch per thing, each saying in a line what it does. */
(function () {
  'use strict';
  const bridge = window.gofer, CR = window.Creature, $ = (id) => document.getElementById(id);
  const first = /[?&]first=1/.test(location.search), switches = [...document.querySelectorAll('input[data-key]')];

  // ---------- him, on top of the page; he looks up when you change something ----------
  const cv = $('him'), x = cv.getContext('2d'), calm = window.matchMedia('(prefers-reduced-motion: reduce)');
  let pose = 'rest', poseAt = performance.now(), rig = null, last = performance.now(), blink = 0, blinkAt = last + 1800, back = null;
  function play(p) { const ph = CR.PHASES[p]; pose = p; poseAt = performance.now(); clearTimeout(back); if (ph.once) back = setTimeout(() => play(ph.next || 'rest'), ph.once); }
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000) || 0.016, t = now / 1000; last = now;
    if (now > blinkAt) { const u = (now - blinkAt) / 190; blink = u < 1 ? Math.sin(Math.PI * u) : 0; if (u >= 1) blinkAt = now + 1600 + Math.random() * 4200; }
    rig = CR.ease(rig, pose, (now - poseAt) / 1000, t, dt, { flap: 0, nod: 0, look: 0 });
    x.setTransform(2, 0, 0, 2, 0, 0); x.clearRect(0, 0, 130, 100);
    x.save(); x.translate(58, 86); x.scale(1.22, 1.22); x.save(); x.translate(23, 0); CR.drawPerch(x, { live: state && state.on.live, t }); x.restore();
    CR.drawBird(x, { facing: 1, rig, pt: (now - poseAt) / 1000, flap: 0, carrying: false, blink, squash: 1, lookDir: 0, t }); x.restore();
    if (!calm.matches || !rig || now < 1500) requestAnimationFrame(frame); // standing still if you've asked Windows for less motion
  }

  // ---------- the switches ----------
  let state = null;
  function show(s) {
    state = s;
    for (const i of switches) { i.checked = !!s.on[i.dataset.key]; }
    const talk = switches.find((i) => i.dataset.key === 'talk'); talk.disabled = !s.can.talk; $('talkMissing').hidden = s.can.talk;
    switches.find((i) => i.dataset.key === 'hideCapture').disabled = !s.can.hide; $('hideMissing').hidden = s.can.hide;
    $('stepOut').textContent = s.out ? 'Come back now' : 'Step out for an hour'; $('outText').textContent = s.out ? 'He\u2019s out at the moment. His shortcut still calls him.' : 'He flies off for an hour. His shortcut still calls him.';
    $('autostartRow').hidden = !s.can.autostart;
    if (first && s.can.autostart && $('decide').hidden) { $('decide').hidden = false; $('decide').appendChild($('autostartRow')); $('autostartText').textContent = 'Should he be on his perch when you log in? He won\u2019t be unless you say so.'; }
    document.querySelectorAll('.key').forEach((k) => { k.textContent = s.key; });
    document.querySelectorAll('[data-pace]').forEach((b) => { const on = b.dataset.pace === s.pace; b.setAttribute('aria-checked', on); b.tabIndex = on ? 0 : -1; });
    for (const r of keyRows) showKey(r, s.keys[r.dataset.which]);
    list($('folders'), s.folders, 'folder-remove', 'Stop looking in ', 'Nowhere yet. Add a folder, or he has nothing to fetch.'); list($('never'), s.never, 'never-remove', 'Allow him back into ', '');
    $('folderNote').hidden = !s.folderNote; $('folderNote').textContent = s.folderNote || '';
    const u = s.uninvited || { seen: 0, kept: 0 }; $('rate').hidden = !u.seen; $('rate').textContent = 'So far you’ve kept ' + u.kept + ' of the ' + u.seen + ' you looked at.';
    $('openLog').hidden = !s.on.searchLog;
    $('kept').textContent = s.total ? 'You’ve kept ' + s.kept + ' of his ' + s.total + ' fetches.' : 'Dodo ' + s.version;
    if (first) $('intro').textContent = 'He lives at the right edge of your screen. Click him' + (s.keys.listenKey.ok ? ', or press ' + s.key + ',' : '') + ' to send him for a file. Anything that listens or acts by itself starts off.';
  }
  // ---------- folders ----------
  function list(ul, items, act, verb, none) {
    ul.textContent = ''; if (!items.length && none) { const li = document.createElement('li'); li.className = 'none'; li.textContent = none; ul.appendChild(li); }
    for (const f of items) {
      const li = document.createElement('li'), t = document.createElement('span'), nm = document.createElement('b'), pt = document.createElement('small'), b = document.createElement('button');
      nm.textContent = f.name; pt.textContent = f.path; pt.title = f.path; t.append(nm, pt); li.appendChild(t);
      if (f.missing || f.count != null) { const n = document.createElement('span'); n.className = 'count'; n.textContent = f.missing ? 'Not found' : f.count.toLocaleString() + (f.count === 1 ? ' file' : ' files'); li.appendChild(n); }
      b.type = 'button'; b.className = 'btn small'; b.textContent = 'Remove'; b.setAttribute('aria-label', verb + f.name); b.addEventListener('click', () => bridge.panelDo(act, f.path)); li.appendChild(b); ul.appendChild(li);
    }
  }
  // ---------- shortcuts: press the keys you want ----------
  const keyRows = [...document.querySelectorAll('.keyrow')]; let choosing = null;
  function showKey(row, k) {
    if (choosing === row) return; const b = row.querySelector('.keybtn'), w = row.querySelector('.warn'); b.textContent = k.name; b.classList.toggle('taken', !k.ok); b.classList.remove('choosing'); b.setAttribute('aria-label', row.querySelector('b').textContent + ': ' + k.name + '. Change it');
    w.hidden = k.ok; w.textContent = k.ok ? '' : 'Another program is using this, so it won\u2019t work. Choose another.';
  }
  function stopChoosing(tell) { const row = choosing; if (!row) return; choosing = null; if (tell) bridge.panelKey({ which: row.dataset.which, stop: true }); if (state) showKey(row, state.keys[row.dataset.which]); }
  const heldNow = (e) => [e.ctrlKey && 'Ctrl', e.altKey && 'Alt', e.shiftKey && 'Shift', e.metaKey && 'Win'].filter(Boolean);
  for (const row of keyRows) {
    const b = row.querySelector('.keybtn'), w = row.querySelector('.warn');
    b.addEventListener('click', () => { if (choosing === row) return stopChoosing(true); stopChoosing(true); choosing = row; w.hidden = true; b.classList.add('choosing'); b.classList.remove('taken'); b.textContent = 'Press the keys you want'; bridge.panelKey({ which: row.dataset.which, start: true }); });
    b.addEventListener('blur', () => { if (choosing === row) stopChoosing(true); });
  }
  document.addEventListener('keydown', async (e) => {
    const row = choosing; if (!row) return; e.preventDefault(); e.stopImmediatePropagation();
    const b = row.querySelector('.keybtn'), w = row.querySelector('.warn'); if (e.key === 'Escape') return stopChoosing(true); if (e.repeat) return;
    if (['Control', 'Alt', 'AltGraph', 'Shift', 'Meta'].includes(e.key)) { b.textContent = heldNow(e).join('+') + '+\u2026'; return; }
    const r = await bridge.panelKey({ which: row.dataset.which, press: { ctrl: e.ctrlKey, alt: e.altKey, shift: e.shiftKey, meta: e.metaKey, keyCode: e.keyCode } });
    if (choosing !== row) return; if (r && r.ok) { stopChoosing(false); play('perk'); } else { w.textContent = (r && r.error) || 'That didn\u2019t work. Try another.'; w.hidden = false; b.textContent = 'Press the keys you want'; }
  }, true);
  document.addEventListener('keyup', (e) => { if (choosing && ['Control', 'Alt', 'AltGraph', 'Shift', 'Meta'].includes(e.key)) { const h = heldNow(e), b = choosing.querySelector('.keybtn'); b.textContent = h.length ? h.join('+') + '+\u2026' : 'Press the keys you want'; } }, true);
  let reported = null; $('report').addEventListener('click', () => { const b = $('report'); b.textContent = 'Copied'; clearTimeout(reported); reported = setTimeout(() => { b.textContent = 'Copy problem report'; }, 2500); });

  for (const i of switches) i.addEventListener('change', () => { play(i.checked ? 'perk' : 'peer'); bridge.panelSet(i.dataset.key, i.checked); });
  document.querySelectorAll('[data-pace]').forEach((b, n, all) => {
    b.addEventListener('click', () => bridge.panelSet('pace', b.dataset.pace));
    b.addEventListener('keydown', (e) => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const to = all[(n + d + all.length) % all.length]; to.focus(); bridge.panelSet('pace', to.dataset.pace); });
  });
  document.querySelectorAll('[data-do]').forEach((b) => b.addEventListener('click', () => bridge.panelDo(b.dataset.do)));
  $('openLog').addEventListener('click', (e) => { e.preventDefault(); bridge.panelDo('log'); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') bridge.panelDo('close'); });
  bridge.on('panel', show);
  bridge.panelGet().then(show);
  requestAnimationFrame(frame);
  if (first) setTimeout(() => play('perk'), 700);
})();
