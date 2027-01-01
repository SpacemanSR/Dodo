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
  const el = { hello: $('hello'), ask: $('ask'), askInput: $('askInput'), askGo: $('askGo'), status: $('status'), card: $('card'),
    cardIcon: $('cardIcon'), cardName: $('cardName'), cardMeta: $('cardMeta'), cardReason: $('cardReason'),
    cardSnippet: $('cardSnippet'), cardTerms: $('cardTerms'), cardTimer: $('cardTimer'),
    cardPreview: $('cardPreview'), cardImg: $('cardImg'), cardPreviewNote: $('cardPreviewNote'), cardRetry: $('cardRetry'), cardNo: $('cardNo'), cardUndo: $('cardUndo'), shelf: $('shelf'),
    grip: $('grip'), cardHead: $('cardHead'), cardHow: $('cardHow'), cardOthers: $('cardOthers'), askMic: $('askMic'), askEar: $('askEar'), offer: $('offer'), offerText: $('offerText'), offerYes: $('offerYes'), offerNo: $('offerNo') };
  let liveOn = false, shelfItems = [], nestSet = null;
  const can = { carry: false, sets: false, talk: false, hum: false }; let keyName = 'Ctrl+Alt+B'; // the tools you've switched on (settings)

  // ---------- state ----------
  const c = { x: 0, y: 0, facing: -1, pose: 'rest', poseAt: performance.now(), rig: null, nod: 0, flap: 0, carrying: false, blink: 0,
    squash: 1, lookDir: 0, visible: true,
    view: 'side', scale: 1, squeeze: 1, bank: 0, brake: 0 };   // view: side | away | toward; scale is how near he is; squeeze is how edge-on, mid-turn
  const puffs = [], feathers = [], glints = [], notes = [];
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
     It is one unbroken curve: keys are places he passes through ([when 0..1, x, y, how near]; near 1 = on his perch,
     0.05 = a speck, above 1 = closer to you than the screen), taken in perspective from the vanishing point, so he
     neither stops nor corners between them. `turn` is when he swings round to the other view; `on` are cues. */
  const SPECK = 0.05; let aloft = null; // the flight he's on, if any
  function flight(keys, vp, ms, o) {
    const K = keys.map(([u, x, y, n]) => ({ u, v: [(x - vp[0]) / n, (y - vp[1]) / n, Math.log(n)] })), cues = (o.on || []).slice();
    const slope = (i, j) => K[j].v.map((a, d) => (a - K[i].v[d]) / (K[j].u - K[i].u));
    K.forEach((k, i) => { k.m = i === 0 ? slope(0, 1) : i === K.length - 1 ? slope(i - 1, i) : slope(i - 1, i).map((a, d) => { const b = slope(i, i + 1)[d], h0 = K[i].u - K[i - 1].u, h1 = K[i + 1].u - K[i].u; return (a * h1 + b * h0) / (h0 + h1); }); });
    const at = (u) => { let i = 0; while (i < K.length - 2 && u > K[i + 1].u) i++; const a = K[i], b = K[i + 1], h = b.u - a.u, q = (u - a.u) / h, q2 = q * q, q3 = q2 * q;
      const w = a.v.map((_, d) => (2 * q3 - 3 * q2 + 1) * a.v[d] + (q3 - 2 * q2 + q) * h * a.m[d] + (3 * q2 - 2 * q3) * b.v[d] + (q3 - q2) * h * b.m[d]); const n = Math.exp(w[2]); return [vp[0] + w[0] * n, vp[1] + w[1] * n, n]; };
    return new Promise((resolve) => {
      const t0 = performance.now(); let last = t0, px = null;
      c.facing = -1; c.view = o.view;
      aloft = { step(now) {
        const u = Math.min(1, (now - t0) / ms), dt = Math.max(1, now - last) / 1000, [x, y, n] = at(u); last = now;
        // he leans into the curve, a little late
        const want = px == null ? 0 : Math.max(-0.42, Math.min(0.42, (x - px) / dt / (Math.max(n, 0.12) * 1500))); c.bank += (want - c.bank) * Math.min(1, dt * 9); px = x;
        c.x = x; c.y = y; c.scale = n; c.flap += dt * beat * (c.brake > 0.2 ? 1.25 : 1); c.brake = o.brake ? Math.max(0, Math.min(1, (u - o.brake) / 0.14)) : 0;
        if (o.turn) { const w = (u - o.turn[0]) / (o.turn[1] - o.turn[0]); if (w <= 0 || w >= 1) c.squeeze = 1; else c.squeeze = Math.max(0.12, Math.abs(Math.cos(Math.PI * w))); if (w > 0.5) c.view = o.turn[2]; }
        while (cues.length && u >= cues[0][0]) cues.shift()[1]();
        if (u >= 1) { tweens.delete(this); aloft = null; c.squeeze = 1; c.bank = 0; c.brake = 0; resolve(); }
      } }; tweens.add(aloft);
    });
  }
  const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)');
  /* Still searching: a speck going round and round, far away. */
  let orbit = null;
  function circle(vp) {
    const o = orbit = { done: false }; const t0 = performance.now(); let r = 0;
    c.view = 'toward'; c.bank = 0; c.brake = 0; c.scale = 0.1; c.carrying = false; c.visible = true;
    tweens.add({ step(now) { const u = (now - t0) / 1000; r += ((o.done ? 0 : 1) - r) * 0.12; c.view = Math.cos(u * 3) > 0 ? 'away' : 'toward'; c.flap = u * 26;
      c.x = vp[0] + Math.sin(u * 3) * 30 * r; c.y = vp[1] - Math.cos(u * 3) * 8 * r; c.scale = 0.1 - Math.cos(u * 3) * 0.02 * r;
      if (o.done && r < 0.1) { tweens.delete(this); if (orbit === o) orbit = null; } } });
  }
  /* touch down: the weight arrives in the springs, so he sinks, rebounds and settles by himself */
  async function land(soft) { setPose('land'); if (c.rig) { c.rig.v.drop += soft ? 45 : 110; c.rig.v.hy += soft ? 20 : 60; } if (!soft) dust(); await wait(soft ? 380 : 460); }
  function dust() { const l = L(); for (let i = 0; i < 4; i++) puffs.push({ x: c.x + (Math.random() - 0.5) * 30, y: l.perchY - 1, r: 2 + Math.random() * 3, vx: (Math.random() - 0.5) * 50, vy: -10 - Math.random() * 20, life: 0.8 }); }
  function glint(p) { glints.push({ x: p[0], y: p[1], life: 1 }); } // where he went, and where he'll come from
  function shed(n) { const cols = [CR.colors.red, CR.colors.yellow, CR.colors.blue]; for (let i = 0; i < n; i++) feathers.push({ x: c.x + (Math.random() - 0.5) * 24, y: c.y - 24, vx: (Math.random() - 0.5) * 40, vy: -30 - Math.random() * 20, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 3, alpha: 1.3, color: cols[(Math.random() * 3) | 0] }); }

  // ---------- phases ----------
  /* A phase from creature.js. One-off phases (a preen, a bow, settling down) play through and hand over to the
     phase named as their `next`. */
  let poseTimer = null;
  function setPose(name) {
    clearTimeout(poseTimer); poseTimer = null; const ph = CR.PHASES[name];
    if (c.pose !== name || ph.once) { c.pose = name; c.poseAt = performance.now(); }
    if (['peer', 'perk', 'getup', 'land', 'offer', 'okay', 'shrug', 'listen'].includes(name)) setTimeout(() => blink(), 60); // a turn of the head brings a blink with it
    if (ph.once && ph.next) poseTimer = setTimeout(() => { if (c.pose === name) setPose(ph.next); }, ph.once);
  }
  const onBelly = () => ['rest', 'doze', 'wake', 'bliss', 'sigh', 'peer', 'preen', 'ruffle', 'lay', 'perk', 'read'].includes(c.pose);
  const lieDown = () => setPose(onBelly() ? 'rest' : 'settle');
  /* What he does when there's nothing to do: mostly nothing. A small fidget every minute or so, never while you're
     being offered anything, and after five quiet minutes he dozes off. A live session keeps him awake. */
  let lastStir = performance.now();
  const FIDGETS = ['peer', 'preen', 'ruffle', 'peer'], DOZE_MS = 5 * 60000;
  function stir() { lastStir = performance.now(); if (c.pose === 'doze') setPose('wake'); }
  /* The pointer on him while he sleeps. Passing over gets one opened eye, and he's off again; resting there wakes him properly. */
  const NOT_YET = 940;
  function nudge() {
    const asleep = c.pose === 'doze'; stir(); if (!asleep) return;
    const at = c.poseAt; setTimeout(() => { if (c.pose !== 'wake' || c.poseAt !== at) return; if (!hover) setPose('doze'); else setTimeout(() => { if (c.pose === 'wake' && c.poseAt === at) blinks(2); }, 2250); }, NOT_YET);
  }
  /* still asleep, or only just opening an eye: a click always arrives with the pointer, so he has usually begun to wake */
  const asleep = () => c.pose === 'doze' || (c.pose === 'wake' && performance.now() - c.poseAt < 1300);
  (async function fidgetLoop() {
    for (;;) {
      await wait(40000 + Math.random() * 50000);
      if (mode !== 'idle' || c.pose !== 'rest' || (calm && calm.matches)) continue;
      if (!liveOn && performance.now() - lastStir > DOZE_MS) setPose('doze');
      else if (!hover) setPose(FIDGETS[(Math.random() * FIDGETS.length) | 0]);
    }
  })();

  // ---------- blinking / looking ----------
  /* Like a bird: a quick sideways flick of the third eyelid, at uneven intervals, quite often twice in a row, and nearly
     always when the head moves (birds hide the smear of a turn behind a blink). */
  let blinking = false;
  async function blink() { if (blinking || c.pose === 'doze' || c.pose === 'happy' || c.pose === 'bliss') return; blinking = true; await tween(c, { blink: 1 }, 70, ease.out); await wait(25); await tween(c, { blink: 0 }, 95, ease.inOut); blinking = false; }
  async function blinks(n) { for (let i = 0; i < n; i++) { if (i) await wait(80 + Math.random() * 70); await blink(); } }
  (async function blinkLoop() { for (;;) { await wait(1400 + Math.pow(Math.random(), 1.6) * 6200); if (c.visible) await blinks(Math.random() < 0.35 ? 2 : 1); } })();

  // ---------- the trip ----------
  /* He leaves from his perch, flies into the screen, is gone for exactly as long as the search takes (with a short
     floor so it reads as a trip), and comes back out toward you. An empty perch means "looking"; a file in his beak
     means "found". A trip you asked for uses the room it needs and swoops up close before he lands. One he chose
     himself happens right at his perch, and he never comes nearer than his own size, so nothing crosses your work. */
  const PACE = {
    quick:    { crouch: 190, out: 760, away: 280, back: 1050, flap: 25 },
    moderate: { crouch: 340, out: 1350, away: 350, back: 1850, flap: 17 },
    gliding:  { crouch: 420, out: 2000, away: 600, back: 2750, flap: 13 }
  };
  let pace = 'moderate', beat = PACE.moderate.flap; // beat: how fast he flaps, in step with the pace
  /* o.invited: false when he's going on his own idea. It decides both the route and what happens when he lands. */
  async function runTrip(tripMode, task, excludes, o) {
    if (mode !== 'idle' && mode !== 'present') return;
    o = o || {};
    const invited = o.invited != null ? !!o.invited : tripMode === 'task' || tripMode === 'set'; // is he going because you said so?
    hideCard(false); hideStatus(); el.hello.classList.add('hidden'); clearTimeout(waitTimer);
    trip = { mode: tripMode, task, excludes: excludes || [], invited: o.recall ? o.recall.invited : invited, recalled: !!o.recall, id: Date.now() };
    mode = 'trip'; placeShelf();
    const l = L(), P = PACE[pace] || PACE.moderate; beat = P.flap;
    const fetchP = (tripMode === 'set' ? bridge.gather({ subject: o.subject, task })
      : o.recall ? bridge.recall(o.recall.id).then((p) => (p && !p.gone ? { found: true, proposal: p } : { found: false, gone: true }))
      : bridge.fetch({ mode: tripMode, task: task || null, exclude: trip.excludes, invited })).catch((e) => ({ found: false, error: String(e) }));

    const sleeping = asleep(); c.lookDir = 0; c.facing = -1; stir();
    if (sleeping && !o.recall) { setPose(invited ? 'roused' : 'perk'); await wait(620); } // awake first; the search is already running
    if (o.recall) { setPose('oops'); await wait(CR.PHASES.oops.once); } // a double take, then straight back out
    setPose('crouch'); await wait(P.crouch); c.carrying = false; setPose('leap');
    if (invited) shed(2);
    // the vanishing point: out over the screen when you sent him, just behind his perch when it was his idea
    const vp = invited ? [l.standX - 250, l.perchY + 24] : [l.standX - 28, l.perchY - 30], X = l.standX, Y = l.perchY;
    await flight(invited
      ? [[0, X, Y, 1], [0.13, X + 1, Y - 34, 1.06], [0.36, X - 34, Y - 62, 0.8], [0.68, X - 176, Y - 26, 0.26], [1, vp[0] + 1, vp[1] - 3, SPECK]]
      : [[0, X, Y, 1], [0.2, X, Y - 20, 0.98], [0.45, X - 8, Y - 36, 0.66], [1, vp[0], vp[1] - 1, SPECK]],
      vp, P.out, { view: 'side', turn: invited ? [0.1, 0.32, 'away'] : [0.12, 0.36, 'away'] });
    c.visible = false; if (invited) glint(vp); syncInteractive();

    const t0 = performance.now(), floor = o.recall ? 140 : P.away;
    const circling = invited ? setTimeout(() => circle(vp), floor + 250) : null; // a long search: a speck, circling far off
    const res = await fetchP;
    const left = floor - (performance.now() - t0); if (left > 0) await wait(left);
    clearTimeout(circling); if (orbit) { orbit.done = true; await wait(160); }
    const previewP = res.found && res.proposal && bridge.preview ? bridge.preview(res.proposal.id).catch(() => null) : Promise.resolve(null);

    if (invited) glint(vp);
    c.visible = true; c.carrying = res.set ? res.set.count : !!res.found;
    const m = L(), near = calm && calm.matches ? 1 : 1.62, X2 = m.standX, Y2 = m.perchY; // how close he swoops before landing
    setPose('fly');
    await flight(invited
      ? [[0, vp[0] + 1, vp[1] - 3, SPECK], [0.4, X2 - 214, Y2 - 4, 0.42], [0.67, X2 - 138, Y2 + 30, near], [0.87, X2 - 26, Y2 - 32, 1.12], [1, X2, Y2, 1]]
      : [[0, vp[0], vp[1] - 1, SPECK], [0.5, X2 - 14, Y2 - 34, 0.5], [0.8, X2 - 3, Y2 - 22, 0.97], [1, X2, Y2, 1]],
      vp, P.back, { view: 'toward', turn: invited ? [0.68, 0.86, 'side'] : [0.55, 0.78, 'side'], brake: invited ? 0.54 : 0.42, on: [[invited ? 0.7 : 0.6, () => setPose('flare')]] });
    c.x = X2; c.y = Y2; c.scale = 1; c.view = 'side';
    await land(!invited);

    if (res.set) { // the whole set goes straight into the nest, opened out, because you asked for it
      setPose('lay'); await wait(420); c.carrying = false; mode = 'idle'; trip = null; pinNest(); bridge.setDown(res.set.id); syncInteractive(); return;
    }
    if (tripMode === 'set') { trip.mode = 'task'; trip.task = o.subject; if (res.found) res.proposal.reason = 'Just the one for ' + shorten(o.subject) + '.'; }
    if (res.found) {
      trip.proposal = res.proposal; trip.alternativesLeft = res.alternativesLeft; trip.previewP = previewP;
      if (invited) { mode = 'present'; setPose('offer'); const mine = trip; await wait(160); if (mode !== 'present' || trip !== mine) return; // you may have waved him off already
        showCard(res.proposal, o.recall ? 'Back again. I haven\u2019t counted that against it.' : res.proposal.reason || res.reason, previewP); }
      else waitToBeSeen();
    } else if (!invited) { lieDown(); mode = 'idle'; trip = null; } // his idea, his problem: no announcement
    else {
      setPose('shrug');
      const more = (excludes || []).length > 0;
      showStatus(res.error ? 'I tripped over something while looking. Try me again.' : res.gone ? 'That file isn\u2019t there any more.' : more ? 'Nothing better than that.' : tripMode === 'set' ? 'Nothing here goes with ' + shorten(o.subject) + '.' : tripMode === 'task' ? 'Couldn\u2019t find it. Right-click me if I missed one.' : 'That was the best I had.', res.error ? 12000 : more ? 7000 : 4200, res.error ? { label: 'Copy problem report', fn: () => bridge.panelDo('report') } : more && !res.gone && past.length ? { label: 'Bring the last one back', fn: undo } : null);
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
    c.carrying = false; lieDown(); mode = 'idle'; trip = null; placeShelf(); syncInteractive();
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
    showOthers(trip && trip.invited ? p.others || [] : []);
    el.cardTerms.innerHTML = (p.matched || []).slice(0, 7).map((w) => '<span>' + escapeHtml(w) + '</span>').join('');
    clearTimeout(hideTimer);
    el.card.classList.remove('hidden', 'out', 'fly', 'counting', 'paused');
    positionCard();
    requestAnimationFrame(() => { el.card.classList.add('in'); startCardTimer(presentTimeoutSec * 1000); });
  }
  /* The runners-up. He ranked them before he left, so the right one is a click away instead of another flight. Taking one
     teaches him twice: that it was right, and that the one in his beak wasn't. Leaving them alone teaches him nothing. */
  function showOthers(list) {
    const box = el.cardOthers; if (!box) return; box.textContent = ''; box.classList.toggle('hidden', !list.length); el.card.classList.toggle('has-others', !!list.length); if (!list.length) return;
    const h = document.createElement('div'); h.className = 'others-head'; h.textContent = list.length > 1 ? 'Not it? One of these instead' : 'Not it? This one instead'; box.appendChild(h);
    for (const o of list) {
      const b = document.createElement('div'); b.setAttribute('role', 'button'); b.className = 'other'; b.dataset.id = o.id; b.title = o.path;
      const ext = document.createElement('span'), nm = document.createElement('span'), dir = document.createElement('span'); ext.className = 'cx'; ext.textContent = (o.ext || 'file').replace('.', '').toUpperCase().slice(0, 4); nm.className = 'nm'; nm.textContent = o.name; dir.className = 'dr'; dir.textContent = (o.dirLabel || '').split(' \u203a ').pop();
      b.append(ext, nm, dir); if (can.carry) lifts(b, () => [o.id]); box.appendChild(b);
    }
  }
  const otherAt = (t) => { const b = t && t.closest && t.closest('.other'); return b && el.cardOthers.contains(b) ? b.dataset.id : null; };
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
    clearTimeout(cardTimer); cardTimer = setTimeout(() => { if (!lifting) decide('ignore'); }, ms);
  }
  function pauseCardTimer() { if (!cardTimer) return; clearTimeout(cardTimer); cardTimer = null; cardRemaining -= performance.now() - cardShownAt;
    const sx = Math.max(0, cardRemaining / (presentTimeoutSec * 1000)); el.card.classList.remove('counting'); el.card.classList.add('paused'); el.cardTimer.style.transform = 'scaleX(' + sx + ')'; }
  function resumeCardTimer() { if (cardTimer || mode !== 'present' || lifting) return; el.cardTimer.style.transform = ''; startCardTimer(Math.max(3000, cardRemaining)); }
  function hideCard(fly) { clearTimeout(cardTimer); cardTimer = null; if (el.card.classList.contains('hidden')) return; el.card.classList.remove('in', 'counting', 'paused'); el.card.classList.add(fly ? 'fly' : 'out'); clearTimeout(hideTimer); hideTimer = setTimeout(() => { el.card.classList.add('hidden'); syncInteractive(); }, 560); }

  /* other: the runner-up you took from the card instead of what he brought */
  async function decide(outcome, other) {
    if (mode !== 'present' || !trip) return;
    const p = trip.proposal, was = trip, excludes = trip.excludes.concat([p.path]);
    // a file you called back and then let fade: you only wanted another look, so nothing is said about it
    if (!(was.recalled && outcome === 'ignore')) bridge.decide({ id: other || p.id, outcome });
    remember(was); stir();
    if (outcome === 'accept' || outcome === 'reveal' || outcome === 'carry') {
      hideCard(outcome !== 'carry'); mode = 'happy'; c.carrying = false; setPose('happy'); shed(3);
      await wait(1300); if (mode === 'happy') { mode = 'idle'; trip = null; }
    } else if (outcome === 'retry') {
      hideCard(false); await wait(120);
      mode = 'idle'; runTrip(was.mode, was.task, excludes, { invited: true }); // you told him to go, so this one is asked for
    } else { // ignore / dismiss
      hideCard(false); c.carrying = false; if (outcome === 'dismiss') setPose('okay'); else lieDown(); mode = 'idle'; trip = null;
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
    const other = otherAt(e.target); if (other) decide('accept', other); else if (el.cardOthers && el.cardOthers.contains(e.target)) return; else if (el.cardUndo && el.cardUndo.contains(e.target)) undo(); else if (el.cardRetry.contains(e.target)) decide('retry'); else if (el.cardNo && el.cardNo.contains(e.target)) decide('dismiss'); else decide('accept');
  });
  el.card.addEventListener('click', (e) => e.stopPropagation());
  el.card.addEventListener('contextmenu', (e) => { e.preventDefault(); e.stopPropagation(); decide('reveal', otherAt(e.target)); });
  el.card.addEventListener('mouseenter', pauseCardTimer);
  // hover the picture to open the card wide; click the picture (or anywhere on the card) to open the file
  el.cardPreview.addEventListener('mouseenter', () => { if (!el.cardPreview.classList.contains('hidden') && el.cardImg.getAttribute('src')) el.card.classList.add('wide'); });
  // Once wide it stays wide until you decide: shrinking it on the way out moved "click to open" out from
  // under the pointer, so the click landed on empty screen.
  el.card.addEventListener('mouseleave', resumeCardTimer);

  // ---------- Carry: drag the file itself ----------
  /* From his beak, from the top of the card, or from the nest, into whatever takes files. The page only says which find;
     the host looks up the file and starts a real Windows drag (main.js, gofer:carry). Let go anywhere but on him and it
     counts as used; let go on him, or press Esc, and nothing has happened. */
  let lifting = false, liftedEl = null;
  function lift(ids, from) {
    if (!can.carry || lifting || !ids.length) return;
    lifting = true; cardPress = false; dragging = null; liftedEl = from; if (from) from.classList.add('lifting');
    if (mode === 'present' || mode === 'waiting') { pauseCardTimer(); c.carrying = false; }
    bridge.carry(ids);
  }
  function lifts(node, ids) { node.setAttribute('draggable', 'true'); node.addEventListener('dragstart', (e) => { e.preventDefault(); e.stopPropagation(); lift(ids(), node); }); }
  const held1 = () => (trip && trip.proposal ? [trip.proposal.id] : []);
  lifts(el.grip, held1); lifts(el.cardHead, held1); lifts(el.cardPreview, held1);
  el.grip.addEventListener('mousedown', (e) => { if (e.button === 0) e.stopPropagation(); }); // a press on the file isn't a press on him, until you let go without dragging it
  el.grip.addEventListener('mouseup', (e) => { if (e.button !== 0) return; e.stopPropagation(); if (mode === 'waiting') lookAtIt(); else if (mode === 'present') decide('accept'); });
  el.grip.addEventListener('contextmenu', (e) => { e.preventDefault(); if (mode === 'present') decide('reveal'); });
  bridge.on('carried', (r) => {
    lifting = false; if (liftedEl) liftedEl.classList.remove('lifting'); liftedEl = null;
    const mine = trip && trip.proposal, other = mine && (r.ids || []).find((id) => (mine.others || []).some((o) => o.id === id)), his = mine && (!!other || (r.ids || []).includes(mine.id));
    if (r.nest) { if (mode === 'idle') { setPose('happy'); shed(2); } }
    else if (his && r.out && (mode === 'waiting' || mode === 'present')) { clearTimeout(waitTimer); mode = 'present'; decide('carry', other); }
    else if (his) { c.carrying = true; resumeCardTimer(); }
    syncInteractive();
  });
  function placeGrip() {
    const show = can.carry && (mode === 'present' || mode === 'waiting') && c.carrying && !lifting; el.grip.classList.toggle('hidden', !show);
    if (show) { el.grip.style.left = Math.round(c.x - 55) + 'px'; el.grip.style.top = Math.round(c.y - 41) + 'px'; }
  }

  // ---------- ask bubble ----------
  /* He gets up and listens. What you type stays with him until you send him: Enter, Go, or the listen key again.
     Click back into your work and he holds the request, poised, for as long as you like. He never leaves early. */
  let held = false, askedAt = 0;
  const request = () => el.askInput.value.trim();
  function openAsk() {
    const sleeping = asleep(), standing = !onBelly() || (c.pose === 'wake' && c.rig && c.rig.flat < 0.5);
    mode = 'ask'; held = false; askedAt = performance.now(); stir(); setPose(sleeping ? 'roused' : standing ? 'listen' : 'getup'); if (sleeping) shed(1); c.lookDir = 0; hideStatus(); el.hello.classList.add('hidden'); placeShelf();
    const l = L(); el.ask.classList.remove('hidden', 'held', 'has', 'ears', 'hearing'); el.offer.classList.add('hidden'); el.askMic.classList.toggle('hidden', !can.talk);
    if (bridge.offer) bridge.offer().then((o) => { if (!o || mode !== 'ask') return; el.offerText.textContent = 'You\u2019ve kept ' + o.kept + ' of the files I brought. Want me to look for them on my own while you work? I\u2019d wait here until you look at me. I\u2019ll only ask this once.'; el.offer.classList.remove('hidden'); });
    el.ask.classList.toggle('talks', can.talk); el.ask.style.left = Math.max(8, l.standX - 64 - (can.talk ? 400 : 316)) + 'px'; el.ask.style.top = Math.max(8, l.perchY - 74) + 'px';
    el.askInput.value = ''; focusAsk();
    // Windows sometimes refuses the first request for the keyboard (right after another app opened); ask again.
    setTimeout(() => { if (mode === 'ask' && !held && !document.hasFocus()) focusAsk(); }, 250);
  }
  function focusAsk() { held = false; el.ask.classList.remove('held'); bridge.focus(true); setTimeout(() => el.askInput.focus(), 30); }
  function closeAsk() { dropMic(); el.ask.classList.add('hidden'); held = false; bridge.focus(false); if (mode === 'ask') { mode = 'idle'; lieDown(); } syncInteractive(); }
  function go() { const q = request(); if (!q) return closeAsk(); dropMic(); el.ask.classList.add('hidden'); held = false; bridge.focus(false); mode = 'idle'; if (UNDO_WORDS.test(q)) return undo();
    const subject = can.sets && window.SetWords ? window.SetWords.subject(q) : null; // "the Riverfest stuff" is a set; "the Riverfest budget" is one file
    if (subject) runTrip('set', q, [], { subject }); else runTrip('task', q, []); }
  function hold() { if (mode !== 'ask' || held) return; held = true; el.ask.classList.add('held'); setPose('ready'); syncInteractive(); }
  /* the listen key */
  function listenKey() {
    landNow();
    if (mode === 'waiting') lookAtIt();
    else if (mode === 'ask') { if (request()) go(); else if (held || !document.hasFocus()) focusAsk(); else closeAsk(); }
    else if (mode === 'present') decide('ignore').then(() => { if (mode === 'idle') openAsk(); });
    else if ((mode === 'idle' || mode === 'happy') && !dragging) { trip = null; openAsk(); }
  }
  // ---------- Talk: hold the key and say it ----------
  /* A tap of the listen key does what it always did. Held for a fifth of a second it opens the microphone, and letting go
     closes it: it is never on otherwise. What you said becomes words on this computer (src/voice/worker.js), the words go
     in the box for you to check, and he still waits for your go. */
  const HOLD_MS = 200, LONGEST_MS = 20000;
  let mic = null, keyHeld = null, hearSeq = 0;
  const ear = (text) => { el.askEar.textContent = text || ''; el.ask.classList.toggle('ears', !!text); };
  function closeMic(m) { if (m.stream) m.stream.getTracks().forEach((t) => t.stop()); if (m.ctx) m.ctx.close().catch(() => {}); m.stream = m.ctx = null; el.ask.classList.remove('hearing'); el.ask.style.removeProperty('--level'); }
  /* Everything but the microphone is made ready as the key goes down, so the first word isn't lost while it starts up. */
  let warm = null;
  function warmUp() { if (!warm) { const ctx = new AudioContext({ sampleRate: 16000 }); warm = { ctx, loaded: ctx.audioWorklet.addModule('mic.js') }; warm.loaded.catch(() => {}); } return warm; }
  function coolDown() { if (warm) { warm.ctx.close().catch(() => {}); warm = null; } }
  function dropMic() { hearSeq++; coolDown(); if (mic) { const m = mic; mic = null; m.done = true; clearTimeout(m.limit); closeMic(m); } if (keyHeld) { clearTimeout(keyHeld.timer); keyHeld.dropped = true; } ear(''); }
  async function openMic() {
    if (!can.talk || mic || mode !== 'ask') return;
    const m = mic = { parts: [], n: 0, done: false }; hearSeq++; if (bridge.earsWarm) bridge.earsWarm();
    try {
      const w = warmUp(); warm = null; m.ctx = w.ctx; const at = performance.now();
      await Promise.all([w.loaded, navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false }).then((s) => { m.stream = s; m.opened = performance.now(); if (m.done) closeMic(m); })]);
      if (m.done) return closeMic(m);
      if (bridge.click) bridge.click({ on: 'mic', openedAfter: Math.round(m.opened - at), lost: Math.round(performance.now() - m.opened) });
      const node = new AudioWorkletNode(m.ctx, 'mic', { numberOfOutputs: 0 });
      node.port.onmessage = (e) => { if (!m.stream) return; m.parts.push(e.data); m.n += e.data.length; let s = 0; for (const v of e.data) s += v * v; const lv = Math.min(1, Math.sqrt(s / e.data.length) * 9); el.ask.style.setProperty('--level', lv.toFixed(2)); if (lv > 0.25) c.nod = Math.max(c.nod, 0.5 * lv); };
      m.ctx.createMediaStreamSource(m.stream).connect(node);
      el.ask.classList.add('hearing'); ear('Listening. Let go when you\u2019ve said it.'); setPose('listen'); m.limit = setTimeout(shutMic, LONGEST_MS);
    } catch (e) {
      if (mic === m) mic = null; const was = m.done; m.done = true; closeMic(m); if (was) return;
      ear(/NotFound/.test(e.name) ? 'I can\u2019t find a microphone.' : 'Windows won\u2019t let me use the microphone. See Settings \u203a Privacy & security \u203a Microphone.');
      if (bridge.click) bridge.click({ on: 'mic', failed: String(e && e.name) + ': ' + String(e && e.message) });
    }
  }
  async function shutMic() {
    const m = mic; if (!m || m.done) return; m.done = true; clearTimeout(m.limit); const mine = ++hearSeq;
    if (m.stream && m.ctx) await wait(160); // the end of the last word
    if (mic === m) mic = null; const x = new Float32Array(m.n), rate = m.ctx ? m.ctx.sampleRate : 16000; let o = 0; for (const p of m.parts) { x.set(p, o); o += p.length; } m.parts = []; closeMic(m);
    if (mine !== hearSeq || mode !== 'ask') return;
    ear('Writing it down\u2026'); const r = x.length > rate * 0.2 ? await bridge.hear(x, rate).catch(() => ({ text: '' })) : { text: '' };
    if (mine !== hearSeq || mode !== 'ask') return;
    if (!r.text) { ear('I didn\u2019t catch that. Hold ' + keyName + ' and say it again.'); return; }
    el.askInput.value = r.text; el.ask.classList.add('has'); setPose('ready'); ear('Did I hear you right? Enter, Go or ' + keyName + ' sends me.');
  }
  function listenDown() {
    if (!can.talk) return listenKey();
    const again = mode === 'ask'; if (!again) listenKey(); // up he gets, at once
    warmUp();
    const k = keyHeld = { again, talking: false, dropped: false }; k.timer = setTimeout(() => { if (keyHeld === k && !k.dropped && mode === 'ask') { k.talking = true; openMic(); } }, HOLD_MS);
  }
  function listenUp() {
    const k = keyHeld; keyHeld = null; if (!k) return; clearTimeout(k.timer); if (k.dropped) return;
    if (!k.talking) coolDown();
    if (k.talking) shutMic(); else if (k.again) listenKey();
  }
  bridge.on('listen-down', listenDown); bridge.on('listen-up', listenUp);
  window.addEventListener('keyup', () => { if (keyHeld && bridge.keyUp) bridge.keyUp(); });
  el.askMic.addEventListener('mousedown', (e) => { if (e.button !== 0) return; e.preventDefault(); e.stopPropagation(); openMic(); });
  window.addEventListener('mouseup', () => { if (mic && !keyHeld) shutMic(); }, true);
  const answerOffer = (yes) => (e) => { e.stopPropagation(); if (e.button !== 0) return; el.offer.classList.add('hidden'); if (yes) { bridge.panelSet('autoMode', true); ear('I will. Switch it off any time under \u201cWhat Dodo can do\u201d.'); } el.askInput.focus(); };
  for (const [b, yes] of [[el.offerYes, true], [el.offerNo, false]]) { b.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); }); b.addEventListener('mouseup', answerOffer(yes)); }

  el.askInput.addEventListener('input', () => { if (!mic) ear(''); // he nods along as you type, and once there's something to do he's ready to go
    
    c.nod = 1; const has = !!request(); el.ask.classList.toggle('has', has); if (!['getup', 'roused'].includes(c.pose) || has) setPose(has ? 'ready' : 'listen');
  });
  el.askInput.addEventListener('focus', () => { if (held) { held = false; el.ask.classList.remove('held'); } });
  el.askInput.addEventListener('blur', () => { // you've gone back to your work: hold the request, or give up if there wasn't one
    setTimeout(() => { if (mode !== 'ask' || mic || keyHeld || el.ask.classList.contains('ears') || (document.hasFocus() && document.activeElement === el.askInput)) return; if (request()) hold(); else if (performance.now() - askedAt > 900) closeAsk(); }, performance.now() - askedAt < 900 ? 1000 : 120);
  });
  el.askInput.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { e.preventDefault(); closeAsk(); }
    else if (e.key === 'Enter') { e.preventDefault(); go(); }
  });
  el.askGo.addEventListener('mousedown', (e) => { e.preventDefault(); e.stopPropagation(); }); // keeps the keyboard in the box
  el.askGo.addEventListener('mouseup', (e) => { if (e.button !== 0) return; e.stopPropagation(); go(); });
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
  function overCreature(x, y) { if (!c.visible || mode === 'trip') return false; if (rubs.on) return touching(x, y); // in flight he never catches a click meant for your work
    const b = bodyCenter(); return Math.hypot(x - b.x, y - b.y) < 36; }
  function overNest(x, y) { if (!shelfItems.length || mode !== 'idle') return false; const l = L(); return Math.abs(x - (l.standX + 2)) < 26 && y > l.perchY + 4 && y < l.perchY + 40; }
  function overDom(x, y) { const e = document.elementFromPoint(x, y); return !!(e && e.closest('#card, #ask, #shelf, #grip, #status')); } // his own things only: in the web demo there's a page around him too
  /* Where Dodo and his UI are, so the host can catch clicks there even if Windows never forwards mouse moves to us. */
  let lastZones = '', lastZonesAt = 0;
  function reportZones(now) {
    if (!bridge.hitZones || now - lastZonesAt < 80) return;
    const z = [];
    if (c.visible && mode !== 'trip') { const b = bodyCenter(); const q = rubs.on ? 56 : 36; z.push([Math.round(b.x - q), Math.round(b.y - q), q * 2, q * 2]); }
    if (shelfItems.length && mode === 'idle') { const l = L(); z.push([l.standX - 24, l.perchY + 6, 52, 34]); }
    for (const e of [el.card, el.ask, el.shelf, el.grip].concat(el.status.classList.contains('act') ? [el.status] : [])) if (!e.classList.contains('hidden')) { const r = e.getBoundingClientRect(); if (r.width) z.push([Math.round(r.left) - 6, Math.round(r.top) - 6, Math.round(r.width) + 12, Math.round(r.height) + 12]); }
    if (el.cardUndo && !el.card.classList.contains('hidden') && !el.cardUndo.classList.contains('hidden')) { const r = el.cardUndo.getBoundingClientRect(); z.push([r.left, r.top, r.width, r.height].map(Math.round)); } // inside the card already; listed so the Windows click test can aim at it
    if (el.cardOthers && !el.card.classList.contains('hidden') && !el.cardOthers.classList.contains('hidden')) { const r = el.cardOthers.getBoundingClientRect(); z.push([r.left, r.top, r.width, Math.max(52, r.height)].map(Math.round)); } // likewise
    const key = JSON.stringify(z);
    if (key !== lastZones) { lastZones = key; lastZonesAt = now; bridge.hitZones(z); }
  }
  function syncInteractive() {
    const want = hover || overNest(mouse.x, mouse.y) || overDom(mouse.x, mouse.y) || !!dragging; // with the box open, clicks elsewhere still go to your work
    if (want !== interactive) { interactive = want; bridge.setInteractive(want); }
    canvas.classList.toggle('hand', hover && !dragging); canvas.classList.toggle('grab', !!dragging);
  }
  window.addEventListener('mousemove', (e) => {
    mouse.x = e.clientX; mouse.y = e.clientY;
    const h = overCreature(e.clientX, e.clientY); if (h && (!hover || !hoverSince)) hoverSince = performance.now(); const came = h && !hover; hover = h; if (came) nudge();
    rub(e.clientX, e.clientY, performance.now(), e.buttons !== 0);
    peekNest();
    if (dragging && e.buttons === 0 && e.isTrusted) letGo();
    if (dragging && !dragging.fixed) { if (!dragging.moved && Math.abs(e.clientY - dragging.y0) > 4) dragging.moved = true;
      if (dragging.moved) { const l = L(); eyelineFrac = Math.min(0.9, Math.max(0.06, e.clientY / l.H)); snapToPerch(); if (c.pose !== 'drag') setPose('drag'); } }
    syncInteractive();
  });
  window.addEventListener('mouseleave', () => { hover = false; endScratch(); mouse.x = mouse.y = -999; peekNest(); syncInteractive(); });
  window.addEventListener('mousedown', (e) => {
    endScratch(); if (e.button !== 0) return;
    if (!overCreature(e.clientX, e.clientY)) return;
    if (mode === 'waiting') { if (bridge.click) bridge.click({ on: 'him', mode }); lookAtIt(); return; } // the first click is "show me"
    if (bridge.click) bridge.click({ on: 'him', mode, x: e.clientX, y: e.clientY, focused: document.hasFocus() });
    if (mode === 'happy') { mode = 'idle'; lieDown(); trip = null; } // don't make him wait out his little celebration
    if (mode === 'idle' || mode === 'present') { const d = dragging = { y0: e.clientY, moved: false, fixed: mode !== 'idle' }; setTimeout(() => { if (dragging === d && !d.moved) letGo(); }, 600); }
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button !== 0) return;
    if (dragging) { letGo(); return; }
    cardPress = false;
    if (mode === 'ask' && held && overCreature(e.clientX, e.clientY)) focusAsk();
  });
  /* the end of a press on him. Windows sometimes loses the release (another window opening at the wrong moment), so a press
     that goes nowhere for a moment, or a move with no button down, ends it too. */
  function letGo() {
      const d = dragging; dragging = null;
      if (d.moved) { bridge.saveUi({ eyelineFrac }); setPose('land'); }
      else if (mode === 'idle') openAsk();
      // Clicking him always means "I have a new job for you": the card steps aside (a soft no) and the box opens.
      else if (mode === 'present') decide('ignore').then(() => { if (mode === 'idle') openAsk(); });
      syncInteractive();
  }
  canvas.addEventListener('contextmenu', (e) => { e.preventDefault(); if (overCreature(e.clientX, e.clientY)) bridge.menu({ x: e.clientX, y: e.clientY }); });

  // ---------- host events ----------
  bridge.on('index-progress', (p) => {
    const was = indexReady; indexReady = !!p.ready; docCount = p.count || 0; indexNote = p.note || '';
    if (!indexReady) { if (mode === 'idle') setPose('read'); showStatus('Reading your folders… ' + docCount.toLocaleString() + ' files', 0); }
    else if (!was) { if (mode === 'idle') setPose('perk'); if (el.hello.classList.contains('hidden')) showStatus('Ready · ' + docCount.toLocaleString() + ' files indexed', 2600); }
  });
  bridge.on('status', (m) => { if (m && m.text) showStatus(m.text, m.ms || 6000, m.act ? { label: m.act.label, fn: () => bridge.panelDo(m.act.do) } : null); });
  // ---------- out of your way ----------
  /* You told him to step out, or something went full screen. The host hides the window; here he flies off first if there's
     time for it, stops drawing while he's out, and comes back in the quiet way he has for his own ideas. */
  let gone = false, parked = false;
  const behind = (l) => [l.standX - 28, l.perchY - 30];
  function landNow() { if (!trip || !trip.leaving) return; trip = null; mode = 'idle'; if (aloft) { tweens.delete(aloft); aloft = null; } c.carrying = false; snapToPerch(); setPose('rest'); } // called while he's coming or going: he's simply there
  bridge.on('leave', async () => {
    if (mode !== 'idle' || dragging || (calm && calm.matches)) { bridge.left(); return; }
    mode = 'trip'; const me = trip = { leaving: true }; stir(); hideStatus(); el.hello.classList.add('hidden'); placeShelf(); syncInteractive();
    const l = L(), vp = behind(l); beat = PACE.moderate.flap; setPose('okay'); await wait(420); setPose('crouch'); await wait(260); if (trip !== me) return; setPose('leap');
    await flight([[0, l.standX, l.perchY, 1], [0.2, l.standX, l.perchY - 20, 0.98], [0.45, l.standX - 8, l.perchY - 36, 0.66], [1, vp[0], vp[1] - 1, SPECK]], vp, 1000, { view: 'side', turn: [0.12, 0.36, 'away'] });
    if (trip !== me) return; c.visible = false; trip = null; mode = 'idle'; bridge.left();
  });
  bridge.on('gone', async (g) => {
    gone = !!g.on; lastZones = ''; if (gone) { hover = false; mouse.x = mouse.y = -999; ctx.clearRect(0, 0, canvas.width, canvas.height); return; }
    if (parked) { parked = false; lastDraw = performance.now(); requestAnimationFrame(frame); }
    landNow();
    if (mode !== 'idle') return; if (g.quick || (calm && calm.matches)) { c.carrying = false; snapToPerch(); setPose('rest'); return; }
    const l = L(), vp = behind(l); c.visible = false; mode = 'trip'; const me = trip = { leaving: true }; await wait(250); if (trip !== me) return; c.carrying = false; c.visible = true; setPose('fly');
    await flight([[0, vp[0], vp[1] - 1, SPECK], [0.5, l.standX - 14, l.perchY - 34, 0.5], [0.8, l.standX - 3, l.perchY - 22, 0.97], [1, l.standX, l.perchY, 1]], vp, 1300, { view: 'toward', turn: [0.55, 0.78, 'side'], brake: 0.42, on: [[0.6, () => setPose('flare')]] });
    if (trip !== me) return; snapToPerch(); await land(true); if (trip !== me) return; trip = null; mode = 'idle'; lieDown(); syncInteractive();
  });
  bridge.on('auto-trip', (d) => { if (mode === 'idle' && !dragging) runTrip(d && d.live ? 'live' : 'auto', null, [], { invited: false }); });
  // ---------- a scratch ----------
  /* Rub the pointer up and down on him, quickly, and it turns into a little hand. He shuts his eyes and leans in, and every
     stroke sends a piano note out of his beak. Purely for the two of you: it fetches nothing, teaches him nothing, and is
     over when the hand leaves. A pointer just crossing him never turns back on itself three times in under a second. */
  const rubs = { on: false, dir: 0, ext: 0, turns: [], vel: 0, y: 0, at: 0, grow: 0, high: 0, last: 0, off: 0, strokes: 0, sung: 0, step: 4 };
  const SCRATCH = { turn: 5, turns: 3, within: 850, idle: 1300, away: 260 };
  const touching = (x, y) => { const b = bodyCenter(); return c.visible && Math.hypot(x - b.x, y - b.y) < (rubs.on ? 56 : 38); };
  function rub(x, y, now, pressed) {
    const ok = mode === 'idle' && !dragging && !pressed && touching(x, y);
    if (!ok) { rubs.turns.length = 0; rubs.dir = 0; if (rubs.on) { if (mode !== 'idle' || pressed) endScratch(); else if (!rubs.off) rubs.off = now; } rubs.y = y; rubs.at = now; return; }
    rubs.off = 0; const dt = Math.max(1, now - rubs.at); rubs.vel += (Math.max(-1, Math.min(1, (y - rubs.y) / dt * 1.6)) - rubs.vel) * 0.45; rubs.y = y; rubs.at = now;
    if (!rubs.dir) { rubs.dir = 1; rubs.ext = y; }
    if ((y - rubs.ext) * rubs.dir >= 0) { rubs.ext = y; return; }
    if (Math.abs(y - rubs.ext) < SCRATCH.turn) return;
    rubs.dir = -rubs.dir; rubs.ext = y; rubs.last = now; rubs.turns.push(now); while (now - rubs.turns[0] > SCRATCH.within) rubs.turns.shift();
    if (rubs.on) stroke(now); else if (rubs.turns.length >= SCRATCH.turns) startScratch(now);
  }
  function startScratch(now) { rubs.on = true; rubs.strokes = 0; rubs.off = 0; rubs.high = mouse.y < c.y - 36 ? 1 : 0; rubs.step = 3 + ((Math.random() * 3) | 0); stir(); setPose('bliss'); canvas.classList.add('scratching'); el.hello.classList.add('hidden'); stroke(now); }
  function endScratch() {
    if (!rubs.on) return; rubs.on = false; rubs.turns.length = 0; rubs.off = 0; canvas.classList.remove('scratching'); lastStir = performance.now(); syncInteractive();
    if (bridge.click) bridge.click({ on: 'scratch', strokes: rubs.strokes }); if (mode === 'idle' && c.pose === 'bliss') setPose('sigh');
  }
  function stroke(now) {
    rubs.strokes++; if (now - rubs.sung < 190) return; rubs.sung = now; // a note a stroke, five a second at most
    // a tune that wanders up and down five notes that always sound well together: a down stroke steps down, an up stroke up
    rubs.step = Math.max(0, Math.min(11, rubs.step + rubs.dir * -1 * (Math.random() < 0.3 ? 2 : 1) + (Math.random() < 0.25 ? 1 : 0) * (rubs.step < 6 ? 1 : -1)));
    const r = c.rig || {}, n = notes.length; if (n > 14) notes.shift();
    notes.push({ x: c.x - 39 - (r.hx || 0), y: c.y - 38 + (r.hy || 0) + (r.drop || 0), vx: -20 - ((rubs.strokes * 0.618) % 1) * 44, vy: -26 - rubs.step * 2.6, rot: 0, phase: Math.random() * 6, age: 0, kind: [0, 1, 0, 2][(Math.random() * 4) | 0], color: ['blue', 'red', 'yellow'][rubs.strokes % 3], size: 0, full: 0.78 + Math.random() * 0.3 });
    if (can.hum) piano(rubs.step);
  }
  /* A soft little piano, made on the spot: a few decaying sine partials per note, with the edge taken off. In the app it lets go of
     the speakers a few seconds after the last note. A web page may only sound once you've clicked in it, so there it is
     opened by a click (unlock) and stays open. */
  const SCALE = [0, 2, 4, 7, 9]; let box = null, boxTimer = null;
  function pianoBox() {
    if (!box) { const a = new AudioContext(), soft = a.createBiquadFilter(), out = a.createGain(), meter = a.createAnalyser(); soft.type = 'lowpass'; soft.frequency.value = 3400; out.gain.value = 0.26; meter.fftSize = 2048; soft.connect(out); out.connect(a.destination); out.connect(meter); box = { a, soft, meter }; }
    return box;
  }
  function piano(step, late) {
    try {
      const { a, soft } = pianoBox();
      // not allowed to sound yet: this note is dropped rather than saved up, or they'd all come out at once later
      if (a.state !== 'running') { const asked = performance.now(); if (!late) { a.resume().then(() => { if (performance.now() - asked < 150) piano(step, true); }).catch(() => {}); if (bridge.muted) setTimeout(() => { if (a.state !== 'running') bridge.muted(); }, 200); } return; }
      const t0 = a.currentTime + 0.005, f = 392 * Math.pow(2, (SCALE[step % 5] + 12 * Math.floor(step / 5)) / 12);
      [[1, 1, 1.5], [2.001, 0.42, 0.95], [3.003, 0.2, 0.6], [4.01, 0.09, 0.4], [6.02, 0.035, 0.2]].forEach(([k, g, d]) => { const o = a.createOscillator(), v = a.createGain(); o.frequency.value = f * k; v.gain.setValueAtTime(0.0001, t0); v.gain.exponentialRampToValueAtTime(g * (0.8 + Math.random() * 0.2), t0 + 0.006); v.gain.exponentialRampToValueAtTime(0.0001, t0 + d); o.connect(v); v.connect(soft); o.start(t0); o.stop(t0 + d + 0.05); });
      clearTimeout(boxTimer); if (bridge.platform !== 'web') boxTimer = setTimeout(() => { if (box) { box.a.close().catch(() => {}); box = null; } }, 4000);
    } catch (e) { /* no speakers: the notes still float */ }
  }
  /* how loud he is at this moment, measured at the way out to the speakers: 0 is silence */
  function loudness() { if (!box || box.a.state !== 'running') return 0; const b = new Float32Array(2048); box.meter.getFloatTimeDomainData(b); let p = 0; for (const v of b) p = Math.max(p, Math.abs(v)); return +p.toFixed(3); }
  function drawScratch(now, dt) {
    if (rubs.on && ((rubs.off && now - rubs.off > SCRATCH.away) || now - rubs.last > SCRATCH.idle || mode !== 'idle')) endScratch();
    rubs.grow += ((rubs.on ? 1 : 0) - rubs.grow) * Math.min(1, dt * (rubs.on ? 16 : 11)); if (now - rubs.at > 60) rubs.vel *= Math.max(0, 1 - dt * 8);
    rubs.high += ((mouse.y < c.y - 36 ? 1 : 0) - rubs.high) * Math.min(1, dt * 7);
    for (let i = notes.length - 1; i >= 0; i--) { const n = notes[i]; n.age += dt; n.x += (n.vx + Math.sin(n.age * 3.4 + n.phase) * 16) * dt; n.y += n.vy * dt; n.vy *= 1 - dt * 0.25; n.rot = Math.sin(n.age * 3.4 + n.phase) * 0.22; n.size = Math.min(1, n.age * 3.2) * Math.min(1, (2.3 - n.age) * 1.8) * n.full; n.alpha = 1; if (n.age >= 2.3) notes.splice(i, 1); else CR.drawNote(ctx, n); }
    if (rubs.grow > 0.03 && mouse.x > 0) CR.drawHand(ctx, mouse.x, mouse.y, rubs.vel, rubs.grow, rubs.high);
  }

  // ---------- live session ----------
  /* What he finds while you work goes into the nest under his perch as an egg: a count, no names, nothing to read.
     Rest the pointer on him or the nest and the names open; move away and they fold up again. */
  let nestOpen = false, nestTimer = null, nestBump = 0, eggGrow = 1;
  const eggs = new Map(); // find id -> colour; the egg and its name tag match, and a find keeps its colour
  bridge.on('live', (s) => { liveOn = !!s.on; if (mode === 'idle') { stir(); setPose('perk'); } if (s.note) showStatus(s.note, 3200); if (!liveOn) renderShelf({ set: nestSet, live: [] }); });
  bridge.on('shelf', (n) => renderShelf(n || {}));
  /* n: { set: { id, title, items } | null, live: [items] } */
  function renderShelf(n) {
    nestSet = n.set || null; const found = n.live || [], items = (nestSet ? nestSet.items : []).concat(found);
    if (items.some((it) => !eggs.has(it.id))) { nestBump = 1; eggGrow = 0; if (mode === 'idle' && c.pose !== 'doze') setPose('lay'); }
    shelfItems = items; if (!items.length) { nestOpen = false; nestPinned = 0; }
    for (const id of [...eggs.keys()]) if (!items.some((it) => it.id === id)) eggs.delete(id);
    for (const it of items) if (!eggs.has(it.id)) eggs.set(it.id, ['red', 'yellow', 'blue'].map((k) => [k, [...eggs.values()].filter((v) => v === k).length]).sort((a, b) => a[1] - b[1])[0][0]);
    el.shelf.innerHTML = '';
    if (nestSet) {
      const h = document.createElement('div'), b = document.createElement('b'); h.className = 'shelf-head set'; b.textContent = nestSet.title; h.append(b, ' \u00b7 ' + nestSet.items.length + (nestSet.items.length === 1 ? ' file' : ' files'));
      if (can.carry) { h.classList.add('can-carry'); h.title = 'Drag this to take all of them'; const all = nestSet.items.map((it) => it.id); lifts(h, () => all); }
      el.shelf.appendChild(h); nestSet.items.forEach((it) => el.shelf.appendChild(chipFor(it, true)));
      const acts = document.createElement('div'); acts.className = 'shelf-acts';
      const act = (text, cls, fn) => { const b2 = document.createElement('button'); b2.type = 'button'; b2.className = cls; b2.textContent = text; b2.addEventListener('mousedown', (e) => e.stopPropagation()); b2.addEventListener('mouseup', (e) => { e.stopPropagation(); if (e.button === 0) fn(); }); acts.appendChild(b2); };
      act('Put away', 'clear', () => { bridge.setClear(); if (mode === 'idle') lieDown(); });
      act(nestSet.items.length === 1 ? 'Open it' : 'Open all ' + nestSet.items.length, 'all', () => { bridge.setOpen(); if (mode === 'idle') { stir(); setPose('happy'); shed(3); } });
      el.shelf.appendChild(acts);
    }
    if (found.length) { const h = document.createElement('div'); h.className = 'shelf-head'; h.textContent = 'Found while you work'; el.shelf.appendChild(h); found.forEach((it) => el.shelf.appendChild(chipFor(it, false))); }
    placeShelf(); syncInteractive();
  }
  /* one row of the nest. A file from a set opens at once, since you asked for it; one he found himself shows its card first. */
  function chipFor(it, asked) {
      const chip = document.createElement('div'); chip.className = 'chip ' + eggs.get(it.id); chip.title = (it.reason ? it.reason + '\n' : '') + it.path;
      const ext = document.createElement('span'); ext.className = 'cx'; ext.textContent = (it.ext || 'file').replace('.', '').toUpperCase().slice(0, 4);
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = it.name;
      const x = document.createElement('button'); x.className = 'x'; x.type = 'button'; x.textContent = '\u00d7'; x.title = asked ? 'Doesn\u2019t belong with these' : 'Not useful';
      chip.append(ext, nm, x);
      chip.addEventListener('mousedown', (e) => e.stopPropagation());
      chip.addEventListener('mouseup', (e) => {
        if (e.button !== 0) return; e.stopPropagation();
        if (x.contains(e.target)) { bridge.shelfDrop(it.id); return; }
        if (asked) bridge.shelfTake(it.id).then((p) => { if (p) bridge.decide({ id: p.id, outcome: 'accept' }); }); else presentFromShelf(it.id);
      });
      if (can.carry) { chip.classList.add('can-carry'); lifts(chip, () => [it.id]); }
      return chip;
  }
  function placeShelf() {
    const show = shelfItems.length > 0 && mode === 'idle' && nestOpen;
    el.shelf.classList.toggle('hidden', !show);
    if (!show) return;
    const l = L();
    el.shelf.style.right = (l.W - (l.standX - 34)) + 'px';
    el.shelf.style.top = Math.max(8, Math.min(l.H - el.shelf.offsetHeight - 8, l.perchY - 6)) + 'px';
  }
  /* A set you asked for opens by itself, and folds away once you've left it alone for a while. */
  let nestPinned = 0;
  function pinNest() { nestOpen = true; const n = nestPinned = Date.now(); setTimeout(() => { if (nestPinned === n) { nestPinned = 0; peekNest(); } }, Math.max(20, presentTimeoutSec * 1.5) * 1000); }
  function peekNest() {
    const on = mode === 'idle' && shelfItems.length > 0 && (nestPinned || hover || overNest(mouse.x, mouse.y) || (nestOpen && el.shelf.contains(document.elementFromPoint(mouse.x, mouse.y))));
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
    const mine = trip; await wait(180); if (mode !== 'present' || trip !== mine) return;
    showCard(p, p.reason, previewP); syncInteractive();
  }
  bridge.on('resize', () => resize());
  bridge.on('ping', () => { if (bridge.pong) bridge.pong(); }); // "still there?" "still here." (main.js, the watchdog)
  bridge.on('undo', () => undo());
  bridge.on('listen', () => listenKey());
  function tools(s) { for (const k in can) if (s[k] != null) can[k] = !!s[k]; if (s.key) keyName = s.key; el.card.classList.toggle('can-carry', can.carry); el.cardHow.title = 'Right-click to show it in its folder'; el.cardHow.textContent = can.carry ? 'drag it where you need it' : 'right-click to show in folder';
    el.ask.querySelector('.typing').textContent = can.talk ? 'Type it, or hold ' + keyName + ' and say it \u00b7 Esc to cancel' : 'He stays put until you press Enter or Go \u00b7 Esc to cancel';
    if (!can.talk) dropMic(); if (shelfItems.length) renderShelf({ set: nestSet, live: shelfItems.filter((it) => !nestSet || !nestSet.items.includes(it)) }); }
  bridge.on('ask', () => { landNow(); if (mode === 'waiting') lookAtIt(); else if (mode === 'ask') focusAsk(); else if (mode === 'idle' && !dragging) openAsk(); });
  let lastSentMode = null;
  setInterval(() => { if (mode !== lastSentMode) { lastSentMode = mode; if (bridge.mode) bridge.mode(mode); } }, 400);
  bridge.on('settings', (s) => { tools(s); if (s.pace) pace = s.pace; if (s.presentTimeoutSec) presentTimeoutSec = s.presentTimeoutSec; if (s.holdMin) holdMs = s.holdMin * 60000; if (s.eyelineFrac) { eyelineFrac = s.eyelineFrac; if (mode === 'idle') snapToPerch(); } });

  // ---------- drawing ----------
  function drawCreature(t) {
    ctx.save(); ctx.translate(c.x, c.y); ctx.scale(c.scale, c.scale);
    if (c.scale < 0.12) ctx.globalAlpha = Math.max(0, (c.scale - SPECK) / (0.12 - SPECK)); // distance haze
    if (c.view === 'side') { ctx.scale(c.squeeze, 1); CR.drawBird(ctx, { facing: c.facing, rig: c.rig, pt: (performance.now() - c.poseAt) / 1000, flap: c.flap, carrying: c.carrying, blink: c.blink, squash: c.squash, lookDir: c.lookDir, t }); }
    else CR.drawBirdDepth(ctx, { away: c.view === 'away', flap: c.flap, carrying: c.carrying, blink: c.blink, squeeze: c.squeeze, bank: c.bank, brake: c.brake, t });
    ctx.restore();
  }
  function frame(now) {
    if (gone) { parked = true; return; } // out: nothing is drawn, so nothing is spent
    requestAnimationFrame(frame);
    tick(now);
    if (mode === 'waiting' && hover && hoverSince && now - hoverSince > LOOK_MS) lookAtIt();
    const still = (c.pose === 'rest' || c.pose === 'wait' || c.pose === 'doze') && CR.energy(c.rig) < 14 && tweens.size === 0 && puffs.length === 0 && feathers.length === 0 && glints.length === 0 && notes.length === 0 && rubs.grow < 0.03;
    if (still && now - lastDraw < (c.pose === 'doze' ? 80 : 40)) return; // only his breathing is left: 25 frames a second is plenty, 12 asleep
    const dt = Math.min(0.1, (now - lastDraw) / 1000) || 0.016; lastDraw = now;
    const t = (now - tStart) / 1000; const l = L();
    c.nod = Math.max(0, c.nod - dt * 5);
    c.rig = CR.ease(c.rig, c.pose, (now - c.poseAt) / 1000, t, dt, { flap: c.flap, nod: c.nod, look: c.lookDir, rub: calm && calm.matches ? 0 : rubs.vel, high: rubs.high });
    // look at the cursor when he's got nothing better to do; while he waits he keeps his eyes to himself
    if (mode === 'idle' || mode === 'present') { const b = bodyCenter(); const target = mouse.x < 0 ? 0 : Math.max(-1, Math.min(1, (mouse.x - b.x) / 240)) * c.facing; c.lookDir += (target - c.lookDir) * 0.15; }
    ctx.clearRect(0, 0, l.W, l.H);
    for (let i = puffs.length - 1; i >= 0; i--) { const p = puffs[i]; p.x += p.vx * dt; p.y += p.vy * dt; p.vy += 40 * dt; p.life -= dt * 1.6; p.r += 7 * dt; if (p.life <= 0) puffs.splice(i, 1); else CR.drawPuff(ctx, p.x, p.y, p.r, p.life * 0.6); }
    // the nest, then the perch, then him: his perch stays put while he's away, which is how you know he's looking
    if (shelfItems.length) { nestBump = Math.max(0, nestBump - dt * 2); eggGrow = Math.min(1, eggGrow + dt * 2.2); ctx.save(); ctx.translate(l.standX + 2, l.perchY + 22); CR.drawNest(ctx, shelfItems.slice(0, 5).map((it) => CR.colors[eggs.get(it.id)]), Math.sin(nestBump * 14) * nestBump * 0.25, eggGrow); ctx.restore(); }
    ctx.save(); ctx.translate(l.W - 2, l.perchY); CR.drawPerch(ctx, { live: liveOn, t }); ctx.restore();
    for (let i = feathers.length - 1; i >= 0; i--) { const s = feathers[i]; s.vy = Math.min(38, s.vy + 90 * dt); s.x += (s.vx + Math.sin(now / 260 + i) * 22) * dt; s.y += s.vy * dt; s.rot += s.vr * dt; s.alpha -= dt * 0.75; if (s.alpha <= 0) feathers.splice(i, 1); else CR.drawFeather(ctx, s); }
    for (let i = glints.length - 1; i >= 0; i--) { const g = glints[i]; g.life -= dt * 3.2; if (g.life <= 0) glints.splice(i, 1); else CR.drawGlint(ctx, g.x, g.y, g.life); }
    if (c.visible) drawCreature(t);
    drawScratch(now, dt);
    if (mode === 'present' && !el.card.classList.contains('hidden')) positionCard();
    placeGrip();
    reportZones(now);
    if (!el.status.classList.contains('hidden') && !indexReady) { el.status.style.left = Math.max(8, l.standX - 66 - el.status.offsetWidth) + 'px'; el.status.style.top = (l.perchY - 50) + 'px'; }
  }

  // ---------- boot ----------
  (async function boot() {
    resize();
    try {
      const s = await bridge.getState();
      indexReady = !!s.ready; docCount = s.count || 0; presentTimeoutSec = s.presentTimeoutSec || 14; pace = s.pace || 'moderate'; eyelineFrac = s.eyelineFrac || 0.22; holdMs = (s.holdMin || 10) * 60000; firstRun = !!s.firstRun; tools(s);
    } catch (e) { /* mock bridges may not implement everything */ }
    snapToPerch();
    if (!indexReady) { setPose('read'); showStatus('Reading your folders…', 0); }
    if (firstRun) showHello();
    requestAnimationFrame(frame);
  })();

  // expose a little for the demo page
  window.__gofer = { runTrip, undo, scratch: () => ({ on: rubs.on, strokes: rubs.strokes, notes: notes.length, loud: loudness() }), sound: { ready: () => !!box && box.a.state === 'running', unlock: () => pianoBox().a.resume(), play: (steps) => steps.forEach((n, i) => setTimeout(() => piano(n), i * 130)) }, lift: () => lift(held1(), el.cardHead), ask: () => (mode === 'ask' ? { text: el.askInput.value, ear: el.askEar.textContent, mic: !!mic } : null), state: () => mode, key: () => keyName, out: () => ({ gone, parked }), others: () => [...document.querySelectorAll('#cardOthers .other .nm')].map((n) => n.textContent), play: (n) => { if (mode !== 'idle' || !CR.PHASES[n]) return; stir(); setPose(n); if (!CR.PHASES[n].once || n === 'getup' || n === 'oops') { clearTimeout(poseTimer); poseTimer = setTimeout(() => { if (mode === 'idle' && c.pose === n) lieDown(); }, CR.PHASES[n].once || 6000); } if (n === 'doze') clearTimeout(poseTimer); /* he sleeps until something wakes him */ }, pose: () => c.pose, where: () => [c.x, c.y, c.scale, c.view, c.visible, c.pose], setHoldMs: (ms) => { holdMs = ms; } };
})();
