// Checks on the page as shipped: its layers, nothing synthetic, every
// CDN dependency pinned to an exact version.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { layerModules } from '../layers/index.js';

const here = join(dirname(fileURLToPath(import.meta.url)), '..');
const html = readFileSync(join(here, 'index.html'), 'utf8');

function sources(dir = here) {
  const out = [];
  for (const name of readdirSync(dir)) {
    if (name === 'tests' || name === 'node_modules') continue;
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...sources(path));
    else if (/\.(js|html|css)$/.test(name)) out.push(path);
  }
  return out;
}

test('the five core layers, and until one is heard the page says so plainly', () => {
  assert.deepEqual(layerModules.map((m) => m.definition.id), ['routing', 'outages', 'tides', 'births', 'voices']);
  assert.match(html, /<span id="status">No layer is live yet\.<\/span>/);
  assert.match(html, /<p id="legend" aria-live="polite">Sound is off\.<\/p>/);
});

test('nothing on the page generates data', () => {
  for (const file of sources()) {
    const text = readFileSync(file, 'utf8');
    // Chance only places real events: where on its country's land (countries.js), which of a
    // language's countries (voices.js), and where along the births band and when within the
    // minute after the reading that counted them (births.js).
    if (!/(countries|births|voices)\.js$/.test(file)) assert.doesNotMatch(text, /Math\.random/, `${file} uses Math.random`);
    assert.doesNotMatch(text, /\b(fake|mock|dummy|synthetic|lorem)\b/i, `${file} mentions placeholder data`);
  }
});

test('every library is pinned and served from the site itself', () => {
  const map = JSON.parse(html.match(/<script type="importmap">([\s\S]*?)<\/script>/)[1]);
  assert.deepEqual(Object.keys(map.imports).sort(), ['d3-geo', 'three', 'topojson-client']);
  for (const url of Object.values(map.imports)) {
    assert.match(url, /^\.\.\/vendor\/[a-z0-9-]+@\d+\.\d+\.\d+\//, url);
  }
  const ground = readFileSync(join(here, 'ground.js'), 'utf8');
  assert.match(ground, /world-atlas@2\.0\.2\/land-50m\.json/);
  assert.match(readFileSync(join(here, 'countries.js'), 'utf8'), /world-atlas@2\.0\.2\/countries-50m\.json/);
});

test('the pure modules import nothing from a CDN, so they run offline', () => {
  for (const name of ['layers.js', 'sun.js', 'voices.js', 'geometry.js', 'palette.js']) {
    const text = readFileSync(join(here, name), 'utf8');
    for (const [, spec] of text.matchAll(/^import .* from '([^']+)';$/gm)) {
      assert.ok(spec.startsWith('./'), `${name} imports ${spec}`);
    }
  }
});
