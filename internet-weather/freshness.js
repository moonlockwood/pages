// The freshness line: one quiet line per layer, its source and when it was
// last heard. Stale and dead are shown as outline and hatching (style.css),
// never as a colour. Lines are keyed by layer id, so a layer's line stays
// the same element as its state changes.

const NOTE_APPROXIMATE = (basis) => `placed by ${basis}, approximate`;

/** Against the baseline for this hour, in words; nothing while that is unknown. */
function deviationText({ direction, ratio }) {
  const times = ratio == null ? '' : ` (${ratio.toFixed(1)}\u00d7)`;
  if (direction === 'more') return `busier than usual for this hour${times}`;
  if (direction === 'less') return `quieter than usual for this hour${times}`;
  if (direction === 'usual') return 'usual for this hour';
  return null;
}

function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
}

/**
 * A layer departs from itself when it is stale or dead, busier or quieter than
 * usual, or its module says so (a squall, a dark country, an exchange off its
 * curve). Only then does its line come forward from "about this data".
 */
export function departs(s) {
  return s.freshness.state === 'stale' || s.freshness.state === 'dead' || s.attention
    || s.deviation.direction === 'more' || s.deviation.direction === 'less';
}

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];

// The house's one word for each state (art direction §1.3.9); a silent layer is stale for longer.
const STATE_WORD = { waiting: 'not heard yet', stale: 'stale', dead: 'stale' };

/**
 * The foot's one quiet line: "five layers · all fresh", or which are not, and the rain's
 * thinning, so the ratio is always on screen while rain falls: "rain 1 in 40 shown".
 */
export function summaryText(snapshots) {
  const count = `${WORDS[snapshots.length] ?? snapshots.length} layers`;
  const fresh = snapshots.filter((s) => s.freshness.state === 'fresh').length;
  const rain = snapshots.find((s) => s.id === 'routing' && s.freshness.state === 'fresh')?.thinning;
  const thinned = rain ? ` · rain ${rain.text}` : '';
  if (fresh === snapshots.length) return `${count} · all fresh${thinned}`;
  const others = snapshots.filter((s) => s.freshness.state !== 'fresh').map((s) => `${s.name.toLowerCase()} ${STATE_WORD[s.freshness.state] ?? s.freshness.state}`);
  return `${count} · ${fresh} fresh, ${others.join(', ')}${thinned}`;
}

export function renderFreshness(list, snapshots) {
  const keep = new Set();
  let previous = null;
  for (const s of snapshots) {
    keep.add(s.id);
    let li = list.querySelector(`li[data-layer="${s.id}"]`);
    if (!li) {
      li = element('li', 'layer');
      li.dataset.layer = s.id;
      const name = element('span', 'name', s.name);
      const source = element('a', 'source', s.source.name);
      source.href = s.source.url;
      source.rel = 'noopener';
      const heard = element('span', 'heard');
      const notes = element('span', 'notes');
      li.append(name, source, heard, notes);
    }
    // Keep the order of the registry.
    const want = previous ? previous.nextSibling : list.firstChild;
    if (want !== li) list.insertBefore(li, want);
    previous = li;

    li.dataset.state = s.freshness.state;
    const heard = li.querySelector('.heard');
    if (heard.textContent !== s.freshness.text) heard.textContent = s.freshness.text;
    heard.title = s.freshness.state;
    const notes = [];
    if (s.place?.approximate) notes.push(NOTE_APPROXIMATE(s.place.basis));
    if (s.thinning) notes.push(s.thinning.text);
    const deviation = deviationText(s.deviation);
    if (deviation) notes.push(deviation);
    if (s.note) notes.push(s.note);
    const notesText = notes.join(' · ');
    const notesEl = li.querySelector('.notes');
    if (notesEl.textContent !== notesText) notesEl.textContent = notesEl.title = notesText; // whole, where a forward line cuts it short
  }
  for (const li of [...list.children]) if (!keep.has(li.dataset.layer)) li.remove();
}
