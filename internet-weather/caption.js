// The caption line's sentences (art direction §9.2, §9.3): the page's voice, in one table.
// The page is silent while the map is calm. When something departs, the heaviest sentence
// of all the layers is said: one true, specific sentence with one live number. A layer
// says its sentence through layer.setCaption(text, weight); main.js says the heaviest.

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

/**
 * Outages. dark: [{ name, signal, fall }], darkest first; agoMs: how old IODA's reading is.
 *   fresh, one dark:   "Iran's networks were at a third of usual 25 min ago."
 *   fresh, more dark:  "Iran's networks were at a third of usual 25 min ago; 2 more countries dark."
 *   stale, dark:       "IODA, last heard 14 h 5 min ago, had Iran's networks at a third of usual."
 *   stale, none dark:  "Outages as IODA last reported them, 14 h 5 min ago: no country dark."
 */
export function outages({ dark, agoMs, fresh }) {
  const ago = formatAgo(agoMs);
  if (!dark.length) return fresh ? null : { text: `Outages as IODA last reported them, ${ago}: no country dark.`, weight: WEIGHT.stale };
  const [d] = dark;
  const at = share(1 - d.fall);
  if (!fresh) {
    const had = d.signal === 'merit-nt' ? `${possessive(d.name)} darknet traffic` : `${possessive(d.name)} networks`;
    return { text: `IODA, last heard ${ago}, had ${had} at ${at} of usual.`, weight: WEIGHT.darkStale };
  }
  const more = dark.length > 1 ? `; ${dark.length - 1} more ${dark.length === 2 ? 'country' : 'countries'} dark` : '';
  return { text: `${possessive(d.name)} ${what(d.signal)} at ${at} of usual ${ago}${more}.`, weight: WEIGHT.dark };
}

/** A squall: "Iran is announcing routes at 12× its recent rate." (who: a country's name or "AS13335") */
export function squall({ who, times }) {
  return { text: `${who} is announcing routes at ${Math.round(times)}× its recent rate.`, weight: WEIGHT.squall };
}

/** An exchange off its curve: "LONAP carries 2.4 Tb/s, well above its usual for this time of day." */
export function tide({ name, rate, direction }) {
  return { text: `${name} carries ${rate}, well ${direction === 'more' ? 'above' : 'below'} its usual for this time of day.`, weight: WEIGHT.tide };
}

/** Exchanges stale: "The exchanges were last heard 3 h 10 min ago; their circles are dashed." */
export function tidesStale({ agoMs }) {
  return { text: `The exchanges were last heard ${formatAgo(agoMs)}; their circles are dashed.`, weight: WEIGHT.stale };
}

/** Routing as a whole: "Routes are being announced at 1.8× the usual for this hour." */
export function routingRate({ ratio }) {
  return { text: `Routes are being announced at ${ratio.toFixed(1)}× the usual for this hour.`, weight: WEIGHT.rate };
}

/** The routing stream silent: "The routing stream has been silent since 11:02 UTC; no rain falls." */
export function routingSilent({ since }) {
  return { text: `The routing stream has been silent since ${new Date(since).toISOString().slice(11, 16)} UTC; no rain falls.`, weight: WEIGHT.silent };
}

/** Of every layer's sentence, the heaviest; the first in the page's order when equal. '' when calm. */
export function heaviest(snapshots) {
  let best = null;
  for (const s of snapshots) if (s.caption && (!best || s.caption.weight > best.weight)) best = s.caption;
  return best?.text ?? '';
}
