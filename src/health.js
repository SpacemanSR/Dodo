'use strict';
/* What has gone wrong lately, and the report a tester can copy. The report is built from counts, switches and the notes
   below; his log is never copied into it, because the log names files. Every note is scrubbed on the way in. */
const fs = require('fs');
const os = require('os');

const CODE = /(?:[A-Za-z]:[\\/]|file:\/\/\/|\/)[^\n"'<>|]*?[\\/]([\w.-]+\.(?:js|cjs|mjs|html))(?=[:)\s]|$)/g; // his own code: keep "main.js:120"
function scrub(s) {
  let t = String(s == null ? '' : s).replace(CODE, '$1').replace(/\bat ([\w.$<>]+) \((?=[\w.-]+\.(?:js|cjs|mjs)\b)/g, (m, fn) => 'at ' + fn.replace(/\./g, '\u00b7') + ' ('); // "Engine.scan" is a function, not a file
  t = t.replace(/(?:[A-Za-z]:[\\/]|\\\\|file:\/\/)[^\n"'<>|]*/g, '<path>').replace(/(^|[\s('"=:])\/(?:[^\s\/]+\/)+[^\n"']*/g, '$1<path>').replace(/~[\\/][^\n"']*/g, '<path>');
  t = t.replace(/"[^"\n]*"|\u201c[^\u201d\n]*\u201d|'[^'\n]{2,}'/g, '<\u2026>').replace(/[^\s<>"'(]+\.(?!js\b|cjs\b|mjs\b|html\b)[A-Za-z][A-Za-z0-9]{1,4}(?=[\s,;:)]|$)/g, '<file>');
  let me = ''; try { me = os.userInfo().username; } catch (e) {} if (me.length > 2) t = t.split(me).join('<user>');
  return t.replace(/\s+/g, ' ').trim().slice(0, 300);
}

class Health {
  constructor(file) { this.file = file; this.events = []; this.started = Date.now(); try { const a = JSON.parse(fs.readFileSync(file, 'utf8')); if (Array.isArray(a)) this.events = a.filter((e) => e && e.at && e.what).slice(-40); } catch (e) { /* none yet */ } }
  note(what, detail) {
    const d = scrub(detail), last = this.events[this.events.length - 1];
    if (last && last.what === what && last.detail === d && Date.now() - last.at < 3600000) { last.times = (last.times || 1) + 1; last.at = Date.now(); } else this.events.push({ at: Date.now(), what, detail: d });
    this.events = this.events.slice(-40); try { fs.writeFileSync(this.file, JSON.stringify(this.events)); } catch (e) { /* not worth failing over */ }
  }
  /* how often this has happened in the last while */
  lately(what, ms) { return this.events.filter((e) => e.what === what && Date.now() - e.at < ms).reduce((n, e) => n + (e.times || 1), 0); }
  forget() { this.events = []; try { fs.unlinkSync(this.file); } catch (e) {} }
  /* facts: [label, text] pairs put together by main.js */
  report(facts) {
    const pad = (n) => String(n).padStart(2, '0'), when = (t) => { const d = new Date(t); return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); };
    const min = Math.round((Date.now() - this.started) / 60000);
    return ['Dodo problem report, ' + when(Date.now()), ''].concat(facts.map(([k, v]) => k + ': ' + v), ['Running for: ' + (min < 60 ? min + ' min' : Math.floor(min / 60) + ' h ' + (min % 60) + ' min'), '', 'What went wrong lately:'],
      this.events.length ? this.events.slice(-20).map((e) => '  ' + when(e.at) + '  ' + e.what + (e.detail ? ': ' + e.detail : '') + (e.times ? ' (' + e.times + ' times)' : '')) : ['  Nothing on record.'],
      ['', 'This report leaves out file names, folder names and what you asked for.']).join('\n');
  }
}
module.exports = { Health, scrub };
