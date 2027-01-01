/* Build the browser demo: the app's own page, bird and panel, with a pretend computer behind them (mock.js).
     node demo/build.js     → docs/demo.html, and docs/creature.js for the download page and the guide */
const fs = require('fs'), path = require('path');
const r = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let html = r('demo/template.html');
const page = r('src/renderer/index.html'), overlay = page.slice(page.indexOf('<div id="hello"'), page.indexOf('<script src='));
const safe = (js) => js.replace(/<\/script/gi, '<\\/script');
// the panel talks to the page around it by message, so it works however the demo is embedded
const BRIDGE = `(() => { const fns = [], wait = []; window.addEventListener('message', (e) => { if (e.source !== parent || !e.data || !e.data.panel) return; wait.splice(0).forEach((f) => f(e.data.panel)); fns.forEach((f) => f(e.data.panel)); });
  const say = (m) => parent.postMessage({ dodo: m }, '*'); window.gofer = { panelGet: () => new Promise((f) => { wait.push(f); say({ get: 1 }); }), panelSet: (key, on) => say({ key, on }), panelDo: (what, arg) => say({ what, arg }), panelKey: async (a) => { if (!a.press) return null; const p = a.press, k = p.keyCode, key = k >= 48 && k <= 90 ? String.fromCharCode(k) : null, mods = [p.ctrl && 'Ctrl', p.alt && 'Alt', p.shift && 'Shift', p.meta && 'Win'].filter(Boolean); if (!key || mods.length < 2) return { error: 'Use two of Ctrl, Alt, Shift and Win with a letter or a number.' }; say({ what: 'key', arg: { which: a.which, name: mods.concat(key).join('+') } }); return { ok: true }; }, on: (ch, fn) => fns.push(fn) }; })();`;
const panel = r('src/renderer/panel.html').replace(/<meta http-equiv[^>]*>/, '').replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + r('src/renderer/panel.css') + '</style>')
  .replace('<script src="creature.js"></script>', () => '<script>' + BRIDGE + '</' + 'script><script>' + r('src/renderer/creature.js') + '</' + 'script>').replace('<script src="panel.js"></script>', () => '<script>' + r('src/renderer/panel.js') + '</' + 'script>');
const parts = { CSS: r('src/renderer/style.css'), OVERLAY: overlay.trim(), LIBS: [r('src/tokenize.js'), r('src/search.js'), r('src/setwords.js'), r('src/renderer/creature.js')].join('\n'),
  MOCK: r('demo/mock.js'), RENDERER: r('src/renderer/renderer.js'), DEMO: 'const PANEL_PAGE = ' + safe(JSON.stringify(panel)) + ';\n' + r('demo/demo.js') };
for (const k in parts) html = html.replace('{{' + k + '}}', () => parts[k]);
// it lives beside the download page (docs/), which draws him with the same code
fs.writeFileSync(path.join(__dirname, '..', 'docs', 'demo.html'), html);
fs.copyFileSync(path.join(__dirname, '..', 'src', 'renderer', 'creature.js'), path.join(__dirname, '..', 'docs', 'creature.js'));
console.log('built', html.length, 'bytes');
