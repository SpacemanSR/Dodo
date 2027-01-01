'use strict';
/* Is this file inside that folder? Whole names only, so "Documents2" is not inside "Documents". Windows doesn't care about
   capitals in paths, so neither does this. */
const plain = (p) => String(p || '').replace(/[\\/]+$/, '').toLowerCase();
function under(p, dir) { const a = plain(p), b = plain(dir); return a === b || (a.startsWith(b) && /[\\/]/.test(a[b.length])); }
module.exports = { under };
