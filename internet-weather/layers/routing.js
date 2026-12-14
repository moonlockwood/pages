// Routing rain: every BGP announcement that RIPE RIS's rrc00 collector hears,
// live from RIS Live, which the page opens itself with one narrow
// subscription. Each is placed in its origin network's registered country
// (the job's countries.json) and drawn as fine rain falling there; a few are
// heard as grains, panned by longitude.
//
// Density, seen and heard, follows the live rate against the job's baseline
// for this hour of the week (routing.json), never the raw count: as many
// drops as usual when the rate is usual, more when busier. The thinning ratio
// is on the page. A squall is one country or one origin network announcing
// far above its own recent rate, learned here since the page opened: its
// outline appears in the cool accent and its rain turns cool while it lasts.

import { readJobFile } from '../data.js';
import { SECOND, MINUTE, HOUR, DAY, Freshness, formatAgo } from '../layers.js';
import { grain } from '../instruments.js';
import * as say from '../caption.js';

const COLLECTOR = 'rrc00';
const RIS_LIVE = 'wss://ris-live.ripe.net/v1/ws/?client=internet-weather';
const SUBSCRIPTION = { type: 'ris_subscribe', data: { host: COLLECTOR, type: 'UPDATE', require: 'announcements' } };
const DROPS_PER_SECOND = 300; // drawn while the rate is as usual for this hour
const GRAIN_EVERY = 20; // one grain of sound for every few drops drawn
const SILENT = 30 * SECOND; // an open connection this long without a message has stalled: it is closed and opened again

// Squalls: counted in 10-second buckets against an average that learns over about 8 minutes.
const BUCKET = 10 * SECOND;
const LEARN = 0.02;
const WARM = 30; // buckets (5 minutes) before any squall is called
const SQUALL_TIMES = 8; // the last 30 seconds at least this many times the usual
const SQUALL_EXCESS = 600; // and at least this many more announcements than usual (20 a second)

export const definition = {
  id: 'routing',
  name: 'Routing',
  source: { name: 'RIPE RIS Live', url: 'https://ris-live.ripe.net/', credit: 'RIPE NCC' },
  freshness: { staleAfterMs: 15 * SECOND, deadAfterMs: 2 * MINUTE },
  measure: 'count',
  unit: 'announcements/s',
  // One slot per hour of the week, as the job counts them (slot 0 is Monday 00:00 UTC).
  // The page never learns this baseline itself: it would need hours of the same hour of
  // the week, so until the job's table arrives deviation stays unknown.
  baseline: { slots: 168, periodMs: 7 * DAY, offsetMs: 3 * DAY, minSamples: 1e9 },
  place: { basis: 'registered country', approximate: true },
  voice: { degree: 0, pan: 0 },
  absence: { land: 0 }, // hatched on the land at the first angle
};

export function start({ layer, ground, sound }) {
  let closed = false;
  let socket = null;
  let retry = 5 * SECOND;
  let lastMessage = 0;
  let atlas = null; // country code -> country, from countries.js
  let placeOf = null; // AS number -> registered country code
  let tools = null; // countries.js
  let rain = null;
  let labels = null;
  let history = null; // the job's count of hours behind the baseline
  let table = null;
  let perMessage = 0.1; // drops per announcement, set each second
  let carry = 0;
  let drawn = 0;
  const squalls = createSqualls();
  const outlines = new Map(); // country code -> line object

  async function prepare() {
    tools = await import('../countries.js');
    atlas = await tools.loadCountries();
    if (ground) {
      const { createMarks } = await import('../marks.js');
      const { createLabels } = await import('../labels.js');
      rain = createMarks(ground, { life: 1.4, fall: 8, size: 8, opacity: 0.32 }); // fine and low in contrast, but seen at rest
      labels = createLabels(ground);
    }
  }

  // Where the job has not yet read the registries' table (its file says it failed, with no earlier
  // table to keep), the site's own copy, as the registries published it on its date, places the
  // rain, and the note says so. Registered countries change slowly; the date is stated.
  const OWN_COPY = './job/samples/countries.json';
  let tableNote = null;
  let registries = null; // each registry's part of the job's table, to say which is old
  let staleTable = false;
  async function readCountries() {
    try {
      let file = await readJobFile('countries.json');
      registries = null;
      if (!file.asn) {
        const own = await (await fetch(OWN_COPY)).json();
        tableNote = `registered countries from the site's copy of ${own.refersTo.slice(0, 10)}, until the job reads them`;
        file = own;
      } else {
        tableNote = null;
        registries = { read: Date.parse(file.fetchedAt), parts: Object.values(file.registries || {}).filter((r) => r && typeof r === 'object') };
      }
      placeOf = (await import('../countries.js')).registeredCountry(file.asn);
    } catch (error) {
      tableNote = `registered countries could not be read (${error.message}), so no rain can be placed`;
    }
  }

  /** A registry whose table was not read on the job's latest visit keeps its earlier part: "RIPE NCC's registered countries last heard 2 days ago". */
  function oldParts(now) {
    if (!registries) return [];
    return registries.parts.filter((r) => !r.fetchedAt || Date.parse(r.fetchedAt) < registries.read)
      .map((r) => (r.fetchedAt ? `${r.name}'s registered countries last heard ${formatAgo(now - Date.parse(r.fetchedAt))}` : `${r.name}'s registered countries not heard yet`));
  }

  async function readBaseline() {
    try {
      const file = await readJobFile('routing.json');
      const collector = file.collectors?.[COLLECTOR];
      if (!collector) return;
      table = collector.baseline.announcements;
      history = collector.history ?? null;
      layer.baseline.supply(table, 'the scheduled job');
    } catch (error) {
      table = null;
    }
  }

  function connect() {
    socket = new WebSocket(RIS_LIVE);
    socket.onopen = () => {
      lastMessage = Date.now();
      socket.send(JSON.stringify(SUBSCRIPTION));
    };
    socket.onmessage = (message) => {
      retry = 5 * SECOND;
      lastMessage = Date.now();
      const m = JSON.parse(message.data);
      if (m.type === 'ris_message') announce(m.data);
      else if (m.type === 'ris_error') layer.fail(`RIS Live: ${m.data?.message ?? 'error'}`);
      else layer.heard();
    };
    socket.onclose = () => lost('connection lost');
  }

  /** The connection is gone: say so at once, and try again later, waiting longer each time. */
  function lost(reason) {
    socket.onclose = socket.onmessage = null;
    socket.close();
    layer.fail(reason);
    if (closed) return;
    setTimeout(connect, retry);
    retry = Math.min(retry * 2, 5 * MINUTE);
  }

  function announce(d) {
    const t = d.timestamp * 1000;
    layer.count(1, t);
    const origin = d.path?.at(-1); // an AS set (an array) has no single origin, so is not placed
    const code = Number.isInteger(origin) && placeOf ? placeOf(origin) : null;
    squalls.add(code, Number.isInteger(origin) ? origin : null);
    const country = code && atlas?.get(code);
    if (!country) return;
    carry = Math.min(carry + perMessage, 1); // never a backlog: at most every message is drawn
    if (carry < 1) return;
    carry -= 1;
    const prefix = d.announcements?.[0]?.prefixes?.[0] ?? '';
    const key = tools.hash(prefix);
    const [x, y] = tools.randomPointIn(country);
    const cool = squalls.at(code) != null;
    layer.event({ t, origin, country: code, prefix }, { counted: true });
    rain?.drop(x, y, { cool });
    if (++drawn % GRAIN_EVERY === 0 && sound.on) {
      const bus = sound.busFor(definition.id);
      if (bus) grain(bus, { pan: x / 180, key, cool });
    }
  }

  function everySecond() {
    const now = Date.now();
    if (socket?.readyState === WebSocket.OPEN && now - lastMessage > SILENT) {
      lost(`connection stalled, nothing heard for ${SILENT / SECOND} seconds`);
    }
    const s = layer.snapshot(now);
    const known = s.deviation.direction !== 'unknown' && s.deviation.ratio != null;
    const factor = known ? Math.max(0.25, Math.min(4, s.deviation.ratio)) : 1;
    perMessage = (DROPS_PER_SECOND * factor) / Math.max(1, s.value.current ?? 0);
    const old = oldParts(now);
    layer.setNote([tableNote, ...old, baselineNote(now)].filter(Boolean).join(' · '));
    staleTable = old.length > 0; // an old part brings the line forward
    if (s.freshness.state !== Freshness.FRESH) squalls.clear();
    showSqualls();
    caption(s);
  }

  /** The caption's sentence: the strongest squall, else the whole stream off its usual, else its silence. */
  function caption(s) {
    let strongest = null;
    for (const [code, q] of squalls.active()) if (!strongest || q.times > strongest.times) strongest = { ...q, code };
    const said = strongest
      ? say.squall({ who: strongest.origin ? `AS${strongest.origin}` : atlas?.get(strongest.code)?.name ?? strongest.code, code: strongest.origin ? `AS${strongest.origin}` : strongest.code, times: strongest.times })
      : (s.deviation.direction === 'more' || s.deviation.direction === 'less') && s.deviation.ratio != null
        ? say.routingRate({ ratio: s.deviation.ratio })
        : s.freshness.state !== Freshness.FRESH && s.freshness.lastHeard != null
          ? say.routingSilent({ since: s.freshness.lastHeard })
          : null;
    layer.setCaption(said);
  }

  function baselineNote(now) {
    if (!table) return 'no baseline yet';
    const weeks = table[layer.baseline.slotOf(now)]?.weeks ?? 0;
    if (weeks >= 2) return `baseline: ${weeks} weeks of this hour`;
    const counted = history ? `, ${history.counted} of ${history.hours} hours counted` : '';
    return `baseline still forming: ${weeks} ${weeks === 1 ? 'week' : 'weeks'} of this hour${counted}`;
  }

  function showSqualls() {
    if (!ground || !atlas || !labels) return;
    const now = squalls.active();
    layer.setAttention(now.size > 0 || staleTable);
    for (const [code, squall] of now) {
      const country = atlas.get(code);
      if (!country) continue;
      let line = outlines.get(code);
      if (!line) {
        line = ground.outline(country.rings, 'cool');
        outlines.set(code, line);
      }
      // The onset is drawn once, brighter, then settles.
      line.material.opacity = Math.max(0.35, line.material.opacity * 0.85);
      const who = squall.origin ? `AS${squall.origin}` : country.name;
      labels.set(`squall-${code}`, {
        lon: country.labelAt[0],
        lat: country.labelAt[1],
        tone: 'cool',
        text: `squall, ${who}`,
        value: `${Math.round(squall.times)}× its recent rate`,
      });
    }
    for (const [code, line] of outlines) {
      if (now.has(code)) continue;
      line.dispose();
      outlines.delete(code);
      labels.remove(`squall-${code}`);
    }
    ground.requestRender();
  }

  const timers = [setInterval(everySecond, SECOND), setInterval(() => squalls.tick(), BUCKET)];
  timers.push(setInterval(readBaseline, 10 * MINUTE), setInterval(readCountries, 6 * HOUR));
  readBaseline();
  Promise.all([prepare(), readCountries()])
    .catch((error) => {
      layer.setNote(`the map's countries could not be loaded (${error.message})`);
      console.error(error);
    })
    .finally(() => closed || connect());

  return () => {
    closed = true;
    timers.forEach(clearInterval);
    socket?.close();
  };
}

/**
 * Squalls: per country and per origin network, announcements in 10-second
 * buckets against a slowly learned usual. Called after the page has listened
 * for 5 minutes; a key first seen in a burst has a usual of nothing.
 */
function createSqualls() {
  const keys = new Map(); // 'c:NL' or 'a:3333' -> { code, origin, count, recent: [3], usual, squall }
  let buckets = 0;
  let byCountry = new Map();

  function bump(id, code, origin) {
    let k = keys.get(id);
    if (!k) keys.set(id, (k = { code, origin, count: 0, recent: [0, 0, 0], usual: 0, squall: null }));
    k.count += 1;
  }

  return {
    add(code, origin) {
      if (code) bump(`c:${code}`, code, null);
      if (origin != null) bump(`a:${origin}`, code, origin);
    },
    tick() {
      buckets += 1;
      for (const [id, k] of keys) {
        k.recent.shift();
        k.recent.push(k.count);
        const last = k.recent[0] + k.recent[1] + k.recent[2];
        const usual = 3 * k.usual;
        const burst = buckets > WARM && k.code && last >= Math.max(SQUALL_TIMES * usual, usual + SQUALL_EXCESS);
        k.squall = burst ? { times: last / Math.max(usual, 1), origin: k.origin } : null;
        k.usual += (burst ? LEARN / 4 : LEARN) * (k.count - k.usual);
        k.count = 0;
        if (!k.squall && last === 0 && k.usual < 0.05) keys.delete(id);
      }
      byCountry = new Map();
      for (const k of keys.values()) {
        if (k.squall && !(byCountry.get(k.code)?.times >= k.squall.times)) byCountry.set(k.code, k.squall);
      }
    },
    /** Squalls by country: the strongest for each. */
    active: () => byCountry,
    at: (code) => byCountry.get(code) ?? null,
    clear() {
      for (const k of keys.values()) k.squall = null;
      byCountry = new Map();
    },
  };
}
