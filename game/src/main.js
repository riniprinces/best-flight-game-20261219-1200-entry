// main.js — Aurora Skimmer: Ring Runner, game state, flight model and loop.
//
// You are the pilot of a crimson prop plane over a golden-hour island.
// Thread each glowing gate in order (gold is next, cyan are waiting, green
// are cleared), snatch the stars, mind the fuel gauge, then land northbound
// on the home runway. Three courses, chase or cockpit camera, keyboard and
// mouse steering, synthesised engine/wind audio — all offline, no assets.
//
// Deterministic screenshot modes (used for the entry's screenshots and handy
// for testing):  ?shot=start|play|ring|land|end&seed=1  freezes the sim in a
// staged pose; without ?shot= the menu flies a scenic autopilot circuit.

import { COURSES, SPAWN, RUNWAY, buildCourse, buildScenery, groundHeight, onRunway } from './world.js';
import { makeCamera, basis, drawSkySea, drawTerrain, drawRunway, drawTown, drawTrees, drawBoats, drawClouds, drawRing, drawPlane, drawCockpit } from './render.js';
import { drawHud } from './hud.js';
import { FlightAudio } from './audio.js';

const W = 1280, H = 800; // logical stage; the canvas scales to the window
const canvas = document.getElementById('sky');
const ctx = canvas.getContext('2d');
const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') ?? 1) || 1;
const shot = params.get('shot');
const audio = new FlightAudio();
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;

const scenery = buildScenery(seed);
const st = {
  mode: 'menu', // menu | play | pause | win | crash
  help: false, muted: false, camera: 'chase',
  courses: COURSES, courseIdx: 0, course: COURSES[0],
  rings: [], nextIdx: 0, cleared: 0,
  score: 0, time: 0, combo: 0, comboT: 0, t: 0,
  message: '', messageT: 0, endReason: '', stalling: false,
  best: Number(localStorage.getItem('aurora-skimmer-best') ?? 0) || 0,
  plane: freshPlane(),
};

function freshPlane() {
  return {
    x: SPAWN.x, y: SPAWN.y, z: SPAWN.z, heading: SPAWN.heading,
    pitch: 0.02, roll: 0, speed: SPAWN.speed, vy: 0,
    throttle: 0.72, fuel: 100, flaps: false, boosting: false,
    aileron: 0, elevator: 0,
  };
}

function loadCourse(idx) {
  st.courseIdx = idx;
  st.course = COURSES[idx];
  st.rings = buildCourse(st.course, seed);
  st.nextIdx = 0;
  st.cleared = 0;
}

function say(message, seconds = 2.6) {
  st.message = message;
  st.messageT = seconds;
}

function startFlight() {
  loadCourse(st.courseIdx);
  st.plane = freshPlane();
  st.plane.fuel = st.course.fuel;
  st.score = 0; st.time = 0; st.combo = 0; st.comboT = 0;
  st.mode = 'play';
  st.help = false;
  say(`${st.course.name} course — follow the gold gate!`, 3.2);
  audio.unlock();
  audio.click();
}

function endFlight(won, reason) {
  st.mode = won ? 'win' : 'crash';
  st.endReason = reason;
  if (won) {
    const bonus = Math.round(st.plane.fuel) * 20 + Math.max(0, Math.round(240 - st.time)) * 10;
    st.score += bonus;
    say(`Landing bonus +${bonus.toLocaleString('en-US')}`, 4);
    audio.touchdown();
  } else {
    audio.crash();
  }
  if (st.score > st.best) {
    st.best = st.score;
    try { localStorage.setItem('aurora-skimmer-best', String(st.best)); } catch { /* private mode */ }
  }
}

// -------------------------------------------------------------------- input
const keys = new Set();
const mouse = { down: false, x: W / 2, y: H / 2 };
addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(k)) e.preventDefault();
  keys.add(k);
  audio.unlock();
  if (k === 'h') st.help = !st.help;
  if (k === 'm') { st.muted = audio.toggleMute(); say(st.muted ? 'Sound off' : 'Sound on', 1.2); }
  if (k === 'c' && st.mode === 'play') {
    st.camera = st.camera === 'chase' ? 'cockpit' : 'chase';
    say(st.camera === 'cockpit' ? 'Cockpit camera' : 'Chase camera', 1.4);
  }
  if (k === 'f' && st.mode === 'play') {
    st.plane.flaps = !st.plane.flaps;
    say(st.plane.flaps ? 'Flaps down — slower, steadier' : 'Flaps up', 1.4);
  }
  if (['1', '2', '3'].includes(k) && st.mode === 'menu') {
    loadCourse(Number(k) - 1);
    audio.click();
  }
  if (k === 'enter') {
    if (st.mode === 'menu' || st.mode === 'win' || st.mode === 'crash') startFlight();
  }
  if (k === 'p') {
    if (st.mode === 'play') st.mode = 'pause';
    else if (st.mode === 'pause') st.mode = 'play';
  }
  if (k === 'r' && (st.mode === 'play' || st.mode === 'pause' || st.mode === 'win' || st.mode === 'crash')) startFlight();
  if (k === 'escape') {
    if (st.help) st.help = false;
    else if (st.mode !== 'menu') { st.mode = 'menu'; loadCourse(st.courseIdx); }
  }
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointerdown', (e) => {
  audio.unlock();
  const rect = canvas.getBoundingClientRect();
  mouse.x = ((e.clientX - rect.left) / rect.width) * W;
  mouse.y = ((e.clientY - rect.top) / rect.height) * H;
  mouse.down = true;
  if (st.mode === 'menu') {
    // Clicking a course card selects it; clicking elsewhere takes off.
    const cardW = 300, gap = 22, x0 = W / 2 - (cardW * 3 + gap * 2) / 2;
    const y0 = H - 122 - 100 - 40;
    if (mouse.y > y0 && mouse.y < y0 + 100 && mouse.x > x0 && mouse.x < x0 + cardW * 3 + gap * 2) {
      loadCourse(clamp(Math.floor((mouse.x - x0) / (cardW + gap)), 0, 2));
      audio.click();
    } else if (!st.help) startFlight();
  } else if (st.mode === 'win' || st.mode === 'crash') startFlight();
});
addEventListener('pointerup', () => { mouse.down = false; });
canvas.addEventListener('pointermove', (e) => {
  const rect = canvas.getBoundingClientRect();
  mouse.x = ((e.clientX - rect.left) / rect.width) * W;
  mouse.y = ((e.clientY - rect.top) / rect.height) * H;
});

// ---------------------------------------------------------------- flight sim
function stepFlight(dt) {
  const p = st.plane;
  st.time += dt;
  st.comboT -= dt;
  if (st.comboT <= 0) st.combo = 0;

  // Controls: keyboard axes, blended with hold-and-steer mouse.
  let rollIn = (keys.has('arrowright') || keys.has('d') ? 1 : 0) - (keys.has('arrowleft') || keys.has('a') ? 1 : 0);
  let pitchIn = (keys.has('arrowup') ? 1 : 0) - (keys.has('arrowdown') ? 1 : 0);
  if (mouse.down && st.mode === 'play') {
    rollIn = clamp((mouse.x - W / 2) / (W * 0.32), -1, 1);
    pitchIn = clamp((H * 0.44 - mouse.y) / (H * 0.3), -1, 1);
  }
  p.aileron = lerp(p.aileron, rollIn, 1 - Math.exp(-dt * 9));
  p.elevator = lerp(p.elevator, pitchIn, 1 - Math.exp(-dt * 9));
  if (keys.has('w')) p.throttle = clamp(p.throttle + dt * 0.55, 0, 1);
  if (keys.has('s')) p.throttle = clamp(p.throttle - dt * 0.65, 0, 1);
  p.boosting = keys.has('shift') && p.fuel > 0.5;
  const braking = keys.has(' ');

  // Attitude: roll chases the stick, bank turns the nose, pitch is direct
  // with a gentle return to level when hands-off.
  p.roll = lerp(p.roll, rollIn * 1.08, 1 - Math.exp(-dt * 3.4));
  p.heading += Math.tan(clamp(p.roll, -1.25, 1.25)) * (19 / Math.max(34, p.speed)) * dt;
  p.pitch = clamp(p.pitch + pitchIn * dt * 0.85, -0.68, 0.68);
  if (pitchIn === 0) p.pitch = lerp(p.pitch, 0.01, 1 - Math.exp(-dt * 0.55));

  // Energy: throttle sets a target speed, climbing bleeds it, diving gains.
  const stallSpeed = p.flaps ? 29 : 36;
  let target = 26 + p.throttle * 94 + (p.boosting ? 36 : 0) - (p.flaps ? 13 : 0);
  if (p.fuel <= 0) target = 30;
  if (braking) target = Math.min(target, 38);
  target -= Math.sin(p.pitch) * 34;
  p.speed = lerp(p.speed, Math.max(18, target), 1 - Math.exp(-dt * 0.62));
  st.stalling = p.speed < stallSpeed;
  if (st.stalling) {
    p.pitch = clamp(p.pitch - dt * 0.5, -0.68, 0.68); // nose drops
    if (Math.floor(st.t * 1.4) !== Math.floor((st.t - dt) * 1.4)) audio.warning();
  }
  p.fuel = Math.max(0, p.fuel - dt * (0.14 + p.throttle * 0.42 + (p.boosting ? 1.15 : 0)));
  if (p.fuel === 0 && p.throttle > 0) { p.throttle = 0; say('Out of fuel — glide her home!', 3.4); }

  // Integrate along the flight path, with stall sink.
  const { f } = basis(p.heading, p.pitch, 0);
  const sink = st.stalling ? (stallSpeed - p.speed) * 0.55 : 0;
  p.vy = f[1] * p.speed - sink;
  p.x += f[0] * p.speed * dt;
  p.y += p.vy * dt;
  p.z += f[2] * p.speed * dt;
  p.y = Math.min(p.y, 950);
  if (Math.hypot(p.x, p.z) > 4300) say('Turn back — the island is behind you!', 1.6);

  checkGate();
  checkGround();
}

function checkGate() {
  const ring = st.rings[st.nextIdx];
  if (!ring) return;
  const p = st.plane;
  const d = Math.hypot(p.x - ring.x, p.y - ring.y, p.z - ring.z);
  if (d > ring.r * 0.95) return;
  ring.done = true;
  st.cleared++;
  st.nextIdx++;
  st.combo = st.comboT > 0 ? st.combo + 1 : 1;
  st.comboT = 14;
  const gained = 1000 + (st.combo - 1) * 150 + (ring.star ? 500 : 0);
  st.score += gained;
  audio.ring(st.combo);
  if (ring.star) audio.star();
  if (st.nextIdx >= st.rings.length) say('All gates clear — land on the runway, heading north!', 4);
  else if (ring.star) say(`Star gate! +${gained.toLocaleString('en-US')}`, 2.2);
  else say(`Gate ${st.cleared} clear! +${gained.toLocaleString('en-US')}${st.combo > 1 ? ` · combo x${st.combo}` : ''}`, 2.2);
}

function checkGround() {
  const p = st.plane;
  const gy = Math.max(0, groundHeight(p.x, p.z));
  if (p.y > gy + 2.4) return;
  const headingErr = Math.abs(((p.heading % (Math.PI * 2)) + Math.PI * 3) % (Math.PI * 2) - Math.PI);
  if (onRunway(p.x, p.z, 4)) {
    if (p.vy < -8.5) return endFlight(false, 'You slammed into the runway. Flare earlier, sink slower.');
    if (headingErr > 0.42) return endFlight(false, 'You touched down across the strip and cartwheeled.');
    if (p.speed > 74) return endFlight(false, 'Too hot — you ran off the far end of the runway.');
    if (st.nextIdx >= st.rings.length) {
      const grease = p.vy > -2.2 ? 'A greaser! The tower crew applauds.' : 'Down safe and rolling. Beautiful flight.';
      p.y = gy + 2.4; p.pitch = 0; p.roll = 0;
      return endFlight(true, grease);
    }
    // Early touchdown: roll along the strip and let the player take off again.
    p.y = gy + 2.4; p.pitch = 0; p.roll = 0; p.vy = 0;
    if (st.messageT <= 0) say('The gates come first — throttle up and take off again!', 2.4);
    return;
  }
  if (gy <= 0.5) return endFlight(false, 'You ditched in the bay. The boats will fish you out.');
  return endFlight(false, 'You flew into the island. Watch the altitude tape, pilot.');
}

// ------------------------------------------------------------- menu autopilot
function stepMenu(dt) {
  const p = st.plane;
  const a = st.t * 0.045 + 2.35;
  const radius = 1650;
  p.x = Math.cos(a) * radius;
  p.z = Math.sin(a) * radius;
  p.y = 330 + Math.sin(st.t * 0.21) * 55;
  p.heading = a + Math.PI; // tangent to the circuit, island abeam
  p.roll = 0.34 + Math.sin(st.t * 0.3) * 0.07;
  p.pitch = Math.cos(st.t * 0.21) * 0.05;
  p.speed = 82; p.throttle = 0.74; p.fuel = 100; p.vy = 0;
}

// ------------------------------------------------------- screenshot staging
// ?shot= poses the aircraft and course deterministically, then freezes the
// sim (fixed clock) so screenshots are repeatable renders of the real game.
function stageShot(name) {
  loadCourse(0);
  const p = st.plane;
  st.t = 12.34;
  const ahead = (dist, dy = 0) => ({
    x: p.x + Math.sin(p.heading) * dist,
    y: p.y + dy,
    z: p.z - Math.cos(p.heading) * dist,
  });
  if (name === 'start') {
    st.mode = 'menu';
    Object.assign(p, { x: 1250, y: 345, z: 1560, heading: -0.58, pitch: 0.02, roll: -0.28, speed: 84, throttle: 0.76, fuel: 100 });
  } else if (name === 'play') {
    st.mode = 'play'; st.score = 3650; st.time = 74; st.combo = 3; st.comboT = 9;
    st.cleared = 3; st.nextIdx = 3;
    st.rings.forEach((r, i) => { r.done = i < 3; });
    Object.assign(p, { x: 985, y: 322, z: 1235, heading: -0.72, pitch: 0.04, roll: -0.56, speed: 88, throttle: 0.8, fuel: 76, aileron: -0.8 });
    Object.assign(st.rings[3], ahead(520, 26), { r: 62, star: true });
    Object.assign(st.rings[4], ahead(1150, 90), { r: 62 });
  } else if (name === 'ring') {
    st.mode = 'play'; st.score = 1250; st.time = 38; st.combo = 2; st.comboT = 9;
    st.cleared = 1; st.nextIdx = 1;
    st.rings[0].done = true;
    Object.assign(p, { x: -260, y: 300, z: 1180, heading: -0.24, pitch: 0.03, roll: 0.16, speed: 79, throttle: 0.72, fuel: 88 });
    Object.assign(st.rings[1], ahead(330, 8), { r: 64, star: true });
    Object.assign(st.rings[2], ahead(980, 120), { r: 62 });
    say('Gate 1 clear! +1,250 · combo x2', 2.4);
  } else if (name === 'land') {
    st.mode = 'play'; st.score = 9840; st.time = 168;
    st.cleared = st.rings.length; st.nextIdx = st.rings.length;
    st.rings.forEach((r) => { r.done = true; });
    Object.assign(p, {
      x: RUNWAY.x, y: RUNWAY.elev + 58, z: RUNWAY.z + 625, heading: 0,
      pitch: -0.075, roll: 0.05, speed: 51, throttle: 0.34, fuel: 41, flaps: true, vy: -3.8,
    });
    say('All gates clear — land on the runway, heading north!', 4);
  } else if (name === 'end') {
    st.mode = 'win'; st.score = 12840; st.time = 187; st.best = 12840;
    st.cleared = st.rings.length; st.nextIdx = st.rings.length;
    st.rings.forEach((r) => { r.done = true; });
    st.endReason = 'A greaser! The tower crew applauds.';
    Object.assign(p, { x: RUNWAY.x, y: RUNWAY.elev + 3, z: RUNWAY.z + 60, heading: 0, pitch: 0, roll: 0, speed: 0, throttle: 0, fuel: 41 });
  }
  st.messageT = Math.max(st.messageT, 2.4);
}

// ------------------------------------------------------------------- render
function cameraFor() {
  const p = st.plane;
  if (st.camera === 'cockpit' && st.mode !== 'menu') {
    const { f, u } = basis(p.heading, p.pitch, p.roll);
    return makeCamera(
      [p.x + f[0] * 1.5 + u[0] * 1.9, p.y + f[1] * 1.5 + u[1] * 1.9, p.z + f[2] * 1.5 + u[2] * 1.9],
      p.heading, p.pitch, p.roll, W, H);
  }
  // Chase: behind and above, looking slightly down so the aircraft sits in
  // the lower third with the gate/runway framed ahead of it. The menu pulls
  // back and levels off so the title cards never hide the aeroplane.
  const menu = st.mode === 'menu';
  const back = menu ? 48 : 31, up = menu ? 5 : 10.5;
  const camPos = [
    p.x - Math.sin(p.heading) * back,
    p.y + up - Math.sin(p.pitch) * 12,
    p.z + Math.cos(p.heading) * back,
  ];
  return makeCamera(camPos, p.heading, p.pitch * 0.62 + (menu ? 0.095 : -0.115), p.roll * 0.55, W, H);
}

function render() {
  const cam = cameraFor();
  drawSkySea(ctx, cam, st.t);
  drawTerrain(ctx, cam);
  drawRunway(ctx, cam, st.t, st.nextIdx >= st.rings.length && st.mode === 'play');
  drawTown(ctx, cam, scenery.houses);
  drawTrees(ctx, cam, scenery.trees);
  drawBoats(ctx, cam, scenery.boats, st.t);
  drawClouds(ctx, cam, scenery.clouds, st.t);
  const ringsByDepth = st.rings
    .map((ring, i) => ({ ring, i, d: Math.hypot(ring.x - cam.pos[0], ring.z - cam.pos[2]) }))
    .sort((a, b) => b.d - a.d);
  for (const { ring, i } of ringsByDepth) {
    drawRing(ctx, cam, ring, ring.done ? 'done' : i === st.nextIdx ? 'next' : 'later', st.t, st.plane.heading);
  }
  if (st.camera === 'cockpit' && st.mode !== 'menu') drawCockpit(ctx, W, H);
  else drawPlane(ctx, cam, st.plane, st.t);
  drawHud(ctx, W, H, st, cam);
}

// --------------------------------------------------------------------- loop
function resize() {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const rect = canvas.getBoundingClientRect();
  canvas.width = Math.round(rect.width * dpr);
  canvas.height = Math.round(rect.height * dpr);
}
addEventListener('resize', resize);

loadCourse(0);
if (shot) stageShot(shot);
resize();
render(); // first frame synchronously, so screenshot tools see a full scene

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!shot) {
    st.t += dt;
    if (st.messageT > 0) st.messageT -= dt;
    if (st.mode === 'play') stepFlight(dt);
    else if (st.mode === 'menu') stepMenu(dt);
    else if (st.mode === 'win' && st.plane.speed > 0) { // roll out after touchdown
      st.plane.speed = Math.max(0, st.plane.speed - dt * 9);
      st.plane.z -= st.plane.speed * dt;
    }
    audio.update({
      throttle: st.plane.throttle, speed: st.plane.speed,
      boosting: st.plane.boosting, flying: st.mode === 'play',
    });
  }
  const sx = canvas.width / W, sy = canvas.height / H;
  ctx.setTransform(sx, 0, 0, sy, 0, 0);
  render();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
