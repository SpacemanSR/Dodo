'use strict';
/* Draw every icon from the same code that draws Dodo on screen, so they can't drift apart.
     node tools/make-icons.js      writes assets/ and buildres/ */
const fs = require('fs'), path = require('path');
const { createCanvas } = require('@napi-rs/canvas');
const CR = require('../src/renderer/creature.js');
const ROOT = path.join(__dirname, '..');

/* tile: white rounded square behind him. zoom/ox/oy frame the drawing (bird units, origin between his feet). */
function icon(w, h, o) {
  const cv = createCanvas(w, h), x = cv.getContext('2d'), s = Math.min(w, h);
  if (o.tile) { const m = s * 0.03; x.beginPath(); x.roundRect((w - s) / 2 + m, (h - s) / 2 + m, s - 2 * m, s - 2 * m, s * 0.22); x.fillStyle = '#FFFFFF'; x.fill(); x.lineWidth = s * 0.012; x.strokeStyle = 'rgba(23,35,63,0.18)'; x.stroke(); }
  x.translate(w / 2, h / 2); x.scale(s / o.span, s / o.span); x.translate(-o.cx, -o.cy);
  CR.drawBird(x, { facing: 1, pose: o.pose || 'idle', t: 0 });
  return cv.toBuffer('image/png');
}
const whole = { tile: true, span: 92, cx: 6, cy: -28 };        // the whole bird
const head = { tile: false, span: 52, cx: 17, cy: -39 };       // small sizes: just the face, where the beak still reads
const small = { tile: true, span: 62, cx: 17, cy: -39 };

function ico(sizes) {
  const imgs = sizes.map((n) => ({ n, buf: icon(n, n, n <= 32 ? head : whole) }));
  const dir = Buffer.alloc(6 + 16 * imgs.length); dir.writeUInt16LE(1, 2); dir.writeUInt16LE(imgs.length, 4);
  let off = dir.length;
  imgs.forEach(({ n, buf }, i) => { const p = 6 + 16 * i; dir[p] = n % 256; dir[p + 1] = n % 256; dir.writeUInt16LE(1, p + 4); dir.writeUInt16LE(32, p + 6); dir.writeUInt32LE(buf.length, p + 8); dir.writeUInt32LE(off, p + 12); off += buf.length; });
  return Buffer.concat([dir, ...imgs.map((x) => x.buf)]);
}
const out = (f, buf) => { fs.writeFileSync(path.join(ROOT, f), buf); console.log('  ' + f + '  ' + buf.length + ' bytes'); };
out('assets/icon-256.png', icon(256, 256, whole));
/* what you see under the pointer while you carry a file out of his beak */
function sheet(w, h) { const cv = createCanvas(w, h), x = cv.getContext('2d'); CR.drawPaper(x, w / 2, h * 0.14, 0.05, h / 32); return cv.toBuffer('image/png'); }
out('assets/carry.png', sheet(36, 44)); out('assets/carry@2x.png', sheet(72, 88));
out('assets/tray.png', icon(16, 16, head)); out('assets/tray@2x.png', icon(32, 32, head));
out('buildres/icon.png', icon(512, 512, whole));
out('buildres/icon.ico', ico([16, 24, 32, 48, 64, 128, 256]));
out('buildres/appx/StoreLogo.png', icon(50, 50, small)); out('buildres/appx/Square44x44Logo.png', icon(44, 44, small));
out('buildres/appx/Square150x150Logo.png', icon(150, 150, whole)); out('buildres/appx/Wide310x150Logo.png', icon(310, 150, whole));
