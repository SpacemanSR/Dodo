/* Dodo — the bird, drawn with canvas primitives.
   Shared between the Electron renderer, the web demo and tools/make-icons.js (UMD).
   Local coordinates: origin = between his feet, +y = toward the feet, +x = the way he faces.
   Every shape is original to this project; there are no image assets behind him. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Creature = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const C = {
    line: '#17233F',
    blue: '#2E72E8', blueDark: '#1D52B4', blueLight: '#8DB8FF',
    red: '#E8412F', redDark: '#B62B1D',
    yellow: '#FDC41F', yellowDark: '#DE9C06', yellowLight: '#FFE38A',
    white: '#FFFFFF', face: '#FFF4DF', eye: '#FFFFFF', pupil: '#17233F', mouth: '#8A5A00',
    paper: '#FFFFFF', paperLine: '#AEB8CB', paperEdge: '#5E6B86', paperFold: '#E3E9F4',
    perch: '#F7F9FD', perchEdge: '#17233F', straw: '#E9C77B', strawDark: '#A97F33',
    live: '#2FBF71', shadow: 'rgba(10,20,45,0.20)'
  };

  function ellipse(ctx, x, y, rx, ry, fill, stroke, lw, rot) {
    ctx.beginPath(); ctx.ellipse(x, y, rx, ry, rot || 0, 0, Math.PI * 2);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 2; ctx.stroke(); }
  }
  function rrect(ctx, x, y, w, h, r, fill, stroke, lw) {
    ctx.beginPath(); ctx.roundRect(x, y, w, h, r);
    if (fill) { ctx.fillStyle = fill; ctx.fill(); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw || 1.5; ctx.stroke(); }
  }
  /* pts: [[x,y] | [cx,cy,x,y] | [c1x,c1y,c2x,c2y,x,y], …] */
  function path(ctx, pts, close) {
    ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]);
    for (let i = 1; i < pts.length; i++) { const p = pts[i]; if (p.length === 2) ctx.lineTo(p[0], p[1]); else if (p.length === 4) ctx.quadraticCurveTo(p[0], p[1], p[2], p[3]); else ctx.bezierCurveTo(p[0], p[1], p[2], p[3], p[4], p[5]); }
    if (close) ctx.closePath();
  }
  function shape(ctx, pts, fill, lw) { ctx.lineJoin = 'round'; ctx.lineCap = 'round'; path(ctx, pts, true); ctx.fillStyle = fill; ctx.fill(); if (lw !== 0) { ctx.strokeStyle = C.line; ctx.lineWidth = lw || 2; ctx.stroke(); } }

  /* A sheet of paper, origin = the top edge where he grips it. */
  function drawPaper(ctx, x, y, angle, scale) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(angle || 0); ctx.scale(scale || 1, scale || 1);
    rrect(ctx, -10, -3, 20, 26, 2.5, C.paper, C.paperEdge, 1.5);
    ctx.lineWidth = 1.7; ctx.lineCap = 'round';
    [[C.blue, 5], [C.paperLine, 6], [C.paperLine, 6], [C.paperLine, 1]].forEach(([col, to], i) => { const yy = 4.5 + i * 4.6; ctx.strokeStyle = col; ctx.beginPath(); ctx.moveTo(-6, yy); ctx.lineTo(to, yy); ctx.stroke(); });
    ctx.beginPath(); ctx.moveTo(4, 23); ctx.lineTo(10, 17); ctx.lineTo(4, 17); ctx.closePath(); ctx.fillStyle = C.paperFold; ctx.fill(); ctx.strokeStyle = C.paperEdge; ctx.lineWidth = 1; ctx.stroke();
    ctx.restore();
  }

  const WING = [[4, 3], [1, -7, -9, -7.5], [-19, -8, -23, -2], [-24, 3, -18, 4], [-15, 8, -10, 6.5], [-3, 9, 4, 3]];
  /* a shape in one colour with a white tip */
  function tipped(ctx, pts, fill, tx, ty, r) {
    path(ctx, pts, true); ctx.fillStyle = fill; ctx.fill();
    ctx.save(); path(ctx, pts, true); ctx.clip(); ellipse(ctx, tx, ty, r, r + 2, C.white, null); ctx.restore();
    path(ctx, pts, true); ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
  }
  /* One wing, hinged at the shoulder: comically small, which is the joke. lift: -1 (down) … 1 (up); null = folded. */
  function wing(ctx, x, y, lift, far) {
    ctx.save(); ctx.translate(x, y);
    const main = far ? C.redDark : C.red, dark = far ? '#8E2015' : C.redDark;
    if (lift == null) {
      tipped(ctx, [[6, -5], [9, 5, -2, 7], [-9, 9, -15, 4], [-12, 2, -13, 0], [-10, -8, 6, -5]], main, -15.5, 3, 7);
      ctx.strokeStyle = dark; ctx.lineWidth = 1.6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-7, 3); ctx.quadraticCurveTo(-3, 4, 1, 2); ctx.stroke();
    } else {
      ctx.rotate(lift * 0.95 + 0.1);
      tipped(ctx, WING, main, -23, -1, 8.5);
      ctx.strokeStyle = dark; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(-12, 0); ctx.lineTo(-6, -1); ctx.moveTo(-10, 3.4); ctx.lineTo(-4, 2.4); ctx.stroke();
    }
    ctx.restore();
  }

  /* The tail: three tall, full plumes, origin at the rump. */
  function tail(ctx) {
    shape(ctx, [[4, 7], [-9, 9, -14, 1], [-17, -6, -10, -7], [-3, -7, 4, -1]], C.yellow);
    shape(ctx, [[6, 3], [-8, 0, -12, -12], [-14, -21, -7, -20], [0, -19, 1, -11], [2, -5, 8, -3]], C.yellow);
    shape(ctx, [[8, 0], [-1, -7, -1, -17], [-1, -26, 5, -24], [11, -22, 10, -13], [9, -6, 12, -3]], C.yellowLight);
  }
  /* the same tail from behind: a fan */
  function tailFan(ctx) {
    const leaf = [[-3.5, 5], [-7, -6, -5.5, -13], [-4, -20, 0, -20], [4, -20, 5.5, -13], [7, -6, 3.5, 5]];
    for (const a of [-0.72, 0.72]) { ctx.save(); ctx.rotate(a); shape(ctx, leaf, C.yellow); ctx.restore(); }
    shape(ctx, leaf, C.yellowLight);
  }

  function foot(ctx, x, y, dark) {
    const p = () => { ctx.beginPath(); ctx.moveTo(x - 1, y - 8); ctx.lineTo(x, y - 1.8); ctx.moveTo(x - 3.4, y - 1.6); ctx.lineTo(x + 6, y - 1.6); };
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    p(); ctx.strokeStyle = C.line; ctx.lineWidth = 6.4; ctx.stroke();
    p(); ctx.strokeStyle = dark ? C.yellowDark : C.yellow; ctx.lineWidth = 3.2; ctx.stroke();
  }
  /* in the air his legs trail behind, toes back */
  function trailingLeg(ctx, x, y, dark) {
    const p = () => { ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 9, y + 4.5); ctx.lineTo(x - 14, y + 3); };
    ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    p(); ctx.strokeStyle = C.line; ctx.lineWidth = 6.4; ctx.stroke();
    p(); ctx.strokeStyle = dark ? C.yellowDark : C.yellow; ctx.lineWidth = 3.2; ctx.stroke();
  }

  // ---------- how he moves ----------
  /* Every phase is a set of targets for the same few joints; the host eases him from one to the next, so nothing snaps.
       drop  body settled onto the legs      hop   feet off the perch        lean  whole body, + = forward
       hx,hy head and neck                   tilt  head, + = beak down       tail  + = up
       spread/lift  wings out, and up/down   lid   0 open … 1 shut           look/gaze  pupils
       beak  open                            shake side to side              smile, brow, air (legs trail), zzz, ask, book
     pt = seconds in this phase, t = running clock, x = { flap, nod }. Two rules from docs/behavior.md live here:
     `wait` only breathes, and anything that moves a lot is something you asked for or just did. */
  const REST = { drop: 0, hop: 0, lean: 0, hx: 0, hy: 0, tilt: 0, tail: 0, spread: 0, lift: 0, lid: 0, look: 0, gaze: 0.3, beak: 0, shake: 0, smile: 0, brow: 0, air: 0, zzz: 0, ask: 0, book: 0 };
  const fade = (pt, d) => Math.max(0, 1 - pt / d);
  const sin = Math.sin;
  const PHASES = {
    rest:   { label: 'Resting', k: 10, f: (pt, t) => ({ drop: 3.5, hy: sin(t * 1.9) * 0.45, tail: sin(t * 0.9) * 0.04 }) },
    doze:   { label: 'Dozing', k: 3, f: (pt, t) => ({ drop: 5, hx: -3, hy: 8 + sin(t * 1.1) * 0.9, tilt: 0.34, lid: 1, tail: -0.12, zzz: 1 }) },
    peer:   { label: 'Looking around', once: 2600, k: 9, f: (pt, t) => { const a = pt < 1.2 ? -1 : 1; return { drop: 2, hx: a * 1.5, hy: -1.5, tilt: a * 0.12, look: a }; } },
    preen:  { label: 'Preening', once: 2800, k: 9, f: (pt, t) => { const on = pt < 2.2 ? 1 : 0; return { drop: 3.5, hx: -5 * on, hy: 7 * on, tilt: on * (1.0 + sin(pt * 17) * 0.09), lid: 0.7 * on, spread: 0, tail: sin(pt * 6) * 0.05 }; } },
    ruffle: { label: 'Ruffling his feathers', once: 950, k: 30, f: (pt, t) => { const e = fade(pt, 0.85); return { drop: 2, shake: sin(pt * 44) * 1.9 * e, spread: e > 0.25 ? 0.6 : 0, lift: -0.35 + sin(pt * 40) * 0.2, tail: sin(pt * 38) * 0.2 * e, hy: -1.5 * e, lid: 0.6 * e }; } },
    perk:   { label: 'Perking up', once: 800, k: 20, f: (pt, t) => { const e = fade(pt, 0.8); return { hy: -4 * e, spread: e > 0.3 ? 1 : 0, lift: 0.75, tail: 0.35 * e }; } },
    listen: { label: 'Listening', k: 12, f: (pt, t, x) => ({ hx: 3, hy: -1 + (x.nod || 0) * 3, tilt: -0.05 + sin(pt * 1.5) * 0.12 + (x.nod || 0) * 0.14, lean: 0.06, tail: 0.12 + sin(t * 3) * 0.05, look: 0.5 }) },
    crouch: { label: 'Taking off', k: 34, f: () => ({ drop: 6, hx: 3, hy: 4, lean: 0.14, spread: 1, lift: 0.8, tail: -0.18, gaze: -0.4 }) },
    fly:    { label: 'Flying', k: 60, f: (pt, t, x) => ({ hx: 2, hy: 2, spread: 1, lift: sin(x.flap || 0), tail: sin((x.flap || 0) * 0.5) * 0.08, air: 1 }) },
    land:   { label: 'Landing', once: 420, k: 24, f: (pt, t) => { const e = fade(pt, 0.42); return { drop: 6 * e, lean: -0.16 * e, spread: e > 0.2 ? 1 : 0, lift: 0.9 * e + sin(pt * 30) * 0.25, tail: 0.3 * e, hy: 2 * e }; } },
    wait:   { label: 'Waiting for you to look', k: 8, f: (pt, t) => ({ hy: sin(t * 1.6) * 0.4 }) },
    offer:  { label: 'Offering the file', k: 18, f: (pt, t) => { const n = fade(pt, 0.7); return { hx: 4, hy: -2 + Math.abs(sin(pt * 9)) * 3 * n, lean: 0.07, tilt: -0.05 + sin(pt * 9) * 0.16 * n, tail: 0.08 + sin(t * 5) * 0.07 }; } },
    happy:  { label: 'You kept it', once: 1100, k: 40, f: (pt, t) => ({ hop: Math.abs(sin(pt * 8.5)) * 6.5, hy: -1, spread: 1, lift: 0.2 + sin(pt * 17) * 0.65, tail: sin(pt * 17) * 0.22, smile: 1, beak: 0.6 }) },
    okay:   { label: 'Turned down', once: 1000, k: 20, f: (pt, t) => { if (pt < 0.5) return { drop: 2, hx: 1, hy: 5, tilt: 0.3, lid: 0.5, tail: -0.14 }; const e = fade(pt - 0.5, 0.45); return { drop: 2, shake: sin(pt * 44) * 1.5 * e, tail: sin(pt * 38) * 0.14 * e }; } },
    shrug:  { label: 'Nothing found', once: 2200, k: 22, f: (pt, t) => { const e = fade(pt, 1.1); return { hx: sin(pt * 11) * 2.6 * e, tilt: sin(pt * 11) * 0.12 * e, hy: -1, spread: pt < 1.5 ? 1 : 0, lift: 0.42, brow: 1, ask: 1 }; } },
    read:   { label: 'Reading your folders', k: 14, f: (pt, t) => { const u = (pt % 1.5) / 1.5, line = Math.floor(pt / 1.5) % 4; return { drop: 3.5, hx: 1, hy: 3 + line * 0.6, tilt: 0.24 + line * 0.03, look: u < 0.86 ? -1 + (u / 0.86) * 2 : 1 - ((u - 0.86) / 0.14) * 2, gaze: 1.3, book: 1 }; } },
    lay:    { label: 'Putting a find in the nest', once: 900, k: 26, f: (pt, t) => (pt < 0.5 ? { drop: 6, shake: sin(pt * 42) * 1.1, tail: 0.32, lid: 0.55, hy: 1 } : { drop: 3, tail: sin(pt * 26) * 0.16, hy: -1 }) },
    drag:   { label: 'Being moved', k: 30, f: (pt, t) => ({ hop: 5 + sin(t * 9) * 1.5, spread: 1, lift: sin(t * 26), hy: -3, gaze: 1.2, beak: 0.5, tail: sin(t * 13) * 0.1 }) },
    oops:   { label: 'Undo: going back for the last one', once: 420, k: 30, f: (pt) => ({ hx: -4, hy: -3, tilt: -0.3, lean: -0.08, spread: pt < 0.3 ? 0.6 : 0, lift: 0.3, brow: 1, beak: 1, gaze: -0.5 }) }
  };
  function target(phase, pt, t, x) { return Object.assign({}, REST, (PHASES[phase] || PHASES.rest).f(pt, t, x || {})); }
  /* move `rig` toward the phase's targets; dt in seconds. Returns rig (created when missing). */
  function ease(rig, phase, pt, t, dt, x) {
    const to = target(phase, pt, t, x); if (!rig) return to;
    const a = 1 - Math.exp(-dt * (PHASES[phase] || PHASES.rest).k);
    for (const k in to) rig[k] += (to[k] - rig[k]) * a;
    return rig;
  }

  const BEAK = [[14.5, -49], [23, -50.5, 28, -48], [38, -50, 40.5, -41.5], [42, -35, 37.5, -29.5], [35.5, -34.5, 31, -37], [22, -39.5, 14.5, -39]];
  /* p: { facing:+1|-1, rig (from ease) or pose (a phase name, for stills), pt, flap, carrying, blink:0..1, squash, lookDir:-1..1, t } */
  function drawBird(ctx, p) {
    const facing = p.facing || 1, squash = p.squash == null ? 1 : p.squash, t = p.t || 0;
    const r = p.rig || target(p.pose || 'rest', p.pt == null ? 0.18 : p.pt, t, { flap: p.flap });
    const hx = r.hx, hy = r.hy, out = r.spread > 0.35, air = r.air > 0.5, grow = 0.55 + 0.45 * Math.min(1, r.spread);
    const lid = Math.min(1, Math.max(p.blink || 0, r.lid)), look = Math.max(-1, Math.min(1, (p.lookDir || 0) + r.look));

    ctx.save();
    ctx.scale(facing * (2 - squash), squash);
    ctx.translate(r.shake, -r.hop);

    if (air) { trailingLeg(ctx, -7, -9, true); trailingLeg(ctx, -2, -7); }
    else { foot(ctx, -7, r.hop * 0.4, true); foot(ctx, 3, r.hop * 0.4); }

    ctx.translate(0, r.drop); ctx.translate(0, -8); ctx.rotate(r.lean); ctx.translate(0, 8);
    if (out) { ctx.save(); ctx.translate(-4, -27); ctx.scale(grow, grow); wing(ctx, 0, 0, r.lift, true); ctx.restore(); }
    ctx.save(); ctx.translate(-16, -25); ctx.rotate(r.tail); tail(ctx); ctx.restore();

    // body and head: one silhouette, so the neck stretches when the head moves
    const body = [[17.5, -21], [17, -7, 1, -7], [-19, -7, -21, -22], [-21, -34, -8, -35], [-2.5, -35.5, -2 + hx, -43 + hy], [-1 + hx, -55 + hy, 9 + hx, -55 + hy], [19 + hx, -55 + hy, 19 + hx, -45 + hy], [18.5 + hx, -38 + hy, 15, -34], [18, -28, 17.5, -21]];
    ctx.save(); ctx.shadowColor = 'rgba(10,20,45,0.28)'; ctx.shadowBlur = 5; ctx.shadowOffsetY = 1.5; path(ctx, body, true); ctx.fillStyle = C.blue; ctx.fill(); ctx.restore();
    const headTurn = () => { ctx.translate(9 + hx, -45 + hy); ctx.rotate(r.tilt); ctx.translate(-9, 45); };
    ctx.save(); path(ctx, body, true); ctx.clip();
    ellipse(ctx, -5, -4.5, 21, 6, C.blueDark, null);        // underside
    ellipse(ctx, 13, -16, 10.5, 12, C.blueLight, null);     // chest
    ctx.save(); headTurn(); ellipse(ctx, 17, -45, 11.5, 11.5, C.face, null); ctx.restore(); // the dodo's bare face
    ctx.restore();
    path(ctx, body, true); ctx.strokeStyle = C.line; ctx.lineWidth = 2.2; ctx.lineJoin = 'round'; ctx.stroke();

    if (r.book > 0.5) book(ctx, 27, -9 - r.drop, p.pt || 0);
    ctx.save(); ctx.translate(-2, -23); if (out) ctx.scale(grow, grow); wing(ctx, 0, 0, out ? r.lift : null, false); ctx.restore();

    ctx.save(); headTurn();
    // the file hangs from the beak, behind its tip, and stays upright however he holds his head
    if (p.carrying) { const sway = air ? 0.45 + sin((p.flap || 0) * 0.5) * 0.1 : sin(t * 1.9) * 0.03; drawPaper(ctx, 33, -33.5, sway - r.tilt - r.lean, 1); }
    // beak: long, deep, with the bulb and hook at the tip
    const o = r.beak * 4;
    shape(ctx, [[15, -40], [24, -33.5 + o, 32, -34.5 + o], [27, -40 + o * 0.4, 16, -42]], C.yellowDark, 1.8);
    path(ctx, BEAK, true); ctx.fillStyle = C.yellow; ctx.fill();
    ctx.save(); path(ctx, BEAK, true); ctx.clip(); ellipse(ctx, 40, -37, 6.5, 12, C.red, null, 0, 0.15); ctx.restore();
    path(ctx, BEAK, true); ctx.strokeStyle = C.line; ctx.lineWidth = 2.1; ctx.lineJoin = 'round'; ctx.stroke();
    path(ctx, [[18.5, -46.4], [23, -47.2, 27, -45.6]]); ctx.strokeStyle = C.yellowLight; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.stroke();
    ellipse(ctx, 25.5, -42.6, 1.5, 0.9, C.mouth, null, 0, 0.3);
    // eye
    const ex = 10.5, ey = -47;
    ctx.strokeStyle = C.line; ctx.lineCap = 'round';
    if (r.smile > 0.5) { ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(ex, ey + 1.5, 3.6, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke(); }
    else if (lid > 0.92) { ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(ex, ey - 0.8, 3.6, Math.PI * 0.12, Math.PI * 0.88); ctx.stroke(); }
    else {
      ctx.save(); ctx.translate(ex, ey); ctx.scale(1, Math.max(0.12, 1 - lid));
      ellipse(ctx, 0, 0, 4.4, 4.8, C.eye, C.line, 1.7);
      ellipse(ctx, 0.8 + look * 1.4, r.gaze, 2.4, 2.7, C.pupil, null);
      ellipse(ctx, 1.6 + look * 1.4, r.gaze - 1.2, 0.9, 0.9, '#fff', null);
      ctx.restore();
      if (r.brow > 0.4) { ctx.lineWidth = 1.8; ctx.beginPath(); ctx.moveTo(ex - 5, ey - 6); ctx.lineTo(ex + 3.5, ey - 7.6); ctx.stroke(); }
    }
    ctx.restore();
    ctx.restore();

    const word = (ch, x, y, size, a) => { ctx.save(); ctx.globalAlpha = a; ctx.translate(facing * x, y); ctx.font = 'bold ' + size + 'px "Segoe UI", sans-serif'; ctx.textAlign = 'center'; ctx.lineJoin = 'round'; ctx.strokeStyle = C.line; ctx.lineWidth = size * 0.25; ctx.strokeText(ch, 0, 0); ctx.fillStyle = C.yellow; ctx.fillText(ch, 0, 0); ctx.restore(); };
    if (r.ask > 0.4) word('?', 26, -62 - sin(t * 4), 16, Math.min(1, r.ask));
    if (r.zzz > 0.6) for (let i = 0; i < 2; i++) { const u = (t * 0.28 + i * 0.5) % 1; word('z', 18 + u * 14 + i * 2, -52 - u * 20, 8 + u * 4, sin(Math.PI * u) * 0.85); }
  }
  /* the little book he reads while he goes through your folders; a page turns every line and a half */
  function book(ctx, x, y, pt) {
    ctx.save(); ctx.translate(x, y); ctx.rotate(0.12);
    shape(ctx, [[-10, -2], [-5, -5, 0, -2], [5, -5, 10, -2], [10, 8], [5, 5, 0, 8], [-5, 5, -10, 8]], C.paper, 1.7);
    ctx.strokeStyle = C.line; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(0, -2); ctx.lineTo(0, 8); ctx.stroke();
    ctx.strokeStyle = C.paperLine; ctx.lineWidth = 1.1; ctx.beginPath(); for (const [a, b] of [[-7.5, -2.5], [2.5, 7.5]]) for (const h of [0, 2.6]) { ctx.moveTo(a, h + 0.4); ctx.lineTo(b, h + 0.4); } ctx.stroke();
    const u = (pt % 3) / 3; if (u > 0.86) { const k = (u - 0.86) / 0.14, w = 10 * Math.cos(k * Math.PI); shape(ctx, [[0, -2], [w * 0.5, -6, w, -3], [w, 6], [w * 0.5, 3, 0, 7]], C.paperFold, 1.2); }
    ctx.restore();
  }

  /* Flying straight at you, or straight away: the views for the flight into the screen and back out.
     Origin = between his feet, like the side view, so the views can be swapped mid-turn.
     p: { away:bool, flap:phase, carrying, blink, squeeze:0..1 (how edge-on he is mid-turn; 1 = full view), t } */
  function drawBirdDepth(ctx, p) {
    const flap = Math.sin(p.flap || 0), t = p.t || 0;
    ctx.save(); ctx.scale(p.squeeze == null ? 1 : p.squeeze, 1);
    ctx.translate(0, -flap * 1.6);                          // each beat lifts him a little
    const side = (dir) => { ctx.save(); ctx.scale(dir, 1); wing(ctx, -13, -27, flap * 0.95 + 0.12, false); ctx.restore(); };
    // feet, dangling toward you or trailing away
    const toes = (x) => { const d = () => { ctx.beginPath(); ctx.moveTo(x, -9); ctx.lineTo(x, -3); ctx.moveTo(x - 3.5, -1.8); ctx.lineTo(x, -3.4); ctx.lineTo(x + 3.5, -1.8); };
      ctx.lineCap = 'round'; ctx.lineJoin = 'round'; d(); ctx.strokeStyle = C.line; ctx.lineWidth = 6; ctx.stroke(); d(); ctx.strokeStyle = p.away ? C.yellowDark : C.yellow; ctx.lineWidth = 3; ctx.stroke(); };
    side(1); side(-1);
    toes(-6); toes(6);
    const body = [[0, -36], [16, -36, 17, -21], [16, -7, 0, -7], [-16, -7, -17, -21], [-16, -36, 0, -36]];
    ctx.save(); ctx.shadowColor = 'rgba(10,20,45,0.28)'; ctx.shadowBlur = 5; ctx.shadowOffsetY = 1.5; path(ctx, body, true); ctx.fillStyle = C.blue; ctx.fill(); ctx.restore();
    ctx.save(); path(ctx, body, true); ctx.clip();
    ellipse(ctx, 0, -4.5, 18, 6, C.blueDark, null);
    if (!p.away) ellipse(ctx, 0, -17, 10.5, 12, C.blueLight, null);
    ctx.restore();
    path(ctx, body, true); ctx.strokeStyle = C.line; ctx.lineWidth = 2.2; ctx.stroke();
    // head
    ellipse(ctx, 0, -44, 11.5, 11.5, C.blue, C.line, 2.2);
    if (p.away) { ctx.save(); ctx.translate(0, -16); ctx.rotate(Math.sin((p.flap || 0) * 0.5) * 0.07); tailFan(ctx); ctx.restore(); }
    else {
      ctx.save(); ctx.beginPath(); ctx.ellipse(0, -44, 10.4, 10.4, 0, 0, Math.PI * 2); ctx.clip(); ellipse(ctx, 0, -40, 9.5, 9, C.face, null); ctx.restore();
      if (p.carrying) drawPaper(ctx, 0, -30, Math.sin((p.flap || 0) * 0.5) * 0.09, 1);
      for (const d of [-1, 1]) { ctx.save(); ctx.translate(d * 6.4, -47); ctx.scale(1, Math.max(0.1, 1 - (p.blink || 0))); ellipse(ctx, 0, 0, 3.9, 4.4, C.eye, C.line, 1.7); ellipse(ctx, -d * 0.8, 0.6, 2.1, 2.4, C.pupil, null); ellipse(ctx, -d * 0.8 + 0.8, -0.5, 0.8, 0.8, '#fff', null); ctx.restore(); }
      // the beak, foreshortened: the bulb comes first
      const bk = [[0, -46.5], [6.5, -46, 7.5, -38], [7.5, -32, 0, -27.5], [-7.5, -32, -7.5, -38], [-6.5, -46, 0, -46.5]];
      path(ctx, bk, true); ctx.fillStyle = C.yellow; ctx.fill();
      ctx.save(); path(ctx, bk, true); ctx.clip(); ellipse(ctx, 0, -29, 8, 6.2, C.red, null); ctx.restore();
      path(ctx, bk, true); ctx.strokeStyle = C.line; ctx.lineWidth = 2.1; ctx.lineJoin = 'round'; ctx.stroke();
      path(ctx, [[-3.2, -43.5], [-4.6, -41, -4.4, -38]]); ctx.strokeStyle = C.yellowLight; ctx.lineWidth = 1.9; ctx.lineCap = 'round'; ctx.stroke();
      ellipse(ctx, -2.2, -39, 0.8, 1.1, C.mouth, null); ellipse(ctx, 2.2, -39, 0.8, 1.1, C.mouth, null);
    }
    ctx.restore();
  }

  /* His perch, origin = the top of the ledge at the screen edge. live = the light that says a live session is on. */
  function drawPerch(ctx, o) {
    ctx.save();
    ctx.shadowColor = 'rgba(10,20,45,0.25)'; ctx.shadowBlur = 5; ctx.shadowOffsetY = 1.5;
    rrect(ctx, -54, 0, 62, 7, 3.5, C.perch, null); ctx.restore();
    rrect(ctx, -54, 0, 62, 7, 3.5, null, C.perchEdge, 1.8);
    if (o && o.live) {
      const a = 0.55 + 0.45 * Math.sin((o.t || 0) * 2.4);
      ctx.save(); ctx.globalAlpha = 0.3 * a; ellipse(ctx, -48, 3.5, 5.5, 5.5, C.live, null); ctx.restore();
      ellipse(ctx, -48, 3.5, 2.2, 2.2, C.live, null);
    }
  }
  /* The nest under the perch: one egg for each thing he found but hasn't shown you. Origin = nest rim, centre. */
  function drawNest(ctx, colors, wobble, grow) {
    const count = colors.length;
    const xs = count === 1 ? [0] : count === 2 ? [-6, 6] : [-10, 0, 10];
    xs.slice(0, count).forEach((x, i) => { ctx.save(); ctx.translate(x, -1); ctx.rotate(x * 0.02 + (wobble || 0) * (i % 2 ? 1 : -1)); if (i === 0 && grow != null) { ctx.translate(0, -9 * (1 - grow)); ctx.scale(0.4 + 0.6 * grow, 0.4 + 0.6 * grow); } ellipse(ctx, 0, -4, 5.6, 7.4, colors[i], C.line, 1.7); ellipse(ctx, -1.6, -7, 1.3, 1.9, 'rgba(255,255,255,0.65)', null); ctx.restore(); });
    shape(ctx, [[-19, -3], [0, 2, 19, -3], [18, 10, 0, 10], [-18, 10, -19, -3]], C.straw, 1.8);
    ctx.strokeStyle = C.strawDark; ctx.lineWidth = 1.3; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(-14, 2); ctx.lineTo(-3, 6); ctx.moveTo(-5, 1.5); ctx.lineTo(9, 5.5); ctx.moveTo(4, 2.5); ctx.lineTo(14, 1.5); ctx.stroke();
  }

  /* a small feather left behind on take-off */
  function drawFeather(ctx, s) {
    ctx.save(); ctx.translate(s.x, s.y); ctx.rotate(s.rot); ctx.globalAlpha = Math.max(0, Math.min(1, s.alpha));
    shape(ctx, [[-6, 0], [-1, -4, 6, 0], [-1, 4, -6, 0]], s.color || C.red, 1.2);
    ctx.restore();
  }
  /* a four-point glint at the vanishing point */
  function drawGlint(ctx, x, y, life) {
    const r = 9 * Math.sin(Math.PI * Math.min(1, life)); if (r <= 0.2) return;
    ctx.save(); ctx.translate(x, y); path(ctx, [[0, -r], [0, 0, r, 0], [0, 0, 0, r], [0, 0, -r, 0], [0, 0, 0, -r]], true);
    ctx.fillStyle = C.yellow; ctx.fill(); ctx.strokeStyle = C.line; ctx.lineWidth = 1; ctx.stroke(); ctx.restore();
  }
  function drawPuff(ctx, x, y, r, alpha) { ctx.save(); ctx.globalAlpha = Math.max(0, alpha); ellipse(ctx, x, y, r, r * 0.8, 'rgba(235,240,250,0.9)', null); ctx.restore(); }

  return { PHASES, target, ease, drawBird, drawBirdDepth, drawPerch, drawNest, drawPaper, drawFeather, drawGlint, drawPuff, colors: C };
});
