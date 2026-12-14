// surfaces.js: the three shared surfaces (art direction §8.2, §9): the caption
// line, the rollover and the docs drawer, and the words every page shares.

// ------------------------------------------------------------ words (§2.4)
/** Relative age in words: "just now", "4 min ago", "1 h 50 min ago", "2 days ago". */
export function age(seconds) {
  if (seconds == null || !isFinite(seconds)) return 'never';
  if (seconds < 60) return 'just now';
  if (seconds < 3600) return `${Math.floor(seconds / 60)} min ago`;
  if (seconds < 172800) {
    const h = Math.floor(seconds / 3600), m = Math.floor((seconds % 3600) / 60);
    return m ? `${h} h ${m} min ago` : `${h} h ago`;
  }
  return `${Math.floor(seconds / 86400)} days ago`;
}
/** UTC as the house writes it: 13 Dec 2026 22:52 UTC (or just 22:52 with short). */
export function utc(unix, short = false) {
  const d = new Date(unix * 1000);
  const hm = d.toISOString().slice(11, 16);
  if (short) return hm;
  return `${d.getUTCDate()} ${d.toLocaleString('en-GB', { month: 'short', timeZone: 'UTC' })} ${d.getUTCFullYear()} ${hm} UTC`;
}
/** A value and its unit, the unit dim (§2.4.2). Text is split at the last space before a unit word. */
export function vu(value, unit) {
  return `<span class="v">${value}</span>${unit ? ` <span class="u">${unit}</span>` : ''}`;
}
export const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

// ------------------------------------------------------------ the caption line (§9.2)
/**
 * One sentence at the stage's bottom centre. Changes at most once every 2 s, crossfading; a click or c puts it away.
 * set(text, ago): a sentence may carry its age as {ago}, given beside it. The age ticks in place, in tabular
 * figures in a box as wide as its widest form ("00 h 00 min ago"), minutes after hours in two digits
 * ("14 h 06 min ago"); only a change of the words crossfades.
 */
export function caption(host) {
  const el = document.createElement('div');
  el.className = 'h-caption';
  el.setAttribute('role', 'status');
  el.title = 'Put the caption away (c)';
  host.append(el);
  let shown = '', wanted = '', ago = '', box = null, last = 0, timer = null;
  const away = () => localStorage.getItem('h-caption') === 'away';
  el.hidden = away();
  const apply = () => {
    timer = null;
    if (wanted === shown) return;
    last = performance.now();
    el.classList.add('out');
    setTimeout(() => { write(); el.classList.remove('out'); }, reduced() ? 0 : 240);
  };
  const write = () => {
    const [before, after] = wanted.split('{ago}');
    box = null;
    el.textContent = before;
    if (after !== undefined) {
      box = document.createElement('span');
      box.className = 'h-age';
      box.innerHTML = '<span class="w" aria-hidden="true"></span><span class="v"></span>';
      el.append(box, after);
    }
    shown = wanted;
    tickAge();
  };
  const tickAge = () => {
    if (!box) return;
    const fixed = ago.replace(/^(\d+) h ago$/, '$1 h 00 min ago').replace(/ h (\d) min/, ' h 0$1 min'); // §2.4.3: 1 h 05 min
    box.lastChild.textContent = fixed;
    box.firstChild.textContent = fixed.replace(/\d+/g, '00');
  };
  const toggle = () => { localStorage.setItem('h-caption', away() ? 'shown' : 'away'); el.hidden = away(); };
  el.addEventListener('click', toggle);
  addEventListener('keydown', (e) => { if (e.key === 'c' && !e.ctrlKey && !e.metaKey && !e.target.closest?.('input, textarea')) toggle(); });
  return {
    el,
    set(text, age = '') {
      wanted = text;
      ago = age;
      if (text === shown) tickAge();
      if (timer || text === shown) return;
      const wait = Math.max(0, 2000 - (performance.now() - last));
      if (!shown) apply(); else timer = setTimeout(apply, wait);
    },
  };
}

// ------------------------------------------------------------ the rollover (§8.2)
/**
 * show(anchor, content): anchor { x, y, r } in the host's pixels; content
 * { title, hero, rows: [[label, html]], note, fresh }. Appears after 120 ms,
 * at once if one was open in the last 500 ms; leaves 80 ms after hide()
 * unless the pointer is on it.
 */
export function rollover(host) {
  const el = document.createElement('div');
  el.className = 'h-rollover';
  el.setAttribute('role', 'tooltip');
  el.hidden = true;
  host.append(el);
  let showTimer = null, hideTimer = null, closedAt = -1e9, over = false, key = null;
  el.addEventListener('pointerenter', () => { over = true; clearTimeout(hideTimer); });
  el.addEventListener('pointerleave', () => { over = false; api.hide(); });
  const place = (a) => {
    const W = host.clientWidth, H = host.clientHeight, w = el.offsetWidth, h = el.offsetHeight, gap = 12 + (a.r || 0);
    let x = a.x + gap, y = a.y - h / 2;
    if (x + w > W - 8) x = a.x - gap - w;                 // the side with room
    if (x < 8) { x = Math.max(8, Math.min(W - w - 8, a.x - w / 2)); y = a.touch || a.y - gap - h > 8 ? a.y - gap - h : a.y + gap; }
    if (a.touch) y = a.y - gap - h >= 8 ? a.y - gap - h : a.y + gap; // above the finger, or below it when there is no room: never over it
    el.style.left = `${Math.round(x)}px`;
    el.style.top = `${Math.round(Math.max(8, Math.min(H - h - 8, y)))}px`;
  };
  const api = {
    el,
    get key() { return key; },
    show(anchor, c, k) {
      clearTimeout(hideTimer);
      const fill = () => {
        el.innerHTML = `<div class="r-title">${esc(c.title)}</div>${c.hero ? `<div class="r-hero">${c.hero}</div>` : ''}`
          + (c.rows?.length ? `<dl>${c.rows.map(([k2, v]) => `<dt>${esc(k2)}</dt><dd>${v}</dd>`).join('')}</dl>` : '')
          + (c.note ? `<p class="r-note">${esc(c.note)}</p>` : '') + (c.fresh ? `<p class="r-fresh">${esc(c.fresh)}</p>` : '');
        el.hidden = false; key = k; place(anchor);
        requestAnimationFrame(() => el.classList.add('on'));
      };
      if (key === k && !el.hidden) { place(anchor); return; }
      clearTimeout(showTimer);
      if (!el.hidden || performance.now() - closedAt < 500) fill();
      else showTimer = setTimeout(fill, 120);
    },
    move(anchor) { if (!el.hidden) place(anchor); },
    hide(now = false) {
      clearTimeout(showTimer);
      if (el.hidden || over) return;
      const go = () => { el.classList.remove('on'); el.hidden = true; key = null; closedAt = performance.now(); };
      if (now) go(); else { clearTimeout(hideTimer); hideTimer = setTimeout(go, 80); }
    },
  };
  return api;
}

// ------------------------------------------------------------ the docs drawer (§9.4)
/** A drawer from the right with a scrim. build() returns its HTML; entries carry ids, so #docs-<id> opens there. */
export function drawer(build, { onToggle = () => {} } = {}) {
  const scrim = document.createElement('div');
  scrim.className = 'h-scrim';
  const el = document.createElement('aside');
  el.className = 'h-drawer';
  el.setAttribute('aria-label', 'About this page');
  el.tabIndex = -1;
  document.body.append(scrim, el);
  let back = null;
  const api = {
    el,
    get open() { return el.classList.contains('on'); },
    show(entry) {
      if (!api.open) {
        back = document.activeElement;
        el.innerHTML = `<button class="h-button close" aria-label="Close">Close</button>${build()}`;
        el.querySelector('.close').addEventListener('click', () => api.hide());
        el.classList.add('on'); scrim.classList.add('on');
        onToggle(true);
      }
      const at = entry && el.querySelector(`#docs-${entry}`);
      if (at) at.scrollIntoView({ block: 'start' }); else el.scrollTop = 0;
      el.focus({ preventScroll: true });
    },
    hide() {
      if (!api.open) return;
      el.classList.remove('on'); scrim.classList.remove('on');
      onToggle(false);
      back?.focus?.({ preventScroll: true });
    },
    toggle() { api.open ? api.hide() : api.show(); },
  };
  scrim.addEventListener('click', () => api.hide());
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && api.open) { api.hide(); e.stopImmediatePropagation(); }
    else if (e.key === '?' && !e.target.closest?.('input, textarea')) api.toggle();
  }, true);
  return api;
}

// ------------------------------------------------------------ palettes (§4.1)
/** Night on every first visit; the visitor's choice persists per browser. */
export const PALETTES = ['night', 'dusk', 'day', 'bright'];
export function palette(set) {
  const q = new URLSearchParams(location.search).get('palette');
  const p = set || (PALETTES.includes(q) ? q : null) || localStorage.getItem('h-palette') || 'night';
  if (set) localStorage.setItem('h-palette', set);
  document.documentElement.dataset.obcTheme = p;
  return p;
}
