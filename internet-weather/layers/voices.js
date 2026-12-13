// Voices: human edits to Wikimedia's wikis, live from EventStreams, which the
// page opens itself. Edits and new pages not flagged as a bot's are kept. Each
// is placed by its wiki's language, at a random point on the land of a
// country where that language is widely spoken (approximate, and said so),
// and drawn as a soft pluck of light sized by the edit. Wikis with no
// language (Wikidata, Commons, Meta) are counted, not drawn, and the ratio is
// stated. Heard as plucked notes, pitched by language, sized by the edit.
//
// No baseline: Wikimedia publishes edit counts only by day, not by hour, so
// this layer is not set against a daily rhythm and says so.

import { SECOND, MINUTE } from '../layers.js';
import { pluck } from '../instruments.js';

const STREAM = 'https://stream.wikimedia.org/v2/stream/recentchange';
const SILENT = 30 * SECOND;

// A wiki's language to the countries where it is widely spoken (ISO 3166 alpha-2).
const SPOKEN = Object.fromEntries(
  `en US GB CA AU IN IE NZ ZA NG PH|de DE AT CH|fr FR BE CH CA SN CI|es ES MX AR CO PE CL VE|pt BR PT AO MZ|it IT|nl NL BE
  |pl PL|ru RU BY KZ|uk UA|ja JP|zh CN TW HK SG|ko KR|ar SA EG MA DZ IQ AE|arz EG|fa IR AF|he IL|tr TR|sv SE|no NO|nn NO
  |da DK|fi FI|cs CZ|sk SK|hu HU|ro RO MD|bg BG|el GR CY|sr RS|hr HR|bs BA|sh RS HR BA|sl SI|et EE|lv LV|lt LT|id ID|ms MY
  |vi VN|th TH|hi IN|bn BD IN|ta IN LK|te IN|ur PK|ml IN|mr IN|gu IN|kn IN|pa IN PK|ka GE|hy AM|az AZ|kk KZ|uz UZ|kaa UZ
  |ky KG|tg TJ|eu ES|ca ES AD|gl ES|cy GB|ga IE|is IS|sq AL|mk MK|be BY|tl PH|ceb PH|sw KE TZ|af ZA|ha NG|yo NG|ig NG
  |am ET|so SO|ne NP|si LK|my MM|km KH|lo LA|mn MN|tt RU|ba RU|ce RU|lb LU|mt MT|ps AF|ku IQ TR|ckb IQ`
    .split('|')
    .map((entry) => entry.trim().split(/\s+/))
    .map(([lang, ...codes]) => [lang, codes]),
);

export const definition = {
  id: 'voices',
  name: 'Voices',
  source: { name: 'Wikimedia EventStreams', url: 'https://stream.wikimedia.org/', credit: 'Wikimedia Foundation' },
  freshness: { staleAfterMs: 20 * SECOND, deadAfterMs: 2 * MINUTE },
  measure: 'count',
  unit: 'edits/s',
  place: { basis: "the wiki's language", approximate: true },
  voice: { degree: 4, pan: 0 },
  absence: { land: 2 },
};

export function start({ layer, ground, sound }) {
  let tools = null;
  let atlas = null;
  let marks = null;
  let source = null;
  let closed = false;
  let retry = 5 * SECOND;
  let lastMessage = 0;

  function connect() {
    source = new EventSource(STREAM);
    source.onopen = () => {
      lastMessage = Date.now();
      layer.heard();
    };
    source.onmessage = (message) => {
      lastMessage = Date.now();
      retry = 5 * SECOND;
      const e = JSON.parse(message.data);
      if ((e.type === 'edit' || e.type === 'new') && e.bot === false) edit(e);
      else layer.heard();
    };
    source.onerror = () => lost('connection lost');
  }

  /** Gone: say so at once, and open it again later, waiting longer each time. */
  function lost(reason) {
    source.onerror = source.onmessage = null;
    source.close();
    layer.fail(reason);
    if (closed) return;
    setTimeout(connect, retry);
    retry = Math.min(retry * 2, 5 * MINUTE);
  }

  function edit(e) {
    const t = e.timestamp * 1000;
    const lang = String(e.server_name ?? '').split('.')[0];
    const codes = SPOKEN[lang];
    const country = codes && atlas?.get(codes[Math.floor(Math.random() * codes.length)]);
    if (!country) {
      layer.count(1, t); // counted, not drawn: a wiki with no language, or a language not placed
      return;
    }
    const bytes = Math.abs((e.length?.new ?? 0) - (e.length?.old ?? 0));
    const size = Math.min(1, Math.log10(1 + bytes) / 5); // 0 for a byte, 1 for 100 KB
    const [lon, lat] = tools.randomPointIn(country);
    layer.event({ t, wiki: e.wiki, lang, bytes });
    marks?.drop(lon, lat, { size: 3 + 11 * size });
    const bus = sound.on ? sound.busFor(definition.id) : null;
    if (bus) pluck(bus, { degree: tools.hash(lang) % 5, size, pan: lon / 180 });
  }

  const watch = setInterval(() => {
    if (source?.readyState === EventSource.OPEN && Date.now() - lastMessage > SILENT) {
      lost(`connection stalled, nothing heard for ${SILENT / SECOND} seconds`);
    }
  }, SECOND);

  (async () => {
    tools = await import('../countries.js');
    atlas = await tools.loadCountries();
    if (ground) marks = (await import('../marks.js')).createMarks(ground, { life: 1.6, fall: 0, size: 4, opacity: 0.4, round: true });
  })()
    .catch((error) => {
      layer.setNote(`the map's countries could not be loaded (${error.message})`);
      console.error(error);
    })
    .finally(() => closed || connect());
  layer.setNote("no baseline: Wikimedia counts edits by day, not by hour");

  return () => {
    closed = true;
    clearInterval(watch);
    source?.close();
  };
}
