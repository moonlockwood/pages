// Where the sun is overhead, from the clock alone.
//
// The low-precision solar position from the Astronomical Almanac (the same
// one NOAA's calculators start from): good to about a hundredth of a degree
// for this century, far finer than a pixel of the map. Pure; tested offline
// in tests/sun.test.js.

const RAD = Math.PI / 180;

const wrap180 = (deg) => ((((deg + 180) % 360) + 360) % 360) - 180;

/** Julian day number for a time in milliseconds since the epoch. */
export function julianDay(ms) {
  return ms / 86_400_000 + 2_440_587.5;
}

/** The subsolar point { lon, lat } in degrees at time ms. */
export function subsolarPoint(ms) {
  const n = julianDay(ms) - 2_451_545.0; // days since J2000.0
  const meanLongitude = 280.46 + 0.9856474 * n;
  const meanAnomaly = (357.528 + 0.9856003 * n) * RAD;
  const eclipticLongitude =
    (meanLongitude + 1.915 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly)) * RAD;
  const obliquity = (23.439 - 0.0000004 * n) * RAD;
  const declination = Math.asin(Math.sin(obliquity) * Math.sin(eclipticLongitude));
  const rightAscension = Math.atan2(
    Math.cos(obliquity) * Math.sin(eclipticLongitude),
    Math.cos(eclipticLongitude),
  );
  const greenwichSiderealDeg = 280.46061837 + 360.98564736629 * n;
  return {
    lon: wrap180(rightAscension / RAD - greenwichSiderealDeg),
    lat: declination / RAD,
  };
}

/** Unit vector for a place, x toward (0°, 0°), z toward the north pole. Same convention as the ground's shader. */
export function unitVector(lon, lat) {
  const l = lon * RAD;
  const p = lat * RAD;
  return [Math.cos(p) * Math.cos(l), Math.cos(p) * Math.sin(l), Math.sin(p)];
}

/** The sun's elevation in degrees above the horizon at a place and time (no refraction). */
export function solarElevation(lon, lat, ms) {
  const s = subsolarPoint(ms);
  const a = unitVector(lon, lat);
  const b = unitVector(s.lon, s.lat);
  const dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  return Math.asin(Math.max(-1, Math.min(1, dot))) / RAD;
}

/** "23.4°S 147.6°E" */
export function formatPlace(lon, lat) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(1)}°${ns} ${Math.abs(lon).toFixed(1)}°${ew}`;
}
