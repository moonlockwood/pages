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

const $ = (id) => document.getElementById(id);
const root = document.documentElement;

const registry = createRegistry();
let ground = null;

// ------------------------------------------------------------------ type around the map

// The foot keeps its own space below the map: the quiet line at rest, and above
// it room for every layer's line to come forward (one row each, style.css), so
// a line that comes forward never lies over land and the map never moves for it.
const FORWARD_ROW = 21; // px: one .layer row in #forward
const padding = (width, height) => ({
  top: width < 640 ? 64 : 52,
  right: 20,
  bottom: (height < 560 ? 48 : 56) + 4 + layerModules.length * FORWARD_ROW,
  left: 20,
});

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
  label.classList.toggle('flip', x > ground.view.width - 200);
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
  renderFreshness($('freshness'), snapshots); // every line, behind "about this data"
  renderFreshness($('forward'), snapshots.filter(departs)); // only those departing from themselves
  const summary = liveSummary(snapshots);
  $('status').textContent = summary ?? '';
  $('status').hidden = !summary;
  $('summary').textContent = summary ? '' : summaryText(snapshots);
  sound.sync(snapshots);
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
    placeSunLabel();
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

function startLayers() {
  for (const module of layerModules) {
    const layer = registry.add(module.definition);
    try {
      module.start({ layer, ground, sound, motion });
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
