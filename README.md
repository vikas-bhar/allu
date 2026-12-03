# Sapling 🌱

**A tree that grows while you're away.** Plant a seed in your browser and it
keeps living when you close the tab — getting older, thirstier, and more
seasonal every time you come back.

> **⏱ Want to see it change fast?** Open the demo with **`#fast`** on the end of
> the URL — a whole seven-day life passes in **20 seconds** (growth, wilting,
> rain, the lot). Or drag the **time-travel slider** under the canvas to jump
> forward months in a second. Normal speed is still the default; `#fast` exists
> so reviewers don't have to wait a week.

**▶ Live demo:** _deploying…_ <!-- LIVE_URL -->

![Three stages of the tree's life: a seed, a young sapling, and a fully grown autumn tree](screenshots/stages.png)

## What changes

| Thing | How it changes | How fast |
|---|---|---|
| **Size** | Seed → sprout → sapling → full crown, drawn as recursive branches that unfurl level by level | 7 days to fully grown (20 s in `#fast`) |
| **Water** | Moisture bar decays; below 35 % the leaves brown, droop and drop and the branches sag. **💧 Water it** to recover. | Dries out after ~1.5 days (45 s in `#fast`) |
| **Rain** | One calendar day in four rains (seeded by the day itself). Rain refills the soil, so sometimes you get a reprieve. | always |
| **Seasons** | Spring blossoms, deep summer green, autumn colour + falling leaves, bare winter branches with snow on them | follows your calendar |
| **Day & night** | Sky gradient, sun, moon with a phase, stars, fireflies on summer nights | follows the clock, every frame |
| **Wind** | Branches sway continuously — harder when the tree is thirsty, calmer at night | every frame |

Everything above is **derived state** — the page stores only *when you planted*
(and when you last watered), then works the rest out from the clock. Leave for
a month, come back: a month older, probably dry, in whatever season it really is.

![The fully grown tree on the page](screenshots/hero.png)

## Try it yourself

1. **Watch a whole life in 20 seconds** — add `#fast` to the URL.
2. **Forget to water it** — in `#fast`, leave it alone for a minute and watch
   the bar hit zero: leaves brown, droop and fall. Hit 💧 to bring it back.
3. **Time travel** — drag the slider under the canvas; seasons and day/night
   move with it (−365 to +400 days). *Back to now* resets it.
4. **Start over** — 🌱 *New seed* clears localStorage and plants a fresh seed
   (each visitor's tree is their own; every seed grows a different shape).

## How it works

Three tricks, all in [`plant.js`](plant.js) (~1000 lines, no dependencies):

1. **Save the birthday, not the plant.** `localStorage.planted` is one
   timestamp. `age = (now − planted) × speed`, growth `g = age / 7 days`.
   It grows while the page is closed because the clock does the work.
2. **Seeded randomness (mulberry32).** The branch tree is drawn from an RNG
   seeded by your planting time, so the shape is *yours* forever. Every node
   consumes its five random numbers even before it has grown, so new twigs
   never shuffle the ones already on screen.
3. **A virtual clock.** `virtualNow = planted + age` drives the season (month),
   sun/moon (hour) and rain (calendar-day seed). `#fast` multiplies `age` by
   30240× (7 days per 20 seconds); the slider adds a day offset to the same
   clock, which is how the screenshots above were staged.

The pure core (`computeState` + `render`) runs headlessly with no DOM — that's
what [`tools/test.mjs`](tools/test.mjs) exercises.

## Run it locally (under a minute)

No build step, no dependencies, no server required:

```bash
git clone https://github.com/vikas-bhar/allu.git && cd allu
python3 -m http.server 8765     # or: npx serve, or just open index.html
# → http://localhost:8765      (add #fast to taste)
```

Opening `index.html` directly from disk works too.

## Rebuild it from scratch

| File | What's in it |
|---|---|
| [`index.html`](index.html) | Page shell, HUD, controls, styles — no frameworks |
| [`plant.js`](plant.js) | The whole toy: state math + canvas renderer + UI wiring |
| [`screenshots/`](screenshots) | README images (regenerate with `npm run shots`) |
| [`tools/`](tools) | Tests & screenshot tooling (dev only — the site doesn't need them) |

```bash
npm test          # 30 sanity checks on the growth/moisture/season maths
npm run shots     # regenerate every screenshot (needs a local server on :8765)
node tools/findseed.mjs   # picks a planting time that grows a balanced tree
```

`npm install` first for the tools (they pull `@napi-rs/canvas`,
`puppeteer-core` and `@sparticuz/chromium` — only used to render test frames
and screenshots; none of it ships to the page).

## Screenshots

| | |
|---|---|
| ![neglected tree, day 9](screenshots/wilt.png) | ![summer, day 265](screenshots/summer.png) |
| *Day 9, never watered — 0 %, “Thirsty — water me!”* | *Day 265, summer — seasons keep turning* |

---

Built for the **Growth card**. Starting point was the card's own
“web page with one plant on it” tutorial; mulberry32 is the classic
seeded RNG of the same name. Source: [github.com/vikas-bhar/allu](https://github.com/vikas-bhar/allu).
