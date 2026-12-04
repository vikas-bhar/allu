/**
 * Farm-core test suite — run with:  node tools/test.mjs
 * Pure logic only: no DOM, no three.js.
 */
import * as Core from '../farm-core.js';

const { DAY, HOUR, CROPS, CROP_KEYS, GROWN_MS, FAST_SEC, SPEED_FAST, DRY_MS, WILT_AT } = Core;

let passed = 0;
let failed = 0;
const failures = [];

function ok(cond, name, extra = '') {
  if (cond) {
    passed++;
  } else {
    failed++;
    failures.push(name + (extra ? ` — ${extra}` : ''));
    console.error('  ✗ ' + name + (extra ? ` — ${extra}` : ''));
  }
}
function eq(a, b, name) {
  ok(Object.is(a, b) || a === b, name, `expected ${b}, got ${a}`);
}
function near(a, b, name, eps = 1e-6) {
  ok(Math.abs(a - b) <= eps, name, `expected ≈${b}, got ${a}`);
}

const NOW = Date.UTC(2026, 6, 15, 12, 0, 0); // a fixed afternoon in July 2026

console.log('· growth model');
{
  const w = Core.computeWorld({ founding: NOW - 3 * DAY, fast: false, now: NOW });
  near(w.age, 3 * DAY, 'normal age = real elapsed', 1000);
  eq(w.speed, 1, 'normal speed is 1');
  eq(w.day, 4, 'day counter = floor(age)+1');
  eq(w.season, 'summer', 'July is summer');
  near(w.hourFrac, 12, '12:00 UTC → hourFrac 12', 0.02);
  ok(w.sunElev > 0.9, 'noon sun is high', `elev=${w.sunElev.toFixed(3)}`);
  ok(w.nightAmt === 0, 'noon is not night');
}

{
  const w = Core.computeWorld({ founding: NOW, fast: true, now: NOW + FAST_SEC * 1000 });
  eq(w.speed, SPEED_FAST, 'fast speed');
  near(SPEED_FAST * FAST_SEC * 1000, GROWN_MS, 'fast mode: full growth in exactly 20s');
  near(w.age, GROWN_MS, '20 real seconds → one full growth cycle', 5);
}

{
  const w0 = Core.computeWorld({ founding: NOW, fast: false, offsetMs: 0, now: NOW + DAY });
  const w1 = Core.computeWorld({ founding: NOW, fast: false, offsetMs: 2 * DAY, now: NOW + DAY });
  near(w1.age - w0.age, 2 * DAY, 'offsetMs time-travels the age', 5);
}

console.log('· crops');
for (const key of CROP_KEYS) {
  const c = CROPS[key];
  const plot = { crop: key, plantedAt: NOW - c.grownMs / 2, wateredAt: NOW - c.grownMs / 2 };
  const w = Core.computeWorld({ founding: NOW - c.grownMs, fast: false, now: NOW });
  const g0 = Core.cropGrowth(plot, w);
  near(g0.g, 0.5, `${key}: half-grown at half its duration`, 0.01);

  const wRipe = Core.computeWorld({ founding: NOW - c.grownMs, fast: false, now: NOW });
  const g1 = Core.cropGrowth(plot, wRipe);
  ok(!g1.ripe, `${key}: not ripe at half its duration`);

  const wOver = Core.computeWorld({ founding: NOW - c.grownMs, fast: false, now: NOW + c.grownMs });
  const g2 = Core.cropGrowth(plot, wOver);
  eq(g2.g, 1, `${key}: ripe exactly after ${c.grownMs / DAY} days`);
  ok(Core.cropGrowth(plot, wOver).ripe, `${key}: ripe flag set`);
  ok(c.yield >= 1, `${key}: yields at least one bushel`);
  ok(c.grownMs > 0, `${key}: has a duration`);
}
{
  const w = Core.computeWorld({ founding: NOW, fast: true, now: NOW + FAST_SEC * 1000 });
  const plot = { crop: 'potato', plantedAt: NOW, wateredAt: NOW };
  ok(Core.cropGrowth(plot, w).ripe, 'potato is ripe after one fast cycle (20s)');
}
{
  // stage names cover the whole range
  const names = new Set([0, 0.15, 0.5, 0.85, 1].map(Core.stageName));
  eq(names.size, 5, 'stageName has five distinct stages');
  eq(Core.stageName(1), 'ripe!', 'g=1 is ripe');
}

console.log('· moisture & rain');
{
  // find the end of a ≥5-day rain-free stretch so decay assertions are exact
  let anchor = null;
  const lastDay = Math.floor(NOW / DAY);
  for (let d = lastDay; d > lastDay - 500; d--) {
    let clean = true;
    for (let k = 0; k <= 4; k++) if (Core.rainDay(d - k)) { clean = false; break; }
    if (clean) { anchor = d * DAY + DAY / 2; break; }
  }
  ok(anchor !== null, 'found a rain-free stretch to test soil decay');

  const w = Core.computeWorld({ founding: anchor - 10 * DAY, fast: false, now: anchor });
  near(Core.moistureAt(w, anchor), 1, 'freshly watered = 100%');
  near(Core.moistureAt(w, anchor - DRY_MS), 0, 'dry after 1.5 days without water');
  const half = Core.moistureAt(w, anchor - DRY_MS / 2);
  ok(half > 0.4 && half < 0.6, 'half dry halfway through', `m=${half.toFixed(3)}`);

  // find a rainy day whose neighbours are dry, then verify the storm tops up
  let tested = false;
  for (let d = lastDay; d > lastDay - 500 && !tested; d--) {
    if (!Core.rainDay(d)) continue;
    if (Core.rainDay(d - 1) || Core.rainDay(d - 2)) continue;
    const now = d * DAY + DAY / 2;        // midday on the storm day
    const watered = now - DRY_MS / 2;     // half-dry when the storm arrives
    const world = Core.computeWorld({ founding: watered - 3 * DAY, fast: false, now });
    const m = Core.moistureAt(world, watered);
    // base would be 0.5; the storm adds RAIN_BONUS·elapsedFrac(0.5)·decayF(1)
    near(m, 0.5 + Core.RAIN_BONUS * 0.5, 'a visible storm waters the soil back up');
    tested = true;
  }
  ok(tested, 'found a clean rainy day to test against');
}
{
  const w = Core.computeWorld({ founding: NOW - 10 * DAY, fast: true, now: NOW });
  const m = Core.moistureAt(w, NOW - 40 * 1000); // 40 real seconds ago
  ok(m > 0 && m <= 1, 'fast-mode moisture stays in range', `m=${m}`);
  // tiny dry window: only today's rain could contribute (≤ RAIN_BONUS)
  const m2 = Core.moistureAt(w, NOW - 50 * 1000, 1000);
  ok(m2 < Core.RAIN_BONUS + 0.05, 'fast soil dries within a minute', `m=${m2.toFixed(3)}`);
}
{
  near(Core.wiltOf(0), 1, 'no water → fully wilted');
  near(Core.wiltOf(WILT_AT), 0, 'at the threshold → not wilted yet');
  ok(Core.wiltOf(0.2) > 0 && Core.wiltOf(0.2) < 1, 'partial wilt in between');
}

console.log('· weather & seasons');
{
  // deterministic: same day index → same weather
  const a = Core.rainDay(730000), b = Core.rainDay(730000);
  eq(a, b, 'rain is deterministic per day');
  let rainy = 0;
  for (let d = 700000; d < 700400; d++) if (Core.rainDay(d)) rainy++;
  ok(rainy > 40 && rainy < 160, 'rain lands on roughly a quarter of days', `${rainy}/400`);

  const w = Core.computeWorld({ founding: Date.UTC(2026, 0, 1), fast: false, now: Date.UTC(2026, 11, 15) });
  eq(w.season, 'winter', 'December is winter');
  eq(Core.computeWorld({ founding: Date.UTC(2026, 0, 1), fast: false, now: Date.UTC(2026, 3, 10) }).season, 'spring', 'April is spring');
  eq(Core.computeWorld({ founding: Date.UTC(2026, 0, 1), fast: false, now: Date.UTC(2026, 9, 10) }).season, 'autumn', 'October is autumn');
  ok(typeof Core.weatherName(w) === 'string' && Core.weatherName(w).length > 0, 'weatherName returns words');
  ok(Core.weatherEmoji(w).length > 0, 'weatherEmoji returns an emoji');
}

console.log('· seeded randomness');
{
  const r1 = Core.mulberry32(42), r2 = Core.mulberry32(42), r3 = Core.mulberry32(43);
  const a = [r1(), r1(), r1()], b = [r2(), r2(), r2()], c = [r3(), r3(), r3()];
  ok(a.every((v, i) => v === b[i]), 'same seed → same sequence');
  ok(a.some((v, i) => v !== c[i]), 'different seed → different sequence');
}

console.log('· helpers');
{
  eq(Core.yieldOf('carrot'), CROPS.carrot.yield, 'yieldOf reads the crop table');
  eq(Core.formatDay(0), 'Day 1', 'day counter starts at 1');
  eq(Core.formatDay(2 * DAY), 'Day 3', 'two days later is Day 3');
  const p = Core.newPlot('wheat', NOW);
  eq(p.crop, 'wheat', 'newPlot keeps the crop');
}

console.log('· persistence shape');
{
  // what main.js writes must survive a round trip through JSON
  const farm = {
    founding: NOW,
    plots: Array.from({ length: 12 }, () => null),
    bushels: 0, planted: 0, harvested: 0, wateredAt: NOW, mode: 'normal'
  };
  farm.plots[0] = { crop: 'potato', plantedAt: NOW, wateredAt: NOW };
  const back = JSON.parse(JSON.stringify(farm));
  const w = Core.computeWorld({ founding: back.founding, fast: false, now: NOW + DAY });
  ok(Core.cropGrowth(back.plots[0], w).g > 0, 'saved plot keeps growing after reload');
  eq(back.plots.length, 12, 'twelve plot slots');
}

console.log('');
if (failed) {
  console.error(`✗ ${failed} failed, ${passed} passed`);
  process.exit(1);
}
console.log(`✓ all ${passed} tests passed`);
