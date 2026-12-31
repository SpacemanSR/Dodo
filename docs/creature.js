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
    white: '#FFFFFF', face: '#FFF4DF', eye: '#FFFFFF', membrane: 'rgba(196,214,240,0.86)', membraneEdge: '#F4F8FF', lid: '#F1DDB8', pupil: '#17233F', mouth: '#8A5A00', gape: '#7A1F14', tongue: '#F08A78',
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

  /* what he's holding: true or 1 is one sheet, more is a small fanned stack */
  function drawHeld(ctx, x, y, angle, n) { const k = Math.min(3, n === true ? 1 : n || 1); for (let i = k - 1; i >= 0; i--) drawPaper(ctx, x, y, angle + (i === 0 ? 0 : i === 1 ? 0.2 : -0.18), 1); }

  /* a shape in one colour with a white tip */
  function tipped(ctx, pts, fill, tx, ty, r) {
    path(ctx, pts, true); ctx.fillStyle = fill; ctx.fill();
    ctx.save(); path(ctx, pts, true); ctx.clip(); ellipse(ctx, tx, ty, r, r + 2, C.white, null); ctx.restore();
    path(ctx, pts, true); ctx.strokeStyle = C.line; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
  }
  /* One wing, hinged at the shoulder: comically small, which is the joke. lift: -1 (down) … 1 (up); null = folded. */
  function wing(ctx, x, y, lift, far, bend) {
    ctx.save(); ctx.translate(x, y);
    const main = far ? C.redDark : C.red, dark = far ? '#8E2015' : C.redDark;
    if (lift == null) {
      tipped(ctx, [[6, -5], [9, 5, -2, 7], [-9, 9, -15, 4], [-12, 2, -13, 0], [-10, -8, 6, -5]], main, -15.5, 3, 7);
      ctx.strokeStyle = dark; ctx.lineWidth = 1.6; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-7, 3); ctx.quadraticCurveTo(-3, 4, 1, 2); ctx.stroke();
    } else {
      ctx.rotate(lift * 0.95 + 0.1);
      const b = (bend || 0) * 7; // the tip trails behind the stroke
      tipped(ctx, [[4, 3], [1, -7 + b * 0.1, -9, -7.5 + b * 0.35], [-19, -8 + b * 0.8, -23, -2 + b], [-24, 3 + b, -18, 4 + b * 0.8], [-15, 8 + b * 0.5, -10, 6.5 + b * 0.35], [-3, 9, 4, 3]], main, -23, -1 + b, 8.5);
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
  /* Every phase is a set of targets for the same few joints. Between him and the target sits a spring on each joint,
     and that is where the life comes from: the head is quick and leads, the body follows, the tail is loose and arrives
     last with some overshoot. Winding up, squashing, stretching and settling are in the phases themselves.
       flat  lying on his belly              drop  body settled onto the legs   hop   feet off the perch
       lean  whole body, + = forward         hx,hy head and neck                tilt  head, + = beak down
       tail  + = up    spread/lift/bend  wings out, up/down, tip trailing       puff  chest full of air
       lid   0 open … 1 shut                 look/gaze  pupils                  beak  open
       shake side to side                    smile, brow, air (legs trail), zzz, ask, book
     pt = seconds in this phase, t = running clock, x = { flap, nod, look }. Two rules from docs/behavior.md live here:
     `wait` only breathes, and anything that moves a lot is something you asked for or just did. */
  const REST = { flat: 0, drop: 0, hop: 0, lean: 0, hx: 0, hy: 0, tilt: 0, tail: 0, spread: 0, lift: 0, bend: 0, puff: 0, lid: 0, look: 0, gaze: 0.3, beak: 0, shake: 0, smile: 0, brow: 0, air: 0, zzz: 0, ask: 0, book: 0 };
  /* [how quick, how damped]: under 1 overshoots */
  const SPRING = { flat: [11, 0.8], drop: [13, 0.5], hop: [17, 0.62], lean: [11, 0.5], hx: [13, 0.6], hy: [13, 0.55], tilt: [12, 0.52], tail: [8.5, 0.3], spread: [16, 0.78], lift: [30, 0.62], bend: [20, 0.5], puff: [9, 0.8],
    lid: [24, 1], look: [17, 0.85], gaze: [15, 0.9], beak: [20, 0.6], shake: [70, 0.9], smile: [40, 1], brow: [16, 0.7], air: [24, 1], zzz: [9, 1], ask: [15, 0.5], book: [12, 0.7] };
  const sin = Math.sin, cos = Math.cos, PI = Math.PI;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const fade = (pt, d) => { const u = clamp(1 - pt / d, 0, 1); return u * u * (3 - 2 * u); };           // 1 → 0, soft at both ends
  const rise = (pt, a, b) => { const u = clamp((pt - a) / (b - a), 0, 1); return u * u * (3 - 2 * u); }; // 0 → 1 between a and b
  /* a wing beat: the push down is quicker than the lift, and he bobs against it */
  const beatOf = (f) => sin(f + 0.45 * sin(f));
  const belly = (t, o) => Object.assign({ flat: 1, drop: 7, hx: 1.5, hy: 3.5 + sin(t * 1.6 - 0.7) * 0.9, puff: sin(t * 1.6), tail: -0.1 + sin(t * 0.8) * 0.05, lid: 0.12 }, o);
  const PHASES = {
    rest:   { label: 'Resting on his belly', f: (pt, t, x) => belly(t, { tilt: (x.look || 0) * 0.07 }) },
    doze:   { label: 'Dozing', pep: 0.4, f: (pt, t) => belly(t * 0.65, { hx: -3, hy: 10 + sin(t * 1.05 - 0.7) * 1.4, tilt: 0.36, lid: 1, tail: -0.2, zzz: 1 }) },
    /* Left to himself he comes round slowly: one look, not yet; then the breath in, the big stretch with a yawn at the top of it,
       everything let go at once, a shake to put his feathers straight, and he's back. */
    wake:   { label: 'Waking up', once: 3900, next: 'rest', f: (pt, t) => {
      if (pt < 0.95) { const peek = rise(pt, 0.1, 0.35) * (1 - rise(pt, 0.55, 0.85)); return belly(t * 0.65, { hx: -3 + peek, hy: 10 - 2.6 * peek, tilt: 0.36 - 0.1 * peek, lid: 1 - 0.5 * peek, tail: -0.2, look: peek > 0.4 ? 0.8 : 0 }); }  // one look… not yet
      if (pt < 1.3) return belly(t, { drop: 8.5, hx: 0.5, hy: 6.5, tilt: 0.2, lid: 0.62, tail: -0.32, puff: 0.6, spread: 0.45, lift: -0.55, beak: 0.25 });                 // gathers himself
      if (pt < 2.45) { const up = rise(pt, 1.3, 1.8), q = sin(pt * 62) * 0.55 * rise(pt, 1.85, 2.2);                                                                      // the stretch, trembling at the top
        return { flat: 0, drop: 5 - 8.5 * up, hx: -1.5 * up, hy: 3 - 9 * up, tilt: -0.5 * up, lean: -0.13 * up, puff: 1 + 1.1 * up, spread: 1, lift: -0.4 + 1.5 * up + q * 0.1, tail: 0.55 * up, beak: 3 * rise(pt, 1.42, 1.9), smile: pt > 1.42 ? 1 : 0, lid: 0.62, shake: q }; }
      if (pt < 2.85) return belly(t, { drop: 9, hx: 2.5, hy: 6.5, tilt: 0.24, lid: 0.6, puff: -0.9, tail: -0.25, spread: pt < 2.6 ? 0.6 : 0, lift: -0.45, beak: pt < 2.6 ? 0.5 : 0 });   // and lets go
      const e = fade(pt - 2.85, 0.75), on = e > 0.12; return belly(t, { hy: 1.5 + 2 * rise(pt, 3.5, 3.9), puff: 1.7 * e, shake: sin(pt * 40) * 1.8 * e, spread: on && pt < 3.4 ? 0.55 : 0, lift: -0.35 + sin(pt * 36) * 0.25, tail: 0.1 + sin(pt * 30) * 0.3 * e, lid: 0.45 * e }); } },
    /* Called while asleep, he's up before he's awake: everything stands on end, a shake of the head, and he's listening. */
    roused: { label: 'Woken by your call', once: 900, next: 'listen', pep: 1.2, f: (pt) => { if (pt < 0.3) return { drop: -1, hop: pt < 0.16 ? 5 : 0, hx: -1, hy: -8, tilt: -0.16, puff: 2.3, spread: 0.9, lift: 0.55, tail: 0.6, brow: 1, beak: 0.9, gaze: -0.2 };
      const e = fade(pt - 0.3, 0.55), a = (pt - 0.3) * 27; return { drop: 3 * e, hx: 2 + sin(a) * 3.4 * e, hy: 1, tilt: sin(a - 0.6) * 0.17 * e, puff: 0.6 + e, tail: 0.15 + sin(a) * 0.12 * e, lid: 0.6 * e, shake: sin(pt * 46) * 0.9 * e }; } },
    /* Being scratched: eyes shut, chest out, leaning into the hand and nodding along to his own tune; after a few seconds he melts.
       x.rub: -1…1, which way the hand is going; x.high: 1 when it's on his head, 0 on his back */
    bliss:  { label: 'Being scratched', f: (pt, t, x) => { const m = rise(pt, 2.5, 5.5), r = x.rub || 0, h = x.high || 0; return belly(t, { smile: 1, drop: 6.6 + m * 1.4 + r * 0.5, hx: 2.5 - h * 1.5 + sin(t * 2.6) * 1.1, hy: 0.5 - h * 2.5 + m * 2.5 + r * 1.3, tilt: -0.2 * h - 0.04 + sin(t * 2.6 - 0.5) * 0.13 + m * 0.08,
      lean: r * 0.03, puff: 1.5 - m * 0.4, shake: r * 0.7, tail: 0.28 + sin(t * 11) * (0.16 - m * 0.06), beak: 0.42 + sin(t * 5.2) * 0.3 }); } },
    sigh:   { label: 'That was nice', once: 1500, next: 'rest', f: (pt, t) => (pt < 0.85 ? belly(t, { smile: 1, hy: 2 + 3 * rise(pt, 0.15, 0.7), puff: 1.6 - 2.4 * rise(pt, 0.15, 0.7), tail: 0.05, tilt: 0.06 }) : belly(t, { hy: 1.5, lid: 0.25 * fade(pt - 0.85, 0.5), puff: 0.6, tail: 0.2 * fade(pt - 0.85, 0.6) })) },
    settle: { label: 'Settling down', once: 1150, next: 'rest', f: (pt, t) => { const down = rise(pt, 0.12, 0.6), w = sin(pt * 15) * fade(Math.max(0, pt - 0.35), 0.75); // a look down, a slow sink, then the shuffle of a hen on a nest
      return { flat: down > 0.6 ? 1 : 0, drop: 7 * down, hx: 1 + down, hy: 5 * sin(PI * clamp(pt / 0.7, 0, 1)) + 3.5 * down, tilt: 0.22 * sin(PI * clamp(pt / 0.7, 0, 1)), shake: pt > 0.35 ? w * 1.7 : 0, tail: 0.12 + w * 0.25, lid: 0.3 * down, spread: pt > 0.3 && pt < 0.75 ? 0.5 : 0, lift: -0.3 + w * 0.15 }; } },
    getup:  { label: 'Getting up', once: 720, next: 'listen', f: (pt) => (pt < 0.2 ? { flat: 1, drop: 9, hx: 2, hy: 6, lid: 0.3, tail: -0.25, tilt: 0.12, spread: 0.45, lift: 0.5 } // winds up…
      : { flat: 0, drop: -1.5 * fade(pt - 0.2, 0.4), hop: pt < 0.42 ? 5 : 0, hy: -4 * fade(pt - 0.2, 0.5), puff: 0.8, spread: pt < 0.5 ? 1 : 0, lift: -0.6 + pt, tail: 0.25, beak: 0.3 }) },  // …and up
    peer:   { label: 'Looking around', once: 3000, next: 'rest', f: (pt, t) => { const a = pt < 0.25 ? 0 : pt < 1.45 ? -1 : 1; return belly(t, { hy: 0.5 + (pt > 1.35 && pt < 1.6 ? 3 : 0), hx: 1 + a * 2, tilt: a * 0.14, look: pt < 0.12 ? 0 : pt < 1.3 ? -1 : 1, lid: 0 }); } }, // eyes first, then the head
    preen:  { label: 'Preening', once: 3200, next: 'rest', f: (pt, t) => { const on = rise(pt, 0.1, 0.55) * (1 - rise(pt, 2.4, 2.9)); return belly(t, { hx: 1.5 - 6 * on, hy: 3.5 + 4 * on, tilt: on * (1.0 + sin(pt * 13) * 0.08), lid: 0.12 + 0.6 * on, spread: on > 0.5 ? 0.45 : 0, lift: 0.1, tail: sin(pt * 5) * 0.08 }); } },
    ruffle: { label: 'Ruffling his feathers', once: 1300, next: 'rest', f: (pt, t) => { const wind = pt < 0.25, e = wind ? 0 : fade(pt - 0.25, 0.8); return belly(t, { puff: wind ? 1.6 : 1.6 * e, hy: wind ? 0 : 3, shake: sin(pt * 40) * 1.9 * e, spread: e > 0.2 ? 0.55 : 0, lift: -0.35 + sin(pt * 36) * 0.25, tail: 0.1 + sin(pt * 30) * 0.3 * e, lid: 0.7 * e }); } },
    perk:   { label: 'Perking up', once: 950, next: 'rest', f: (pt, t) => { const e = fade(pt, 0.9); return belly(t, { drop: 7 - 3 * e, hy: 3.5 - 7 * e, puff: e * 1.3, spread: e > 0.35 ? 0.8 : 0, lift: 0.7, tail: 0.4 * e, lid: 0 }); } },
    listen: { label: 'Listening', f: (pt, t, x) => ({ hx: 3.5, hy: -1.5 + sin(t * 1.9 - 0.6) * 0.6 + (x.nod || 0) * 4, tilt: -0.08 + sin(pt * 1.3) * 0.13 + (x.nod || 0) * 0.18, lean: 0.07, puff: sin(t * 1.9) * 0.7, tail: 0.14 + sin(t * 2.6) * 0.07, look: 0.5 }) },
    ready:  { label: 'Ready, waiting for your word', f: (pt, t, x) => ({ drop: 2.4 + sin(t * 2.2) * 0.7, lean: 0.12, hx: 5, hy: 1 + sin(t * 2.2 - 0.6) * 0.7 + (x.nod || 0) * 3, tilt: -0.04 + (x.nod || 0) * 0.14, tail: 0.24 + sin(t * 2.2 - 1.2) * 0.06, puff: 0.5, look: 0.6, spread: 0.0 }) },
    crouch: { label: 'Winding up', pep: 1.25, f: () => ({ drop: 8, hx: 4, hy: 6, lean: 0.2, spread: 1, lift: 0.95, tail: -0.3, gaze: -0.6, puff: -0.6 }) },
    leap:   { label: 'Taking off', pep: 1.5, f: (pt, t, x) => ({ drop: -3, hx: 3, hy: -5, lean: -0.12, spread: 1, lift: beatOf(x.flap || 0), tail: -0.25, gaze: -0.6, puff: 1, air: 1 }) },
    fly:    { label: 'Flying', f: (pt, t, x) => ({ hx: 2, hy: 1 + cos(x.flap || 0) * 1.2, spread: 1, lift: beatOf(x.flap || 0), tail: sin((x.flap || 0) - 1.4) * 0.12, air: 1 }) },
    flare:  { label: 'Coming in to land', pep: 1.2, f: (pt, t, x) => ({ drop: -3, lean: -0.34, hx: 1, hy: 2, spread: 1, lift: 0.55 + beatOf((x.flap || 0) * 1.4) * 0.35, tail: 0.45, gaze: 1.1, puff: 0.8 }) },
    land:   { label: 'Landing', once: 620, next: 'settle', pep: 1.35, f: (pt) => (pt < 0.13 ? { drop: 9, lean: 0.12, hx: 2, hy: 5, spread: 1, lift: 0.8, tail: 0.5, lid: 0.5, puff: -0.8 } : { drop: 0, hy: -1, spread: pt < 0.34 ? 0.8 : 0, lift: -0.1, tail: 0.05, puff: 0.5 }) },
    wait:   { label: 'Waiting for you to look', f: (pt, t) => ({ hy: sin(t * 1.5 - 0.7) * 0.7, puff: sin(t * 1.5) * 0.8 }) },
    offer:  { label: 'Offering the file', f: (pt, t) => { if (pt < 0.16) return { hx: -2, hy: 1, drop: 2, tilt: 0.1, tail: 0 }; const n = fade(pt - 0.16, 1.0); return { hx: 6, hy: -3 + sin(t * 1.9) * 0.5, lean: 0.11, tilt: -0.08 + sin((pt - 0.16) * 8) * 0.2 * n, tail: 0.18 + sin(t * 4.5) * 0.1, puff: 0.6 }; } },
    happy:  { label: 'You kept it', once: 1350, next: 'settle', f: (pt) => { if (pt < 0.14) return { drop: 7, hy: 4, spread: 0.8, lift: 0.8, smile: 1, tail: -0.2 }; const a = (pt - 0.14) * 7.4, up = Math.abs(sin(a)), e = 1 - rise(pt, 0.95, 1.3); // wind up, then three bounces
      return { hop: up * 9 * e, drop: (1 - up) * 5 * e, hy: -2 * up, tilt: sin(a) * 0.12, spread: e > 0.2 ? 1 : 0, lift: sin(a * 2 + 0.6) * 0.9, tail: 0.2 + sin(a * 2 - 1) * 0.3, smile: 1, beak: 0.6, puff: 0.6 }; } },
    okay:   { label: 'Turned down', once: 1250, next: 'settle', f: (pt) => (pt < 0.62 ? { drop: 2.5, hx: 2, hy: 7, tilt: 0.42, lid: 0.55, tail: -0.25, puff: -0.7, lean: 0.06 } : { drop: 1, hy: -1.5 * fade(pt - 0.62, 0.5), puff: 0.8, tail: 0.1 }) }, // a proper bow
    shrug:  { label: 'Nothing found', once: 2300, next: 'settle', f: (pt) => { if (pt < 0.15) return { drop: 4, hy: 3, spread: 0.6, lift: -0.4 }; const e = fade(pt - 0.15, 1.3); return { drop: -1, hx: sin(pt * 8.5) * 3.6 * e, tilt: sin(pt * 8.5 - 0.5) * 0.15 * e, hy: -2, spread: pt < 1.6 ? 1 : 0, lift: 0.5, brow: 1, ask: pt < 2 ? 1 : 0, puff: 0.7, tail: -0.1 }; } },
    read:   { label: 'Reading your folders', f: (pt, t) => { const u = (pt % 1.8) / 1.8, line = Math.floor(pt / 1.8) % 4, sweep = u < 0.82 ? -1 + 2 * rise(u, 0, 0.82) : 1 - 2 * rise(u, 0.82, 1); return belly(t, { hx: 3 + sweep * 0.8, hy: 2.5 + line * 0.7, tilt: 0.24 + line * 0.03 + sweep * 0.03, look: sweep, gaze: 1.3, book: 1, lid: 0.1 }); } },
    lay:    { label: 'Putting a find in the nest', once: 1250, next: 'rest', f: (pt, t) => (pt < 0.7 ? belly(t, { drop: 5.5, shake: sin(pt * 34) * 1.1 * rise(pt, 0.1, 0.3), tail: 0.4, lid: 0.6, hy: 2, puff: -0.8 }) : belly(t, { hy: 0, puff: 1.2, tail: 0.25 * sin(pt * 16), lid: 0 })) },
    drag:   { label: 'Being moved', f: (pt, t) => ({ drop: -3, hop: 5 + sin(t * 7) * 1.6, spread: 1, lift: beatOf(t * 19), hy: -4 + cos(t * 7), gaze: 1.3, beak: 0.6, tail: -0.35 + sin(t * 6) * 0.15, brow: 1 }) },
    oops:   { label: 'Undo: going back for the last one', once: 620, f: (pt) => (pt < 0.14 ? { hx: 4, hy: 3, tilt: 0.12, lid: 1 } : { drop: -1, hx: -5, hy: -5, tilt: -0.34, lean: -0.1, spread: pt < 0.42 ? 0.7 : 0, lift: 0.4, brow: 1, beak: 1, gaze: -0.5, tail: 0.3 }) } // a blink, then the double take
  };
  function target(phase, pt, t, x) { return Object.assign({}, REST, (PHASES[phase] || PHASES.rest).f(pt, t, x || {})); }
  /* Advance `rig` toward the phase's targets by dt seconds. The rig keeps each joint's velocity in rig.v. */
  function ease(rig, phase, pt, t, dt, x) {
    const to = target(phase, pt, t, x); if (!rig) { to.v = {}; for (const k in REST) to.v[k] = 0; return to; }
    const pep = (PHASES[phase] || PHASES.rest).pep || 1, n = Math.max(1, Math.ceil(dt * 160)), h = dt / n;
    for (let i = 0; i < n; i++) {
      // follow-through: the tail and wing tips are dragged by whatever the body and wings just did
      const pull = { tail: clamp(rig.v.drop * 0.007 - rig.v.hop * 0.006 - rig.v.lean * 0.16 - rig.v.hy * 0.002, -0.5, 0.5), bend: clamp(-rig.v.lift * 0.05, -1.1, 1.1) };
      for (const k in REST) { const [w0, z] = SPRING[k], w = w0 * pep; rig.v[k] += (w * w * (to[k] + (pull[k] || 0) - rig[k]) - 2 * z * w * rig.v[k]) * h; rig[k] += rig.v[k] * h; }
    }
    return rig;
  }
  /* how much is still moving, so the host can draw less often once he's settled */
  function energy(rig) { let e = 0; if (rig && rig.v) for (const k of ['drop', 'hop', 'hx', 'hy', 'tail', 'tilt', 'lift', 'shake', 'flat']) e += Math.abs(rig.v[k]) * (k === 'tail' || k === 'tilt' || k === 'lift' ? 12 : 1); return e; }

  /* A bird's eye. He blinks with the third eyelid: a pale, half-clear membrane that flicks sideways from the corner by the
     beak to the back of the eye and home again, with the pupil still showing through. The ordinary lid is for resting and
     sleeping, and it closes the way most birds' do: the lower one rises.
     o: { lid 0..1 lower lid, blink 0..1 membrane, px,py pupil, pr its size, dir: which side the beak is on } */
  function eye(ctx, x, y, rx, ry, o) {
    ctx.save(); ctx.translate(x, y);
    ellipse(ctx, 0, 0, rx, ry, C.eye, null);
    ctx.save(); ctx.beginPath(); ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2); ctx.clip();
    ellipse(ctx, o.px, o.py, o.pr, o.pr * 1.13, C.pupil, null);
    ellipse(ctx, o.px + 0.8, o.py - 1.2, 0.9, 0.9, '#fff', null);
    if (o.blink > 0.01) { // its leading edge is curved and a little brighter
      const e = o.dir * (rx - o.blink * rx * 2.15), far = o.dir * rx * 1.3, bow = -o.dir * rx * 0.45;
      path(ctx, [[far, -ry * 1.2], [e, -ry * 1.2], [e + bow, 0, e, ry * 1.2], [far, ry * 1.2]], true); ctx.fillStyle = C.membrane; ctx.fill();
      ctx.beginPath(); ctx.moveTo(e, -ry * 1.2); ctx.quadraticCurveTo(e + bow, 0, e, ry * 1.2); ctx.strokeStyle = C.membraneEdge; ctx.lineWidth = 1.1; ctx.stroke();
    }
    if (o.lid > 0.02) { const top = ry - Math.min(1, o.lid) * ry * 1.72; // rises, and stops just short of the top
      path(ctx, [[-rx * 1.2, ry * 1.3], [-rx * 1.2, top + ry * 0.35], [0, top - ry * 0.35, rx * 1.2, top + ry * 0.35], [rx * 1.2, ry * 1.3]], true); ctx.fillStyle = C.lid; ctx.fill();
      ctx.beginPath(); ctx.moveTo(-rx * 1.2, top + ry * 0.35); ctx.quadraticCurveTo(0, top - ry * 0.35, rx * 1.2, top + ry * 0.35); ctx.strokeStyle = C.line; ctx.lineWidth = o.lid > 0.6 ? 1.7 : 1.1; ctx.stroke(); }
    ctx.restore();
    ellipse(ctx, 0, 0, rx, ry, null, C.line, 1.7);
    ctx.restore();
  }

  const BEAK = [[14.5, -49], [23, -50.5, 28, -48], [38, -50, 40.5, -41.5], [42, -35, 37.5, -29.5], [35.5, -34.5, 31, -37], [22, -39.5, 14.5, -39]];
  /* p: { facing:+1|-1, rig (from ease) or pose (a phase name, for stills), pt, flap, carrying, blink:0..1, squash, lookDir:-1..1, t } */
  function drawBird(ctx, p) {
    const facing = p.facing || 1, squash = p.squash == null ? 1 : p.squash, t = p.t || 0;
    const r = p.rig || target(p.pose || 'rest', p.pt == null ? 0.18 : p.pt, t, { flap: p.flap });
    const hx = r.hx, hy = r.hy, out = r.spread > 0.35, air = r.air > 0.5, flat = clamp(r.flat, 0, 1), grow = 0.55 + 0.45 * Math.min(1, r.spread), v = r.v || {};
    // squash and stretch, keeping his volume: down as he compresses, long as he springs
    const sq = squash * (1 - clamp(r.drop, -3, 10) * 0.008 * (1 - flat * 0.4) + clamp((v.hop || 0) * 0.0014 - (v.drop || 0) * 0.0011, -0.13, 0.13));
    const look = Math.max(-1, Math.min(1, (p.lookDir || 0) + r.look));

    ctx.save();
    ctx.scale(facing * (2 - sq), sq);
    ctx.translate(r.shake, -r.hop);

    if (flat > 0.55) { /* tucked under him; his toes are drawn over the belly below */ }
    else if (air) { trailingLeg(ctx, -7, -9, true); trailingLeg(ctx, -2, -7); }
    else { foot(ctx, -7, r.hop * 0.4, true); foot(ctx, 3, r.hop * 0.4); }

    ctx.translate(0, r.drop); ctx.translate(0, -8); ctx.rotate(r.lean); { const b = 1 + r.puff * 0.016; ctx.scale(b * (1 + flat * 0.05), b * (1 - flat * 0.03)); } ctx.translate(0, 8);
    if (out) { ctx.save(); ctx.translate(-4, -27); ctx.scale(grow, grow); wing(ctx, 0, 0, r.lift, true, r.bend); ctx.restore(); }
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
    ctx.save(); ctx.translate(-2, -23); if (out) ctx.scale(grow, grow); wing(ctx, 0, 0, out ? r.lift : null, false, r.bend); ctx.restore();
    if (flat > 0.55) for (const x of [3, 11]) ellipse(ctx, x, -7.4, 4.4, 2.6, C.yellow, C.line, 1.8);

    ctx.save(); headTurn();
    // the file hangs from the beak, behind its tip, and stays upright however he holds his head
    if (p.carrying) { const sway = air ? 0.45 + sin((p.flap || 0) * 0.5) * 0.1 : sin(t * 1.9) * 0.03; drawHeld(ctx, 33, -33.5, sway - r.tilt - r.lean, p.carrying); }
    // beak: long, deep, with the bulb and hook at the tip
    const o = r.beak * 4;
    const yawn = clamp(r.beak - 1, 0, 2); // past an ordinary call the jaw swings from its hinge, and a yawn is the only time you see in
    ctx.save(); ctx.translate(15.5, -41); ctx.rotate(yawn * 0.21); ctx.translate(-15.5, 41);
    if (yawn > 0.1) { const up = (x0, y0) => { const a = -yawn * 0.21, dx = x0 - 15.5, dy = y0 + 41; return [15.5 + dx * cos(a) - dy * sin(a), -41 + dx * sin(a) + dy * cos(a)]; }; // the roof of his mouth stays with the upper beak
      path(ctx, [[15.5, -41], up(24, -41), up(35, -37), [30, -35.5 + o], [23, -34 + o, 15.5, -39]], true); ctx.fillStyle = C.gape; ctx.fill(); ctx.save(); ctx.clip(); ellipse(ctx, 25, -39.6 + o * 0.45, 6.2, 2.6, C.tongue, null, 0, Math.atan2(7.5 + o, 16)); ctx.restore(); }
    shape(ctx, [[15, -40], [24, -33.5 + o, 32, -34.5 + o], [27, -40 + o * 0.4, 16, -42]], C.yellowDark, 1.8);
    ctx.restore();
    path(ctx, BEAK, true); ctx.fillStyle = C.yellow; ctx.fill();
    ctx.save(); path(ctx, BEAK, true); ctx.clip(); ellipse(ctx, 40, -37, 6.5, 12, C.red, null, 0, 0.15); ctx.restore();
    path(ctx, BEAK, true); ctx.strokeStyle = C.line; ctx.lineWidth = 2.1; ctx.lineJoin = 'round'; ctx.stroke();
    path(ctx, [[18.5, -46.4], [23, -47.2, 27, -45.6]]); ctx.strokeStyle = C.yellowLight; ctx.lineWidth = 2; ctx.lineCap = 'round'; ctx.stroke();
    ellipse(ctx, 25.5, -42.6, 1.5, 0.9, C.mouth, null, 0, 0.3);
    // eye
    const ex = 10.5, ey = -47;
    ctx.strokeStyle = C.line; ctx.lineCap = 'round';
    if (r.smile > 0.5) { ctx.lineWidth = 2.2; ctx.beginPath(); ctx.arc(ex, ey + 1.5, 3.6, Math.PI * 1.08, Math.PI * 1.92); ctx.stroke(); }
    else {
      eye(ctx, ex, ey, 4.4, 4.8, { lid: r.lid, blink: p.blink || 0, px: 0.8 + look * 1.4, py: r.gaze, pr: 2.4, dir: 1 });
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
     p: { away:bool, flap:phase, carrying, blink, squeeze:0..1 (how edge-on he is mid-turn; 1 = full view),
          bank: roll into the turn, brake:0..1 wings held wide to slow down, t } */
  function drawBirdDepth(ctx, p) {
    const f = p.flap || 0, brake = p.brake || 0, flap = beatOf(f) * (1 - brake * 0.65) + brake * 0.35, down = Math.cos(f) * (1 - brake * 0.6), bob = Math.sin(f - 0.9);
    ctx.save(); ctx.translate(0, -26); ctx.rotate(p.bank || 0); ctx.translate(0, 26);
    ctx.scale((p.squeeze == null ? 1 : p.squeeze) * (1 - bob * 0.025), 1 + bob * 0.03);   // he stretches on the push, gathers on the lift
    ctx.translate(0, -bob * 2.4);                           // each beat lifts him, a moment after the wings
    const side = (dir) => { ctx.save(); ctx.scale(dir, 1); ctx.translate(-13, -27); ctx.scale(1 + brake * 0.12, 1 + brake * 0.12); wing(ctx, 0, 0, flap * 0.95 + 0.12, false, -down * 0.75); ctx.restore(); };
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
    // head, a beat behind the body
    ctx.translate(-(p.bank || 0) * 5, Math.sin(f - 1.8) * 1.1);
    ellipse(ctx, 0, -44, 11.5, 11.5, C.blue, C.line, 2.2);
    if (p.away) { ctx.save(); ctx.translate(0, -16); ctx.rotate(Math.sin((p.flap || 0) * 0.5) * 0.07); tailFan(ctx); ctx.restore(); }
    else {
      ctx.save(); ctx.beginPath(); ctx.ellipse(0, -44, 10.4, 10.4, 0, 0, Math.PI * 2); ctx.clip(); ellipse(ctx, 0, -40, 9.5, 9, C.face, null); ctx.restore();
      if (p.carrying) drawHeld(ctx, 0, -30, Math.sin((p.flap || 0) * 0.5) * 0.09, p.carrying);
      for (const d of [-1, 1]) eye(ctx, d * 6.4, -47, 3.9, 4.4, { lid: 0, blink: p.blink || 0, px: -d * 0.8, py: 0.6, pr: 2.1, dir: -d });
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
  /* The nest under the perch: one egg for each file in it, five at most. Origin = nest rim, centre. */
  function drawNest(ctx, colors, wobble, grow) {
    const count = Math.min(5, colors.length), xs = [[0], [-6, 6], [-10, 0, 10], [-12.5, -4.2, 4.2, 12.5], [-13.5, -7, 0, 7, 13.5]][count - 1] || [];
    const back = (i) => count > 3 && i % 2 === 1; // from four up, every other egg sits behind
    const egg = (x, i) => { ctx.save(); ctx.translate(x, back(i) ? -3.6 : -1); ctx.rotate(x * 0.02 + (wobble || 0) * (i % 2 ? 1 : -1)); if (i === 0 && grow != null) { ctx.translate(0, -9 * (1 - grow)); ctx.scale(0.4 + 0.6 * grow, 0.4 + 0.6 * grow); } ellipse(ctx, 0, -4, 5.6, 7.4, colors[i], C.line, 1.7); ellipse(ctx, -1.6, -7, 1.3, 1.9, 'rgba(255,255,255,0.65)', null); ctx.restore(); };
    xs.forEach((x, i) => { if (back(i)) egg(x, i); }); xs.forEach((x, i) => { if (!back(i)) egg(x, i); });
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
  /* The hand your pointer turns into while you scratch him. Origin = the fingertips, so it sits where the pointer was.
     curl -1…1 bends the fingers with the stroke; grow 0…1 is it forming; high 0…1 brings it
     in from behind, so a scratch on the head doesn't cover his face. */
  function drawHand(ctx, x, y, curl, grow, high) {
    ctx.save(); ctx.translate(x, y); ctx.scale(grow * 0.74, grow * 0.74); ctx.rotate(-0.12 - (high || 0) * 1.15 + curl * 0.1); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const tips = [[-5.5, 3.5], [-1.2, 0.2], [4, -0.6], [9, 1.2]], base = [[3, 13.5], [6.4, 11.5], [10, 11.5], [13.4, 13]];
    const finger = (i) => { const [a, b] = tips[i], [c, d] = base[i], k = curl * (1.6 + (i % 2) * 0.7); ctx.beginPath(); ctx.moveTo(c, d); ctx.quadraticCurveTo((a + c) / 2 + 2.2, (b + d) / 2 - 3.5 + k * 0.6, a, b + k + 1.5); };
    const palm = () => path(ctx, [[1.5, 15], [2, 10.5, 8, 10], [15.5, 10, 16, 15.5], [16.5, 22, 11, 23.5], [3.5, 24, 1.5, 15]], true), thumb = () => { ctx.beginPath(); ctx.moveTo(4.5, 19); ctx.quadraticCurveTo(-1, 18.5, -2.6, 14 + curl); };
    ctx.save(); ctx.shadowColor = 'rgba(10,20,45,0.3)'; ctx.shadowBlur = 4; ctx.shadowOffsetY = 1.5; ctx.strokeStyle = C.line; ctx.lineWidth = 7.6; for (let i = 0; i < 4; i++) { finger(i); ctx.stroke(); } thumb(); ctx.stroke(); palm(); ctx.lineWidth = 3.4; ctx.stroke(); ctx.restore();
    ctx.strokeStyle = C.white; ctx.lineWidth = 4.4; thumb(); ctx.stroke(); palm(); ctx.fillStyle = C.white; ctx.fill();
    for (let i = 3; i >= 0; i--) { ctx.strokeStyle = C.line; ctx.lineWidth = 6.4; finger(i); ctx.stroke(); ctx.strokeStyle = C.white; ctx.lineWidth = 4.4; finger(i); ctx.stroke(); }
    ctx.beginPath(); ctx.ellipse(9, 16, 5.6, 4.6, 0, 0, Math.PI * 2); ctx.fillStyle = C.white; ctx.fill();          // the back of the hand runs into the fingers
    shape(ctx, [[3.4, 22], [9.5, 20.4, 15.4, 21.2], [17, 23, 15.8, 25.6], [9.6, 27.6, 4, 26.6], [2.2, 24.4, 3.4, 22]], C.blueLight, 1.7);  // cuff
    ctx.restore();
  }
  /* a note on its way out of his beak. kind 0 a quaver, 1 a beamed pair, 2 a semiquaver */
  function drawNote(ctx, n) {
    ctx.save(); ctx.translate(n.x, n.y); ctx.rotate(n.rot || 0); ctx.scale(n.size, n.size); ctx.globalAlpha = Math.max(0, Math.min(1, n.alpha)); ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const col = C[n.color] || C.blue, heads = n.kind === 1 ? [-5, 4.5] : [-1.5], stems = () => { ctx.beginPath(); for (const h of heads) { ctx.moveTo(h + 3, -0.6); ctx.lineTo(h + 3, -12); } if (n.kind === 1) { ctx.moveTo(-2, -12); ctx.lineTo(7.5, -12); ctx.moveTo(-2, -10.6); ctx.lineTo(7.5, -10.6); } else { ctx.moveTo(1.5, -12); ctx.quadraticCurveTo(2.6, -8.6, 6, -7.2); if (n.kind === 2) { ctx.moveTo(1.5, -8.4); ctx.quadraticCurveTo(2.6, -5.2, 6, -3.8); } } };
    const blobs = (g) => { for (const h of heads) { ctx.beginPath(); ctx.ellipse(h, 0, 3.7 + g, 2.9 + g, -0.35, 0, Math.PI * 2); ctx.fill(); } };
    ctx.strokeStyle = ctx.fillStyle = C.line; ctx.lineWidth = 4.9; stems(); ctx.stroke(); blobs(1.6); ctx.strokeStyle = ctx.fillStyle = col; ctx.lineWidth = 2; stems(); ctx.stroke(); blobs(0);
    ctx.restore();
  }
  function drawPuff(ctx, x, y, r, alpha) { ctx.save(); ctx.globalAlpha = Math.max(0, alpha); ellipse(ctx, x, y, r, r * 0.8, 'rgba(235,240,250,0.9)', null); ctx.restore(); }

  return { PHASES, target, ease, energy, drawBird, drawBirdDepth, drawPerch, drawNest, drawPaper, drawFeather, drawGlint, drawPuff, drawHand, drawNote, colors: C };
});
