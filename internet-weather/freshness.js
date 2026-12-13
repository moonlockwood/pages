// The freshness line: one quiet line per layer, its source and when it was
// last heard. Stale and dead are shown as outline and hatching (style.css),
// never as a colour. Lines are keyed by layer id, so a layer's line stays
// the same element as its state changes.

const NOTE_APPROXIMATE = (basis) => `placed by ${basis}, approximate`;

function element(tag, className, text) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  if (text != null) el.textContent = text;
  return el;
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
    const notesText = notes.join(' · ');
    const notesEl = li.querySelector('.notes');
    if (notesEl.textContent !== notesText) notesEl.textContent = notesText;
  }
  for (const li of [...list.children]) if (!keep.has(li.dataset.layer)) li.remove();
}
