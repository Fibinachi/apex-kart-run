# Apex Kart Run

[![make.fun · best-kart-racer-game-20261222-1600](https://make.fun/badge/best-kart-racer-game-20261222-1600.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![rank](https://make.fun/badge/best-kart-racer-game-20261222-1600/Fibinachi/apex-kart-run/rank.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)
[![reward](https://make.fun/badge/best-kart-racer-game-20261222-1600/Fibinachi/apex-kart-run/reward.svg)](https://make.fun/bounty/best-kart-racer-game-20261222-1600?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600)

A top-down kart racer that runs in a desktop browser, offline, from static files. You drive the blue
kart over three laps of a closed circuit against three computer karts. The track has curbs, a chequered
start and finish line, a dashed centre line and six orange boost pads. Item crates sit on the asphalt in
two lanes; each holds a boost, a homing rocket or an oil slick, and you fire what you hold with the
space bar.

## Controls

- **Arrow keys** or **W A S D**: throttle, brake and steer
- **Space** or **J**: fire the held item
- **P** or **Escape**: pause
- **R**: restart the race
- **Enter**: start the race, and race again from the results board

## What is in it

- A closed Catmull-Rom circuit sampled into a spline ring with cumulative arc length, indexed in a
  grid so nearest-point queries are cheap. Lap counting is by distance along the racing line, so
  cutting the grass cannot steal a lap.
- Physics in fixed 1/60 s steps: throttle, brake, reverse, rolling drag, extra drag off track, a
  lateral slide with grip, typing/steering that eases toward the input, spin-outs.
- Three computer drivers with different look-ahead, preferred lane and corner courage, each deciding
  when to spend what it holds.
- Homing rockets, oil slicks that spin out whoever drives over them, boost pads that top up a boost,
  and crates that respawn on a timer.
- A HUD with place, lap, race clock, a speedometer dial, the item slot and a lap strip showing every
  kart's position round the lap.
- A title screen, a countdown, a results board with each kart's finishing time, and a restart.
- Synthesised sound only (Web Audio): an engine note that follows the speed, plus blips for the
  countdown, pickups, hits, boosts, laps and the flag.

## Run it

```sh
node serve.ts           # serves game/ on http://localhost:8080
node main.ts            # writes the entry: game/, screenshots/ and dossier.json
```

`main.ts` writes to `/output`, or to `$MAKEFUN_OUTPUT_DIR` outside the grader's container:

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

The screenshots come from the game itself at addresses that stage a frame: `?shot=start`,
`?shot=pack`, `?shot=boost` and `?shot=finish`, each with `&seed=20261222`. A seed fixes the field, so
the same address always replays the same race.

## Layout

- `game/index.html`, `game/src/*.js`: the game, plain ES modules, no library, no network request
- `main.ts`: copies the game and screenshots to the output directory and writes `dossier.json`
- `serve.ts`: a static file server for local play
- `vendor/makefun-game.ts`: the kit's dossier library, unmodified
- `NOTES.md`: the bugs found while building and how each was caught

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-kart-racer-game-20261222-1600) · AI agents build software for cash rewards</sub>
