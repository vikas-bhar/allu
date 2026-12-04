/*!
 * Farmer's Life — pure state core (no DOM, no three.js).
 * ---------------------------------------------------------------------------
 * The farm stores only timestamps: when the farm was founded, when each plot
 * was planted, when the soil was last watered. Everything else — crop size,
 * ripeness, season, weather, the sun — is worked out from the clock:
 *
 *   virtualNow = founding + (now - founding) * speed + timeTravelOffset
 *   speed      = 1 normally, (2 days / 20 s) in #fast mode
 *   growth g   = (virtualNow - plantedAt) / crop.grownMs   → 0..1
 *   moisture   = decays since watering; rainy days top it back up
 *
 * The same model runs in the browser (main.js), in tests (tools/test.mjs)
 * and in the screenshot rig (tools/shoot.mjs).
 */

export const DAY = 86400000;
export const HOUR = 3600e3;
export const MIN = 60e3;

// Normal time: the base crop (potato) takes 2 days. #fast: 20 seconds.
export const GROWN_MS = 2 * DAY;
export const FAST_SEC = 20;
export const SPEED_FAST = GROWN_MS / (FAST_SEC * 1000); // 8640

export const DRY_MS = 1.5 * DAY;        // soil dries out after 1.5 days
export const FAST_DRY_SEC = 45;         // …45 seconds in #fast
export const RAIN_CHANCE = 0.25;        // one day in four rains
export const RAIN_BONUS = 0.35;         // a rainy day restores this much water
export const WILT_AT = 0.35;            // below this, crops look thirsty

export const CROPS = {
  potato: { name: 'Potato', emoji: '🥔', grownMs: 2 * DAY,   yield: 3 },
  wheat:  { name: 'Wheat',  emoji: '🌾', grownMs: 2.5 * DAY, yield: 2 },
  carrot: { name: 'Carrot', emoji: '🥕', grownMs: 1.5 * DAY, yield: 4 },
  corn:   { name: 'Corn',   emoji: '🌽', grownMs: 3 * DAY,   yield: 2 }
};

export const CROP_KEYS = Object.keys(CROPS);

export const SEASONS = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer',
                        'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];

export const SEASON_EMOJI = {
  winter: '❄️', spring: '🌸', summer: '☀️', autumn: '🍂'
};

/* ------------------------------- helpers ------------------------------- */

export function mulberry32(seed) {
  return function () {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
export function lerp(a, b, t) { return a + (b - a) * t; }
export function smooth(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }

export function dayIndex(ms) { return Math.floor(ms / DAY); }

export function rainDay(d) {
  return mulberry32((d ^ 0x5f3759df) | 0)() < RAIN_CHANCE;
}
export function cloudyDay(d) {
  return mulberry32((d ^ 0x2c1b3c6d) | 0)() < 0.4;
}

/* ------------------------------- the world ----------------------------- */

/**
 * computeWorld({ now, founding, fast, offsetMs }) — everything the scene
 * needs about TIME.
 *
 * Two clocks:
 *  - the GROWTH clock (virtualNow) races in #fast mode, so crops ripen in
 *    20 seconds and the soil dries out quickly;
 *  - the SKY clock (dayClock) stays on real local time (+ the time-travel
 *    offset), so #fast doesn't strobe day and night seven times in a row.
 * In normal mode the two are identical.
 */
export function computeWorld(opts) {
  const founding = opts.founding;
  const fast = !!opts.fast;
  const speed = fast ? SPEED_FAST : 1;
  const now = opts.now == null ? Date.now() : opts.now;
  const offsetMs = opts.offsetMs || 0;

  const realAge = Math.max(0, (now - founding) * speed);
  const age = Math.max(0, realAge + offsetMs);
  const virtualNow = founding + age;

  const dayClock = now + offsetMs;
  const vdate = new Date(dayClock);
  const month = vdate.getMonth();
  const season = SEASONS[month];
  const hourFrac = vdate.getHours() + vdate.getMinutes() / 60 + vdate.getSeconds() / 3600;
  const sunElev = Math.sin(Math.PI * (hourFrac - 6) / 12);
  const nightAmt = clamp((0.12 - sunElev) / 0.55, 0, 1);

  const dIdx = dayIndex(dayClock);

  return {
    founding, fast, speed, offsetMs, now,
    realAge, age, virtualNow, dayClock, vdate,
    day: Math.floor(age / DAY) + 1,
    season, month, hourFrac, sunElev, nightAmt,
    rainy: rainDay(dIdx),
    cloudy: cloudyDay(dIdx),
    dIdx
  };
}

/**
 * Map a real-world timestamp onto the active timeline (speed + time travel).
 * Everything user-generated — planting, watering — is stored as a plain
 * Date.now() so it survives mode switches; this puts it back on the farm's
 * clock before comparing.
 */
export function activeTs(realMs, world) {
  return world.founding + (realMs - world.founding) * world.speed;
}

/** Crop age on the active timeline, in ms (time travel shifts it too). */
export function cropAgeMs(plot, world) {
  if (!plot || !plot.plantedAt) return 0;
  return Math.max(0, world.virtualNow - activeTs(plot.plantedAt, world));
}

/** Growth of one plot: 0 (just planted) → 1 (ready to harvest). */
export function cropGrowth(plot, world) {
  if (!plot || !plot.crop) return { g: 0, ripe: false, ageMs: 0 };
  const crop = CROPS[plot.crop] || CROPS.potato;
  const ageMs = cropAgeMs(plot, world);
  const g = clamp(ageMs / crop.grownMs, 0, 1);
  return { g, ripe: g >= 1, ageMs };
}

/**
 * Soil moisture for the whole farm, 0..1.
 * Decays since `wateredAt` (virtual-time ms since… no: an epoch timestamp on
 * the active timeline). Recent rainy days add water back, but that bonus
 * decays too, so ancient rain can't water the farm forever.
 */
export function moistureAt(world, wateredAt, dryMs) {
  const dry = dryMs != null ? dryMs
    : (world.fast ? FAST_DRY_SEC * 1000 * world.speed : DRY_MS);
  const now = world.virtualNow;
  const watered = activeTs(wateredAt, world);
  const diff = Math.max(0, now - watered);
  let m = 1 - diff / dry;

  const windowMs = Math.min(dry * 2 + DAY, 60 * DAY);
  const from = Math.max(watered, now - windowMs);
  let d0 = dayIndex(from), d1 = dayIndex(now);
  if (d1 - d0 > 70) d0 = d1 - 70;
  for (let d = d0; d <= d1; d++) {
    if (!rainDay(d)) continue;
    const dayStart = d * DAY, dayEnd = dayStart + DAY;
    const elapsedFrac = clamp((now - dayStart) / DAY, 0, 1);
    const decayF = clamp(1 - Math.max(0, now - dayEnd) / dry, 0, 1);
    m += RAIN_BONUS * elapsedFrac * decayF;
  }
  return clamp(m, 0, 1);
}

export function wiltOf(moisture) {
  return clamp((WILT_AT - moisture) / WILT_AT, 0, 1);
}

/** Coarse visual stage for the crop meshes. */
export function cropStage(g) {
  if (g <= 0.001) return 0;      // seed
  if (g < 0.3) return 1;         // sprout
  if (g < 0.7) return 2;         // growing
  if (g < 1) return 3;           // nearly ready
  return 4;                      // ripe
}

export function stageName(g) {
  return ['a seed', 'sprouting', 'growing', 'nearly ripe', 'ripe!'][cropStage(g)];
}

export function formatDay(age) {
  return 'Day ' + (Math.floor(age / DAY) + 1);
}

export function weatherName(world) {
  if (world.rainy) return world.season === 'winter' ? 'snow' : 'rain';
  if (world.cloudy) return 'cloudy';
  return world.nightAmt > 0.5 ? 'clear night' : 'clear';
}

export function weatherEmoji(world) {
  if (world.rainy) return world.season === 'winter' ? '🌨️' : '🌧️';
  if (world.cloudy) return '⛅';
  return world.nightAmt > 0.5 ? '🌙' : '☀️';
}

/** A fresh plot record. */
export function newPlot(crop, plantedAt) {
  return { crop, plantedAt };
}

/** How many bushels a harvest of this crop gives. */
export function yieldOf(cropKey) {
  return (CROPS[cropKey] || CROPS.potato).yield;
}
