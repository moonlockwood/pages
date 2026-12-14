// make.mjs: the photographs' derivatives (art direction §6.3), made once from
// the masters beside this file and committed. It asks no network.
//
//   npm i sharp@0.34 (anywhere), then: node dsn/img/make.mjs [path to sharp]
//
// For each master <name>.jpg: <name>-<w>.avif, .webp and .jpg at 320, 640,
// 960, 1280 and 1920 px wide, never wider than the master (a master narrower
// than 1920 gives one more at its own width), and sizes.js: each picture's
// master size, its widths and its dominant colour.
import { readdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const sharp = createRequire(import.meta.url)(process.argv[2] || 'sharp');
const STEPS = [320, 640, 960, 1280, 1920];
const masters = readdirSync(here).filter((f) => /^[a-z]+\.jpg$/.test(f)).sort();
const sizes = {};
for (const file of masters) {
  const name = file.replace('.jpg', '');
  const src = join(here, file);
  const { width, height } = await sharp(src).rotate().metadata().then((m) => (m.orientation > 4 ? { width: m.height, height: m.width } : m));
  const widths = STEPS.filter((w) => w < width);
  if (width <= 1920) widths.push(width);
  else widths.push(1920);
  const { dominant } = await sharp(src).rotate().resize(64).stats();
  for (const w of [...new Set(widths)]) {
    const base = sharp(src).rotate().resize({ width: w });
    await base.clone().avif({ quality: 52, effort: 6 }).toFile(join(here, `${name}-${w}.avif`));
    await base.clone().webp({ quality: 76 }).toFile(join(here, `${name}-${w}.webp`));
    await base.clone().jpeg({ quality: 80, mozjpeg: true }).toFile(join(here, `${name}-${w}.jpg`));
  }
  sizes[name] = { w: width, h: height, widths: [...new Set(widths)], colour: [dominant.r, dominant.g, dominant.b] };
  console.log(name, width, height, sizes[name].widths.join(' '));
}
writeFileSync(join(here, 'sizes.js'), `// Made by make.mjs from the masters: each picture's master size, its derivative widths and its dominant colour.\nexport const SIZES = ${JSON.stringify(sizes, null, 1)};\n`);
