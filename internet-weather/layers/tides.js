// Tides: traffic through the internet exchanges that publish it, from the
// scheduled job's tides.json. Each exchange is a circle at its city whose
// area is its counted bits a second, swelling slowly as the 5-minute points
// change, and set against the exchange's own daily curve: cool when well
// above it, warm when well below, neutral when usual. An exchange whose data
// has gone quiet is drawn as absent: dashed while stale, hatched when dead.
// Heard as a slow filter sweep following the exchanges against their curves.

import { readJobFile } from '../data.js';
import { SECOND, MINUTE, HOUR, Freshness, compareToBaseline, freshnessAt } from '../layers.js';
import { tideBed } from '../instruments.js';

const FULL = 3e12; // bits a second drawn at the largest diameter
const DIAMETER = { least: 8, most: 38 }; // pixels

export const definition = {
  id: 'tides',
  name: 'Tides',
  source: { name: 'Netnod, INEX, LONAP', url: 'https://www.netnod.se/ix/statistics' },
  freshness: { staleAfterMs: 30 * MINUTE, deadAfterMs: 2 * HOUR },
  measure: 'level',
  unit: 'bits/s',
  voice: { degree: 2, pan: 0 },
};

/** A rate in bits a second, plainly: "2.7 Tb/s". */
export function formatBits(bps) {
  if (bps >= 1e12) return `${(bps / 1e12).toFixed(1)} Tb/s`;
  if (bps >= 1e9) return `${Math.round(bps / 1e9)} Gb/s`;
  return `${Math.round(bps / 1e6)} Mb/s`;
}

export function start({ layer, ground, sound }) {
  let labels = null;
  let exchanges = {};
  let note = null;
  let bed = null;

  async function read() {
    try {
      const file = await readJobFile('tides.json');
      exchanges = file.exchanges ?? {};
      const newest = Math.max(...Object.values(exchanges).map((x) => Date.parse(x.at)));
      if (Number.isFinite(newest)) layer.heard(newest);
      const failed = Object.values(exchanges).filter((x) => x.error).map((x) => x.name);
      note = ['not DE-CIX (refuses) or AMS-IX (graphs only)', failed.length ? `${failed.join(', ')} not read on the job's last run` : null]
        .filter(Boolean)
        .join(', ');
    } catch (error) {
      note = `the job's file could not be read (${error.message})`;
    }
    draw();
  }

  function draw() {
    if (!labels) return;
    const now = Date.now();
    for (const [key, x] of Object.entries(exchanges)) {
      const state = freshnessAt({ createdAt: now, lastHeard: Date.parse(x.at) }, definition.freshness, now).state;
      const usual = compareToBaseline(x.bitsPerSecond, { ready: x.expected != null, expected: x.expected, spread: x.spread });
      const words = { more: 'above its usual for this time of day', less: 'below its usual for this time of day', usual: 'usual for this time of day' };
      labels.set(`tide-${key}`, {
        lon: x.lon,
        lat: x.lat,
        text: `${x.name}, ${x.city}`,
        value: `${formatBits(x.bitsPerSecond)}, ${words[usual.direction] ?? 'no daily curve yet'}`,
        tone: state === Freshness.FRESH ? { more: 'cool', less: 'warm' }[usual.direction] ?? 'plain' : 'plain',
        side: key === 'inex' ? 'left' : 'right', // Dublin's words go west, clear of London's
        size: DIAMETER.least + (DIAMETER.most - DIAMETER.least) * Math.sqrt(Math.min(1, x.bitsPerSecond / FULL)),
        state,
      });
    }
  }

  /** The exchanges together against their curves: about 1 when usual. */
  function level() {
    const xs = Object.values(exchanges).filter((x) => x.expected);
    const sum = (f) => xs.reduce((a, x) => a + f(x), 0);
    return xs.length ? sum((x) => x.bitsPerSecond) / sum((x) => x.expected) : 1;
  }

  function everySecond() {
    layer.setNote(note);
    const state = layer.snapshot().freshness.state;
    const bus = sound.on && (state === Freshness.FRESH || state === Freshness.STALE) ? sound.busFor(definition.id) : null;
    if (bus && !bed) bed = tideBed(bus);
    if (!bus && bed) {
      bed.release();
      bed = null;
    }
    bed?.set(level());
  }

  (async () => {
    if (ground) labels = (await import('../labels.js')).createLabels(ground);
    await read();
  })().catch((error) => console.error(error));
  const timers = [setInterval(read, 5 * MINUTE), setInterval(draw, MINUTE), setInterval(everySecond, SECOND)];
  return () => timers.forEach(clearInterval);
}
