// Reduced motion. Nothing on the page moves for decoration and the camera
// never moves by itself; with prefers-reduced-motion on, what would move
// (an event's ring, a region darkening) becomes a stepped change instead.
// Layers ask here rather than reading the media query themselves.

const query = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)') ?? null;
const listeners = new Set();

export function reducedMotion() {
  return query ? query.matches : false;
}

/** The duration to animate over: 0 (a step) when motion is reduced. */
export function duration(ms) {
  return reducedMotion() ? 0 : ms;
}

export function onMotionChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function mark() {
  if (globalThis.document) document.documentElement.dataset.motion = reducedMotion() ? 'reduced' : 'full';
  for (const fn of listeners) fn(reducedMotion());
}

query?.addEventListener?.('change', mark);
mark();
