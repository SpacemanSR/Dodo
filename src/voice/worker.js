'use strict';
/* Dodo's ears: turns what you said while holding the key into words, on this computer. Runs in its own process, started
   the first time you talk and closed after a few quiet minutes, so Talk costs no memory when you aren't using it.
   Sound arrives as numbers in memory, is read once and dropped. Nothing here writes a file or touches a network. */
const path = require('path');
const port = process.parentPort; let recognizer = null;
function load(dir) {
  if (recognizer) return recognizer;
  const sherpa = require('sherpa-onnx');
  recognizer = sherpa.createOfflineRecognizer({ modelConfig: { moonshine: { encoder: path.join(dir, 'encoder_model.ort'), mergedDecoder: path.join(dir, 'decoder_model_merged.ort') }, tokens: path.join(dir, 'tokens.txt'), numThreads: 1, debug: 0, provider: 'cpu' } });
  return recognizer;
}
/* cut the silence off both ends (the model invents words in long silences) and level the volume */
function tidy(x, rate) {
  const win = Math.round(rate * 0.02); let peak = 0; const e = [];
  for (let i = 0; i + win <= x.length; i += win) { let s = 0; for (let j = i; j < i + win; j++) s += x[j] * x[j]; const r = Math.sqrt(s / win); e.push(r); if (r > peak) peak = r; }
  if (peak < 0.004) return null; // nobody said anything
  const loud = Math.max(0.003, peak * 0.08); let a = e.findIndex((r) => r > loud), b = e.length - 1; while (b > a && e[b] <= loud) b--;
  const pad = Math.round(rate * 0.2), from = Math.max(0, a * win - pad), to = Math.min(x.length, (b + 1) * win + pad); if (to - from < rate * 0.25) return null;
  let top = 0; for (let i = from; i < to; i++) top = Math.max(top, Math.abs(x[i])); const gain = Math.min(8, 0.8 / top), out = new Float32Array(to - from);
  for (let i = from; i < to; i++) out[i - from] = x[i] * gain; return out;
}
function hear({ dir, samples, rate }) {
  const x = tidy(samples, rate); if (!x) return '';
  const r = load(dir), s = r.createStream(); try { s.acceptWaveform(rate, x); r.decode(s); return String(r.getResult(s).text || '').trim(); } finally { s.free(); }
}
module.exports = { hear, tidy };
if (port) port.on('message', (e) => { const m = e.data || {}; try { if (m.cmd === 'load') { load(m.dir); port.postMessage({ id: m.id, ok: true }); } else port.postMessage({ id: m.id, ok: true, text: hear(m) }); } catch (err) { port.postMessage({ id: m.id, ok: false, error: err.message }); } });
