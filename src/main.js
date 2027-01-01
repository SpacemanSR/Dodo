'use strict';
/* Dodo — main process. Owns the overlay window, tray, context sensors and the human-readable log.
   All indexing, search, embeddings and learning live in the engine process (engine/worker.js). */
const { app, BrowserWindow, screen, ipcMain, Tray, Menu, clipboard, shell, dialog, nativeImage, nativeTheme, utilityProcess, globalShortcut } = require('electron');
const path = require('path');
const fs = require('fs');

const { Settings } = require('./settings');
const { Log } = require('./log');
const { Context } = require('./context');

if (!app.requestSingleInstanceLock()) { app.quit(); }
app.setAppUserModelId('com.mrinteractive.dodo');
if (process.env.GOFER_USERDATA) app.setPath('userData', process.env.GOFER_USERDATA); // isolated runs (tests, CI)
const IS_STORE = !!process.windowsStore;   // Microsoft Store build: the Store handles updates and start-up
let update = { state: 'idle', version: null };
app.commandLine.appendSwitch('disable-renderer-backgrounding');

let win = null, tray = null;
let settings, log, context, engine;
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
function showStatus(text) { send('status', { text }); }

// ---------- engine process (RPC) ----------
class EngineClient {
  constructor() { this.seq = 0; this.pending = new Map(); this.child = null; this.restarts = 0; }
  start(initArgs) {
    this.initArgs = initArgs;
    this.child = utilityProcess.fork(path.join(__dirname, 'engine', 'worker.js'), [], { serviceName: 'Dodo Engine', stdio: 'pipe' });
    this.child.stdout && this.child.stdout.on('data', (d) => log.debug('[engine:stdout]', d.toString().trim()));
    this.child.stderr && this.child.stderr.on('data', (d) => { const s = d.toString().trim(); if (s && !/ExperimentalWarning|trace-warnings/.test(s)) log.debug('[engine:stderr]', s); });
    this.child.on('message', (m) => {
      if (m && m.event) {
        if (m.event === 'log') log.debug('[engine]', m.data);
        else if (m.event === 'progress') { engineStats = Object.assign(engineStats, m.data); send('index-progress', m.data); }
        return;
      }
      const p = this.pending.get(m.id); if (!p) return; this.pending.delete(m.id);
      if (m.ok) p.resolve(m.result); else p.reject(new Error(m.error));
    });
    this.child.on('exit', (code) => {
      log.debug('engine exited', code);
      for (const p of this.pending.values()) p.reject(new Error('engine stopped')); this.pending.clear();
      this.child = null;
      if (!app.isQuitting && this.restarts++ < 5) setTimeout(() => this.start(this.initArgs), 2000);
    });
    return this.call('init', initArgs);
  }
  call(cmd, args, timeoutMs) {
    if (!this.child) return Promise.reject(new Error('engine not running'));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { if (this.pending.delete(id)) reject(new Error('engine timeout: ' + cmd)); }, timeoutMs || 30000);
      this.pending.set(id, { resolve: (v) => { clearTimeout(t); resolve(v); }, reject: (e) => { clearTimeout(t); reject(e); } });
      this.child.postMessage({ id, cmd, args });
    });
  }
}

// ---------- overlay window ----------
function targetDisplay() {
  const all = screen.getAllDisplays(); const id = settings.get('displayId');
  return all.find((d) => d.id === id) || screen.getPrimaryDisplay();
}
function createOverlay() {
  const wa = targetDisplay().workArea;
  win = new BrowserWindow({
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
  win.once('ready-to-show', () => { win.showInactive(); if (process.env.GOFER_DEBUG) win.webContents.openDevTools({ mode: 'detach' }); });
  win.on('closed', () => { win = null; });
  win.webContents.on('console-message', (ev) => { if (ev.level === 'error' || ev.level === 'warning' || process.env.GOFER_DEBUG) log.debug('[renderer]', ev.level, ev.message); });
  win.webContents.on('render-process-gone', (_e, d) => log.debug('renderer gone', d.reason));
  if (process.env.GOFER_SMOKE) win.webContents.once('did-finish-load', () => smokeTest());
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
function vkOf(accel) { const k = String(accel || '').split('+').pop(); return /^[A-Za-z0-9]$/.test(k) ? k.toUpperCase().charCodeAt(0) : null; }
function listenPressed() {
  keyAt = Date.now(); if (keyDown) return;
  keyDown = true; send('listen-down', {});
  const vk = vkOf(settings.get('listenKey'));
  if (vk && context.canWatch()) context.watchKey(vk).then(listenReleased);
  else { clearInterval(keyTimer); keyTimer = setInterval(() => { if (Date.now() - keyAt > 650) listenReleased(); }, 80); } // no helper: when the repeats stop
}
function listenReleased() { if (!keyDown) return; keyDown = false; clearInterval(keyTimer); send('listen-up', {}); }
ipcMain.on('gofer:key-up', listenReleased);
function keyName(accel) { return String(accel || '').replace(/CommandOrControl|CmdOrCtrl|Control/i, process.platform === 'darwin' ? 'Cmd' : 'Ctrl'); }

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
const FEEDBACK = 'https://github.com/SpacemanSR/Skitter/issues/new';
function feedbackUrl() {
  const sum = engineStats.summary || {}, un = sum.uninvited || { seen: 0, kept: 0 };
  return FEEDBACK + '?' + new URLSearchParams({ template: 'beta-feedback.yml', version: app.getVersion(), numbers: 'Kept ' + (sum.kept || 0) + ' of ' + (sum.total || 0) + ' fetches. On his own: kept ' + un.kept + ' of the ' + un.seen + ' looked at.',
    setup: (process.platform === 'win32' ? 'Windows ' : process.platform + ' ') + require('os').release() + ', ' + screen.getAllDisplays().length + ' screen(s)' }).toString();
}
function buildMenu() {
  const s = engineStats, sum = s.summary || {}, un = sum.uninvited || { seen: 0, kept: 0, unseen: 0 }, multi = screen.getAllDisplays().length > 1;
  const meaning = s.semantic === 'on' ? (s.chunks ? 'Meaning search: ' + pct(s.embeddedChunks / s.chunks) + ' of passages ready' : 'Meaning search: on')
    : s.semantic === 'off' ? 'Meaning search: off' : s.semantic === 'loading' ? 'Meaning search: getting ready…' : 'Meaning search unavailable';
  return Menu.buildFromTemplate([
    { label: 'Fetch something…', accelerator: listenKeyOk ? settings.get('listenKey') : undefined, registerAccelerator: false, click: () => send('ask', {}) },
    { label: lastFind ? 'Bring back ' + lastFind : 'Bring back the last one', enabled: !!lastFind, click: () => send('undo', {}) },
    { label: live.on ? 'End live session (' + liveSummary() + ')' : 'Start live session', accelerator: 'CommandOrControl+Alt+L', registerAccelerator: false, click: () => setLive(!live.on) },
    { type: 'separator' },
    { label: 'What Dodo can do…', click: () => openPanel() },
    { label: 'He missed a file. Show him which…', click: showMissedFile },
    ...(multi ? [{ label: 'Move Dodo to the screen with the mouse', click: moveToCursorDisplay }] : []),
    { type: 'separator' },
    { label: sum.total ? 'Kept ' + sum.kept + ' of ' + sum.total + ' fetches' : 'No fetches yet', enabled: false },
    // the number that decides whether going on his own is worth it
    ...(settings.get('autoMode') || un.seen || un.unseen ? [{ label: un.seen || un.unseen ? 'On his own: kept ' + un.kept + ' of the ' + un.seen + ' you looked at' + (un.unseen ? ' · ' + un.unseen + ' never looked at' : '') : 'On his own: nothing yet', enabled: false }] : []),
    { label: 'Send feedback…', click: () => shell.openExternal(feedbackUrl()) },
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
  return { on: { carry: !!g('carry'), sets: !!g('sets'), hum: !!g('hum'), talk: !!g('talk') && canTalk(), semantic: !!g('semantic'), autoMode: !!g('autoMode'), live: live.on, searchLog: !!g('searchLog'), autostart: canAutostart() && app.getLoginItemSettings().openAtLogin },
    pace: g('pace'), key: keyName(g('listenKey')), can: { talk: canTalk(), autostart: canAutostart() }, folders: g('roots').map((r) => path.basename(r) || r), kept: sum.kept || 0, total: sum.total || 0, uninvited: sum.uninvited || null, version: app.getVersion() };
}
function pushPanel() { if (panel && !panel.isDestroyed()) panel.webContents.send('gofer:panel', panelState()); }
function openPanel(first) {
  if (panel && !panel.isDestroyed()) { panel.show(); panel.focus(); return; }
  const wa = targetDisplay().workArea, h = Math.min(820, wa.height - 40);
  panel = new BrowserWindow({ width: 560, height: h, x: Math.max(wa.x, wa.x + wa.width - 560 - 130), y: wa.y + Math.round((wa.height - h) / 2), minWidth: 420, minHeight: 420, title: 'What Dodo can do', icon: path.join(__dirname, '..', 'assets', 'icon-256.png'), show: false, autoHideMenuBar: true, maximizable: false, backgroundColor: nativeTheme.shouldUseDarkColors ? '#101a33' : '#ffffff',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, spellcheck: false } });
  panel.setMenu(null); panel.loadFile(path.join(__dirname, 'renderer', 'panel.html'), first ? { query: { first: '1' } } : undefined);
  panel.once('ready-to-show', () => panel && panel.show()); panel.on('closed', () => { panel = null; });
}
ipcMain.handle('gofer:panel-get', async () => { await refreshStats(); return panelState(); });
/* one place that turns anything on or off, whoever asks */
function setFeature(key, on) {
  if (key === 'live') setLive(!!on);
  else if (key === 'autostart') { if (canAutostart()) app.setLoginItemSettings({ openAtLogin: !!on }); }
  else if (key === 'pace') { if (['quick', 'moderate', 'gliding'].includes(on)) settings.set('pace', on); }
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
ipcMain.on('gofer:panel-do', async (_e, what) => { if (what === 'folders') await chooseFolders(); else if (what === 'erase') await eraseNotes(); else if (what === 'log') { const f = traceFile(); if (f && fs.existsSync(f)) shell.openPath(f); } else if (what === 'close' && panel) panel.close(); pushPanel(); });

/* He offers once, when you've kept ten of his files, and only when you've called him anyway. */
ipcMain.handle('gofer:offer', async () => {
  if (settings.get('offered') || settings.get('autoMode')) return null; await refreshStats();
  const kept = (engineStats.summary || {}).kept || 0; if (kept < 10) return null; settings.set('offered', true); return { kept };
});
async function refreshStats() { try { engineStats = Object.assign(engineStats, await engine.call('stats', {}, 5000)); } catch (e) {} }
function createTray() {
  tray = new Tray(trayIcon());
  tray.setToolTip('Dodo: click to fetch, right-click for options');
  tray.on('click', () => send('ask', {}));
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
    if (r.response === 0) { const roots = settings.get('roots').concat([res.folder]); settings.set('roots', roots); engine.call('setRoots', { roots }).catch(() => {}); showStatus('Reading ' + path.basename(res.folder) + '…'); }
  } else dialog.showMessageBox({ type: 'info', message: res.message });
}

/* Rule 3: his notes are yours, so you can burn them. */
async function eraseNotes() {
  const r = await dialog.showMessageBox({ type: 'warning', buttons: ['Erase', 'Cancel'], defaultId: 1, cancelId: 1, message: 'Erase everything Dodo has noted about what you do?',
    detail: 'This removes the history of files you opened, what he brought you, what you turned down, and his logs. It can\u2019t be undone.\n\nThe index of your files stays, and so does his general sense of what\u2019s useful, but he\u2019ll forget which files you said no to.' });
  if (r.response !== 0) return;
  try {
    await engine.call('forget', {}, 60000);
    const t = traceFile() || userFile('searches.log');
    log.forget([t, t.replace(/(\.\w+)?$/, '.old$1')]);
    proposalPaths.clear(); lastRequest = null; lastFind = null; live.seen.clear();
    await refreshStats(); showStatus('Done. I\u2019ve forgotten all of it.');
  } catch (e) { dialog.showMessageBox({ type: 'error', message: 'He couldn\u2019t erase his notes.', detail: e.message }); }
}

async function chooseFolders() {
  const res = await dialog.showOpenDialog({ title: 'Folders Dodo may dig through (these replace the current list: ' + settings.get('roots').map((r) => path.basename(r)).join(', ') + ')', properties: ['openDirectory', 'multiSelections'], defaultPath: app.getPath('documents') });
  if (res.canceled || !res.filePaths.length) return;
  settings.set('roots', res.filePaths);
  engine.call('setRoots', { roots: res.filePaths }).catch(() => {});
}
const forHim = () => ({ holdMin: settings.get('holdMin'), presentTimeoutSec: settings.get('presentTimeoutSec'), eyelineFrac: settings.get('eyelineFrac'), pace: settings.get('pace'), carry: !!settings.get('carry'), sets: !!settings.get('sets'), hum: !!settings.get('hum'), talk: !!settings.get('talk') && canTalk(), key: keyName(settings.get('listenKey')) });
function pushSettings() { send('settings', forHim()); }

// ---------- context → engine ----------
async function onForeground(fg) {
  current = { title: fg.title, path: null };
  try {
    const p = await engine.call('resolveFile', { title: fg.title, recent: context.recent }, 5000);
    if (current.title === fg.title) { current.path = p || null; if (p) engine.call('opened', { path: p, ts: Date.now(), src: 'focus' }).catch(() => {}); }
    if (process.env.GOFER_DEBUG) log.debug('[fg]', fg.process, '|', fg.clean, p ? '→ ' + p : ''); // rule 3: a list of every window you visit is not his to keep
  } catch (e) { /* engine busy or restarting */ }
}
function searchRequest(mode, extra) {
  const snap = context.snapshot();
  return Object.assign({ mode, title: snap.title, cleanTitle: snap.cleanTitle, focusedText: snap.focusedText, clip: snap.clip,
    currentPath: current.title === snap.title ? current.path : null }, extra || {});
}

// ---------- unassigned trips: the search happens first, the flight only delivers it ----------
async function autoCheck() {
  if (live.on) return; // the live session does its own, faster checks
  if (!win || autoBusy || !settings.get('autoMode') || !engineStats.ready || rendererMode !== 'idle') return;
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
    const r = await engine.call('gather', { subject: req.subject, task: req.task }, 20000); lastRequest = Object.assign(searchRequest('task', { task: req.subject }), { exclude: [] });
    if (r.found) r.set.items.forEach(rememberProposal);
    log.debug('gather', JSON.stringify(req.subject), '→', r.found ? r.set.items.map((p) => p.name).join(', ') : 'nothing', '(' + r.ms + 'ms)');
    if (!r.found) return { found: false }; if (r.set.items.length === 1) return { found: true, proposal: r.set.items[0], alternativesLeft: 0 };
    setInBeak = r.set; return { found: true, set: { id: r.set.id, title: r.set.title, count: r.set.items.length } };
  } catch (e) { log.debug('gather failed', e.message); return { found: false, error: e.message }; }
});
ipcMain.on('gofer:set-down', (_e, id) => { if (setInBeak && setInBeak.id === id) { setInNest = setInBeak; setInBeak = null; pushShelf(); } });
ipcMain.on('gofer:set-open', async () => {
  if (!setInNest) return; const items = setInNest.items; setInNest = null; pushShelf(); log.debug('[set] opened', items.length);
  for (const p of items) { recordOutcome(p.id, 'accept-set'); const err = await shell.openPath(p.path); if (err) log.debug('open failed', p.name, err); }
  setTimeout(reassertOverlay, 1500); setTimeout(reassertOverlay, 4000);
});
ipcMain.on('gofer:set-clear', () => { setInNest = null; pushShelf(); });
async function liveCheck() {
  if (!win || live.busy || !engineStats.ready) return;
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
let listenKeyOk = false;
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
  proposalPaths.set(p.id, p); if (proposalPaths.size > 200) proposalPaths.delete(proposalPaths.keys().next().value);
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
  if (!win || win.isDestroyed()) return;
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
    const res = await engine.call('search', request, 20000);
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
  app.quit();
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
    log = new Log(app.getPath('userData'));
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
    engine.start({ dbFile: userFile('gofer.db'), modelDir: modelDir(), traceFile: traceFile(),
      roots: process.env.GOFER_ROOTS ? process.env.GOFER_ROOTS.split(path.delimiter) : settings.get('roots'), semantic: !!settings.get('semantic'), autoTarget: settings.get('autoTargetPrecision'), maxEmbedChunks: settings.get('maxEmbedChunks') })
      .then((st) => { engineStats = Object.assign(engineStats, st); send('index-progress', st); })
      .catch((e) => log.debug('engine init failed', e.message));

    context.on('foreground', onForeground);
    context.on('opened', (items) => engine.call('opened', { items }).catch(() => {}));
    context.start();

    createOverlay();
    try { createTray(); } catch (e) { log.debug('tray failed', e.message); }
    screen.on('display-metrics-changed', relayout);
    screen.on('display-added', relayout);
    screen.on('display-removed', relayout);

    setInterval(autoCheck, 4000);
    setInterval(() => { if (live.on) liveCheck(); }, 1500);
    if (process.env.GOFER_LIVE) setTimeout(() => setLive(true), 1500);
    // B for bird: he gets up and listens; press it again to send him off with what you typed
    try { listenKeyOk = globalShortcut.register(settings.get('listenKey'), listenPressed); if (!listenKeyOk) log.debug('listen key is taken by another app:', settings.get('listenKey')); } catch (e) { log.debug('listen key unavailable', e.message); }
    try { globalShortcut.register('CommandOrControl+Alt+L', () => setLive(!live.on)); } catch (e) { log.debug('live shortcut unavailable', e.message); }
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

app.on('second-instance', () => send('ask', {}));
app.on('window-all-closed', () => { /* tray app: keep running */ });
app.on('will-quit', () => { try { globalShortcut.unregisterAll(); } catch (e) {} });
app.on('before-quit', () => { app.isQuitting = true; if (context) context.stop(); ears.close(); if (engine) engine.call('shutdown', {}, 2000).catch(() => {}); });
