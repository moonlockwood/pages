// What should sound, decided from the layers' snapshots. Pure: no Web Audio
// here, so it is tested offline (tests/voices.test.js); sound.js carries out
// the plan.
//
// Each layer has one carrier: a faint steady tone while its data is fresh,
// quieter while stale, silence when dead or not yet heard. Carriers are
// pitched on a consonant set over one low root so that any number of them
// can sound together for hours. A layer's own voice (rain, bells, ticks,
// plucks) plugs into the same channel later and obeys the same mute.

import { Freshness } from './layers.js';

export const ROOT_HZ = 110; // A2
// Just intervals over the root: unison, fifth, major third, octave, major sixth,
// ninth, twelfth, tenth, thirteenth, double octave. No seconds or sevenths.
export const RATIOS = Object.freeze([1, 3 / 2, 5 / 4, 2, 5 / 3, 9 / 4, 3, 5 / 2, 10 / 3, 4]);
export const CARRIER_GAIN = 0.012; // faint: about -38 dBFS per carrier
export const STALE_FACTOR = 0.35; // a stale layer's carrier fades toward silence

const mod = (a, n) => ((a % n) + n) % n;

export function carrierHz(degree) {
  return ROOT_HZ * RATIOS[mod(Math.round(degree), RATIOS.length)];
}

function carrierGain(state) {
  if (state === Freshness.FRESH) return CARRIER_GAIN;
  if (state === Freshness.STALE) return CARRIER_GAIN * STALE_FACTOR;
  return 0; // dead air is silence; so is a source not yet heard
}

/**
 * @param snapshots  the registry's snapshots, in layer order
 * @param on         whether the listener has turned sound on
 * @param muted      a Set of layer ids the listener has muted
 * @returns { on, voices: [...], playing: [...], legend }
 */
export function planVoices(snapshots, { on = false, muted = new Set() } = {}) {
  const voices = snapshots.map((s, index) => {
    const state = s.freshness.state;
    const isMuted = muted.has(s.id);
    const level = carrierGain(state);
    const audible = on && !isMuted && level > 0;
    return {
      id: s.id,
      name: s.name,
      source: s.source.name,
      freshness: state,
      muted: isMuted,
      hz: carrierHz(s.voice?.degree ?? index),
      pan: Math.max(-1, Math.min(1, s.voice?.pan ?? 0)),
      gain: audible ? level : 0,
      audible,
    };
  });
  const playing = voices.filter((v) => v.audible);
  return { on, voices, playing, legend: legendText(on, voices, playing) };
}

function legendText(on, voices, playing) {
  if (!on) return 'Sound is off.';
  if (playing.length === 0) {
    if (voices.length === 0) return 'Nothing is playing: no layers are live yet.';
    if (voices.every((v) => v.muted)) return 'Nothing is playing: every voice is muted.';
    return 'Nothing is playing: no layer is live right now.';
  }
  const names = playing.map((v) => `${v.name} (${v.source})${v.freshness === Freshness.STALE ? ', fading' : ''}`);
  return `Playing: ${names.join('; ')}.`;
}
