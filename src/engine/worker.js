'use strict';
/* Entry point of the background engine process (Electron utilityProcess).
   Protocol: parent sends {id, cmd, args}; we reply {id, ok, result|error}. Unsolicited: {event, data}. */
const { Engine } = require('./engine');
const fs = require('fs');

const port = process.parentPort;
let engine = null;
const send = (m) => { try { port.postMessage(m); } catch (e) {} };
const trouble = (what, e) => send({ event: 'trouble', data: { what, message: (e && (e.stack || e.message)) || String(e) } });
const log = (...a) => send({ event: 'log', data: a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ') });

const handlers = {
  async init(a) {
    const wake = () => {
      engine = new Engine(Object.assign({}, a, { log, onReading: (p) => send({ event: 'reading', data: p }) }));
      engine.on('progress', (p) => send({ event: 'progress', data: p }));
      const st = engine.init(); if (a.check) { const r = engine.db.prepare('PRAGMA quick_check(1)').get(); if (r && r.quick_check !== 'ok') throw new Error('database disk image is malformed'); } return st;
    };
    let st; try { st = wake(); } catch (e) { // a damaged index can't be repaired, only read again
      if (!/malformed|corrupt|not a database/i.test(e.message)) throw e;
      try { engine.close(); } catch (e2) {} for (const x of ['', '-wal', '-shm']) fs.rmSync(a.dbFile + x, { force: true });
      trouble('His index was damaged, so he started a new one', e); st = wake();
    }
    engine.watch();
    engine.scan().catch((e) => log('scan failed', e.message));
    return st;
  },
  async search(a) { return engine.search(a); },
  async resolveFile(a) { const p = engine.resolveFile(a); return p && engine.isNever(p) ? { never: true } : p; },
  async opened(a) { (a.items || [a]).forEach((o) => engine.opened(o.path, o.ts, o.src)); return true; },
  async outcome(a) { return engine.outcome(a.id, a.outcome); },
  async withdraw(a) { return engine.withdraw(a.id); },
  async gather(a) { return engine.gather(a); },
  async heard(a) { return engine.heard(a.text); },
  async forget() { return engine.forget(); },
  async stats() { return Object.assign(engine.stats(), { summary: engine.summary() }); },
  async rescan(a) { engine.scan({ full: !!(a && a.full) }); return true; },
  async setFolders(a) { const r = engine.setFolders(a); engine.scan(); return r; },
  async folders() { return engine.folders(); },
  async diagnose(a) { return engine.diagnose(a); },
  async preview(a) { return engine.preview(a); },
  async setTrace(a) { engine.traceFile = a.file || null; return true; },
  async setSemantic(a) { engine.semantic = !!a.on; if (a.on) engine.embedder.load().then((ok) => ok && engine._embedLoop()); return true; },
  async history(a) { return engine.history(a && a.limit); },
  async shutdown() { engine && engine.close(); setTimeout(() => process.exit(0), 50); return true; }
};

port.on('message', async (e) => {
  const msg = e.data || {};
  const h = handlers[msg.cmd];
  if (!h) return send({ id: msg.id, ok: false, error: 'unknown command ' + msg.cmd });
  try { send({ id: msg.id, ok: true, result: await h(msg.args || {}) }); }
  catch (err) { log('command failed', msg.cmd, err.stack || err.message); trouble('His search had a problem (' + msg.cmd + ')', err); send({ id: msg.id, ok: false, error: err.message }); }
});
process.on('uncaughtException', (e) => { log('engine uncaught', e.stack || e.message); trouble('His search had a problem', e); });
process.on('unhandledRejection', (e) => { log('engine unhandled', (e && e.stack) || String(e)); trouble('His search had a problem', e); });
