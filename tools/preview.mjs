// Headless preview renderer — draws Sapling scenes with @napi-rs/canvas so we
// can eyeball the art without a browser. README screenshots come from
// tools/shoot.mjs (a real browser); this is the quick iteration loop.
// Run with: node tools/preview.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import vm from 'node:vm';
import { createCanvas } from '@napi-rs/canvas';

const src = readFileSync(new URL('../plant.js', import.meta.url), 'utf8');
const sandbox = { console, Date, Math, JSON };
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const S = sandbox.Sapling;

const DAY = S.constants.DAY;
const HOUR = 3600e3;
const outDir = new URL('../screenshots/', import.meta.url);
mkdirSync(outDir, { recursive: true });

// The pretend user clock: 10 Oct 2026, 10:00 local (the slider does the rest).
const NOW = Date.UTC(2026, 9, 10, 10, 0, 0);

function draw(name, opts) {
  const st = S.computeState({ now: NOW, fast: false, wateredAge: 0, offsetMs: 0, ...opts });
  const canvas = createCanvas(S.constants.W, S.constants.H);
  const ctx = canvas.getContext('2d');
  S.render(ctx, st, { t: st.virtualNow, waterStart: 0 });
  writeFileSync(new URL(name, outDir), canvas.toBuffer('image/png'));
  console.log(name.padEnd(22),
    'age=' + (st.age / DAY).toFixed(1).padStart(6) + 'd',
    'g=' + st.g.toFixed(2),
    'M=' + st.moisture.toFixed(2),
    st.season.padEnd(7),
    'rain=' + String(st.rainy).padEnd(5),
    'hr=' + st.hourFrac.toFixed(1).padStart(4),
    'wilt=' + st.wilt.toFixed(2));
}

const planted = NOW; // tree planted at "now"; slider offsets preview the life

draw('p0-seed.png',       { planted, offsetMs: 0 });
draw('p1-young.png',      { planted, offsetMs: 3 * DAY, wateredAge: 2.6 * DAY });
draw('p2-grown.png',      { planted, offsetMs: 7 * DAY, wateredAge: 6.6 * DAY });
draw('p3-wilt.png',       { planted, offsetMs: 9 * DAY, wateredAge: 0 });
draw('p4-summer-noon.png',{ planted, offsetMs: 265 * DAY, wateredAge: 264.6 * DAY });
draw('p5-spring-dawn.png',{ planted, offsetMs: 150 * DAY - 3.5 * HOUR, wateredAge: 149.6 * DAY });
draw('p6-winter-night.png',{ planted, offsetMs: 70 * DAY + 13 * HOUR, wateredAge: 69.5 * DAY });

// a rainy day, found deterministically
let rainOffset = 20 * DAY;
for (let k = 20; k < 60; k++) {
  if (S.mulberry32((Math.floor((NOW + k * DAY) / DAY) ^ 0x5f3759df) | 0)() < 0.25) {
    rainOffset = k * DAY; break;
  }
}
draw('p7-rain.png', { planted, offsetMs: rainOffset, wateredAge: rainOffset - 0.2 * DAY });

// fast mode, 10 seconds in (half grown)
draw('p8-fast-mid.png', { planted, fast: true, now: NOW + 10_000, wateredAge: 3.5 * DAY });
