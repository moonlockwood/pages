// The layers of the page, in the order they are drawn, heard and listed.
//
// Each layer is one module beside this file, added to the list below, shaped like this:
//
//   // layers/routing.js
//   export const definition = {          // given to defineLayer() in ../layers.js
//     id: 'routing',
//     name: 'Routing',
//     source: { name: 'RIPE RIS Live', url: 'https://ris-live.ripe.net/' },
//     freshness: { staleAfterMs: 30_000, deadAfterMs: 120_000 },
//     measure: 'count', unit: 'updates/s',
//     baseline: { slots: 24 },           // learned, or supply() a table from the scheduled job
//     place: { basis: 'registered country', approximate: true },
//     voice: { degree: 0, pan: 0 },
//   };
//   export function start({ layer, ground, sound, motion }) {
//     // open the source; call layer.heard() on every message (even empty
//     // ones), layer.event({ t, ... }) or layer.count(n, t) or
//     // layer.sample(v, t) for data, layer.fail(reason) when the connection
//     // closes; draw into ground.weather from lon/lat via ground.projector;
//     // connect the layer's own voice to sound.busFor(definition.id).
//     return () => { /* close the source */ };
//   }
//
// Only real data from the named source ever reaches a layer. Nothing here
// generates, samples or replays data.

import * as routing from './routing.js';
import * as outages from './outages.js';
import * as tides from './tides.js';
import * as births from './births.js';
import * as voices from './voices.js';

export const layerModules = [routing, outages, tides, births, voices];
