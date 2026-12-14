# the internet weather: code notes

A static page, no build step. Open `index.html` over HTTP (ES modules do not
load from `file://`), for example from the repository root:

    python -m http.server 8000      # then http://localhost:8000/internet-weather/

Offline tests, Node 20 or later, no packages to install:

    cd internet-weather
    node --test tests/

## What is here

| file | what it does |
| --- | --- |
| `index.html`, `style.css` | the page, its type and its quiet lines |
| `main.js` | wires everything; one clock tick a second; the map loads from the CDN separately so a CDN failure is said plainly and the rest still runs |
| `ground.js` | three.js, orthographic camera: the surface (sea, land, sunlit side, terminator line in one shader), coast hairlines, and an empty `weather` group for layer renderers. Renders on demand, never in a loop |
| `projection.js` | projectors: lon/lat to world space. Only the flat Equal Earth map (d3-geo `geoEqualEarth`) exists |
| `geometry.js` | the surface grid and coast segments, pure, tested |
| `sun.js` | the subsolar point from the clock, pure, tested |
| `layers.js` | **the shared layer model**: event, rate, baseline, freshness. Pure, tested |
| `layers/index.js` | the list of layer modules: routing, then outages |
| `layers/routing.js` | routing rain: RIS Live (rrc00, announcements only), placed by registered country, density against the job's hour-of-week baseline, squalls, grains |
| `layers/tides.js` | tides: the job's exchange traffic, a circle per exchange against its own daily curve, a slow filter sweep |
| `layers/births.js` | births: the job's total over every CT log, and sparks paced from it, thinned; the page asks no log itself; high ticks |
| `layers/voices.js` | voices: Wikimedia EventStreams, human edits placed by language, soft lights sized by the edit, plucks |
| `layers/outages.js` | outages: the job's IODA file, each country's darkness (darknet weighted at 0.4), dims, outlines, names, bells |
| `data.js` | **the one setting** for where the job's files are read: the samples on the bench, the data branch once published |
| `countries.js` | Natural Earth countries by ISO code, a random point on each one's land (the page's one use of chance: where a real event is drawn), and an AS's registered country |
| `marks.js` | the one renderer for small short-lived lights: falling streaks (rain), round lights (sparks, plucks) |
| `labels.js` | words on the data at a place |
| `caption.js` | the caption line's sentences, one table: silent while calm, the heaviest departure of all the layers said in one sentence with one number. Pure, tested |
| `instruments.js` | the voices: a grain of rain, a held low bell, a tide's filter sweep, a tick, a pluck. Written as designed; not yet heard in any test (no audio test without one arranged with Moon) |
| `freshness.js` | the freshness line, one per layer, with its notes: placement, thinning, deviation, and the layer's own note |
| `voices.js` | what should sound, from the layers' snapshots. Pure, tested |
| `sound.js` | the Web Audio skeleton: a channel per layer with a faint carrier, a bus for the layer's own voice, a mute |
| `motion.js` | `prefers-reduced-motion`: `duration(ms)` is 0 when motion is reduced |
| `palette.js` | the colours; `neutralFor(amount)` gives amount as lightness (OKLab) |

## How a layer uses the model

A layer is one module in `layers/`, listed in `layers/index.js`. It exports a
`definition` (validated by `defineLayer`) and a `start({ layer, ground, sound, motion })`
that opens its source and returns a function that closes it. The comment at
the top of `layers/index.js` shows the whole shape.

While running, the layer's module only ever tells its `layer` what it heard:

- `layer.heard()` on every message from the source, including empty polls and
  keepalives: fresh with no events is calm, not dead.
- `layer.event({ t, ...fields })` for one real event at its real time `t`
  (ms). Subscribers (`layer.onEvent(fn)`) get it frozen, with `layer` and
  `receivedAt` added. Events stamped in the future are placed at receipt.
- `layer.count(n, t)` when the source is aggregated or thinned; then
  `layer.event(e, { counted: true })` for the ones drawn, and the snapshot
  states the ratio ("1 in 50 shown").
- `layer.sample(value, t)` for measured levels (`measure: 'level'`).
- `layer.fail(reason)` when the connection closes or errors: dead at once,
  until the source is heard again.

The page calls `registry.tick()` and `registry.snapshot()` once a second.
A snapshot carries freshness (`waiting`, `fresh`, `stale`, `dead`, and the
"last heard N ago" text), the current value, the baseline for this hour and
the deviation (`more`, `less`, `usual`, or `unknown`). The baseline learns
only from fresh, warmed-up data, on its own cadence, so a dead feed is never
learned as a quiet one; or a table from the scheduled job can be given with
`layer.baseline.supply(table, 'scheduled job')`. Until the baseline is ready,
deviation is `unknown`, never `usual`. Renderers map `more` to the cool accent,
`less` to the warm one, and amount to lightness only.

The sound follows the snapshots: a fresh layer's carrier sounds faintly, a
stale one fades, a dead or unheard one is silent. A layer's own voice
connects to `sound.busFor(id)` and shares the carrier's mute.

## Dependencies (all served from the site itself, pinned, in `../vendor/`)

- three.js 0.170.0 (MIT), d3-geo 3.1.1 (ISC) and topojson-client 3.1.0 (ISC).
- world-atlas 2.0.2: Natural Earth land and countries, public domain.
- The house (`../house/`): Noto Sans and Noto Sans Mono (SIL Open Font License 1.1), the type
  scale, space and motion tokens, the rollover and the docs drawer. The page keeps its own
  palette, given to the house as its roles in `style.css`.

## The second pass (art direction §10.1)

- On a phone the map is its own band under the masthead, fitted to 60% of the height and
  panned sideways by a drag, with inertia; the camera never moves by itself.
- Labels never overprint: they are taken by priority and the losers fade (`labels.js`).
- The rain is placed from the job's registered-country table, or, while the job has not read
  it, from the site's dated copy in `job/samples/`, and says so.
- A stale layer keeps its last picture, dashed. The sky's absence is the house hatching.
- Pointing at a country shows IODA's three signals; at an exchange, its daily curve.
- "about this data" is the house docs drawer; its content is the `docs-body` template.

## Left out on purpose

- **Submarine cables.** TeleGeography's cable map data is for subscribers
  only, so there are no cables. They come back only with an open source.
- **Borders.** None by default; a country's outline is for a layer to show
  while it speaks about that country.
- **The globe.** Everything is built from lon/lat through `ground.projector`;
  a sphere projector plus `ground.setProjector()` is the way in. The flat
  map's materials have depth testing off, which a globe would turn on.
- **The heartbeat**, and the voices of the layers after routing and outages: later steps.
