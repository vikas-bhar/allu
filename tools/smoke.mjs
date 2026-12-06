// Quick smoke test: boot the farm in headless Chromium, poke it, screenshot.
// Requires: python3 -m http.server 8765 (or any static server) + npm run deps.
import puppeteer from 'puppeteer-core';
import chromium from '@sparticuz/chromium';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.LD_LIBRARY_PATH = [join(tmpdir(), 'al2023', 'lib'), process.env.LD_LIBRARY_PATH]
  .filter(Boolean).join(':');
process.env.FONTCONFIG_PATH ??= join(tmpdir(), 'fonts');

const BASE = process.env.SHOT_BASE || 'http://127.0.0.1:8765';

const browser = await puppeteer.launch({
  executablePath: await chromium.executablePath(),
  args: [...chromium.args, '--hide-scrollbars'],
  headless: true,
  protocolTimeout: 60_000,
  defaultViewport: { width: 1280, height: 800, deviceScaleFactor: 1 }
});
const page = await browser.newPage();
await page.emulateTimezone('UTC');
let errors = [];
page.on('pageerror', e => { errors.push('pageerror: ' + e.message); });
page.on('console', m => { if (m.type() === 'error') errors.push('console: ' + m.text()); });

const START = BASE.startsWith('file://')
  ? (BASE.endsWith('.html') ? BASE : BASE + '/index.html') + '#fast'
  : BASE + '/#fast';
await page.goto(START, { waitUntil: 'load', timeout: 20000 });
try {
  await page.waitForFunction(() => window.Farm, { timeout: 10000 });
} catch (e) {
  console.error('window.Farm never appeared');
}
await new Promise(r => setTimeout(r, 800));

const state1 = await page.evaluate(() => {
  if (!window.Farm) return null;
  // plant a few crops at different ages
  window.Farm.plant(0, 'potato', 0);
  window.Farm.plant(1, 'wheat', 6 * 3600e3);
  window.Farm.plant(2, 'carrot', 30 * 60e3);
  window.Farm.plant(3, 'corn', 1.5 * 86400e3);
  window.Farm.plant(4, 'potato', 2 * 86400e3); // ripe
  return window.Farm.state();
});
await new Promise(r => setTimeout(r, 600));
await page.screenshot({ path: '/home/user/allu/screenshots/smoke.png' });

const state2 = await page.evaluate(() => window.Farm.state());
console.log('world day:', state1 && state1.world.day, '| fast:', state1 && state1.world.fast);
console.log('plots planted:', state2.plots.filter(Boolean).length);
console.log('ripe plots:', state2.plots.filter(p => p && p.growth.ripe).length);
console.log('page errors:', errors.length ? errors : 'none');
await browser.close();
if (errors.length || !state1 || state2.plots.filter(Boolean).length !== 5) process.exit(1);
console.log('SMOKE OK');
