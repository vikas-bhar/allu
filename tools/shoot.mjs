// Screenshots for the README, taken with a real headless Chromium.
// Requires the site to be served locally first:  python3 -m http.server 8765
// Then:  npm run shots
//
// Notes from the trenches:
//  - navigate only twice at the start; repeated reload()s in headless sometimes
//    never fire the load event
//  - freeze the rAF loop (Sapling.ui.pause) before capturing, otherwise
//    Page.captureScreenshot races the animation and can hang
//  - captureBeyondViewport resizes the viewport (which fires resize → fit());
//    fit() must not reassign canvas.width or the canvas blanks
//  - after several captures the SwiftShader compositor can wedge, so the
//    seasonal bonus shot gets a fresh browser
import puppeteer from 'puppeteer-core';
import chromium from '@sparticuz/chromium';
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
// Chosen by tools/findseed.mjs: a planting time whose seeded shape grows into
// a balanced crown, with a rain-free first week (clear stage strip), at a
// crisp late-morning in autumn.
const T0 = Date.UTC(2026, 9, 13, 11, 48, 0); // 13 Oct 2026, 11:48 UTC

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

  // 1st visit: seed localStorage with our planted/watered pair, silence toast
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 20000 });
  await page.evaluate(({ t0, watered }) => {
    localStorage.setItem('planted', String(t0));
    localStorage.setItem('watered', JSON.stringify({ age: watered, mode: 'normal' }));
    sessionStorage.setItem('sapling.toast', '1');
  }, { t0: T0, watered: 6.6 * DAY });
  // 2nd visit: boot with that state
  await page.goto(BASE + '/', { waitUntil: 'load', timeout: 20000 });
  await page.waitForFunction(() => window.Sapling && window.Sapling.ui, { timeout: 10000 });
  return { browser, page };
}

let { browser, page } = await makeSession();

async function stage(ageDays, wateredDays) {
  console.log(`stage day ${ageDays} (watered ${wateredDays})`);
  await page.evaluate(({ planted, watered, target }) => {
    window.Sapling.ui.setPlant(planted, watered);
    window.Sapling.ui.seekTo(target);
  }, { planted: T0, watered: wateredDays * DAY, target: T0 + ageDays * DAY });
  await new Promise(r => setTimeout(r, 900)); // let the rAF loop settle
}

async function save(name, fullPage) {
  const url = new URL(name, OUT);
  await page.evaluate(() => window.Sapling.ui.pause()); // freeze the rAF loop
  await new Promise(r => setTimeout(r, 150));
  try {
    if (fullPage) {
      await page.screenshot({ path: url.pathname, fullPage: true });
    } else {
      const el = await page.$('.stage');
      await el.screenshot({ path: url.pathname });
    }
    console.log('shot', name);
  } finally {
    await page.evaluate(() => window.Sapling.ui.resume()).catch(() => {});
  }
}

// 1. hero — fully grown on a clear autumn morning (README top image)
await stage(7, 6.6);
await save('hero.png', true);

// 2. three stages of life, canvas crops for the side-by-side strip
const stages = [
  { name: 'stage-day0.png', age: 0, watered: 0 },
  { name: 'stage-day4.png', age: 4, watered: 3.6 },
  { name: 'stage-day7.png', age: 7, watered: 6.6 }
];
for (const s of stages) {
  await stage(s.age, s.watered);
  await save(s.name, false);
}

// 3. neglected tree — nine days old, never watered (shows the wilt mechanic)
await stage(9, 0);
await save('wilt.png', true);

// 4. summer — in a FRESH browser, the compositor wedges after ~5 captures
await browser.close();
({ browser, page } = await makeSession());
await stage(265, 264.6);
await save('summer.png', true);

await browser.close();

// 5. stitch the three canvas crops into the labelled stage strip
const { execFileSync } = await import('node:child_process');
const shots = f => new URL(f, OUT).pathname;
try {
  execFileSync('montage', [
    '-font', 'DejaVu-Sans', '-pointsize', '26',
    '-background', '#0d1120', '-fill', '#e8ecf6',
    '-gravity', 'south', '-geometry', '+6+38',
    '-label', 'day 0 · just planted', shots('stage-day0.png'),
    '-label', 'day 4 · a sapling', shots('stage-day4.png'),
    '-label', 'day 7 · fully grown', shots('stage-day7.png'),
    shots('stages-raw.png')
  ]);
} catch {
  execFileSync('montage', [
    '-pointsize', '26',
    '-background', '#0d1120', '-fill', '#e8ecf6',
    '-gravity', 'south', '-geometry', '+6+38',
    '-label', 'day 0 · just planted', shots('stage-day0.png'),
    '-label', 'day 4 · a sapling', shots('stage-day4.png'),
    '-label', 'day 7 · fully grown', shots('stage-day7.png'),
    shots('stages-raw.png')
  ]);
}
execFileSync('convert', [shots('stages-raw.png'), '-depth', '8',
  '-define', 'png:compression-level=9', shots('stages.png')]);
execFileSync('rm', ['-f', shots('stages-raw.png')]);
console.log('shot stages.png (strip)');

console.log('done');
