// Screenshots for the README, taken with a real headless Chromium.
// Requires the site to be served locally first:  python3 -m http.server 8765
// Then:  npm run shots
//
// Notes from the trenches:
//  - navigate only twice at the start; repeated reload()s in headless sometimes
//    never fire the load event
//  - freeze the rAF loop (Farm.pause) before capturing, otherwise
//    Page.captureScreenshot races the animation and can hang
//  - after several captures the SwiftShader compositor can wedge, so the
//    winter shot gets a fresh browser
//  - clock targets are found by scanning FORWARD from today for a clear day
//    in the wanted season, so the rig never goes stale
import puppeteer from 'puppeteer-core';
import chromium from '@sparticuz/chromium';
import * as Core from '../farm-core.js';
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// @sparticuz/chromium only wires this up automatically on Amazon Linux;
// on a normal box we point it at the bundled libs ourselves.
process.env.LD_LIBRARY_PATH = [join(tmpdir(), 'al2023', 'lib'), process.env.LD_LIBRARY_PATH]
  .filter(Boolean).join(':');
process.env.FONTCONFIG_PATH ??= join(tmpdir(), 'fonts');

const BASE = process.env.SHOT_BASE || 'http://127.0.0.1:8765';
const OUT = new URL('../screenshots/', import.meta.url);
mkdirSync(OUT, { recursive: true });

const DAY = 86400000;
const H = 3600e3;
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** Scan forward from tomorrow for a day in `season` at `hour` UTC with the
 *  wanted weather. Returns a clock timestamp (ms). */
function findClock({ season, hour, rain = false, cloud = false }) {
  const start = Math.floor(Date.now() / DAY);
  for (let k = 1; k < 400; k++) {
    const dayStart = (start + k) * DAY;
    if (Core.SEASONS[new Date(dayStart).getUTCMonth()] !== season) continue;
    const target = dayStart + hour * H;
    const di = Core.dayIndex(target);
    if (Core.rainDay(di) !== rain) continue;
    if (Core.cloudyDay(di) !== cloud) continue;
    return target;
  }
  throw new Error(`no ${season} day found`);
}

async function makeSession() {
  const browser = await puppeteer.launch({
    executablePath: await chromium.executablePath(),
    args: [...chromium.args, '--hide-scrollbars'],
    headless: true,
    protocolTimeout: 90_000,
    defaultViewport: { width: 1280, height: 1260, deviceScaleFactor: 2 }
  });
  const page = await browser.newPage();
  await page.emulateTimezone('UTC');
  page.on('pageerror', e => console.error('page error:', e.message));
  page.on('console', m => { if (m.type() === 'error') console.error('console:', m.text()); });

  // 1st visit: seed a long-lived farm, silence the welcome toast
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 20000 });
  await page.evaluate(() => {
    const now = Date.now();
    localStorage.setItem('farm.v1', JSON.stringify({
      founding: now - 400 * 86400000,
      plots: Array.from({ length: 12 }, () => null),
      bushels: 0, planted: 0, harvested: 0, wateredAt: now, mode: 'normal'
    }));
  });
  // 2nd visit: boot with that state
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 20000 });
  await page.waitForFunction(() => window.Farm, { timeout: 10000 });
  return { browser, page };
}

let { browser, page } = await makeSession();

async function capture(name) {
  await page.evaluate(() => window.Farm.pause());
  await sleep(220);
  const url = new URL(name, OUT);
  await page.screenshot({ path: url.pathname });
  console.log('shot', name);
  await page.evaluate(() => window.Farm.resume());
}

/* --------------------------------------------------------------- hero -- */
const heroClock = findClock({ season: 'summer', hour: 9.5, rain: false, cloud: false });
console.log('hero clock:', new Date(heroClock).toISOString());
await page.evaluate((clock) => {
  const F = window.Farm;
  const off = clock - Date.now();
  F.setOffsetDays(off / 86400000);
  F.clearPlots();
  // [plot, crop, final age in days, final hours since watering]
  const plan = [
    [0, 'potato', 2.15, 3], [1, 'wheat', 2.6, 3], [2, 'carrot', 1.55, 3],
    [3, 'corn', 3.1, 3], [4, 'potato', 0.8, 3], [5, 'wheat', 1.2, 3],
    [6, 'carrot', 0.6, 3], [7, 'corn', 1.4, 3], [8, 'potato', 1.9, 3],
    [9, 'wheat', 2.4, 3], [10, 'carrot', 1.3, 3] // plot 11 stays empty
  ];
  for (const [i, crop, ageD, waterH] of plan) {
    F.plant(i, crop, ageD * 86400000 - off, waterH * 3600e3 - off);
  }
  F.setFarm({ bushels: 14, planted: 47, harvested: 12 });
}, heroClock);
await sleep(700);
await page.evaluate(() => window.Farm.setFarmer(2, 'harvest')); // ripe carrot
await sleep(350);
await capture('hero.png');

/* ------------------------------------------------------------- stages -- */
const stageClock = findClock({ season: 'spring', hour: 10.5, rain: false, cloud: false });
console.log('stage clock:', new Date(stageClock).toISOString());
const stagePlan = [
  { file: 'stage-1.png', ageD: 0.45, label: 'sprouted' },
  { file: 'stage-2.png', ageD: 0.9, label: 'growing' },
  { file: 'stage-3.png', ageD: 1.45, label: 'nearly ripe' }
];
for (const s of stagePlan) {
  await page.evaluate(({ clock, ageD }) => {
    const F = window.Farm;
    const off = clock - Date.now();
    F.setOffsetDays(off / 86400000);
    F.clearPlots();
    for (let i = 0; i < 12; i++) {
      F.plant(i, 'carrot', ageD * 86400000 - off, 2 * 3600e3 - off);
    }
    F.setFarm({ bushels: 9, planted: 40, harvested: 9 });
    F.setFarmer(5, 'plant');
  }, { clock: stageClock, ageD: s.ageD });
  await sleep(650);
  await capture(s.file);
}

/* ------------------------------------------------- winter night (fresh) -- */
await browser.close();
({ browser, page } = await makeSession());

const nightClock = findClock({ season: 'winter', hour: 21.6, rain: true, cloud: false });
console.log('night clock:', new Date(nightClock).toISOString());
await page.evaluate((clock) => {
  const F = window.Farm;
  const off = clock - Date.now();
  F.setOffsetDays(off / 86400000);
  F.clearPlots();
  const plan = [
    [0, 'potato', 2.2, 4], [1, 'wheat', 2.7, 4], [2, 'carrot', 1.6, 4],
    [3, 'corn', 3.2, 4], [4, 'potato', 1.0, 4], [5, 'wheat', 1.5, 4],
    [6, 'carrot', 0.8, 4], [7, 'corn', 1.7, 4], [8, 'potato', 2.0, 4],
    [9, 'wheat', 2.5, 4]
  ];
  for (const [i, crop, ageD, waterH] of plan) {
    F.plant(i, crop, ageD * 86400000 - off, waterH * 3600e3 - off);
  }
  F.setFarm({ bushels: 31, planted: 63, harvested: 19 });
}, nightClock);
await sleep(700);
await page.evaluate(() => window.Farm.setFarmer(9, 'water'));
await sleep(350);
await capture('winter-night.png');

await browser.close();

/* ------------------------------------------- stage strip montage (CPU) -- */
const { execFileSync } = await import('node:child_process');
const shots = f => new URL(f, OUT).pathname;
const montageCore = [
  '-background', '#0d1120', '-fill', '#e8ecf6',
  '-gravity', 'south', '-geometry', '+8+46',
  '-label', 'day 0.4 · sprouted', shots('stage-1.png'),
  '-label', 'day 0.9 · growing', shots('stage-2.png'),
  '-label', 'day 1.45 · nearly ripe', shots('stage-3.png'),
  shots('stages-raw.png')
];
try {
  execFileSync('montage', ['-font', 'DejaVu-Sans', '-pointsize', '30', ...montageCore]);
} catch {
  execFileSync('montage', ['-pointsize', '30', ...montageCore]);
}
execFileSync('convert', [shots('stages-raw.png'), '-depth', '8',
  '-define', 'png:compression-level=9', shots('stages.png')]);
execFileSync('rm', ['-f', shots('stages-raw.png')]);
console.log('shot stages.png (strip)');

console.log('done');
