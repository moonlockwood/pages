# vendor: what the pages load that others made

Every page loads its code, type and map geometry from here, the site itself,
never from a CDN: a blocker or a browser's protections may refuse a CDN, and
the page then goes blank. Each folder is one pinned version, with its licence.

- `three@0.170.0/`: three.js, `build/three.module.js` as published. MIT.
- `d3-geo@3.1.1/`: d3-geo with d3-array 3.2.5 inside, one ES module. ISC.
- `topojson-client@3.1.0/`: one ES module. ISC.
- `world-atlas@2.0.2/`: Natural Earth land (1:110m, 1:50m, 1:10m) and
  countries (1:50m) as TopoJSON, as published. ISC; Natural Earth is public
  domain. `land-10m.json` (3,086,715 bytes, about 0.83 MB gzipped) is one file
  for every page that draws the Earth close in; a page reads it only when its
  camera comes close enough to need it, never at load.
- `openbridge-webcomponents@1.0.1/`: the OpenBridge components the pages use,
  at the package's own paths under `dist/`, with lit 3 inside, shared through
  `chunks/`; and `openbridge.css` as published. Apache-2.0 (`LICENSE`); lit is
  BSD-3-Clause (`LICENSE.lit`). 1.0.1 is the last Apache-2.0 release.
  uplot: none is served. The package declares uplot ^1.6.32 among its
  dependencies (1.6.31 or newer, so clear of GHSA-34q8-jcq6-mc37), but no
  component the pages load uses it, and no uplot code is in this folder.
- `noto-sans@5.3.1/`: Fontsource's CSS for the weights
  the pages use, and only the font files that CSS names. SIL OFL 1.1.

- `noto-sans@2.015/`, `noto-sans-mono@2.014/`: the house type (art direction
  §2.1): Noto Sans and Noto Sans Mono from google/fonts (ofl/notosans,
  ofl/notosansmono, at 8b0a1d0), variable in weight 400–600 at normal width,
  subset to Latin, Latin Extended, Greek, punctuation, arrows and the
  symbols in use, one WOFF2 each (fontTools: subset, then instance). Noto
  Sans keeps `tnum` and `zero`. SIL OFL 1.1 (`OFL.txt`).
- `yale-bsc5/stars-mag5.json`: the 1,630 stars of the Yale Bright Star
  Catalogue (5th revised edition) of visual magnitude 5.00 or brighter, as
  right ascension, declination (J2000, degrees) and V. From the catalogue's
  text via brettonw/YaleBrightStarCatalog `bsc5-short.json`. Public domain.

How it was built: the npm packages at these versions (and esbuild), then
three.js, world-atlas, the CSS and the font files copied as published;
d3-geo, topojson-client and the OpenBridge components bundled by esbuild as
minified ES modules (OpenBridge with one entry per component and split chunks,
`process.env.NODE_ENV` set to production). To add a component, rebuild the
OpenBridge folder with it among the entries.
