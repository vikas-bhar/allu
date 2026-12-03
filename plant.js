/*!
 * Sapling — a tree that grows while you're away.
 * ---------------------------------------------------------------------------
 * The whole tree is derived from ONE number: when you planted it (localStorage).
 *
 *   age        = (now - planted) * speed + offset      // offset = time-travel slider
 *   growth g   = age / 7 days, clamped to 1
 *   shape      = mulberry32(planted) — same branches forever
 *   season     = month of (planted + age)
 *   day/night  = hour  of (planted + age)
 *   rain       = seeded by the calendar day
 *   moisture   = decays over time since you last watered, rain tops it back up
 *
 * speed is 1 in normal time and (7 days / 20 seconds) in #fast mode, so a whole
 * life passes in 20 seconds for anyone reviewing the project.
 *
 * The file has two halves: a pure core (computeState + render) that runs anywhere
 * (Node, tests, screenshots), and a tiny browser UI at the bottom.
 */
(function (global) {
  'use strict';

  /* =============================== constants ============================== */

  var DAY = 86400000;
  var W = 960, H = 600;
  var GROWN_MS = 7 * DAY;          // real time to reach full size
  var FAST_SEC = 20;               // #fast: full life in 20 real seconds
  var LEVELS = 9;                  // branch recursion depth
  var LEAF_LEVEL = 3;              // first branch level that grows leaves
  var DRY_MS = 1.5 * DAY;          // normal: dry out 1.5 days after last water
  var FAST_DRY_SEC = 45;           // #fast: dry out 45 real seconds after last water
  var RAIN_CHANCE = 0.25;          // one calendar day in four rains
  var RAIN_BONUS = 0.35;           // a full rainy day restores this much water
  var WILT_AT = 0.35;              // below this moisture the tree wilts
  var GROUND_Y = 548;              // where the trunk meets the soil
  var TREE_X = W / 2;
  var TAU = Math.PI * 2;
  var SPEED_FAST = GROWN_MS / (FAST_SEC * 1000); // = 30240

  /* ================================= rng ================================= */

  // mulberry32 — tiny seeded RNG. Same seed, same numbers, forever.
  function mulberry32(seed) {
    return function () {
      seed = (seed + 0x6d2b79f5) | 0;
      var t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function clamp(x, a, b) { return x < a ? a : x > b ? b : x; }
  function lerp(a, b, t) { return a + (b - a) * t; }
  function smooth(x) { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); }

  function hex(c) {
    var s = c.replace('#', '');
    if (s.length === 3) s = s[0] + s[0] + s[1] + s[1] + s[2] + s[2];
    return [parseInt(s.slice(0, 2), 16), parseInt(s.slice(2, 4), 16), parseInt(s.slice(4, 6), 16)];
  }
  function mixc(a, b, t) {
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  }
  function rgba(c, a) {
    return 'rgba(' + Math.round(c[0]) + ',' + Math.round(c[1]) + ',' + Math.round(c[2]) + ',' + a + ')';
  }

  /* ============================== palettes =============================== */

  var SKY_STOPS = [
    { e: -1.00, c: [hex('#05081a'), hex('#0d1430'), hex('#1a2348')] },
    { e: -0.30, c: [hex('#242a58'), hex('#5c4a88'), hex('#dd8a5c')] },
    { e:  0.02, c: [hex('#3c4f90'), hex('#de8068'), hex('#ffd9a2')] },
    { e:  0.45, c: [hex('#4a9fe8'), hex('#8ecaf7'), hex('#dcefff')] },
    { e:  1.00, c: [hex('#3f92e0'), hex('#7fc0f5'), hex('#cfeaff')] }
  ];

  var HILL = {
    winter: [hex('#c8d6e2'), hex('#b7c9d8'), hex('#e9eef4')],
    spring: [hex('#63b04c'), hex('#74c256'), hex('#86cf5e')],
    summer: [hex('#4d9a41'), hex('#55a846'), hex('#5fb04c')],
    autumn: [hex('#a98343'), hex('#bb9249'), hex('#c9a24b')]
  };

  var LEAF = {
    spring: [hex('#7cc44f'), hex('#8fd15c'), hex('#6fb345')],
    summer: [hex('#3f9e4d'), hex('#4cae5a'), hex('#379044')],
    autumn: [hex('#e4762c'), hex('#d9a02b'), hex('#c1443a')],
    winter: []
  };

  var SEASON_MONTH = ['winter', 'winter', 'spring', 'spring', 'spring', 'summer',
                      'summer', 'summer', 'autumn', 'autumn', 'autumn', 'winter'];
  var SEASON_EMOJI = { winter: '\u2744\uFE0E', spring: '\uD83C\uDF38', summer: '\u2600\uFE0E', autumn: '\uD83C\uDF42' };

  var BARK     = hex('#5d4030');
  var BARK_WET = hex('#473125');
  var SNOW     = hex('#f4f8fb');
  var SOIL     = hex('#7a5a3a');
  var BLOSSOM  = hex('#ffd7e6');
  var WILT_BROWN = hex('#8a5a2b');

  /* =========================== weather helpers =========================== */

  function dayIndex(ms) { return Math.floor(ms / DAY); }

  // Does calendar day `d` rain? Seeded by the day itself — deterministic.
  function rainDay(d) { return mulberry32((d ^ 0x5f3759df) | 0)() < RAIN_CHANCE; }
  function cloudDay(d) { return mulberry32((d ^ 0x2c1b3c6d) | 0)() < 0.4; }

  // Moisture: 1 = soaked, 0 = dust. Decays since last water; each recent rainy
  // day tops it back up (but that bonus decays too, so old rain can't water forever).
  // `age`/`wateredAge` are ms since planting; rain is read from real calendar days
  // (epoch) so the bar always matches the weather you can see falling.
  function moistureAt(planted, age, wateredAge, dryMs) {
    var now = planted + age;                       // epoch ms on the active timeline
    var wateredAt = planted + wateredAge;
    var diff = Math.max(0, age - wateredAge);
    var m = 1 - diff / dryMs;

    var windowMs = Math.min(dryMs * 2 + DAY, 60 * DAY);
    var from = Math.max(wateredAt, now - windowMs);
    var d0 = dayIndex(from), d1 = dayIndex(now);
    if (d1 - d0 > 70) d0 = d1 - 70;
    for (var d = d0; d <= d1; d++) {
      if (!rainDay(d)) continue;
      var dayStart = d * DAY, dayEnd = dayStart + DAY;
      var elapsedFrac = clamp((now - dayStart) / DAY, 0, 1);
      var decayF = clamp(1 - Math.max(0, now - dayEnd) / dryMs, 0, 1);
      m += RAIN_BONUS * elapsedFrac * decayF;
    }
    return clamp(m, 0, 1);
  }

  /* ============================ state machine ============================ */

  /**
   * computeState({ planted, wateredAge, fast, offsetMs, now }) -> state
   * Pure: no DOM, no localStorage, no Date.now() unless `now` is omitted.
   */
  function computeState(opts) {
    var planted = opts.planted;
    var fast = !!opts.fast;
    var speed = fast ? SPEED_FAST : 1;
    var now = opts.now == null ? Date.now() : opts.now;
    var offsetMs = opts.offsetMs || 0;

    var realAge = (now - planted) * speed;
    if (!(realAge >= 0)) realAge = 0;
    var age = realAge + offsetMs;
    if (!(age >= 0)) age = 0;

    var virtualNow = planted + age;
    var g = clamp(age / GROWN_MS, 0, 1);

    var wateredAge = typeof opts.wateredAge === 'number' && opts.wateredAge >= 0
      ? opts.wateredAge : 0;
    var dryMs = fast ? FAST_DRY_SEC * 1000 * speed : DRY_MS;
    var moisture = moistureAt(planted, age, wateredAge, dryMs);
    var wilt = clamp((WILT_AT - moisture) / WILT_AT, 0, 1);

    var vdate = new Date(virtualNow);
    var month = vdate.getMonth();
    var season = SEASON_MONTH[month];
    var hourFrac = vdate.getHours() + vdate.getMinutes() / 60 + vdate.getSeconds() / 3600;
    var sunElev = Math.sin(Math.PI * (hourFrac - 6) / 12);
    var nightAmt = clamp((0.12 - sunElev) / 0.55, 0, 1);

    var dIdx = dayIndex(virtualNow);
    var rainy = rainDay(dIdx);
    var cloudy = cloudDay(dIdx);

    var leafAmount = smooth((g - 0.30) / 0.30) * (season === 'winter' ? 0 : 1);
    var leafDrop = clamp((0.25 - moisture) / 0.25, 0, 1) * 0.45;

    return {
      planted: planted,
      wateredAge: wateredAge,
      fast: fast,
      speed: speed,
      offsetMs: offsetMs,
      age: age,
      realAge: realAge,
      g: g,
      virtualNow: virtualNow,
      virtualDate: vdate,
      plantedDate: new Date(planted),
      moisture: moisture,
      wilt: wilt,
      season: season,
      month: month,
      hourFrac: hourFrac,
      sunElev: sunElev,
      nightAmt: nightAmt,
      rainy: rainy,
      cloudy: cloudy,
      leafAmount: leafAmount,
      leafDrop: leafDrop,
      wet: rainy,
      seed: (planted ^ (planted >>> 17)) >>> 0
    };
  }

  function formatAge(age) {
    if (age < 60000) return 'just planted';
    if (age < DAY) {
      var m = Math.floor(age / 60000);
      return m < 60 ? m + ' min old' : Math.floor(age / 3600000) + ' h old';
    }
    var d = age / DAY;
    if (d < 10) return d.toFixed(1) + ' days old';
    return Math.floor(d) + ' days old';
  }

  function stageName(g) {
    if (g <= 0.001) return 'a seed';
    if (g < 0.15) return 'sprouting';
    if (g < 0.45) return 'a sapling';
    if (g < 0.8) return 'growing';
    if (g < 1) return 'nearly grown';
    return 'fully grown';
  }

  /* ================================ render =============================== */

  function skyAt(e) {
    var stops = SKY_STOPS;
    if (e <= stops[0].e) return stops[0].c;
    for (var i = 0; i < stops.length - 1; i++) {
      if (e <= stops[i + 1].e) {
        var t = (e - stops[i].e) / (stops[i + 1].e - stops[i].e);
        return [
          mixc(stops[i].c[0], stops[i + 1].c[0], t),
          mixc(stops[i].c[1], stops[i + 1].c[1], t),
          mixc(stops[i].c[2], stops[i + 1].c[2], t)
        ];
      }
    }
    return stops[stops.length - 1].c;
  }

  function drawSky(ctx, s) {
    var cols = skyAt(s.sunElev);
    if (s.rainy) {
      var over = [148, 158, 175];
      cols = [mixc(cols[0], over, 0.55), mixc(cols[1], over, 0.5), mixc(cols[2], over, 0.4)];
    }
    var grad = ctx.createLinearGradient(0, 0, 0, 470);
    grad.addColorStop(0, rgba(cols[0], 1));
    grad.addColorStop(0.55, rgba(cols[1], 1));
    grad.addColorStop(1, rgba(cols[2], 1));
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, H);
    return cols;
  }

  function drawStars(ctx, s) {
    var a = clamp((0.08 - s.sunElev) / 0.45, 0, 1);
    if (a <= 0) return;
    var rand = mulberry32(0xc0ffee);
    for (var i = 0; i < 130; i++) {
      var x = rand() * W, y = rand() * H * 0.66, r = 0.6 + rand() * 1.5, ph = rand() * TAU;
      var tw = 0.6 + 0.4 * Math.sin(s.virtualNow * 0.0022 + ph * 7);
      ctx.fillStyle = 'rgba(240,244,255,' + Math.min(1, a * tw * 1.15).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(x, y, r, 0, TAU);
      ctx.fill();
    }
  }

  // Sun & moon are drawn as separate passes: the sun goes BEHIND the hills
  // (right after the clouds), the moon and stars shine through after the
  // night overlay so they stay crisp.
  function drawSun(ctx, s) {
    var hf = s.hourFrac;
    if (hf > 4.8 && hf < 19.2) {
      var t = clamp((hf - 6) / 12, -0.1, 1.1);
      var sx = 70 + (W - 140) * clamp(t, 0, 1);
      var sy = 430 - Math.sin(Math.PI * clamp(t, 0, 1)) * 340;
      var vis = smooth(clamp(Math.min(hf - 4.8, 19.2 - hf) / 1.2, 0, 1));
      var glow = ctx.createRadialGradient(sx, sy, 4, sx, sy, 95);
      glow.addColorStop(0, 'rgba(255,226,140,' + (0.55 * vis).toFixed(3) + ')');
      glow.addColorStop(1, 'rgba(255,226,140,0)');
      ctx.fillStyle = glow;
      ctx.fillRect(sx - 100, sy - 100, 200, 200);
      ctx.fillStyle = 'rgba(255,241,196,' + vis.toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(sx, sy, 24, 0, TAU);
      ctx.fill();
    }
  }

  function drawMoon(ctx, s, skyCols) {
    var hf = s.hourFrac;
    // Moon: opposite hours, with a crude phase
    var moonUp = hf >= 17.8 || hf <= 6.2;
    if (moonUp) {
      var mt = (((hf + 12) % 24) - 6) / 12;
      var mx = 70 + (W - 140) * clamp(mt, 0, 1);
      var my = 430 - Math.sin(Math.PI * clamp(mt, 0, 1)) * 340;
      // progress across the night (0 = moonrise, 1 = moonset), fade at both ends
      var np = hf >= 17.8 ? (hf - 17.8) / 12.4 : (hf + 24 - 17.8) / 12.4;
      var mvis = smooth(clamp(Math.min(np, 1 - np) * 6, 0, 1));
      if (mvis > 0) {
        var mg = ctx.createRadialGradient(mx, my, 3, mx, my, 70);
        mg.addColorStop(0, 'rgba(230,238,255,' + (0.34 * mvis).toFixed(3) + ')');
        mg.addColorStop(1, 'rgba(230,238,255,0)');
        ctx.fillStyle = mg;
        ctx.fillRect(mx - 75, my - 75, 150, 150);

        ctx.save();
        ctx.beginPath();
        ctx.arc(mx, my, 18, 0, TAU);
        ctx.clip();
        ctx.fillStyle = 'rgba(247,243,223,' + mvis.toFixed(3) + ')';
        ctx.fillRect(mx - 18, my - 18, 36, 36);
        // phase shadow
        var dayOfYear = Math.floor((s.virtualNow - new Date(s.virtualDate.getFullYear(), 0, 0).getTime()) / DAY);
        var phase = (dayOfYear / 29.53) % 1;
        ctx.fillStyle = rgba(skyCols[0], 0.96 * mvis);
        ctx.beginPath();
        ctx.arc(mx + Math.cos(phase * TAU) * 19.5, my, 17.4, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
    }
  }

  function drawClouds(ctx, s) {
    var count = s.rainy ? 7 : 4;
    var base = s.rainy ? [172, 180, 196] : [255, 255, 255];
    for (var i = 0; i < count; i++) {
      var rand = mulberry32(1000 + i * 7919);
      var x0 = rand() * (W + 300), y0 = 55 + rand() * 135, sc = 0.65 + rand() * 0.85, sp = 0.0009 + rand() * 0.0008;
      var x = ((x0 + s.virtualNow * sp) % (W + 340)) - 170;
      var y = y0 + Math.sin(s.virtualNow * 0.00007 + i) * 5;
      ctx.fillStyle = rgba(base, s.rainy ? 0.88 : 0.8);
      ctx.beginPath();
      ctx.ellipse(x, y, 52 * sc, 17 * sc, 0, 0, TAU);
      ctx.ellipse(x - 34 * sc, y + 5 * sc, 30 * sc, 13 * sc, 0, 0, TAU);
      ctx.ellipse(x + 36 * sc, y + 6 * sc, 32 * sc, 13 * sc, 0, 0, TAU);
      ctx.ellipse(x - 8 * sc, y - 12 * sc, 30 * sc, 18 * sc, 0, 0, TAU);
      ctx.ellipse(x + 18 * sc, y - 8 * sc, 24 * sc, 15 * sc, 0, 0, TAU);
      ctx.fill();
    }
  }

  function drawHills(ctx, s) {
    var cols = HILL[s.season];

    ctx.fillStyle = rgba(cols[0], 1);
    ctx.beginPath();
    ctx.moveTo(0, 452);
    ctx.quadraticCurveTo(160, 398, 340, 430);
    ctx.quadraticCurveTo(520, 462, 700, 418);
    ctx.quadraticCurveTo(840, 388, 960, 424);
    ctx.lineTo(W, H); ctx.lineTo(0, H);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = rgba(cols[1], 1);
    ctx.beginPath();
    ctx.moveTo(0, 486);
    ctx.quadraticCurveTo(210, 448, 430, 476);
    ctx.quadraticCurveTo(660, 502, 960, 464);
    ctx.lineTo(W, H); ctx.lineTo(0, H);
    ctx.closePath(); ctx.fill();

    ctx.fillStyle = rgba(cols[2], 1);
    ctx.beginPath();
    ctx.moveTo(0, 516);
    ctx.quadraticCurveTo(240, 498, 520, 514);
    ctx.quadraticCurveTo(760, 528, 960, 506);
    ctx.lineTo(W, H); ctx.lineTo(0, H);
    ctx.closePath(); ctx.fill();
  }

  function drawGroundDetails(ctx, s) {
    var vt = s.virtualNow;
    var winter = s.season === 'winter';

    // soil mound under the tree — a raised heap of earth, not a hole
    var dirt = mixc(hex('#a07a52'), SNOW, winter ? 0.4 : 0);
    var dirtTop = mixc(hex('#c09465'), SNOW, winter ? 0.45 : 0);
    ctx.fillStyle = rgba(dirt, 1);
    ctx.beginPath();
    ctx.ellipse(TREE_X, GROUND_Y + 6, 74, 15, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = rgba(dirtTop, 0.85);
    ctx.beginPath();
    ctx.ellipse(TREE_X, GROUND_Y + 3, 58, 10, 0, 0, TAU);
    ctx.fill();
    ctx.fillStyle = 'rgba(40,26,16,0.38)';
    ctx.beginPath();
    ctx.ellipse(TREE_X, GROUND_Y + 14, 62, 6, 0, 0, TAU);
    ctx.fill();

    // grounding shadow
    var shA = 0.16 * (1 - s.nightAmt * 0.6);
    ctx.fillStyle = 'rgba(8,10,20,' + shA.toFixed(3) + ')';
    ctx.beginPath();
    ctx.ellipse(TREE_X, GROUND_Y + 12, 20 + 46 * s.g, 7 + 8 * s.g, 0, 0, TAU);
    ctx.fill();

    // stones
    var stones = [[392, 566, 11], [612, 578, 13], [536, 594, 8]];
    for (var i = 0; i < stones.length; i++) {
      var st = stones[i];
      ctx.fillStyle = rgba(mixc([130, 134, 143], SNOW, winter ? 0.55 : 0), 1);
      ctx.beginPath();
      ctx.ellipse(st[0], st[1], st[2], st[2] * 0.62, -0.2, 0, TAU);
      ctx.fill();
    }

    // grass tufts
    var gCol = mixc(HILL[s.season][2], winter ? [220, 230, 238] : [90, 140, 60], winter ? 0.4 : 0.25);
    var wind = (0.5 + s.wilt * 1.2) * (s.rainy ? 1.4 : 1);
    var rand = mulberry32(4242);
    ctx.strokeStyle = rgba(gCol, 0.95);
    ctx.lineCap = 'round';
    for (var b = 0; b < 52; b++) {
      var gx = rand() * W;
      var gy = 518 + rand() * 76;
      var len = 7 + rand() * 11;
      var ph = rand() * TAU;
      var lean = (rand() - 0.5) * 6;
      var sway = Math.sin(vt * 0.0012 + ph) * 2.2 * wind;
      ctx.lineWidth = 1.4 + rand() * 0.9;
      ctx.beginPath();
      ctx.moveTo(gx, gy);
      ctx.quadraticCurveTo(gx + lean * 0.4 + sway * 0.4, gy - len * 0.6, gx + lean + sway, gy - len);
      ctx.stroke();
    }

    // season dressing on the ground
    if (s.season === 'spring') {
      var fl = mulberry32(777);
      var cols = [hex('#ffd1e8'), hex('#fff3b0'), hex('#ffe08a'), hex('#f7a8c4')];
      for (var f = 0; f < 18; f++) {
        var fx = fl() * W, fy = 524 + fl() * 66;
        ctx.fillStyle = rgba(cols[Math.floor(fl() * 4)], 0.95);
        ctx.beginPath();
        ctx.arc(fx, fy, 2.4, 0, TAU);
        ctx.arc(fx + 3, fy + 1, 2.2, 0, TAU);
        ctx.arc(fx - 2.5, fy + 1.5, 2.2, 0, TAU);
        ctx.fill();
      }
    } else if (s.season === 'autumn') {
      var fl2 = mulberry32(778);
      for (var l = 0; l < 16; l++) {
        var lx = fl2() * W, ly = 524 + fl2() * 68;
        ctx.fillStyle = rgba(LEAF.autumn[Math.floor(fl2() * 3)], 0.9);
        ctx.beginPath();
        ctx.ellipse(lx, ly, 5, 2.6, fl2() * TAU, 0, TAU);
        ctx.fill();
      }
    }
  }

  function leafColor(s, r) {
    var c = LEAF[s.season][Math.floor(r * 3) % 3];
    if (s.wilt > 0) c = mixc(c, WILT_BROWN, s.wilt * 0.85);
    return c;
  }

  function drawLeafCluster(ctx, s, x, y, seed, n, sc) {
    for (var i = 0; i < n; i++) {
      var q = ((seed * 9973 + i * 7919) % 1000) / 1000;
      var ang = seed * TAU + i * (TAU / n) + q * 0.8;
      var r = 4.5 + q * 7;
      var lx = x + Math.cos(ang) * r;
      var ly = y + Math.sin(ang) * r + s.wilt * (5 + i);
      var rot = ang * 0.65 + s.wilt * 1.15;
      var c = leafColor(s, (seed + i * 0.13) % 1);
      c = mixc(c, [255, 255, 255], q * 0.16);
      ctx.fillStyle = rgba(c, 1);
      ctx.beginPath();
      ctx.ellipse(lx, ly, 6.6 * sc, 3.7 * sc, rot, 0, TAU);
      ctx.fill();
    }
    // spring blossoms
    if (s.season === 'spring' && seed < 0.6) {
      ctx.fillStyle = rgba(BLOSSOM, 0.98);
      ctx.beginPath();
      ctx.arc(x + 3, y - 2, 3.4 * sc, 0, TAU);
      ctx.arc(x - 3.4, y + 2, 3.0 * sc, 0, TAU);
      ctx.arc(x + 1, y + 4.4, 2.7 * sc, 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,246,250,0.9)';
      ctx.beginPath();
      ctx.arc(x, y + 1, 1.5 * sc, 0, TAU);
      ctx.fill();
    }
  }

  // One branch: draws itself, then starts two smaller ones.
  // Every node consumes exactly five random numbers — even nodes that are
  // still too small to see — so the plant never jumps around as it grows.
  function branch(ctx, s, x, y, angle, len, level, rand, wind) {
    var turnL = 0.12 + rand() * 0.28;
    var turnR = 0.12 + rand() * 0.28;
    var curve = (rand() - 0.5) * 0.55;
    var leafSeed = rand();
    var phase = rand() * TAU;

    var size = clamp(s.g * (LEVELS + 1.5) - level, 0, 1);
    var sway = wind * (0.35 + 0.65 * (level / LEVELS)) *
               Math.sin(s.virtualNow * 0.0011 + phase + level * 0.6);
    var a = angle + sway;
    var sag = s.wilt * len * size * 0.34 * (0.35 + level / LEVELS);
    var endX = x + Math.cos(a) * len * size;
    var endY = y + Math.sin(a) * len * size + sag;

    if (size > 0.01) {
      var lw = Math.max(1, Math.pow(LEVELS - level, 1.28) * 0.62);
      ctx.lineCap = 'round';
      ctx.strokeStyle = rgba(s.wet ? BARK_WET : BARK, 1);
      ctx.lineWidth = lw;
      ctx.beginPath();
      ctx.moveTo(x, y);
      if (Math.abs(curve) > 0.02) {
        var mx = (x + endX) / 2, my = (y + endY) / 2;
        var dx = endX - x, dy = endY - y;
        ctx.quadraticCurveTo(mx - dy * curve, my + dx * curve, endX, endY);
      } else {
        ctx.lineTo(endX, endY);
      }
      ctx.stroke();

      // snow resting on upward branches in winter
      if (s.season === 'winter' && !s.rainy && endY < y - 3) {
        ctx.strokeStyle = rgba(SNOW, 0.92);
        ctx.lineWidth = Math.max(1, lw * 0.55);
        ctx.beginPath();
        ctx.moveTo(x, y - lw * 0.34);
        if (Math.abs(curve) > 0.02) {
          var mx2 = (x + endX) / 2, my2 = (y + endY) / 2 - lw * 0.34;
          var dx2 = endX - x, dy2 = endY - y;
          ctx.quadraticCurveTo(mx2 - dy2 * curve, my2 + dx2 * curve, endX, endY - lw * 0.34);
        } else {
          ctx.lineTo(endX, endY - lw * 0.34);
        }
        ctx.stroke();
      }
    }

    // leaves / snow tips
    if (level >= LEAF_LEVEL && size >= 1) {
      if (s.season === 'winter') {
        ctx.fillStyle = rgba(SNOW, 0.9);
        ctx.beginPath();
        ctx.arc(endX, endY - 1.5, 2.4, 0, TAU);
        ctx.fill();
      } else if (s.leafAmount > 0.02 && leafSeed < 0.78 && leafSeed >= s.leafDrop) {
        var n = 3 + Math.floor(((seed01(leafSeed, 3)) * 3));
        var sc = (0.72 + leafSeed * 0.5) * (0.55 + 0.45 * Math.min(1, s.moisture * 1.5)) *
                 (0.6 + 0.4 * s.leafAmount);
        drawLeafCluster(ctx, s, endX, endY, leafSeed, n, sc);
      }
    }

    if (level + 1 < LEVELS) {
      branch(ctx, s, endX, endY, a - turnL, len * 0.73, level + 1, rand, wind);
      branch(ctx, s, endX, endY, a + turnR, len * 0.73, level + 1, rand, wind);
    }
  }

  function seed01(a, b) { return ((a * 9973 + b * 7919) % 1000) / 1000; }

  function drawTree(ctx, s) {
    // seed / sprout before the real tree takes over
    if (s.g < 0.12) {
      var k = s.g / 0.12;
      // the seed itself, half-buried in the mound
      var seedA = 1 - smooth(s.g / 0.07);
      if (seedA > 0.01) {
        ctx.save();
        ctx.globalAlpha = seedA;
        ctx.fillStyle = '#4e3520';
        ctx.beginPath();
        ctx.ellipse(TREE_X, GROUND_Y - 1, 7, 4.4, -0.35, 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(214,178,132,0.7)';
        ctx.beginPath();
        ctx.ellipse(TREE_X - 2, GROUND_Y - 2.5, 2.6, 1.4, -0.35, 0, TAU);
        ctx.fill();
        ctx.restore();
      }
      ctx.save();
      ctx.globalAlpha = 1 - k * 0.75;
      ctx.strokeStyle = rgba(hex('#5f9e46'), 1);
      ctx.lineWidth = 2.4;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(TREE_X, GROUND_Y + 1);
      ctx.quadraticCurveTo(TREE_X + 1, GROUND_Y - 10 * k, TREE_X, GROUND_Y - 26 * k);
      ctx.stroke();
      ctx.fillStyle = rgba(hex('#6fb345'), 1);
      ctx.beginPath();
      ctx.ellipse(TREE_X - 5 * k, GROUND_Y - 26 * k, 5.5 * k, 3 * k, -0.5, 0, TAU);
      ctx.ellipse(TREE_X + 5 * k, GROUND_Y - 27 * k, 5.5 * k, 3 * k, 0.5, 0, TAU);
      ctx.fill();
      ctx.restore();
    }

    var wind = (0.03 + 0.055 * s.wilt + (s.rainy ? 0.03 : 0)) *
               (s.nightAmt > 0.5 ? 0.65 : 1);
    var rand = mulberry32(s.seed);

    // root flare
    if (s.g > 0.02) {
      ctx.fillStyle = rgba(s.wet ? BARK_WET : BARK, 1);
      ctx.beginPath();
      ctx.ellipse(TREE_X, GROUND_Y + 1, 11 + 4 * s.g, 6, 0, 0, TAU);
      ctx.fill();
    }

    branch(ctx, s, TREE_X, GROUND_Y, -Math.PI / 2, 140, 0, rand, wind);
  }

  function drawFalling(ctx, s) {
    var vt = s.virtualNow;
    var kind = null, count = 0;
    if (s.season === 'autumn') { kind = 'leaf'; count = 15; }
    else if (s.season === 'spring') { kind = 'petal'; count = 11; }
    else if (s.season === 'winter' && !s.rainy) { kind = 'snow'; count = 55; }
    if (!kind) return;

    var rand = mulberry32(55500 + s.month);
    for (var i = 0; i < count; i++) {
      var x0 = 80 + rand() * (W - 160);
      var speed = kind === 'snow' ? 0.000035 : kind === 'petal' ? 0.00006 : 0.00008;
      var ph = rand() * 1000;
      var t = (vt * speed + ph) % 1;
      var y = 30 + t * (H - 40);
      var drift = Math.sin(t * 9 + ph) * (kind === 'snow' ? 46 : 30);
      var x = x0 + drift + t * 26;
      var alpha = Math.min(1, t * 6) * Math.min(1, (1 - t) * 6);
      if (kind === 'snow') {
        ctx.fillStyle = 'rgba(244,248,251,' + (alpha * 0.9).toFixed(3) + ')';
        ctx.beginPath();
        ctx.arc(x, y, 1.4 + (i % 3) * 0.8, 0, TAU);
        ctx.fill();
      } else if (kind === 'leaf') {
        ctx.fillStyle = rgba(LEAF.autumn[i % 3], alpha * 0.95);
        ctx.beginPath();
        ctx.ellipse(x, y, 5.4, 3, t * 12 + i, 0, TAU);
        ctx.fill();
      } else {
        ctx.fillStyle = rgba(i % 2 ? BLOSSOM : hex('#fff0f5'), alpha * 0.95);
        ctx.beginPath();
        ctx.ellipse(x, y, 3.6, 2.2, t * 9 + i, 0, TAU);
        ctx.fill();
      }
    }
  }

  function drawRain(ctx, s) {
    if (!s.rainy) return;
    var vt = s.virtualNow;
    var rand = mulberry32(90210);
    ctx.strokeStyle = 'rgba(174,206,236,0.5)';
    ctx.lineWidth = 1.3;
    ctx.lineCap = 'round';
    for (var i = 0; i < 80; i++) {
      var sx = rand() * (W + 120) - 60;
      var spd = 0.45 + rand() * 0.3;
      var ph = rand() * H;
      var y = ((ph + vt * spd) % (H + 60)) - 30;
      var x = sx - y * 0.16;
      if (x < -40) x += W + 80;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x - 2.5, y + 13);
      ctx.stroke();
    }
  }

  function drawFireflies(ctx, s) {
    if (s.season !== 'summer' || s.nightAmt < 0.35) return;
    var rand = mulberry32(31337);
    for (var i = 0; i < 10; i++) {
      var bx = 140 + rand() * (W - 280);
      var by = 360 + rand() * 170;
      var ph = rand() * TAU;
      var x = bx + Math.sin(s.virtualNow * 0.0006 + ph) * 26;
      var y = by + Math.cos(s.virtualNow * 0.0008 + ph * 2) * 14;
      var glow = Math.max(0, Math.sin(s.virtualNow * 0.0021 + ph * 3));
      var a = glow * glow * s.nightAmt;
      if (a < 0.03) continue;
      var gr = ctx.createRadialGradient(x, y, 0, x, y, 9);
      gr.addColorStop(0, 'rgba(217,255,122,' + a.toFixed(3) + ')');
      gr.addColorStop(1, 'rgba(217,255,122,0)');
      ctx.fillStyle = gr;
      ctx.fillRect(x - 10, y - 10, 20, 20);
      ctx.fillStyle = 'rgba(240,255,200,' + Math.min(1, a * 1.4).toFixed(3) + ')';
      ctx.beginPath();
      ctx.arc(x, y, 1.7, 0, TAU);
      ctx.fill();
    }
  }

  function drawWaterAnim(ctx, s, frame) {
    if (!frame || !frame.waterStart) return;
    var p = (frame.t - frame.waterStart) / 1100;
    if (p < 0 || p > 1) return;
    var rand = mulberry32(24680);
    for (var i = 0; i < 30; i++) {
      var tt = p * 1.5 - (i / 30) * 0.5;
      if (tt <= 0 || tt >= 1) continue;
      var x = TREE_X + (rand() - 0.5) * 440;
      var y = -24 + tt * tt * (GROUND_Y + 60);
      var a = (1 - p) * 0.85;
      ctx.fillStyle = 'rgba(143,208,255,' + a.toFixed(3) + ')';
      ctx.beginPath();
      ctx.ellipse(x, y, 2.6, 4.4, 0.1, 0, TAU);
      ctx.fill();
    }
  }

  /**
   * render(ctx, state, frame) — draws the whole scene onto a 960x600 context.
   * frame = { t: ms clock for twinkle/animation, waterStart: ms or 0 }
   */
  function render(ctx, s, frame) {
    frame = frame || { t: s.virtualNow, waterStart: 0 };

    var skyCols = drawSky(ctx, s);
    drawSun(ctx, s);            // behind the hills, like a real sunrise
    drawClouds(ctx, s);
    drawHills(ctx, s);
    drawGroundDetails(ctx, s);
    drawTree(ctx, s);
    drawFalling(ctx, s);

    // night falls over the land…
    if (s.nightAmt > 0.01) {
      ctx.fillStyle = 'rgba(10,16,48,' + (s.nightAmt * 0.52).toFixed(3) + ')';
      ctx.fillRect(0, 0, W, H);
    }
    // …a whisper of seasonal colour…
    var tint = { spring: '255,220,235', summer: '120,200,255', autumn: '255,170,80', winter: '205,228,255' }[s.season];
    ctx.fillStyle = 'rgba(' + tint + ',0.045)';
    ctx.fillRect(0, 0, W, H);

    // …then the sky objects shine through
    drawStars(ctx, s);
    drawMoon(ctx, s, skyCols);
    drawRain(ctx, s);
    drawFireflies(ctx, s);
    drawWaterAnim(ctx, s, frame);

    // vignette
    var vg = ctx.createRadialGradient(W / 2, H * 0.48, 260, W / 2, H * 0.5, 620);
    vg.addColorStop(0, 'rgba(3,5,12,0)');
    vg.addColorStop(1, 'rgba(3,5,12,0.3)');
    ctx.fillStyle = vg;
    ctx.fillRect(0, 0, W, H);
  }

  /* ============================== browser UI ============================= */

  var LS_PLANTED = 'planted';
  var LS_WATERED = 'watered';

  function isFast() {
    return typeof location !== 'undefined' && location.hash.indexOf('#fast') === 0;
  }

  function loadPlant() {
    var fast = isFast();
    var speed = fast ? SPEED_FAST : 1;
    var planted = Number(localStorage.getItem(LS_PLANTED));
    if (!planted || planted < 0 || planted > Date.now() + 60000) {
      planted = Date.now();
      try { localStorage.setItem(LS_PLANTED, String(planted)); } catch (e) {}
    }
    var watered = null;
    try { watered = JSON.parse(localStorage.getItem(LS_WATERED) || 'null'); } catch (e) {}
    var mode = fast ? 'fast' : 'normal';
    if (!watered || typeof watered.age !== 'number' || watered.mode !== mode) {
      // fresh in this timeline (or first visit): the seed is already damp
      watered = { age: Math.max(0, (Date.now() - planted) * speed), mode: mode };
    }
    return { planted: planted, watered: watered };
  }

  function initUI() {
    var canvas = document.getElementById('plant');
    if (!canvas || !canvas.getContext) return;
    var ctx = canvas.getContext('2d');
    var dpr = 1;

    function fit() {
      var next = Math.min(2, global.devicePixelRatio || 1);
      var w = Math.round(W * next), h = Math.round(H * next);
      // Reassigning canvas.width clears it — screenshots resize the viewport,
      // which fires this handler, so only touch the canvas when it must change.
      if (dpr === next && canvas.width === w && canvas.height === h) return;
      dpr = next;
      canvas.width = w;
      canvas.height = h;
    }
    fit();
    global.addEventListener('resize', fit);

    var el = {
      age: document.getElementById('ageLabel'),
      planted: document.getElementById('plantedLabel'),
      world: document.getElementById('worldLabel'),
      mode: document.getElementById('modeLabel'),
      moistFill: document.getElementById('moistFill'),
      moistLabel: document.getElementById('moistLabel'),
      moistPill: document.getElementById('moistPill'),
      stage: document.getElementById('stageLabel'),
      water: document.getElementById('water'),
      time: document.getElementById('time'),
      scrub: document.getElementById('scrubLabel'),
      now: document.getElementById('now'),
      reset: document.getElementById('reset'),
      toast: document.getElementById('toast')
    };

    var plant = loadPlant();
    var offsetDays = 0;
    var waterStart = 0;

    function stateAt(now) {
      return computeState({
        planted: plant.planted,
        wateredAge: plant.watered.age,
        fast: isFast(),
        offsetMs: offsetDays * DAY,
        now: now
      });
    }

    /* ---- controls ---- */
    el.water.addEventListener('click', function () {
      var st = stateAt();
      var mode = st.fast ? 'fast' : 'normal';
      plant.watered = { age: st.age, mode: mode };
      try { localStorage.setItem(LS_WATERED, JSON.stringify(plant.watered)); } catch (e) {}
      waterStart = Date.now();
    });

    el.time.addEventListener('input', function () {
      offsetDays = Number(el.time.value);
    });
    el.now.addEventListener('click', function () {
      offsetDays = 0;
      el.time.value = '0';
    });
    el.reset.addEventListener('click', function () {
      if (!global.confirm('Forget this tree and plant a fresh seed?')) return;
      try {
        localStorage.removeItem(LS_PLANTED);
        localStorage.removeItem(LS_WATERED);
      } catch (e) {}
      location.reload();
    });
    global.addEventListener('hashchange', function () { location.reload(); });

    /* ---- first-visit toast ---- */
    try {
      if (Date.now() - plant.planted < 8000 && !sessionStorage.getItem('sapling.toast')) {
        sessionStorage.setItem('sapling.toast', '1');
        el.toast.textContent = isFast()
          ? '\u26A1 Fast mode \u2014 a full life in about 20 seconds. Watch it grow, then try the slider.'
          : '\uD83C\uDF31 Seed planted. It grows for 7 days \u2014 add #fast to the URL to watch it all now.';
        setTimeout(function () { el.toast.classList.add('show'); }, 400);
        setTimeout(function () { el.toast.classList.remove('show'); }, 7500);
      }
    } catch (e) {}

    /* ---- HUD ---- */
    var last = {};
    function set(key, node, text) {
      if (last[key] !== text) { last[key] = text; node.textContent = text; }
    }

    function updateHUD(st) {
      set('age', el.age, formatAge(st.age));
      set('planted', el.planted, 'planted ' + st.plantedDate.toLocaleDateString(undefined, {
        day: 'numeric', month: 'short', year: 'numeric'
      }));

      var weather = st.rainy ? '\uD83C\uDF27\uFE0E rain' :
                    st.cloudy ? '\u26C5 cloudy' :
                    st.nightAmt > 0.5 ? '\uD83C\uDF19 clear' : '\u2600\uFE0E clear';
      set('world', el.world, SEASON_EMOJI[st.season] + ' ' + st.season + ' \u00B7 ' + weather);

      set('mode', el.mode, st.fast ? '\u26A1 fast mode \u00B7 \u00D7' + Math.round(st.speed) : '\uD83D\uDD50 real time');

      var pct = Math.round(st.moisture * 100);
      var fill = pct + '%';
      if (last.fill !== fill) {
        last.fill = fill;
        el.moistFill.style.width = fill;
        var dry = st.moisture < WILT_AT;
        el.moistPill.classList.toggle('dry', dry);
      }
      set('moist', el.moistLabel, pct + '%' + (st.moisture < WILT_AT ? ' \u00B7 dry!' : ''));

      var day = Math.floor(st.age / DAY);
      set('stage', el.stage, stageName(st.g) + (st.age >= DAY ? ' \u00B7 day ' + day : ''));

      var waterText, waterDry;
      if (st.moisture >= 0.98) { waterText = '\uD83D\uDCA7 Already soaked'; waterDry = false; }
      else if (st.moisture < WILT_AT) { waterText = '\uD83E\uDE78 Thirsty \u2014 water me!'; waterDry = true; }
      else { waterText = '\uD83D\uDCA7 Water it'; waterDry = false; }
      if (last.water !== waterText) {
        last.water = waterText;
        el.water.textContent = waterText;
      }
      if (last.waterDry !== waterDry) {
        last.waterDry = waterDry;
        el.water.classList.toggle('thirsty', waterDry);
      }

      var od = Math.round(offsetDays);
      var scrub = od === 0 ? 'today' : od < 0 ? od + ' days ago' : '+' + od + ' days';
      set('scrub', el.scrub, scrub);
      if (String(od) !== el.time.value && document.activeElement !== el.time) {
        el.time.value = String(od);
      }
    }

    /* ---- public hooks (used by tools/shoot.mjs and the console) ---- */
    api.ui = {
      seekTo: function (ms) {
        var fast = isFast();
        var speed = fast ? SPEED_FAST : 1;
        var base = plant.planted + (Date.now() - plant.planted) * speed;
        offsetDays = clamp((ms - base) / DAY, -365, 400);
        el.time.value = String(Math.round(offsetDays));
      },
      setOffsetDays: function (d) {
        offsetDays = clamp(d, -365, 400);
        el.time.value = String(Math.round(offsetDays));
      },
      water: function () { el.water.click(); },
      state: function () { return stateAt(); },
      // testing hook: swap the planted/watered pair without a page reload
      setPlant: function (plantedMs, wateredAgeMs) {
        plant = {
          planted: plantedMs,
          watered: { age: wateredAgeMs, mode: isFast() ? 'fast' : 'normal' }
        };
      },
      reseed: function () {
        try {
          localStorage.removeItem(LS_PLANTED);
          localStorage.removeItem(LS_WATERED);
        } catch (e) {}
        location.reload();
      }
    };

    var running = true;
    function frame() {
      if (!running) return;
      var st = stateAt();
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      render(ctx, st, { t: Date.now(), waterStart: waterStart });
      updateHUD(st);
      requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);

    // Used by tools/shoot.mjs: freeze the scene so a screenshot can capture
    // a settled frame instead of racing the animation loop.
    api.ui.pause = function () { running = false; };
    api.ui.resume = function () {
      if (running) return;
      running = true;
      requestAnimationFrame(frame);
    };
  }

  /* ================================= export ============================== */

  var api = {
    computeState: computeState,
    render: render,
    formatAge: formatAge,
    stageName: stageName,
    mulberry32: mulberry32,
    moistureAt: moistureAt,
    constants: {
      DAY: DAY, W: W, H: H, GROWN_MS: GROWN_MS, FAST_SEC: FAST_SEC,
      SPEED_FAST: SPEED_FAST, DRY_MS: DRY_MS, WILT_AT: WILT_AT,
      LEVELS: LEVELS, RAIN_CHANCE: RAIN_CHANCE
    },
    ui: null
  };

  global.Sapling = api;

  if (typeof document !== 'undefined' && document.getElementById) {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', initUI);
    } else {
      initUI();
    }
  }
})(typeof globalThis !== 'undefined' ? globalThis : this);
