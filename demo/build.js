/* Build the browser demo: the app's own page, bird and panel, with a pretend computer behind them (mock.js).
     node demo/build.js */
const fs = require('fs'), path = require('path');
const r = (p) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
let html = r('demo/template.html');
const page = r('src/renderer/index.html'), overlay = page.slice(page.indexOf('<div id="hello"'), page.indexOf('<script src='));
const safe = (js) => js.replace(/<\/script/gi, '<\\/script');
const panel = r('src/renderer/panel.html').replace(/<meta http-equiv[^>]*>/, '').replace(/<link rel="stylesheet"[^>]*>/, () => '<style>' + r('src/renderer/panel.css') + '</style>')
  .replace('<script src="creature.js"></script>', () => '<script>window.gofer = window.parent.gofer;</' + 'script><script>' + r('src/renderer/creature.js') + '</' + 'script>').replace('<script src="panel.js"></script>', () => '<script>' + r('src/renderer/panel.js') + '</' + 'script>');
const parts = { CSS: r('src/renderer/style.css'), OVERLAY: overlay.trim(), LIBS: [r('src/tokenize.js'), r('src/search.js'), r('src/setwords.js'), r('src/renderer/creature.js')].join('\n'),
  MOCK: r('demo/mock.js'), RENDERER: r('src/renderer/renderer.js'), DEMO: 'const PANEL_PAGE = ' + safe(JSON.stringify(panel)) + ';\n' + r('demo/demo.js') };
for (const k in parts) html = html.replace('{{' + k + '}}', () => parts[k]);
fs.writeFileSync(path.join(__dirname, 'dodo-demo.html'), html);
console.log('built', html.length, 'bytes');
