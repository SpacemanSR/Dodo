'use strict';
/* Does he hear what was said? Three recorded requests go through the same code Talk uses: speech to words
   (src/voice/worker.js), then names matched against the files (engine.heard).
     node tools/test-voice.js [fixtures] [model] */
const path = require('path'), fs = require('fs'), os = require('os'), dns = require('dns'), net = require('net');
const ROOT = path.join(__dirname, '..'), { hear } = require('../src/voice/worker'), { Engine } = require('../src/engine/engine');
function wav(f) { const b = fs.readFileSync(f); let o = 12, rate = 0; for (;;) { const id = b.toString('ascii', o, o + 4), n = b.readUInt32LE(o + 4); if (id === 'fmt ') rate = b.readUInt32LE(o + 12); if (id === 'data') { const x = new Float32Array(n / 2); for (let i = 0; i < x.length; i++) x[i] = b.readInt16LE(o + 8 + i * 2) / 32768; return { x, rate }; } o += 8 + n + (n & 1); } }
let failed = 0; const ok = (c, m) => { console.log((c ? '  PASS ' : '  FAIL ') + m); if (!c) failed++; };
(async () => {
  let online = 0; const c0 = net.Socket.prototype.connect; net.Socket.prototype.connect = function (...a) { online++; return c0.apply(this, a); }; const l0 = dns.lookup; dns.lookup = (...a) => { online++; return l0(...a); };
  const work = fs.mkdtempSync(path.join(os.tmpdir(), 'dodo-voice-')), fx = process.argv[2] || path.join(ROOT, 'tests', 'fixtures');
  const e = new Engine({ dbFile: path.join(work, 'gofer.db'), modelDir: process.argv[3] || path.join(ROOT, 'model'), semantic: false, roots: [path.join(fx, 'Documents'), path.join(fx, 'Desktop')], traceFile: null, log: () => {} }); e.init(); await e.scan();
  const dir = path.join(ROOT, 'voice'), before = fs.readdirSync(dir).join();
  for (const [f, want] of [['market-budget', 'market budget'], ['riverfest-stuff', 'bring me the riverfest stuff'], ['bring-it-back', 'bring it back']]) {
    const { x, rate } = wav(path.join(ROOT, 'tests', 'voice', f + '.wav')), t = Date.now(), raw = hear({ dir, samples: x, rate }), got = e.heard(raw).text;
    ok(got === want, f + ': heard "' + raw + '" → "' + got + '" in ' + (Date.now() - t) + ' ms');
  }
  ok(hear({ dir, samples: new Float32Array(32000), rate: 16000 }) === '', 'silence is nothing, not an invented request');
  const hiss = new Float32Array(32000).map(() => (Math.random() - 0.5) * 0.004); ok(hear({ dir, samples: hiss, rate: 16000 }) === '', 'neither is a quiet room');
  ok(online === 0 && fs.readdirSync(dir).join() === before, 'no network, and nothing written down');
  e.close(); fs.rmSync(work, { recursive: true, force: true });
  console.log(failed ? '\n' + failed + ' FAILED' : '\nALL TALK CHECKS PASSED'); process.exit(failed ? 1 : 0);
})().catch((err) => { console.error(err); process.exit(1); });
