// The sound engine's skeleton, on Web Audio. Off until the listener clicks:
// no AudioContext exists before start() is called from a click.
//
// Graph:  per layer: carrier (sine) ─┐
//                    voice bus ──────┴─ channel gain ─ pan ─┐
//                                                           master ─ limiter ─ out
// The channel gain carries the carrier level and the mute; the voice bus is
// where the layer's own voice (step 3 onward) connects, so a mute silences
// both. What sounds is decided by voices.js; this module only carries it out.

import { planVoices } from './voices.js';

const FADE = 1.5; // seconds, time constant for carriers coming and going
const MASTER_FADE = 0.4;

export function createSound({ onPlan = () => {} } = {}) {
  let ctx = null;
  let master = null;
  let on = false;
  let snapshots = [];
  const muted = new Set();
  const channels = new Map();

  function build() {
    const AudioContextClass = globalThis.AudioContext || globalThis.webkitAudioContext;
    if (!AudioContextClass) throw new Error('this browser has no Web Audio');
    ctx = new AudioContextClass({ latencyHint: 'playback' });
    master = ctx.createGain();
    master.gain.value = 0;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -18;
    limiter.ratio.value = 8;
    master.connect(limiter).connect(ctx.destination);
  }

  function channelFor(voice) {
    let ch = channels.get(voice.id);
    if (ch) return ch;
    const carrier = ctx.createOscillator();
    carrier.type = 'sine';
    carrier.frequency.value = voice.hz;
    const carrierLevel = ctx.createGain();
    carrierLevel.gain.value = 0;
    const bus = ctx.createGain(); // the layer's own voice connects here
    const channel = ctx.createGain(); // mute
    channel.gain.value = voice.muted ? 0 : 1;
    const pan = ctx.createStereoPanner();
    pan.pan.value = voice.pan;
    carrier.connect(carrierLevel).connect(channel);
    bus.connect(channel);
    channel.connect(pan).connect(master);
    carrier.start();
    ch = { carrier, carrierLevel, bus, channel, pan };
    channels.set(voice.id, ch);
    return ch;
  }

  function dropChannel(id) {
    const ch = channels.get(id);
    if (!ch) return;
    channels.delete(id);
    const t = ctx.currentTime;
    ch.channel.gain.setTargetAtTime(0, t, 0.2);
    ch.carrier.stop(t + 2);
    ch.carrier.onended = () => ch.pan.disconnect();
  }

  function apply() {
    const plan = planVoices(snapshots, { on, muted });
    if (ctx) {
      const t = ctx.currentTime;
      const ids = new Set();
      for (const v of plan.voices) {
        ids.add(v.id);
        // Nodes are made for a layer only once it first has something to say.
        if (!channels.has(v.id) && !v.audible) continue;
        const ch = channelFor(v);
        ch.carrierLevel.gain.setTargetAtTime(v.muted ? 0 : v.gain, t, FADE);
        ch.channel.gain.setTargetAtTime(v.muted ? 0 : 1, t, 0.1);
        ch.carrier.frequency.setValueAtTime(v.hz, t);
        ch.pan.pan.setValueAtTime(v.pan, t);
      }
      for (const id of [...channels.keys()]) if (!ids.has(id)) dropChannel(id);
    }
    onPlan(plan);
    return plan;
  }

  return {
    /** Call from a click. */
    async start() {
      if (!ctx) build();
      await ctx.resume();
      on = true;
      master.gain.setTargetAtTime(1, ctx.currentTime, MASTER_FADE);
      return apply();
    },
    async stop() {
      on = false;
      const plan = apply();
      if (ctx) {
        master.gain.setTargetAtTime(0, ctx.currentTime, MASTER_FADE / 2);
        setTimeout(() => {
          if (!on && ctx.state === 'running') ctx.suspend();
        }, 1500);
      }
      return plan;
    },
    get on() {
      return on;
    },
    setMuted(id, value) {
      if (value) muted.add(id);
      else muted.delete(id);
      return apply();
    },
    isMuted: (id) => muted.has(id),
    /** Called with the registry's snapshots, once a second. */
    sync(next) {
      snapshots = next;
      return apply();
    },
    /** Where a layer's own voice connects (null until sound is on and the layer has a channel). */
    busFor(id) {
      return channels.get(id)?.bus ?? null;
    },
    get context() {
      return ctx;
    },
  };
}
