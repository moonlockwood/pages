// Words a layer puts on the data, at a place on the map: a country's name
// while a layer speaks about it. Kept in place as the map is laid out again.
// No two overprint: after every placing, the words are taken in order of
// priority (a hurt or surging country, then an exchange, then the sun) and
// any that would come within 4 px of words already kept fades out, and comes
// back once it is clear again.

const everyLabel = new Set(); // { el, priority }
let pending = false;

/** A label made elsewhere (the sun's) joins the collision, at a priority (lower first). */
export function registerLabel(el, priority) {
  everyLabel.add({ el, priority });
  collide();
}

const priorityOf = (el) => (el.classList.contains('warm') || el.classList.contains('cool') ? 0 : 1);

export function collide() {
  if (pending) return;
  pending = true;
  requestAnimationFrame(() => {
    pending = false;
    const kept = [];
    const list = [...everyLabel].filter((l) => l.el.isConnected && !l.el.hidden);
    list.sort((a, b) => (a.priority ?? priorityOf(a.el)) - (b.priority ?? priorityOf(b.el)));
    for (const { el } of list) {
      const words = el.querySelector('.words');
      if (!words?.textContent.trim()) continue;
      const r = words.getBoundingClientRect();
      const clash = kept.some((k) => r.left < k.right + 4 && r.right > k.left - 4 && r.top < k.bottom + 4 && r.bottom > k.top - 4);
      el.classList.toggle('hide', clash);
      if (!clash) kept.push(r);
    }
  });
}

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
  ground.onLayout(() => {
    shown.forEach(place);
    collide();
  });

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
        everyLabel.add(label);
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
      collide();
      return label.el;
    },
    remove(id) {
      const label = shown.get(id);
      label?.el.remove();
      everyLabel.delete(label);
      shown.delete(id);
    },
    ids: () => [...shown.keys()],
  };
}
