# Apex Kart Run — build notes

## Bugs found while building, and how each was caught

1. **`Track.pointAt` did not return `along`.** Every kart's `progress` was built from
   `sample.along`, which was `undefined`, so `progress` became `NaN`. Nothing threw: `NaN`
   comparisons are silently false, so `rank()`'s sort returned an arbitrary order and the player
   sat pinned at place 1 for the whole race. Caught by the first CDP play-through, where
   `state().progress` came back as `null` in JSON and the place never moved off 1 across 24 samples.
   Fix: `pointAt` now wraps the distance and returns `along` from the sample table.

2. **Steering was inverted for the player, and only the player.** The step function is right that
   a positive `steer` turns the kart one way; the question is which way the *keys* mean. With screen
   y growing downward, a positive angle is a clockwise turn, so `left` must map to a negative
   steer. `Input.intent()` had `left - right`. Caught by the CDP play-through: the left key moved
   the angle from 2.312 to 0.694 (a clockwise, i.e. rightward, turn) and the right key then moved it
   to 1.977. The computer drivers were unaffected because `driver.js` passes an actual heading
   error, not a key. Fix: `right - left`.

3. **The camera clamp leaked the world edge.** `Camera.clampToWorld` was being handed CSS pixels
   while the canvas transform and `canvas.width` were in device pixels, and `snap()` did not clamp
   at all. At 1280x720 with zoom 0.95 the camera settled ~4 units outside the allowed band and a
   ~80 px black strip ran down the left edge of every screenshot. Caught twice: a vision pass on the
   first `1-start.png` reported the strip, and a pixel probe confirmed columns 0-79 were exactly the
   page background `(10,14,13)` while column 82 was grass. Fix: clamp in device pixels, and have
   `snap()` clamp too.

4. **The results board dragged the frame below the brief's luminance floor.** With a 0.72 dim and a
   0.85-alpha panel, `4-finish.jpg` measured a mean luminance of 24.9 and then 26.4 — under the
   brief's 30. Caught by measuring every screenshot's mean luminance rather than trusting the eye.
   Fix: dim at 0.22 and a 0.62 panel; the frame now measures 53.2.

5. **The staged finish staged the wrong race.** `stageFinish` ran the player round on the *player's*
   input, which in the staged frame is neutral, so the player never finished and the board showed
   `DNF` in the highlighted row while three rivals had times. Caught by reading the board text back
   with a vision pass. Fix: lend the player a driver for the staged race, then drop it.

6. **`rank()` had no tie-break.** Karts placed on the same grid row have byte-identical `progress`
   before the flag drops, so their order fell out of the array's incidental order and the player
   showed up at place 3 on the grid instead of 4. Caught by the independent Python reimplementation
   (below) disagreeing on grid-tied fields. Fix: tie-break on kart id in both `rank()` and the
   Python reference.

7. **The cross-check itself had two bugs, both caught by it failing.** The first run reported 602
   ranking mismatches, which turned out to be the Python script comparing rows positionally while
   the JS returns them in place order; comparing by kart id showed zero real disagreements. The same
   run reported "total laps counted 0", because the random walks were a two-dimensional random walk
   that never travelled far enough round the loop to cross the line. Fixes: compare by id, and make
   half the walks march along the track axis.

## Measured numbers

**Draw cost per frame**, 1280x720, headless Chrome with the SwiftShader software rasteriser
(`--disable-gpu --use-angle=swiftshader`), 120 timed frames of `drawWorld + drawActors + drawHud`
with a `getImageData` readback to force the work:

| metric | value |
|---|---|
| mean | 24.03 ms |
| median | 15.70 ms |
| p95 | 46.50 ms |
| max (first, warm-up) | 370.30 ms |

Live `requestAnimationFrame` deltas over 120 frames: **33.61 ms mean, 33.3 ms median, 66.6 ms p95**
i.e. ~30 fps under software rasterisation. This is the CPU rasteriser; on a real GPU the same
draw calls are a fraction of this.

**Race duration**: a full three-lap race over the real frame loop, player driving with a
look-ahead steer, finished in **30.2 s of race clock** (`clock` 30.2 at the results board) having
covered **19,413 units** of unwrapped progress. The player finished 3rd of 4.

**Cross-check**: `crosscheck.mjs` (the game's own modules) against `crosscheck.py` (an independent
reimplementation of the brief's lap rule from the control points up):

| check | count | mismatches |
|---|---|---|
| track length | 1 | 0 (both 6445.764, diff 0.000000) |
| `shortestDelta` random pairs | 500 | 0 |
| lap counting, kart-steps | 80,000 | 0 |
| lap counting, distinct walks | 200 | 0 |
| ranking, fields x karts | 200 x 4 = 800 | 0 |
| **total** | | **0** |

Laps counted across the walks: 33. The Python side recomputes the Catmull-Rom sampling, the
cumulative distances, the hinted nearest-sample search, the wrap rule, the lap increment and the
place order from the brief text; it shares no code with the game.

**Grid bookkeeping** (the bug the brief warns about): after `World` construction the four karts sit
at `progress` -201.21 / -86.02 / -86.02 / -201.21 with `lastAlong` 6244.56 / 6359.75 / 6359.75 /
6244.56 and `lastIndex` 465 / 472 / 472 / 465. One `trackLap` before the flag credits **0** laps
to each kart.

## Screenshot luminance (1280x720 PNG, measured on a 4-px stride sample)

| file | mean luminance | bytes |
|---|---|---|
| 1-start.jpg | 42.3 | 135,489 |
| 2-pack.jpg | 69.9 | 136,045 |
| 3-boost.jpg | 66.4 | 136,541 |
| 4-finish.jpg | 53.1 | 144,350 |

All four above the brief's floor of 30 and well under the 262,144-byte cap. The results board was
26.4 before fix 4 below; the lightened dim and panel take it to 53.1.
