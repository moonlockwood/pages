// Births: certificate transparency. The scheduled job counts how fast every
// reachable log grows (births.json): that true total, entries a second, is
// said in words against its own hour of the day. The page itself reads a
// sample: the fastest-growing logs that let a browser read their size, each
// once a minute. Each new entry they report is a faint spark somewhere in the sky around the
// map, the quietest mark on the page, thinned with the ratio stated, spread over the minute after the reading
// that counted it (when within that minute it was logged is not known, and a
// spark's place in the sky means nothing). Heard as high, soft ticks.

import { readJobFile } from '../data.js';
import { SECOND, MINUTE, Freshness } from '../layers.js';
import { tick } from '../instruments.js';

const SAMPLE = 8; // logs read by the page
const EVERY = MINUTE; // each sampled log's size is read once a minute
const SPARKS_PER_SECOND = 5;
const MARGIN = 36; // pixels kept clear at the top and foot, where the words are

export const definition = {
  id: 'births',
  name: 'Births',
  source: { name: 'certificate transparency logs', url: 'https://certificate.transparency.dev/' },
  freshness: { staleAfterMs: 3 * MINUTE, deadAfterMs: 10 * MINUTE },
  measure: 'count',
  unit: 'entries/s',
  rate: { bucketMs: 10 * SECOND, windowMs: 5 * MINUTE },
  voice: { degree: 3, pan: 0 },
  absence: { land: 3 }, // the sky has no land: an absent births layer hatches the land upright
};

export function start({ layer, ground, sound }) {
  let marks = null;
  let job = null;
  let sample = []; // [{ name, url, tiled, size }]
  let carry = 0;
  const timers = [];

  async function readJob() {
    try {
      job = await readJobFile('births.json');
    } catch (error) {
      job = { error: error.message };
      return;
    }
    const chosen = Object.entries(job.logs ?? {})
      .filter(([, log]) => log.cors && log.rate > 0)
      .sort((a, b) => b[1].rate - a[1].rate)
      .slice(0, SAMPLE)
      .map(([name, log]) => sample.find((s) => s.name === name) ?? { name, url: log.url, tiled: log.tiled, size: null });
    sample = chosen;
  }

  async function size(log) {
    const response = await fetch(log.url + (log.tiled ? 'checkpoint' : 'ct/v1/get-sth'), { cache: 'no-store' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    return log.tiled ? Number((await response.text()).split('\n')[1]) : (await response.json()).tree_size;
  }

  async function readSample(log) {
    let now;
    try {
      now = await size(log);
    } catch {
      return; // one log not answering is not the layer gone; the layer is fresh while any answers
    }
    layer.heard();
    if (log.size != null && now > log.size) spark(now - log.size);
    log.size = now;
  }

  /** Count the new entries, and draw the thinned share of them over the coming minute. */
  function spark(entries) {
    layer.count(entries);
    const ratio = SPARKS_PER_SECOND / Math.max(1, layer.snapshot().value.current ?? entries / 60);
    carry += entries * Math.min(1, ratio);
    const n = Math.floor(carry);
    carry -= n;
    for (let i = 0; i < n; i++) setTimeout(show, Math.random() * EVERY);
  }

  function show() {
    layer.event({ t: Date.now() }, { counted: true, heard: false });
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

  function jobNote() {
    if (!job || job.error) return `the job's count could not be read${job?.error ? ` (${job.error})` : ''}`;
    if (job.total == null) return 'all logs: not yet read twice by the job';
    const at = new Date(job.refersTo).toISOString().slice(11, 16);
    const slot = job.baseline?.[new Date().getUTCHours()];
    const all = `all ${job.logsCounted} logs: ${Math.round(job.total).toLocaleString('en-GB')} entries/s at ${at}`;
    if (!slot?.expected) return `${all}, baseline forming (${slot?.days ?? 0} of 3 days)`;
    const r = job.total / slot.expected;
    return `${all}, ${r > 1.1 ? 'busier than' : r < 0.9 ? 'quieter than' : 'as'} usual for this hour (${r.toFixed(1)}×)`;
  }

  function everySecond() {
    layer.setNote(`sparks: ${sample.length} browser-readable logs, each minute's growth spread over the next; ${jobNote()}`);
  }

  (async () => {
    if (ground) {
      marks = (await import('../marks.js')).createMarks(ground, { life: 2.4, fall: 0, size: 4, opacity: 0.45, round: true });
    }
    await readJob();
    // One sampled log is read every few seconds in turn, so each is read once a minute.
    let turn = 0;
    const next = () => sample.length && readSample(sample[turn++ % SAMPLE] ?? sample[0]);
    sample.forEach(readSample);
    timers.push(setInterval(next, EVERY / SAMPLE));
  })().catch((error) => console.error(error));
  timers.push(setInterval(readJob, 10 * MINUTE), setInterval(everySecond, SECOND));
  return () => timers.forEach((t) => (clearInterval(t), clearTimeout(t)));
}
