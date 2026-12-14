// The caption line's sentences (art direction §9.2, §9.3): the page's voice, in one table.
// The page is silent while the map is calm. When something departs, the heaviest sentence
// of all the layers is said: one true, specific sentence with one live number. A layer
// says its sentence through layer.setCaption(sentence); main.js says the heaviest.

import { formatAgo } from './layers.js';

/** How much each situation matters: fresh news before stale, the hurt before the busy. */
export const WEIGHT = Object.freeze({
  dark: 6, // a country dark in a fresh reading
  squall: 5, // a country or network announcing far above its recent rate
  tide: 4, // an exchange well off its daily curve
  rate: 3, // routing as a whole busier or quieter than usual for this hour
  darkStale: 2, // a country dark in IODA's last reading, which is stale
  silent: 1.5, // a live stream gone silent
  stale: 1, // a polled layer stale, with nothing departing in its last picture
});

// A share in words where it is close to a simple one, else in percent.
const SHARES = [[1 / 4, 'a quarter'], [1 / 3, 'a third'], [1 / 2, 'half'], [2 / 3, 'two thirds'], [3 / 4, 'three quarters']];
export function share(fraction) {
  if (fraction < 0.05) return 'almost nothing';
  const near = SHARES.find(([f]) => Math.abs(f - fraction) < 0.025);
  return near ? near[1] : `${Math.round(fraction * 100)}%`;
}

const possessive = (name) => (name.endsWith('s') ? `${name}'` : `${name}'s`);
const what = (signal) => (signal === 'merit-nt' ? 'darknet traffic was' : 'networks were');

// A sentence's age is not part of its words: it is written {ago} and carried beside them, so the
// caption line can tick it in place and crossfade only when the words themselves change.
// Each sentence has a short form for the phone, one line at its 44-character measure (§9.2),
// with the same one number. A form with a place's name falls back to the place's code
// when the name is too long for the line.
export const PHONE = 44;
const fit = (...forms) => forms.find((f) => f.length <= PHONE) ?? forms.at(-1);
const percent = (fraction) => `${Math.round(fraction * 100)}%`;

/** The sentence as read: its words with its age in place. */
export const words = (s, phone = false) => (phone ? s.short : s.text).replace('{ago}', s.ago ?? '');

/**
 * Outages. dark: [{ name, code, signal, fall }], darkest first; agoMs: how old IODA's reading is.
 *   fresh, one dark:   "Iran's networks were at a third of usual 25 min ago."   phone: "Iran at 34% of usual."
 *   fresh, more dark:  "Iran's networks were at a third of usual 25 min ago; 2 more countries dark."
 *                                                                              phone: "Iran at 34% of usual; 2 more dark."
 *   stale, dark:       "IODA, last heard 14 h 5 min ago, had Iran's networks at a third of usual."
 *                                                                              phone: "Last heard, Iran was at 34% of usual."
 *   stale, none dark:  "Outages as IODA last reported them, 14 h 5 min ago: no country dark."
 *                                                                              phone: "IODA last heard 14 h 5 min ago: none dark."
 */
export function outages({ dark, agoMs, fresh }) {
  const ago = formatAgo(agoMs);
  if (!dark.length) {
    return fresh ? null : { text: 'Outages as IODA last reported them, {ago}: no country dark.', short: 'IODA last heard {ago}: none dark.', ago, weight: WEIGHT.stale };
  }
  const [d] = dark;
  const at = share(1 - d.fall);
  const pc = percent(1 - d.fall);
  if (!fresh) {
    const had = d.signal === 'merit-nt' ? `${possessive(d.name)} darknet traffic` : `${possessive(d.name)} networks`;
    return {
      text: `IODA, last heard {ago}, had ${had} at ${at} of usual.`,
      short: fit(`Last heard, ${d.name} was at ${pc} of usual.`, `Last heard, ${d.code} was at ${pc} of usual.`),
      ago,
      weight: WEIGHT.darkStale,
    };
  }
  const n = dark.length - 1;
  const more = n ? `; ${n} more ${n === 1 ? 'country' : 'countries'} dark` : '';
  return {
    text: `${possessive(d.name)} ${what(d.signal)} at ${at} of usual {ago}${more}.`,
    short: fit(...(n ? [`${d.name} at ${pc} of usual; ${n} more dark.`] : []), `${d.name} at ${pc} of usual.`, `${d.code} at ${pc} of usual.`),
    ago,
    weight: WEIGHT.dark,
  };
}

/** A squall: "Iran is announcing routes at 12× its recent rate."  phone: "Iran: routes at 12× its recent rate." */
export function squall({ who, code = who, times }) {
  const x = `${Math.round(times)}×`;
  return { text: `${who} is announcing routes at ${x} its recent rate.`, short: fit(`${who}: routes at ${x} its recent rate.`, `${code}: routes at ${x} its recent rate.`), weight: WEIGHT.squall };
}

/** An exchange off its curve: "LONAP carries 2.4 Tb/s, well above its usual for this time of day."  phone: "LONAP carries 2.4 Tb/s, well above usual." */
export function tide({ name, rate, direction }) {
  const way = direction === 'more' ? 'above' : 'below';
  return { text: `${name} carries ${rate}, well ${way} its usual for this time of day.`, short: `${name} carries ${rate}, well ${way} usual.`, weight: WEIGHT.tide };
}

/** Exchanges stale: "The exchanges were last heard 3 h 10 min ago; their circles are dashed."  phone: "Exchanges last heard 3 h 10 min ago." */
export function tidesStale({ agoMs }) {
  return { text: 'The exchanges were last heard {ago}; their circles are dashed.', short: 'Exchanges last heard {ago}.', ago: formatAgo(agoMs), weight: WEIGHT.stale };
}

/** Routing as a whole: "Routes are being announced at 1.8× the usual for this hour."  phone: "Routing at 1.8× its usual for this hour." */
export function routingRate({ ratio }) {
  const x = `${ratio.toFixed(1)}×`;
  return { text: `Routes are being announced at ${x} the usual for this hour.`, short: `Routing at ${x} its usual for this hour.`, weight: WEIGHT.rate };
}

/** The routing stream silent: "The routing stream has been silent since 11:02 UTC; no rain falls."  phone: "Routing silent since 11:02 UTC; no rain." */
export function routingSilent({ since }) {
  const at = new Date(since).toISOString().slice(11, 16);
  return { text: `The routing stream has been silent since ${at} UTC; no rain falls.`, short: `Routing silent since ${at} UTC; no rain.`, weight: WEIGHT.silent };
}

/** Of every layer's sentence, the heaviest; the first in the page's order when equal. null when calm. */
export function heaviest(snapshots) {
  let best = null;
  for (const s of snapshots) if (s.caption && (!best || s.caption.weight > best.weight)) best = s.caption;
  return best;
}
