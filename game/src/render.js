// render.js — a hand-rolled 3-D painter for Aurora Skimmer.
//
// No WebGL, no library: a camera basis (forward / right / up, rolled by the
// aircraft's bank), a perspective divide, and the painter's algorithm over
// sorted polygons. The terrain is a height-field mesh re-centred on the
// camera each frame; the sea and sky are screen-space gradients keyed to the
// true horizon line; trees, houses, clouds, rings, the runway and the
// aircraft itself are small polygon models lit by one low western sun.
// Golden hour is deliberate — long light makes cheap polygons look rich.

import { groundHeight, groundColor, onRunway, RUNWAY, TOWN, riverX } from './world.js';

const SUN = norm([-0.62, 0.27, -0.45]); // low in the west-north-west
function norm(v) { const l = Math.hypot(...v) || 1; return v.map((c) => c / l); }
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const TAU = Math.PI * 2;

/** Camera basis from heading/pitch/roll (radians; heading 0 = north). */
export function basis(heading, pitch, roll) {
  const cp = Math.cos(pitch);
  const f = [Math.sin(heading) * cp, Math.sin(pitch), -Math.cos(heading) * cp];
  let r = norm(cross(f, [0, 1, 0]));
  if (!Number.isFinite(r[0])) r = [1, 0, 0];
  let u = cross(r, f);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const r2 = r.map((c, i) => c * cr + u[i] * sr);
  const u2 = u.map((c, i) => u[i] * cr - r[i] * sr);
  return { f, r: r2, u: u2 };
}

/** A projector bound to one camera: world point -> screen point + depth. */
export function makeCamera(pos, heading, pitch, roll, w, h) {
  const { f, r, u } = basis(heading, pitch, roll);
  const focal = h * 0.92, cx = w / 2, cy = h * 0.46;
  const project = (p) => {
    const d = [p[0] - pos[0], p[1] - pos[1], p[2] - pos[2]];
    const z = dot(d, f);
    if (z < 2.5) return null;
    return { x: cx + (focal * dot(d, r)) / z, y: cy - (focal * dot(d, u)) / z, z, s: focal / z };
  };
  return { pos, f, r, u, focal, cx, cy, w, h, project };
}

const css = (c, a = 1) => `rgba(${c[0] | 0},${c[1] | 0},${c[2] | 0},${a})`;
function shade(c, k) { return [clamp(c[0] * k, 0, 255), clamp(c[1] * k, 0, 255), clamp(c[2] * k, 0, 255)]; }
function fogged(c, dist) {
  // Warm aerial perspective: distant land melts into peach haze.
  const t = clamp((dist - 900) / 3400, 0, 0.78);
  return [c[0] + (246 - c[0]) * t, c[1] + (203 - c[1]) * t, c[2] + (168 - c[2]) * t];
}

function poly(ctx, pts, fill, stroke) {
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i].x, pts[i].y);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
  if (stroke) { ctx.strokeStyle = stroke; ctx.stroke(); }
}

// ---------------------------------------------------------------- sky & sea
export function drawSkySea(ctx, cam, t) {
  const { w, h } = cam;
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.78);
  sky.addColorStop(0, '#2c5d9e');
  sky.addColorStop(0.42, '#6fa8cf');
  sky.addColorStop(0.72, '#c9d9e2');
  sky.addColorStop(1, '#f7c489');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h);

  // The sun: a projected disc with a halo, clipped naturally by the frame.
  const sunP = cam.project([cam.pos[0] + SUN[0] * 9000, cam.pos[1] + SUN[1] * 9000, cam.pos[2] + SUN[2] * 9000]);
  if (sunP) {
    const glow = ctx.createRadialGradient(sunP.x, sunP.y, 4, sunP.x, sunP.y, h * 0.55);
    glow.addColorStop(0, 'rgba(255,244,205,0.95)');
    glow.addColorStop(0.12, 'rgba(255,214,150,0.55)');
    glow.addColorStop(1, 'rgba(255,190,120,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
    ctx.beginPath();
    ctx.arc(sunP.x, sunP.y, h * 0.038, 0, TAU);
    ctx.fillStyle = '#fff6d8';
    ctx.fill();
  }

  // Sea below the true horizon line (derived from the camera basis, so it
  // tilts correctly in a bank and slides as you pitch).
  const yAt = (sx) => cam.cy + ((sx - cam.cx) * cam.r[1] + cam.focal * cam.f[1]) / Math.max(0.2, cam.u[1]);
  const sea = ctx.createLinearGradient(0, h * 0.4, 0, h);
  sea.addColorStop(0, '#7fb6c9');
  sea.addColorStop(0.25, '#3f8fb4');
  sea.addColorStop(1, '#1d5f86');
  ctx.beginPath();
  ctx.moveTo(-4, yAt(-4));
  ctx.lineTo(w + 4, yAt(w + 4));
  ctx.lineTo(w + 4, h + 4);
  ctx.lineTo(-4, h + 4);
  ctx.closePath();
  ctx.fillStyle = sea;
  ctx.fill();

  // Sun glitter + drifting wave streaks on the water.
  ctx.save();
  ctx.clip();
  if (sunP) {
    const glitter = ctx.createLinearGradient(sunP.x - 130, 0, sunP.x + 130, 0);
    glitter.addColorStop(0, 'rgba(255,220,160,0)');
    glitter.addColorStop(0.5, 'rgba(255,226,170,0.34)');
    glitter.addColorStop(1, 'rgba(255,220,160,0)');
    ctx.fillStyle = glitter;
    ctx.fillRect(sunP.x - 130, Math.min(yAt(sunP.x), h), 260, h);
  }
  ctx.strokeStyle = 'rgba(235,250,255,0.20)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 46; i++) {
    const yy = h * 0.52 + ((i * 67.3 + t * 9) % (h * 0.5));
    const xx = ((i * 331.7 + t * (14 + (i % 5) * 4)) % (w + 220)) - 110;
    const len = 26 + (i % 7) * 15;
    ctx.beginPath();
    ctx.moveTo(xx, yy);
    ctx.quadraticCurveTo(xx + len / 2, yy - 2.5, xx + len, yy);
    ctx.stroke();
  }
  ctx.restore();
}

// ------------------------------------------------------------------ terrain
// Two nested grids: a fine carpet under the aircraft and a coarse apron to
// the horizon. Quads are depth-sorted once per frame; vertex heights and
// colours are sampled from the world functions, shading from the sun angle.
export function drawTerrain(ctx, cam) {
  const quads = [];
  const grids = [
    { step: 58, n: 46 },   // fine: ~2.7 km across
    { step: 210, n: 34 },  // coarse apron: ~7 km, under the fine carpet
  ];
  for (let g = 0; g < grids.length; g++) {
    const { step, n } = grids[g];
    const ox = Math.round(cam.pos[0] / step) * step - (n * step) / 2;
    const oz = Math.round(cam.pos[2] / step) * step - (n * step) / 2;
    const heights = new Float32Array((n + 1) * (n + 1));
    for (let j = 0; j <= n; j++)
      for (let i = 0; i <= n; i++)
        heights[j * (n + 1) + i] = groundHeight(ox + i * step, oz + j * step);
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const x = ox + i * step, z = oz + j * step;
        const h00 = heights[j * (n + 1) + i], h10 = heights[j * (n + 1) + i + 1];
        const h01 = heights[(j + 1) * (n + 1) + i], h11 = heights[(j + 1) * (n + 1) + i + 1];
        const hm = (h00 + h10 + h01 + h11) / 4;
        if (g === 1 && Math.abs(x + step / 2 - cam.pos[0]) < 1250 && Math.abs(z + step / 2 - cam.pos[2]) < 1250) continue;
        if (hm < -9) continue; // deep seabed hides under the sea fill
        const mx = x + step / 2, mz = z + step / 2;
        const dCam = Math.hypot(mx - cam.pos[0], mz - cam.pos[2]);
        const pts = [
          cam.project([x, h00, z]), cam.project([x + step, h10, z]),
          cam.project([x + step, h11, z + step]), cam.project([x, h01, z + step]),
        ];
        if (pts.some((p) => !p)) continue;
        const slope = Math.hypot(h10 - h00, h01 - h00) / step;
        // Face normal from the height gradient, lit by the low sun.
        const nrm = norm([-(h10 - h00) / step, 1, -(h01 - h00) / step]);
        const lit = 0.62 + 0.55 * Math.max(0, dot(nrm, SUN));
        const col = fogged(shade(groundColor(mx, mz, hm, slope), lit), dCam);
        quads.push({ pts, z: (pts[0].z + pts[2].z) / 2, fill: css(col) });
      }
    }
  }
  quads.sort((a, b) => b.z - a.z);
  ctx.lineWidth = 1.1;
  for (const q of quads) poly(ctx, q.pts, q.fill, q.fill); // stroke hides facet seams
}

// ------------------------------------------------------------- runway & town
function flatQuad(ctx, cam, corners, fill) {
  const pts = corners.map((c) => cam.project(c));
  if (pts.some((p) => !p)) return null;
  poly(ctx, pts, fill);
  return pts;
}

export function drawRunway(ctx, cam, t, active) {
  const { x, z, len, wid, elev } = RUNWAY;
  const y = elev + 1.2;
  // Apron, strip, threshold bars, centreline dashes, edge + approach lights.
  flatQuad(ctx, cam, [[x - wid, y - 0.4, z - len / 2 - 60], [x + wid, y - 0.4, z - len / 2 - 60],
    [x + wid, y - 0.4, z + len / 2 + 60], [x - wid, y - 0.4, z + len / 2 + 60]], '#5d6b5a');
  flatQuad(ctx, cam, [[x - wid / 2, y, z - len / 2], [x + wid / 2, y, z - len / 2],
    [x + wid / 2, y, z + len / 2], [x - wid / 2, y, z + len / 2]], '#333c46');
  for (let i = -3; i <= 3; i++) {
    if (i === 0) continue;
    flatQuad(ctx, cam, [[x + i * 6 - 1.6, y + 0.3, z + len / 2 - 34], [x + i * 6 + 1.6, y + 0.3, z + len / 2 - 34],
      [x + i * 6 + 1.6, y + 0.3, z + len / 2 - 6], [x + i * 6 - 1.6, y + 0.3, z + len / 2 - 6]], '#f4f7f9');
  }
  for (let zz = z - len / 2 + 40; zz < z + len / 2 - 50; zz += 52) {
    flatQuad(ctx, cam, [[x - 1.3, y + 0.3, zz], [x + 1.3, y + 0.3, zz],
      [x + 1.3, y + 0.3, zz + 26], [x - 1.3, y + 0.3, zz + 26]], '#ffd94d');
  }
  // Lights: white edge lamps, green threshold, and a sequenced approach
  // "rabbit" flashing toward the strip when the landing is live.
  const lamp = (lx, lz, colour, r) => {
    const p = cam.project([lx, y + 2.2, lz]);
    if (!p) return;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(1.3, r * p.s), 0, TAU);
    ctx.fillStyle = colour;
    ctx.fill();
  };
  for (let zz = z - len / 2; zz <= z + len / 2; zz += 56) {
    lamp(x - wid / 2 - 3, zz, '#fff3c4', 0.38);
    lamp(x + wid / 2 + 3, zz, '#fff3c4', 0.38);
  }
  for (let i = -3; i <= 3; i++) lamp(x + i * 7, z + len / 2 + 4, '#39ff88', 0.48);
  if (active) {
    for (let i = 0; i < 7; i++) {
      const on = Math.floor(t * 2.4 - i) % 7 === 0;
      lamp(x, z + len / 2 + 70 + i * 85, on ? '#ffffff' : 'rgba(255,255,255,0.35)', on ? 0.85 : 0.45);
    }
  }
  // Tower + hangar beside the strip.
  drawBox(ctx, cam, x + 95, elev, z - 60, 22, 52, 22, 0, [232, 238, 244], [70, 110, 150]);
  drawBox(ctx, cam, x - 110, elev, z + 90, 64, 20, 44, 0, [176, 92, 74], [120, 58, 46]);
}

const HOUSE_WALLS = [[246, 222, 190], [238, 196, 172], [214, 228, 238], [250, 238, 214], [232, 210, 226], [206, 232, 204]];
const HOUSE_ROOFS = [[176, 84, 66], [150, 70, 58], [96, 104, 128], [188, 110, 70]];

/** One axis-aligned (optionally yawed) box with a prism roof, sun-shaded. */
export function drawBox(ctx, cam, x, yBase, z, w, h, d, rot, wall, roof) {
  const cs = Math.cos(rot), sn = Math.sin(rot);
  const corner = (lx, ly, lz) => [x + lx * cs - lz * sn, yBase + ly, z + lx * sn + lz * cs];
  const faces = [
    { pts: [[-w / 2, 0, d / 2], [w / 2, 0, d / 2], [w / 2, h, d / 2], [-w / 2, h, d / 2]], k: 0.92 },
    { pts: [[w / 2, 0, -d / 2], [-w / 2, 0, -d / 2], [-w / 2, h, -d / 2], [w / 2, h, -d / 2]], k: 0.62 },
    { pts: [[w / 2, 0, d / 2], [w / 2, 0, -d / 2], [w / 2, h, -d / 2], [w / 2, h, d / 2]], k: 0.78 },
    { pts: [[-w / 2, 0, -d / 2], [-w / 2, 0, d / 2], [-w / 2, h, d / 2], [-w / 2, h, -d / 2]], k: 1.05 },
  ];
  const drawn = [];
  for (const f of faces) {
    const pts = f.pts.map((p) => cam.project(corner(...p)));
    if (pts.some((p) => !p)) continue;
    drawn.push({ pts, z: pts.reduce((s, p) => s + p.z, 0) / 4, fill: css(fogged(shade(wall, f.k), pts[0].z)) });
  }
  // Roof prism: two slopes meeting at a ridge.
  const ridge = h + Math.min(w, d) * 0.42;
  for (const side of [1, -1]) {
    const pts = [[-w / 2, h, side * d / 2], [w / 2, h, side * d / 2], [w / 2, ridge, 0], [-w / 2, ridge, 0]]
      .map((p) => cam.project(corner(...p)));
    if (pts.some((p) => !p)) continue;
    drawn.push({ pts, z: pts.reduce((s, p) => s + p.z, 0) / 4, fill: css(fogged(shade(roof, side > 0 ? 0.95 : 0.7), pts[0].z)) });
  }
  drawn.sort((a, b) => b.z - a.z);
  for (const f of drawn) poly(ctx, f.pts, f.fill);
}

export function drawTown(ctx, cam, houses) {
  const sorted = houses
    .map((hs) => ({ hs, d: Math.hypot(hs.x - cam.pos[0], hs.z - cam.pos[2]) }))
    .filter((e) => e.d < 2400)
    .sort((a, b) => b.d - a.d);
  for (const { hs, d } of sorted) {
    const wall = HOUSE_WALLS[Math.floor(hs.hue * HOUSE_WALLS.length) % HOUSE_WALLS.length];
    const roof = HOUSE_ROOFS[Math.floor(hs.hue * 7.3) % HOUSE_ROOFS.length];
    drawBox(ctx, cam, hs.x, hs.y - 1, hs.z, hs.w, hs.h, hs.d, hs.rot, wall, roof);
    if (d < 900) { // lit windows when close enough to read them
      const p = cam.project([hs.x, hs.y + hs.h * 0.55, hs.z]);
      if (p) {
        ctx.fillStyle = 'rgba(255,214,130,0.9)';
        const s = Math.max(1.1, 1.15 * p.s);
        ctx.fillRect(p.x - s * 1.6, p.y, s, s * 1.3);
        ctx.fillRect(p.x + s * 0.7, p.y, s, s * 1.3);
      }
    }
  }
  // Church tower + spire, and the striped lighthouse on the harbour point.
  drawBox(ctx, cam, TOWN.x - 40, TOWN.elev, TOWN.z - 30, 20, 74, 20, 0, [240, 234, 220], [84, 96, 120]);
  const spireBase = cam.project([TOWN.x - 40, TOWN.elev + 82, TOWN.z - 30]);
  const spireTip = cam.project([TOWN.x - 40, TOWN.elev + 128, TOWN.z - 30]);
  if (spireBase && spireTip) {
    ctx.beginPath();
    ctx.moveTo(spireBase.x - 11 * spireBase.s, spireBase.y);
    ctx.lineTo(spireTip.x, spireTip.y);
    ctx.lineTo(spireBase.x + 11 * spireBase.s, spireBase.y);
    ctx.closePath();
    ctx.fillStyle = '#54607a';
    ctx.fill();
  }
  const lx = 1010, lz = 880, ly = Math.max(2, groundHeight(lx, lz));
  for (let i = 0; i < 4; i++) {
    drawBox(ctx, cam, lx, ly + i * 17, lz, 17 - i * 1.6, 17, 17 - i * 1.6, 0.4,
      i % 2 ? [214, 62, 54] : [246, 246, 240], [60, 66, 78]);
  }
}

// ------------------------------------------------------- trees, boats, clouds
export function drawTrees(ctx, cam, trees) {
  const visible = [];
  for (const tr of trees) {
    const d = Math.hypot(tr.x - cam.pos[0], tr.z - cam.pos[2]);
    if (d < 1750) visible.push({ tr, d });
  }
  visible.sort((a, b) => b.d - a.d);
  for (const { tr, d } of visible) {
    const base = cam.project([tr.x, tr.y, tr.z]);
    const top = cam.project([tr.x, tr.y + 26 * tr.s, tr.z]);
    if (!base || !top) continue;
    const wHalf = Math.max(1.1, 8.5 * tr.s * base.s);
    const green = fogged(shade([34 + tr.tone * 26, 96 + tr.tone * 34, 54], 0.8 + tr.tone * 0.35), d);
    ctx.beginPath(); // two stacked pine cones
    ctx.moveTo(base.x - wHalf, base.y);
    ctx.lineTo(top.x, top.y);
    ctx.lineTo(base.x + wHalf, base.y);
    ctx.closePath();
    ctx.fillStyle = css(green);
    ctx.fill();
    ctx.beginPath();
    const midY = base.y + (top.y - base.y) * 0.42;
    ctx.moveTo(base.x - wHalf * 0.72, midY);
    ctx.lineTo(top.x, top.y - (base.y - top.y) * 0.12);
    ctx.lineTo(base.x + wHalf * 0.72, midY);
    ctx.closePath();
    ctx.fillStyle = css(shade(green, 1.14));
    ctx.fill();
  }
}

export function drawBoats(ctx, cam, boats, t) {
  for (const b of boats) {
    const p = cam.project([b.x, 2, b.z]);
    if (!p || p.z > 3200) continue;
    const s = Math.max(2, 26 * p.s);
    ctx.beginPath(); // hull + white sail, bobbing on the swell
    ctx.moveTo(p.x - s, p.y);
    ctx.lineTo(p.x + s, p.y);
    ctx.lineTo(p.x + s * 0.6, p.y + s * 0.34);
    ctx.lineTo(p.x - s * 0.6, p.y + s * 0.34);
    ctx.closePath();
    ctx.fillStyle = b.tone > 0.5 ? '#8a4b3a' : '#33566e';
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - s * 1.7 + Math.sin(t + b.tone * 9) * s * 0.05);
    ctx.lineTo(p.x, p.y);
    ctx.lineTo(p.x + s * 0.85, p.y);
    ctx.closePath();
    ctx.fillStyle = 'rgba(252,250,244,0.95)';
    ctx.fill();
  }
}

export function drawClouds(ctx, cam, clouds, t) {
  const sorted = clouds
    .map((c) => ({ c, x: c.x + ((t * c.drift) % 800), d: 0 }))
    .map((e) => ({ ...e, d: Math.hypot(e.x - cam.pos[0], e.c.z - cam.pos[2]) }))
    .filter((e) => e.d < 5200)
    .sort((a, b) => b.d - a.d);
  for (const { c, x, d } of sorted) {
    const p = cam.project([x, c.y, c.z]);
    if (!p) continue;
    const alpha = clamp(0.66 - d / 9000, 0.16, 0.66);
    for (let i = 0; i < c.puffs; i++) {
      const off = (i - (c.puffs - 1) / 2) * c.s * 0.52;
      const lift = Math.sin(c.seed + i * 1.7) * c.s * 0.14;
      const q = cam.project([x + off, c.y + lift, c.z]);
      if (!q) continue;
      const rx = c.s * (0.46 + 0.13 * Math.sin(c.seed + i * 2.3)) * q.s;
      const ry = rx * 0.42;
      const grad = ctx.createRadialGradient(q.x, q.y - ry * 0.4, rx * 0.1, q.x, q.y, rx);
      grad.addColorStop(0, `rgba(255,252,246,${alpha})`);
      grad.addColorStop(0.7, `rgba(253,244,232,${alpha * 0.85})`);
      grad.addColorStop(1, 'rgba(246,214,196,0)');
      ctx.beginPath();
      ctx.ellipse(q.x, q.y, rx, ry, 0, 0, TAU);
      ctx.fillStyle = grad;
      ctx.fill();
    }
  }
}

// --------------------------------------------------------------------- rings
// A ring is a glowing torus: two offset circles (front/back rims) joined by
// spokes, with orbiting sparkles on the active gate. The next gate burns
// gold, later gates are cyan ghosts, cleared gates fade to green embers.
export function drawRing(ctx, cam, ring, state, t, heading) {
  const centre = cam.project([ring.x, ring.y, ring.z]);
  if (!centre) return;
  // Ring plane faces the course direction: use the player's heading for the
  // active gate (it always faces you) and a fixed facing for the rest.
  const face = state === 'next' ? heading : Math.atan2(ring.x, -ring.z);
  const right = [Math.cos(face), 0, Math.sin(face)];
  const seg = 40;
  const rim = (lift) => {
    const pts = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * TAU;
      const px = ring.x + right[0] * Math.cos(a) * ring.r;
      const pz = ring.z + right[2] * Math.cos(a) * ring.r;
      const py = ring.y + Math.sin(a) * ring.r + lift;
      pts.push(cam.project([px, py, pz]));
    }
    return pts;
  };
  const colours = {
    next: ['#ffd94d', 'rgba(255,180,60,0.30)'],
    later: ['rgba(103,232,249,0.52)', 'rgba(103,232,249,0.07)'],
    done: ['rgba(110,255,170,0.20)', 'rgba(110,255,170,0.04)'],
  }[state];
  const pulse = state === 'next' ? 1 + Math.sin(t * 4.2) * 0.05 : 1;
  for (const [lift, width, colour] of [[0, 7 * pulse, colours[1]], [0, 3.2 * pulse, colours[0]]]) {
    const pts = rim(lift);
    ctx.beginPath();
    let started = false;
    for (const p of pts) {
      if (!p) { started = false; continue; }
      if (!started) { ctx.moveTo(p.x, p.y); started = true; } else ctx.lineTo(p.x, p.y);
    }
    ctx.strokeStyle = colour;
    ctx.lineWidth = Math.max(1.2, width * centre.s * 0.95);
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  if (state === 'next') {
    for (let i = 0; i < 10; i++) { // sparkles racing around the rim
      const a = t * 1.9 + (i / 10) * TAU;
      const p = cam.project([
        ring.x + right[0] * Math.cos(a) * ring.r,
        ring.y + Math.sin(a) * ring.r,
        ring.z + right[2] * Math.cos(a) * ring.r,
      ]);
      if (!p) continue;
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(1.6, 0.17 * p.s), 0, TAU);
      ctx.fillStyle = '#fff3c4';
      ctx.fill();
    }
    if (ring.star) drawStar(ctx, centre.x, centre.y, Math.max(7, ring.r * 0.34 * centre.s), t);
  }
}

export function drawStar(ctx, x, y, r, t) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.sin(t * 2) * 0.35);
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const rr = i % 2 ? r * 0.45 : r;
    const a = (i / 10) * TAU - Math.PI / 2;
    const px = Math.cos(a) * rr, py = Math.sin(a) * rr;
    if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fillStyle = '#ffe066';
  ctx.shadowColor = 'rgba(255,200,60,0.9)';
  ctx.shadowBlur = 18;
  ctx.fill();
  ctx.restore();
}

// ------------------------------------------------------------------ aircraft
// The Skimmer: a crimson-and-cream low-wing prop plane built from ~30 shaded
// polygons in aircraft space (x right, y up, z toward the tail), transformed
// by heading/pitch/roll each frame. Spinning prop disc, glass canopy, wheel
// spats, nav lights and a boost flame sell the motion.
export function drawPlane(ctx, cam, plane, t) {
  const { f, r, u } = basis(plane.heading, plane.pitch, plane.roll);
  const origin = [plane.x, plane.y, plane.z];
  const toWorld = ([lx, ly, lz]) => [
    origin[0] + r[0] * lx + u[0] * ly - f[0] * lz,
    origin[1] + r[1] * lx + u[1] * ly - f[1] * lz,
    origin[2] + r[2] * lx + u[2] * ly - f[2] * lz,
  ];
  const P = (pt) => cam.project(toWorld(pt));
  const CRIMSON = [196, 44, 52], CREAM = [250, 240, 222], TEAL = [18, 128, 140];
  const DARK = [52, 58, 70], GLASS = [140, 216, 240];
  const faces = [];
  const face = (pts, colour, k = 1) => {
    const sp = pts.map(P);
    if (sp.some((p) => !p)) return;
    faces.push({ pts: sp, z: sp.reduce((s, p) => s + p.z, 0) / sp.length, fill: css(shade(colour, k)) });
  };
  const W = 8.6; // half wingspan
  // Main wing (top cream with crimson tips, underside shaded), slight dihedral.
  for (const side of [1, -1]) {
    face([[side * 0.9, -0.25, -0.9], [side * W, 0.55, 0.4], [side * W, 0.55, 2.5], [side * 0.9, -0.25, 2.1]], CREAM, 1.02);
    face([[side * (W - 1.7), 0.42, 0.18], [side * W, 0.55, 0.4], [side * W, 0.55, 2.5], [side * (W - 1.7), 0.42, 2.42]], CRIMSON, 1.05);
    face([[side * 0.9, -0.55, -0.9], [side * 0.9, -0.55, 2.1], [side * W, 0.3, 2.5], [side * W, 0.3, 0.4]], CREAM, 0.62);
    // Aileron that deflects with roll input.
    const defl = plane.aileron * side * 0.55;
    face([[side * 4.6, 0.18, 2.15], [side * 7.9, 0.48, 2.45], [side * 7.9, 0.48 + defl, 3.25], [side * 4.6, 0.18 + defl, 3.0]], TEAL, 0.95);
    // Wheel spat + strut.
    face([[side * 2.2, -1.5, 0.2], [side * 2.2, -2.5, 0.9], [side * 2.2, -2.5, 2.0], [side * 2.2, -1.5, 2.2]], CRIMSON, 0.8);
  }
  // Fuselage: a tapered octagonal tube from spinner to tail.
  const sections = [
    { z: -5.4, r: 0.55, y: 0.15 }, { z: -4.2, r: 1.25, y: 0.1 }, { z: -1.6, r: 1.5, y: 0.25 },
    { z: 1.6, r: 1.35, y: 0.4 }, { z: 4.6, r: 0.85, y: 0.65 }, { z: 7.0, r: 0.34, y: 0.95 },
  ];
  const ringPt = (s, a) => [Math.cos(a) * s.r, s.y + Math.sin(a) * s.r, s.z];
  for (let i = 0; i < sections.length - 1; i++) {
    for (let k = 0; k < 8; k++) {
      const a0 = (k / 8) * TAU, a1 = ((k + 1) / 8) * TAU;
      const topness = Math.sin((a0 + a1) / 2);
      const colour = topness > 0.45 ? CRIMSON : topness < -0.45 ? CREAM : TEAL;
      face([ringPt(sections[i], a0), ringPt(sections[i], a1), ringPt(sections[i + 1], a1), ringPt(sections[i + 1], a0)],
        colour, 0.72 + 0.4 * Math.max(0, topness));
    }
  }
  // Canopy bubble with a sun glint.
  face([[-0.95, 1.15, -1.7], [0.95, 1.15, -1.7], [0.8, 1.35, 1.5], [-0.8, 1.35, 1.5]], GLASS, 1.1);
  face([[-0.95, 1.15, -1.7], [-0.8, 1.35, 1.5], [-0.35, 2.05, 0.9], [-0.4, 2.0, -0.9]], GLASS, 0.92);
  face([[0.95, 1.15, -1.7], [0.4, 2.0, -0.9], [0.35, 2.05, 0.9], [0.8, 1.35, 1.5]], GLASS, 1.22);
  face([[-0.4, 2.0, -0.9], [0.4, 2.0, -0.9], [0.35, 2.05, 0.9], [-0.35, 2.05, 0.9]], [205, 242, 255], 1.15);
  // Tail: fin, rudder, stabilisers (elevator deflects with pitch input).
  face([[0, 0.9, 4.9], [0, 3.6, 6.1], [0, 3.7, 7.1], [0, 0.95, 7.05]], CRIMSON, 0.98);
  face([[0, 1.1, 6.6], [0, 3.65, 7.05], [0, 3.7, 7.6], [0, 1.0, 7.5]], TEAL, 0.85);
  for (const side of [1, -1]) {
    face([[side * 0.3, 1.0, 5.6], [side * 3.4, 1.25, 6.3], [side * 3.4, 1.25, 7.4], [side * 0.3, 1.0, 7.2]], CREAM, 1.0);
    const ed = plane.elevator * 0.5;
    face([[side * 0.3, 1.0, 7.2], [side * 3.4, 1.25, 7.4], [side * 3.4, 1.25 + ed, 8.15], [side * 0.3, 1.0 + ed, 8.0]], CRIMSON, 0.95);
  }
  faces.sort((a, b) => b.z - a.z);
  for (const fc of faces) poly(ctx, fc.pts, fc.fill);

  // Propeller: blurred disc + two blades strobing through it.
  const hub = P([0, 0.15, -5.7]);
  const tipT = P([0, 3.1, -5.7]), tipR = P([3.1, 0.15, -5.7]);
  if (hub && tipT && tipR) {
    const rx = Math.abs(tipR.x - hub.x), ry = Math.abs(tipT.y - hub.y);
    ctx.beginPath();
    ctx.ellipse(hub.x, hub.y, Math.max(rx, 2), Math.max(ry, 2), 0, 0, TAU);
    ctx.fillStyle = 'rgba(40,44,54,0.20)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,240,230,0.35)';
    ctx.lineWidth = 2;
    ctx.stroke();
    const a = t * 46;
    ctx.strokeStyle = 'rgba(30,32,40,0.75)';
    ctx.lineWidth = Math.max(2, 0.24 * hub.s);
    ctx.beginPath();
    ctx.moveTo(hub.x - Math.cos(a) * rx, hub.y - Math.sin(a) * ry);
    ctx.lineTo(hub.x + Math.cos(a) * rx, hub.y + Math.sin(a) * ry);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(hub.x, hub.y, Math.max(2.5, 0.34 * hub.s), 0, TAU);
    ctx.fillStyle = '#c22c34';
    ctx.fill();
  }
  // Nav lights (red port, green starboard, white tail) + boost flame.
  const light = (pt, colour) => {
    const p = P(pt);
    if (!p) return;
    ctx.beginPath();
    ctx.arc(p.x, p.y, Math.max(2, 0.17 * p.s), 0, TAU);
    ctx.fillStyle = colour;
    ctx.shadowColor = colour;
    ctx.shadowBlur = 9;
    ctx.fill();
    ctx.shadowBlur = 0;
  };
  light([-W, 0.55, 1.4], '#ff4455');
  light([W, 0.55, 1.4], '#33ff88');
  light([0, 1.0, 7.6], '#ffffff');
  if (plane.boosting) {
    const tail = P([0, 0.55, 7.4]);
    const flameTip = P([0, 0.55, 12.5 + Math.sin(t * 40) * 1.6]);
    if (tail && flameTip) {
      const grad = ctx.createLinearGradient(tail.x, tail.y, flameTip.x, flameTip.y);
      grad.addColorStop(0, 'rgba(255,240,190,0.95)');
      grad.addColorStop(0.4, 'rgba(255,150,60,0.8)');
      grad.addColorStop(1, 'rgba(255,80,40,0)');
      ctx.beginPath();
      ctx.moveTo(tail.x - 0.4 * tail.s, tail.y);
      ctx.lineTo(flameTip.x, flameTip.y);
      ctx.lineTo(tail.x + 0.4 * tail.s, tail.y);
      ctx.closePath();
      ctx.fillStyle = grad;
      ctx.fill();
    }
  }
  // Soft shadow blob on the ground below, for height judgement.
  const gy = Math.max(1.5, groundHeight(plane.x, plane.z));
  const sh = cam.project([plane.x + 14, gy, plane.z + 9]);
  if (sh && plane.y - gy < 420) {
    ctx.beginPath();
    ctx.ellipse(sh.x, sh.y, Math.max(6, W * 1.15 * sh.s), Math.max(2.5, 3.4 * sh.s), 0, 0, TAU);
    ctx.fillStyle = `rgba(10,24,20,${clamp(0.34 - (plane.y - gy) / 1400, 0.05, 0.34)})`;
    ctx.fill();
  }
}

/** Cockpit frame for the first-person camera: pillars, glareshield, mirror. */
export function drawCockpit(ctx, w, h) {
  ctx.fillStyle = '#141c28';
  ctx.beginPath(); // left + right pillars and roof arc
  ctx.moveTo(0, 0); ctx.lineTo(w * 0.16, 0); ctx.lineTo(w * 0.055, h * 0.72); ctx.lineTo(0, h * 0.78);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(w, 0); ctx.lineTo(w * 0.84, 0); ctx.lineTo(w * 0.945, h * 0.72); ctx.lineTo(w, h * 0.78);
  ctx.closePath(); ctx.fill();
  ctx.fillRect(0, 0, w, h * 0.045);
  ctx.fillStyle = 'rgba(103,232,249,0.16)'; // canopy reflections
  ctx.beginPath();
  ctx.moveTo(w * 0.18, 0); ctx.lineTo(w * 0.34, 0); ctx.lineTo(w * 0.2, h * 0.6); ctx.lineTo(w * 0.12, h * 0.6);
  ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(w * 0.66, 0); ctx.lineTo(w * 0.8, 0); ctx.lineTo(w * 0.88, h * 0.6); ctx.lineTo(w * 0.8, h * 0.6);
  ctx.closePath(); ctx.fill();
}
