import { test } from 'node:test';
import assert from 'node:assert/strict';
import { subsolarPoint, solarElevation, formatPlace } from '../sun.js';

const near = (actual, expected, tolerance, what) =>
  assert.ok(Math.abs(actual - expected) <= tolerance, `${what}: expected ${expected} ± ${tolerance}, got ${actual}`);

test('declination at the 2024 equinox and solstices', () => {
  // Published instants (UTC): March equinox 2024-03-20 03:06, June solstice 2024-06-20 20:51,
  // December solstice 2024-12-21 09:20.
  near(subsolarPoint(Date.UTC(2024, 2, 20, 3, 6)).lat, 0, 0.05, 'March equinox');
  near(subsolarPoint(Date.UTC(2024, 5, 20, 20, 51)).lat, 23.44, 0.05, 'June solstice');
  near(subsolarPoint(Date.UTC(2024, 11, 21, 9, 20)).lat, -23.44, 0.05, 'December solstice');
});

test('longitude follows the clock and the equation of time', () => {
  // Early November the sun runs about 16.4 min fast: at 12:00 UTC it is overhead near 4.1°W.
  near(subsolarPoint(Date.UTC(2024, 10, 3, 12, 0)).lon, -4.1, 0.25, '3 Nov 12:00 UTC');
  // Mid February it runs about 14.2 min slow: overhead near 3.55°E.
  near(subsolarPoint(Date.UTC(2024, 1, 11, 12, 0)).lon, 3.55, 0.25, '11 Feb 12:00 UTC');
  // An hour later it is 15° further west.
  const a = subsolarPoint(Date.UTC(2026, 11, 13, 2, 0)).lon;
  const b = subsolarPoint(Date.UTC(2026, 11, 13, 3, 0)).lon;
  near(((a - b + 540) % 360) - 180, 15.04, 0.05, 'one hour of turning');
});

test('elevation is 90° under the sun and -90° opposite it', () => {
  const t = Date.UTC(2026, 11, 13, 2, 3);
  const s = subsolarPoint(t);
  near(solarElevation(s.lon, s.lat, t), 90, 1e-6, 'subsolar');
  near(solarElevation(s.lon + 180, -s.lat, t), -90, 1e-6, 'antisolar');
});

test('places read as degrees and hemispheres', () => {
  assert.equal(formatPlace(147.63, -23.41), '23.4°S 147.6°E');
  assert.equal(formatPlace(-4.1, 0), '0.0°N 4.1°W');
});
