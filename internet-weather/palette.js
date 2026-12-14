// The colours, in one place. sRGB hex.
//
// Neutrals carry the normal state: warm greys and one warm off-white.
// Two accents are reserved for meaning and are not used by the ground:
//   cool  = more than usual for this hour (a surge, a burst)
//   warm  = less than usual, or hurt (an outage, a mass withdrawal)
// Amount is lightness, never hue. Stale and dead are texture and outline
// (see style.css), never a colour.

export const ground = Object.freeze({
  page: '#161412', // around the map
  sea: '#1d1b19', // the night ground: deep warm grey, never black
  land: '#272421', // one step lighter than sea
  coast: '#5b5955', // a hairline, lighter than land and nearly neutral
  dayLift: 0.05, // how much lighter the sunlit side is (0..1 of full scale), through a soft twilight: readable, still quiet
  dim: '#0b0a09', // where a country is hurt the land sinks toward this: lightness only
  veilLift: 0.045, // how much lighter the hatching of an absent layer is: very faint
});

export const ink = Object.freeze({
  text: '#d8d1c6', // the warm off-white
  quiet: '#8c857b',
  faint: '#5e5852',
});

export const accent = Object.freeze({
  cool: '#86aac6',
  warm: '#d4925f',
});

/** '#rrggbb' to [r, g, b] in 0..1 (still sRGB-encoded). */
export function rgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/**
 * A neutral for an amount 0..1, by lightness only: from the sea up toward
 * the off-white, linear in OKLab lightness so equal steps look equal.
 */
export function neutralFor(amount) {
  const t = Math.max(0, Math.min(1, amount));
  const a = toOklab(rgb(ground.sea));
  const b = toOklab(rgb(ink.text));
  return fromOklab(a.map((v, i) => v + (b[i] - v) * t));
}

const toLinear = (c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function toOklab([r, g, b]) {
  const [R, G, B] = [r, g, b].map(toLinear);
  const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
  const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
  const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
}

export function fromOklab([L, A, B]) {
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const lin = [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ];
  return lin.map((c) => Math.max(0, Math.min(1, toSrgb(c))));
}
