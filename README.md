# 🪂 THERMAL THIEF — no engine: steal the lift, deliver before dusk

[![make.fun bounty](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/zeroxfive05/thermal-thief-flight-game/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/zeroxfive05/thermal-thief-flight-game/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200)

An engineless mail-glider flight game over the Saltglass Archipelago, built
for the [make.fun best-flight-game bounty](https://make.fun/bounty/best-flight-game-20261219-1200).

## The one twist

Your glider has **no engine**. Altitude is the only currency, and the only
income is rising air — but **every thermal you ride is drained dry by your
wings until the column collapses behind you**. Steal a thermal and it is
gone: the route you flew cannot be flown back. Dive to buy speed, climb
inside gold columns to steal altitude, shed ballast when the stall bites,
and land **seven letters on seven named islands before dusk** — Kestrel
Post, Saltglass Cay, Widow's Tooth, Ember Shoals, The Drowned Choir,
Galeheart Rock and Duskfall Anchorage.

## How a run flies

- **Energy flight model** — pitch trades altitude for speed and back; fly
  too slowly and the stall sink drags you toward the sea.
- **Thermal theft** — gold spiral columns show their remaining charge;
  hold a bank to circle inside one, ride it to zero and it collapses for +150, with a live variometer,
  lift readout and stealing gauge on the instrument panels.
- **Mail rings** — thread hoops for streak score; miss one and the streak
  dies.
- **9 storm gates** — walls of weather with one lit eye; thread it for
  +220 or take hull damage punching through cloud.
- **12 rig upgrades** — after every delivery pick 1 of 3 refits (Broadwing
  Spars, Slickskin Canvas, Storm Lantern, Thief's Compass, …), each one a
  real change to lift, sink, hull, ballast, handling or score.
- **Win / loss / restart** — deliver all 7 before the dusk clock empties;
  lose to the sea, a broken hull, or the dark. 7 achievements track the run.

## Play it

Open `game/index.html` in desktop Chrome — no build step, no network, no
external assets. **← →** bank, **↑** climb, **↓** dive, **Space** sheds
ballast; the mouse steers too, and **1–3** picks a refit. `?seed=<n>`
deals a deterministic sky; `?shot=cover|action|progress|victory` stages
the screenshot moments by really flying the engine with the house pilot.

## Layout

- `game/index.html` — stage, title / refit / end overlays and all styling.
- `game/src/thermal-thief-engine.js` — the pure simulation: energy flight
  model, thermal theft, rings, storm gates, upgrades, achievements and a
  house autopilot. Plain data, seeded, sweepable headless.
- `game/src/thermal-thief-render.js` — pseudo-3D canvas renderer (sunset
  archipelago, spiral thermals, storm walls, lighthouse beacons), dense
  instrument HUD, keyboard/mouse/touch input and the QA hook.
- `game/src/thermal-thief-audio.js` — local WebAudio synth: wind that
  follows airspeed, chimes, storm thuds. No audio files.
- `main.ts` + `vendor/makefun-game.ts` — the make.fun hand-in: copies
  `game/` and `screenshots/` to the output and builds the judge dossier.
- `screenshots/` — four renders of the real game; `1-cover` is the cover.

MIT licensed — see `LICENSE`.
