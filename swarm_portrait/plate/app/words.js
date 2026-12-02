// Plate I — the instrument, words: how it writes times, rates, sizes and counts, and escapes text.
// A part of plate/app.js, which loads the parts in order into one shared scope.
'use strict';
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const p2 = n => String(n).padStart(2, '0');
const fmtUTC = (T, secs) => { const d = new Date(T * 1000); return `${d.getUTCDate()} ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}, ${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}${secs ? ':' + p2(d.getUTCSeconds()) : ''} UTC`; };
const fmtHM = T => { const d = new Date(T * 1000); return `${p2(d.getUTCHours())}:${p2(d.getUTCMinutes())}`; };
const fmtRate = r => r >= 86400 ? `${(r / 86400).toFixed(r % 86400 ? 1 : 0).replace(/\.0$/, '')} day${r === 86400 ? '' : 's'} to the second`
  : r >= 3600 ? `${(r / 3600).toFixed(r % 3600 ? 1 : 0)} hour${r === 3600 ? '' : 's'} to the second`
  : r >= 60 ? `${Math.round(r / 60)} minute${r < 90 ? '' : 's'} to the second` : r === 1 ? 'one second to the second' : `${Math.round(r)} seconds to the second`;
const fmtBytes = b => b >= 1e6 ? (b / 1e6).toFixed(2) + ' MB' : b >= 1000 ? (b / 1000).toFixed(1) + ' kB' : b + ' B';
const num = n => Number(n).toLocaleString('en');
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const STATUS = { c: 'checked', r: 'refuted', x: 'retired', j: 'open', w: 'in work by the house', b: 'blocked' };
