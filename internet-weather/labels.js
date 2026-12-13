// Words a layer puts on the data, at a place on the map: a country's name
// while a layer speaks about it. Kept in place as the map is laid out again.

export function createLabels(ground) {
  const container = document.getElementById('labels');
  const shown = new Map(); // id -> { el, lon, lat }

  function place({ el, lon, lat }) {
    const [x, y] = ground.toScreen(lon, lat);
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }
  ground.onLayout(() => shown.forEach(place));

  return {
    /** Show or update a label: tone is 'warm' (hurt) or 'cool' (more than usual). */
    set(id, { lon, lat, text, value = '', tone }) {
      let label = shown.get(id);
      if (!label) {
        const el = document.createElement('div');
        el.innerHTML = '<span class="mark"></span><span class="words"><span class="text"></span><span class="value"></span></span>';
        container.append(el);
        label = { el };
        shown.set(id, label);
      }
      Object.assign(label, { lon, lat });
      label.el.className = `label ${tone}`;
      label.el.querySelector('.text').textContent = text;
      label.el.querySelector('.value').textContent = value;
      place(label);
    },
    remove(id) {
      shown.get(id)?.el.remove();
      shown.delete(id);
    },
    ids: () => [...shown.keys()],
  };
}
