/* Dodo renderer — the bird's state machine, his flight and the preview card.
   The rules he lives by are in docs/behavior.md. The one that shapes this file: a trip you asked for ends with
   the card open; a trip he chose himself ends with him standing on his perch, file in beak, until you look.
   Talks to the host through window.gofer (preload bridge in Electron, mock bridge in the web demo). */
(function () {
  'use strict';
  const bridge = window.gofer;
  const CR = window.Creature;
  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');
  const $ = (id) => document.getElementById(id);
  const el = { hello: $('hello'), ask: $('ask'), askInput: $('askInput'), status: $('status'), card: $('card'),
    cardIcon: $('cardIcon'), cardName: $('cardName'), cardMeta: $('cardMeta'), cardReason: $('cardReason'),
    cardSnippet: $('cardSnippet'), cardTerms: $('cardTerms'), cardTimer: $('cardTimer'),
    cardPreview: $('cardPreview'), cardImg: $('cardImg'), cardPreviewNote: $('cardPreviewNote'), cardRetry: $('cardRetry'), cardNo: $('cardNo'), cardUndo: $('cardUndo'), shelf: $('shelf') };
  let liveOn = false, shelfItems = [];

  // ---------- state ----------
  const c = { x: 0, y: 0, facing: -1, pose: 'rest', poseAt: performance.now(), rig: null, nod: 0, flap: 0, carrying: false, blink: 0,
    squash: 1, lookDir: 0, visible: true,
    view: 'side', scale: 1, squeeze: 1 };   // view: side | away | toward; scale is how near he is; squeeze is how edge-on, mid-turn
  const puffs = [], feathers = [], glints = [];
  let mode = 'idle';           // idle | ask | trip | waiting | present | happy
  let indexReady = false, docCount = 0, indexNote = '';
  let presentTimeoutSec = 14, eyelineFrac = 0.22, firstRun = false;
  let trip = null;             // current trip context
  let hover = false, hoverSince = 0, interactive = false, dragging = null;
  let holdMs = 10 * 60000, waitTimer = null;   // how long he stands there with something you haven't looked at
  const LOOK_MS = 350;                         // resting the pointer on him this long counts as looking; brushing past doesn't
  const mouse = { x: -999, y: -999 };
  let lastDraw = 0, tStart = performance.now();

  // ---------- layout ----------
  function L() {
    const W = window.innerWidth, H = window.innerHeight;
    return { W, H, standX: W - 34, perchY: Math.max(74, Math.round(H * eyelineFrac)) };
  }
  function resize() {
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(window.innerWidth * dpr); canvas.height = Math.round(window.innerHeight * dpr);
    canvas.style.width = window.innerWidth + 'px'; canvas.style.height = window.innerHeight + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (mode === 'idle' || mode === 'ask') snapToPerch();
    else if (mode === 'waiting' || mode === 'present') { const l = L(); c.x = l.standX; c.y = l.perchY; }
  }
  function snapToPerch() { const l = L(); c.x = l.standX; c.y = l.perchY; c.facing = -1; c.visible = true; c.squash = 1; c.view = 'side'; c.scale = 1; c.squeeze = 1; }
  window.addEventListener('resize', resize);

  // ---------- tiny tween engine ----------
  const tweens = new Set();
  const ease = { linear: (u) => u, inOut: (u) => u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2, out: (u) => 1 - Math.pow(1 - u, 3), in: (u) => u * u * u };
  function tween(obj, props, ms, fn) {
    return new Promise((resolve) => {
      const from = {}; for (const k in props) from[k] = obj[k];
      const t0 = performance.now(); const e = fn || ease.inOut;
      tweens.add({ step(now) { const u = Math.min(1, (now - t0) / ms); const v = e(u); for (const k in props) obj[k] = from[k] + (props[k] - from[k]) * v; if (u >= 1) { tweens.delete(this); resolve(); } } });
    });
  }
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  function tick(now) { for (const t of Array.from(tweens)) t.step(now); }

  /* The flight has depth. He leaves by turning his back and flying into the screen, shrinking toward a vanishing
     point until he's a speck; he comes back out of the same point facing you, growing as he gets nearer.
     from/to are how near he is (1 = on his perch, 0.05 = a speck, above 1 = closer to you than the screen).
     His place on screen follows from that, along the line from the vanishing point vp to `near`, plus a little climb. */
  const SPECK = 0.05;
  function flyDepth(view, vp, near, from, to, ms, o) {
    o = o || {};
    return new Promise((resolve) => {
      const t0 = performance.now(); let last = t0;
      const d0 = 1 / from - 1, d1 = 1 / to - 1, sN = Math.max(from, to);
      c.view = view; setPose('fly'); c.facing = -1;
      tweens.add({ step(now) {
        const u = Math.min(1, (now - t0) / ms), k = to < from ? Math.pow(u, 2.1) : 1 - Math.pow(1 - u, 2.1);
        const s = 1 / (1 + d0 + (d1 - d0) * k), w = (s - SPECK) / (sN - SPECK);
        c.scale = s; c.x = vp[0] + (near[0] - vp[0]) * w; c.y = vp[1] + (near[1] - vp[1]) * w - Math.sin(Math.PI * Math.min(1, w)) * (o.climb || 0);
        c.flap += (now - last) / 1000 * 26; last = now;
        if (u >= 1) { tweens.delete(this); resolve(); }
      } });
    });
  }
  /* Turn between side-on and front/back views: narrow to a sliver, swap the drawing, open out again. */
  async function turnTo(view, ms) { const a = tween(c, { squeeze: 0.15 }, ms / 2, ease.in); await a; c.view = view; c.facing = -1; await tween(c, { squeeze: 1 }, ms / 2, ease.out); }
  /* Still searching: a speck going round and round, far away. */
  let orbit = null;
  function circle(vp) {
    const o = orbit = { done: false }; const t0 = performance.now(); let r = 0;
    c.view = 'toward'; c.scale = 0.1; c.carrying = false; c.visible = true;
    tweens.add({ step(now) { const u = (now - t0) / 1000; r += ((o.done ? 0 : 1) - r) * 0.12; c.view = Math.cos(u * 3) > 0 ? 'away' : 'toward'; c.flap = u * 26;
      c.x = vp[0] + Math.sin(u * 3) * 30 * r; c.y = vp[1] - Math.cos(u * 3) * 8 * r; c.scale = 0.1 - Math.cos(u * 3) * 0.02 * r;
      if (o.done && r < 0.1) { tweens.delete(this); if (orbit === o) orbit = null; } } });
  }
  function flapping(ms) { const t0 = performance.now(); let last = t0; tweens.add({ step(now) { c.flap += (now - last) / 1000 * 26; last = now; if (now - t0 >= ms) tweens.delete(this); } }); }
  const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  async function land(soft) { setPose('land'); c.squash = soft ? 0.9 : 0.78; if (!soft) dust(); await tween(c, { squash: 1.05 }, 120, ease.out); await tween(c, { squash: 1 }, 110, ease.inOut); }
  function dust() { const l = L(); for (let i = 0; i < 4; i++) puffs.push({ x: c.x + (Math.random() - 0.5) * 30, y: l.perchY - 1, r: 2 + Math.random() * 3, vx: (Math.random() - 0.5) * 50, vy: -10 - Math.random() * 20, life: 0.8 }); }
  function glint(p) { glints.push({ x: p[0], y: p[1], life: 1 }); } // where he went, and where he'll come from
  function shed(n) { const cols = [CR.colors.red, CR.colors.yellow, CR.colors.blue]; for (let i = 0; i < n; i++) feathers.push({ x: c.x + (Math.random() - 0.5) * 24, y: c.y - 24, vx: (Math.random() - 0.5) * 40, vy: -30 - Math.random() * 20, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 3, alpha: 1.3, color: cols[(Math.random() * 3) | 0] }); }

  // ---------- phases ----------
  /* A phase from creature.js. One-off phases (a preen, a ruffle, a bow) play through and hand over to `then`. */
  let poseTimer = null;
  function setPose(name, then) {
    clearTimeout(poseTimer); poseTimer = null;
    if (c.pose !== name || CR.PHASES[name].once) { c.pose = name; c.poseAt = performance.now(); }
    if (then && CR.PHASES[name].once) poseTimer = setTimeout(() => { if (c.pose === name) setPose(then); }, CR.PHASES[name].once);
  }
  /* What he does when there's nothing to do: mostly nothing. A small fidget every minute or so, never while you're
     being offered anything, and after five quiet minutes he dozes off. A live session keeps him awake. */
  let lastStir = performance.now();
  const FIDGETS = ['peer', 'preen', 'ruffle', 'peer'], DOZE_MS = 5 * 60000;
  function stir() { lastStir = performance.now(); if (c.pose === 'doze') setPose('perk', 'rest'); }
  (async function fidgetLoop() {
    for (;;) {
      await wait(40000 + Math.random() * 50000);
      if (mode !== 'idle' || c.pose !== 'rest' || (calm && calm.matches)) continue;
      if (!liveOn && performance.now() - lastStir > DOZE_MS) setPose('doze');
      else if (!hover) setPose(FIDGETS[(Math.random() * FIDGETS.length) | 0], 'rest');
    }
  })();

  // ---------- blinking / looking ----------
  async function blinkLoop() { while (true) { await wait(2500 + Math.random() * 3500); if (mode === 'idle' || mode === 'waiting' || mode === 'present') { await tween(c, { blink: 1 }, 70); await tween(c, { blink: 0 }, 90); } } }
  blinkLoop();

  // ---------- the trip ----------
  /* He leaves from his perch, flies into the screen, is gone for exactly as long as the search takes (with a short
     floor so it reads as a trip), and comes back out toward you. An empty perch means "looking"; a file in his beak
     means "found". A trip you asked for uses the room it needs and swoops up close before he lands. One he chose
     himself happens right at his perch, and he never comes nearer than his own size, so nothing crosses your work. */
  const PACE = {
    brisk:  { crouch: 130, turn: 150, out: 560, away: 320, back: 760, land: 300 },
    stroll: { crouch: 220, turn: 240, out: 1050, away: 800, back: 1400, land: 460 }
  };
  let tripPace = 'brisk';
  /* o.invited: false when he's going on his own idea. It decides both the route and what happens when he lands. */
  async function runTrip(tripMode, task, excludes, o) {
    if (mode !== 'idle' && mode !== 'present') return;
    o = o || {};
    const invited = o.invited != null ? !!o.invited : tripMode === 'task'; // is he going because you said so?
    hideCard(false); hideStatus(); el.hello.classList.add('hidden'); clearTimeout(waitTimer);
    trip = { mode: tripMode, task, excludes: excludes || [], invited: o.recall ? o.recall.invited : invited, recalled: !!o.recall, id: Date.now() };
    mode = 'trip'; placeShelf();
    const l = L(), P = PACE[tripPace] || PACE.brisk;
    const fetchP = (o.recall ? bridge.recall(o.recall.id).then((p) => (p && !p.gone ? { found: true, proposal: p } : { found: false, gone: true }))
      : bridge.fetch({ mode: tripMode, task: task || null, exclude: trip.excludes, invited })).catch((e) => ({ found: false, error: String(e) }));

    c.lookDir = 0; c.blink = 0; c.facing = -1; stir();
    if (o.recall) { setPose('oops'); await wait(CR.PHASES.oops.once); } // a double take, then straight back out
    setPose('crouch'); await tween(c, { squash: 0.86 }, P.crouch, ease.out); c.squash = 1; setPose('fly'); c.carrying = false;
    if (invited) shed(2);
    // the vanishing point: out over the screen when you sent him, just behind his perch when it was his idea
    const vp = invited ? [l.standX - 250, l.perchY + 30] : [l.standX - 30, l.perchY - 34];
    const lift = invited ? 26 : 12;
    flapping(P.turn); await Promise.all([turnTo('away', P.turn), tween(c, { y: l.perchY - lift }, P.turn, ease.out)]);
    await flyDepth('away', vp, [l.standX, l.perchY - lift], 1, SPECK, P.out, { climb: invited ? 46 : 10 });
    c.visible = false; if (invited) glint(vp); syncInteractive();

    const t0 = performance.now(), floor = o.recall ? 140 : P.away;
    const circling = invited ? setTimeout(() => circle(vp), floor + 250) : null; // a long search: a speck, circling far off
    const res = await fetchP;
    const left = floor - (performance.now() - t0); if (left > 0) await wait(left);
    clearTimeout(circling); if (orbit) { orbit.done = true; await wait(160); }
    const previewP = res.found && bridge.preview ? bridge.preview(res.proposal.id).catch(() => null) : Promise.resolve(null);

    if (invited) glint(vp);
    c.visible = true; c.carrying = !!res.found;
    const m = L(), close = invited && !(calm && calm.matches) ? 1.7 : 1;   // how near he swoops before landing
    const near = invited ? [m.standX - 118, m.perchY + 34] : [m.standX, m.perchY - lift];
    await flyDepth('toward', vp, near, SPECK, close, P.back, { climb: invited ? 30 : 10 });
    flapping(P.land);
    await Promise.all([turnTo('side', P.land * 0.6), tween(c, { scale: 1, x: m.standX }, P.land, ease.inOut),
      tween(c, { y: m.perchY - lift }, P.land * 0.6, ease.out).then(() => tween(c, { y: m.perchY }, P.land * 0.4, ease.in))]);
    c.x = m.standX; c.y = m.perchY; c.scale = 1; c.squeeze = 1; c.view = 'side';
    await land(!invited);

    if (res.found) {
      trip.proposal = res.proposal; trip.alternativesLeft = res.alternativesLeft; trip.previewP = previewP;
      if (invited) { mode = 'present'; setPose('offer'); await wait(160); showCard(res.proposal, o.recall ? 'Back again. I haven\u2019t counted that against it.' : res.proposal.reason || res.reason, previewP); }
      else waitToBeSeen();
    } else if (!invited) { setPose('rest'); mode = 'idle'; trip = null; } // his idea, his problem: no announcement
    else {
      setPose('shrug', 'rest');
      const more = (excludes || []).length > 0;
      showStatus(res.error ? 'Something went wrong. Check the log.' : res.gone ? 'That file isn\u2019t there any more.' : more ? 'Nothing better than that.' : tripMode === 'task' ? 'Couldn\u2019t find it. Right-click me if I missed one.' : 'That was the best I had.', more ? 7000 : 4200, more && !res.gone && past.length ? { label: 'Bring the last one back', fn: undo } : null);
      mode = 'idle'; trip = null;
    }
    syncInteractive();
  }

  // ---------- rule 1: he waits at the edge until you look ----------
  /* He stands there with the file and does nothing else: no card, no sound, no words, no countdown. Resting the
     pointer on him, or clicking him, opens the card. If you never look, that is not a "no"; he puts it away and
     learns nothing from it, because all it says is that you were busy. */
  function waitToBeSeen() {
    mode = 'waiting'; setPose('wait'); c.carrying = true; hoverSince = 0;
    clearTimeout(waitTimer); waitTimer = setTimeout(putAway, holdMs);
  }
  async function putAway() {
    if (mode !== 'waiting' || !trip) return;
    const p = trip.proposal; bridge.decide({ id: p.id, outcome: 'unseen' }); remember(trip);
    c.carrying = false; setPose('rest'); mode = 'idle'; trip = null; placeShelf(); syncInteractive();
  }
  function lookAtIt() {
    if (mode !== 'waiting' || !trip) return;
    clearTimeout(waitTimer); mode = 'present';
    stir(); setPose('offer'); showCard(trip.proposal, trip.proposal.reason, trip.previewP); syncInteractive();
  }

  // ---------- undo: go back for the last one ----------
  /* "Actually, that was the one." He takes back whatever he's holding, returns with the find before it, and the verdict
     on that find is withdrawn: it was never a wrong file, so nothing is learned from it (engine.withdraw). What he was
     holding gets no verdict either. Steps back as far as the last ten finds. */
  const past = [];
  function remember(t) {
    past.push({ id: t.proposal.id, name: t.proposal.name, mode: t.mode, task: t.task, excludes: t.excludes, invited: t.invited });
    if (past.length > 10) past.shift(); if (bridge.past) bridge.past(past[past.length - 1].name);
  }
  function undo() {
    if (mode === 'ask') closeAsk();
    if ((mode !== 'idle' && mode !== 'present' && mode !== 'waiting') || dragging) return;
    if (!past.length) { showStatus('I don\u2019t have a last one to bring back.', 3000); return; }
    const last = past.pop(); if (bridge.past) bridge.past(past.length ? past[past.length - 1].name : null);
    clearTimeout(waitTimer); mode = 'idle';
    return runTrip(last.mode, last.task, last.excludes, { invited: true, recall: last });
  }
  const UNDO_WORDS = /^(undo|go back|(please )?(go back and )?(go )?(bring|get|give|fetch)( me)?( back)? (it|that|that one|the last one|the last file|the previous one|the previous file|what(ever)? you (just )?had)( back)?( please)?|(the )?(last|previous) (one|file))[.!]?$/i;

  // ---------- card ----------
  let cardTimer = null, cardShownAt = 0, cardRemaining = 0, hideTimer = null;
  function timeAgo(ms) { const d = (Date.now() - ms) / 1000; if (d < 90) return 'just now'; if (d < 3600) return Math.round(d / 60) + 'm ago'; if (d < 86400 * 2) return Math.round(d / 3600) + 'h ago'; if (d < 86400 * 60) return Math.round(d / 86400) + 'd ago'; return Math.round(d / 86400 / 30) + 'mo ago'; }
  function escapeHtml(s) { return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch])); }
  function showPreview(previewP, forId) {
    const box = el.cardPreview, img = el.cardImg;
    img.classList.remove('loaded'); img.removeAttribute('src'); el.cardPreviewNote.classList.add('hidden');
    box.classList.remove('hidden', 'page'); box.classList.add('loading'); el.card.classList.add('has-preview');
    const giveUp = () => { box.classList.add('hidden'); box.classList.remove('loading'); el.card.classList.remove('has-preview', 'wide'); };
    Promise.race([previewP, wait(9000).then(() => null)]).then((pv) => {
      if (!trip || !trip.proposal || trip.proposal.id !== forId) return;
      if (!pv || !pv.dataUrl) { if (pv && pv.note) { box.classList.remove('loading'); img.removeAttribute('src'); el.cardPreviewNote.textContent = pv.note; el.cardPreviewNote.classList.remove('hidden'); box.style.height = '44px'; } else giveUp(); return; }
      box.style.height = '';
      box.classList.toggle('page', pv.kind === 'page' || pv.kind === 'cover');
      img.onload = () => { box.classList.remove('loading'); img.classList.add('loaded'); };
      img.onerror = giveUp;
      img.src = pv.dataUrl;
    });
  }
  function showCard(p, reason, previewP) {
    const l = L();
    el.card.classList.remove('wide'); el.cardPreview.style.height = '';
    if (previewP) showPreview(previewP, p.id); else { el.cardPreview.classList.add('hidden'); el.card.classList.remove('has-preview'); }
    el.cardIcon.textContent = (p.ext || 'file').replace('.', '').toUpperCase().slice(0, 4);
    el.cardName.textContent = p.name; el.cardName.title = p.path;
    el.cardMeta.textContent = (p.dirLabel || p.dir || '') + ' · ' + (p.mtime ? timeAgo(p.mtime) : '');
    if (reason) { el.cardReason.textContent = reason; el.cardReason.classList.remove('hidden'); } else el.cardReason.classList.add('hidden');
    // snippet with highlights
    let html = escapeHtml(p.snippet || '');
    if (p.matched && p.matched.length) {
      const words = p.matched.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).filter((w) => w.length > 1).sort((a, b) => b.length - a.length);
      if (words.length) html = html.replace(new RegExp('(^|[^\\w])(' + words.join('|') + ')(\\w*)', 'gi'), (m, pre, w, rest) => pre + '<mark>' + w + rest + '</mark>');
    }
    el.cardSnippet.innerHTML = html; el.cardSnippet.classList.toggle('hidden', !html);
    // an uninvited find gets a plain way to say no that doesn't send him off again
    if (el.cardNo) el.cardNo.classList.toggle('hidden', !!(trip && trip.invited));
    el.cardRetry.textContent = trip && trip.invited ? 'Not this one' : 'Keep looking';
    { const back = past[past.length - 1], show = !!(back && trip && !trip.recalled && trip.excludes.length); // only when this one replaced another
      if (el.cardUndo) { el.cardUndo.classList.toggle('hidden', !show); if (show) el.cardUndo.textContent = '\u21a9 Go back to ' + shorten(back.name); } }
    el.cardTerms.innerHTML = (p.matched || []).slice(0, 7).map((w) => '<span>' + escapeHtml(w) + '</span>').join('');
    clearTimeout(hideTimer);
    el.card.classList.remove('hidden', 'out', 'fly', 'counting', 'paused');
    positionCard();
    requestAnimationFrame(() => { el.card.classList.add('in'); startCardTimer(presentTimeoutSec * 1000); });
  }
  function positionCard() {
    const l = L(); const w = el.card.offsetWidth, h = el.card.offsetHeight;
    const right = l.standX - 58; const cy = l.perchY - 40;
    el.card.style.left = Math.max(8, right - w) + 'px';
    el.card.style.top = Math.max(8, Math.min(l.H - h - 8, cy - h / 2)) + 'px';
  }
  function startCardTimer(ms) {
    cardRemaining = ms; cardShownAt = performance.now();
    el.card.style.setProperty('--present-ms', ms + 'ms');
    el.card.classList.remove('paused'); void el.card.offsetWidth; el.card.classList.add('counting');
    clearTimeout(cardTimer); cardTimer = setTimeout(() => decide('ignore'), ms);
  }
  function pauseCardTimer() { if (!cardTimer) return; clearTimeout(cardTimer); cardTimer = null; cardRemaining -= performance.now() - cardShownAt;
    const sx = Math.max(0, cardRemaining / (presentTimeoutSec * 1000)); el.card.classList.remove('counting'); el.card.classList.add('paused'); el.cardTimer.style.transform = 'scaleX(' + sx + ')'; }
  function resumeCardTimer() { if (cardTimer || mode !== 'present') return; el.cardTimer.style.transform = ''; startCardTimer(Math.max(3000, cardRemaining)); }
  function hideCard(fly) { clearTimeout(cardTimer); cardTimer = null; if (el.card.classList.contains('hidden')) return; el.card.classList.remove('in', 'counting', 'paused'); el.card.classList.add(fly ? 'fly' : 'out'); clearTimeout(hideTimer); hideTimer = setTimeout(() => { el.card.classList.add('hidden'); syncInteractive(); }, 560); }

  async function decide(outcome) {
    if (mode !== 'present' || !trip) return;
    const p = trip.proposal, was = trip, excludes = trip.excludes.concat([p.path]);
    // a file you called back and then let fade: you only wanted another look, so nothing is said about it
    if (!(was.recalled && outcome === 'ignore')) bridge.decide({ id: p.id, outcome });
    remember(was); stir();
    if (outcome === 'accept' || outcome === 'reveal') {
      hideCard(true); mode = 'happy'; c.carrying = false; setPose('happy', 'rest'); shed(3);
      await wait(1100); if (mode === 'happy') { mode = 'idle'; trip = null; }
    } else if (outcome === 'retry') {
      hideCard(false); await wait(120);
      mode = 'idle'; runTrip(was.mode, was.task, excludes, { invited: true }); // you told him to go, so this one is asked for
    } else { // ignore / dismiss
      hideCard(false); c.carrying = false; if (outcome === 'dismiss') setPose('okay', 'rest'); else setPose('rest'); mode = 'idle'; trip = null;
      if (outcome === 'dismiss') showStatus(was.invited ? 'Okay.' : p.forDoc ? 'Okay. Not with ' + shorten(p.forDoc) + ' again.' : 'Okay. I won\u2019t bring that one again here.', 6000, { label: 'Undo', fn: undo });
    }
    placeShelf(); syncInteractive();
  }
  const shorten = (s) => { s = String(s); return s.length > 34 ? s.slice(0, 32) + '\u2026' : s; };
  // Open on press-and-release inside the card rather than the 'click' event: on Windows the card can move
  // a pixel or lose the press to its own fade-in, and then 'click' never fires.
  let cardPress = false;
  el.card.addEventListener('mousedown', (e) => { if (e.button === 0) { cardPress = true; if (bridge.click) bridge.click({ on: 'card', mode }); } });
  el.card.addEventListener('mouseup', (e) => {
    if (e.button !== 0 || !cardPress) return; cardPress = false; e.stopPropagation();
    if (el.cardUndo && el.cardUndo.contains(e.target)) undo(); else if (el.cardRetry.contains(e.target)) decide('retry'); else if (el.cardNo && el.cardNo.contains(e.target)) decide('dismiss'); else decide('accept');
  });
  el.card.addEventListener('click', (e) => e.stopPropagation());
  el.card.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); decide('reveal'); });
  el.card.addEventListener('mouseenter', pauseCardTimer);
  // hover the picture to open the card wide; click the picture (or anywhere on the card) to open the file
  el.cardPreview.addEventListener('mouseenter', () => { if (!el.cardPreview.classList.contains('hidden') && el.cardImg.getAttribute('src')) el.card.classList.add('wide'); });
  // Once wide it stays wide until you decide: shrinking it on the way out moved "click to open" out from
  // under the pointer, so the click landed on empty screen.
  el.card.addEventListener('mouseleave', resumeCardTimer);

  // ---------- ask bubble ----------
  function openAsk() {
    mode = 'ask'; stir(); setPose('listen'); c.lookDir = 0; hideStatus(); placeShelf();
    const l = L(); el.ask.classList.remove('hidden');
    el.ask.style.left = (l.standX - 60 - 280) + 'px'; el.ask.style.top = (c.y - 70) + 'px';
    bridge.focus(true); el.askInput.value = ''; setTimeout(() => el.askInput.focus(), 30);
    // Windows sometimes refuses the first request for the keyboard (right after another app opened); ask again.
    setTimeout(() => { if (mode === 'ask' && !document.hasFocus()) { bridge.focus(true); setTimeout(() => el.askInput.focus(), 60); } }, 250);
  }
  function closeAsk() { el.ask.classList.add('hidden'); bridge.focus(false); if (mode === 'ask') { mode = 'idle'; setPose('rest'); } syncInteractive(); }
  el.askInput.addEventListener('input', () => { c.nod = 1; }); // he nods along as you type
  el.askInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeAsk(); }
    else if (e.key === 'Enter') { e.preventDefault(); const q = el.askInput.value.trim(); closeAsk(); if (q) { if (UNDO_WORDS.test(q)) undo(); else runTrip('task', q, []); } }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && mode === 'present') decide('dismiss');
    else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && mode !== 'ask' && past.length) { e.preventDefault(); undo(); }
  });

  // ---------- status pill / hello ----------
  let statusTimer = null;
  function showStatus(text, ms, action) { const l = L(); el.status.textContent = text; el.status.classList.remove('hidden');
    el.status.classList.toggle('act', !!action);
    if (action) { const b = document.createElement('button'); b.type = 'button'; b.textContent = action.label; b.addEventListener('mousedown', (e) => e.stopPropagation()); b.addEventListener('mouseup', (e) => { e.stopPropagation(); if (e.button === 0) { hideStatus(); action.fn(); } }); el.status.appendChild(b); }
    el.status.style.left = Math.max(8, l.standX - 66 - el.status.offsetWidth) + 'px'; el.status.style.top = (l.perchY - 50) + 'px';
    clearTimeout(statusTimer); if (ms) statusTimer = setTimeout(hideStatus, ms); }
  function hideStatus() { clearTimeout(statusTimer); el.status.classList.add('hidden'); el.status.classList.remove('act'); }
  function showHello() { const l = L(); hideStatus(); el.hello.classList.remove('hidden'); el.hello.style.left = (l.standX - 60 - 280) + 'px'; el.hello.style.top = (l.perchY - 66) + 'px'; setTimeout(() => el.hello.classList.add('hidden'), 9000); }

  // ---------- pointer / click-through ----------
  function bodyCenter() { return { x: c.x - 4, y: c.y - 28 }; }
  function overCreature(x, y) { if (!c.visible || mode === 'trip') return false; // in flight he never catches a click meant for your work
    const b = bodyCenter(); return Math.hypot(x - b.x, y - b.y) < 36; }
  function overNest(x, y) { if (!shelfItems.length || mode !== 'idle') return false; const l = L(); return Math.abs(x - (l.standX + 2)) < 26 && y > l.perchY + 4 && y < l.perchY + 40; }
  function overDom(x, y) { const e = document.elementFromPoint(x, y); return !!(e && e !== document.body && e !== canvas && e !== document.documentElement); }
  /* Where Dodo and his UI are, so the host can catch clicks there even if Windows never forwards mouse moves to us. */
  let lastZones = '', lastZonesAt = 0;
  function reportZones(now) {
    if (!bridge.hitZones || now - lastZonesAt < 80) return;
    const z = [];
    if (c.visible && mode !== 'trip') { const b = bodyCenter(); z.push([Math.round(b.x - 36), Math.round(b.y - 36), 72, 72]); }
    if (shelfItems.length && mode === 'idle') { const l = L(); z.push([l.standX - 24, l.perchY + 6, 52, 34]); }
    for (const e of [el.card, el.ask, el.shelf].concat(el.status.classList.contains('act') ? [el.status] : [])) if (!e.classList.contains('hidden')) { const r = e.getBoundingClientRect(); if (r.width) z.push([Math.round(r.left) - 6, Math.round(r.top) - 6, Math.round(r.width) + 12, Math.round(r.height) + 12]); }
    if (el.cardUndo && !el.card.classList.contains('hidden') && !el.cardUndo.classList.contains('hidden')) { const r = el.cardUndo.getBoundingClientRect(); z.push([r.left, r.top, r.width, r.height].map(Math.round)); } // inside the card already; listed so the Windows click test can aim at it
    const key = JSON.stringify(z);
    if (key !== lastZones) { lastZones = key; lastZonesAt = now; bridge.hitZones(z); }
  }
  function syncInteractive() {
    const want = hover || overNest(mouse.x, mouse.y) || overDom(mouse.x, mouse.y) || mode === 'ask' || !!dragging;
    if (want !== interactive) { interactive = want; bridge.setInteractive(want); }
    canvas.classList.toggle('hand', hover && !dragging); canvas.classList.toggle('grab', !!dragging);
  }
  window.addEventListener('mousemove', (e) => {
    mouse.x = e.clientX; mouse.y = e.clientY;
    const h = overCreature(e.clientX, e.clientY); if (h && (!hover || !hoverSince)) hoverSince = performance.now(); if (h && !hover) stir(); hover = h;
    peekNest();
    if (dragging && !dragging.fixed) { if (!dragging.moved && Math.abs(e.clientY - dragging.y0) > 4) dragging.moved = true;
      if (dragging.moved) { const l = L(); eyelineFrac = Math.min(0.9, Math.max(0.06, e.clientY / l.H)); snapToPerch(); if (c.pose !== 'drag') setPose('drag'); } }
    syncInteractive();
  });
  window.addEventListener('mouseleave', () => { hover = false; mouse.x = mouse.y = -999; peekNest(); syncInteractive(); });
  window.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    if (!overCreature(e.clientX, e.clientY)) return;
    if (mode === 'waiting') { if (bridge.click) bridge.click({ on: 'him', mode }); lookAtIt(); return; } // the first click is "show me"
    if (bridge.click) bridge.click({ on: 'him', mode, x: e.clientX, y: e.clientY, focused: document.hasFocus() });
    if (mode === 'happy') { mode = 'idle'; setPose('rest'); trip = null; } // don't make him wait out his little celebration
    if (mode === 'idle' || mode === 'present') dragging = { y0: e.clientY, moved: false, fixed: mode !== 'idle' };
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button !== 0) return;
    if (dragging) {
      const d = dragging; dragging = null;
      if (d.moved) { bridge.saveUi({ eyelineFrac }); setPose('land', 'rest'); }
      else if (mode === 'idle') openAsk();
      // Clicking him always means "I have a new job for you": the card steps aside (a soft no) and the box opens.
      else if (mode === 'present') decide('ignore').then(() => { if (mode === 'idle') openAsk(); });
      syncInteractive(); return;
    }
    cardPress = false;
    if (mode === 'ask' && !overCreature(e.clientX, e.clientY) && !overDom(e.clientX, e.clientY)) closeAsk();
  });
  canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); if (overCreature(e.clientX, e.clientY)) bridge.menu({ x: e.clientX, y: e.clientY }); });

  // ---------- host events ----------
  bridge.on('index-progress', (p) => {
    const was = indexReady; indexReady = !!p.ready; docCount = p.count || 0; indexNote = p.note || '';
    if (!indexReady) { if (mode === 'idle') setPose('read'); showStatus('Reading your folders… ' + docCount.toLocaleString() + ' files', 0); }
    else if (!was) { if (mode === 'idle') setPose('perk', 'rest'); if (el.hello.classList.contains('hidden')) showStatus('Ready · ' + docCount.toLocaleString() + ' files indexed', 2600); }
  });
  bridge.on('status', (m) => { if (m && m.text) showStatus(m.text, 6000); });
  bridge.on('auto-trip', (d) => { if (mode === 'idle' && !dragging) runTrip(d && d.live ? 'live' : 'auto', null, [], { invited: false }); });
  // ---------- live session ----------
  /* What he finds while you work goes into the nest under his perch as an egg: a count, no names, nothing to read.
     Rest the pointer on him or the nest and the names open; move away and they fold up again. */
  let nestOpen = false, nestTimer = null, nestBump = 0, eggGrow = 1;
  const eggs = new Map(); // find id -> colour; the egg and its name tag match, and a find keeps its colour
  bridge.on('live', (s) => { liveOn = !!s.on; if (mode === 'idle') { stir(); setPose('perk', 'rest'); } if (s.note) showStatus(s.note, 3200); if (!liveOn) renderShelf([]); });
  bridge.on('shelf', (items) => renderShelf(items || []));
  function renderShelf(items) {
    if (items.some((it) => !eggs.has(it.id))) { nestBump = 1; eggGrow = 0; if (mode === 'idle' && c.pose !== 'doze') setPose('lay', 'rest'); }
    shelfItems = items; if (!items.length) nestOpen = false;
    for (const id of [...eggs.keys()]) if (!items.some((it) => it.id === id)) eggs.delete(id);
    for (const it of items) if (!eggs.has(it.id)) eggs.set(it.id, ['red', 'yellow', 'blue'].find((k) => ![...eggs.values()].includes(k)) || 'red');
    el.shelf.innerHTML = '';
    if (items.length) { const h = document.createElement('div'); h.className = 'shelf-head'; h.textContent = 'Found while you work'; el.shelf.appendChild(h); }
    for (const it of items) {
      const chip = document.createElement('div'); chip.className = 'chip ' + eggs.get(it.id); chip.title = (it.reason ? it.reason + '\n' : '') + it.path;
      const ext = document.createElement('span'); ext.className = 'cx'; ext.textContent = (it.ext || 'file').replace('.', '').toUpperCase().slice(0, 4);
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = it.name;
      const x = document.createElement('button'); x.className = 'x'; x.type = 'button'; x.textContent = '\u00d7'; x.title = 'Not useful';
      chip.append(ext, nm, x);
      chip.addEventListener('mousedown', (e) => e.stopPropagation());
      chip.addEventListener('mouseup', (e) => {
        if (e.button !== 0) return; e.stopPropagation();
        if (x.contains(e.target)) { bridge.shelfDrop(it.id); return; }
        presentFromShelf(it.id);
      });
      el.shelf.appendChild(chip);
    }
    placeShelf(); syncInteractive();
  }
  function placeShelf() {
    const show = shelfItems.length > 0 && mode === 'idle' && nestOpen;
    el.shelf.classList.toggle('hidden', !show);
    if (!show) return;
    const l = L();
    el.shelf.style.right = (l.W - (l.standX - 34)) + 'px';
    el.shelf.style.top = Math.max(8, Math.min(l.H - el.shelf.offsetHeight - 8, l.perchY - 6)) + 'px';
  }
  function peekNest() {
    const on = mode === 'idle' && shelfItems.length > 0 && (hover || overNest(mouse.x, mouse.y) || (nestOpen && el.shelf.contains(document.elementFromPoint(mouse.x, mouse.y))));
    if (on) { clearTimeout(nestTimer); nestTimer = null; if (!nestOpen) { nestOpen = true; placeShelf(); } }
    else if (nestOpen && !nestTimer) nestTimer = setTimeout(() => { nestTimer = null; nestOpen = false; placeShelf(); syncInteractive(); }, 700); // time to cross the gap
  }
  /* Hand over something from the shelf: he already has it, so no trip, just the card. */
  async function presentFromShelf(id) {
    if (mode !== 'idle') return;
    const p = await bridge.shelfTake(id); if (!p || mode !== 'idle') return;
    trip = { mode: 'live', task: null, excludes: [], invited: false, id: Date.now(), proposal: p, alternativesLeft: 1 };
    mode = 'present'; stir(); setPose('offer'); c.carrying = true; c.facing = -1; placeShelf();
    const previewP = bridge.preview ? bridge.preview(p.id).catch(() => null) : null;
    trip.previewP = previewP;
    await wait(180);
    showCard(p, p.reason, previewP); syncInteractive();
  }
  bridge.on('resize', () => resize());
  bridge.on('undo', () => undo());
  bridge.on('ask', () => { if (mode === 'waiting') lookAtIt(); else if (mode === 'idle' && !dragging) openAsk(); });
  let lastSentMode = null;
  setInterval(() => { if (mode !== lastSentMode) { lastSentMode = mode; if (bridge.mode) bridge.mode(mode); } }, 400);
  bridge.on('settings', (s) => { if (s.tripPace) tripPace = s.tripPace; if (s.presentTimeoutSec) presentTimeoutSec = s.presentTimeoutSec; if (s.holdMin) holdMs = s.holdMin * 60000; if (s.eyelineFrac) { eyelineFrac = s.eyelineFrac; if (mode === 'idle') snapToPerch(); } });

  // ---------- drawing ----------
  function drawCreature(t) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.scale(c.scale, c.scale);
    if (c.scale < 0.12) ctx.globalAlpha = Math.max(0, (c.scale - SPECK) / (0.12 - SPECK)); // distance haze
    if (c.view === 'side') { ctx.scale(c.squeeze, 1); CR.drawBird(ctx, { facing: c.facing, rig: c.rig, pt: (performance.now() - c.poseAt) / 1000, flap: c.flap, carrying: c.carrying, blink: c.blink, squash: c.squash, lookDir: c.lookDir, t }); }
    else CR.drawBirdDepth(ctx, { away: c.view === 'away', flap: c.flap, carrying: c.carrying, blink: c.blink, squeeze: c.squeeze, t });
    ctx.restore();
  }
  function frame(now) {
    requestAnimationFrame(frame);
    tick(now);
    if (mode === 'waiting' && hover && hoverSince && now - hoverSince > LOOK_MS) lookAtIt();
    const still = (c.pose === 'rest' || c.pose === 'wait' || c.pose === 'doze') && tweens.size === 0 && puffs.length === 0 && feathers.length === 0 && glints.length === 0;
    if (still && now - lastDraw < (c.pose === 'doze' ? 100 : 50)) return; // 20 fps at rest, 10 asleep
    const dt = Math.min(0.05, (now - lastDraw) / 1000) || 0.016; lastDraw = now;
    const t = (now - tStart) / 1000; const l = L();
    c.nod = Math.max(0, c.nod - dt * 5);
    c.rig = CR.ease(c.rig, c.pose, (now - c.poseAt) / 1000, t, dt, { flap: c.flap, nod: c.nod });
    // look at the cursor when he's got nothing better to do; while he waits he keeps his eyes to himself
    if (mode === 'idle' || mode === 'present') { const b = bodyCenter(); const target = mouse.x < 0 ? 0 : Math.max(-1, Math.min(1, (mouse.x - b.x) / 240)) * c.facing; c.lookDir += (target - c.lookDir) * 0.15; }
    ctx.clearRect(0, 0, l.W, l.H);
    for (let i = puffs.length - 1; i >= 0; i--) { const p = puffs[i]; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 40 * dt; p.life -= dt * 1.6; p.r += 7 * dt; if (p.life <= 0) puffs.splice(i, 1); else CR.drawPuff(ctx, p.x, p.y, p.r, p.life * 0.6); }
    // the nest, then the perch, then him: his perch stays put while he's away, which is how you know he's looking
    if (shelfItems.length) { nestBump = Math.max(0, nestBump - dt * 2); eggGrow = Math.min(1, eggGrow + dt * 2.2); ctx.save(); ctx.translate(l.standX + 2, l.perchY + 22); CR.drawNest(ctx, shelfItems.slice(0, 3).map((it) => CR.colors[eggs.get(it.id)]), Math.sin(nestBump * 14) * nestBump * 0.25, eggGrow); ctx.restore(); }
    ctx.save(); ctx.translate(l.W - 2, l.perchY); CR.drawPerch(ctx, { live: liveOn, t }); ctx.restore();
    for (let i = feathers.length - 1; i >= 0; i--) { const s = feathers[i]; s.vy = Math.min(38, s.vy + 90 * dt); s.x += (s.vx + Math.sin(now / 260 + i) * 22) * dt; s.y += s.vy * dt; s.rot += s.vr * dt; s.alpha -= dt * 0.75; if (s.alpha <= 0) feathers.splice(i, 1); else CR.drawFeather(ctx, s); }
    for (let i = glints.length - 1; i >= 0; i--) { const g = glints[i]; g.life -= dt * 3.2; if (g.life <= 0) glints.splice(i, 1); else CR.drawGlint(ctx, g.x, g.y, g.life); }
    if (c.visible) drawCreature(t);
    if (mode === 'present' && !el.card.classList.contains('hidden')) positionCard();
    reportZones(now);
    if (!el.status.classList.contains('hidden') && !indexReady) { el.status.style.left = Math.max(8, l.standX - 66 - el.status.offsetWidth) + 'px'; el.status.style.top = (l.perchY - 50) + 'px'; }
  }

  // ---------- boot ----------
  (async function boot() {
    resize();
    try {
      const s = await bridge.getState();
      indexReady = !!s.ready; docCount = s.count || 0; presentTimeoutSec = s.presentTimeoutSec || 14; tripPace = s.tripPace || 'brisk'; eyelineFrac = s.eyelineFrac || 0.22; holdMs = (s.holdMin || 10) * 60000; firstRun = !!s.firstRun;
    } catch (e) { /* mock bridges may not implement everything */ }
    snapToPerch();
    if (!indexReady) { setPose('read'); showStatus('Reading your folders…', 0); }
    if (firstRun) showHello();
    requestAnimationFrame(frame);
  })();

  // expose a little for the demo page
  window.__gofer = { runTrip, undo, state: () => mode, play: (n) => { if (mode !== 'idle' || !CR.PHASES[n]) return; stir(); setPose(n, 'rest'); if (!CR.PHASES[n].once) { clearTimeout(poseTimer); poseTimer = setTimeout(() => { if (c.pose === n) setPose('rest'); }, 6000); } }, pose: () => c.pose, setHoldMs: (ms) => { holdMs = ms; } };
})();
