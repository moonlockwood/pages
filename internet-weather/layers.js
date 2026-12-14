// The shared layer model: event, rate, baseline, freshness.
//
// Every layer of the page is one configuration of this module. It is pure:
// no DOM, no network, no clock of its own. Time always comes in as
// milliseconds since the epoch, through the `now` you give it, so the whole
// model runs offline under Node (see tests/layers.test.js).
//
// What the four words mean here:
//   event      one real thing at its real time (a route announced, a country
//              dark, a certificate born). Delivered to the layer's renderer and
//              voice, and counted.
//   rate       how much is happening now: events per second over a sliding
//              window (measure "count"), or the latest measured value from a
//              polled source (measure "level", e.g. bytes per second).
//   baseline   what is usual for this time of day: learned slowly from the
//              layer's own fresh data, or supplied as a table by the scheduled
//              job. Until it is ready, deviation is "unknown", never "usual".
//   freshness  when the source was last heard. Fresh data with no events is
//              calm; a source that stops goes stale, then dead. A closed or
//              failed connection is dead at once. A source never heard is
//              "waiting", then dead once the dead interval has passed.

export const SECOND = 1000;
export const MINUTE = 60 * SECOND;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

export const Freshness = Object.freeze({
  WAITING: 'waiting',
  FRESH: 'fresh',
  STALE: 'stale',
  DEAD: 'dead',
});

export const Direction = Object.freeze({
  MORE: 'more', // the cool accent
  LESS: 'less', // the warm accent
  USUAL: 'usual',
  UNKNOWN: 'unknown',
});

const ID_PATTERN = /^[a-z][a-z0-9-]*$/;
const DEFINED = Symbol('defined layer');

const mod = (a, n) => ((a % n) + n) % n;
const isTime = (t) => typeof t === 'number' && Number.isFinite(t);

function deepFreeze(value) {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value)) deepFreeze(value[key]);
  }
  return value;
}

// ---------------------------------------------------------------- definition

/**
 * Validate a layer's configuration and fill in defaults.
 *
 * {
 *   id: 'routing',                       lowercase words and hyphens
 *   name: 'Routing',                     short, shown on the page
 *   source: { name, url, credit?, licence? },
 *   freshness: { staleAfterMs, deadAfterMs },
 *   measure: 'count' | 'level',          default 'count'
 *   unit: 'updates/s',                   what the rate is in
 *   rate: { bucketMs, windowMs },        count only; default 1 s buckets, 60 s window
 *   baseline: null | { slots, periodMs, offsetMs, alpha, minSamples, learnEveryMs },
 *   deviation: { z, relative },          thresholds for "more" and "less"
 *   place: null | { basis, approximate },  how positions are known, said on the page
 *   voice: null | { degree, pan },       the sound engine's carrier for this layer
 * }
 */
export function defineLayer(config) {
  if (config && config[DEFINED]) return config;
  if (!config || typeof config !== 'object') throw new TypeError('a layer is configured with an object');
  const { id, name, source, freshness } = config;
  if (typeof id !== 'string' || !ID_PATTERN.test(id)) {
    throw new TypeError(`layer id must be lowercase words joined by hyphens, got ${JSON.stringify(id)}`);
  }
  if (typeof name !== 'string' || !name.trim()) throw new TypeError(`layer ${id} needs a name`);
  if (!source || typeof source.name !== 'string' || typeof source.url !== 'string') {
    throw new TypeError(`layer ${id} needs a source with a name and a url, so it can be credited`);
  }
  if (!freshness || !(freshness.staleAfterMs > 0) || !(freshness.deadAfterMs > freshness.staleAfterMs)) {
    throw new TypeError(`layer ${id} needs freshness.staleAfterMs > 0 and deadAfterMs > staleAfterMs`);
  }
  const measure = config.measure ?? 'count';
  if (measure !== 'count' && measure !== 'level') {
    throw new TypeError(`layer ${id}: measure is "count" or "level", got ${JSON.stringify(measure)}`);
  }
  const rate = {
    bucketMs: config.rate?.bucketMs ?? SECOND,
    windowMs: config.rate?.windowMs ?? MINUTE,
  };
  if (!(rate.bucketMs > 0) || !(rate.windowMs >= rate.bucketMs)) {
    throw new TypeError(`layer ${id}: rate needs bucketMs > 0 and windowMs >= bucketMs`);
  }
  const baseline = config.baseline
    ? {
        slots: config.baseline.slots ?? 24,
        periodMs: config.baseline.periodMs ?? DAY,
        offsetMs: config.baseline.offsetMs ?? 0,
        alpha: config.baseline.alpha ?? 0.2,
        minSamples: config.baseline.minSamples ?? 6,
        learnEveryMs: config.baseline.learnEveryMs ?? 5 * MINUTE,
      }
    : null;
  const definition = {
    id,
    name: name.trim(),
    source: {
      name: source.name,
      url: source.url,
      credit: source.credit ?? null,
      licence: source.licence ?? null,
    },
    freshness: { staleAfterMs: freshness.staleAfterMs, deadAfterMs: freshness.deadAfterMs },
    measure,
    unit: config.unit ?? (measure === 'count' ? 'events/s' : null),
    rate,
    baseline,
    deviation: { z: config.deviation?.z ?? 2, relative: config.deviation?.relative ?? 0.1 },
    place: config.place
      ? { basis: String(config.place.basis), approximate: Boolean(config.place.approximate) }
      : null,
    voice: config.voice ? { degree: config.voice.degree ?? null, pan: config.voice.pan ?? 0 } : null,
    // Where the page shows this layer absent: land: a hatching slot of the ground (0..3); sky: the sky around the map.
    // Neither when the layer shows it on its own marks.
    absence: config.absence ? { land: config.absence.land ?? null, sky: Boolean(config.absence.sky) } : null,
  };
  Object.defineProperty(definition, DEFINED, { value: true });
  return deepFreeze(definition);
}

// ---------------------------------------------------------------- rate

/** A sliding window of time buckets. Amounts older than the window are refused. */
export function createRateCounter({ bucketMs = SECOND, windowMs = MINUTE } = {}) {
  const size = Math.ceil(windowMs / bucketMs);
  const counts = new Float64Array(size);
  const buckets = new Float64Array(size).fill(-Infinity);
  let latest = -Infinity;

  function add(amount, t) {
    if (!isTime(t) || !Number.isFinite(amount)) return false;
    const b = Math.floor(t / bucketMs);
    if (b <= latest - size) return false; // too old for the window
    if (b > latest) latest = b;
    const i = mod(b, size);
    if (buckets[i] !== b) {
      buckets[i] = b;
      counts[i] = 0;
    }
    counts[i] += amount;
    return true;
  }

  function total(t) {
    const now = Math.floor(t / bucketMs);
    let sum = 0;
    for (let i = 0; i < size; i++) {
      if (buckets[i] > now - size && buckets[i] <= now) sum += counts[i];
    }
    return sum;
  }

  /** Amount per second over the window, or over the time since `since` while the window fills. */
  function perSecond(t, since = -Infinity) {
    const covered = Math.min(size * bucketMs, Math.max(bucketMs, t - since));
    return total(t) / (covered / SECOND);
  }

  /** Forget everything counted. */
  function clear() {
    buckets.fill(-Infinity);
    latest = -Infinity;
  }

  return { add, total, perSecond, clear, bucketMs, windowMs: size * bucketMs };
}

// ---------------------------------------------------------------- baseline

/**
 * What is usual for each slot of a period (by default each hour of the UTC
 * day). Learned with an exponentially weighted mean and variance, or supplied.
 */
export function createBaseline({
  slots = 24,
  periodMs = DAY,
  offsetMs = 0,
  alpha = 0.2,
  minSamples = 6,
} = {}) {
  const mean = new Float64Array(slots);
  const variance = new Float64Array(slots);
  const samples = new Uint32Array(slots);
  let supplied = null;

  const slotOf = (t) => Math.floor(mod(t + offsetMs, periodMs) / (periodMs / slots));

  function learn(value, t) {
    if (!Number.isFinite(value) || !isTime(t)) return false;
    const i = slotOf(t);
    if (samples[i] === 0) {
      mean[i] = value;
      variance[i] = 0;
    } else {
      const diff = value - mean[i];
      const step = alpha * diff;
      mean[i] += step;
      variance[i] = (1 - alpha) * (variance[i] + diff * step);
    }
    samples[i] += 1;
    return true;
  }

  /**
   * A table from elsewhere (the scheduled job), one entry per slot: a number,
   * or { expected, spread }. `from` names where it came from.
   */
  function supply(table, from = 'supplied') {
    if (!Array.isArray(table) || table.length !== slots) {
      throw new TypeError(`a supplied baseline needs ${slots} entries`);
    }
    supplied = {
      from,
      entries: table.map((entry) =>
        typeof entry === 'number'
          ? { expected: entry, spread: null }
          : { expected: entry?.expected ?? null, spread: entry?.spread ?? null },
      ),
    };
  }

  function expect(t) {
    const i = slotOf(t);
    if (supplied) {
      const entry = supplied.entries[i];
      return {
        slot: i,
        expected: entry.expected,
        spread: entry.spread,
        samples: null,
        ready: Number.isFinite(entry.expected),
        from: supplied.from,
      };
    }
    return {
      slot: i,
      expected: samples[i] ? mean[i] : null,
      spread: samples[i] ? Math.sqrt(variance[i]) : null,
      samples: samples[i],
      ready: samples[i] >= minSamples,
      from: 'learned',
    };
  }

  function toJSON() {
    return { slots, periodMs, offsetMs, mean: [...mean], variance: [...variance], samples: [...samples] };
  }

  function restore(json) {
    if (!json || json.slots !== slots || json.periodMs !== periodMs || json.offsetMs !== offsetMs) return false;
    for (let i = 0; i < slots; i++) {
      mean[i] = json.mean[i];
      variance[i] = json.variance[i];
      samples[i] = json.samples[i];
    }
    return true;
  }

  return { learn, supply, expect, slotOf, toJSON, restore };
}

/** Place the current value against what is usual. */
export function compareToBaseline(current, expectation, { z: zMin = 2, relative = 0.1 } = {}) {
  if (current == null || !Number.isFinite(current) || !expectation?.ready || !Number.isFinite(expectation.expected)) {
    return { direction: Direction.UNKNOWN, ratio: null, z: null };
  }
  const expected = expectation.expected;
  const diff = current - expected;
  const spread = Math.max(expectation.spread || 0, Math.abs(expected) * 0.05, 1e-9);
  const z = diff / spread;
  const ratio = expected !== 0 ? current / expected : null;
  const rel = expected !== 0 ? Math.abs(diff) / Math.abs(expected) : diff === 0 ? 0 : Infinity;
  const direction =
    Math.abs(z) >= zMin && rel >= relative ? (diff > 0 ? Direction.MORE : Direction.LESS) : Direction.USUAL;
  return { direction, ratio, z };
}

// ---------------------------------------------------------------- freshness

export function formatAgo(ms) {
  // The house's words for an age (art direction §2.4.6), with seconds kept below a minute,
  // where a live stream goes stale: "just now", "12 s ago", "4 min ago", "1 h 50 min ago", "2 days ago".
  const age = Math.max(0, ms);
  if (age < 5 * SECOND) return 'just now';
  if (age < MINUTE) return `${Math.floor(age / SECOND)} s ago`;
  if (age < HOUR) return `${Math.floor(age / MINUTE)} min ago`;
  if (age < 48 * HOUR) {
    const h = Math.floor(age / HOUR);
    const m = Math.floor((age % HOUR) / MINUTE);
    return m ? `${h} h ${m} min ago` : `${h} h ago`;
  }
  return `${Math.floor(age / DAY)} days ago`;
}

/**
 * The freshness of a source at time t.
 * heard: { createdAt, lastHeard, failedAt, failReason }
 */
export function freshnessAt(heard, { staleAfterMs, deadAfterMs }, t) {
  const { createdAt, lastHeard = null, failedAt = null, failReason = null } = heard;
  const ago = lastHeard == null ? null : Math.max(0, t - lastHeard);
  const heardText = lastHeard == null ? null : `last heard ${formatAgo(ago)}`;
  if (failedAt != null && (lastHeard == null || failedAt >= lastHeard)) {
    const reason = failReason || 'connection lost';
    return {
      state: Freshness.DEAD,
      lastHeard,
      ago,
      reason,
      text: `${heardText ?? 'not heard since the page opened'}, ${reason}`,
    };
  }
  if (lastHeard == null) {
    const dead = t - createdAt >= deadAfterMs;
    return {
      state: dead ? Freshness.DEAD : Freshness.WAITING,
      lastHeard,
      ago,
      reason: dead ? 'never heard' : null,
      text: dead ? 'not heard since the page opened' : 'not heard yet',
    };
  }
  const state = ago < staleAfterMs ? Freshness.FRESH : ago < deadAfterMs ? Freshness.STALE : Freshness.DEAD;
  return { state, lastHeard, ago, reason: null, text: heardText };
}

// ---------------------------------------------------------------- the layer

/**
 * One live layer. The layer's own module (its connection to the source)
 * calls heard / event / count / sample / fail; the page calls tick and
 * snapshot once a second; renderers and voices subscribe with onEvent.
 */
export function createLayer(config, { now = Date.now, futureToleranceMs = 5 * SECOND } = {}) {
  const def = defineLayer(config);
  const createdAt = now();
  let lastHeard = null;
  let firstHeard = null; // since the page opened, or since the source was heard again after failing
  let failedAt = null;
  let failReason = null;
  let level = null; // { value, t } for measure "level"
  let nextLearn = null;
  let note = null; // one plain line the layer's module wants said beside its freshness
  let attention = false; // the layer's module says it departs from itself (a squall, a dark country)
  let caption = null; // { text, short, ago, weight } (caption.js): the one sentence it would say in the caption line, and how much it matters
  const counted = def.measure === 'count' ? createRateCounter(def.rate) : null;
  const shown = createRateCounter(def.rate);
  const baseline = def.baseline ? createBaseline(def.baseline) : null;
  const listeners = new Set();

  // An event stamped in the future (a skewed clock at the source) is placed now.
  const placeInTime = (t, received) => (t > received + futureToleranceMs ? received : t);

  function heard(t = now()) {
    if (!isTime(t)) throw new TypeError('heard(t) needs a time in milliseconds');
    // Heard again after a failure: the rate starts afresh, so the silence is not counted as a quiet spell.
    if (firstHeard != null && failedAt != null && failedAt >= lastHeard) {
      counted?.clear();
      shown.clear();
      firstHeard = null;
    }
    if (firstHeard == null) firstHeard = t;
    if (lastHeard == null || t > lastHeard) lastHeard = t;
  }

  function fail(reason = 'connection lost', t = now()) {
    failedAt = t;
    failReason = reason;
  }

  function count(amount = 1, t = now()) {
    if (!counted) throw new Error(`layer ${def.id} measures a level, not a count`);
    const received = now();
    heard(received);
    return counted.add(amount, placeInTime(t, received));
  }

  /**
   * One event. counted: it was already counted (thinning). heard: false when the event is drawn
   * later than its source was heard (sparks spread over the minute after a reading), so drawing
   * it never keeps a silent source looking fresh.
   */
  function event(e, { counted: alreadyCounted = false, heard: fromSource = true } = {}) {
    if (!e || !isTime(e.t)) throw new TypeError(`layer ${def.id}: an event needs its real time t in milliseconds`);
    const received = now();
    const t = placeInTime(e.t, received);
    if (fromSource) heard(received);
    if (counted && !alreadyCounted) counted.add(1, t);
    shown.add(1, t);
    const out = Object.freeze({ ...e, t, layer: def.id, receivedAt: received });
    for (const fn of listeners) fn(out);
    return out;
  }

  function sample(value, t = now()) {
    if (def.measure !== 'level') throw new Error(`layer ${def.id} counts events; use count() or event()`);
    if (!Number.isFinite(value)) throw new TypeError(`layer ${def.id}: a sample is a finite number`);
    // A level is heard at the time it measures, so a reading made long ago never looks fresh.
    const at = placeInTime(t, now());
    heard(at);
    level = { value, t: at };
  }

  function onEvent(fn) {
    listeners.add(fn);
    return () => listeners.delete(fn);
  }

  const freshness = (t) => freshnessAt({ createdAt, lastHeard, failedAt, failReason }, def.freshness, t);

  function current(t) {
    if (counted) return firstHeard == null ? null : counted.perSecond(t, firstHeard);
    return level ? level.value : null;
  }

  /** Learn the baseline on its own cadence, from fresh data only. */
  function tick(t = now()) {
    if (!baseline) return;
    const every = def.baseline.learnEveryMs;
    if (nextLearn == null) nextLearn = Math.ceil(t / every) * every;
    if (t < nextLearn) return;
    const at = nextLearn;
    nextLearn = Math.floor(t / every) * every + every;
    const fresh = freshness(t).state === Freshness.FRESH;
    const warm = counted ? firstHeard != null && at - firstHeard >= def.rate.windowMs : level != null;
    if (fresh && warm) baseline.learn(current(t), at);
  }

  function snapshot(t = now()) {
    const fresh = freshness(t);
    const value = current(t);
    const expectation = baseline ? baseline.expect(t) : null;
    // A count is judged only once its window is full: a rate over the first seconds is not yet a rate.
    const warm = !counted || (firstHeard != null && t - firstHeard >= def.rate.windowMs);
    const deviation =
      fresh.state === Freshness.FRESH && warm
        ? compareToBaseline(value, expectation, def.deviation)
        : { direction: Direction.UNKNOWN, ratio: null, z: null };
    let thinning = null;
    if (counted) {
      const all = counted.total(t);
      const drawn = shown.total(t);
      if (all > 0 && drawn < all) {
        thinning = {
          shown: drawn,
          counted: all,
          text: drawn > 0 ? `1 in ${Math.round(all / drawn)} shown` : `none of ${Math.round(all)} shown`,
        };
      }
    }
    return {
      id: def.id,
      name: def.name,
      source: def.source,
      place: def.place,
      voice: def.voice,
      freshness: fresh,
      value: { current: fresh.state === Freshness.WAITING ? null : value, unit: def.unit, measure: def.measure },
      baseline: expectation,
      deviation,
      thinning,
      note,
      attention,
      caption,
    };
  }

  /** Say one plain thing beside the layer's freshness (null says nothing). */
  function setNote(text) {
    note = text || null;
  }

  /** Say whether the layer departs from itself in a way its module alone can see; its line then comes forward. */
  function setAttention(value) {
    attention = Boolean(value);
  }

  /** The sentence this layer would say in the caption line, from caption.js, with its weight: the heaviest of all layers is said; null says nothing. */
  function setCaption(sentence) {
    caption = sentence ?? null;
  }

  return { definition: def, heard, fail, count, event, sample, onEvent, tick, snapshot, baseline, setNote, setAttention, setCaption };
}

// ---------------------------------------------------------------- the registry

/** All layers of the page, in the order they were added. */
export function createRegistry({ now = Date.now } = {}) {
  const layers = new Map();
  return {
    add(config) {
      const layer = createLayer(config, { now });
      if (layers.has(layer.definition.id)) throw new Error(`layer ${layer.definition.id} is already added`);
      layers.set(layer.definition.id, layer);
      return layer;
    },
    remove(id) {
      return layers.delete(id);
    },
    get(id) {
      return layers.get(id) ?? null;
    },
    list() {
      return [...layers.values()];
    },
    tick(t = now()) {
      for (const layer of layers.values()) layer.tick(t);
    },
    snapshot(t = now()) {
      return [...layers.values()].map((layer) => layer.snapshot(t));
    },
  };
}

/** The page's plain status line: says so when nothing is live. null when something is. */
export function liveSummary(snapshots) {
  if (snapshots.length === 0) return 'No layers are live yet.';
  if (!snapshots.some((s) => s.freshness.state === Freshness.FRESH)) return 'No layer is live right now.';
  return null;
}
