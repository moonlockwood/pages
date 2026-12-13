// camera.js: the house camera (art direction §7.1–§7.5). Pure arithmetic, no drawing.
//
// The camera has a goal and a state: yaw, pitch and log10 of distance. Every
// frame the state moves toward the goal by critically damped exponential
// smoothing, frame-rate independent, never overshooting and interruptible.
// Release carries velocity (inertia). A change of target is a flight on van
// Wijk and Nuij's path (ρ = 1.4), never a cut. The target itself is a function
// the page gives, so a moving body is followed.

const approach = (from, to, dt, half) => from + (to - from) * (1 - Math.pow(2, -dt / half));
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const easeBoth = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2); // close to --e-both
const RHO = 1.4;
const PITCH_MAX = 85 * Math.PI / 180;
const SOFT = Math.log10(1.08); // a limit may be passed by 8% while the gesture lasts

export function createCamera({ fov = 40, minLogD = () => 3, maxLogD = 12, onLimit = () => {} } = {}) {
  const tanHalf = Math.tan(fov * Math.PI / 360);
  const cam = {
    fov,
    state: { yaw: 0, pitch: 0.3, logD: 4.3 },
    goal: { yaw: 0, pitch: 0.3, logD: 4.3 },
    target: () => [0, 0, 0], // where the camera looks, in the page's frame (km)
    held: false,             // a pointer is down
    velocity: null,          // inertia after release: { yaw, pitch } in rad/s
    flight: null,
    limitsSaid: new Set(),
  };

  /** The pitch eases into its clamp over its last 5°. */
  const softPitch = (p) => {
    const edge = PITCH_MAX - 5 * Math.PI / 180;
    if (Math.abs(p) <= edge) return p;
    const over = Math.abs(p) - edge;
    return Math.sign(p) * (edge + (5 * Math.PI / 180) * Math.tanh(over / (5 * Math.PI / 180)));
  };

  cam.distance = () => 10 ** cam.state.logD;
  cam.viewHeight = () => 2 * cam.distance() * tanHalf; // km across the view's height at the target

  /** Input from the hands. Each stops a flight and any inertia. */
  cam.interrupt = () => {
    if (cam.flight) {
      cam.goal.logD = cam.state.logD; cam.goal.yaw = cam.state.yaw; cam.goal.pitch = cam.state.pitch;
      const t = cam.flight.current; cam.flight = null;
      if (t) { const fixed = t; cam.target = () => fixed; }
    }
    cam.velocity = null;
  };
  cam.turn = (dYaw, dPitch) => {
    cam.interrupt();
    cam.goal.yaw += dYaw;
    cam.goal.pitch = softPitch(clamp(cam.goal.pitch + dPitch, -PITCH_MAX, PITCH_MAX));
  };
  cam.zoomBy = (factor) => {
    cam.interrupt();
    const lo = minLogD(), hi = maxLogD;
    const want = cam.goal.logD + Math.log10(factor);
    cam.goal.logD = clamp(want, lo - (cam.held ? SOFT : 0), hi + (cam.held ? SOFT : 0));
    if (want < lo && !cam.limitsSaid.has('near')) { cam.limitsSaid.add('near'); onLimit('near'); }
    if (want > hi && !cam.limitsSaid.has('far')) { cam.limitsSaid.add('far'); onLimit('far'); }
  };
  cam.setDistance = (km) => { cam.goal.logD = clamp(Math.log10(km), minLogD(), maxLogD); };

  /** Pointer down / up. On release, the mean angular velocity of the last 80 ms carries on. */
  const trail = [];
  cam.hold = () => { cam.interrupt(); cam.held = true; trail.length = 0; };
  cam.track = (t) => { trail.push([t, cam.goal.yaw, cam.goal.pitch]); while (trail.length && t - trail[0][0] > 80) trail.shift(); };
  cam.release = (t, radPerPx) => {
    cam.held = false;
    cam.goal.logD = clamp(cam.goal.logD, minLogD(), maxLogD); // back inside a soft limit
    while (trail.length && t - trail[0][0] > 80) trail.shift();
    if (trail.length < 2) return;
    const [t0, y0, p0] = trail[0], [t1, y1, p1] = trail[trail.length - 1];
    const dt = (t1 - t0) / 1000;
    if (dt <= 0) return;
    const vy = (y1 - y0) / dt, vp = (p1 - p0) / dt;
    const pxs = Math.hypot(vy, vp) / radPerPx;
    if (pxs < 20) return;
    const k = Math.min(1, 3000 / pxs);
    cam.velocity = { yaw: vy * k, pitch: vp * k, stop: 4 * radPerPx };
  };

  /**
   * Fly to a new target (a function giving its position now), arriving at distance km.
   * Path: van Wijk and Nuij, the target along the straight line, log distance on the curve.
   */
  cam.flyTo = (target, km, { reduced = false } = {}) => {
    cam.velocity = null;
    const from = cam.target();
    const p0 = from, w0 = cam.viewHeight(), w1 = 2 * km * tanHalf;
    const p1 = target();
    const u1 = Math.hypot(p1[0] - p0[0], p1[1] - p0[1], p1[2] - p0[2]);
    let S, at;
    if (u1 < 1e-6 * Math.max(w0, w1)) {
      S = Math.abs(Math.log(w1 / w0)) / RHO;
      at = (s) => ({ u: 0, w: w0 * Math.exp(Math.sign(Math.log(w1 / w0)) * RHO * s) });
    } else {
      const r2 = RHO * RHO, r4 = r2 * r2;
      const b0 = (w1 * w1 - w0 * w0 + r4 * u1 * u1) / (2 * w0 * r2 * u1);
      const b1 = (w1 * w1 - w0 * w0 - r4 * u1 * u1) / (2 * w1 * r2 * u1);
      const q0 = Math.log(Math.sqrt(b0 * b0 + 1) - b0), q1 = Math.log(Math.sqrt(b1 * b1 + 1) - b1);
      S = (q1 - q0) / RHO;
      at = (s) => ({ u: w0 / (r2 * u1) * (Math.cosh(q0) * Math.tanh(RHO * s + q0) - Math.sinh(q0)), w: w0 * Math.cosh(q0) / Math.cosh(RHO * s + q0) });
    }
    const T = reduced ? 240 : clamp(450 * S, 900, 3200);
    cam.flight = { from: p0, to: target, S, at, u1, T, t0: null, w1, reduced, km };
    cam.target = target;
  };

  /** Advance the state by dt ms (frame time now ms). Returns the target now. */
  cam.step = (dt, now) => {
    const f = cam.flight;
    if (f) {
      if (f.t0 == null) f.t0 = now;
      const t = clamp((now - f.t0) / f.T, 0, 1);
      const p1 = f.to();
      if (f.reduced) {
        f.current = t < 0.5 ? f.from : p1;
        cam.state.logD = cam.goal.logD = t < 0.5 ? cam.state.logD : Math.log10(f.km);
      } else {
        const { u, w } = f.at(f.S * easeBoth(t));
        const a = f.u1 ? clamp(u, 0, 1) : 1; // van Wijk's u is already the fraction of the way travelled
        f.current = [f.from[0] + (p1[0] - f.from[0]) * a, f.from[1] + (p1[1] - f.from[1]) * a, f.from[2] + (p1[2] - f.from[2]) * a];
        cam.state.logD = cam.goal.logD = Math.log10(w / (2 * tanHalf));
      }
      if (t >= 1) { cam.flight = null; cam.state.logD = cam.goal.logD = clamp(Math.log10(f.km), minLogD(), maxLogD); return p1; }
      // yaw and pitch rest as they are during a flight
      return f.current;
    }
    if (cam.velocity) {
      const v = cam.velocity, decay = Math.exp(-dt / 325);
      cam.goal.yaw += v.yaw * dt / 1000;
      cam.goal.pitch = softPitch(clamp(cam.goal.pitch + v.pitch * dt / 1000, -PITCH_MAX, PITCH_MAX));
      v.yaw *= decay; v.pitch *= decay;
      if (Math.hypot(v.yaw, v.pitch) < v.stop) cam.velocity = null;
    }
    const turnHalf = cam.held || cam.velocity ? 30 : 90;
    cam.state.yaw = approach(cam.state.yaw, cam.goal.yaw, dt, turnHalf);
    cam.state.pitch = approach(cam.state.pitch, cam.goal.pitch, dt, turnHalf);
    cam.state.logD = approach(cam.state.logD, cam.goal.logD, dt, 90);
    return cam.target();
  };

  /** The unit vector from the target to the camera. */
  cam.direction = () => {
    const cp = Math.cos(cam.state.pitch);
    return [cp * Math.cos(cam.state.yaw), cp * Math.sin(cam.state.yaw), Math.sin(cam.state.pitch)];
  };
  return cam;
}

