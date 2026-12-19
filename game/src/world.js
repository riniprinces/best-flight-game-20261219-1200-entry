// world.js — the island of Aurora Skimmer, described as pure functions.
//
// Everything the player sees is derived from this file: a height field for
// the terrain (coastline, snow-capped peaks, a carved river valley, flattened
// pads for the town and the home runway), a colour rule for every patch of
// ground (beach, patchwork fields, pine forest, rock, snow), and the fixed
// scenery lists (trees, houses, clouds, stars) plus the ring courses.
// All randomness flows from seeded hashes, so a given ?seed= always builds
// the same island and the screenshot modes are perfectly repeatable.

export const SEA = 0;                 // water height; land rises above it
export const WORLD_R = 2600;          // island scenery stays inside this

// The home runway: a north-facing strip on the south-east shore. Heading 0
// means north (-Z) everywhere in this game, so the strip runs along Z.
export const RUNWAY = { x: 720, z: 1080, len: 560, wid: 48, elev: 16, heading: 0 };
export const TOWN = { x: 430, z: 640, r: 300, elev: 24 };

// ---------------------------------------------------------------- utilities
export function mulberry(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (t) => t * t * (3 - 2 * t);

// Deterministic 2-D value noise: hash the lattice, smooth-interpolate.
function hash2(ix, iz) {
  let h = Math.imul(ix, 374761393) + Math.imul(iz, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
function noise2(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = smooth(x - ix), fz = smooth(z - iz);
  return lerp(
    lerp(hash2(ix, iz), hash2(ix + 1, iz), fx),
    lerp(hash2(ix, iz + 1), hash2(ix + 1, iz + 1), fx), fz);
}
function fbm(x, z, octaves) {
  let sum = 0, amp = 0.55, freq = 1, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise2(x * freq, z * freq);
    norm += amp; amp *= 0.5; freq *= 2.13;
  }
  return sum / norm; // 0..1
}

// ------------------------------------------------------------------- island
// Named peaks give the island a recognisable silhouette from every heading:
// a snowy spine in the north-west, a lone volcano cone in the east.
const PEAKS = [
  { x: -780, z: -820, h: 360, r: 640 },
  { x: -420, z: -1150, h: 300, r: 520 },
  { x: -1150, z: -380, h: 285, r: 560 },
  { x: 150, z: -900, h: 240, r: 520 },
  { x: 980, z: -520, h: 310, r: 470 },
  { x: -950, z: 350, h: 210, r: 520 },
  { x: 250, z: 150, h: 150, r: 700 },
];

// The river wanders from the northern peaks down to the south-west bay.
export const riverX = (z) => -520 + 330 * Math.sin(z / 640) + 120 * Math.sin(z / 231 + 1.7);

/** Terrain height at (x, z). Negative is seabed. */
export function groundHeight(x, z) {
  const d = Math.hypot(x, z);
  // Island dome with a ragged coastline: the falloff radius wobbles by angle.
  const ang = Math.atan2(z, x);
  const coast = 1750 + 330 * Math.sin(ang * 3 + 1.2) + 190 * Math.sin(ang * 7 - 0.6);
  let h = 150 * Math.exp(-((d / (coast * 0.72)) ** 2)) - 26 * smooth(clamp((d - coast) / 700, 0, 1));
  for (const p of PEAKS) {
    const pd = Math.hypot(x - p.x, z - p.z);
    h += p.h * Math.exp(-((pd / p.r) ** 2));
  }
  // Rolling detail, stronger inland, fading out under the sea.
  const inland = clamp((h + 10) / 90, 0, 1);
  h += (fbm(x / 420 + 9, z / 420 + 3, 4) - 0.5) * 92 * inland;
  h += (fbm(x / 110 + 31, z / 110 + 7, 3) - 0.5) * 17 * inland;
  // Carve the river valley where the land is low enough to hold water.
  const rd = Math.abs(x - riverX(z));
  if (rd < 130 && h > 2 && h < 190) {
    const carve = smooth(clamp(1 - rd / 130, 0, 1));
    h = lerp(h, Math.min(h, 3.5), carve * 0.92);
  }
  // Flatten pads: the town terrace and the runway bench blend into the hills.
  h = blendPad(h, x, z, TOWN.x, TOWN.z, TOWN.r, TOWN.elev);
  h = blendPad(h, x, z, RUNWAY.x, RUNWAY.z, 430, RUNWAY.elev);
  // A causeway of shallows toward the south-east so the approach is over water.
  if (z > 1500) h = Math.min(h, lerp(h, -14, smooth(clamp((z - 1500) / 500, 0, 1))));
  return h;
}

function blendPad(h, x, z, cx, cz, r, elev) {
  const d = Math.hypot(x - cx, z - cz);
  if (d > r) return h;
  const t = smooth(clamp(1 - d / r, 0, 1));
  return lerp(h, elev + (fbm(x / 300, z / 300, 2) - 0.5) * 4, Math.min(1, t * 1.6));
}

/** Is (x, z) on the runway strip (with a small margin)? */
export function onRunway(x, z, margin = 0) {
  return Math.abs(x - RUNWAY.x) <= RUNWAY.wid / 2 + margin &&
         Math.abs(z - RUNWAY.z) <= RUNWAY.len / 2 + margin;
}

// --------------------------------------------------------------- ground tint
// Colour is a function of height, patch noise and distance to the river, so
// the mesh reads as beach -> fields -> forest -> rock -> snow with no texture.
const PALETTE = {
  sand: [232, 205, 150], grass: [104, 168, 84], meadow: [146, 190, 92],
  wheat: [216, 184, 96], plough: [150, 108, 72], forest: [52, 110, 66],
  pine: [36, 88, 62], rock: [128, 116, 108], cliff: [104, 94, 90],
  snow: [246, 250, 255], river: [64, 150, 196], seabed: [92, 150, 158],
};
const mix = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

export function groundColor(x, z, h, slope) {
  if (h < 1.2) return mix(PALETTE.seabed, PALETTE.sand, clamp((h + 16) / 17, 0, 1));
  const rd = Math.abs(x - riverX(z));
  if (rd < 34 && h < 26) return PALETTE.river;
  if (h < 7) return mix(PALETTE.sand, PALETTE.grass, clamp((h - 3) / 5, 0, 1));
  // Patchwork farmland on the gentle lowlands: big hashed cells, soft edges.
  let c;
  if (h < 98 && slope < 0.52) {
    const cell = hash2(Math.floor(x / 195), Math.floor(z / 195));
    const field = cell < 0.34 ? PALETTE.wheat : cell < 0.58 ? PALETTE.meadow
      : cell < 0.76 ? PALETTE.plough : PALETTE.grass;
    c = mix(field, PALETTE.grass, 0.42 + 0.34 * fbm(x / 160, z / 160, 2));
  } else {
    const woods = fbm(x / 260 + 51, z / 260 + 17, 3);
    c = mix(PALETTE.grass, woods > 0.52 ? PALETTE.forest : PALETTE.meadow,
      clamp((woods - 0.34) * 2.4, 0, 1));
    if (h > 120) c = mix(c, PALETTE.pine, clamp((h - 120) / 90, 0, 0.8));
  }
  if (slope > 0.75) c = mix(c, PALETTE.cliff, clamp((slope - 0.75) * 1.5, 0, 0.9));
  const townD = Math.hypot(x - TOWN.x, z - TOWN.z);
  if (townD < 320) c = mix([172, 162, 146], c, clamp((townD - 200) / 120, 0, 1)); // town pavement
  if (h > 248) c = mix(c, PALETTE.rock, clamp((h - 248) / 62, 0, 1));
  if (h > 306) c = mix(c, PALETTE.snow, clamp((h - 306) / 48, 0, 1));
  return c;
}

// ------------------------------------------------------------------ scenery
// Scenery is generated once per seed. Counts are tuned so the painter's
// algorithm stays at 60 fps while the island still feels inhabited.
export function buildScenery(seed) {
  const rng = mulberry(seed * 7919 + 13);
  const trees = [];
  for (let i = 0; i < 2600 && trees.length < 950; i++) {
    const x = (rng() * 2 - 1) * 1900, z = (rng() * 2 - 1) * 1900;
    const h = groundHeight(x, z);
    if (h < 9 || h > 175) continue;
    if (Math.hypot(x - TOWN.x, z - TOWN.z) < 330) continue;
    if (onRunway(x, z, 90)) continue;
    if (Math.abs(x - riverX(z)) < 60) continue;
    if (fbm(x / 260 + 51, z / 260 + 17, 3) < 0.46 && rng() < 0.75) continue;
    trees.push({ x, z, y: h, s: 0.75 + rng() * 0.9, tone: rng() });
  }
  // The town: pastel houses on a loose grid above the harbour, plus a church
  // tower and a lighthouse on the point — landmarks you can navigate by.
  const houses = [];
  for (let i = 0; i < 130; i++) {
    const a = rng() * Math.PI * 2, r = Math.sqrt(rng()) * 265;
    const x = TOWN.x + Math.cos(a) * r, z = TOWN.z + Math.sin(a) * r * 0.82;
    if (onRunway(x, z, 60)) continue;
    houses.push({
      x, z, y: groundHeight(x, z), w: 12 + rng() * 11, d: 11 + rng() * 9,
      h: 9 + rng() * 17, rot: Math.floor(rng() * 4) * Math.PI / 2 + (rng() - 0.5) * 0.3,
      hue: rng(),
    });
  }
  const clouds = [];
  for (let i = 0; i < 64; i++) {
    clouds.push({
      x: (rng() * 2 - 1) * 3400, z: (rng() * 2 - 1) * 3400,
      y: 540 + rng() * 240, s: 62 + rng() * 118, drift: 2 + rng() * 4,
      puffs: 4 + Math.floor(rng() * 4), seed: rng() * 100,
    });
  }
  const boats = [];
  for (let i = 0; i < 9; i++) {
    const a = rng() * Math.PI * 2, r = 1950 + rng() * 650;
    boats.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, rot: rng() * Math.PI * 2, tone: rng() });
  }
  return { trees, houses, clouds, boats };
}

// ------------------------------------------------------------------ courses
// Three courses share one island. Rings sweep around the coast and over the
// peaks so every leg shows different terrain; the last gate always lines the
// player up for the runway approach from the south.
export const COURSES = [
  { id: 'breeze', name: 'Breeze', rings: 8, radius: 62, fuel: 100, blurb: 'Gentle gates over the bay and fields.' },
  { id: 'gale', name: 'Gale', rings: 12, radius: 50, fuel: 92, blurb: 'Tighter gates, a climb over the snowy spine.' },
  { id: 'tempest', name: 'Tempest', rings: 16, radius: 40, fuel: 84, blurb: 'Small gates, low fuel, no room for sightseeing.' },
];

export function buildCourse(course, seed) {
  const rng = mulberry(seed * 104729 + course.rings * 31);
  const rings = [];
  for (let i = 0; i < course.rings; i++) {
    const t = i / course.rings;
    const ang = Math.PI * 0.82 - t * Math.PI * 1.92;      // sweep clockwise round the island
    const rad = 1080 + 360 * Math.sin(t * Math.PI * 2.3 + 0.7) + (rng() - 0.5) * 160;
    const x = Math.cos(ang) * rad, z = Math.sin(ang) * rad;
    const ground = Math.max(0, groundHeight(x, z));
    const y = Math.max(150, ground + 120 + 130 * Math.sin(t * Math.PI * 3.1) ** 2 + rng() * 40);
    rings.push({ x, y, z, r: course.radius, done: false, star: i % 3 === 1 });
  }
  // Final gate: on the extended centreline south of the runway, low and kind.
  rings.push({ x: RUNWAY.x, y: RUNWAY.elev + 95, z: RUNWAY.z + 760, r: course.radius + 14, done: false, star: false, final: true });
  return rings;
}

/** Where a fresh flight begins: south of the island, climbing toward town. */
export const SPAWN = { x: 720, y: 210, z: 2350, heading: 0, speed: 68 };
