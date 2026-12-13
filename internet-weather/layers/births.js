// Births: certificate transparency. The scheduled job reads every usable log
// each run and counts how fast they grew since its last reading (births.json):
// that total, entries a second over the job's last interval, is said in words
// against its own hour of the day. The page asks no log itself. The sparks are
// paced from the job's rate: each second, that second's share of entries,
// thinned with the ratio stated, each a faint spark somewhere in the sky
// around the map, the quietest mark on the page. When within the interval
// each entry was logged is not known, and a spark's place in the sky means
// nothing. While the job's reading is stale, no sparks fall. Heard as high,
// soft ticks.

import { readJobFile } from '../data.js';
import { SECOND, MINUTE, HOUR, Freshness } from '../layers.js';
import { tick } from '../instruments.js';

const SPARKS_PER_SECOND = 5;
const MARGIN = 36; // pixels kept clear at the top and foot, where the words are

export const definition = {
  id: 'births',
  name: 'Births',
  source: { name: 'certificate transparency logs', url: 'https://certificate.transparency.dev/' },
  // the job runs every 10 minutes and its file is cached for 5
  freshness: { staleAfterMs: 30 * MINUTE, deadAfterMs: 2 * HOUR },
  measure: 'level',
  unit: 'entries/s',
  voice: { degree: 3, pan: 0 },
  absence: { sky: true }, // births live in the sky, so their absence hatches the sky, upright
};

export function start({ layer, ground, sound }) {
  let marks = null;
  let job = null;
  let carry = 0;

  async function read() {
    try {
      job = await readJobFile('births.json');
    } catch (error) {
      job = { error: error.message };
      return;
    }
    if (job.total != null && job.refersTo) layer.sample(job.total, Date.parse(job.refersTo));
  }

  /** This second's share of the job's rate, thinned, drawn over the second. */
  function pace() {
    if (layer.snapshot().freshness.state !== Freshness.FRESH || !(job?.total > 0)) return;
    carry += Math.min(job.total, SPARKS_PER_SECOND);
    const n = Math.floor(carry);
    carry -= n;
    for (let i = 0; i < n; i++) setTimeout(show, Math.random() * SECOND);
  }

  function show() {
    layer.event({ t: Date.now() }, { heard: false });
    if (!marks) return;
    const [x, y] = skyPoint();
    if (x == null) return;
    marks.at(x, y, { size: 3 + 2 * Math.random() });
    const bus = sound.on ? sound.busFor(definition.id) : null;
    if (bus) tick(bus, { degree: Math.floor(Math.random() * 4), pan: Math.max(-1, Math.min(1, x / ground.projector.bounds.maxX)) });
  }

  /** A random point of the sky: the screen outside the projection's edge, clear of the words. */
  function skyPoint() {
    const v = ground.view;
    for (let i = 0; i < 20; i++) {
      const x = v.left + (Math.random() * v.width) / v.scale;
      const y = v.top - (MARGIN + Math.random() * (v.height - 2 * MARGIN)) / v.scale;
      const place = ground.projector.invert(x, y);
      const back = place && ground.projector.project(place[0], place[1]);
      const onMap = back && Math.abs(place[0]) <= 180 && Math.abs(place[1]) <= 90 && Math.hypot(back[0] - x, back[1] - y) < 1e-6;
      if (!onMap) return [x, y];
    }
    return [null, null];
  }

  function note() {
    if (!job || job.error) return `the job's count could not be read${job?.error ? ` (${job.error})` : ''}`;
    if (job.total == null) return 'not yet read twice by the job';
    const at = new Date(job.refersTo).toISOString().slice(11, 16);
    const shown = job.total > SPARKS_PER_SECOND ? `, 1 in ${Math.round(job.total / SPARKS_PER_SECOND).toLocaleString('en-GB')} shown` : '';
    const all = `${Math.round(job.total).toLocaleString('en-GB')} entries/s across ${job.logsCounted} logs over the job's last interval, to ${at}${shown}`;
    const slot = job.baseline?.[new Date().getUTCHours()];
    if (!slot?.expected) return `${all}; baseline forming (${slot?.days ?? 0} of 3 days)`;
    const r = job.total / slot.expected;
    return `${all}; ${r > 1.1 ? 'busier than' : r < 0.9 ? 'quieter than' : 'as'} usual for this hour (${r.toFixed(1)}×)`;
  }

  function everySecond() {
    layer.setNote(note());
    pace();
  }

  (async () => {
    if (ground) {
      marks = (await import('../marks.js')).createMarks(ground, { life: 2.4, fall: 0, size: 4, opacity: 0.45, round: true });
    }
    await read();
  })().catch((error) => console.error(error));
  const timers = [setInterval(read, 5 * MINUTE), setInterval(everySecond, SECOND)];
  return () => timers.forEach((t) => clearInterval(t));
}
