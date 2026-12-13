// The layers' own voices, on Web Audio. Each plays into its layer's bus
// (sound.busFor(id)), so the layer's mute and its channel silence it too.
// Pitched voices stay on the carriers' consonant set (voices.js).

import { ROOT_HZ } from './voices.js';

let noise = null; // one second of white noise per audio context, from a fixed sequence

function noiseFor(ctx) {
  if (noise?.ctx === ctx) return noise.buffer;
  const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let x = 2463534242;
  for (let i = 0; i < data.length; i++) {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    data[i] = (x >>> 0) / 2 ** 31 - 1;
  }
  noise = { ctx, buffer };
  return buffer;
}

/** One grain of rain: a few milliseconds of band-passed noise, panned. key (32 bits) sets its colour. */
export function grain(bus, { pan = 0, key = 0, cool = false } = {}) {
  const ctx = bus.context;
  const t = ctx.currentTime + 0.02;
  const source = ctx.createBufferSource();
  source.buffer = noiseFor(ctx);
  const band = ctx.createBiquadFilter();
  band.type = 'bandpass';
  band.frequency.value = (cool ? 1800 : 2600) + (key % 3000);
  band.Q.value = 1.2;
  const envelope = ctx.createGain();
  envelope.gain.setValueAtTime(0, t);
  envelope.gain.linearRampToValueAtTime(cool ? 0.22 : 0.16, t + 0.002);
  envelope.gain.exponentialRampToValueAtTime(0.0005, t + 0.04);
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));
  source.connect(band).connect(envelope).connect(panner).connect(bus);
  source.start(t, (key % 900) / 1000, 0.05);
  source.onended = () => panner.disconnect();
}

// Bells keep to the major triad of the carriers' root (A, C sharp, E), from an
// octave below it, so a bell never makes a second against a carrier.
const BELL_RATIOS = [1, 5 / 4, 3 / 2, 2, 3];

/** A low bell's pitch for a name (a country code): fixed, from the root's triad, an octave below the root. */
export function bellHz(name) {
  let h = 7;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 9973;
  return (ROOT_HZ / 2) * BELL_RATIOS[h % BELL_RATIOS.length];
}

/** A low bell: struck once, then held softly until released. */
export function bell(bus, hz) {
  const ctx = bus.context;
  const t = ctx.currentTime + 0.02;
  const out = ctx.createGain();
  out.connect(bus);
  const oscillators = [];
  const partial = (ratio, strike, decay, hold) => {
    const osc = ctx.createOscillator();
    osc.frequency.value = hz * ratio;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(strike, t + 0.01);
    gain.gain.setTargetAtTime(hold, t + 0.01, decay);
    osc.connect(gain).connect(out);
    osc.start(t);
    oscillators.push(osc);
  };
  // Harmonic partials, so the bell stays consonant with the carriers.
  partial(1, 0.07, 3, 0.012);
  partial(2, 0.05, 2, 0.005);
  partial(3, 0.03, 1.2, 0.003);
  partial(4, 0.02, 0.7, 0);
  return {
    release() {
      const now = ctx.currentTime;
      out.gain.setTargetAtTime(0, now, 1.5);
      for (const osc of oscillators) osc.stop(now + 8);
      oscillators[0].onended = () => out.disconnect();
    },
  };
}

/** A certificate's birth: a high, soft tick on the consonant set, a few milliseconds long. */
export function tick(bus, { degree = 0, pan = 0 } = {}) {
  const ctx = bus.context;
  const t = ctx.currentTime + 0.02;
  const osc = ctx.createOscillator();
  osc.frequency.value = ROOT_HZ * 8 * BELL_RATIOS[degree % 4]; // A5 and its triad
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0, t);
  gain.gain.linearRampToValueAtTime(0.025, t + 0.002);
  gain.gain.exponentialRampToValueAtTime(0.0002, t + 0.06);
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));
  osc.connect(gain).connect(panner).connect(bus);
  osc.start(t);
  osc.stop(t + 0.08);
  osc.onended = () => panner.disconnect();
}

/** A human edit: a plucked note, pitched by its language, louder and longer for a larger edit (size 0..1). */
export function pluck(bus, { degree = 0, size = 0.3, pan = 0 } = {}) {
  const ctx = bus.context;
  const t = ctx.currentTime + 0.02;
  const hz = ROOT_HZ * 4 * [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3][degree % 5]; // a major pentatonic over A4
  const out = ctx.createGain();
  out.gain.setValueAtTime(0, t);
  out.gain.linearRampToValueAtTime(0.015 + 0.04 * size, t + 0.004);
  out.gain.setTargetAtTime(0, t + 0.004, 0.15 + 0.6 * size);
  const panner = ctx.createStereoPanner();
  panner.pan.value = Math.max(-1, Math.min(1, pan));
  out.connect(panner).connect(bus);
  for (const [ratio, level] of [[1, 1], [2, 0.35], [3, 0.12]]) {
    const osc = ctx.createOscillator();
    osc.frequency.value = hz * ratio;
    const g = ctx.createGain();
    g.gain.value = level;
    osc.connect(g).connect(out);
    osc.start(t);
    osc.stop(t + 4);
    if (ratio === 1) osc.onended = () => panner.disconnect();
  }
}

/**
 * The tide: a bed of filtered noise whose filter sweeps slowly with the
 * exchanges' traffic against their daily curves (level about 1 when usual).
 */
export function tideBed(bus) {
  const ctx = bus.context;
  const source = ctx.createBufferSource();
  source.buffer = noiseFor(ctx);
  source.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 400;
  filter.Q.value = 0.7;
  const gain = ctx.createGain();
  gain.gain.value = 0;
  gain.gain.setTargetAtTime(0.02, ctx.currentTime, 4);
  source.connect(filter).connect(gain).connect(bus);
  source.start();
  return {
    set(level) {
      const hz = 250 + 650 * Math.max(0, Math.min(2, level)); // 900 Hz at usual, sweeping over minutes
      filter.frequency.setTargetAtTime(hz, ctx.currentTime, 60);
    },
    release() {
      gain.gain.setTargetAtTime(0, ctx.currentTime, 2);
      source.stop(ctx.currentTime + 10);
      source.onended = () => gain.disconnect();
    },
  };
}
