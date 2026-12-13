// The world's countries, for layers that speak about one: where it is, its
// outline, and random places on its land to draw at. From Natural Earth's admin-0
// countries (world-atlas 2.0.2, public domain), keyed by ISO 3166 alpha-2,
// the codes the regional registries and IODA use.
//
// Also the registered country of an autonomous system, from the scheduled
// job's countries.json (the five RIRs' delegated statistics).

import { feature } from 'topojson-client';
import { geoBounds, geoCentroid } from 'd3-geo';
import { ShapeUtils, Vector2 } from 'three';

export const COUNTRIES_URL = 'https://cdn.jsdelivr.net/npm/world-atlas@2.0.2/countries-50m.json';

// ISO 3166-1 alpha-2 followed by numeric (world-atlas's ids), from i18n-iso-countries 7.14.0 (MIT).
const ISO = 'AF004 AL008 AQ010 DZ012 AS016 AD020 AO024 AG028 AZ031 AR032 AU036 AT040 BS044 BH048 BD050 AM051 BB052 BE056 BM060 BT064 BO068 BA070 BW072 BR076 BZ084 IO086 SB090 VG092 BN096 BG100 MM104 BI108 BY112 KH116 CM120 CA124 CV132 KY136 CF140 LK144 TD148 CL152 CN156 TW158 CO170 KM174 CG178 CD180 CK184 CR188 HR191 CU192 CY196 CZ203 BJ204 DK208 DM212 DO214 EC218 SV222 GQ226 ET231 ER232 EE233 FO234 FK238 GS239 FJ242 FI246 AX248 FR250 PF258 TF260 DJ262 GA266 GE268 GM270 PS275 DE276 GH288 KI296 GR300 GL304 GD308 GU316 GT320 GN324 GY328 HT332 HM334 VA336 HN340 HK344 HU348 IS352 IN356 ID360 IR364 IQ368 IE372 IL376 IT380 CI384 JM388 JP392 KZ398 JO400 KE404 KP408 KR410 KW414 KG417 LA418 LB422 LS426 LV428 LR430 LY434 LI438 LT440 LU442 MO446 MG450 MW454 MY458 MV462 ML466 MT470 MR478 MU480 MX484 MC492 MN496 MD498 ME499 MS500 MA504 MZ508 OM512 NA516 NR520 NP524 NL528 CW531 AW533 SX534 NC540 VU548 NZ554 NI558 NE562 NG566 NU570 NF574 NO578 MP580 FM583 MH584 PW585 PK586 PA591 PG598 PY600 PE604 PH608 PN612 PL616 PT620 GW624 TL626 PR630 QA634 RO642 RU643 RW646 BL652 SH654 KN659 AI660 LC662 MF663 PM666 VC670 SM674 ST678 SA682 SN686 RS688 SC690 SL694 SG702 SK703 VN704 SI705 SO706 ZA710 ZW716 ES724 SS728 SD729 EH732 SR740 SZ748 SE752 CH756 SY760 TJ762 TH764 TG768 TO776 TT780 AE784 TN788 TR792 TM795 TC796 UG800 UA804 MK807 EG818 GB826 GG831 JE832 IM833 TZ834 US840 VI850 BF854 UY858 UZ860 VE862 WF876 WS882 YE887 ZM894';

const alpha2 = new Map(ISO.split(' ').map((pair) => [pair.slice(2), pair.slice(0, 2)]));

let loading = null;

/** Map of alpha-2 to { code, name, shape (GeoJSON), centroid [lon, lat], rings [[lon, lat]...] }. Loaded once. */
export function loadCountries(url = COUNTRIES_URL) {
  loading ??= fetch(url)
    .then((response) => {
      if (!response.ok) throw new Error(`countries: HTTP ${response.status}`);
      return response.json();
    })
    .then((topology) => {
      const byCode = new Map();
      for (const f of feature(topology, topology.objects.countries).features) {
        const code = alpha2.get(f.id);
        if (!code || !f.geometry) continue; // Kosovo, N. Cyprus and others have no ISO number here
        const polygons = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
        const known = byCode.get(code);
        if (known) known.shape.coordinates.push(...polygons);
        else byCode.set(code, { code, name: f.properties.name, shape: { type: 'MultiPolygon', coordinates: polygons } });
      }
      for (const c of byCode.values()) {
        c.centroid = geoCentroid(c.shape);
        c.rings = c.shape.coordinates.flat(1);
        // Words about a country sit just east of it, at its centroid's latitude.
        const east = geoBounds(c.shape)[1][0];
        c.labelAt = [east > c.centroid[0] ? east : c.centroid[0], c.centroid[1]];
      }
      return byCode;
    });
  return loading;
}

/**
 * A fresh random point on a country's land, uniform over its area: the
 * country's polygons are cut into triangles once, then each point picks a
 * triangle by its area (scaled by the cosine of its latitude, so equal areas
 * on the ground are equally likely) and a point within it. This is where an
 * event is drawn, never what it is: the event itself is real.
 */
export function randomPointIn(country) {
  if (!country.triangles) {
    const triangles = [];
    let total = 0;
    for (const polygon of country.shape.coordinates) {
      const rings = polygon.map((ring) => ring.slice(0, -1).map(([x, y]) => new Vector2(x, y)));
      const points = rings.flat();
      for (const [a, b, c] of ShapeUtils.triangulateShape(rings[0], rings.slice(1))) {
        const [p, q, r] = [points[a], points[b], points[c]];
        const area = Math.abs((q.x - p.x) * (r.y - p.y) - (r.x - p.x) * (q.y - p.y)) / 2;
        total += area * Math.cos((((p.y + q.y + r.y) / 3) * Math.PI) / 180);
        triangles.push({ p, q, r, upTo: total });
      }
    }
    country.triangles = triangles;
    country.area = total;
  }
  const list = country.triangles;
  if (!list.length || !(country.area > 0)) return country.centroid;
  const want = Math.random() * country.area;
  let lo = 0;
  let hi = list.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (list[mid].upTo < want) lo = mid + 1;
    else hi = mid;
  }
  const { p, q, r } = list[lo];
  let u = Math.random();
  let v = Math.random();
  if (u + v > 1) [u, v] = [1 - u, 1 - v];
  return [p.x + u * (q.x - p.x) + v * (r.x - p.x), p.y + u * (q.y - p.y) + v * (r.y - p.y)];
}

/** A small, fast 32-bit hash of a string (FNV-1a). */
export function hash(text) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  return h >>> 0;
}

/** From countries.json's [first, last, country] ranges: a function from an AS number to its registered country, or null. */
export function registeredCountry(ranges) {
  const first = Float64Array.from(ranges, (r) => r[0]);
  return (asn) => {
    let lo = 0;
    let hi = first.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (first[mid] <= asn) lo = mid + 1;
      else hi = mid - 1;
    }
    const r = ranges[hi];
    return r && asn <= r[1] ? r[2] : null;
  };
}
