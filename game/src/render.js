// All the painting. The circuit is baked once into an offscreen canvas at world size, and each frame
// blits that through the camera, then draws the moving things in a fixed order and finally the HUD
// in screen space.

import {
  WORLD_WIDTH,
  WORLD_HEIGHT,
  HALF_WIDTH,
  SHOULDER,
  CURB_LENGTH,
  CURB_RED,
  CURB_WHITE,
  KART_RADIUS,
  MAX_SPEED,
  CAMERA_ZOOM,
  CAMERA_EASE,
  CAMERA_LEAD_MAX,
  CAMERA_LEAD_SPEED,
  KART_COLORS,
  PLAYER_COLOR_INDEX,
  PAD_LENGTH,
  PAD_WIDTH,
  SLICK_RADIUS,
} from './config.js';

const CURB_WIDTH = 14;

/** A rounded rectangle path. */
function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, Math.abs(w) / 2, Math.abs(h) / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

/** Brightness of the road surface, so the turf reads as turf and not a flat fill. */
function grassWash(ctx, w, h) {
  const base = ctx.createLinearGradient(0, 0, w, h);
  base.addColorStop(0, '#2f5a33');
  base.addColorStop(0.5, '#356338');
  base.addColorStop(1, '#2b5230');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);

  // Broad diagonal bands, alternating lightness.
  ctx.save();
  ctx.globalAlpha = 0.16;
  const band = 190;
  for (let d = -h; d < w + h; d += band * 2) {
    ctx.fillStyle = '#4d8a4f';
    ctx.beginPath();
    ctx.moveTo(d, 0);
    ctx.lineTo(d + band, 0);
    ctx.lineTo(d + band - h, h);
    ctx.lineTo(d - h, h);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** A darker vignette at the map's borders. */
function vignette(ctx, w, h) {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.32, w / 2, h / 2, Math.max(w, h) * 0.72);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.55)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  // And a straight dark edge so the world's border is unmistakable.
  const edge = ctx.createLinearGradient(0, 0, 0, h);
  edge.addColorStop(0, 'rgba(0,0,0,0.35)');
  edge.addColorStop(0.18, 'rgba(0,0,0,0)');
  edge.addColorStop(0.82, 'rgba(0,0,0,0)');
  edge.addColorStop(1, 'rgba(0,0,0,0.35)');
  ctx.fillStyle = edge;
  ctx.fillRect(0, 0, w, h);
}

/** Strokes the road as a polyline round the loop. */
function strokeLoop(ctx, track, width, color) {
  const n = track.count;
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(track.pos[0], track.pos[1]);
  for (let i = 1; i < n; i++) ctx.lineTo(track.pos[i * 2], track.pos[i * 2 + 1]);
  ctx.closePath();
  ctx.stroke();
}

/** Alternating curb blocks walked along both edges. */
function curbs(ctx, track) {
  const n = track.count;
  const pos = track.pos;
  const edge = HALF_WIDTH + SHOULDER * 0.5;
  let acc = 0;
  let flip = false;
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const segLen = Math.hypot(pos[j * 2] - pos[i * 2], pos[j * 2 + 1] - pos[i * 2 + 1]);
    acc += segLen;
    if (acc < CURB_LENGTH && i !== n - 1) continue;
    acc = 0;
    flip = !flip;
    // Draw this run of samples as a curb block on both edges.
    const start = Math.max(0, i - 6);
    ctx.fillStyle = flip ? CURB_RED : CURB_WHITE;
    for (const side of [1, -1]) {
      ctx.beginPath();
      for (let k = start; k <= i; k++) {
        const x = pos[k * 2] + track.nx[k] * edge * side;
        const y = pos[k * 2 + 1] + track.ny[k] * edge * side;
        if (k === start) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      for (let k = i; k >= start; k--) {
        const x = pos[k * 2] + track.nx[k] * (edge + CURB_WIDTH * 0.5) * side;
        const y = pos[k * 2 + 1] + track.ny[k] * (edge + CURB_WIDTH * 0.5) * side;
        ctx.lineTo(x, y);
      }
      ctx.closePath();
      ctx.fill();
    }
  }
}

/** A dashed centre line walking the samples. */
function centreLine(ctx, track) {
  ctx.save();
  ctx.strokeStyle = 'rgba(245,240,220,0.5)';
  ctx.lineWidth = 4;
  ctx.setLineDash([22, 26]);
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(track.pos[0], track.pos[1]);
  for (let i = 1; i < track.count; i++) ctx.lineTo(track.pos[i * 2], track.pos[i * 2 + 1]);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

/** A boost plate: an orange slab with three dark chevrons pointing round the lap. */
function drawPad(ctx, pad) {
  ctx.save();
  ctx.translate(pad.x, pad.y);
  // Pad tangent points along +x locally; the plate is longer than it is wide.
  ctx.rotate(Math.atan2(pad.ty, pad.tx));
  const hw = pad.width / 2;
  const hl = pad.length / 2;

  ctx.fillStyle = '#3a2a12';
  roundRect(ctx, -hl - 3, -hw - 3, pad.length + 6, pad.width + 6, 10);
  ctx.fill();

  const g = ctx.createLinearGradient(-hl, 0, hl, 0);
  g.addColorStop(0, '#ff9a3c');
  g.addColorStop(0.5, '#ffb351');
  g.addColorStop(1, '#ff8a24');
  ctx.fillStyle = g;
  roundRect(ctx, -hl, -hw, pad.length, pad.width, 8);
  ctx.fill();

  ctx.strokeStyle = 'rgba(90,45,0,0.55)';
  ctx.lineWidth = 3;
  ctx.stroke();

  // Three chevrons pointing the way round the lap (+x).
  ctx.fillStyle = 'rgba(58,32,4,0.78)';
  for (let i = -1; i <= 1; i++) {
    const cx = i * 30;
    ctx.beginPath();
    ctx.moveTo(cx - 11, -hw + 10);
    ctx.lineTo(cx + 12, 0);
    ctx.lineTo(cx - 11, hw - 10);
    ctx.lineTo(cx - 2, hw - 10);
    ctx.lineTo(cx + 21, 0);
    ctx.lineTo(cx - 2, -hw + 10);
    ctx.closePath();
    ctx.fill();
  }
  ctx.restore();
}

/** The chequered band across the road at the start and finish. */
function startBand(ctx, track) {
  const i = 0;
  const pos = track.pos;
  const tx = track.tx[i];
  const ty = track.ty[i];
  const nx = track.nx[i];
  const ny = track.ny[i];
  const rows = 3;
  const rowDepth = 16;
  const cells = 12;
  const lane = (HALF_WIDTH * 2) / cells;
  ctx.save();
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cells; c++) {
      const dark = (r + c) % 2 === 0;
      ctx.fillStyle = dark ? '#1b1b1f' : '#f4f2ea';
      const a = -HALF_WIDTH + c * lane;
      const b = -HALF_WIDTH + (c + 1) * lane;
      const d0 = (r - rows / 2) * rowDepth;
      const d1 = d0 + rowDepth;
      ctx.beginPath();
      ctx.moveTo(pos[i * 2] + nx * a + tx * d0, pos[i * 2 + 1] + ny * a + ty * d0);
      ctx.lineTo(pos[i * 2] + nx * b + tx * d0, pos[i * 2 + 1] + ny * b + ty * d0);
      ctx.lineTo(pos[i * 2] + nx * b + tx * d1, pos[i * 2 + 1] + ny * b + ty * d1);
      ctx.lineTo(pos[i * 2] + nx * a + tx * d1, pos[i * 2 + 1] + ny * a + ty * d1);
      ctx.closePath();
      ctx.fill();
    }
  }
  ctx.restore();
}

/** Bakes the whole circuit into an offscreen canvas at world size. */
export function buildTrackCanvas(track) {
  const canvas = document.createElement('canvas');
  canvas.width = WORLD_WIDTH;
  canvas.height = WORLD_HEIGHT;
  const ctx = canvas.getContext('2d');

  grassWash(ctx, WORLD_WIDTH, WORLD_HEIGHT);
  vignette(ctx, WORLD_WIDTH, WORLD_HEIGHT);

  // The road, stroked three times: shoulder, asphalt, and a lighter inner asphalt.
  strokeLoop(ctx, track, (HALF_WIDTH + SHOULDER) * 2, '#6d6a5f');
  strokeLoop(ctx, track, HALF_WIDTH * 2, '#3b3d44');
  strokeLoop(ctx, track, (HALF_WIDTH - 5) * 2, '#43464e');

  curbs(ctx, track);
  centreLine(ctx, track);
  for (const pad of track.pads) drawPad(ctx, pad);
  startBand(ctx, track);

  return canvas;
}

/** The camera: follows the player, leads ahead a little, and never shows past the map's edge. */
export class Camera {
  constructor() {
    this.x = WORLD_WIDTH / 2;
    this.y = WORLD_HEIGHT / 2;
    this.zoom = CAMERA_ZOOM;
  }

  /** Jumps straight to the player, for a reset or a staged frame. */
  snap(kart, viewW, viewH) {
    this.x = kart.x;
    this.y = kart.y;
    if (viewW !== undefined && viewH !== undefined) this.clampToWorld(viewW, viewH);
  }

  /**
   * viewW and viewH are the canvas's device pixels: the transform maps world x to viewW/2, so the
   * half-view in world units is viewW / (2 * zoom).
   */
  clampToWorld(viewW, viewH) {
    const halfW = viewW / (2 * this.zoom);
    const halfH = viewH / (2 * this.zoom);
    if (halfW * 2 >= WORLD_WIDTH) this.x = WORLD_WIDTH / 2;
    else this.x = Math.max(halfW, Math.min(WORLD_WIDTH - halfW, this.x));
    if (halfH * 2 >= WORLD_HEIGHT) this.y = WORLD_HEIGHT / 2;
    else this.y = Math.max(halfH, Math.min(WORLD_HEIGHT - halfH, this.y));
  }

  /** Eases toward the player, with a lead in the direction of travel, then clamps to the map. */
  update(kart, dt, viewW, viewH) {
    const speed = Math.max(-MAX_SPEED, Math.min(MAX_SPEED, kart.speed));
    const lead = (speed / CAMERA_LEAD_SPEED) * CAMERA_LEAD_MAX;
    const tx = kart.x + Math.cos(kart.angle) * lead;
    const ty = kart.y + Math.sin(kart.angle) * lead;
    const k = Math.min(1, CAMERA_EASE * dt);
    this.x += (tx - this.x) * k;
    this.y += (ty - this.y) * k;
    this.clampToWorld(viewW, viewH);
  }
}

/** The renderer: owns the canvases, the camera and every drawing routine. */
export class Renderer {
  constructor(canvas, track) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.track = track;
    this.trackCanvas = buildTrackCanvas(track);
    this.camera = new Camera();
    this.width = canvas.width;
    this.height = canvas.height;
  }

  /** Keeps the canvas the same size as the window, in device pixels. */
  resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const w = Math.floor(window.innerWidth * dpr);
    const h = Math.floor(window.innerHeight * dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.width = w;
    this.height = h;
    this.dpr = dpr;
  }

  // -------------------------------------------------------------- world

  /** Applies the camera transform and draws the baked circuit. */
  drawWorld() {
    const ctx = this.ctx;
    const cam = this.camera;
    ctx.save();
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(this.width / (2 * cam.zoom) - cam.x, this.height / (2 * cam.zoom) - cam.y);
    ctx.drawImage(this.trackCanvas, 0, 0);
    ctx.restore();
  }

  /** Draws the world-space contents: slicks, crates, rockets, particles, karts, the player's arrow. */
  drawActors(world, playerIndex) {
    const ctx = this.ctx;
    const cam = this.camera;
    ctx.save();
    ctx.scale(cam.zoom, cam.zoom);
    ctx.translate(this.width / (2 * cam.zoom) - cam.x, this.height / (2 * cam.zoom) - cam.y);

    for (const s of world.slicks) this.drawSlick(s);
    for (const c of world.crates) this.drawCrate(c);
    for (const r of world.rockets) this.drawRocket(r);
    this.drawParticles(world.particles);

    // The player goes last, on top.
    const karts = [...world.karts].sort((a, b) => (a.id === playerIndex ? 1 : b.id === playerIndex ? -1 : 0));
    for (const kart of karts) this.drawKart(kart);
    const player = world.karts[playerIndex];
    if (player) this.drawPlayerArrow(player);

    ctx.restore();
  }

  /** One kart, top-down. */
  drawKart(kart) {
    const ctx = this.ctx;
    const color = kart.color;
    ctx.save();
    ctx.translate(kart.x, kart.y);
    ctx.rotate(kart.angle);

    // Soft shadow under the whole body.
    ctx.save();
    ctx.globalAlpha = 0.32;
    ctx.fillStyle = '#050807';
    ctx.beginPath();
    ctx.ellipse(3, 4, KART_RADIUS * 1.02, KART_RADIUS * 0.82, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // Four dark wheels; the front pair turns with the steering.
    const wheelW = 10;
    const wheelL = 20;
    const steer = (kart.steer || 0) * 0.42;
    const corners = [
      [-13, -17, steer],
      [13, -17, steer],
      [-13, 17, 0],
      [13, 17, 0],
    ];
    ctx.fillStyle = '#171a1c';
    for (const [fx, fy, turn] of corners) {
      ctx.save();
      ctx.translate(fx, fy);
      ctx.rotate(turn);
      roundRect(ctx, -wheelL / 2, -wheelW / 2, wheelL, wheelW, 3);
      ctx.fill();
      ctx.restore();
    }

    // The chassis: a rounded wedge, wider at the back.
    ctx.beginPath();
    ctx.moveTo(KART_RADIUS * 0.95, 0);
    ctx.quadraticCurveTo(KART_RADIUS * 0.55, -KART_RADIUS * 0.78, 0, -KART_RADIUS * 0.72);
    ctx.quadraticCurveTo(-KART_RADIUS * 0.85, -KART_RADIUS * 0.86, -KART_RADIUS * 0.95, -KART_RADIUS * 0.5);
    ctx.lineTo(-KART_RADIUS * 0.95, KART_RADIUS * 0.5);
    ctx.quadraticCurveTo(-KART_RADIUS * 0.85, KART_RADIUS * 0.86, 0, KART_RADIUS * 0.72);
    ctx.quadraticCurveTo(KART_RADIUS * 0.55, KART_RADIUS * 0.78, KART_RADIUS * 0.95, 0);
    ctx.closePath();
    ctx.fillStyle = color.body;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = color.dark;
    ctx.stroke();

    // A lighter panel down the middle.
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    roundRect(ctx, -KART_RADIUS * 0.55, -6, KART_RADIUS * 1.3, 12, 6);
    ctx.fill();

    // Engine block and spoiler at the back.
    ctx.fillStyle = color.dark;
    roundRect(ctx, -KART_RADIUS * 0.95, -KART_RADIUS * 0.42, 13, KART_RADIUS * 0.84, 4);
    ctx.fill();
    ctx.fillStyle = 'rgba(20,22,25,0.9)';
    roundRect(ctx, -KART_RADIUS * 1.12, -KART_RADIUS * 0.62, 7, KART_RADIUS * 1.24, 3);
    ctx.fill();

    // Helmet with a tinted visor.
    ctx.beginPath();
    ctx.arc(-1, 0, 9.5, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = 'rgba(0,0,0,0.25)';
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(3.5, 0, 5.2, 6.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#20303d';
    ctx.fill();

    // An exhaust flame while boosting.
    if (kart.boostGlow > 0.02) {
      const glow = kart.boostGlow;
      ctx.save();
      ctx.globalAlpha = 0.85 * glow;
      const g = ctx.createRadialGradient(-KART_RADIUS * 1.2, 0, 2, -KART_RADIUS * 1.2, 0, 34);
      g.addColorStop(0, '#fff6c8');
      g.addColorStop(0.45, '#ffb03a');
      g.addColorStop(1, 'rgba(255,80,0,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(-KART_RADIUS * 1.25, 0, 30 * glow + 8, 15 * glow + 5, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // A spinning kart wears a ring of five stars.
    if (kart.spin > 0) {
      ctx.save();
      ctx.rotate(kart.spin * 9);
      ctx.fillStyle = '#ffe27a';
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * Math.PI * 2;
        const sx = Math.cos(a) * (KART_RADIUS + 14);
        const sy = Math.sin(a) * (KART_RADIUS + 14);
        ctx.beginPath();
        for (let p = 0; p < 10; p++) {
          const rr = p % 2 === 0 ? 7 : 3;
          const ang = (p / 10) * Math.PI * 2 - Math.PI / 2;
          const px = sx + Math.cos(ang) * rr;
          const py = sy + Math.sin(ang) * rr;
          if (p === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fill();
      }
      ctx.restore();
    }

    ctx.restore();
  }

  /** A small pointer over the player so it is never lost in the pack. */
  drawPlayerArrow(kart) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(kart.x, kart.y - KART_RADIUS - 34);
    ctx.beginPath();
    ctx.moveTo(0, 14);
    ctx.lineTo(-11, -2);
    ctx.lineTo(11, -2);
    ctx.closePath();
    ctx.fillStyle = 'rgba(255,201,74,0.95)';
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = 'rgba(60,40,0,0.8)';
    ctx.stroke();
    ctx.restore();
  }

  drawSlick(s) {
    const ctx = this.ctx;
    const fade = Math.min(1, s.life / 1.5);
    ctx.save();
    ctx.globalAlpha = 0.82 * fade;
    ctx.fillStyle = '#151a1c';
    ctx.beginPath();
    ctx.ellipse(s.x, s.y, SLICK_RADIUS * 0.92, SLICK_RADIUS * 0.66, 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 0.5 * fade;
    ctx.fillStyle = '#2f3a3f';
    ctx.beginPath();
    ctx.ellipse(s.x - 4, s.y + 2, SLICK_RADIUS * 0.5, SLICK_RADIUS * 0.32, 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  drawCrate(c) {
    if (!c.active) {
      // A faint ring where the crate will come back.
      const ctx = this.ctx;
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.strokeStyle = '#ffe27a';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(c.x, c.y, c.radius, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
      return;
    }
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(c.x, c.y);
    ctx.save();
    ctx.globalAlpha = 0.3;
    ctx.fillStyle = '#000';
    ctx.beginPath();
    ctx.ellipse(2, 4, c.radius * 0.95, c.radius * 0.8, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    ctx.rotate(c.spin);
    const s = c.radius * 1.05;
    ctx.fillStyle = '#ffd24a';
    roundRect(ctx, -s, -s, s * 2, s * 2, 7);
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#a87b16';
    ctx.stroke();
    // A question mark, drawn without a font so it scales with the crate.
    ctx.rotate(-c.spin);
    ctx.strokeStyle = '#7a5200';
    ctx.lineWidth = 4.5;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, -6, 9, Math.PI * 0.9, Math.PI * 2.35);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, 3);
    ctx.lineTo(0, 8);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 15, 2.6, 0, Math.PI * 2);
    ctx.fillStyle = '#7a5200';
    ctx.fill();
    ctx.restore();
  }

  drawRocket(r) {
    const ctx = this.ctx;
    ctx.save();
    // The trail behind it.
    for (let i = 0; i < r.trail.length; i++) {
      const t = r.trail[i];
      const a = (i + 1) / r.trail.length;
      ctx.globalAlpha = a * 0.5;
      ctx.fillStyle = i > r.trail.length - 3 ? '#ffd9a0' : '#ff8a3c';
      ctx.beginPath();
      ctx.arc(t.x, t.y, 2 + a * 4, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    ctx.translate(r.x, r.y);
    ctx.rotate(r.angle);
    ctx.fillStyle = '#f0f2f5';
    ctx.beginPath();
    ctx.moveTo(13, 0);
    ctx.lineTo(-9, -6);
    ctx.lineTo(-6, 0);
    ctx.lineTo(-9, 6);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#ff5d3d';
    ctx.beginPath();
    const flicker = 15 + (r.life % 0.1) * 30;
    ctx.moveTo(-6, -3.4);
    ctx.lineTo(-flicker, 0);
    ctx.lineTo(-6, 3.4);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawParticles(particles) {
    const ctx = this.ctx;
    for (const p of particles) {
      const a = Math.max(0, p.life / p.max);
      ctx.globalAlpha = a;
      ctx.fillStyle = p.hue === 34 ? '#ffcf5c' : '#ff7a3c';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // -------------------------------------------------------------- HUD

  /** A dark translucent panel. */
  panel(x, y, w, h, r = 12, alpha = 0.62) {
    const ctx = this.ctx;
    ctx.save();
    ctx.fillStyle = `rgba(10,14,18,${alpha})`;
    roundRect(ctx, x, y, w, h, r);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.14)';
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  /** The whole HUD, in screen space (CSS pixels scaled by dpr). */
  drawHud(world, state) {
    const ctx = this.ctx;
    const d = this.dpr || 1;
    const W = this.width / d;
    const H = this.height / d;
    ctx.save();
    ctx.scale(d, d);

    const player = world.player;

    // --- top left: place, of four, and the lap
    this.panel(18, 18, 208, 96);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ffc94a';
    ctx.font = '700 54px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(String(player.place), 36, 76);
    ctx.fillStyle = 'rgba(255,255,255,0.66)';
    ctx.font = '600 15px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('OF 4', 36 + ctx.measureText(String(player.place)).width + 34, 52);
    ctx.fillStyle = 'rgba(255,255,255,0.92)';
    ctx.font = '600 20px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`LAP ${world.lapOf(player)}/${world.laps}`, 100, 82);

    // --- top right: the clock and the best lap
    this.panel(W - 18 - 208, 18, 208, 96);
    ctx.textAlign = 'right';
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('TIME', W - 36, 46);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 26px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(formatTime(Math.max(0, world.clock)), W - 36, 74);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(`BEST ${state.bestLap ? formatTime(state.bestLap) : '--:--.-'}`, W - 36, 96);

    // --- bottom right: the speedometer
    this.drawSpeedo(W - 18 - 172, H - 18 - 172, 172, Math.abs(player.speed));
    this.panel(W - 18 - 172, H - 18 - 172, 172, 172, 88, 0.5);

    // --- bottom left: the item slot
    this.panel(18, H - 18 - 108, 196, 108);
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(255,255,255,0.55)';
    ctx.font = '600 13px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('ITEM', 36, H - 18 - 74);
    this.drawItemIcon(36 + 22, H - 18 - 34, player.held);
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 20px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(player.held ? player.held.toUpperCase() : 'EMPTY', 36 + 54, H - 18 - 26);

    // --- bottom centre: the lap strip, a dot per kart
    this.drawLapStrip(W / 2, H - 18 - 26, world);

    // --- the countdown over a light dim
    if (world.clock < 0) {
      const n = Math.ceil(-world.clock);
      ctx.save();
      ctx.fillStyle = 'rgba(6,10,14,0.32)';
      ctx.fillRect(0, 0, W, H);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = n > 0 ? String(Math.min(3, n)) : 'GO';
      const scale = 1 + (1 - Math.max(0, Math.min(1, (-world.clock) % 1))) * 0.12;
      ctx.save();
      ctx.translate(W / 2, H / 2);
      ctx.scale(scale, scale);
      ctx.font = '800 132px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = n > 0 ? '#ffffff' : '#ffc94a';
      ctx.shadowColor = 'rgba(0,0,0,0.6)';
      ctx.shadowBlur = 24;
      ctx.fillText(label, 0, 0);
      ctx.restore();
      ctx.restore();
    }

    ctx.restore();
  }

  drawItemIcon(x, y, held) {
    const ctx = this.ctx;
    ctx.save();
    ctx.translate(x, y);
    if (held === 'rocket') {
      ctx.fillStyle = '#f0f2f5';
      ctx.beginPath();
      ctx.moveTo(12, 0);
      ctx.lineTo(-8, -7);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-8, 7);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#ff5d3d';
      ctx.beginPath();
      ctx.moveTo(-6, -4);
      ctx.lineTo(-16, 0);
      ctx.lineTo(-6, 4);
      ctx.closePath();
      ctx.fill();
    } else if (held === 'boost') {
      ctx.fillStyle = '#ffb351';
      ctx.beginPath();
      for (let i = 0; i < 10; i++) {
        const rr = i % 2 === 0 ? 14 : 6;
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        const px = Math.cos(a) * rr;
        const py = Math.sin(a) * rr;
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      }
      ctx.closePath();
      ctx.fill();
    } else if (held === 'slick') {
      ctx.fillStyle = '#39434a';
      ctx.beginPath();
      ctx.ellipse(0, 0, 15, 10, 0.4, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.strokeStyle = 'rgba(255,255,255,0.25)';
      ctx.lineWidth = 2;
      roundRect(ctx, -14, -14, 28, 28, 6);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawSpeedo(x, y, size, speed) {
    const ctx = this.ctx;
    const cx = x + size / 2;
    const cy = y + size / 2;
    const r = size / 2 - 18;
    const from = Math.PI * 0.78;
    const to = Math.PI * 2.22;
    const frac = Math.max(0, Math.min(1, speed / MAX_SPEED));

    ctx.save();
    ctx.lineWidth = 10;
    ctx.lineCap = 'round';
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.arc(cx, cy, r, from, to);
    ctx.stroke();

    const g = ctx.createLinearGradient(cx - r, cy, cx + r, cy);
    g.addColorStop(0, '#5ad1ff');
    g.addColorStop(0.7, '#ffc94a');
    g.addColorStop(1, '#ff5d3d');
    ctx.strokeStyle = g;
    ctx.beginPath();
    ctx.arc(cx, cy, r, from, from + (to - from) * frac);
    ctx.stroke();

    // The needle.
    const na = from + (to - from) * frac;
    ctx.strokeStyle = '#ffe9b0';
    ctx.lineWidth = 3.5;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(na) * (r - 24), cy + Math.sin(na) * (r - 24));
    ctx.lineTo(cx + Math.cos(na) * (r - 4), cy + Math.sin(na) * (r - 4));
    ctx.stroke();
    ctx.fillStyle = '#ffe9b0';
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fill();

    // The digital read.
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ffffff';
    ctx.font = '700 30px "Segoe UI", system-ui, sans-serif';
    ctx.fillText(String(Math.round(speed)), cx, cy + 12);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '600 11px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('KM/H', cx, cy + 30);
    ctx.restore();
  }

  /** A horizontal strip of four dots, one per kart, coloured and placed by order. */
  drawLapStrip(cx, cy, world) {
    const ctx = this.ctx;
    const count = world.karts.length;
    const gap = 30;
    const w = gap * (count - 1) + 130;
    this.panel(cx - w / 2 - 14, cy - 22, w + 28, 44, 22, 0.55);
    ctx.save();
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const order = world.order ?? world.karts;
    order.forEach((kart, i) => {
      const x = cx - w / 2 + i * gap + 20;
      const color = KART_COLORS[kart.id % KART_COLORS.length];
      ctx.beginPath();
      ctx.arc(x, cy, kart.id === 0 ? 9 : 7, 0, Math.PI * 2);
      ctx.fillStyle = kart.id === 0 ? '#ffc94a' : color.body;
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = 'rgba(0,0,0,0.5)';
      ctx.stroke();
    });
    ctx.fillStyle = 'rgba(255,255,255,0.62)';
    ctx.font = '600 12px "Segoe UI", system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText(`LAP ${world.lapOf(world.player)} OF ${world.laps}`, cx + w / 2 - 84, cy);
    ctx.restore();
  }

  // -------------------------------------------------------------- screens

  /** The title card over a dimmed view of the grid. */
  drawTitle() {
    const ctx = this.ctx;
    const d = this.dpr || 1;
    const W = this.width / d;
    const H = this.height / d;
    ctx.save();
    ctx.scale(d, d);
    ctx.fillStyle = 'rgba(5,9,13,0.55)';
    ctx.fillRect(0, 0, W, H);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const cy = H * 0.42;
    ctx.font = '800 78px "Segoe UI", system-ui, sans-serif';
    ctx.shadowColor = 'rgba(0,0,0,0.65)';
    ctx.shadowBlur = 26;
    const apex = 'APEX KART ';
    const run = 'RUN';
    const totalW = ctx.measureText(apex + run).width;
    let x = W / 2 - totalW / 2;
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.fillText(apex, x, cy);
    x += ctx.measureText(apex).width;
    ctx.fillStyle = '#ff9a3c';
    ctx.fillText(run, x, cy);

    ctx.textAlign = 'center';
    ctx.shadowBlur = 12;
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.font = '500 20px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('Four karts. Three laps. One line through the bends.', W / 2, cy + 74);
    ctx.fillStyle = 'rgba(255,255,255,0.56)';
    ctx.font = '500 16px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('Arrows or WASD to drive  ·  Space or J to fire an item  ·  P to pause  ·  R to restart', W / 2, cy + 116);

    const pulse = 0.65 + 0.35 * Math.sin(performance.now() / 380);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = '#ffc94a';
    ctx.font = '700 24px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('Press ENTER to race', W / 2, cy + 176);
    ctx.restore();
  }

  /** The results board. */
  drawResults(world) {
    const ctx = this.ctx;
    const d = this.dpr || 1;
    const W = this.width / d;
    const H = this.height / d;
    ctx.save();
    ctx.scale(d, d);
    // A light dim only: the board must read without the frame going too dark to judge.
    ctx.fillStyle = 'rgba(5,9,13,0.22)';
    ctx.fillRect(0, 0, W, H);

    const rows = world.order ?? world.karts;
    const pw = 520;
    const ph = 130 + rows.length * 62;
    const px = W / 2 - pw / 2;
    const py = H / 2 - ph / 2;
    this.panel(px, py, pw, ph, 18, 0.62);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = '#ff9a3c';
    ctx.font = '800 34px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('RESULTS', W / 2, py + 56);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.font = '600 14px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('3 LAPS  ·  APEX CIRCUIT', W / 2, py + 80);

    rows.forEach((kart, i) => {
      const ry = py + 108 + i * 62;
      const isPlayer = kart.id === 0;
      if (isPlayer) {
        ctx.fillStyle = 'rgba(255,201,74,0.16)';
        roundRect(ctx, px + 18, ry, pw - 36, 50, 10);
        ctx.fill();
      }
      const color = KART_COLORS[kart.id % KART_COLORS.length];
      ctx.textAlign = 'left';
      ctx.fillStyle = color.body;
      ctx.beginPath();
      ctx.arc(px + 46, ry + 25, 9, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.92)';
      ctx.font = '700 22px "Segoe UI", system-ui, sans-serif';
      ctx.fillText(String(kart.place), px + 66, ry + 33);
      ctx.font = isPlayer ? '700 21px "Segoe UI", system-ui, sans-serif' : '500 21px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = isPlayer ? '#ffe9b0' : '#ffffff';
      ctx.fillText(nameOf(kart), px + 100, ry + 33);
      ctx.textAlign = 'right';
      ctx.font = '600 20px "Segoe UI", system-ui, sans-serif';
      ctx.fillStyle = kart.finished ? '#ffffff' : 'rgba(255,255,255,0.45)';
      ctx.fillText(kart.finished ? formatTime(kart.finishTime) : 'DNF', px + pw - 40, ry + 33);
    });

    ctx.textAlign = 'center';
    const pulse = 0.6 + 0.4 * Math.sin(performance.now() / 380);
    ctx.globalAlpha = pulse;
    ctx.fillStyle = '#ffc94a';
    ctx.font = '700 19px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('Press ENTER to race again', W / 2, py + ph - 22);
    ctx.restore();
  }

  /** A paused overlay. */
  drawPause() {
    const ctx = this.ctx;
    const d = this.dpr || 1;
    const W = this.width / d;
    const H = this.height / d;
    ctx.save();
    ctx.scale(d, d);
    ctx.fillStyle = 'rgba(5,9,13,0.55)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 54px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('PAUSED', W / 2, H / 2 - 10);
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = '500 17px "Segoe UI", system-ui, sans-serif';
    ctx.fillText('Press P to resume  ·  R to restart', W / 2, H / 2 + 46);
    ctx.restore();
  }
}

/** "You" or the driver's name. */
export function nameOf(kart) {
  if (kart.id === 0) return 'You';
  return ['Aim', 'Flick', 'Grip'][(kart.id - 1) % 3];
}

/** m:ss.t */
export function formatTime(seconds) {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const rem = s - m * 60;
  const whole = Math.floor(rem);
  const tenth = Math.floor((rem - whole) * 10);
  return `${m}:${String(whole).padStart(2, '0')}.${tenth}`;
}
