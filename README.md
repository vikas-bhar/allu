# Farmer's Life 🚜

A clean **3D overview of a farmer's life**: plant potatoes, wheat, carrots and
corn in twelve plots, water them before the soil dries, harvest for bushels —
while the seasons and the day/night sky turn with your real clock. Close the
tab, come back tomorrow: the farm kept going.

![The farm on a summer morning: ripe crops sparkle, the farmer harvests a carrot, bushels in the barn](screenshots/hero.png)

## What changes · how fast · how to speed it up

- **What changes:** every plot grows through five visible stages
  (seed → sprout → growing → nearly ripe → ripe, ripe crops sparkle).
  Soil moisture decays and re-waters itself when a seeded rainstorm passes;
  neglected crops wilt and brown. Harvests add to the bushel counter. Seasons,
  weather, sun, moon and stars are all derived from the clock. State is just
  timestamps in `localStorage` (`farm.v1`), so everything survives a reload and
  keeps aging while you're away.
- **How fast:** Potato **2 days** · Wheat **2.5 days** · Carrot **1.5 days** ·
  Corn **3 days**. Soil dries out **1.5 days** after watering.
- **Speed it up:** open the page with **`#fast`** (e.g. `/index.html#fast`) —
  the same engine runs at ×8640, so a full growth cycle takes **20 seconds**
  and the soil dries in 45 s. The badge in the corner tells you which clock
  you're on.

**▶ Try it in under 2 minutes:**

1. **Download** [farmers-life.zip](https://github.com/vikas-bhar/allu/raw/main/dist/farmers-life.zip)
   → unzip → **double-click `index.html`**. That's it — the farm runs
   offline straight from disk (the whole app is one committed `bundle.js`;
   no server, no install).
2. *…or play live:* _publishing…_ `<!-- LIVE_URL -->` — GitHub Pages is one
   click away in *Settings → Pages → Deploy from branch `main`, root*.

Then: click an empty plot to plant, click a ripe plot to harvest, press
**Water** for the whole farm, drag to orbit, scroll to zoom. Add `#fast` to
the URL and plant something: ripe in twenty seconds.

![Three growth stages of a carrot field: sprouted, growing, nearly ripe](screenshots/stages.png)

![The same farm on a snowy winter night: house windows glow, snow falls, ripe crops still sparkle](screenshots/winter-night.png)

## How it works

All time math lives in one pure module, `farm-core.js` — no DOM, no three.js:

```js
virtualNow = founding + (now − founding) × speed + timeTravelOffset
//          speed = 1 normally, 8640 in #fast  (2 days per 20 s)

growth  g = clamp((virtualNow − plantedAt) / crop.grownMs, 0, 1)   // 0…1
moisture  = 1 − ageSinceWatering / dryMs  + bonuses from seeded rain days
```

`main.js` is only presentation: it asks `farm-core.js` "what time is it, how
wet is plot 3, is the corn ripe?" and draws the answer with a vendored
three.js (r187, sources in `vendor/` — no CDN). `bundle.js` is
`main.js + farm-core.js + three.js` in one classic script (esbuild), which is
why the page also runs from a plain `file://` double-click. The same model
runs in `tools/test.mjs` (64 assertions), in `tools/shoot.mjs` (the
screenshot rig), and in the browser — that's why the screenshots can seek to
a summer morning or a winter night without cheating.

Weather and cloudiness come from `mulberry32(dayIndex)` — deterministic
per-day seeds, so every visitor sees the same rain on the same date, and the
tests can assert it.

## Controls

| Action | How |
| --- | --- |
| Plant | pick a crop in the dock (or keys `1`–`4`), click an empty plot |
| Water one plot / all | click a growing plot / press **Water** |
| Harvest | click a ripe (sparkling) plot |
| Look around | drag to orbit, scroll to pinch-zoom |
| Start over | **New farm** (wipes `localStorage`) |

## Run it locally

Fastest: **double-click `index.html`** (everything is in the committed
`bundle.js`). Or serve it:

```bash
python3 -m http.server 8765
# then open http://localhost:8765/  and  http://localhost:8765/#fast
```

## Tests & screenshots

```bash
npm install        # dev deps only (esbuild + headless Chromium for shots)
npm test           # 64 assertions on the growth/weather engine
npm run build      # rebuild bundle.js from main.js + farm-core.js + three
npm run shots      # build + regenerate screenshots/ (server on :8765)
npm run smoke      # build + quick "does the scene boot" check (http or file://)
```

`npm run shots` scans forward for a clear morning in each season, seeds a
farm, seeks the clock and captures with a real headless Chromium. Tip: drop a
`NotoColorEmoji.ttf` into your `FONTCONFIG_PATH/fonts` so the HUD emoji show
up in the shots (they already show in real browsers).

## Repository layout

```
index.html      page shell + HUD (loads bundle.js)
bundle.js       committed one-file build — what actually runs (npm run build)
farm-core.js    pure time/growth/weather engine (tested)
main.js         three.js scene, farmer, interaction, render loop
vendor/three/   vendored three.js r187 sources (module build + OrbitControls)
tools/          test.mjs · shoot.mjs · smoke.mjs
screenshots/    README images (regenerate with npm run shots)
```

## Deploying

The site is fully static — any host works (GitHub Pages: *Settings → Pages →
deploy from branch `main`, root*). Once a URL exists, paste it above where it
says `<!-- LIVE_URL -->`.
