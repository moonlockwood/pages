// The page: wires the ground, the layers, the freshness lines and the sound.
//
// The map's modules load from a CDN; if that fails, the rest of the page
// (layers, freshness, sound) still runs and the failure is said plainly.

import { createRegistry, liveSummary, SECOND } from './layers.js';
import { layerModules } from './layers/index.js';
import { renderFreshness, departs, summaryText } from './freshness.js';
import { createSound } from './sound.js';
import { formatPlace } from './sun.js';
import * as motion from './motion.js';
import { rollover, drawer, caption } from '../house/surfaces.js';
import { heaviest } from './caption.js';

const $ = (id) => document.getElementById(id);
const root = document.documentElement;

const registry = createRegistry();
let ground = null;

// ------------------------------------------------------------------ type around the map

// The stage keeps room for the type around the map, in rem so it scales with the house's root:
// the masthead above, and below it the caption line's row and the quiet line with room for every
// layer's line to come forward, so neither lies over land and the map never moves for them.
// On a phone the stage is its own band under the masthead, and the map is fitted to the band's
// height, wider than the screen, to be panned sideways (art direction §3.4, §10.1).
const PHONE = 600;
const rem = () => parseFloat(getComputedStyle(root).fontSize) || 16;
const padding = (width, height) => {
  if (innerWidth < PHONE) return { top: 4, right: 0, bottom: 4, left: 0, height: height - 8 };
  const r = rem();
  return { top: 3.5 * r, right: 1.5 * r, bottom: 5.5 * r + layerModules.length * 1.25 * r, left: 1.5 * r };
};

const dateFormat = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  timeZone: 'UTC',
});
const timeFormat = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  timeZone: 'UTC',
});

function showClock(ms) {
  const d = new Date(ms);
  const clock = $('clock');
  clock.dateTime = d.toISOString().slice(0, 16) + 'Z';
  clock.textContent = `${dateFormat.format(d)}  ${timeFormat.format(d)} UTC`;
}

function placeSunLabel() {
  if (!ground) return;
  const label = $('sun-label');
  const { lon, lat } = ground.sun;
  const [x, y] = ground.toScreen(lon, lat);
  label.querySelector('.value').textContent = formatPlace(lon, lat);
  label.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  // Keep the words on screen: flip to the left of the mark near the right edge.
  label.classList.toggle('flip', x > ground.view.width - 12.5 * rem());
  label.hidden = false;
}

function notice(text) {
  const p = $('notice');
  p.textContent = text;
  p.hidden = !text;
}

// ------------------------------------------------------------------ sound

const sound = createSound({ onPlan: renderSound });

function renderSound(plan) {
  $('legend').textContent = plan.legend;
  $('legend').hidden = !plan.on; // at rest, only the listen control
  const button = $('listen');
  button.setAttribute('aria-pressed', String(plan.on));
  button.textContent = plan.on ? 'stop listening' : 'listen';
  const list = $('voices');
  const keep = new Set();
  for (const v of plan.voices) {
    keep.add(v.id);
    let li = list.querySelector(`li[data-voice="${v.id}"]`);
    if (!li) {
      li = document.createElement('li');
      li.dataset.voice = v.id;
      const b = document.createElement('button');
      b.type = 'button';
      b.addEventListener('click', () => sound.setMuted(v.id, !sound.isMuted(v.id)));
      li.append(b);
      list.append(li);
    }
    const b = li.querySelector('button');
    b.textContent = `${v.muted ? 'unmute' : 'mute'} ${v.name}`;
    b.setAttribute('aria-pressed', String(v.muted));
    li.dataset.audible = String(v.audible);
  }
  for (const li of [...list.children]) if (!keep.has(li.dataset.voice)) li.remove();
  list.hidden = plan.voices.length === 0 || !plan.on;
}

$('listen').addEventListener('click', async () => {
  try {
    if (sound.on) await sound.stop();
    else await sound.start();
  } catch (error) {
    $('legend').textContent = `Sound could not start: ${error.message}`;
  }
});

// ------------------------------------------------------------------ the clock

let lastMinute = null;
const VEIL = { waiting: 1, stale: 1, dead: 2 };

function tick() {
  const now = Date.now();
  registry.tick(now);
  const snapshots = registry.snapshot(now);
  const every = docs.el.querySelector('#freshness');
  if (every) renderFreshness(every, snapshots); // every line, in the docs drawer while it is open
  renderFreshness($('forward'), snapshots.filter(departs)); // only those departing from themselves
  const summary = liveSummary(snapshots);
  $('status').textContent = summary ?? '';
  $('status').hidden = !summary;
  $('summary').textContent = summary ? '' : summaryText(snapshots);
  sound.sync(snapshots);
  // Silent while calm; the heaviest departure when something departs, in its short form on a phone.
  const sentence = heaviest(snapshots);
  said.set(sentence ? (innerWidth < 600 ? sentence.short : sentence.text) : '', sentence?.ago);
  // No data is never drawn as calm, and absence is drawn where the layer lives. The land
  // carries one hatch at a time (ground.js): the most absent of the layers that live on it,
  // dead before stale, the first in the page's order when equal. The sky carries births'.
  // The foot names every layer's state.
  let land = null;
  registry.list().forEach((layer, i) => {
    const level = VEIL[snapshots[i].freshness.state] ?? 0;
    const { land: slot, sky } = layer.definition.absence ?? {};
    if (slot != null && level > (land?.level ?? 0)) land = { slot, level };
    if (sky) root.dataset.sky = ['', 'stale', 'dead'][level];
  });
  for (let slot = 0; slot < 4; slot++) ground?.setVeil(slot, slot === land?.slot ? land.level : 0);
  const minute = Math.floor(now / 60_000);
  if (minute !== lastMinute) {
    lastMinute = minute;
    showClock(now);
    ground?.setTime(now); // the terminator steps once a minute, at the data's own pace
  }
}

// ------------------------------------------------------------------ the docs drawer and the rollover

const docs = drawer(() => document.getElementById('docs-body').innerHTML, {
  onToggle: (open) => {
    $('docs').setAttribute('aria-expanded', String(open));
    if (open) tick();
  },
});
$('docs').addEventListener('click', () => docs.show());

// What a mark says when pointed at, filled in by the layers that know it: inspect.country(code)
// from outages; the exchanges show their own through inspect.rollover.
const inspect = { rollover: rollover($('stage')), country: null, darkFirst: null };
inspect.rollover.el.setAttribute('aria-live', 'polite'); // read aloud as the keyboard steps through countries

// The caption line (art direction §9.2): one sentence under the map, said only when something departs.
const said = caption($('stage'));

function schedule() {
  setTimeout(() => {
    tick();
    schedule();
  }, SECOND - (Date.now() % SECOND) + 5);
}

document.addEventListener('visibilitychange', () => {
  if (!document.hidden) tick();
});

// ------------------------------------------------------------------ start

async function startGround() {
  try {
    const [{ createGround }, { equalEarth }] = await Promise.all([import('./ground.js'), import('./projection.js')]);
    ground = createGround({ canvas: $('ground'), projector: equalEarth(), padding });
    ground.onLayout(placeSunLabel);
    ground.onLayout(() => $('ground').classList.toggle('pan', ground.view.pannable));
    placeSunLabel();
    (await import('./labels.js')).registerLabel($('sun-label'), 2);
    handle($('ground'));
  } catch (error) {
    root.dataset.ground = 'failed';
    notice(`The map could not be drawn: ${error.message}`);
    console.error(error);
    return;
  }
  // Layers need not wait for the coast.
  ground
    .loadLand()
    .then(() => {
      root.dataset.ground = 'ready';
    })
    .catch((error) => {
      root.dataset.ground = 'no-land';
      notice(`The coastlines could not be loaded: ${error.message}`);
      console.error(error);
    });
}

// ------------------------------------------------------------------ the hand: pan, point, tap

/**
 * A drag pans the map sideways where it is wider than the stage, attached to the finger, and a
 * release carries its speed, decaying with a 325 ms time constant (art direction §7.2). Pointing
 * at a country (or tapping it, on touch) shows its rollover; a tap on the sea lets it go.
 */
function handle(canvas) {
  let down = null; // { x, y, last, t, v, moved }
  let glide = null;
  let countries = null;
  let contains = null;
  import('./countries.js').then((m) => m.loadCountries()).then((c) => (countries = c)).catch(() => {});
  import('d3-geo').then((d3) => {
    contains = d3.geoContains;
    countries && countries.forEach((c) => (c.box ??= d3.geoBounds(c.shape)));
  });

  function countryAt(x, y) {
    const place = ground.fromScreen(x, y);
    if (!place || !countries || !contains) return null;
    const [lon, lat] = place;
    for (const c of countries.values()) {
      const box = c.box;
      if (box && (lat < box[0][1] || lat > box[1][1])) continue;
      if (box && box[0][0] <= box[1][0] && (lon < box[0][0] || lon > box[1][0])) continue;
      if (contains(c.shape, place)) return c;
    }
    return null;
  }

  function point(x, y, touch) {
    const c = countryAt(x, y);
    const content = c && inspect.country?.(c.code, c.name);
    canvas.classList.toggle('point', !!content && !touch);
    if (!content) return inspect.rollover.hide(touch);
    inspect.rollover.show({ x, y, r: 0, touch }, content, `country-${c.code}`);
  }

  // The keyboard: the map is one stop in the tab order; the arrows step through the countries,
  // the dark first, then the rest by name, each showing the rollover pointing shows, its outline in ink.
  canvas.tabIndex = 0;
  canvas.setAttribute('aria-label', canvas.getAttribute('aria-label') + ' Use the arrow keys to read the countries one by one.');
  let at = -1;
  let ring = null;
  const order = () => {
    if (!countries) return [];
    const dark = (inspect.darkFirst?.() ?? []).filter((code) => countries.has(code));
    const rest = [...countries.values()].filter((c) => !dark.includes(c.code)).sort((a, b) => a.name.localeCompare(b.name));
    return [...dark.map((code) => countries.get(code)), ...rest];
  };
  const unring = () => { ring?.dispose(); ring = null; };
  function readCountry(step) {
    const list = order();
    if (!list.length) return;
    at = step === 'first' ? 0 : step === 'last' ? list.length - 1 : (Math.max(at, 0) + step + list.length) % list.length;
    const c = list[at];
    const content = inspect.country?.(c.code, c.name);
    unring();
    ring = ground.outline(c.rings, 'ink');
    const [x, y] = ground.toScreen(...c.centroid);
    if (content) inspect.rollover.show({ x, y, r: 0 }, content, `country-${c.code}`);
  }
  canvas.addEventListener('focus', () => canvas.matches(':focus-visible') && readCountry(0));
  canvas.addEventListener('blur', () => { unring(); inspect.rollover.hide(true); });
  canvas.addEventListener('keydown', (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1, Home: 'first', End: 'last' }[e.key];
    if (step != null) { e.preventDefault(); readCountry(step); }
    else if (e.key === 'Escape') { unring(); inspect.rollover.hide(true); }
  });

  canvas.addEventListener('pointerdown', (e) => {
    glide = null;
    unring();
    down = { x: e.clientX, y: e.clientY, last: e.clientX, t: performance.now(), v: 0, moved: false };
    canvas.setPointerCapture(e.pointerId);
    canvas.classList.add('held');
  });
  canvas.addEventListener('pointermove', (e) => {
    const r = canvas.getBoundingClientRect();
    if (!down) {
      if (e.pointerType !== 'mouse') return;
      unring(); // the pointer takes over from the keyboard: its outline goes with its reading
      point(e.clientX - r.left, e.clientY - r.top, false);
      return;
    }
    const dx = e.clientX - down.last;
    const now = performance.now();
    if (Math.abs(e.clientX - down.x) + Math.abs(e.clientY - down.y) > 6) down.moved = true;
    if (down.moved && ground.panBy(dx)) inspect.rollover.hide(true);
    const dt = Math.max(1, now - down.t);
    down.v = 0.6 * down.v + 0.4 * (dx / dt) * 1000; // px a second, smoothed over the last moments
    down.last = e.clientX;
    down.t = now;
  });
  const up = (e) => {
    if (!down) return;
    canvas.classList.remove('held');
    const r = canvas.getBoundingClientRect();
    if (!down.moved) point(e.clientX - r.left, e.clientY - r.top, e.pointerType !== 'mouse');
    else if (Math.abs(down.v) > 20 && !motion.reducedMotion() && performance.now() - down.t < 80) {
      let v = Math.max(-3000, Math.min(3000, down.v));
      let last = performance.now();
      const step = (now) => {
        if (glide !== step) return;
        const dt = (now - last) / 1000;
        last = now;
        v *= Math.exp(-dt / 0.325);
        if (Math.abs(v) < 4 || !ground.panBy(v * dt)) return (glide = null);
        requestAnimationFrame(step);
      };
      glide = step;
      requestAnimationFrame(step);
    }
    down = null;
  };
  canvas.addEventListener('pointerup', up);
  canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('pointerleave', (e) => e.pointerType === 'mouse' && !down && inspect.rollover.hide());
}

function startLayers() {
  for (const module of layerModules) {
    const layer = registry.add(module.definition);
    try {
      module.start({ layer, ground, sound, motion, inspect });
    } catch (error) {
      layer.fail(`could not start: ${error.message}`);
      console.error(error);
    }
  }
}

tick();
schedule();
await startGround();
startLayers();
tick();
