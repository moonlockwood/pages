// ui.js — OpenBridge web components, loaded at runtime from this site's vendor/ folder.
//
// Package: @oicl/openbridge-webcomponents, pinned to 1.0.1: that release is
// licensed Apache-2.0 (later releases are AGPL-3.0 until their own change
// date). Palette: <html data-obc-theme="night|dusk|day|bright">, tokens from
// the package's openbridge.css. If a component cannot be loaded, "About this
// data" says so; the keyboard shortcuts still work.

export const OB_VERSION = '1.0.1';
const BASE = new URL(`../../vendor/openbridge-webcomponents@${OB_VERSION}/`, import.meta.url).href;
export const OB_COMPONENTS = {
  'obc-top-bar': 'components/top-bar/top-bar.js',
  'obc-brilliance-menu': 'components/brilliance-menu/brilliance-menu.js',
  'obc-card': 'components/card/card.js',
  'obc-toggle-button-group': 'components/toggle-button-group/toggle-button-group.js',
  'obc-toggle-button-option': 'components/toggle-button-option/toggle-button-option.js',
  'obc-slider': 'components/slider/slider.js',
  'obc-button': 'components/button/button.js',
  'obc-watch': 'navigation-instruments/watch/watch.js',
  'obc-instrument-field': 'navigation-instruments/instrument-field/instrument-field.js',
};
export const PALETTES = ['night', 'dusk', 'day', 'bright'];

export async function loadOpenBridge() {
  const entries = await Promise.all(Object.entries(OB_COMPONENTS).map(async ([tag, path]) => {
    try {
      await import(/* @vite-ignore */ `${BASE}${path}`);
      return [tag, customElements.get(tag) ? { ok: true } : { ok: false, error: 'loaded but not defined' }];
    } catch (e) {
      return [tag, { ok: false, error: e.message }];
    }
  }));
  const cs = getComputedStyle(document.documentElement);
  return {
    components: Object.fromEntries(entries),
    tokens: ['--container-backdrop-color', '--element-active-color', '--navigation-chart-simple-depdw-color'].filter((t) => cs.getPropertyValue(t).trim()),
    css: globalThis.__obCss || 'pending',
  };
}

export function button(label, { title = '', onClick } = {}) {
  const b = document.createElement('obc-button');
  b.textContent = label;
  if (title) b.title = title;
  if (onClick) b.addEventListener('click', () => { if (!b.hasAttribute('disabled')) onClick(); });
  return b;
}

/** An <obc-toggle-button-group> of text options. Values go through attributes so they also work before the element upgrades. */
export function toggleGroup(host, options, { value, onChange, label }) {
  const g = document.createElement('obc-toggle-button-group');
  if (label) g.setAttribute('aria-label', label);
  for (const opt of options) {
    const o = document.createElement('obc-toggle-button-option');
    o.setAttribute('value', String(opt.value));
    o.textContent = opt.label;
    if (opt.title) o.title = opt.title;
    g.appendChild(o);
  }
  g.addEventListener('value', (e) => onChange(e.detail.value));
  host.appendChild(g);
  // setAttribute fires attributeChangedCallback even when the text is the same,
  // so the group follows the page after a click changed its own value.
  const api = { el: g, set(v) { g.setAttribute('value', String(v)); } };
  api.set(value);
  return api;
}

export function setTopBar(el, { appTitle, pageName }) {
  el.setAttribute('apptitle', appTitle);
  el.setAttribute('pagename', pageName);
}
