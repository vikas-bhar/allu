// Picks a planting timestamp that grows into a *balanced* tree with a clear
// first week (no rain days 0..7), so the README stage strip has consistent
// skies. Renders candidates headlessly and scores canopy symmetry.
// Run with: node tools/findseed.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { createCanvas } from '@napi-rs/canvas';

const src = readFileSync(new URL('../plant.js', import.meta.url), 'utf8');
const sandbox = { console, Date, Math, JSON };
vm.createContext(sandbox);
vm.runInContext(src, sandbox);
const S = sandbox.Sapling;
const DAY = S.constants.DAY;
const W = S.constants.W, H = S.constants.H;

function rainDay(d) { return S.mulberry32((d ^ 0x5f3759df) | 0)() < S.constants.RAIN_CHANCE; }

function score(planted) {
  // fully grown, mid-morning, well watered — same setup as the README hero
  const st = S.computeState({
    planted, wateredAge: 6.6 * DAY, fast: false,
    offsetMs: 7 * DAY, now: planted
  });
  const canvas = createCanvas(W, H);
  const ctx = canvas.getContext('2d');
  S.render(ctx, st, { t: st.virtualNow, waterStart: 0 });
  const img = ctx.getImageData(0, 0, W, H).data;

  let left = 0, right = 0, edge = 0, total = 0;
  let colSum = 0, colWeight = 0;
  for (let y = 20; y < 470; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const r = img[i], g = img[i + 1], b = img[i + 2];
      const bark = r > 55 && r < 140 && g > 35 && g < 100 && b > 20 && b < 80 && r > g && g >= b;
      const leaf = r > 140 && g > 40 && g < 220 && b < 120 && r > b + 45;
      if (!bark && !leaf) continue;
      total++;
      if (x < 70 || x > W - 70) edge++;
      if (x < W / 2) left++; else right++;
      colSum += x; colWeight++;
    }
  }
  if (total < 4000) return { score: -1, total, imbalance: 1, edge: 1, com: 0.5 };

  const imbalance = Math.abs(left - right) / total;
  const com = colSum / colWeight / W;           // centre of mass, 0.5 = centred
  const edgeFrac = edge / total;
  let s = total * (1 - 2.2 * imbalance) * (1 - 10 * edgeFrac);
  s *= 1 - Math.abs(com - 0.5) * 3;             // prefer a centred crown
  return { score: s, total, imbalance, edge: edgeFrac, com };
}

const BASE = Date.UTC(2026, 9, 10, 10, 0, 0); // 10 Oct 2026, 10:00
const MIN = 60000;
let best = null;
// Morning light matters more than the exact date: keep the planting time
// between 08:00 and 12:00 UTC and wander across a few months of days.
for (let day = 0; day < 120; day++) {
  for (let j = -10; j <= 10; j++) {
    const planted = BASE + day * DAY + j * 12 * MIN;
    // require a dry first week so all three stage shots share clear skies
    let dry = true;
    for (let d = 0; d < 8; d++) {
      if (rainDay(Math.floor((planted + d * DAY) / DAY))) { dry = false; break; }
    }
    if (!dry) continue;
    const r = score(planted);
    if (!best || r.score > best.r.score) best = { planted, r };
  }
}

if (best) {
  console.log('best planted:', new Date(best.planted).toISOString());
  console.log('score', best.r.score.toFixed(0),
    'imbalance', best.r.imbalance.toFixed(3),
    'edge', best.r.edge.toFixed(4),
    'com', best.r.com.toFixed(3),
    'pixels', best.r.total);
} else {
  console.log('no candidate found');
  process.exit(1);
}
