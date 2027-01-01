'use strict';
/* Dodo — main process. Owns the overlay window, tray, context sensors and the human-readable log.
   All indexing, search, embeddings and learning live in the engine process (engine/worker.js). */
const { app, BrowserWindow, screen, ipcMain, Tray, Menu, clipboard, shell, dialog, nativeImage, nativeTheme, utilityProcess, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');

const { Settings } = require('./settings');
const { Log } = require('./log');
const { Context } = require('./context');
const { Health } = require('./health');
const { under } = require('./paths');
const Keys = require('./keys');

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.setAppUserModelId('com.mrinteractive.dodo');
if (process.env.GOFER_USERDATA) app.setPath('userData', process.env.GOFER_USERDATA); // isolated runs (tests, CI)
const IS_STORE = !!process.windowsStore;   // Microsoft Store build: the Store handles updates and start-up
let update = { state: 'idle', version: null };
app.commandLine.appendSwitch('disable-renderer-backgrounding');

let win = null, tray = null;
let settings, log, context, engine, health;
let interactive = false, rendererMode = 'idle';
let engineStats = { count: 0, ready: false, scanning: false, chunks: 0, embeddedChunks: 0, semantic: 'loading', ranker: {}, summary: { total: 0, kept: 0, rate: 0 } };
let current = { title: '', path: null };        // the file the foreground window is showing, when we can tell
let pendingAuto = null, lastAutoKey = '', lastAutoAt = 0, autoBusy = false;
let lastRequest = null;                          // the last thing you asked for (for "he missed one")
const proposalPaths = new Map();                 // proposal id -> path (renderer only hands back the id)

const userFile = (name) => path.join(app.getPath('userData'), name);

/* The model ships inside the app (verified at build time against model.lock.json). Dev runs fall back to a downloaded copy. */
function modelDir() {
  if (process.env.GOFER_MODEL_DIR) return process.env.GOFER_MODEL_DIR;
  const bundled = path.join(__dirname, '..', 'model');
  if (fs.existsSync(path.join(bundled, 'model_quantized.onnx'))) return bundled;
  return userFile(path.join('models', 'all-MiniLM-L6-v2'));
}

/* Updates for direct-download installs: GitHub Releases, downloaded quietly, installed when you quit or click Restart. */
function setupUpdates() {
  if (!app.isPackaged || IS_STORE || process.platform !== 'win32' || process.env.GOFER_SMOKE) return;
  let autoUpdater;
  try { ({ autoUpdater } = require('electron-updater')); } catch (e) { log.debug('updater unavailable', e.message); return; }
  autoUpdater.autoDownload = true; autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.logger = { info: (m) => log.debug('[update]', String(m)), warn: (m) => log.debug('[update]', String(m)), error: (m) => log.debug('[update] error', String(m)), debug: () => {} };
  autoUpdater.on('update-available', (i) => { update = { state: 'downloading', version: i.version }; });
  autoUpdater.on('update-downloaded', (i) => { update = { state: 'ready', version: i.version }; showStatus('Update ' + i.version + ' is ready. Right-click me to restart.'); });
  autoUpdater.on('error', (e) => { update = { state: 'idle', version: null }; log.debug('[update] failed', e.message); });
  const check = () => autoUpdater.checkForUpdates().catch((e) => log.debug('[update] check failed', e.message));
  setTimeout(check, 60 * 1000); setInterval(check, 6 * 3600 * 1000);
  setupUpdates.install = () => autoUpdater.quitAndInstall(false, true);
}
/* act: a button on the end of it: { label, do }, where `do` is something the panel can also ask for (panelDo) */
function showStatus(text, act, ms) { send('status', { text, act, ms }); }

// ---------- engine process (RPC) ----------
class EngineClient {
  constructor() { this.seq = 0; this.pending = new Map(); this.child = null; this.falls = []; this.back = null; this.reading = null; }
  /* args is a function, asked again at every start: a restart must use the folders you allow now, not the ones from this morning */
  start(args) {
    this.args = args; this.reading = null;
    this.child = utilityProcess.fork(path.join(__dirname, 'engine', 'worker.js'), [], { serviceName: 'Dodo Engine', stdio: 'pipe' });
    this.child.stdout && this.child.stdout.on('data', (d) => log.debug('[engine:stdout]', d.toString().trim()));
    this.child.stderr && this.child.stderr.on('data', (d) => { const s = d.toString().trim(); if (s && !/ExperimentalWarning|trace-warnings/.test(s)) log.debug('[engine:stderr]', s); });
    this.child.on('message', (m) => {
      if (m && m.event) {
        if (m.event === 'log') log.debug('[engine]', m.data);
        else if (m.event === 'reading') this.reading = m.data;
        else if (m.event === 'trouble') health.note(m.data.what, m.data.message);
        else if (m.event === 'progress') { engineStats = Object.assign(engineStats, m.data); send('index-progress', m.data); recount(m.data.note === 'done'); }
        return;
      }
      const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id);
      if (m.ok) p.resolve(m.result); else p.reject(new Error(m.error));
    });
    this.child.on('exit', (code) => {
      log.debug('engine exited', code);
      for (const p of this.pending.values()) p.reject(new Error('engine stopped')); this.pending.clear();
      this.child = null; if (app.isQuitting) return;
      // a file that brings him down twice would do so every time: from then on its name is enough
      const culprit = this.reading, twice = !!culprit && culprit === this.suspect; if (culprit) this.suspect = culprit; if (twice) settings.set('nameOnly', (settings.get('nameOnly') || []).concat(culprit).slice(-200));
      health.note('His search stopped and was started again', 'code ' + code + (culprit ? ', while reading one ' + (path.extname(culprit).slice(1).toUpperCase() || 'plain') + ' file' + (twice ? ' for the second time; he goes by its name from now on' : '') : ''));
      const now = Date.now(); this.falls = this.falls.filter((t) => now - t < 600000).concat(now);
      this.back = new Promise((r) => setTimeout(() => { if (app.isQuitting) return r(); this.start(this.args).then(heard).catch((e) => log.debug('engine init failed', e.message)); r(); }, this.falls.length > 5 ? 60000 : 1200)); // five falls in ten minutes: slow down, but never give up
    });
    return this.call('init', Object.assign({ check: this.falls.length > 0 || unclean }, args()));
  }
  async call(cmd, args, timeoutMs) {
    if (!this.child && this.back) await Promise.race([this.back, new Promise((r) => setTimeout(r, 12000))]); // he's on his way back up: wait for him
    if (!this.child) throw new Error('engine not running');
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { if (this.pending.delete(id)) reject(new Error('engine timeout: ' + cmd)); }, timeoutMs || 30000);
      this.pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
      this.child.postMessage({ id, cmd, args });
    });
  }
  /* for what you asked him to do: if his search falls over under the question, ask once more when it's back */
  async ask(cmd, args, timeoutMs) { try { return await this.call(cmd, args, timeoutMs); } catch (e) { if (!/engine (stopped|not running)/.test(e.message) || app.isQuitting) throw e; return this.call(cmd, args, timeoutMs); } }
}
const heard = (st) => { engineStats = Object.assign(engineStats, st); send('index-progress', st); };
let unclean = false; // the last run ended without closing properly

// ---------- overlay window ----------
function targetDisplay() {
  const all = screen.getAllDisplays(); const id = settings.get('displayId');
  return all.find((d) => d.id === id) || screen.getPrimaryDisplay();
}
function createOverlay() {
  const wa = targetDisplay().workArea;
  const w = win = new BrowserWindow({
    x: wa.x, y: wa.y, width: wa.width, height: wa.height,
    transparent: true, frame: false, alwaysOnTop: true, skipTaskbar: true, focusable: false,
    resizable: false, movable: false, minimizable: false, maximizable: false, fullscreenable: false,
    hasShadow: false, show: false, title: 'Dodo', backgroundColor: '#00000000',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, spellcheck: false }
  });
  // the only thing any of his pages may ever ask for is the microphone, and only his own window, with Talk on
  const ses = win.webContents.session, micOk = (wc, d) => settings.get('talk') && win && wc === win.webContents && !(d && (d.mediaType === 'video' || (d.mediaTypes || []).includes('video')));
  ses.setPermissionRequestHandler((wc, perm, cb, d) => cb(perm === 'media' && !!micOk(wc, d))); ses.setPermissionCheckHandler((wc, perm, _o, d) => perm === 'media' && !!micOk(wc, d));
  win.setMenu(null);
  win.setAlwaysOnTop(true, 'screen-saver', 1);
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.setIgnoreMouseEvents(true, { forward: !process.env.GOFER_NO_FORWARD });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  win.once('ready-to-show', () => { if (win !== w) return; if (!away.now) win.showInactive(); else send('gone', { on: true }); stayPrivate(); if (process.env.GOFER_DEBUG) win.webContents.openDevTools({ mode: 'detach' }); });
  win.on('closed', () => { if (win === w) win = null; });
  win.on('session-end', () => { app.isQuitting = true; tidyExit(); }); // Windows is shutting down: nothing that stops now has crashed
  win.webContents.on('console-message', (ev) => { if (ev.level === 'error') health.note('His window had a problem', ev.message + (ev.lineNumber ? ' (line ' + ev.lineNumber + ')' : '')); if (ev.level === 'error' || ev.level === 'warning' || process.env.GOFER_DEBUG) log.debug('[renderer]', ev.level, ev.message); });
  win.webContents.on('render-process-gone', (_e, d) => { log.debug('renderer gone', d.reason); overlayFell(w, d.reason + ', code ' + d.exitCode); });
  watch.loaded = false; watch.asked = 0; win.webContents.on('did-finish-load', () => { if (win === w) watch.loaded = true; });
  if (process.env.GOFER_SMOKE && !smoking) win.webContents.once('did-finish-load', () => { smoking = true; smokeTest(); });
}
let smoking = false;
/* Windows doesn't always say when a window's process has died (ending one by force on Windows raised no event at all in
   testing), and never says when it is merely stuck. So every few seconds he is asked "still there?". A message gets
   through even when timers are slowed down in a hidden window, so a healthy window always answers; twenty seconds
   of silence and it is treated as fallen. If this PC slept, or the whole app was held up (a long drag does that), the
   count starts again rather than blaming him. */
const watch = { loaded: false, asked: 0, ticked: Date.now() };
ipcMain.on('gofer:pong', (e) => { if (win && !win.isDestroyed() && e.sender === win.webContents) watch.asked = 0; });
function watchdog() {
  const now = Date.now(), heldUp = now - watch.ticked > 15000; watch.ticked = now;
  if (!win || win.isDestroyed() || app.isQuitting || !watch.loaded || process.env.GOFER_NO_WATCHDOG) { watch.asked = 0; return; }
  if (heldUp) watch.asked = 0;
  if (watch.asked && now - watch.asked > 20000) { const w = win; log.debug('overlay stopped answering'); try { process.kill(w.webContents.getOSProcessId()); } catch (e) { /* already gone */ } overlayFell(w, 'stopped answering'); return; }
  if (!watch.asked) watch.asked = now; send('ping', {});
}
/* His window crashed. It used to leave an empty screen until you quit and reopened him; now he gets a new one, says so,
   and picks up where he was. If it keeps happening he stops trying and tells you, because then something is really wrong. */
let overlayFalls = [];
function overlayFell(w, why) {
  if (win !== w || app.isQuitting) return;
  health.note('His window crashed and was opened again', why); const now = Date.now(); overlayFalls = overlayFalls.filter((t) => now - t < 600000).concat(now);
  win = null; try { w.destroy(); } catch (e) {}
  rendererMode = 'idle'; zones = []; rendererWants = interactive = carrying = keyDown = false; clearInterval(keyTimer); setInBeak = null; lastFind = null; pendingAuto = null;
  if (overlayFalls.length > 4) return keepsFalling();
  setTimeout(() => { if (win || app.isQuitting) return; createOverlay(); const n = win; n.webContents.once('did-finish-load', () => setTimeout(() => { if (win !== n) return; pushShelf(); if (live.on) send('live', { on: true }); showStatus('Sorry, I fell off my perch. I\u2019m back.'); }, 900)); }, 600);
}
async function keepsFalling() {
  const r = await dialog.showMessageBox({ type: 'error', message: 'Dodo keeps falling over', detail: 'His window has crashed ' + overlayFalls.length + ' times in ten minutes. Starting him again may help. If it doesn\u2019t, copy a problem report and send it to whoever gave you Dodo. It leaves out file names and what you asked for.', buttons: ['Start again', 'Copy report and quit', 'Quit'], defaultId: 0, cancelId: 2 });
  if (r.response === 1) await copyReport(true); if (r.response === 0) { app.relaunch(); } app.quit();
}
function relayout() {
  if (!win) return;
  const a = targetDisplay().workArea;
  win.setBounds({ x: a.x, y: a.y, width: a.width, height: a.height });
  send('resize', a);
}
function moveToCursorDisplay() {
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  settings.set('displayId', d.id); relayout();
}
/* The listen key. Windows repeats a held hotkey, so only the first press counts until the key is let go; the helper tells us
   when that is. A tap gets him up (or sends him); holding it, with Talk on, is how you speak to him. */
let keyDown = false, keyAt = 0, keyTimer = null;
function listenPressed() {
  keyAt = Date.now(); if (keyDown) return;
  keyDown = true; come(); send('listen-down', {});
  const vk = Keys.vk(settings.get('listenKey'));
  if (vk && context.canWatch()) context.watchKey(vk).then(listenReleased);
  else { clearInterval(keyTimer); keyTimer = setInterval(() => { if (Date.now() - keyAt > 650) listenReleased(); }, 80); } // no helper: when the repeats stop
}
function listenReleased() { if (!keyDown) return; keyDown = false; clearInterval(keyTimer); send('listen-up', {}); }
ipcMain.on('gofer:key-up', listenReleased);
const keyName = Keys.name;
/* His two shortcuts. Another program may already have one: then he says so, once, and offers to change it, and tries again
   every minute in case that program has closed. */
const SHORTCUTS = { listenKey: listenPressed, liveKey: () => { if (!live.on) come(); setLive(!live.on); } }, keyOk = { listenKey: false, liveKey: false };
function takeKey(which, accel) { try { return globalShortcut.register(accel, SHORTCUTS[which]); } catch (e) { log.debug('shortcut unavailable', accel, e.message); return false; } }
function dropKey(which) { if (keyOk[which]) try { globalShortcut.unregister(settings.get(which)); } catch (e) {} keyOk[which] = false; }
function takeKeys() {
  let changed = false;
  for (const which of Object.keys(SHORTCUTS)) if (!keyOk[which] && !choosing) { const a = settings.get(which); if ((keyOk[which] = takeKey(which, a))) { changed = true; if (keyOk.said === a) { keyOk.said = null; log.debug(which, 'works again:', a); } } else if (keyOk.said !== a) { keyOk.said = a; log.debug(which, 'is taken by another program:', a); } }
  if (changed) { pushSettings(); pushPanel(); }
  const key = settings.get('listenKey');
  if (!keyOk.listenKey && !choosing && settings.get('keyWarned') !== key && !settings.get('firstRun')) { settings.set('keyWarned', key); showStatus('Another program already uses ' + keyName(key) + ', so it won\u2019t call me.', { label: 'Choose another', do: 'open' }, 15000); }
}
/* While you press a new one, the old ones are let go, or pressing them would call him instead of being written down. */
let choosing = false;
function choose(on) { if (on === choosing) return; choosing = on; if (on) { dropKey('listenKey'); dropKey('liveKey'); } else { takeKeys(); pushPanel(); } }
ipcMain.handle('gofer:panel-key', (_e, a) => {
  if (!a || !(a.which in SHORTCUTS)) return null; if (a.start) { choose(true); return null; } if (a.stop) { choose(false); return null; }
  const was = settings.get(a.which), got = a.reset ? { accel: new Settings('').get(a.which) } : Keys.fromPress(a.press || {}), other = a.which === 'listenKey' ? 'liveKey' : 'listenKey';
  if (got.error) return { error: got.error };
  if (got.accel === settings.get(other)) return { error: 'That one already ' + (other === 'liveKey' ? 'starts a live session' : 'calls him') + '.' };
  if (!takeKey(a.which, got.accel)) return { error: 'Another program already uses ' + keyName(got.accel) + '. Try a different one.' + (got.accel === was ? '' : ' It\u2019s still ' + keyName(was) + '.') };
  keyOk[a.which] = true; settings.set(a.which, got.accel); log.debug('[panel]', a.which, got.accel); choose(false); pushSettings(); pushPanel(); return { ok: true };
});

// ---------- out of your way ----------
/* He leaves while something is full screen on his screen, and when you tell him to step out. Calling him always works: he
   comes, does the job, and leaves again when it's done. While he's out his window is really hidden, not just empty, so it
   costs a game nothing, and he doesn't go looking on his own. */
const away = { rect: null, until: 0, stay: false, now: false, visiting: false, busyAt: 0, setAt: 0, timer: null };
function fullHere() { if (!away.rect) return false; if (away.rect === 'here') return true; try { const [x, y, width, height] = away.rect, r = process.platform === 'win32' ? screen.screenToDipRect(null, { x, y, width, height }) : { x, y, width, height }; return screen.getDisplayMatching(r).id === targetDisplay().id; } catch (e) { return false; } }
const wantsOut = () => Date.now() < away.until || (!away.stay && !!settings.get('hideFull') && fullHere());
function presence() {
  if (!win || win.isDestroyed()) return;
  const now = Date.now(), busy = rendererMode !== 'idle' && rendererMode !== 'waiting', want = wantsOut();
  if (away.visiting) {
    if (busy || overHim() || (setInNest && now - away.setAt < 60000)) away.busyAt = now; // a set you just asked for stays out long enough to use it
    if (!want || now - away.busyAt > 2500) away.visiting = false; else return;
  }
  if (want && !away.now && !busy) stepOut(now < away.until && rendererMode === 'idle'); else if (!want && away.now) stepIn(false);
}
/* slowly: you told him to go, so you get to see him fly off. For a film or a game he's simply gone. */
function stepOut(slowly) {
  if (away.now || !win) return; away.now = true; away.visiting = false; log.debug('[out]', slowly ? 'sent away' : 'left');
  clearTimeout(away.timer); if (slowly) { send('leave', {}); away.timer = setTimeout(vanish, 4000); } else vanish();
}
function vanish() { clearTimeout(away.timer); if (!away.now || !win || win.isDestroyed()) return; send('gone', { on: true }); zones = []; rendererWants = false; win.hide(); pushPanel(); }
ipcMain.on('gofer:left', () => { if (away.now) vanish(); });
function stepIn(atOnce) {
  if (!away.now || !win || win.isDestroyed()) return; away.now = false; clearTimeout(away.timer); log.debug('[out]', atOnce ? 'called in' : 'back');
  send('gone', { on: false, quick: !!atOnce }); win.showInactive(); stayPrivate(); reassertOverlay(); pushPanel();
}
/* you called him */
function come() { if (!away.now && !wantsOut()) return; away.visiting = true; away.busyAt = Date.now(); stepIn(true); }
function stepOutFor(ms) { away.until = ms ? Date.now() + ms : 0; away.visiting = false; if (ms) { if (rendererMode === 'idle' || rendererMode === 'waiting') stepOut(rendererMode === 'idle'); } else { away.stay = fullHere(); presence(); } pushPanel(); }
/* Recordings and screen shares: Windows itself leaves the window out of what it hands them. You still see him. */
const canHide = () => process.platform === 'darwin' || (process.platform === 'win32' && +require('os').release().split('.')[2] >= 19041); // before that Windows shows a black box instead
function stayPrivate() { const on = !!settings.get('hideCapture') && canHide(); for (const w of [win, panel]) if (w && !w.isDestroyed()) try { w.setContentProtection(on); } catch (e) { log.debug('content protection failed', e.message); } }

/* Talk: his ears run in their own process, started when you first hold the key and closed after five quiet minutes. */
const voiceDir = () => process.env.GOFER_VOICE_DIR || path.join(__dirname, '..', 'voice');
const canTalk = () => fs.existsSync(path.join(voiceDir(), 'encoder_model.ort'));
const ears = { child: null, seq: 0, pending: new Map(), timer: null,
  call(cmd, args) {
    if (!this.child) {
      const c = this.child = utilityProcess.fork(path.join(__dirname, 'voice', 'worker.js'), [], { serviceName: 'Dodo Ears', stdio: 'pipe' });
      c.stderr && c.stderr.on('data', (d) => { const t = d.toString().trim(); if (t && process.env.GOFER_DEBUG) log.debug('[ears]', t.slice(0, 300)); });
      c.on('message', (m) => { const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id); if (m.ok) p.resolve(m); else p.reject(new Error(m.error)); });
      c.on('exit', () => { if (this.child === c) this.child = null; for (const p of this.pending.values()) p.reject(new Error('his ears stopped')); this.pending.clear(); });
    }
    clearTimeout(this.timer); this.timer = setTimeout(() => this.close(), 5 * 60000);
    const id = ++this.seq; return new Promise((resolve, reject) => { const t = setTimeout(() => { if (this.pending.delete(id)) reject(new Error('took too long')); }, 30000); this.pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } }); this.child.postMessage(Object.assign({ id, cmd, dir: voiceDir() }, args)); });
  },
  close() { clearTimeout(this.timer); if (this.child) { const c = this.child; this.child = null; try { c.kill(); } catch (e) {} } } };
ipcMain.on('gofer:ears-warm', () => { if (settings.get('talk') && canTalk()) ears.call('load', {}).catch((e) => log.debug('ears failed to load', e.message)); });
ipcMain.handle('gofer:hear', async (_e, a) => {
  if (!settings.get('talk') || !a || !(a.samples instanceof Float32Array)) return { text: '' };
  const t0 = Date.now();
  try { const m = await ears.call('hear', { samples: a.samples, rate: a.rate }); const h = m.text ? await engine.call('heard', { text: m.text }) : { text: '', fixed: [] }; log.debug('[talk] heard', h.text ? h.text.split(' ').length + ' word(s)' : 'nothing', 'in', (Date.now() - t0) + 'ms', process.env.GOFER_DEBUG ? JSON.stringify([m.text, h.text]) : ''); return h; }
  catch (e) { log.debug('[talk] failed', e.message); return { text: '', error: e.message }; }
});

/* Carry: a real file drag. The file itself goes wherever you drop it: a mail, a chat, an upload box, a folder. */
let carrying = false, carryIcon = null;
ipcMain.on('gofer:carry', async (_e, ids) => {
  const ps = (Array.isArray(ids) ? ids : []).map((id) => proposalPaths.get(id)).filter((p) => p && fs.existsSync(p.path));
  if (!ps.length || !settings.get('carry')) { send('carried', { ids, out: false }); return; }
  if (!carryIcon) carryIcon = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'carry.png'));
  // his window covers the screen; while you carry something it must not be what you drop it on
  carrying = true; win.setIgnoreMouseEvents(true); const t0 = Date.now(), up = context.canWatch() ? context.watchKey(1) : null;
  try { win.webContents.startDrag({ file: ps[0].path, files: ps.map((p) => p.path), icon: carryIcon }); } catch (e) { log.debug('[carry] failed', e.message); }
  const end = up ? await up : await new Promise((r) => setTimeout(() => r(null), Date.now() - t0 < 150 ? 1200 : 0));
  carrying = false; const out = !(end && end.esc) && !overHim(); lastApplied = 0; applyInteractive();
  log.debug('[carry]', ps.map((p) => p.name).join(', '), out ? 'handed over' : 'kept');
  const inNest = out && takeFromNest(ps.map((p) => p.id)); if (inNest) { for (const p of ps) recordOutcome(p.id, 'carry'); pushShelf(); }
  send('carried', { ids, out, nest: inNest });
});

function send(channel, data) { if (win && !win.isDestroyed()) win.webContents.send('gofer:' + channel, data); }

// ---------- tray + menu ----------
function trayIcon() { try { const img = nativeImage.createFromPath(path.join(__dirname, '..', 'assets', 'tray.png')); if (!img.isEmpty()) return img; } catch (e) {} return nativeImage.createEmpty(); }
function pct(x) { return Math.round((x || 0) * 100) + '%'; }
/* Feedback goes through the browser, on a public form, and nothing is sent until you press submit there. He fills in only
   what's in his own menu: his version, the Windows version, and how often you kept what he brought. */
const FEEDBACK = 'https://github.com/SpacemanSR/Dodo/issues/new';
function feedbackUrl() {
  const sum = engineStats.summary || {}, un = sum.uninvited || { seen: 0, kept: 0 };
  return FEEDBACK + '?' + new URLSearchParams({ template: 'beta-feedback.yml', version: app.getVersion(), numbers: 'Kept ' + (sum.kept || 0) + ' of ' + (sum.total || 0) + ' fetches. On his own: kept ' + un.kept + ' of the ' + un.seen + ' looked at.',
    setup: (process.platform === 'win32' ? 'Windows ' : process.platform + ' ') + require('os').release() + ', ' + screen.getAllDisplays().length + ' screen(s)' }).toString();
}
/* The problem report: versions, sizes, switches and what has gone wrong, put on the clipboard for you to paste. Nothing is
   sent, and no file name, folder name or request is in it (health.js scrubs errors; the log is never copied). */
async function problemReport() {
  await refreshStats(); const s = engineStats, sum = s.summary || {}, g = (k) => settings.get(k), d = targetDisplay(), all = screen.getAllDisplays();
  const mem = app.getAppMetrics().map((m) => (m.name || m.serviceName || m.type) + ' ' + Math.round(m.memory.workingSetSize / 1024) + ' MB').join(', ');
  const on = ['carry', 'sets', 'talk', 'semantic', 'autoMode', 'hum', 'hideFull', 'hideCapture', 'searchLog'].filter((k) => g(k));
  return health.report([
    ['Version', app.getVersion() + (app.isPackaged ? '' : ' (from source)') + ', Electron ' + process.versions.electron],
    ['System', (process.platform === 'win32' ? 'Windows ' : process.platform + ' ') + require('os').release() + ', ' + process.arch + ', ' + Math.round(require('os').totalmem() / 2 ** 30) + ' GB memory'],
    ['Screens', all.map((x) => x.size.width + 'x' + x.size.height + ' at ' + Math.round(x.scaleFactor * 100) + '%' + (x.id === d.id ? ' (his)' : '')).join(', ')],
    ['Using', mem],
    ['Files', (s.count || 0) + ' known' + (s.scanning ? ', still reading' : '') + ', ' + (s.chunks ? pct(s.embeddedChunks / s.chunks) : '0%') + ' ready for search by meaning (' + String(s.semantic).split(':')[0] + ')'],
    ['Folders', (g('roots') || []).length + ' to look in, ' + (g('never') || []).length + ' to leave alone, ' + 'files he no longer opens: ' + (g('nameOnly') || []).length],
    ['Switched on', on.join(', ') || 'nothing'], ['Pace', g('pace')],
    ['Shortcuts', ['listenKey', 'liveKey'].map((k) => keyName(g(k)) + (keyOk[k] ? ' works' : ' is taken by another program')).join(', ')],
    ['Sees your windows', { events: 'yes', polling: 'titles only', none: 'no' }[context.mode()] || context.mode()],
    ['Right now', rendererMode + (away.now ? ', stepped out' : '') + (live.on ? ', live session' : '')],
    ['Fetches', 'kept ' + (sum.kept || 0) + ' of ' + (sum.total || 0)], ['Update', update.state]]);
}
async function copyReport(quiet) { const t = await problemReport(); context.ownClip = t.trim(); await clipboard.writeText(t); log.debug('[report] copied', t.length); if (!quiet) { come(); showStatus('Copied. Paste it to whoever gave you Dodo. It leaves out file names and what you asked for.', null, 9000); } }
function buildMenu() {
  const s = engineStats, sum = s.summary || {}, un = sum.uninvited || { seen: 0, kept: 0, unseen: 0 }, multi = screen.getAllDisplays().length > 1;
  const meaning = s.semantic === 'on' ? (s.chunks ? 'Meaning search: ' + pct(s.embeddedChunks / s.chunks) + ' of passages ready' : 'Meaning search: on')
    : s.semantic === 'off' ? 'Meaning search: off' : s.semantic === 'loading' ? 'Meaning search: getting ready…' : 'Meaning search unavailable';
  return Menu.buildFromTemplate([
    { label: 'Fetch something…', accelerator: keyOk.listenKey ? settings.get('listenKey') : undefined, registerAccelerator: false, click: () => { come(); send('ask', {}); } },
    { label: lastFind ? 'Bring back ' + lastFind : 'Bring back the last one', enabled: !!lastFind, click: () => { come(); send('undo', {}); } },
    { label: live.on ? 'End live session (' + liveSummary() + ')' : 'Start live session', accelerator: keyOk.liveKey ? settings.get('liveKey') : undefined, registerAccelerator: false, click: SHORTCUTS.liveKey },
    wantsOut() ? { label: 'Come back now', click: () => stepOutFor(0) } : { label: 'Step out for an hour', click: () => stepOutFor(3600000) },
    { type: 'separator' },
    { label: 'What Dodo can do…', click: () => openPanel() },
    { label: 'He missed a file. Show him which…', click: showMissedFile },
    ...(multi ? [{ label: 'Move Dodo to the screen with the mouse', click: moveToCursorDisplay }] : []),
    { type: 'separator' },
    { label: sum.total ? 'Kept ' + sum.kept + ' of ' + sum.total + ' fetches' : 'No fetches yet', enabled: false },
    // the number that decides whether going on his own is worth it
    ...(settings.get('autoMode') || un.seen || un.unseen ? [{ label: un.seen || un.unseen ? 'On his own: kept ' + un.kept + ' of the ' + un.seen + ' you looked at' + (un.unseen ? ' · ' + un.unseen + ' never looked at' : '') : 'On his own: nothing yet', enabled: false }] : []),
    { label: 'Send feedback…', click: () => shell.openExternal(feedbackUrl()) },
    { label: 'Copy problem report', click: () => copyReport() },
    { label: 'More', submenu: [
      { label: (s.scanning ? 'Reading folders… ' : '') + (s.count || 0).toLocaleString() + ' files indexed', enabled: false },
      { label: meaning, enabled: false },
      { label: 'Context: ' + ({ events: 'live', polling: 'basic (titles only)', none: 'off' }[context.mode()] || context.mode()), enabled: false },
      { type: 'separator' },
      { label: 'Rebuild index', click: () => engine.call('rescan', { full: true }).catch(() => {}) },
      { label: 'Open search log', enabled: !!settings.get('searchLog'), click: () => { const f = traceFile(); if (f && fs.existsSync(f)) shell.openPath(f); else dialog.showMessageBox({ message: 'No searches logged yet', detail: 'Send Dodo for something and the log will appear at\n' + f }); } },
      { label: 'Open data folder', click: () => shell.openPath(app.getPath('userData')) }] },
    { type: 'separator' },
    ...(update.state === 'ready' ? [{ label: 'Restart to update to ' + update.version, click: () => setupUpdates.install && setupUpdates.install() }] : []),
    { label: 'Dodo ' + app.getVersion() + (update.state === 'downloading' ? ' (downloading ' + update.version + '…)' : ''), enabled: false },
    { label: 'Quit Dodo', click: () => app.quit() }
  ]);
}

// ---------- the panel: everything he can do, each with a switch ----------
let panel = null;
const canAutostart = () => process.platform === 'win32' && !IS_STORE;
function panelState() {
  const g = (k) => settings.get(k), sum = engineStats.summary || {};
  return { on: { carry: !!g('carry'), sets: !!g('sets'), hum: !!g('hum'), talk: !!g('talk') && canTalk(), semantic: !!g('semantic'), autoMode: !!g('autoMode'), hideFull: !!g('hideFull'), hideCapture: !!g('hideCapture') && canHide(), live: live.on, searchLog: !!g('searchLog'), autostart: canAutostart() && app.getLoginItemSettings().openAtLogin },
    pace: g('pace'), key: keyName(g('listenKey')), keys: Object.fromEntries(Object.keys(SHORTCUTS).map((k) => [k, { name: keyName(g(k)), ok: keyOk[k] || choosing }])), can: { talk: canTalk(), autostart: canAutostart(), hide: canHide() }, out: wantsOut(),
    folders: g('roots').map((r) => Object.assign({ path: r, name: path.basename(r) || r }, folderCounts.get(r))), never: g('never').map((r) => ({ path: r, name: path.basename(r) || r })), folderNote, kept: sum.kept || 0, total: sum.total || 0, uninvited: sum.uninvited || null, version: app.getVersion() };
}
function pushPanel() { if (panel && !panel.isDestroyed()) panel.webContents.send('gofer:panel', panelState()); }
function openPanel(first) {
  if (panel && !panel.isDestroyed()) { panel.show(); panel.focus(); return; }
  const wa = targetDisplay().workArea, h = Math.min(820, wa.height - 40);
  panel = new BrowserWindow({ width: 560, height: h, x: Math.max(wa.x, wa.x + wa.width - 560 - 130), y: wa.y + Math.round((wa.height - h) / 2), minWidth: 420, minHeight: 420, title: 'What Dodo can do', icon: path.join(__dirname, '..', 'assets', 'icon-256.png'), show: false, autoHideMenuBar: true, maximizable: false, backgroundColor: nativeTheme.shouldUseDarkColors ? '#101a33' : '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false } });
  panel.setMenu(null); panel.loadFile(path.join(__dirname, 'renderer', 'panel.html'), first ? { query: { first: '1' } } : undefined);
  panel.once('ready-to-show', () => { if (!panel) return; stayPrivate(); panel.show(); }); panel.on('closed', () => { panel = null; choose(false); folderNote = ''; });
  panel.on('blur', () => { if (choosing) { choose(false); pushPanel(); } }); panel.webContents.on('render-process-gone', (_e, d) => { health.note('The settings window crashed', d.reason); if (panel) panel.destroy(); });
}
ipcMain.handle('gofer:panel-get', async () => { await refreshStats(); await countFolders(); return panelState(); });
/* one place that turns anything on or off, whoever asks */
function setFeature(key, on) {
  if (key === 'live') setLive(!!on);
  else if (key === 'autostart') { if (canAutostart()) app.setLoginItemSettings({ openAtLogin: !!on }); }
  else if (key === 'pace') { if (['quick', 'moderate', 'gliding'].includes(on)) settings.set('pace', on); }
  else if (key === 'hideFull' || key === 'hideCapture') { settings.set(key, !!on); away.stay = false; stayPrivate(); presence(); }
  else if (['carry', 'sets', 'hum', 'talk', 'semantic', 'autoMode', 'searchLog'].includes(key)) {
    if (key === 'talk' && on && !canTalk()) return;
    settings.set(key, !!on);
    if (key === 'semantic') engine.call('setSemantic', { on: !!on }).catch(() => {});
    if (key === 'searchLog') engine.call('setTrace', { file: traceFile() }).catch(() => {});
    if (key === 'talk' && !on) ears.close();
  } else return;
  log.debug('[panel]', key, String(on)); pushSettings(); pushPanel(); send('feature', { key, on });
}
ipcMain.on('gofer:panel-set', (_e, a) => { if (a) setFeature(a.key, a.on); });
const panelAsk = async (what, arg) => { if (/-remove$/.test(what)) folderNote = ''; if (what === 'folder-add') await addFolder(); else if (what === 'never-add') await addNever(); else if (what === 'folder-remove') await setFolders({ roots: settings.get('roots').filter((r) => r !== arg) }); else if (what === 'never-remove') await setFolders({ never: settings.get('never').filter((r) => r !== arg) }); else if (what === 'open') openPanel(); else if (what === 'report') await copyReport(); else if (what === 'step-out') stepOutFor(wantsOut() ? 0 : 3600000); else if (what === 'erase') await eraseNotes(); else if (what === 'log') { const f = traceFile(); if (f && fs.existsSync(f)) shell.openPath(f); } else if (what === 'close' && panel) panel.close(); pushPanel(); };
ipcMain.on('gofer:panel-do', (_e, what, arg) => panelAsk(what, arg));

/* He offers once, when you've kept ten of his files, and only when you've called him anyway. */
ipcMain.handle('gofer:offer', async () => {
  if (settings.get('offered') || settings.get('autoMode')) return null; await refreshStats();
  const kept = (engineStats.summary || {}).kept || 0; if (kept < 10) return null; settings.set('offered', true); return { kept };
});
async function refreshStats() { try { engineStats = Object.assign(engineStats, await engine.call('stats', {}, 5000)); } catch (e) {} }
function createTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip('Dodo: click to fetch, right-click for options');
  tray.on('click', () => { come(); send('ask', {}); });
  tray.on('right-click', async () => { await refreshStats(); tray.popUpContextMenu(buildMenu()); });
}
/* You point at the file you wanted; he explains why he didn't bring it, fixes what he can, and learns. */
async function showMissedFile() {
  const pick = await dialog.showOpenDialog({ title: lastRequest && lastRequest.task ? 'Which file did you want for \u201c' + lastRequest.task + '\u201d?' : 'Which file should Dodo have found?',
    properties: ['openFile'], defaultPath: app.getPath('documents') });
  if (pick.canceled || !pick.filePaths.length) return;
  let res;
  try { res = await engine.call('diagnose', { path: pick.filePaths[0], request: lastRequest }, 60000); }
  catch (e) { dialog.showMessageBox({ type: 'error', message: 'Dodo couldn\u2019t check that file.', detail: e.message }); return; }
  log.debug('missed file', pick.filePaths[0], '→', res.verdict, res.rank || '');
  if (res.verdict === 'outside') {
    const r = await dialog.showMessageBox({ type: 'question', message: res.message, buttons: ['Add that folder', 'Not now'], defaultId: 0, cancelId: 1 });
    if (r.response === 0) { await setFolders({ roots: settings.get('roots').concat([res.folder]) }); showStatus('Reading ' + path.basename(res.folder) + '…'); }
  } else dialog.showMessageBox({ type: 'info', message: res.message });
}

/* Rule 3: his notes are yours, so you can burn them. */
async function eraseNotes() {
  const r = await dialog.showMessageBox({ type: 'warning', buttons: ['Erase', 'Cancel'], defaultId: 1, cancelId: 1, message: 'Erase everything Dodo has noted about what you do?',
    detail: 'This removes the history of files you opened, what he brought you, what you turned down, his logs, and his notes on what has gone wrong. It can\u2019t be undone.\n\nThe index of your files stays, and so does his general sense of what\u2019s useful, but he\u2019ll forget which files you said no to.' });
  if (r.response !== 0) return;
  try {
    await engine.call('forget', {}, 60000);
    const t = traceFile() || userFile('searches.log');
    log.forget([t, t.replace(/(\.\w+)?$/, '.old$1')]);
    health.forget(); proposalPaths.clear(); lastRequest = null; lastFind = null; live.seen.clear();
    await refreshStats(); showStatus('Done. I\u2019ve forgotten all of it.');
  } catch (e) { dialog.showMessageBox({ type: 'error', message: 'He couldn\u2019t erase his notes.', detail: e.message }); }
}

/* Where he looks, and where he never does. folderNote: a line under the lists, when something you picked needs explaining. */
let folderNote = ''; const folderCounts = new Map();
async function countFolders() { try { for (const f of await engine.call('folders', {}, 8000)) folderCounts.set(f.path, { count: f.count, missing: f.missing }); } catch (e) { /* still starting up: no numbers yet */ } }
let counted = 0; function recount(last) { if (!panel || (!last && Date.now() - counted < 3000)) return; counted = Date.now(); countFolders().then(pushPanel); } // the numbers climb while he reads
async function setFolders(o) {
  if (o.roots) settings.set('roots', o.roots); if (o.never) settings.set('never', o.never); pushPanel();
  try { await engine.call('setFolders', { roots: settings.get('roots'), never: settings.get('never') }, 180000); } catch (e) { log.debug('folders: will be applied when his search is back', e.message); }
  await countFolders(); pushPanel();
}
const pickFolders = async (title, button) => { const r = await dialog.showOpenDialog(...(panel && !panel.isDestroyed() ? [panel] : []), { title, buttonLabel: button, properties: ['openDirectory', 'multiSelections'], defaultPath: app.getPath('documents') }); return r.canceled ? [] : r.filePaths; };
const q = (p) => '\u201c' + (path.basename(p) || p) + '\u201d';
async function addFolder(picked) {
  folderNote = ''; let roots = settings.get('roots').slice(), added = false;
  for (const p of picked || await pickFolders('Where else should Dodo look?', 'Look here')) {
    const never = settings.get('never').find((n) => under(p, n)), inside = roots.find((r) => under(p, r));
    if (never) folderNote = q(p) + ' is somewhere you told him never to look. Take ' + q(never) + ' off that list first.';
    else if (inside) folderNote = inside === p ? 'He already looks in ' + q(p) + '.' : 'He already looks in ' + q(p) + ', because it\u2019s inside ' + q(inside) + '.';
    else { roots = roots.filter((r) => !under(r, p)).concat(p); added = true; }
  }
  if (added) await setFolders({ roots }); else pushPanel();
}
async function addNever(picked) {
  folderNote = ''; let never = settings.get('never').slice(); const now = [];
  for (const p of picked || await pickFolders('Which folder should Dodo never look in?', 'Never look here')) { if (never.some((n) => under(p, n))) { folderNote = 'He already stays out of ' + q(p) + '.'; continue; } never = never.filter((n) => !under(n, p)).concat(p); now.push(p); }
  if (!now.length) return pushPanel();
  const gone = [...proposalPaths].filter(([, x]) => now.some((n) => under(x.path, n))).map(([id]) => id); takeFromNest(gone); gone.forEach((id) => proposalPaths.delete(id)); pushShelf();
  const t = traceFile() || userFile('searches.log'); log.forgetUnder((p) => now.some((n) => under(p, n)), [t, t.replace(/(\.\w+)?$/, '.old$1')]); // his logs name files
  await setFolders({ never, roots: settings.get('roots').filter((r) => !now.some((n) => under(r, n))) });
}
const forHim = () => ({ holdMin: settings.get('holdMin'), presentTimeoutSec: settings.get('presentTimeoutSec'), eyelineFrac: settings.get('eyelineFrac'), pace: settings.get('pace'), carry: !!settings.get('carry'), sets: !!settings.get('sets'), hum: !!settings.get('hum'), talk: !!settings.get('talk') && canTalk(), key: keyName(settings.get('listenKey')) });
function pushSettings() { send('settings', forHim()); }

// ---------- context → engine ----------
async function onForeground(fg) {
  current = { title: fg.title, path: null, never: false };
  try {
    let p = await engine.call('resolveFile', { title: fg.title, recent: context.recent }, 5000);
    if (p && p.never) { p = null; if (current.title === fg.title) current.never = true; } // you're in a folder he stays out of
    if (current.title === fg.title) { current.path = p || null; if (p) engine.call('opened', { path: p, ts: Date.now(), src: 'focus' }).catch(() => {}); }
    if (process.env.GOFER_DEBUG) log.debug('[fg]', fg.process, '|', fg.clean, p ? '→ ' + p : ''); // rule 3: a list of every window you visit is not his to keep
  } catch (e) { /* engine busy or restarting */ }
}
function searchRequest(mode, extra) {
  const snap = context.snapshot(); if (current.never && current.title === snap.title) return Object.assign({ mode, title: '', cleanTitle: '', focusedText: '', clip: '', currentPath: null }, extra || {}); // not even as a hint
  return Object.assign({ mode, title: snap.title, cleanTitle: snap.cleanTitle, focusedText: snap.focusedText, clip: snap.clip,
    currentPath: current.title === snap.title ? current.path : null }, extra || {});
}

// ---------- unassigned trips: the search happens first, the flight only delivers it ----------
async function autoCheck() {
  if (live.on) return; // the live session does its own, faster checks
  if (!win || away.now || current.never || autoBusy || !settings.get('autoMode') || !engineStats.ready || rendererMode !== 'idle') return;
  const snap = context.snapshot();
  if (!snap.cleanTitle && !current.path) return;
  if (Date.now() - snap.titleSince < settings.get('autoSettleSec') * 1000) return;
  const key = snap.title + '|' + (snap.focusedText || '').slice(-200);
  if (key === lastAutoKey) return;
  if (Date.now() - lastAutoAt < settings.get('autoCooldownMin') * 60000) return;
  lastAutoKey = key; autoBusy = true;
  try {
    if (!snap.focusedText) await context.refreshFocusedText();
    const res = await engine.call('search', searchRequest('auto'), 15000);
    if (res && res.found) {
      pendingAuto = { res, at: Date.now() }; lastAutoAt = Date.now();
      rememberProposal(res.proposal);
      log.debug('auto trip →', res.proposal.name, 'p=' + res.proposal.prob);
      send('auto-trip', {});
    } else log.debug('auto: stayed put (' + (res && res.bestProb != null ? 'best ' + res.bestProb + ' < bar ' + res.threshold : 'no candidates') + ')');
  } catch (e) { log.debug('auto search failed', e.message); }
  autoBusy = false;
}

// ---------- live session: he works alongside you ----------
/* While it's on he follows each document you settle on and the text you're writing, and searches again whenever
   either changes. A strong match gets a flight (at most one every 90 s), and he waits on his perch with it until you
   look; a decent one goes quietly into his nest as an egg (three at most). Nothing is suggested twice in a session. */
const LIVE = { settleMs: 5000, minGapMs: 10000, tripGapMs: 90000, idleEndMs: 30 * 60000, shelfMax: 3 };
const live = { on: false, startedAt: 0, lastKey: '', lastSearchAt: 0, lastTripAt: 0, lastChangeAt: 0, busy: false, shelf: [], seen: new Set(), found: 0, kept: 0 };
function liveSummary() {
  const min = Math.max(1, Math.round((Date.now() - live.startedAt) / 60000));
  return min + ' min, ' + live.found + ' found' + (live.kept ? ', ' + live.kept + ' kept' : '');
}
function setLive(on) {
  if (on === live.on) return;
  if (on) {
    Object.assign(live, { on: true, startedAt: Date.now(), lastKey: '', lastSearchAt: 0, lastTripAt: 0, lastChangeAt: Date.now(), shelf: [], seen: new Set(), found: 0, kept: 0 });
    log.debug('[live] started');
    pushPanel(); send('live', { on: true, note: 'Live session: I\u2019ll keep up with what you\u2019re working on' });
  } else {
    const note = 'Live session ended \u00b7 ' + liveSummary();
    log.debug('[live] ended', liveSummary());
    live.on = false; live.shelf.splice(0).forEach(unseen);
    pushShelf(); send('live', { on: false, note }); pushPanel();
  }
}
/* Into the nest. Whatever falls out the far side was never looked at, which is not a no. */
function toNest(p) { live.shelf.unshift(p); live.shelf.splice(LIVE.shelfMax).forEach(unseen); }
function unseen(p) { log.outcome(p.id, 'unseen'); engine.call('outcome', { id: p.id, outcome: 'unseen' }).catch(() => {}); }
const eggOf = (p) => ({ id: p.id, name: p.name, ext: p.ext, reason: p.reason, path: p.path });
let setInNest = null, setInBeak = null; // { id, title, items }
function pushShelf() { send('shelf', { set: setInNest ? { id: setInNest.id, title: setInNest.title, items: setInNest.items.map(eggOf) } : null, live: live.shelf.map(eggOf) }); }
function recordOutcome(id, outcome) { log.outcome(id, outcome); return engine.call('outcome', { id, outcome }).catch((e) => log.debug('outcome failed', e.message)); }
/* lift finds out of the nest, wherever in it they are; true if any were there */
function takeFromNest(ids) {
  let n = 0; const keep = (p) => { if (ids.includes(p.id)) { n++; return false; } return true; };
  live.shelf = live.shelf.filter(keep); if (setInNest) { setInNest.items = setInNest.items.filter(keep); if (!setInNest.items.length) setInNest = null; }
  return n > 0;
}
/* The Set: he brings it back in his beak, then sets it down in the nest, where it stays until you use it or clear it. */
ipcMain.handle('gofer:gather', async (_e, req) => {
  try {
    const r = await engine.ask('gather', { subject: req.subject, task: req.task }, 20000); lastRequest = Object.assign(searchRequest('task', { task: req.subject }), { exclude: [] });
    if (r.found) r.set.items.forEach(rememberProposal);
    log.debug('gather', JSON.stringify(req.subject), '→', r.found ? r.set.items.map((p) => p.name).join(', ') : 'nothing', '(' + r.ms + 'ms)');
    if (!r.found) return { found: false }; if (r.set.items.length === 1) return { found: true, proposal: r.set.items[0], alternativesLeft: 0 };
    setInBeak = r.set; return { found: true, set: { id: r.set.id, title: r.set.title, count: r.set.items.length } };
  } catch (e) { log.debug('gather failed', e.message); return { found: false, error: e.message }; }
});
ipcMain.on('gofer:set-down', (_e, id) => { if (setInBeak && setInBeak.id === id) { setInNest = setInBeak; setInBeak = null; away.setAt = Date.now(); pushShelf(); } });
ipcMain.on('gofer:set-open', async () => {
  if (!setInNest) return; const items = setInNest.items; setInNest = null; pushShelf(); log.debug('[set] opened', items.length);
  for (const p of items) { recordOutcome(p.id, 'accept-set'); const err = await shell.openPath(p.path); if (err) log.debug('open failed', p.name, err); }
  setTimeout(reassertOverlay, 1500); setTimeout(reassertOverlay, 4000);
});
ipcMain.on('gofer:set-clear', () => { setInNest = null; pushShelf(); });
async function liveCheck() {
  if (!win || away.now || current.never || live.busy || !engineStats.ready) return;
  const now = Date.now();
  if (now - live.lastChangeAt > LIVE.idleEndMs) { setLive(false); return; }
  if (rendererMode !== 'idle' && rendererMode !== 'waiting') return; // with his beak full he can still fill the nest
  const snap = context.snapshot();
  if (!snap.cleanTitle && !current.path) return;
  const key = snap.title + '|' + (snap.focusedText || '').slice(-200);
  if (key !== live.lastKey && live.pendingKey !== key) { live.pendingKey = key; live.lastChangeAt = now; }
  if (key === live.lastKey) return;
  if (now - snap.titleSince < LIVE.settleMs || now - live.lastChangeAt < 2500) return; // let you settle; let typing pause
  if (now - live.lastSearchAt < LIVE.minGapMs) return;
  live.lastKey = key; live.lastSearchAt = now; live.busy = true;
  try {
    const res = await engine.call('search', searchRequest('live', { exclude: [...live.seen] }), 15000);
    if (!live.on) return;
    if (!res || !res.found) { log.debug('[live] nothing for this document'); return; }
    const p = res.proposal, bar = res.threshold != null ? res.threshold : 0.5;
    if (live.seen.has(p.path)) return;
    if (p.prob >= bar && now - live.lastTripAt > LIVE.tripGapMs && rendererMode === 'idle') {
      live.seen.add(p.path); live.found++; live.lastTripAt = now;
      rememberProposal(p); pendingAuto = { res, at: now };
      log.debug('[live] trip →', p.name, 'p=' + p.prob, 'bar ' + bar);
      send('auto-trip', { live: true });
    } else if (p.prob >= Math.max(0.12, bar * 0.45)) {
      live.seen.add(p.path); live.found++;
      rememberProposal(p);
      toNest(p);
      log.debug('[live] nest ←', p.name, 'p=' + p.prob, 'bar ' + bar);
      pushShelf();
    } else log.debug('[live] too weak:', p.name, 'p=' + p.prob, 'bar ' + bar);
  } catch (e) { log.debug('[live] search failed', e.message); }
  finally { live.busy = false; }
}
/* Undo: hand back an earlier find and strike out what you said about it. */
let lastFind = null; // its name, for the menu
ipcMain.on('gofer:past', (_e, name) => { lastFind = name; });
ipcMain.handle('gofer:recall', async (_e, id) => {
  const p = proposalPaths.get(id); if (!p) return null;
  if (!fs.existsSync(p.path)) return { gone: true };
  try { const r = await engine.call('withdraw', { id }); if (r.withdrawn) log.withdraw(p); log.debug('undo →', p.name, r.kept ? '(you had kept it; still counts as kept)' : r.exact ? '(verdict withdrawn, learning restored exactly)' : '(verdict withdrawn)'); }
  catch (e) { log.debug('undo failed', e.message); return null; } // better no file than one he's still been taught to avoid
  return p;
});
const inNest = (id) => live.shelf.concat(setInNest ? setInNest.items : []).find((p) => p.id === id);
ipcMain.handle('gofer:shelf-take', (_e, id) => { const p = inNest(id); if (!p) return null; takeFromNest([id]); pushShelf(); return p; });
ipcMain.on('gofer:shelf-drop', (_e, id) => { if (!inNest(id)) return; takeFromNest([id]); pushShelf(); recordOutcome(id, 'dismiss'); });
ipcMain.on('gofer:live', (_e, on) => setLive(!!on));

/* The search log: in the project's logs folder when run from source (npm start), next to his other files when
   installed. GOFER_TRACE_FILE overrides both. */
function traceFile() {
  if (!settings.get('searchLog')) return null;
  if (process.env.GOFER_TRACE_FILE) return process.env.GOFER_TRACE_FILE;
  return app.isPackaged ? userFile('searches.log') : path.join(app.getAppPath(), 'logs', 'searches.log');
}

function rememberProposal(p) {
  for (const x of [p].concat(p.others || [])) { proposalPaths.set(x.id, x); if (proposalPaths.size > 400) proposalPaths.delete(proposalPaths.keys().next().value); }
  log.proposal(p, context.snapshot());
}

// ---------- IPC from the renderer ----------
/* Click-through: the window ignores the mouse except over Dodo, his card and his text box.
   We decide that here by polling the cursor against the zones the renderer reports, instead of relying only on
   Windows forwarding mouse moves to a click-through window (which some setups never do). */
let zones = [], rendererWants = false;
const overHim = () => { const p = screen.getCursorScreenPoint(), b = win.getBounds(), x = p.x - b.x, y = p.y - b.y; return zones.some(([zx, zy, zw, zh]) => x >= zx && x <= zx + zw && y >= zy && y <= zy + zh); };
function applyInteractive() {
  if (!win || win.isDestroyed() || carrying) return;
  let inside = false;
  if (zones.length) {
    const p = screen.getCursorScreenPoint(), b = win.getBounds(), x = p.x - b.x, y = p.y - b.y;
    inside = zones.some(([zx, zy, zw, zh]) => x >= zx && x <= zx + zw && y >= zy && y <= zy + zh);
  }
  const want = inside || rendererWants;
  // Re-send the state now and then even when it hasn't changed: Windows can drop it when the window is
  // re-shown or loses its top spot, and then he stops answering clicks while we think he's fine.
  const now = Date.now();
  if (want !== interactive || now - lastApplied > 1000) {
    if (want !== interactive) {
      // While the pointer is over him or his card the window can take focus, so a click on him activates
      // it the normal Windows way and the task box gets the keyboard. Asking for focus after the click
      // fails whenever another app (a document that just opened, a dialog) holds the foreground.
      if (want) win.setFocusable(true);
      else if (rendererMode !== 'ask' && !win.isFocused()) win.setFocusable(false);
    }
    interactive = want; lastApplied = now;
    win.setIgnoreMouseEvents(!want, { forward: !process.env.GOFER_NO_FORWARD });
  }
}
let lastApplied = 0;
function reassertOverlay() {
  if (!win || win.isDestroyed() || away.now) return;
  win.setAlwaysOnTop(true, 'screen-saver', 1);
  if (!win.isVisible()) win.showInactive();
  lastApplied = 0; applyInteractive();
}
ipcMain.on('gofer:interactive', (_e, on) => { rendererWants = !!on; applyInteractive(); });
ipcMain.on('gofer:zones', (_e, z) => { zones = Array.isArray(z) ? z.filter((r) => Array.isArray(r) && r.length === 4) : []; if (process.env.GOFER_DEBUG) log.debug('[zones]', JSON.stringify(zones)); applyInteractive(); });
setInterval(applyInteractive, 40);
ipcMain.on('gofer:focus', (_e, on) => {
  if (!win) return;
  if (on) takeFocus();
  else giveBackFocus();
});
// The task box needs the keyboard. Windows only lets a background app take the foreground in narrow
// cases, and right after a document app opens it often refuses; re-raising our top spot first and
// asking twice gets it reliably. (The old hide()/showInactive() way of handing focus back left the
// window ignoring clicks on some PCs, so he answered once and never again.)
function takeFocus() {
  if (!win || win.isDestroyed()) return;
  win.setFocusable(true);
  if (process.platform === 'win32') { win.setAlwaysOnTop(false); win.setAlwaysOnTop(true, 'screen-saver', 1); }
  win.focus(); win.webContents.focus();
  setTimeout(() => { if (win && !win.isDestroyed() && !win.isFocused()) { win.focus(); win.webContents.focus(); log.debug('[focus] second try', win.isFocused()); } }, 120);
}
function giveBackFocus() {
  if (!win || win.isDestroyed()) return;
  win.blur(); win.setFocusable(false);
  reassertOverlay();
}
ipcMain.on('gofer:mode', (_e, m) => { if (m !== rendererMode) log.debug('[mode]', m); rendererMode = m; });
ipcMain.on('gofer:click', (_e, c) => log.debug('[click]', c));
ipcMain.on('gofer:menu', async () => {
  if (!win) return;
  await refreshStats();
  win.setFocusable(true); win.focus();
  buildMenu().popup({ window: win, callback: giveBackFocus });
});
ipcMain.on('gofer:ui', (_e, ui) => { if (ui && typeof ui.eyelineFrac === 'number') settings.set('eyelineFrac', ui.eyelineFrac); });
ipcMain.handle('gofer:state', () => Object.assign({ ready: engineStats.ready, count: engineStats.count, firstRun: !!settings.get('firstRun'), autoMode: !!settings.get('autoMode') }, forHim()));

ipcMain.handle('gofer:fetch', async (_e, req) => {
  const mode = (req && req.mode) || 'task';
  try {
    if ((mode === 'auto' || mode === 'live') && !req.invited && pendingAuto && Date.now() - pendingAuto.at < 120000 && !(req.exclude && req.exclude.length)) { const r = pendingAuto.res; pendingAuto = null; return r; }
    pendingAuto = null;
    const request = searchRequest(mode, { task: req.task || null, exclude: req.exclude || [], invited: !!req.invited });
    if (mode === 'task') lastRequest = Object.assign({}, request, { exclude: [] });
    const res = await engine.ask('search', request, 20000);
    if (res && res.found) rememberProposal(res.proposal);
    log.debug('fetch', mode, mode === 'task' ? JSON.stringify(req.task || '') : '', '→', res.found ? res.proposal.name + ' p=' + res.proposal.prob + ' (' + res.ms + 'ms)' : 'nothing');
    return res;
  } catch (e) { log.debug('fetch failed', e.message); return { found: false, error: e.message }; }
});

/* A picture of the file for the card. Order: the file itself (photos), Windows' own thumbnail (what Explorer shows),
   then what Dodo can render (PDF first page, the cover image saved inside Office files). Cached per file version. */
const previewCache = new Map();
const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg']);
const RENDER_FIRST = new Set(['.pdf', '.docx', '.pptx', '.xlsx', '.odt', '.odp', '.ods']); // real page beats a generic icon
async function makePreview(p) {
  let st; try { st = fs.statSync(p); } catch (e) { return null; }
  if (process.platform === 'win32' && st.size > 4096 && st.blocks === 0) return { note: 'Online-only in OneDrive, so no preview' }; // don't download it to draw it
  const key = p + '|' + st.mtimeMs;
  if (previewCache.has(key)) return previewCache.get(key);
  const ext = path.extname(p).toLowerCase(); const W = 640;
  const fromImage = (img) => { if (!img || img.isEmpty()) return null; const sz = img.getSize(); if (sz.width < 16 || sz.height < 16) return null; const out = sz.width > W ? img.resize({ width: W, quality: 'good' }) : img; return { kind: 'image', dataUrl: out.toDataURL(), width: out.getSize().width, height: out.getSize().height }; };
  const shell = async () => { if (process.platform !== 'win32' && process.platform !== 'darwin') return null; try { return fromImage(await nativeImage.createThumbnailFromPath(p, { width: W, height: 480 })); } catch (e) { return null; } };
  const own = async () => { try { return await engine.call('preview', { path: p, width: W }, 12000); } catch (e) { return null; } };
  let out = null;
  if (IMAGE_EXT.has(ext) && st.size < 40e6) out = fromImage(nativeImage.createFromPath(p));
  if (!out && RENDER_FIRST.has(ext)) out = (await own()) || (await shell());
  if (!out) out = await shell();
  previewCache.set(key, out); if (previewCache.size > 40) previewCache.delete(previewCache.keys().next().value);
  return out;
}
ipcMain.handle('gofer:preview', async (_e, id) => {
  const prop = proposalPaths.get(id); if (!prop) return null;
  const t0 = Date.now(); const out = await makePreview(prop.path);
  log.debug('preview', path.basename(prop.path), out ? (out.kind || out.note) : 'none', (Date.now() - t0) + 'ms');
  return out;
});

ipcMain.handle('gofer:decide', async (_e, d) => {
  if (!d || !d.id) return;
  const p = proposalPaths.get(d.id);
  // you never looked, and the session is still on: he sets it down in the nest instead of throwing it away
  if (d.outcome === 'unseen' && live.on && p) { toNest(p); pushShelf(); return; }
  if (/~\d$/.test(d.id) && p) { log.outcome(d.id.replace(/~\d$/, ''), 'retry'); log.proposal(p); log.debug('[runner-up]', p.name); } // you took another from the card, so the one in his beak was wrong
  log.outcome(d.id, d.outcome);
  engine.call('outcome', { id: d.id, outcome: d.outcome }).catch((e) => log.debug('outcome failed', e.message));
  if (!p) return;
  if (live.on && (d.outcome === 'accept' || d.outcome === 'reveal' || d.outcome === 'carry')) live.kept++;
  if (d.outcome === 'accept') { const err = await shell.openPath(p.path); if (err) log.debug('open failed', err); setTimeout(reassertOverlay, 1500); setTimeout(reassertOverlay, 4000); }
  else if (d.outcome === 'reveal') shell.showItemInFolder(p.path);
});

// ---------- scripted smoke test (GOFER_SMOKE=<outdir>) ----------
async function smokeTest() {
  const out = process.env.GOFER_SMOKE; fs.mkdirSync(out, { recursive: true });
  const shot = async (name) => { try { const img = await win.webContents.capturePage(); fs.writeFileSync(path.join(out, name + '.png'), img.toPNG()); log.debug('[smoke] saved', name); } catch (e) { log.debug('[smoke] shot failed', e.message); } };
  const js = (code) => win.webContents.executeJavaScript(code).catch((e) => log.debug('[smoke] js error', e.message));
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  for (let i = 0; i < 60 && !engineStats.ready; i++) await sleep(500);
  await sleep(1500); await shot('00-idle');
  const t0 = Date.now();
  const q = process.env.GOFER_SMOKE_QUERY || 'how much will the event cost to put on';
  js('window.__gofer.runTrip(\'task\', ' + JSON.stringify(q) + ', [], false)');
  const plan = process.env.GOFER_SMOKE_PLAN ? JSON.parse(process.env.GOFER_SMOKE_PLAN) : [300, 600, 1000, 1500, 2400, 2800, 3200, 3600, 3900];
  for (let i = 0; i < plan.length; i++) { await sleep(Math.max(0, plan[i] - (Date.now() - t0))); await shot(String(i + 1).padStart(2, '0') + '-t' + plan[i]); }
  for (let i = 0; i < 80 && rendererMode !== 'present'; i++) await sleep(100);
  log.debug('[smoke] presenting after', Date.now() - t0, 'ms; mode', rendererMode);
  await shot('07-presenting');
  await sleep(1500); await shot('08-preview');
  await js("document.getElementById('card').classList.add('wide')"); await sleep(600); await shot('09-wide');
  await js("(() => { const k = document.getElementById('cardName'); for (const t of ['mousedown', 'mouseup']) k.dispatchEvent(new MouseEvent(t, { bubbles: true, button: 0 })); })()");
  await sleep(1600);
  // ---- his own idea: he must wait on the perch, stay quiet, and open up only when looked at ----
  const until = async (m, n) => { for (let i = 0; i < (n || 80) && rendererMode !== m; i++) await sleep(100); return rendererMode === m; };
  const cardHidden = () => js("document.getElementById('card').classList.contains('hidden') && document.getElementById('status').classList.contains('hidden')");
  const point = (x, y) => win.webContents.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) });
  const him = () => [zones[0][0] + 36, zones[0][1] + 36];
  const skip = [];
  const uninvited = async () => {
    const res = await engine.call('search', { mode: 'live', title: 'notes', cleanTitle: 'card combination game rules', focusedText: '', clip: '', currentPath: null, exclude: skip.slice() }, 15000);
    if (!res.found) return null; skip.push(res.proposal.path); rememberProposal(res.proposal); return res;
  };
  let res = await uninvited(); pendingAuto = { res, at: Date.now() }; point(300, 500); send('auto-trip', { live: true });
  await sleep(900); await shot('10-slips-out');
  const landed = await until('waiting'); await sleep(2500);
  log.debug('[smoke] uninvited: landed', landed, 'quiet', await cardHidden(), 'mode', rendererMode); await shot('11-waiting');
  { const [x, y] = him(); point(x, y); await sleep(120); point(300, 500); await sleep(700); }
  log.debug('[smoke] brushed past: still waiting', rendererMode === 'waiting');
  { const [x, y] = him(); point(x, y); await sleep(100); point(x + 1, y); }
  log.debug('[smoke] looked: card open', await until('present', 20)); await sleep(700); await shot('12-looked');
  await js("(() => { const k = document.getElementById('cardNo'); for (const t of ['mousedown', 'mouseup']) k.dispatchEvent(new MouseEvent(t, { bubbles: true, button: 0 })); })()");
  log.debug('[smoke] said no: back to rest', await until('idle', 30)); await sleep(500); await shot('13-no-thanks');
  await js('window.__gofer.setHoldMs(1500)'); point(300, 500); await sleep(2600);
  res = await uninvited(); if (res) { pendingAuto = { res, at: Date.now() }; send('auto-trip', { live: true }); log.debug('[smoke] never looked: he landed', await until('waiting')); log.debug('[smoke] never looked: put away', await until('idle', 40)); }
  // ---- undo: "not this one", then "actually, go back" ----
  const press = (id) => js("(() => { const k = document.getElementById('" + id + "'); for (const t of ['mousedown', 'mouseup']) k.dispatchEvent(new MouseEvent(t, { bubbles: true, button: 0 })); })()");
  const nameOf = () => js("document.getElementById('cardName').textContent"), noVerdict = async (n) => { const h = await engine.call('history', { limit: 50 }); return !h.some((r) => r.outcome === 'retry' && path.basename(r.path) === n); };
  await js("window.__gofer.setHoldMs(600000)"); js("window.__gofer.runTrip('task', 'rules for the game', [])"); await sleep(1000); await until('present', 60); await sleep(500);
  const first = await nameOf(); const w0 = (await engine.call('stats')).ranker;
  await press('cardRetry'); await sleep(1200); await until('present', 60); await sleep(700); const second = await nameOf(); await shot('16-second-try');
  const marked = !(await noVerdict(first));
  await press('cardUndo'); await sleep(300); await shot('17-double-take'); await sleep(900); await until('present', 60); await sleep(700); const third = await nameOf(); await shot('18-back-again');
  log.debug('[smoke] undo: brought back', first !== second && third === first, 'was marked', marked, 'mark gone', await noVerdict(first), 'learning restored', JSON.stringify((await engine.call('stats')).ranker) === JSON.stringify(w0), first, second, third);
  await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"); await until('idle', 30); await sleep(1500);
  // ---- listening: he holds the request until told to go ----
  send('listen', {}); await until('ask', 20); await sleep(900); await shot('19-listening');
  await js("(() => { const i = document.getElementById('askInput'); i.value = 'market budget'; i.dispatchEvent(new Event('input', { bubbles: true })); i.blur(); })()"); await sleep(3000); await shot('20-holding');
  const holding = rendererMode === 'ask' && await js("window.__gofer.pose() === 'ready' && document.getElementById('ask').classList.contains('held') && !document.getElementById('ask').classList.contains('hidden')");
  send('listen', {}); await sleep(900); const off = rendererMode === 'trip'; await until('present', 80); await sleep(600);
  log.debug('[smoke] listen key: held the request', holding, 'left when told', off, 'brought', await nameOf());
  await js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))"); await until('idle', 30); await sleep(2600); await shot('21-back-on-his-belly');
  log.debug('[smoke] at rest he lies down', await js("window.__gofer.pose()"));
  // ---- asleep: passing over him, resting on him, calling him ----
  const pose = () => js('window.__gofer.pose()'), sleepNow = async () => { point(300, 500); await js("window.__gofer.play('doze')"); await sleep(2600); };
  await sleepNow(); await shot('22-asleep'); { const [x, y] = him(); point(x, y); await sleep(250); } const eye = await pose(); point(300, 500); await sleep(1300); const back = await pose();
  await sleepNow(); { const [x, y] = him(); point(x, y); await sleep(60); point(x + 1, y); } await sleep(2050); const stretching = await pose(); await shot('23-stretch-and-yawn'); await sleep(2100); const up = await pose(); point(300, 500);
  await sleepNow(); send('listen', {}); await sleep(200); const called = await pose(), box = await js("!document.getElementById('ask').classList.contains('hidden')"); await shot('24-woken-by-a-call'); await sleep(1100); const after = await pose();
  log.debug('[smoke] asleep: passed over', eye, back, '| rested on', stretching, up, '| called', called, after, 'box at once', box);
  await js("document.getElementById('askInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await sleep(1500);
  // ---- a scratch: quick strokes up and down on him ----
  await sleep(1500); const scr = () => js('window.__gofer.scratch()'), [bx, by] = him();
  for (let y = by - 80; y <= by + 80; y += 8) { point(bx, y); await sleep(12); } const crossed = await scr();
  const strokes = async (ms, at) => { const t1 = Date.now(); while (Date.now() - t1 < ms) { point(bx + 2, by + (at || 0) + Math.round(Math.sin((Date.now() - t1) / 45) * 10)); await sleep(10); } };
  setFeature('hum', true); await sleep(200); let loudest = 0; for (let i = 0; i < 6; i++) { await strokes(250); loudest = Math.max(loudest, (await scr()).loud); } const s1 = await scr(), p1 = await pose(), cur = await js("getComputedStyle(document.getElementById('stage')).cursor"); await shot('25-scratch'); await strokes(700, -16); await shot('26-scratch-on-the-head');
  point(300, 500); await sleep(700); const s2 = await scr(), p2 = await pose(); await sleep(5200);
  setFeature('hum', false); await sleep(200); let loudest3 = 0; for (let i = 0; i < 5; i++) { await strokes(240); loudest3 = Math.max(loudest3, (await scr()).loud); } const s3 = await scr(); point(300, 500); await sleep(600); await sleep(1600);
  log.debug('[smoke] scratch: crossing starts nothing', !crossed.on, 'scratching', s1.on, p1, 'cursor', cur, 'notes', s1.notes, 'sound', loudest > 0.05, loudest, '| hand gone', !s2.on, p2, '| muted', s3.on, 'notes', s3.notes, 'sound', loudest3 > 0, '| nothing opened', rendererMode === 'idle');
  // ---- the nest ----
  skip.length = 0; setLive(true);
  for (let i = 0; i < 3; i++) { const r = await uninvited(); if (r) toNest(r.proposal); } pushShelf(); await sleep(900); await shot('14-nest');
  log.debug('[smoke] nest: eggs', live.shelf.length, 'names hidden', await js("document.getElementById('shelf').classList.contains('hidden')"));
  { const [x, y] = him(); point(x, y); await sleep(500); await shot('15-nest-open'); }
  log.debug('[smoke] nest: names shown on look', !(await js("document.getElementById('shelf').classList.contains('hidden')")));
  setLive(false); await sleep(600); point(300, 500); await sleep(900);
  // ---- the panel: a real click on a real switch ----
  openPanel(true); await sleep(1800);
  const pjs = (code) => panel.webContents.executeJavaScript(code).catch((e) => log.debug('[smoke] panel js error', e.message));
  const pshot = async (name) => { try { const img = await panel.webContents.capturePage(); fs.writeFileSync(path.join(out, name + '.png'), img.toPNG()); } catch (e) { log.debug('[smoke] shot failed', e.message); } };
  const states = () => pjs("JSON.stringify(Object.fromEntries([...document.querySelectorAll('input[data-key]')].map((i) => [i.dataset.key, i.checked])))");
  log.debug('[smoke] panel: starts as', await states()); await pshot('30-panel');
  const flip = async (key) => { const r = await pjs("(() => { const i = document.querySelector('[data-key=" + key + "]'); i.scrollIntoView({ block: 'center' }); const b = i.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()"); for (const type of ['mouseDown', 'mouseUp']) panel.webContents.sendInputEvent({ type, x: Math.round(r[0]), y: Math.round(r[1]), button: 'left', clickCount: 1 }); await sleep(500); };
  await flip('talk'); await flip('searchLog'); log.debug('[smoke] panel: after two clicks', await states(), 'saved', JSON.stringify([settings.own.talk, settings.own.searchLog]));
  nativeTheme.themeSource = 'dark'; await sleep(400); await pshot('31-panel-dark'); nativeTheme.themeSource = 'system'; panel.close(); await sleep(500);
  // ---- Talk: hold the key, say it, let go; the microphone is a recording (tests/voice) ----
  send('listen-down', {}); await sleep(120); send('listen-up', {}); await sleep(500);
  log.debug('[smoke] talk: a tap only opens the box', rendererMode === 'ask' || (await js('!!window.__gofer.ask()')), 'mic stayed off', !(await js('window.__gofer.ask().mic'))); await js("document.getElementById('askInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await sleep(1400);
  send('listen-down', {}); await sleep(1600); await shot('32-hearing'); const micOn = await js('window.__gofer.ask() && window.__gofer.ask().mic'); await sleep(2100); send('listen-up', {});
  for (let i = 0; i < 100 && !(await js("(window.__gofer.ask() || { ear: '' }).ear.startsWith('Did I') || (window.__gofer.ask() || { ear: '' }).ear.startsWith('I didn')")); i++) await sleep(150);
  const said = await js('window.__gofer.ask()'); await sleep(300); await shot('33-heard'); await sleep(1500);
  log.debug('[smoke] talk: mic on while held', micOn, 'off after', said && !said.mic, 'heard', JSON.stringify(said && said.text), 'still waiting for go', rendererMode === 'ask', '|', said && said.ear);
  await press('askGo'); for (let i = 0; i < 90 && !setInNest; i++) await sleep(100); await sleep(1400); log.debug('[smoke] talk: brought', setInNest ? setInNest.items.map((p) => p.name).join(', ') : 'nothing');
  await js("(() => { const k = document.querySelector('.shelf-acts .clear'); for (const t of ['mousedown', 'mouseup']) k.dispatchEvent(new MouseEvent(t, { bubbles: true, button: 0 })); })()"); await sleep(1500); log.debug('[smoke] set: put away', !setInNest);
  js("window.__gofer.runTrip('task', 'riverfest run of show', [])"); await sleep(1000); await until('present', 80); await sleep(700); await shot('34-ready-to-carry');
  // ---- Carry: the drag itself is Windows' job (see click-test.ps1); here, that the right file is handed to it ----
  const dragged = []; const realDrag = win.webContents.startDrag; win.webContents.startDrag = (o) => dragged.push(o);
  point(300, 500); await js("document.getElementById('cardHead').dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true }))"); await sleep(400); await shot('35-carrying'); await until('idle', 60);
  log.debug('[smoke] carry: handed over', dragged.length === 1 && dragged[0].files.length === 1 && path.basename(dragged[0].file) === 'Riverfest_run_of_show.docx' && !dragged[0].icon.isEmpty(), 'counted', (await engine.call('history', { limit: 3 })).some((r) => r.outcome === 'carry'));
  await sleep(1600);
  // ---- The Set ----
  send('listen', {}); await until('ask', 20); await sleep(300); await js("document.getElementById('askInput').value = 'bring me the harvest market stuff'"); await press('askGo'); await sleep(2900); await shot('36-carrying-a-stack');
  for (let i = 0; i < 60 && !setInNest; i++) await sleep(100); await sleep(1400); await shot('37-the-set');
  const setNames = setInNest ? setInNest.items.map((p) => p.name) : [];
  log.debug('[smoke] set: laid out', !(await js("document.getElementById('shelf').classList.contains('hidden')")), 'files', setNames.length, setNames.join(', '));
  await js("document.querySelector('.shelf-head.set').dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true }))"); send('noop', {}); await sleep(1700);
  log.debug('[smoke] set: all of it can be carried', dragged.length === 2 && dragged[1].files.length === setNames.length, 'nest empty after', !setInNest); win.webContents.startDrag = realDrag;
  js("window.__gofer.runTrip('set', 'harvest market stuff', [], { subject: 'harvest market' })"); await sleep(1000); for (let i = 0; i < 80 && !setInNest; i++) await sleep(100); await sleep(1200);
  const opened = [], realOpen = shell.openPath; shell.openPath = async (p) => { opened.push(path.basename(p)); return ''; };
  await js("(() => { const k = document.querySelector('.shelf-acts .all'); for (const t of ['mousedown', 'mouseup']) k.dispatchEvent(new MouseEvent(t, { bubbles: true, button: 0 })); })()"); await sleep(900); shell.openPath = realOpen;
  log.debug('[smoke] set: one click opened', opened.length, 'of', setNames.length); await sleep(1500);
  { const f = new URL(feedbackUrl()), q = [...f.searchParams.keys()].sort().join(); log.debug('[smoke] feedback: carries', q, '|', f.searchParams.get('numbers'), '| no paths', !/[\\/]|\.(docx|xlsx|md|txt|pdf)/i.test(f.searchParams.get('numbers') + f.searchParams.get('setup')), 'in the menu', buildMenu().items.some((i) => i.label === 'Send feedback…')); }
  // ---- the one offer: after ten kept files, inside the box you opened, once ----
  for (let i = 0; i < 2; i++) { const g = await engine.call('gather', { subject: 'harvest market' }); for (const p of g.set.items) await recordOutcome(p.id, 'accept'); }
  const offered = () => js("!document.getElementById('offer').classList.contains('hidden')");
  send('listen', {}); await until('ask', 20); await sleep(900); const o1 = await offered(); await shot('38-the-offer'); await js("document.getElementById('askInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))"); await sleep(1300);
  send('listen', {}); await until('ask', 20); await sleep(900); const o2 = await offered(); await js("document.getElementById('askInput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))");
  log.debug('[smoke] offer: shown once', o1 && !o2, 'still off until you say so', !settings.get('autoMode'));
  await refreshStats();
  log.debug('[smoke] stats', JSON.stringify({ count: engineStats.count, semantic: engineStats.semantic, embedded: engineStats.embeddedChunks, summary: engineStats.summary }));
  try { await smokeEveryday({ shot, sleep, until, point, him, press, panelShot: (n) => pshot(n) }); } catch (e) { log.debug('[smoke] everyday stopped:', e.stack || e.message); }
  app.quit();
}
/* the second half: runners-up, stepping out, shortcuts, folders, crashes and the report */
async function smokeEveryday({ shot, sleep, until, point, him, press, panelShot }) {
  // a window that has crashed never answers, so no question waits for ever
  const js = (code) => (win && !win.isDestroyed() ? Promise.race([win.webContents.executeJavaScript(code).catch((e) => log.debug('[smoke] js error', e.message)), sleep(8000).then(() => null)]) : Promise.resolve(null));
  const still = await js("matchMedia('(prefers-reduced-motion: reduce)').matches"); log.debug('[smoke] this PC asks for less motion:', still);
  const opened = [], realOpen = shell.openPath; shell.openPath = async (p) => { opened.push(path.basename(p)); return ''; };
  const ask = async (q) => { await until('idle', 120); await sleep(300); js('window.__gofer.runTrip(\'task\', ' + JSON.stringify(q) + ', [])'); await sleep(1000); const ok = await until('present', 100); await sleep(700); return ok; };
  const name = () => js("document.getElementById('cardName').textContent"), esc = () => js("document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))");
  const shown = () => !!win && win.isVisible(), wait = async (f, ms) => { const t = Date.now(); while (Date.now() - t < ms) { if (await f()) return true; await sleep(60); } return false; };
  // runners-up
  point(300, 500); await ask('harvest market'); const first = await name(), list = await js('window.__gofer.others()'); await shot('40-runners-up');
  await js("(() => { const k = document.querySelectorAll('#cardOthers .other')[0]; for (const t of ['mousedown', 'mouseup']) k.dispatchEvent(new MouseEvent(t, { bubbles: true, button: 0 })); })()"); await sleep(900);
  const h = await engine.call('history', { limit: 4 }), verdict = (n) => (h.find((r) => path.basename(r.path) === n) || {}).outcome;
  log.debug('[smoke] runners-up: listed', list.length, 'opened the one clicked', opened.length === 1 && opened[0] === list[0], 'it was right', verdict(list[0]) === 'accept', 'the first was not', verdict(first) === 'retry');
  // full screen
  await until('idle', 60); await sleep(600); context.emit('fullscreen', { on: true, rect: null }); const left = await wait(() => !shown(), 2500); await sleep(500); const parked = await js('window.__gofer.out()');
  listenPressed(); listenReleased(); const came = await wait(() => shown() && rendererMode === 'ask', 2500); await sleep(500); await shot('41-called-in');
  await js("(() => { const i = document.getElementById('askInput'); i.value = 'market budget'; i.dispatchEvent(new Event('input', { bubbles: true })); })()"); await press('askGo'); const did = await until('present', 90); await sleep(3200); const stayed = shown(); await esc(); const again = await wait(() => !shown(), 6000);
  context.emit('fullscreen', { on: false, rect: null }); const back = await wait(shown, 2500); await sleep(3200); await shot('42-back');
  log.debug('[smoke] full screen: he left', left, 'and stopped drawing', !!parked && parked.gone && parked.parked, 'came when called', came, 'did the job', did, 'stayed while I looked', stayed, 'left again', again, 'back when it ended', back, await js('window.__gofer.pose()'));
  // step out, come back
  const say = () => buildMenu().items.map((i) => i.label).filter((l) => /Step out|Come back/.test(l)).join(); const before = say(); buildMenu().items.find((i) => i.label === 'Step out for an hour').click(); await sleep(900); await shot('43-stepping-out'); const flew = shown() || still; // asked for less motion, he's simply gone
  const went = await wait(() => !shown(), 4000), during = say();
  buildMenu().items.find((i) => i.label === 'Come back now').click(); const home = await wait(shown, 1500); await sleep(900); await shot('44-coming-back'); await sleep(2200); log.debug('[smoke] step out: menu', before, '/', during, 'flew off first', flew, 'gone', went, 'back at once', home, 'resting', await js('window.__gofer.state()'), await js('window.__gofer.where()[4]'));
  // shortcuts, in the real panel with real key presses
  openPanel(); await sleep(1500); const pjs = (c) => panel.webContents.executeJavaScript(c).catch((e) => log.debug('[smoke] panel js error', e.message)), pick = (w) => pjs("(() => { const b = document.querySelector('.keyrow[data-which=" + w + "] .keybtn'); b.scrollIntoView({ block: 'center' }); b.focus(); b.click(); })()"), row = (w) => pjs("(() => { const r = document.querySelector('.keyrow[data-which=" + w + "]'), x = r.querySelector('.warn'); return [r.querySelector('.keybtn').textContent, x.hidden ? '' : x.textContent]; })()");
  const keys = async (k, mods) => { panel.webContents.sendInputEvent({ type: 'keyDown', keyCode: k, modifiers: mods }); panel.webContents.sendInputEvent({ type: 'keyUp', keyCode: k, modifiers: mods }); await sleep(400); };
  panel.focus(); await pick('listenKey'); await sleep(300); await panelShot('45-panel-choosing'); await keys('C', ['control']); const no = await row('listenKey'); await keys('L', ['control', 'alt']); const dup = await row('listenKey'); await keys('K', ['control', 'alt']); const yes = await row('listenKey');
  log.debug('[smoke] shortcut: Ctrl+C refused', /two of/.test(no[1]), 'the other one refused', /already starts a live session/.test(dup[1]), 'changed to', yes[0], 'saved', settings.own.listenKey, 'he says', await js("window.__gofer.key()"), 'registered', globalShortcut.isRegistered('CommandOrControl+Alt+K') && !globalShortcut.isRegistered('CommandOrControl+Alt+B'));
  await pick('listenKey'); await sleep(200); await keys('Escape', []); const kept = await row('listenKey'), realTake = SHORTCUTS.listenKey; log.debug('[smoke] shortcut: Esc changes nothing', kept[0] === yes[0] && !!panel && keyOk.listenKey, typeof realTake === 'function');
  const reg = globalShortcut.register; globalShortcut.register = () => false; await pick('listenKey'); await sleep(200); await keys('J', ['control', 'alt']); const busy = await row('listenKey'); await keys('Escape', []); await sleep(300); const warn = await row('listenKey'); keyOk.said = null; settings.set('keyWarned', null); takeKeys(); await sleep(400); const told = await js("document.getElementById('status').textContent"); await panelShot('46-panel-taken'); await shot('47-key-taken'); globalShortcut.register = reg; takeKeys(); await sleep(300); const fine = await row('listenKey');
  log.debug('[smoke] shortcut: taken by another program', /already uses Ctrl\+Alt\+J/.test(busy[1]), 'the panel warns', /Another program/.test(warn[1]), 'he says so', /already uses Ctrl\+Alt\+K/.test(told) && /Choose another/.test(told), 'and it mends itself', fine[1] === '');
  // folders
  const docs = settings.get('roots')[0], games = path.join(docs, 'Games'), count = () => (folderCounts.get(docs) || {}).count, c0 = count(); await pjs("document.getElementById('where').scrollIntoView()"); await sleep(300); await panelShot('48-panel-folders');
  const diary = fs.readFileSync(log.debugFile, 'utf8'); await addNever([games]); await sleep(500); const wiped = !/asteroid|card_game/.test(fs.readFileSync(log.debugFile, 'utf8')); fs.writeFileSync(log.debugFile, diary + fs.readFileSync(log.debugFile, 'utf8')); const c1 = count(), found = await engine.call('search', { mode: 'task', task: 'asteroid roguelike towers' }), gone = !found.found || !under(found.proposal.path, games); await addFolder([path.join(games, 'Art')]); const note = folderNote; await pjs("document.getElementById('never').scrollIntoView({ block: 'center' })"); await sleep(300); await panelShot('49-panel-never');
  const shownNever = await pjs("[...document.querySelectorAll('#never li b')].map((b) => b.textContent).join()"); panelAsk('never-remove', games); await wait(async () => { await countFolders(); return count() === c0; }, 9000);
  log.debug('[smoke] folders: counted', c0, 'fewer after', c1 < c0, 'brings nothing from it', gone, 'listed', shownNever, 'explains', /never to look/.test(note), 'logs cleared', wiped, 'all back', count() === c0);
  nativeTheme.themeSource = 'dark'; await sleep(300); await pjs("document.getElementById('shortcuts').scrollIntoView()"); await sleep(200); await panelShot('50-panel-dark-lower'); nativeTheme.themeSource = 'system'; panel.close(); await sleep(400);
  // his window crashes
  log.debug('[smoke] ending his window, as Task Manager or a crash would'); const old = win; process.kill(old.webContents.getOSProcessId()); const fellAt = Date.now(), reborn = await wait(() => win && win !== old && win.isVisible(), 40000), cs = Math.round((Date.now() - fellAt) / 1000); /* at once where the system says so; on Windows it took the watchdog */ await sleep(1700); const sorry = await js("document.getElementById('status').textContent"); await shot('51-fell-off'); const works = await ask('market budget'), which = await name(); await esc(); await until('idle', 60);
  log.debug('[smoke] crash: a new window', reborn, 'after', cs, 's, says', JSON.stringify(sorry), 'and works', works && which === 'market_budget.xlsx');
  // his window freezes: nothing announces that, so the watchdog has to notice
  const stuck = win, t0 = Date.now(); stuck.webContents.executeJavaScript('for (;;) {}').catch(() => {}); const thawed = await wait(() => win && win !== stuck && win.isVisible(), 45000), took = Math.round((Date.now() - t0) / 1000); await sleep(2500);
  const works2 = await ask('market budget'); await esc(); await until('idle', 60); log.debug('[smoke] freeze: noticed', thawed, 'after', took, 's, and he works again', works2, '| never a false alarm', health.events.filter((e) => /window/.test(e.what)).reduce((n, e) => n + (e.times || 1), 0) === 2);
  // his search crashes while I'm asking, and again over one file
  const pid = engine.child.pid; await sleep(300); process.kill(pid); await sleep(80); const through = await ask('riverfest run of show'), brought = await name(); await esc(); await until('idle', 60);
  const poison = path.join(docs, 'Projects', 'podcast_prep_notes.txt'); const fall = async () => { const was = engine.child; engine.reading = poison; was.kill(); await wait(() => engine.child && engine.child !== was && engine.child.pid, 8000); await sleep(400); }; await fall(); const once = settings.get('nameOnly').length; await fall(); const r2 = await engine.call('search', { mode: 'task', task: 'market budget' });
  log.debug('[smoke] search crash: the question survived', through && /Riverfest_run_of_show/.test(brought), brought, 'the file that did it is left closed', once === 0 && settings.get('nameOnly').length === 1 && settings.get('nameOnly')[0] === poison, 'searching again', r2.found);
  // what you copied, as a hint (and only in memory)
  await clipboard.writeText('numbat shopping list for the lighthouse'); await sleep(2000); log.debug('[smoke] copied: he sees it', context.snapshot().clip === 'numbat shopping list for the lighthouse');
  // the report
  await copyReport(); await sleep(500); await shot('52-report-copied'); const text = await clipboard.readText(), names = [...proposalPaths.values()].map((p) => p.name); fs.writeFileSync(path.join(process.env.GOFER_SMOKE, 'problem-report.txt'), text);
  log.debug('[smoke] report: has the crashes', /window crashed/.test(text) && /search stopped/.test(text), 'the version', text.includes(app.getVersion()), 'no file names', !names.some((n) => text.includes(n)) && !/podcast|budget|harvest|riverfest/i.test(text), 'no folders', !text.includes(path.basename(docs)) && !text.includes(require('os').homedir() + path.sep), 'in the menu', buildMenu().items.some((i) => i.label === 'Copy problem report'), 'not taken for your work', !context.clips.some((c) => /problem report/.test(c.text)));
  shell.openPath = realOpen;
}

// ---------- boot ----------
/* Dodo used to be called Skitter, and before that Gofer. On his first launch he picks up where the old one left off:
   index, learning and settings move over, "start with Windows" keeps whatever you had chosen, and the old copy is
   uninstalled. Runs once: a data folder that already holds gofer.db is never touched. */
const OLD_NAMES = ['Skitter', 'Gofer'];
const RUN_KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Run';
let carriedAutostart = null; // null: nothing carried over; true/false: the old copy's choice
function migrateFromOldNames() {
  if (process.env.GOFER_USERDATA) return;
  try {
    const { execFileSync, spawn } = require('child_process');
    const newDir = app.getPath('userData'), win32 = process.platform === 'win32';
    const old = OLD_NAMES.find((n) => fs.existsSync(path.join(app.getPath('appData'), n, 'gofer.db')));
    if (!old || fs.existsSync(path.join(newDir, 'gofer.db'))) return;
    const oldDir = path.join(app.getPath('appData'), old);
    if (win32 && app.isPackaged) for (const n of OLD_NAMES) { try { execFileSync('taskkill', ['/IM', n + '.exe', '/F'], { stdio: 'ignore', windowsHide: true }); } catch (e) {} }
    fs.mkdirSync(newDir, { recursive: true });
    for (const f of fs.readdirSync(oldDir)) {
      const from = path.join(oldDir, f), to = path.join(newDir, f);
      if (fs.existsSync(to)) continue;
      // run from source, he only borrows a copy: the installed app keeps its own data
      try { if (!app.isPackaged) throw new Error('copy'); fs.renameSync(from, to); } catch (e) { try { fs.cpSync(from, to, { recursive: true }); } catch (_) {} }
    }
    if (!win32 || !app.isPackaged) return;
    carriedAutostart = false;
    for (const n of OLD_NAMES) for (const v of [n, 'electron.app.' + n, 'com.mrinteractive.' + n.toLowerCase()]) {
      try { execFileSync('reg', ['query', RUN_KEY, '/v', v], { stdio: 'ignore', windowsHide: true }); carriedAutostart = true; execFileSync('reg', ['delete', RUN_KEY, '/v', v, '/f'], { stdio: 'ignore', windowsHide: true }); } catch (e) {}
    }
    for (const n of OLD_NAMES) {
      const un = path.join(process.env.LOCALAPPDATA || '', 'Programs', n, 'Uninstall ' + n + '.exe');
      if (fs.existsSync(un)) spawn(un, ['/S'], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    }
  } catch (e) { /* best effort */ }
}

app.whenReady().then(async () => {
  // Chromium would fetch a spelling dictionary from Google before the first window opens. Nothing here spell-checks, and nothing goes online but the update check.
  { const ses = require('electron').session.defaultSession; ses.setSpellCheckerLanguages([]); ses.setSpellCheckerEnabled(false); }
  try {
    migrateFromOldNames();
    settings = new Settings(userFile('settings.json'));
    log = new Log(app.getPath('userData')); health = new Health(userFile('health.json'));
    unclean = fs.existsSync(userFile('running')); if (unclean) health.note('The last time he ran, he ended without closing properly'); try { fs.writeFileSync(userFile('running'), ''); } catch (e) {}
    log.debug('Dodo starting', app.getVersion(), process.platform, 'userData=' + app.getPath('userData'));
    { // Windows' own idea of Documents / Desktop / Downloads, which follows OneDrive redirection; replaces the old guessed default
      const home = require('os').homedir();
      const legacy = [path.join(home, 'Documents'), path.join(home, 'Desktop')];
      const roots = settings.get('roots') || [];
      if (roots.length === legacy.length && roots.every((r, i) => r === legacy[i])) {
        const known = ['documents', 'desktop', 'downloads'].map((k) => { try { return app.getPath(k); } catch (e) { return null; } }).filter((p) => p && fs.existsSync(p));
        const uniq = [...new Set(known)];
        if (uniq.length) { settings.set('roots', uniq); log.debug('folders:', uniq.join(' | ')); }
      }
    }
    try { fs.unlinkSync(userFile('index.json')); } catch (e) {} // pre-0.2 index format

    context = new Context({ clipboard, shell, helperScript: path.join(__dirname, 'winhelper.ps1'), log: (...a) => log.debug('[ctx]', ...a) });
    engine = new EngineClient();
    if (process.env.GOFER_ROOTS) settings.just = { roots: process.env.GOFER_ROOTS.split(path.delimiter) }; // tests and development: for this run only
    engine.start(() => ({ dbFile: userFile('gofer.db'), modelDir: modelDir(), traceFile: traceFile(), roots: settings.get('roots'), never: settings.get('never'), nameOnly: settings.get('nameOnly'),
      semantic: !!settings.get('semantic'), autoTarget: settings.get('autoTargetPrecision'), maxEmbedChunks: settings.get('maxEmbedChunks') }))
      .then(heard).catch((e) => { log.debug('engine init failed', e.message); health.note('His search could not start', e.message); });

    context.on('foreground', onForeground);
    context.on('fullscreen', (f) => { away.rect = f.on ? f.rect || 'here' : null; if (!f.on) away.stay = false; log.debug('[full]', f.on ? 'something is full screen' + (fullHere() ? ' on his screen' : ' on another screen') : 'over'); presence(); });
    context.on('opened', (items) => engine.call('opened', { items }).catch(() => {}));
    context.start();

    createOverlay();
    try { createTray(); } catch (e) { log.debug('tray failed', e.message); }
    screen.on('display-metrics-changed', relayout);
    screen.on('display-added', relayout);
    screen.on('display-removed', relayout);

    setInterval(autoCheck, 4000); setInterval(presence, 500); setInterval(watchdog, 5000);
    setInterval(() => { if (live.on) liveCheck(); }, 1500);
    if (process.env.GOFER_LIVE) setTimeout(() => setLive(true), 1500);
    // B for bird: he gets up and listens; press it again to send him off with what you typed
    setTimeout(takeKeys, process.env.GOFER_SMOKE ? 0 : 400); setInterval(takeKeys, 60000);
    setupUpdates();
    setInterval(() => engine.call('rescan', {}).catch(() => {}), 6 * 3600 * 1000); // safety net behind the folder watcher
    if (carriedAutostart != null && !IS_STORE && !process.env.GOFER_SMOKE) app.setLoginItemSettings({ openAtLogin: carriedAutostart });
    if (settings.get('firstRun')) {
      // he introduces himself with what he can do, and asks whether to be there at log-in instead of deciding it for you
      if (!process.env.GOFER_USERDATA || process.env.GOFER_PANEL) setTimeout(() => openPanel(true), 1200);
      setTimeout(() => settings.set('firstRun', false), 15000);
    }
  } catch (e) {
    try { log.debug('boot failed', e.stack || e.message); } catch (_) {}
    dialog.showErrorBox('Dodo could not start', String(e.stack || e.message)); app.quit();
  }
});

app.on('second-instance', () => { come(); send('ask', {}); });
app.on('child-process-gone', (_e, d) => { if (health && d.type !== 'Utility' && d.reason !== 'clean-exit' && d.reason !== 'killed') health.note('A helper process stopped', d.type + ', ' + d.reason); });
process.on('uncaughtException', (e) => { try { log.debug('main uncaught', e.stack || e.message); health.note('Something went wrong inside him', e.stack || e.message); } catch (_) {} });
process.on('unhandledRejection', (e) => { try { log.debug('main unhandled', (e && e.stack) || String(e)); health.note('Something went wrong inside him', (e && e.stack) || e); } catch (_) {} });
function tidyExit() { try { fs.unlinkSync(userFile('running')); } catch (e) {} }
app.on('window-all-closed', () => { /* tray app: keep running */ });
app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch (e) {} });
app.on('before-quit', () => { app.isQuitting = true; tidyExit(); if (context) context.stop(); ears.close(); if (engine) engine.call('shutdown', {}, 2000).catch(() => {}); });
