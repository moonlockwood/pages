// Words a layer puts on the data, at a place on the map: a country's name
// while a layer speaks about it. Kept in place as the map is laid out again.
// No two overprint: after every placing, the words are taken in order of
// priority (a hurt or surging country, then an exchange, then the sun) and
// any that would come within 4 px of words already kept fades out, and comes
// back once it is clear again. A label arrives and leaves by fading too.
// Words are never cut by the stage's edge: near it they flip to the mark's other
// side, and where neither side has room they are nudged in. Words whose place has
// left the stage (a phone's pan) fade out with it.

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
    const list = [...everyLabel].filter((l) => l.el.isConnected && !l.el.hidden && !l.el.classList.contains('off'));
    list.sort((a, b) => (a.priority ?? priorityOf(a.el)) - (b.priority ?? priorityOf(b.el)));
    for (const { el } of list) {
      const words = el.querySelector('.words');
      if (!words?.textContent.trim()) { el.classList.remove('hide'); continue; } // a mark with no words never clashes
      const r = words.getBoundingClientRect();
      const clash = kept.some((k) => r.left < k.right + 4 && r.right > k.left - 4 && r.top < k.bottom + 4 && r.bottom > k.top - 4);
      el.classList.toggle('hide', clash);
      if (!clash) kept.push(r);
    }
  });
}

const EDGE = 8; // px kept clear between words and the stage's edge

export function createLabels(ground) {
  const container = document.getElementById('labels');
  const shown = new Map(); // id -> { el, lon, lat, side }

  /** Words that would run past the stage's edge: to the mark's other side if that has more room, then nudged in. */
  function keepIn({ el, side }, x) {
    const words = el.querySelector('.words');
    words.style.translate = '';
    el.classList.remove('flip');
    const W = container.clientWidth;
    el.classList.toggle('off', x < 0 || x > W);
    if (x < 0 || x > W) return;
    const left = container.getBoundingClientRect().left;
    const over = () => {
      const r = words.getBoundingClientRect();
      return [EDGE - (r.left - left), r.right - left - (W - EDGE)]; // how far past the left and the right edge
    };
    let [l, r] = over();
    if (r > 0 && side === 'right') {
      el.classList.add('flip');
      const [fl, fr] = over();
      if (Math.max(fl, fr) < r) [l, r] = [fl, fr];
      else el.classList.remove('flip');
    }
    const shift = l > 0 ? l : r > 0 ? -r : 0;
    if (shift) words.style.translate = `${Math.round(shift)}px 0`;
  }

  function place(label) {
    const { el, lon, lat, from } = label;
    const [x, y] = ground.toScreen(lon, lat);
    el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    keepIn(label, x);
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
      const arriving = !label;
      if (!label) {
        const el = document.createElement('div');
        el.innerHTML = '<span class="leader" hidden></span><span class="mark"></span><span class="words"><span class="text"></span><span class="value"></span></span>';
        container.append(el);
        label = { el };
        shown.set(id, label);
        everyLabel.add(label);
      }
      Object.assign(label, { lon, lat, from, side: size || stacked ? null : side }); // only plain words flip
      // A new label starts hidden and the collision fades it in; one already hidden by a collision stays so until it runs.
      const hidden = arriving || label.el.classList.contains('hide');
      label.el.className = `label ${tone}${size ? ' sized' : ''}${stacked ? ` stacked ${side}` : ''}${hidden ? ' hide' : ''}${label.el.classList.contains('off') ? ' off' : ''}`;
      label.el.dataset.state = state;
      const mark = label.el.querySelector('.mark');
      if (size) Object.assign(mark.style, { width: `${size}px`, height: `${size}px`, left: `${-size / 2}px`, top: `${-size / 2}px` });
      const words = label.el.querySelector('.words');
      const gap = `calc(${(size ?? 0) / 2}px + var(--s-1))`;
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
      if (!label) return;
      everyLabel.delete(label);
      shown.delete(id);
      label.el.classList.add('hide'); // fades out over the exit's time, then goes
      setTimeout(() => label.el.remove(), 400);
    },
    ids: () => [...shown.keys()],
  };
}
