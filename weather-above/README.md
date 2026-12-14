# The weather above the weather

A single static page (`index.html` + `style.css` + `js/`) showing the atmosphere above everyday weather:
the jet streams as long threads of moving air on a globe you can turn, at five heights (850, 700, 500, 250,
100 hPa), vertical wind shear between two of them, and an instrument that reads the wind at a held point. The
console is OpenBridge; the page takes the site's shared house (`../house/`): type, tokens, the camera, the
caption line, the rollover and the docs drawer.

## Run

The page uses ES modules, so serve the folder over HTTP rather than opening it with `file://`:

```
npx serve .        # or: python -m http.server, or any static server
```

Serve the repository's root, since the page loads `../house/` and `../vendor/`. The model data is read from
the scheduled job's file on the data branch (see Data); code, type and coastlines come from the site's own
`vendor/`. No keys, no accounts.

## What you see

* **Threads.** Each thread is one parcel of air. It keeps where it has been as a short history on the sphere
  (a point every 100 ms, the last 3 s), and every frame the whole history is projected again through the
  camera as it is now. So a drag, a zoom, inertia or the idle turn carries the threads with the globe: nothing
  is wiped and nothing regrows. Faster wind moves a parcel further, so its thread is longer; it is also drawn
  brighter and a little thicker (eight steps of lightness in one hue). Threads fade along their length and
  toward the globe's edge. Parcels live 7–15 s and live on the whole sphere while all of it is in view, so a
  turn finds them grown; closer in, on a cap a little wider than the view. Fewer threads are drawn per area as
  you zoom in (each is longer on screen), half as many at 100 hPa, and fewer when a frame gets expensive.
* **While the camera moves** 40% of the threads are drawn at half length, returning to full over 400 ms once it
  settles (art direction §7.4).
* **The globe's drawing** (`js/sphere.js`): coast, graticule, hatching, the 80° lines and the aids are packed
  once as unit vectors in chunks of 64 points, each with a bounding cap, and each frame projects only the
  chunks the view can reach, a few multiplications a point, merging points under 0.7 px apart. Behind the
  horizon a polygon's points are pushed onto the limb; a polygon round the point opposite the view's centre is
  caught by the sign of its area and turned back with one more circle under the even-odd rule. This replaced
  d3's per-point stream, which cost about 25 ms a frame on a phone slowed four times (the flat map still uses
  d3). Land files are read and packed in a worker, so even the 1:10m file never holds a frame.
* **Jet axis, the one accent:** a jet core is wind over 50 m/s that forms a connected stretch (8-neighbour on a
  1° lattice) at least 2,000 km long. Its axis is where the speed is a maximum across the flow. A thread takes
  the accent where it crosses the axis and keeps it while it follows the flow inside the core no more than
  1 m/s slower. Wind mode only; shear and stale data never use the accent.
* **The camera** is the house camera (`../house/camera.js`): drag turns the globe with the grabbed place held
  under the pointer side to side and at the globe's scale up and down; release carries the motion on and it
  decays; the wheel and pinch zoom smoothly toward the pointer, 0.6× to 9×; double-click zooms a step. The idle
  turn rests two minutes, then turns 20° over 6 s, and stops for good at the first touch or key; not at all
  with reduced motion.
* **Night** (§4.3.2), as the solar system shades its Earth: the night side at the hour shown is darkened
  toward the backdrop and one step (0.12 of the way to the ink in sRGB), never lightened, and falls to the day
  side through a soft terminator about 6° either side, worked out on a coarse grid of the view; under the
  coast and the threads, at every zoom, with no line and no word. The rollover says whether a point is at
  night or in daylight.
* **Aids by band** (art direction §9.3), each fading across its band's edges: at hemisphere scale (1.8× to 3.5×), a dashed line at
  50 m/s round each jet core (marching squares on the core's 1° lattice) and the jet's name at its fastest
  point in view (subtropical within 35° of the equator, polar beyond), and the caption names it.
* **Close in** (from 3.5×) the model's grid points show as dots and up to six large cities are named; the
  coast is Natural Earth 1:110m for the whole globe, 1:50m from 1.8× and 1:10m from 7.2× (§7.6.2); each
  file is fetched only when the camera first needs it, never at load, and the coarser one is drawn until it
  arrives. One coast crossfades into the next over 240 ms (--d-swap) as the zoom crosses a threshold or a
  finer file arrives, both drawn whole for those frames so the land never dims between them.
* **The console.** Left, the index: Wind or Shear, the profile of the sky (the five heights as stops at their
  standard-atmosphere heights, Everest and cruising airliners for scale, each height's mean wind as a bar),
  and the hour (slider, Now, a sparkline of the fastest wind anywhere hour by hour, the model run). Right, the
  inspector, open only while a point is held: OpenBridge's watch dial and wind symbol with SPD and FROM, the
  place, the Beaufort note; in shear, the two winds as arrows with the shear between them. On a phone both are
  one bottom sheet, and the globe is sized and centred above the caption so the caption never lies over it. Point to read the wind in the house rollover (with the speed ramp and a tick); the caption
  line under the globe says what the view shows; `?` opens the docs drawer (sources, method, keys, credits).
* **State.** The freshness line at the bottom left says "all fresh" or how long since Open-Meteo was last
  heard; after twice its registry cadence the threads go dim and lose the accent. Absent data is the house
  hatching. If the job's file cannot be read, one banner line says so.
* **Palettes:** night by default; the top bar's dimming button steps through night, dusk, day and bright, and
  the choice is kept. `?wall=1` (or a screen 2560 wide or more) is the wall: panels closed, caption larger,
  and instead of the idle turn a tour: the whole globe, then each of the three fastest jet cores at hemisphere
  scale with its point held, a stop every 30 s, gliding 6 s on the same curve as the idle turn. A touch stops
  it; after two quiet minutes it goes on. Not with reduced motion.
* **Globe and map** change by a crossfade. The art direction's continuous unrolling (§5.3.5) needs an
  interpolated projection through d3's per-point stream every frame, the cost this page removed from the
  globe; on a slowed phone it would not hold 60 fps, so by the art direction's own rule the crossfade stays.

## Data

* **Source:** [Open-Meteo](https://open-meteo.com/) forecast API (`/v1/forecast`), NOAA GFS. Weather data by
  Open-Meteo.com, CC BY 4.0. The free tier is for non-commercial use.
* **Who asks:** never the page. The scheduled job (`job/run.py`, through the shared polite fetcher and its line
  in `sources.json`; see `DATA.md` at the root) asks Open-Meteo at most once an hour which GFS run it serves
  (`/data/ncep_gfs025/static/meta.json`). Only when a new run is out, about every 6 hours, does it fetch the
  grid, once for every viewer: 1,176 locations in six requests of 196, sent one after another 35 s apart (at
  most 392 of the free 600 calls in any minute), about 4,700 of the free 10,000 calls a day. It writes `weather-above/winds.json` on the data branch; the page reads that
  file when it opens and again every 15 minutes. A visit that fails keeps the last good grid, and the page says
  the last visit failed.
* **Variables:** `wind_speed_{L}hPa` and `wind_direction_{L}hPa` for 5 levels = **10 hourly variables**, so each
  location counts as one call. `models=gfs_global`, `cell_selection=nearest`, `wind_speed_unit=ms`,
  `timeformat=unixtime`, and one window of 27 hours for every request of a visit (`start_hour`, `end_hour`: 3 h
  before the visit's hour to 23 h after), so the requests always agree.
* **Grid (1,176 points, 80°S–80°N):** rows of constant latitude, 5° apart in the jet bands (20–65° N and S)
  with longitude spacing chosen per row so points are about as far apart east–west as north–south (≈550 km),
  and 10° apart elsewhere. Sampled bilinearly in u/v. The job reads the grid and levels from `js/data.js`, so
  the two never differ.
* **The file:** u and v as int16 tenths of m/s, little-endian, base64 (−32768 is no data), with the hours, the
  model run and when it was fetched.

## Honest states

| State | How it looks |
| --- | --- |
| Calm air (< 1 m/s) | still, faint dots, no trails |
| No data (not requested poleward of 80°, the job's file not readable, `null` values) | a slight darkening with faint hairlines; a dotted line marks the 80° edge; no particles |
| Partial data | that texture over the missing area + a **PARTIAL DATA** banner with the missing share |
| Stale data (fetched > 13 h ago, all hours past, or model run > 18 h old) | threads in the palette's "disabled" colour, no accent + a **STALE DATA** banner |

Missing values are kept as `NaN` from parsing all the way to drawing. They are never turned into zero wind.

## UI: OpenBridge

[OpenBridge](https://www.openbridge.no/) is an open design system for maritime and industrial workplaces
(Ocean Industries Concept Lab, the Oslo School of Architecture and Design). Its web components,
**`@oicl/openbridge-webcomponents`**, are pinned here to **1.0.1** and served from the site's own
`vendor/` folder with the package's `openbridge.css`.

* **Licence.** 1.0.1 is published under the Apache License 2.0. Later releases (2.x) are AGPL-3.0-only, each
  becoming available under Apache-2.0 180 days after release; 2.0.0 (29 Sep 2026) reaches that on 28 Mar 2027.
  The page uses 1.0.1 unmodified, and the docs drawer credits it with a link to the licence. The OpenBridge
  name is used only to describe where the interface comes from; the logo is not used.
* **Components used:** `obc-top-bar` (with its menu and dimming buttons), `obc-toggle-button-group` /
  `-option`, `obc-slider`, and from the navigation instruments `obc-watch` and `obc-instrument-field`.
  (`obc-wind` draws a vessel in the middle, which would be false here, so the page uses the watch it is built
  on, with no vessel.)
* **Palettes and tokens.** `<html data-obc-theme>` picks night, dusk, day or bright;
  `<body class="obc-component-size-regular">` the size. Every colour of the page's own is a palette token
  (see `style.css`): the globe is OpenBridge's simple chart (`--navigation-chart-simple-depdw/lndare/...`),
  threads are `--element-active-color`, the jet axis is `--instrument-enhanced-primary-color`, the banner uses
  the alert colours. `render.js` reads them from CSS and again whenever the palette changes.
* **The frame** is the house's (art direction §3.3): a 48 px top bar, the stage full bleed under it, the
  index and the inspector as 320 px columns docked or over the stage by width, and on a phone one sheet.
  Hand-made in OpenBridge's tokens: the profile, the sparkline, the shear arrows; the caption line, rollover,
  drawer and banner are the house's.

## Tests (offline, Node ≥ 22)

```
npm test
```

* `test/logic.test.mjs`: grid, the job's file read back (no data stays no data), sampling on the reduced grid,
  shear, staleness.
* `test/smoke.test.mjs`: boots `js/app.js` against a DOM stub, a fake job file and a virtual clock; checks it
  asks only the job's file, the time and run lines, the freshness line, the tab title and the shear switch.
* `job/tests/test_job.py` (`python -m unittest discover -s weather-above/job/tests` from the root): the grid is
  fetched once per GFS run, the same run is not fetched again, and a failed visit keeps the last grid.
* `test/render.test.mjs`: the stage against a canvas stub and a local d3-geo stand-in: the idle turn, threads
  running back along the wind, a 30° turn keeping the threads and redrawing remembered points where the
  turned globe puts them, the reduced density while moving, the accent on the axis only and never when
  stale, no threads where data is absent and the hatching there, calm dots, a touch stopping the turn, the map.

These tests do **not** show what the page looks like in a real browser.
