import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planVoices, carrierHz, ROOT_HZ, RATIOS, CARRIER_GAIN } from '../voices.js';
import { createRegistry, SECOND, MINUTE } from '../layers.js';

function clock(start = Date.UTC(2026, 11, 13, 0, 0, 0)) {
  let t = start;
  const now = () => t;
  now.advance = (ms) => (t += ms);
  return now;
}

const config = (id, extra = {}) => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  source: { name: `${id} source`, url: 'https://example.invalid/' },
  freshness: { staleAfterMs: 30 * SECOND, deadAfterMs: 2 * MINUTE },
  ...extra,
});

test('with no layers, nothing is playing, and the legend says so', () => {
  assert.equal(planVoices([], { on: false }).legend, 'Sound is off.');
  const plan = planVoices([], { on: true });
  assert.deepEqual(plan.voices, []);
  assert.equal(plan.legend, 'Nothing is playing: no layers are live yet.');
});

test('a carrier sounds only while fresh, fades while stale, and is silent when dead', () => {
  const now = clock();
  const reg = createRegistry({ now });
  const routing = reg.add(config('routing'));
  reg.add(config('outages'));
  routing.heard();
  let plan = planVoices(reg.snapshot(), { on: true });
  assert.deepEqual(plan.playing.map((v) => v.id), ['routing']);
  assert.equal(plan.voices[0].gain, CARRIER_GAIN);
  assert.equal(plan.voices[1].gain, 0, 'not yet heard is silent');
  assert.equal(plan.legend, 'Playing: Routing (routing source).');
  now.advance(45 * SECOND);
  plan = planVoices(reg.snapshot(), { on: true });
  assert.ok(plan.voices[0].gain > 0 && plan.voices[0].gain < CARRIER_GAIN);
  assert.match(plan.legend, /fading/);
  now.advance(5 * MINUTE);
  plan = planVoices(reg.snapshot(), { on: true });
  assert.equal(plan.playing.length, 0);
  assert.equal(plan.legend, 'Nothing is playing: no layer is live right now.');
});

test('off means silent, and a mute silences one voice', () => {
  const now = clock();
  const reg = createRegistry({ now });
  reg.add(config('routing')).heard();
  reg.add(config('voices')).heard();
  assert.equal(planVoices(reg.snapshot(), { on: false }).playing.length, 0);
  const plan = planVoices(reg.snapshot(), { on: true, muted: new Set(['routing']) });
  assert.deepEqual(plan.playing.map((v) => v.id), ['voices']);
  assert.equal(plan.voices[0].muted, true);
  const all = planVoices(reg.snapshot(), { on: true, muted: new Set(['routing', 'voices']) });
  assert.equal(all.legend, 'Nothing is playing: every voice is muted.');
});

test('carriers are consonant: every pitch is a small-integer ratio over one root', () => {
  for (let d = 0; d < 20; d++) {
    const ratio = carrierHz(d) / ROOT_HZ;
    assert.ok(RATIOS.includes(ratio));
    // small-integer ratio: numerator and denominator under 11
    const found = [1, 2, 3, 4, 5, 6].some((den) => Math.abs(ratio * den - Math.round(ratio * den)) < 1e-9 && Math.round(ratio * den) <= 10);
    assert.ok(found, `ratio ${ratio}`);
  }
  assert.equal(carrierHz(0), 110);
});
