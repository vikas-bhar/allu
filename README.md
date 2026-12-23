# Farmer's Life 🚜

A small 3D farming game that runs in the browser. You have twelve plots where
you can plant potatoes, wheat, carrots and corn. Crops keep growing while the
page is closed.

**Play it:** [allu-rd4b-psi.vercel.app](https://allu-rd4b-psi.vercel.app)

![A summer morning on the farm, with ripe crops and the farmer](screenshots/hero.png)

## How to play

1. Pick a crop from the bar at the bottom (or press `1` to `4`).
2. Click or tap an empty plot to plant it.
3. Click a growing crop to water it, or press **Water all**.
4. When a crop sparkles, click it to harvest.

Drag to look around and scroll or pinch to zoom. **New farm** erases your save.

| Crop   | Time to ripen |
| ------ | ------------- |
| Carrot | 1.5 days      |
| Potato | 2 days        |
| Wheat  | 2.5 days      |
| Corn   | 3 days        |

**Don't want to wait?** Add `#fast` to the end of the address. A potato then
ripens in 20 seconds. Fast mode uses the same save as normal mode, so it also
speeds up crops you have already planted.

![A carrot field at three stages of growth](screenshots/stages.png)

## How it works

The game saves timestamps in your browser's `localStorage`, such as when each
crop was planted and watered. Growth is calculated from the current time, which
is why the farm carries on after a reload.

The season and time of day follow your device's clock. Watering changes how the
soil and crops look, but not how fast they grow or how much you harvest.

![The farm on a snowy winter night](screenshots/winter-night.png)

## Run it yourself

Download the repository and open `index.html`. No install is needed.

To change the code, you need Node.js:

```bash
npm install
npm run build   # rebuilds bundle.js
npm test        # tests the growth and weather logic
```

Two tests currently assume the UTC time zone. In other time zones, run
`TZ=UTC npm test`.

| File           | What it does                          |
| -------------- | ------------------------------------- |
| `index.html`   | The page and on-screen controls       |
| `main.js`      | The 3D scene and clicking             |
| `farm-core.js` | Growth, soil, weather and time        |
| `bundle.js`    | The built file that the page loads    |
| `vendor/`      | Copy of the three.js camera controls and library files |
| `tools/`       | Tests and screenshot scripts          |

## How AI was used

i wrote most of the code in this project by using ai , using a chat assistant. My part was
the idea, the design and some of the code, also to review and suggest important changes .

and reviewed by me and suggest changes that are good for project 

