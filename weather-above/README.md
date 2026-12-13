# The weather above the weather

A single static page (`index.html` + `style.css` + `js/`) showing the atmosphere above everyday weather:
the jet streams as long, fading particle threads on a slowly turning globe, a choice of pressure levels
(850, 700, 500, 250, 100 hPa), vertical wind shear between one pair of levels, and an instrument that reads the
wind at any point you touch. The interface is built from the OpenBridge design system.

## Run

The page uses ES modules, so serve the folder over HTTP rather than opening it with `file://`:

```
npx serve .        # or: python -m http.server, or any static server
```

The model data is read from the scheduled job's file on the data branch (see Data); the map and UI
components come from jsDelivr. No keys, no accounts.

## What you see

* **Filaments** (the earth.nullschool technique, drawn thin and long): each frame the trail canvas is dimmed a
  little and every particle adds only its newest segment. Particles live 7–15 s and a thread takes about 7 s to
  fade, so each one draws its own path through the field at that level as one continuous thread. Faster wind
  moves particles further per frame, so it leaves a longer thread; it is also drawn brighter and slightly
  thicker. Slow air is faint. Up to 7,000 particles (one per 110 px² of globe, so threads stay apart; half that
  at 100 hPa, where the flow is brisk almost everywhere and full density merges into a sheet); the count drops
  by itself if frames get expensive. The fade uses a cycling extra-dim row so faint leftovers reach zero
  instead of sticking at 8-bit rounding.
* **Edge:** threads dim toward the globe's edge, where the view is foreshortened and threads crowd together
  (alpha by bands of z = cos of the angle from the disc's centre: 1, 0.6, 0.3, 0.15, 0.05).
* **Jet axis, the one accent (OpenBridge's "enhanced" colour: green at night, pale blue at dusk, navy by day):**
  a jet core is wind over 50 m/s that forms a connected stretch (8-neighbour on a 1° lattice) at least
  2,000 km long east–west or north–south. Its axis is where the speed is a maximum across the flow (no lower
  than the field 1° to either side, perpendicular to the wind). A thread turns to the accent where it crosses
  the axis and keeps it while it follows the flow inside the core no more than 1 m/s slower, so pieces are
  joined only along real paths. Known limit: on the 5° grid with bilinear interpolation the axis itself has
  small kinks where it jumps between grid rows; smoother interpolation would be the fix. Wind mode only; shear
  mode and stale data never use the accent.
* **Turning:** the globe rests for 9 s, glides 20° over 3 s, and rests again, until you press or scroll on it;
  then it holds still. It doesn't turn if the system asks for reduced motion. While it rests the threads are
  exact. Drawn pixels can't follow a turning sphere, so during a glide the threads fade out fast (×0.86 per
  frame) and grow back once it rests.
* **The instrument (right panel):** OpenBridge's north-up watch dial with its wind symbol, plus two OpenBridge
  instrument fields, showing the real wind (or shear) at the point under the pointer or the point last
  touched, at the chosen level and hour, sampled from the grid already read (no extra request). SPD is m/s;
  FROM is the direction the wind blows from. OpenBridge draws its wind symbol by Beaufort force, which ends
  at 12 (32.7 m/s and above), so the note under the dial says so when the jet is faster than that. In shear
  mode the fields show the shear's size and the direction it points to. A quiet ring (the palette's neutral
  colour, on its own canvas layer) marks on the globe the point being read.
* **Layout:** OpenBridge's application frame (see below): the controls docked on the left (Layer card: Wind /
  Shear, the five levels, the shear pair, all toggle-button groups; Valid time card: slider, Now, model run,
  source), the instrument and legend docked on the right, the globe in the middle, and a tool bar docked under
  it with Globe/Map, **About this data** (which takes over the right panel: the job's last visit, grid, coverage, how
  Open-Meteo is asked, page parts) and the turning note. The top bar's menu button shows or hides the left panel.
* **Palettes:** night is the default. The top bar's dimming button opens OpenBridge's brilliance menu
  (palette only: night, dusk, day, bright); the whole page, globe included, is redrawn in that palette.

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
**`@oicl/openbridge-webcomponents`**, are pinned here to **1.0.1** and loaded from jsDelivr
(`…@1.0.1/dist/<path>.js/+esm`) with the package's `dist/openbridge.css`.

* **Licence.** 1.0.1 is published under the Apache License 2.0. Later releases (2.x) are AGPL-3.0-only, each
  becoming available under Apache-2.0 180 days after release; 2.0.0 (29 Sep 2026) reaches that on 28 Mar 2027.
  The page uses 1.0.1 unmodified, and "About this data" credits it with a link to the licence. The OpenBridge
  name is used only to describe where the interface comes from; the logo is not used.
* **Components used:** `obc-top-bar` (with its dimming button), `obc-brilliance-menu` (palette),
  `obc-card` (every panel), `obc-toggle-button-group` / `-option`, `obc-slider`, `obc-button`, and from the
  navigation instruments `obc-watch` and `obc-instrument-field`. (`obc-wind` draws a vessel in the middle,
  which would be false here, so the page uses the watch it is built on, with no vessel.)
* **Palettes and tokens.** `<html data-obc-theme>` picks night, dusk, day or bright;
  `<body class="obc-component-size-regular">` the size. Every colour of the page's own is a palette token
  (see `style.css`): the globe is OpenBridge's simple chart (`--navigation-chart-simple-depdw/lndare/...`),
  threads are `--element-active-color`, the jet axis is `--instrument-enhanced-primary-color`, the banner uses
  the alert colours. `render.js` reads them from CSS and again whenever the palette changes.
* **The frame.** OpenBridge's written layout guideline lives in its Figma library; the page follows the
  geometry of the package's tokens and of OpenBridge's own demo application (its ECDIS view): a fixed 48 px
  top bar; side panels docked flush to the screen's edges, one column wide
  (`--global-size-spacing-column-width`, 320 px at regular size), in the backdrop colour with an outline on
  the inner edge, 4 px padding and 8 px between cards; the chart (here the globe) fills the middle, with a tool
  bar docked under it (section colour, divider on top, tool-bar touch-target height). Panels are square; the
  cards inside keep OpenBridge's card radius (6 px in 1.0.1). The instrument card follows OpenBridge's own
  side-panel arrangement: the dial, its readouts right-aligned in rows, a divider, then the position. The
  brilliance menu hangs 4 px under the dimming button. Level options use OpenBridge's own label-spacing token
  at 4 px so five fit one column.
* Hand-made still, in OpenBridge's geometry and tokens: the legend (a card), the status lists (inside the About
  card), and the banner, now a strip docked to the top of the globe's area with an alert-coloured leading edge
  at OpenBridge's alert-frame weight (1.0.1 has no component for these). If a component can't be loaded, "About this data" says which; the keyboard
  shortcuts still work.

## Tests (offline, Node ≥ 22)

```
npm test
```

* `test/logic.test.mjs`: grid, the job's file read back (no data stays no data), sampling on the reduced grid,
  shear, staleness.
* `test/smoke.test.mjs`: boots `js/app.js` against a DOM stub, a fake job file and a virtual clock; checks it
  asks only the job's file, the panels, the About fold, the mode toggle and the shear pair.
* `job/tests/test_job.py` (`python -m unittest discover -s weather-above/job/tests` from the root): the grid is
  fetched once per GFS run, the same run is not fetched again, and a failed visit keeps the last grid.
* `test/render.test.mjs`: particle code against a canvas stub and a local d3-geo stand-in: direction, speed vs
  segment length, accent only on a continuous core and only on its axis, no trails in no-data areas, calm dots,
  the stale colour, idle rest-and-glide that stops on touch.

These tests do **not** show what the page looks like in a real browser.
