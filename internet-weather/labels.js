// Words a layer puts on the data, at a place on the map: a country's name
// while a layer speaks about it. Kept in place as the map is laid out again.

export function createLabels(ground) {
  const container = document.getElementById('labels');
  const shown = new Map(); // id -> { el, lon, lat }

  function place({ el, lon, lat, from }) {
    const [x, y] = ground.toScreen(lon, lat);
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    const leader = el.querySelector('.leader');
    leader.hidden = !from;
    if (!from) return;
    const [fx, fy] = ground.toScreen(from[0], from[1]);
    const dx = fx - x;
    const dy = fy - y;
    leader.style.width = `${Math.hypot(dx, dy)}px`;
    leader.style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
  }
  ground.onLayout(() => shown.forEach(place));

  return {
    /**
     * Show or update a label: tone is 'warm' (hurt), 'cool' (more than usual) or 'plain'.
     * size (px) draws its mark as a circle of that diameter; state ('fresh', 'stale', 'dead')
     * draws an absent mark as the freshness line does: dashed when stale, hatched when dead.
     * from ([lon, lat]) draws a hairline leader from the label out to that place. stacked puts the value
     * on a line of its own under the text, aligned to the side the words hang from. Returns the element.
     */
    set(id, { lon, lat, text, value = '', tone, size = null, state = 'fresh', side = 'right', from = null, stacked = false }) {
      let label = shown.get(id);
      if (!label) {
        const el = document.createElement('div');
        el.innerHTML = '<span class="leader" hidden></span><span class="mark"></span><span class="words"><span class="text"></span><span class="value"></span></span>';
        container.append(el);
        label = { el };
        shown.set(id, label);
      }
      Object.assign(label, { lon, lat, from });
      label.el.className = `label ${tone}${size ? ' sized' : ''}${stacked ? ` stacked ${side}` : ''}`;
      label.el.dataset.state = state;
      const mark = label.el.querySelector('.mark');
      if (size) Object.assign(mark.style, { width: `${size}px`, height: `${size}px`, left: `${-size / 2}px`, top: `${-size / 2}px` });
      const words = label.el.querySelector('.words');
      const gap = `${(size ?? 0) / 2 + 5}px`;
      words.style.left = side === 'left' ? 'auto' : size ? gap : '';
      words.style.right = side === 'left' ? gap : '';
      label.el.querySelector('.text').textContent = text;
      label.el.querySelector('.value').textContent = value;
      place(label);
      return label.el;
    },
    remove(id) {
      shown.get(id)?.el.remove();
      shown.delete(id);
    },
    ids: () => [...shown.keys()],
  };
}
