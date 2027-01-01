'use strict';
/* His shortcuts work in every program, so a careless choice would take a key away from all of them (Ctrl+C, say).
   A letter, number or Space therefore needs two of Ctrl, Alt, Shift and Win with it; a function key needs one. */
const NAMES = { CommandOrControl: process.platform === 'darwin' ? 'Cmd' : 'Ctrl', CmdOrCtrl: 'Ctrl', Control: 'Ctrl', Super: 'Win' };

/* p: what the panel saw: { ctrl, alt, shift, meta, keyCode }. Key codes follow your keyboard layout, which e.code doesn't. */
function fromPress(p) {
  const k = p.keyCode, key = (k >= 65 && k <= 90) || (k >= 48 && k <= 57) ? String.fromCharCode(k) : k >= 112 && k <= 135 ? 'F' + (k - 111) : k === 32 ? 'Space' : null;
  if (!key) return { error: 'End with a letter, a number, Space or a function key.' };
  const mods = [p.ctrl && 'CommandOrControl', p.alt && 'Alt', p.shift && 'Shift', p.meta && 'Super'].filter(Boolean), fn = /^F\d/.test(key);
  if (key === 'F4' && p.alt) return { error: 'Alt+F4 closes windows, so pick something else.' };
  if (fn && !mods.length) return { error: 'Add Ctrl, Alt, Shift or Win to ' + key + ', so other programs keep theirs.' };
  if (!fn && mods.length < 2) return { error: 'Use two of Ctrl, Alt, Shift and Win with it, so other programs keep their own shortcuts.' };
  return { accel: mods.concat(key).join('+') };
}
/* the way people write it: Ctrl+Alt+B */
const name = (accel) => String(accel || '').split('+').map((k) => NAMES[k] || k).join('+');
/* the Windows virtual-key code of the last key, to ask when it is let go */
function vk(accel) { const k = String(accel || '').split('+').pop(); return /^[A-Za-z0-9]$/.test(k) ? k.toUpperCase().charCodeAt(0) : /^F\d+$/.test(k) ? 111 + +k.slice(1) : k === 'Space' ? 32 : null; }
module.exports = { fromPress, name, vk };
