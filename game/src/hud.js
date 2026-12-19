// hud.js — everything drawn over the 3-D view in Aurora Skimmer.
//
// Two layers, like a real aeroplane: a head-up display (compass ribbon,
// speed and altitude tapes, flight-path reticle, next-gate arrow) floating
// over the world, and a lit instrument panel along the bottom with an
// artificial horizon, altimeter, airspeed and heading dials, throttle and
// fuel gauges and warning lamps. A circular minimap plots the island, the
// gates and the runway. Menu, help, pause and end screens live here too.

import { RUNWAY, TOWN, groundHeight } from './world.js';

const TAU = Math.PI * 2;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
export const PANEL_H = 122;

const FONT = '"Segoe UI", system-ui, sans-serif';
function text(ctx, str, x, y, size, colour, align = 'center', weight = 700) {
  ctx.font = `${weight} ${size}px ${FONT}`;
  ctx.textAlign = align;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = colour;
  ctx.fillText(str, x, y);
}
function panel(ctx, x, y, w, h, r = 14, fill = 'rgba(7,17,30,0.72)') {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.strokeStyle = 'rgba(103,232,249,0.35)';
  ctx.lineWidth = 1.2;
  ctx.stroke();
}
export const headingDeg = (h) => ((h * 180) / Math.PI % 360 + 360) % 360;
export const knots = (speed) => Math.round(speed * 1.94);
export const feet = (y) => Math.max(0, Math.round(y * 3.28));
const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

// ------------------------------------------------------------------ top bar
function drawTopBar(ctx, w, st) {
  panel(ctx, 16, 14, 330, 58, 14);
  text(ctx, 'SCORE', 36, 32, 12, '#8fd8ef', 'left', 600);
  text(ctx, st.score.toLocaleString('en-US'), 36, 55, 27, '#ffffff', 'left', 800);
  text(ctx, 'TIME', 168, 32, 12, '#8fd8ef', 'left', 600);
  text(ctx, clock(st.time), 168, 55, 27, '#ffffff', 'left', 800);
  text(ctx, 'GATES', 252, 32, 12, '#8fd8ef', 'left', 600);
  text(ctx, `${st.cleared}/${st.rings.length}`, 252, 55, 27, '#ffd94d', 'left', 800);
  if (st.combo > 1) text(ctx, `COMBO x${st.combo}`, 181, 92, 16, '#ffd94d', 'center', 800);
}

// --------------------------------------------------------------- compass etc
function drawCompass(ctx, w, st) {
  const cx = w / 2, y = 40, half = 190;
  panel(ctx, cx - half - 12, 14, half * 2 + 24, 54, 14);
  const hdg = headingDeg(st.plane.heading);
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(cx - half, 18, half * 2, 46, 10);
  ctx.clip();
  for (let d = -60; d <= 60; d += 5) {
    const deg = Math.round((hdg + d) / 5) * 5;
    const x = cx + (deg - hdg) * 3.1;
    if (x < cx - half || x > cx + half) continue;
    const norm = ((deg % 360) + 360) % 360;
    const cardinal = { 0: 'N', 45: 'NE', 90: 'E', 135: 'SE', 180: 'S', 225: 'SW', 270: 'W', 315: 'NW' }[norm];
    ctx.strokeStyle = cardinal ? '#ffd94d' : 'rgba(190,230,245,0.75)';
    ctx.lineWidth = cardinal ? 2.4 : 1.4;
    ctx.beginPath();
    ctx.moveTo(x, 52);
    ctx.lineTo(x, cardinal ? 38 : 45);
    ctx.stroke();
    if (cardinal) text(ctx, cardinal, x, 28, 16, '#ffd94d', 'center', 800);
    else if (norm % 30 === 0) text(ctx, String(norm / 10).padStart(2, '0'), x, 29, 12, '#cfeefb', 'center', 600);
  }
  ctx.restore();
  ctx.beginPath(); // lubber line
  ctx.moveTo(cx - 8, 66); ctx.lineTo(cx + 8, 66); ctx.lineTo(cx, 55);
  ctx.closePath();
  ctx.fillStyle = '#ff5d5d';
  ctx.fill();
  text(ctx, `${String(Math.round(hdg)).padStart(3, '0')}°`, cx, 84, 17, '#ffffff', 'center', 800);
}

function drawTape(ctx, x, cy, value, step, fmt, label, colour) {
  const hgt = 232;
  panel(ctx, x, cy - hgt / 2, 78, hgt, 12, 'rgba(7,17,30,0.55)');
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(x, cy - hgt / 2, 78, hgt, 12);
  ctx.clip();
  const base = Math.round(value / step) * step;
  for (let d = -4; d <= 4; d++) {
    const v = base + d * step;
    if (v < 0) continue;
    const y = cy - (v - value) * (58 / step);
    ctx.strokeStyle = 'rgba(190,230,245,0.8)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(x + 8, y); ctx.lineTo(x + 26, y);
    ctx.stroke();
    text(ctx, fmt(v), x + 52, y, 15, '#dff4ff', 'center', 700);
  }
  ctx.restore();
  // Current-value window with a pointer.
  ctx.beginPath();
  ctx.roundRect(x + 4, cy - 19, 70, 38, 9);
  ctx.fillStyle = 'rgba(4,12,22,0.92)';
  ctx.fill();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 2;
  ctx.stroke();
  text(ctx, fmt(Math.round(value)), x + 39, cy + 1, 21, '#ffffff', 'center', 800);
  text(ctx, label, x + 39, cy - hgt / 2 - 16, 12.5, colour, 'center', 700);
}

function drawReticle(ctx, w, h, st) {
  const cx = w / 2, cy = h * 0.46;
  ctx.strokeStyle = 'rgba(140,255,190,0.92)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 17, 0, TAU);
  ctx.stroke();
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
    ctx.beginPath();
    ctx.moveTo(cx + dx * 24, cy + dy * 24);
    ctx.lineTo(cx + dx * 40, cy + dy * 40);
    ctx.stroke();
  }
  // Pitch ladder ticks that roll with the aircraft.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-st.plane.roll);
  ctx.strokeStyle = 'rgba(140,255,190,0.55)';
  for (const dy of [-64, -32, 32, 64]) {
    const len = dy % 64 === 0 ? 54 : 34;
    ctx.beginPath();
    ctx.moveTo(-len - 46, dy); ctx.lineTo(-46, dy);
    ctx.moveTo(46, dy); ctx.lineTo(len + 46, dy);
    ctx.stroke();
  }
  ctx.restore();
}

/** Arrow + distance to the next gate (or the runway on final). */
function drawGateGuide(ctx, w, h, st, cam) {
  const target = st.rings[st.nextIdx] ?? { x: RUNWAY.x, y: RUNWAY.elev + 40, z: RUNWAY.z };
  const dx = target.x - st.plane.x, dz = target.z - st.plane.z;
  const dist = Math.hypot(dx, dz, target.y - st.plane.y);
  const bearing = Math.atan2(dx, -dz);
  let rel = bearing - st.plane.heading;
  while (rel > Math.PI) rel -= TAU;
  while (rel < -Math.PI) rel += TAU;
  const p = cam.project([target.x, target.y, target.z]);
  const onScreen = p && p.x > 70 && p.x < w - 70 && p.y > 90 && p.y < h - PANEL_H - 40;
  const label = st.nextIdx < st.rings.length
    ? (target.final ? 'FINAL GATE' : `GATE ${st.nextIdx + 1}`)
    : 'LAND ON THE RUNWAY';
  if (onScreen && Math.abs(rel) < 1.1) {
    // Diamond marker hugging the gate itself.
    ctx.save();
    ctx.translate(p.x, p.y - Math.max(46, target.r * p.s + 26));
    ctx.rotate(Math.PI / 4);
    ctx.strokeStyle = '#ffd94d';
    ctx.lineWidth = 3;
    ctx.strokeRect(-10, -10, 20, 20);
    ctx.restore();
    text(ctx, `${label} · ${Math.round(dist)} m`, p.x, p.y - Math.max(46, target.r * p.s + 26) - 26, 16, '#ffe9a8', 'center', 800);
  } else {
    // Edge arrow pointing the way to turn.
    const cx = w / 2, cy = h * 0.44, rx = w * 0.36, ry = h * 0.27;
    const ax = cx + Math.sin(rel) * rx, ay = cy - Math.cos(rel) * ry * 0.55 + Math.abs(Math.sin(rel)) * 30;
    ctx.save();
    ctx.translate(ax, ay);
    ctx.rotate(rel);
    ctx.beginPath();
    ctx.moveTo(0, -24); ctx.lineTo(15, 12); ctx.lineTo(0, 4); ctx.lineTo(-15, 12);
    ctx.closePath();
    ctx.fillStyle = '#ffd94d';
    ctx.shadowColor = 'rgba(255,190,60,0.85)';
    ctx.shadowBlur = 14;
    ctx.fill();
    ctx.restore();
    text(ctx, `${label} · ${Math.round(dist)} m`, ax, ay + 38, 16, '#ffe9a8', 'center', 800);
  }
}

// ------------------------------------------------------------------ minimap
function drawMinimap(ctx, w, st) {
  const cx = w - 104, cy = 118, r = 82;
  ctx.beginPath();
  ctx.arc(cx, cy, r + 6, 0, TAU);
  ctx.fillStyle = 'rgba(7,17,30,0.72)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(103,232,249,0.4)';
  ctx.lineWidth = 1.4;
  ctx.stroke();
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.clip();
  ctx.fillStyle = '#1d5f86';
  ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  const scale = r / 2500;
  const mx = (x) => cx + x * scale, mz = (z) => cy + z * scale;
  // Island silhouette sampled from the height field.
  ctx.fillStyle = '#5d9a5e';
  for (let gz = -2400; gz <= 2400; gz += 160) {
    for (let gx = -2400; gx <= 2400; gx += 160) {
      const hh = groundHeight(gx, gz);
      if (hh <= 1) continue;
      ctx.fillStyle = hh > 345 ? '#eef4fa' : hh > 285 ? '#7d8a72' : '#5d9a5e';
      ctx.fillRect(mx(gx) - 3.4, mz(gz) - 3.4, 6.8, 6.8);
    }
  }
  ctx.fillStyle = '#f2d492'; // town
  ctx.beginPath(); ctx.arc(mx(TOWN.x), mz(TOWN.z), 4.5, 0, TAU); ctx.fill();
  ctx.fillStyle = '#ffffff'; // runway
  ctx.fillRect(mx(RUNWAY.x) - 2, mz(RUNWAY.z) - 10, 4, 20);
  st.rings.forEach((ring, i) => {
    ctx.beginPath();
    ctx.arc(mx(ring.x), mz(ring.z), i === st.nextIdx ? 6 : 4, 0, TAU);
    ctx.fillStyle = ring.done ? '#51e08a' : i === st.nextIdx ? '#ffd94d' : 'rgba(103,232,249,0.85)';
    ctx.fill();
    if (i === st.nextIdx) { ctx.strokeStyle = '#fff3c4'; ctx.lineWidth = 2; ctx.stroke(); }
  });
  // Player arrow, rotated to heading (north up).
  ctx.save();
  ctx.translate(mx(st.plane.x), mz(st.plane.z));
  ctx.rotate(st.plane.heading);
  ctx.beginPath();
  ctx.moveTo(0, -10); ctx.lineTo(6.5, 8); ctx.lineTo(0, 3.5); ctx.lineTo(-6.5, 8);
  ctx.closePath();
  ctx.fillStyle = '#ff5d5d';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 1.4;
  ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.restore();
  text(ctx, 'N', cx, cy - r - 16, 14, '#cfeefb', 'center', 800);
}

// ----------------------------------------------------------- instrument panel
function dial(ctx, cx, cy, r, label) {
  const grad = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.4, r * 0.2, cx, cy, r);
  grad.addColorStop(0, '#23344a');
  grad.addColorStop(1, '#0a1422');
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, TAU);
  ctx.fillStyle = grad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(160,220,245,0.55)';
  ctx.lineWidth = 2;
  ctx.stroke();
  if (label) text(ctx, label, cx, cy + r - 10, 10, '#8fd8ef', 'center', 700);
}
function needle(ctx, cx, cy, r, angle, colour = '#ffd94d') {
  ctx.beginPath();
  ctx.moveTo(cx - Math.sin(angle) * r * 0.22, cy + Math.cos(angle) * r * 0.22);
  ctx.lineTo(cx + Math.sin(angle) * r * 0.82, cy - Math.cos(angle) * r * 0.82);
  ctx.strokeStyle = colour;
  ctx.lineWidth = 3.2;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, 4.4, 0, TAU);
  ctx.fillStyle = '#e8f6ff';
  ctx.fill();
}

function drawPanel(ctx, w, h, st) {
  const y0 = h - PANEL_H;
  const grad = ctx.createLinearGradient(0, y0, 0, h);
  grad.addColorStop(0, 'rgba(16,28,44,0.94)');
  grad.addColorStop(0.12, 'rgba(10,19,32,0.96)');
  grad.addColorStop(1, 'rgba(5,10,19,0.98)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, y0, w, PANEL_H);
  ctx.fillStyle = 'rgba(103,232,249,0.5)';
  ctx.fillRect(0, y0, w, 2);
  const cy = y0 + PANEL_H / 2 + 4, r = 46;
  const p = st.plane;

  // Airspeed dial (knots) with green/amber arcs.
  let cx = w * 0.5 - 330;
  dial(ctx, cx, cy, r, 'KNOTS');
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#3ecf72';
  ctx.beginPath(); ctx.arc(cx, cy, r - 7, Math.PI * 0.75 + 0.9, Math.PI * 0.75 + 3.6); ctx.stroke();
  ctx.strokeStyle = '#ffb84d';
  ctx.beginPath(); ctx.arc(cx, cy, r - 7, Math.PI * 0.75 + 3.6, Math.PI * 0.75 + 4.4); ctx.stroke();
  for (let v = 0; v <= 260; v += 20) {
    const a = -Math.PI * 0.75 + (v / 260) * Math.PI * 1.5;
    const x1 = cx + Math.sin(a) * (r - 13), y1 = cy - Math.cos(a) * (r - 13);
    const x2 = cx + Math.sin(a) * (r - 19), y2 = cy - Math.cos(a) * (r - 19);
    ctx.strokeStyle = '#dff4ff'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
    if (v % 40 === 0) text(ctx, String(v), cx + Math.sin(a) * (r - 28), cy - Math.cos(a) * (r - 28), 11, '#cfeefb');
  }
  needle(ctx, cx, cy, r, -Math.PI * 0.75 + clamp(knots(p.speed) / 260, 0, 1) * Math.PI * 1.5);

  // Artificial horizon: sky/ground ball that pitches and rolls for real.
  cx = w * 0.5 - 205;
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.clip();
  ctx.translate(cx, cy);
  ctx.rotate(-p.roll);
  const pitchPx = clamp(p.pitch, -0.7, 0.7) * r * 1.15;
  ctx.fillStyle = '#3f8fd2';
  ctx.fillRect(-r * 1.6, -r * 1.6 + pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#8a5a34';
  ctx.fillRect(-r * 1.6, pitchPx, r * 3.2, r * 1.6);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(-r * 1.6, pitchPx - 1.2, r * 3.2, 2.4);
  ctx.strokeStyle = 'rgba(255,255,255,0.75)';
  ctx.lineWidth = 1.6;
  for (const dy of [-30, -15, 15, 30]) {
    ctx.beginPath();
    ctx.moveTo(-16, pitchPx + dy); ctx.lineTo(16, pitchPx + dy);
    ctx.stroke();
  }
  ctx.restore();
  ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU);
  ctx.strokeStyle = 'rgba(160,220,245,0.55)'; ctx.lineWidth = 2; ctx.stroke();
  ctx.strokeStyle = '#ffd94d'; // fixed aircraft symbol
  ctx.lineWidth = 3.4;
  ctx.beginPath();
  ctx.moveTo(cx - 30, cy); ctx.lineTo(cx - 10, cy); ctx.lineTo(cx - 10, cy + 7);
  ctx.moveTo(cx + 30, cy); ctx.lineTo(cx + 10, cy); ctx.lineTo(cx + 10, cy + 7);
  ctx.stroke();
  ctx.beginPath(); ctx.arc(cx, cy, 3.4, 0, TAU); ctx.fillStyle = '#ffd94d'; ctx.fill();
  text(ctx, 'HORIZON', cx, cy + r - 10, 10, 'rgba(255,255,255,0.85)', 'center', 700);

  // Altimeter (feet, 100-ft needle + digital window).
  cx = w * 0.5 - 80;
  dial(ctx, cx, cy, r, 'ALT FT');
  for (let v = 0; v < 10; v++) {
    const a = (v / 10) * TAU;
    text(ctx, String(v), cx + Math.sin(a) * (r - 15), cy - Math.cos(a) * (r - 15), 13, '#dff4ff');
  }
  needle(ctx, cx, cy, r, ((feet(p.y) % 1000) / 1000) * TAU);
  panel(ctx, cx - 34, cy + 11, 68, 20, 6, 'rgba(4,12,22,0.9)');
  text(ctx, feet(p.y).toLocaleString('en-US'), cx, cy + 21, 14, '#ffffff', 'center', 800);

  // Heading dial with cardinal rose.
  cx = w * 0.5 + 45;
  dial(ctx, cx, cy, r, '');
  const hdg = headingDeg(p.heading);
  for (let d = 0; d < 360; d += 30) {
    const a = ((d - hdg) * Math.PI) / 180;
    const label = { 0: 'N', 90: 'E', 180: 'S', 270: 'W' }[d] ?? String(d / 10);
    text(ctx, label, cx + Math.sin(a) * (r - 14), cy - Math.cos(a) * (r - 14), d % 90 === 0 ? 14 : 10.5,
      d === 0 ? '#ffd94d' : '#cfeefb', 'center', 800);
  }
  ctx.beginPath();
  ctx.moveTo(cx - 7, cy - r + 2); ctx.lineTo(cx + 7, cy - r + 2); ctx.lineTo(cx, cy - r + 13);
  ctx.closePath(); ctx.fillStyle = '#ff5d5d'; ctx.fill();
  text(ctx, `${String(Math.round(hdg)).padStart(3, '0')}°`, cx, cy + 8, 17, '#ffffff', 'center', 800);

  // Vertical speed.
  cx = w * 0.5 + 168;
  dial(ctx, cx, cy, r, 'VERT FT/M');
  const vs = clamp(p.vy * 3.28 * 60, -2000, 2000);
  for (const v of [-2, -1, 0, 1, 2]) {
    const a = (v / 2) * Math.PI * 0.78;
    text(ctx, v === 0 ? '0' : `${Math.abs(v)}`, cx + Math.sin(a) * (r - 15), cy - Math.cos(a) * (r - 15), 12, '#cfeefb');
  }
  needle(ctx, cx, cy, r, (vs / 2000) * Math.PI * 0.78, vs < -900 ? '#ff5d5d' : '#8ce8ff');

  // Throttle + fuel bars and warning lamps on the right of the panel.
  const bx = w * 0.5 + 245, bw = 190;
  const bar = (y, frac, label, colour) => {
    text(ctx, label, bx, y - 13, 11.5, '#8fd8ef', 'left', 700);
    ctx.beginPath(); ctx.roundRect(bx, y - 6, bw, 13, 6);
    ctx.fillStyle = 'rgba(255,255,255,0.12)'; ctx.fill();
    ctx.beginPath(); ctx.roundRect(bx, y - 6, bw * clamp(frac, 0, 1), 13, 6);
    ctx.fillStyle = colour; ctx.fill();
  };
  bar(cy - 26, p.throttle, `THROTTLE ${Math.round(p.throttle * 100)}%`, p.boosting ? '#ff9a3d' : '#3ecf72');
  bar(cy + 14, p.fuel / 100, `FUEL ${Math.ceil(p.fuel)}%`, p.fuel < 22 ? '#ff5d5d' : '#ffc44d');
  const lamps = [
    ['STALL', st.stalling, '#ff5d5d'],
    ['BOOST', p.boosting, '#ff9a3d'],
    ['FLAPS', p.flaps, '#8ce8ff'],
    ['GEAR', true, '#3ecf72'],
  ];
  lamps.forEach(([label, on, colour], i) => {
    const lx = bx + i * 50;
    ctx.beginPath(); ctx.roundRect(lx, cy + 30, 44, 20, 6);
    ctx.fillStyle = on ? colour : 'rgba(255,255,255,0.08)';
    ctx.fill();
    text(ctx, label, lx + 22, cy + 40, 10, on ? '#101820' : 'rgba(200,230,245,0.5)', 'center', 800);
  });

  // Left cluster: course name + big readouts for a quick glance.
  text(ctx, 'AURORA SKIMMER', 26, cy - 34, 17, '#ffffff', 'left', 800);
  text(ctx, `${st.course.name} course · ${st.cleared}/${st.rings.length} gates`, 26, cy - 12, 13.5, '#8fd8ef', 'left', 600);
  text(ctx, `${knots(p.speed)} kt   ${feet(p.y).toLocaleString('en-US')} ft   ${String(Math.round(hdg)).padStart(3, '0')}°`,
    26, cy + 16, 19, '#ffe9a8', 'left', 800);
  text(ctx, st.muted ? 'M sound off · H help · P pause' : 'H help · P pause · C camera · M mute',
    26, cy + 42, 12, 'rgba(190,225,242,0.75)', 'left', 600);
}

// ------------------------------------------------------------------- screens
function drawMenu(ctx, w, h, st) {
  const grad = ctx.createLinearGradient(0, 0, 0, h * 0.62);
  grad.addColorStop(0, 'rgba(5,14,28,0.62)');
  grad.addColorStop(1, 'rgba(5,14,28,0)');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h * 0.62);
  ctx.save();
  ctx.shadowColor = 'rgba(20,60,110,0.85)';
  ctx.shadowBlur = 22;
  text(ctx, 'AURORA SKIMMER', w / 2, 92, 64, '#ffffff', 'center', 900);
  ctx.restore();
  text(ctx, 'R I N G   R U N N E R', w / 2, 140, 24, '#ffd94d', 'center', 800);
  text(ctx, 'Thread the glowing gates over the island, then grease the landing on the home runway.',
    w / 2, 176, 18, '#e6f5ff', 'center', 600);

  // Course cards.
  const cardW = 300, cardH = 100, gap = 22;
  const x0 = w / 2 - (cardW * 3 + gap * 2) / 2, y0 = h - PANEL_H - cardH - 40;
  st.courses.forEach((course, i) => {
    const x = x0 + i * (cardW + gap);
    const selected = i === st.courseIdx;
    panel(ctx, x, y0, cardW, cardH, 16, selected ? 'rgba(24,52,78,0.92)' : 'rgba(7,17,30,0.78)');
    if (selected) { ctx.strokeStyle = '#ffd94d'; ctx.lineWidth = 2.6; ctx.beginPath(); ctx.roundRect(x, y0, cardW, cardH, 16); ctx.stroke(); }
    text(ctx, `${i + 1} · ${course.name.toUpperCase()}`, x + cardW / 2, y0 + 28, 23, selected ? '#ffd94d' : '#ffffff', 'center', 800);
    text(ctx, `${course.rings + 1} gates · gate radius ${course.radius} m · fuel ${course.fuel}%`,
      x + cardW / 2, y0 + 58, 14.5, '#bfe6f7', 'center', 600);
    text(ctx, course.blurb, x + cardW / 2, y0 + 84, 13.5, '#e6f5ff', 'center', 500);
  });
  text(ctx, 'Press 1–3 to choose a course · ENTER or click to fly · H for controls',
    w / 2, h - PANEL_H - 32, 17, '#ffffff', 'center', 700);
}

function drawHelp(ctx, w, h) {
  ctx.fillStyle = 'rgba(4,10,20,0.66)';
  ctx.fillRect(0, 0, w, h);
  const bw = 760, bh = 520, x = w / 2 - bw / 2, y = h / 2 - bh / 2 - 30;
  panel(ctx, x, y, bw, bh, 20, 'rgba(8,19,34,0.95)');
  text(ctx, 'HOW TO FLY', w / 2, y + 44, 32, '#ffd94d', 'center', 900);
  const rows = [
    ['W / S', 'Throttle up / down'],
    ['← → or A / D', 'Roll left / right (bank to turn)'],
    ['↑ / ↓', 'Pitch nose up / down'],
    ['Mouse hold + move', 'Steer toward the pointer'],
    ['Shift (hold)', 'Boost — fast, thirsty'],
    ['Space (hold)', 'Air brake'],
    ['F', 'Flaps — slower, steadier approach'],
    ['C', 'Chase / cockpit camera'],
    ['P · M · R', 'Pause · mute · restart'],
    ['1 / 2 / 3', 'Choose course on the menu'],
  ];
  rows.forEach(([key, what], i) => {
    const ry = y + 96 + i * 36;
    text(ctx, key, x + 330, ry, 17, '#8ce8ff', 'right', 800);
    text(ctx, what, x + 360, ry, 17, '#e6f5ff', 'left', 600);
  });
  text(ctx, 'Fly through each gold gate in order, grab the stars, watch your fuel,',
    w / 2, y + bh - 62, 16, '#ffe9a8', 'center', 600);
  text(ctx, 'then land gently on the runway heading north. Press H to close.',
    w / 2, y + bh - 36, 16, '#ffe9a8', 'center', 600);
}

function drawEnd(ctx, w, h, st) {
  ctx.fillStyle = 'rgba(4,10,20,0.45)';
  ctx.fillRect(0, 0, w, h);
  const bw = 620, bh = 400, x = w / 2 - bw / 2, y = h / 2 - bh / 2 - 46;
  panel(ctx, x, y, bw, bh, 22, 'rgba(8,19,34,0.94)');
  const won = st.mode === 'win';
  text(ctx, won ? 'TOUCHDOWN!' : 'DOWN IN FLAMES', w / 2, y + 56, 44, won ? '#7dffb0' : '#ff7d7d', 'center', 900);
  text(ctx, st.endReason, w / 2, y + 100, 17.5, '#e6f5ff', 'center', 600);
  const rows = [
    ['Final score', st.score.toLocaleString('en-US')],
    ['Gates cleared', `${st.cleared} / ${st.rings.length}`],
    ['Flight time', clock(st.time)],
    ['Fuel remaining', `${Math.max(0, Math.ceil(st.plane.fuel))}%`],
    ['Course', st.course.name],
    ['Best score', Math.max(st.best, st.score).toLocaleString('en-US')],
  ];
  rows.forEach(([k, v], i) => {
    const ry = y + 148 + i * 34;
    text(ctx, k, x + 290, ry, 17, '#8fd8ef', 'right', 600);
    text(ctx, v, x + 322, ry, 19, '#ffffff', 'left', 800);
  });
  text(ctx, 'Press ENTER to fly again · ESC for the menu', w / 2, y + bh - 34, 16.5, '#ffd94d', 'center', 700);
}

/** Draw every overlay layer for the current state. */
export function drawHud(ctx, w, h, st, cam) {
  if (st.mode !== 'menu') {
    drawTopBar(ctx, w, st);
    drawCompass(ctx, w, st);
    drawMinimap(ctx, w, st);
    const cy = h * 0.44;
    drawTape(ctx, 22, cy, knots(st.plane.speed), 20, (v) => String(v), 'KNOTS', '#8ce8ff');
    drawTape(ctx, w - 100, cy + 108, feet(st.plane.y), 200, (v) => v.toLocaleString('en-US'), 'ALT FT', '#ffd94d');
    if (st.mode === 'play') {
      drawReticle(ctx, w, h, st);
      drawGateGuide(ctx, w, h, st, cam);
    }
  }
  drawPanel(ctx, w, h, st);

  // Centre-screen warnings and toast messages.
  if (st.stalling && st.mode === 'play' && Math.floor(st.t * 3) % 2 === 0) {
    panel(ctx, w / 2 - 130, h * 0.3 - 26, 260, 52, 12, 'rgba(120,16,16,0.88)');
    text(ctx, '⚠ STALL — NOSE DOWN', w / 2, h * 0.3, 20, '#ffffff', 'center', 900);
  }
  if (st.message && st.messageT > 0) {
    const alpha = clamp(st.messageT, 0, 1);
    ctx.save();
    ctx.globalAlpha = alpha;
    panel(ctx, w / 2 - 330, h * 0.2 - 27, 660, 54, 14, 'rgba(7,17,30,0.82)');
    text(ctx, st.message, w / 2, h * 0.2, 21, '#ffe9a8', 'center', 800);
    ctx.restore();
  }
  if (st.mode === 'menu') drawMenu(ctx, w, h, st);
  if (st.mode === 'pause') {
    ctx.fillStyle = 'rgba(4,10,20,0.5)';
    ctx.fillRect(0, 0, w, h);
    text(ctx, 'PAUSED', w / 2, h * 0.4, 52, '#ffffff', 'center', 900);
    text(ctx, 'P to resume · R to restart · ESC for the menu', w / 2, h * 0.4 + 52, 18, '#cfeefb', 'center', 600);
  }
  if (st.mode === 'win' || st.mode === 'crash') drawEnd(ctx, w, h, st);
  if (st.help) drawHelp(ctx, w, h);
}
