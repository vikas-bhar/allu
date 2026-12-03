// Sanity tests for the pure core of plant.js (no browser needed).
// Run with: npm test
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../plant.js', import.meta.url), 'utf8');
const sandbox = { console, Date, Math, JSON };
vm.createContext(sandbox);
vm.runInContext(src, sandbox);

const S = sandbox.Sapling;
const { DAY, GROWN_MS, SPEED_FAST, WILT_AT } = S.constants;

let failures = 0;
function check(name, cond, extra = '') {
  if (cond) console.log('  ok  ' + name);
  else { failures++; console.error('FAIL  ' + name + ' ' + extra); }
}

const planted = Date.UTC(2026, 5, 1); // 1 June 2026
const now0 = planted;

// --- growth ---
let st = S.computeState({ planted, wateredAge: 0, fast: false, offsetMs: 0, now: now0 });
check('new seed has g = 0', st.g === 0, `got ${st.g}`);
check('new seed is a seed', S.stageName(st.g) === 'a seed');

st = S.computeState({ planted, wateredAge: 0, fast: false, offsetMs: 0, now: planted + 3.5 * DAY });
check('half-way = half growth', Math.abs(st.g - 0.5) < 1e-9, `got ${st.g}`);
check('mid-life stage name', S.stageName(st.g) === 'growing', S.stageName(st.g));

st = S.computeState({ planted, wateredAge: 0, fast: false, offsetMs: 0, now: planted + 30 * DAY });
check('g clamps at 1 after 30 days', st.g === 1, `got ${st.g}`);

// fast mode: 20 real seconds = a full life
st = S.computeState({ planted, wateredAge: 0, fast: true, offsetMs: 0, now: planted + 20_000 });
check('#fast reaches full size in 20s', st.g === 1, `got ${st.g}`);
check('#fast speed is 30240x', st.speed === SPEED_FAST && Math.round(st.speed) === 30240);

st = S.computeState({ planted, wateredAge: 0, fast: true, offsetMs: 0, now: planted + 10_000 });
check('#fast is half grown at 10s', Math.abs(st.g - 0.5) < 1e-9, `got ${st.g}`);

// --- moisture ---
// fresh seed
st = S.computeState({ planted, wateredAge: 0, fast: false, offsetMs: 0, now: planted });
check('just planted = soaked', st.moisture === 1, `got ${st.moisture}`);

// 1 day no water: still above wilt if we ignore rain, but rain may have topped it up.
// Find a dry stretch deterministically instead: water 3 days ago, no window rain.
const dryMs = DAY * 1.5;
// pick a planted date whose next 4 days have no rain
let testPlanted = planted;
for (let i = 0; i < 400; i++) {
  const cand = planted + i * DAY;
  const days = [0, 1, 2, 3].map(k => Math.floor((cand + k * DAY) / DAY));
  const anyRain = days.some(d => S.mulberry32((d ^ 0x5f3759df) | 0)() < 0.25);
  if (!anyRain) { testPlanted = cand; break; }
}
st = S.computeState({ planted: testPlanted, wateredAge: 0, fast: false, offsetMs: 0, now: testPlanted + 1.4 * DAY });
check('1.4 days thirsty is barely moist (dry spell)', st.moisture > 0 && st.moisture < 0.45, `got ${st.moisture}`);
st = S.computeState({ planted: testPlanted, wateredAge: 0, fast: false, offsetMs: 0, now: testPlanted + 3 * DAY });
check('3 days thirsty in a dry spell = fully dry', st.moisture === 0, `got ${st.moisture}`);
check('dry tree wilts', st.wilt === 1, `got ${st.wilt}`);

// watering restores
st = S.computeState({ planted: testPlanted, wateredAge: 3 * DAY, fast: false, offsetMs: 0, now: testPlanted + 3 * DAY });
check('watering right now = soaked', st.moisture === 1, `got ${st.moisture}`);

// fast mode dries in ~45 real seconds — but only if the rain stays away.
// Find a planted date whose days 5..24 are all dry (rain before that has
// decayed out of the window by the time 60 fast-seconds have passed).
function allDry(cand, from, to) {
  for (let k = from; k <= to; k++) {
    const d = Math.floor((cand + k * DAY) / DAY);
    if (S.mulberry32((d ^ 0x5f3759df) | 0)() < 0.25) return false;
  }
  return true;
}
let fastPlanted = null;
for (let i = 0; i < 8000; i++) {
  if (allDry(planted + i * DAY, 5, 24)) { fastPlanted = planted + i * DAY; break; }
}
check('found a dry spell to test with', fastPlanted !== null);
if (fastPlanted) {
  st = S.computeState({ planted: fastPlanted, wateredAge: 0, fast: true, offsetMs: 0, now: fastPlanted + 44_000 });
  check('#fast still moist at 44s', st.moisture > 0, `got ${st.moisture}`);
  st = S.computeState({ planted: fastPlanted, wateredAge: 0, fast: true, offsetMs: 0, now: fastPlanted + 60_000 });
  check('#fast dry after ~60s in a dry spell', st.moisture === 0, `got ${st.moisture}`);
  check('#fast dry tree wilts', st.wilt === 1, `got ${st.wilt}`);
}

// --- seasons / time of day ---
const past = Date.UTC(2025, 0, 1); // planted well before every test date
st = S.computeState({ planted: past, wateredAge: 0, fast: false, offsetMs: 0, now: Date.UTC(2026, 0, 15, 12) });
check('January = winter', st.season === 'winter', st.season);
st = S.computeState({ planted: past, wateredAge: 0, fast: false, offsetMs: 0, now: Date.UTC(2026, 6, 15, 12) });
check('July = summer', st.season === 'summer', st.season);
st = S.computeState({ planted: past, wateredAge: 0, fast: false, offsetMs: 0, now: Date.UTC(2026, 9, 15, 12) });
check('October = autumn', st.season === 'autumn', st.season);

st = S.computeState({ planted, wateredAge: 0, fast: false, offsetMs: 0, now: Date.UTC(2026, 6, 15, 12) });
check('noon sun is high', st.sunElev > 0.9, `got ${st.sunElev}`);
check('noon is not night', st.nightAmt === 0, `got ${st.nightAmt}`);
st = S.computeState({ planted, wateredAge: 0, fast: false, offsetMs: 0, now: Date.UTC(2026, 6, 15, 0) });
check('midnight sun is low', st.sunElev < -0.9, `got ${st.sunElev}`);
check('midnight is night', st.nightAmt > 0.9, `got ${st.nightAmt}`);

// --- time travel slider ---
st = S.computeState({ planted, wateredAge: 0, fast: false, offsetMs: 60 * DAY, now: planted + 2 * DAY });
check('slider adds to age', Math.abs(st.age - 62 * DAY) < 1, `got ${st.age}`);
check('slider grows the tree', st.g === 1, `got ${st.g}`);
st = S.computeState({ planted, wateredAge: 0, fast: false, offsetMs: -6 * DAY, now: planted + 5 * DAY });
check('negative slider before planting = seed', st.g === 0 && st.age === 0, `g=${st.g} age=${st.age}`);

// --- deterministic shape ---
const a = S.computeState({ planted, wateredAge: 0, fast: false, offsetMs: 0, now: planted + DAY });
const b = S.computeState({ planted, wateredAge: 0, fast: false, offsetMs: 0, now: planted + DAY });
check('same input, same seed', a.seed === b.seed);

// formatAge smoke test
check('formatAge(0)', S.formatAge(0) === 'just planted', S.formatAge(0));
check('formatAge(3d)', S.formatAge(3 * DAY) === '3.0 days old', S.formatAge(3 * DAY));

console.log(failures ? `\n${failures} FAILED` : '\nall tests passed');
process.exit(failures ? 1 : 0);
