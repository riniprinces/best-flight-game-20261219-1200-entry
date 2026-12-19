[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/riniprinces/best-flight-game-20261219-1200-entry/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/riniprinces/best-flight-game-20261219-1200-entry/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

# Aurora Skimmer — Ring Runner

A complete 3D flight game in the browser, built from scratch with no
libraries, no network requests and no external assets. You pilot a crimson
prop plane over a golden-hour island — snow-capped peaks, a winding river,
patchwork fields, pine forest, a harbour town with a lighthouse, sailboats
and drifting clouds — threading glowing gates in order, snatching stars,
watching your fuel, and finishing with a northbound landing on the home
runway. Every pixel is drawn by a hand-rolled canvas 3D painter (camera
basis, perspective divide, painter's algorithm over a height-field island),
and every sound is synthesised with WebAudio.

![Menu over the island](screenshots/1-start.jpg)
![Banking over the harbour town toward the gold gate](screenshots/2-play.jpg)
![Threading a star gate below the snowy spine](screenshots/3-ring.jpg)
![Final approach to the home runway](screenshots/4-land.jpg)

## Features

- **Three courses** — Breeze (9 gates), Gale (13) and Tempest (17), with
  shrinking gates and tighter fuel.
- **Real instruments** — artificial horizon, altimeter, airspeed and heading
  dials, vertical-speed indicator, throttle/fuel gauges and warning lamps,
  plus a HUD with compass ribbon, speed/altitude tapes, pitch ladder,
  next-gate guide arrow and a circular island minimap.
- **Flight model** — bank-to-turn handling, throttle/energy management,
  boost, air brake, flaps, stall warning with nose drop, fuel burn, combo
  scoring, star gates, crash and landing judgement (sink rate, alignment,
  speed) with a landing bonus.
- **Two cameras** — chase view with a detailed polygon aircraft (spinning
  prop, deflecting ailerons/elevator, nav lights, boost flame, ground
  shadow) and a cockpit view behind the glareshield.
- **Synthesised audio** — propeller engine and wind that follow throttle
  and airspeed, gate/star chimes, stall warning, touchdown and crash.
- **Deterministic screenshot modes** — `?shot=start|play|ring|land&seed=1`
  freezes a staged pose; the screenshots above are real renders of the game.

## Controls

| Input | Action |
|---|---|
| `W` / `S` | Throttle up / down |
| `←` `→` or `A` / `D` | Roll (bank to turn) |
| `↑` / `↓` | Pitch nose up / down |
| Mouse hold + move | Steer toward the pointer |
| `Shift` (hold) | Boost |
| `Space` (hold) | Air brake |
| `F` | Flaps |
| `C` | Chase / cockpit camera |
| `P` · `M` · `R` · `H` | Pause · mute · restart · help |
| `1` / `2` / `3`, `Enter` | Choose course, take off |

## Run it

Serve the `game/` folder with any static server and open it in a desktop
browser (ES modules need http, not `file://`):

```sh
python3 -m http.server -d game
# then open http://localhost:8000
```

The entry hand-in program audits the game tree and screenshots, copies
`game/` and `screenshots/` to the output directory and writes
`dossier.json` (Node 22+, standard library only):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Source layout

- `game/src/world.js` — the island as pure functions: height field,
  coastline, peaks, river, ground colours, scenery, ring courses.
- `game/src/render.js` — the hand-rolled 3D painter: sky/sea, terrain mesh,
  runway, town, trees, boats, clouds, glowing rings, the aircraft.
- `game/src/hud.js` — HUD, instrument panel, minimap, menu/help/end screens.
- `game/src/audio.js` — WebAudio engine, wind and stingers.
- `game/src/main.js` — game state, flight model, input, screenshot staging.
- `main.ts` — entry audit + hand-in; `vendor/makefun-game.ts` — kit library.

MIT licensed — see `LICENSE`.

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
