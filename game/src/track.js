// The circuit: 16 control points through a uniform Catmull-Rom spline, sampled once at start-up.
// Everything downstream (nearest-point queries, laps, boost pads, crates) reads these samples, so
// the sampling is the single source of truth for the shape of the road.

import {
  CONTROL_POINTS,
  SAMPLE_COUNT,
  SPLINE_TENSION,
  HALF_WIDTH,
  SHOULDER,
  GRID_CELL,
  GRID_REACH,
  HINT_WINDOW,
  PAD_COUNT,
  PAD_FIRST,
  PAD_STEP,
  PAD_LENGTH,
  PAD_WIDTH,
  CRATE_PLACES,
  CRATE_FIRST,
  CRATE_STEP,
  CRATE_LANE,
  CRATE_RADIUS,
  WORLD_WIDTH,
  WORLD_HEIGHT,
} from './config.js';

/** The uniform Catmull-Rom basis at t in [0,1) between p1 and p2, 0.5-weighted. */
function catmullRom(p0, p1, p2, p3, t) {
  const t2 = t * t;
  const t3 = t2 * t;
  const w = SPLINE_TENSION;
  const x =
    w *
    (2 * p1[0] +
      (-p0[0] + p2[0]) * t +
      (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
      (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3);
  const y =
    w *
    (2 * p1[1] +
      (-p0[1] + p2[1]) * t +
      (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
      (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3);
  return [x, y];
}

/** Wraps an index or a distance into [0, n). */
export function wrap(n, value) {
  const m = value % n;
  return m < 0 ? m + n : m;
}

/** The shortest signed distance from a to b on a loop of length total. */
export function shortestDelta(from, to, total) {
  let d = (to - from) % total;
  if (d > total / 2) d -= total;
  if (d < -total / 2) d += total;
  return d;
}

/**
 * A circuit: the samples, the loop length, the lookup grid and the fixed furniture on the road.
 * Built once; the game never mutates it.
 */
export class Track {
  constructor() {
    const points = CONTROL_POINTS;
    const n = points.length;
    const per = Math.floor(SAMPLE_COUNT / n);
    const count = per * n;

    // --- positions, one equal share of the samples per span between control points
    const pos = new Float64Array(count * 2);
    let w = 0;
    for (let i = 0; i < n; i++) {
      const p0 = points[wrap(n, i - 1)];
      const p1 = points[i];
      const p2 = points[wrap(n, i + 1)];
      const p3 = points[wrap(n, i + 2)];
      for (let k = 0; k < per; k++) {
        const [x, y] = catmullRom(p0, p1, p2, p3, k / per);
        pos[w++] = x;
        pos[w++] = y;
      }
    }

    this.count = count;
    this.pos = pos;

    // --- cumulative distance along the loop, closing back on the first sample
    const along = new Float64Array(count + 1);
    for (let i = 1; i < count; i++) {
      const dx = pos[i * 2] - pos[(i - 1) * 2];
      const dy = pos[i * 2 + 1] - pos[(i - 1) * 2 + 1];
      along[i] = along[i - 1] + Math.hypot(dx, dy);
    }
    const closeDx = pos[0] - pos[(count - 1) * 2];
    const closeDy = pos[1] - pos[(count - 1) * 2 + 1];
    this.length = along[count - 1] + Math.hypot(closeDx, closeDy);
    this.along = along;

    // --- tangent and left normal per sample, from the neighbours so it follows the curve
    const tx = new Float64Array(count);
    const ty = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      const a = wrap(count, i - 1);
      const b = wrap(count, i + 1);
      let dx = pos[b * 2] - pos[a * 2];
      let dy = pos[b * 2 + 1] - pos[a * 2 + 1];
      const len = Math.hypot(dx, dy) || 1;
      tx[i] = dx / len;
      ty[i] = dy / len;
    }
    this.tx = tx;
    this.ty = ty;
    // A quarter turn so that lateral is positive to the left on screen (y grows down).
    this.nx = new Float64Array(count);
    this.ny = new Float64Array(count);
    for (let i = 0; i < count; i++) {
      this.nx[i] = ty[i];
      this.ny[i] = -tx[i];
    }

    this.halfWidth = HALF_WIDTH;
    this.shoulder = SHOULDER;
    this.outerWidth = HALF_WIDTH + SHOULDER;

    this.buildGrid();
    this.buildPads();
    this.buildCrates();
  }

  // -------------------------------------------------------------- lookup grid

  /**
   * A uniform grid over the world; each cell lists the samples within GRID_REACH of the cell's
   * square. The circuit passes close to itself twice, so an unhinted query that only looked at the
   * nearest sample could snap across the gap; the grid keeps every candidate in play.
   */
  buildGrid() {
    this.cols = Math.ceil(WORLD_WIDTH / GRID_CELL);
    this.rows = Math.ceil(WORLD_HEIGHT / GRID_CELL);
    const cells = new Array(this.cols * this.rows);
    for (let c = 0; c < cells.length; c++) cells[c] = [];

    const reach = GRID_REACH;
    for (let r = 0; r < this.rows; r++) {
      for (let c = 0; c < this.cols; c++) {
        const cx = c * GRID_CELL + GRID_CELL / 2;
        const cy = r * GRID_CELL + GRID_CELL / 2;
        const list = cells[r * this.cols + c];
        for (let i = 0; i < this.count; i++) {
          const dx = this.pos[i * 2] - cx;
          const dy = this.pos[i * 2 + 1] - cy;
          // Distance from the sample to the cell square, not just its centre.
          const ox = Math.max(0, Math.abs(dx) - GRID_CELL / 2);
          const oy = Math.max(0, Math.abs(dy) - GRID_CELL / 2);
          if (Math.hypot(ox, oy) <= reach) list.push(i);
        }
      }
    }
    this.cells = cells;
  }

  // -------------------------------------------------------------- furniture

  /** Six plates on the racing line, each with its own tangent and normal. */
  buildPads() {
    this.pads = [];
    for (let i = 0; i < PAD_COUNT; i++) {
      const along = ((PAD_FIRST + i * PAD_STEP) % 1) * this.length;
      const index = this.indexAt(along);
      this.pads.push({
        index,
        x: this.pos[index * 2],
        y: this.pos[index * 2 + 1],
        tx: this.tx[index],
        ty: this.ty[index],
        nx: this.nx[index],
        ny: this.ny[index],
        along,
        length: PAD_LENGTH,
        width: PAD_WIDTH,
        lit: false,
      });
    }
  }

  /** Twenty crates: ten places along the lap, two lanes each. */
  buildCrates() {
    this.crates = [];
    for (let i = 0; i < CRATE_PLACES; i++) {
      const along = ((CRATE_FIRST + i * CRATE_STEP) % 1) * this.length;
      const index = this.indexAt(along);
      const bx = this.pos[index * 2];
      const by = this.pos[index * 2 + 1];
      const off = CRATE_LANE * HALF_WIDTH;
      for (const sign of [1, -1]) {
        this.crates.push({
          x: bx + this.nx[index] * off * sign,
          y: by + this.ny[index] * off * sign,
          index,
          along,
          radius: CRATE_RADIUS,
          active: true,
          respawn: 0,
          spin: 0,
        });
      }
    }
  }

  // -------------------------------------------------------------- queries

  /** The sample index nearest to a distance along the loop. */
  indexAt(along) {
    const d = wrap(this.length, along);
    let lo = 0;
    let hi = this.count - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (this.along[mid] < d) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  /** The point on the centre line at a distance along the loop. */
  pointAt(along, out = { x: 0, y: 0, tx: 0, ty: 0, nx: 0, ny: 0, index: 0, along: 0 }) {
    const wrapped = wrap(this.length, along);
    const i = this.indexAt(wrapped);
    out.x = this.pos[i * 2];
    out.y = this.pos[i * 2 + 1];
    out.tx = this.tx[i];
    out.ty = this.ty[i];
    out.nx = this.nx[i];
    out.ny = this.ny[i];
    out.index = i;
    out.along = this.along[i];
    return out;
  }

  /**
   * The nearest sample to (x, y).
   *
   * With a hint (the last sample the caller was near) the search only walks a window either side
   * of it, which wraps round the loop: a kart moves a few units a step, so the right stretch is
   * always behind the previous answer. Without a hint it asks the grid, and if the grid has nothing
   * near enough (a point well off the world's road) it scans every sample.
   *
   * Returns { index, dist, lateral, along }: the sample, the distance to it, the signed offset
   * from the centre line (positive to the left) and the distance along the loop.
   */
  nearest(x, y, hint = -1) {
    let best = -1;
    let bestD2 = Infinity;

    if (hint >= 0) {
      const h = wrap(this.count, hint);
      for (let k = -HINT_WINDOW; k <= HINT_WINDOW; k++) {
        const i = wrap(this.count, h + k);
        const dx = this.pos[i * 2] - x;
        const dy = this.pos[i * 2 + 1] - y;
        const d2 = dx * dx + dy * dy;
        if (d2 < bestD2) {
          bestD2 = d2;
          best = i;
        }
      }
    } else {
      const c = Math.max(0, Math.min(this.cols - 1, Math.floor(x / GRID_CELL)));
      const r = Math.max(0, Math.min(this.rows - 1, Math.floor(y / GRID_CELL)));
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const cc = c + dc;
          const rr = r + dr;
          if (cc < 0 || rr < 0 || cc >= this.cols || rr >= this.rows) continue;
          const list = this.cells[rr * this.cols + cc];
          for (let k = 0; k < list.length; k++) {
            const i = list[k];
            const dx = this.pos[i * 2] - x;
            const dy = this.pos[i * 2 + 1] - y;
            const d2 = dx * dx + dy * dy;
            if (d2 < bestD2) {
              bestD2 = d2;
              best = i;
            }
          }
        }
      }
      if (best < 0 || bestD2 > GRID_REACH * GRID_REACH) {
        for (let i = 0; i < this.count; i++) {
          const dx = this.pos[i * 2] - x;
          const dy = this.pos[i * 2 + 1] - y;
          const d2 = dx * dx + dy * dy;
          if (d2 < bestD2) {
            bestD2 = d2;
            best = i;
          }
        }
      }
    }

    if (best < 0) best = 0;
    const bx = this.pos[best * 2];
    const by = this.pos[best * 2 + 1];
    const lateral = (x - bx) * this.nx[best] + (y - by) * this.ny[best];
    return {
      index: best,
      dist: Math.sqrt((x - bx) * (x - bx) + (y - by) * (y - by)),
      lateral,
      along: this.along[best],
    };
  }

  /** True when (x, y) sits inside a boost pad's plate. */
  padAt(x, y) {
    let found = null;
    for (const pad of this.pads) {
      const dx = x - pad.x;
      const dy = y - pad.y;
      const along = dx * pad.tx + dy * pad.ty;
      const across = dx * pad.nx + dy * pad.ny;
      if (Math.abs(along) <= pad.length / 2 && Math.abs(across) <= pad.width / 2) {
        found = pad;
        break;
      }
    }
    return found;
  }
}
