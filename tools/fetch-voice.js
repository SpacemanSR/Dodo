'use strict';
/* Fetch the speech model for Talk (Moonshine tiny, English, MIT license) into ./voice, checked against voice.lock.json.
     node tools/fetch-voice.js
   It ships inside the app, so switching Talk on needs no download and no network. */
const fs = require('fs'), path = require('path'), crypto = require('crypto');
const ROOT = path.join(__dirname, '..'), OUT = path.join(ROOT, 'voice'), LOCK = JSON.parse(fs.readFileSync(path.join(ROOT, 'voice.lock.json'), 'utf8'));
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

function untar(buf, wanted) { // plain ustar: 512-byte headers, contents padded to 512
  const out = {}; let o = 0;
  while (o + 512 <= buf.length) {
    const name = buf.toString('utf8', o, o + 100).replace(/\0.*$/s, ''); if (!name) break;
    const size = parseInt(buf.toString('ascii', o + 124, o + 136).replace(/\0/g, '').trim() || '0', 8), base = path.posix.basename(name);
    if (wanted.includes(base)) out[base] = buf.subarray(o + 512, o + 512 + size);
    o += 512 + Math.ceil(size / 512) * 512;
  }
  return out;
}
(async () => {
  const names = Object.keys(LOCK.files), good = (n) => { try { return sha256(fs.readFileSync(path.join(OUT, n))) === LOCK.files[n]; } catch (e) { return false; } };
  if (names.every(good)) { console.log('fetch-voice: already here, hashes match'); return; }
  let buf = null;
  for (let i = 1; !buf; i++) { try { const r = await fetch(LOCK.url, { redirect: 'follow' }); if (!r.ok) throw new Error('HTTP ' + r.status); buf = Buffer.from(await r.arrayBuffer()); } catch (e) { if (i === 3) throw e; await new Promise((s) => setTimeout(s, 2000 * i)); } }
  if (sha256(buf) !== LOCK.sha256) throw new Error('the archive is not the pinned one');
  const tar = await new Promise((res, rej) => { const bz = require('unbzip2-stream')(), parts = []; bz.on('data', (d) => parts.push(d)); bz.on('end', () => res(Buffer.concat(parts))); bz.on('error', rej); bz.end(buf); });
  const files = untar(tar, names); fs.mkdirSync(OUT, { recursive: true });
  for (const n of names) { if (!files[n] || sha256(files[n]) !== LOCK.files[n]) throw new Error(n + ' does not match voice.lock.json'); fs.writeFileSync(path.join(OUT, n), files[n]); }
  console.log('fetch-voice: ' + names.join(', ') + ' verified');
})().catch((e) => { console.error('fetch-voice: ' + e.message); process.exit(1); });
