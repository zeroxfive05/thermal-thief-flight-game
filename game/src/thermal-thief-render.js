// THERMAL THIEF — canvas renderer, input, HUD, overlays and QA staging.
// The engine (thermal-thief-engine.js) owns every rule; this file only
// draws its state and feeds it pilot input. No network, no assets.
const {
  ISLANDS, UPGRADES, ACHIEVEMENTS,
  createGame, startFlight, restartGame, chooseUpgrade, step, autopilot, snapshot,
} = window.ThermalThiefEngine;
const { createAudio } = window.ThermalThiefAudio;

const W = 1280;
const H = 800;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const audio = createAudio();

const params = new URLSearchParams(location.search);
const seed = Number(params.get('seed') || 20261219);
const shot = params.get('shot') || '';
const state = createGame(seed);
let staged = false;
let renderTime = 0;
let shake = 0;
const popups = [];
const particles = [];
let ticker = 'HOLD ← or → inside a gold column to circle, climb and steal it';

const keys = new Set();
let mouseSteer = null;
let ballastQueued = false;

// ---------------------------------------------------------------- staging
// Screenshot states are real simulated states: the house pilot flies the
// actual engine until the wanted moment, then the sim freezes for the shot.
function simulateUntil(predicate, maxSteps = 30 * 900) {
  startFlight(state);
  let guard = 0;
  while (guard++ < maxSteps) {
    if (predicate(state)) return true;
    if (state.phase === 'upgrade') { chooseUpgrade(state, 0); continue; }
    if (state.phase !== 'flying') return predicate(state);
    step(state, autopilot(state), 1 / 30);
  }
  return predicate(state);
}

function stageShot(name) {
  staged = true;
  if (name === 'cover') {
    simulateUntil((s) => s.inThermal && s.traveled > 650 && s.thermalCharge !== null && s.thermalCharge < 78);
    state.phase = 'title'; // title panel over the live thermal steal
    renderTime = 12.4;
  } else if (name === 'action') {
    simulateUntil((s) => s.leg >= 5 && s.legData.gates.some((g) => !g.passed && g.at - s.traveled > 430 && g.at - s.traveled < 760));
    renderTime = 31.7;
  } else if (name === 'progress') {
    simulateUntil((s) => s.phase === 'upgrade' && s.deliveries >= 3);
    renderTime = 48.2;
  } else if (name === 'victory') {
    simulateUntil((s) => s.phase === 'victory');
    renderTime = 63.9;
  }
  state.events.length = 0;
  syncOverlays();
}

// ---------------------------------------------------------------- overlays
const titleOverlay = document.getElementById('titleOverlay');
const upgradeOverlay = document.getElementById('upgradeOverlay');
const endOverlay = document.getElementById('endOverlay');
let overlayPhase = '';

function syncOverlays() {
  if (state.phase === overlayPhase && state.phase !== 'upgrade') return;
  overlayPhase = state.phase;
  titleOverlay.classList.toggle('show', state.phase === 'title');
  upgradeOverlay.classList.toggle('show', state.phase === 'upgrade');
  endOverlay.classList.toggle('show', state.phase === 'victory' || state.phase === 'defeat');
  if (state.phase === 'upgrade') buildUpgradeCards();
  if (state.phase === 'victory' || state.phase === 'defeat') buildEndPanel();
}

function buildUpgradeCards() {
  const done = ISLANDS[state.leg - 1];
  document.getElementById('upgradeTitle').textContent =
    'Delivered to ' + done.name + ' — ' + state.deliveries + ' of 7';
  document.getElementById('upgradeSub').textContent =
    'Next leg: ' + ISLANDS[state.leg].name + ' (' + ISLANDS[state.leg].trait + '). ' +
    'Score ' + state.score.toLocaleString('en-US') + ' · hull ' + Math.round(state.hull) +
    ' · light left ' + Math.ceil(state.timeLeft) + 's. Pick one refit:';
  const wrap = document.getElementById('upgradeCards');
  wrap.innerHTML = '';
  state.offered.forEach((id, i) => {
    const def = UPGRADES.find((u) => u.id === id);
    const card = document.createElement('button');
    card.className = 'card';
    card.innerHTML = '<span class="num">Press ' + (i + 1) + '</span><h3>' + def.name + '</h3><p>' + def.text + '</p>';
    card.addEventListener('click', () => { audio.unlock(); chooseUpgrade(state, i); syncOverlays(); });
    wrap.appendChild(card);
  });
  document.getElementById('routeLine').innerHTML = ISLANDS.map((isle, i) =>
    i < state.deliveries ? '<span class="done">● ' + isle.name + '</span>' : '○ ' + isle.name,
  ).join(' &nbsp;→&nbsp; ');
}

function buildEndPanel() {
  const won = state.phase === 'victory';
  document.getElementById('endTitle').textContent = won
    ? 'ALL SEVEN LETTERS HOME'
    : 'DOWN OVER THE SALTGLASS';
  document.getElementById('endSub').textContent = won
    ? 'Duskfall Anchorage lit its lamps as you crossed the harbour wall — every thermal you stole is spent, and the route is yours.'
    : state.defeatReason + '. ' + state.deliveries + ' of 7 letters delivered.';
  const rows = [
    ['Final score', state.score.toLocaleString('en-US')],
    ['Deliveries', state.deliveries + ' / 7 islands'],
    ['Thermals stolen', String(state.stolen)],
    ['Mail rings threaded', state.ringsHit + ' (best streak ×' + state.bestStreak + ')'],
    ['Storm gates threaded', String(state.gatesThreaded)],
    ['Hull remaining', Math.round(state.hull) + ' / ' + state.rig.maxHull],
    ['Light remaining', Math.max(0, Math.ceil(state.timeLeft)) + 's'],
    ['Rig upgrades fitted', state.ownedUpgrades.length + ' of 12'],
  ];
  document.getElementById('endStats').innerHTML =
    rows.map((r) => '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td></tr>').join('');
  document.getElementById('endBadges').innerHTML = state.achievements.map((id) => {
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    return '<span class="badge">★ ' + (def ? def.name : id) + '</span>';
  }).join('');
}

// ---------------------------------------------------------------- input
function pilotInput() {
  let bank = 0;
  let pitch = 0;
  if (keys.has('arrowleft') || keys.has('a')) bank -= 1;
  if (keys.has('arrowright') || keys.has('d')) bank += 1;
  if (keys.has('arrowup') || keys.has('w')) pitch += 1;
  if (keys.has('arrowdown') || keys.has('s')) pitch -= 1;
  if (bank === 0 && pitch === 0 && mouseSteer) { bank = mouseSteer.bank; pitch = mouseSteer.pitch; }
  const input = { bank, pitch, ballast: ballastQueued };
  ballastQueued = false;
  return input;
}

window.addEventListener('keydown', (e) => {
  const key = e.key.toLowerCase();
  if (['arrowleft', 'arrowright', 'arrowup', 'arrowdown', ' '].includes(key)) e.preventDefault();
  audio.unlock();
  if (key === ' ') ballastQueued = true;
  if (key === 'enter') {
    if (state.phase === 'title') startFlight(state);
    else if (state.phase === 'victory' || state.phase === 'defeat') { restartGame(state); startFlight(state); }
    syncOverlays();
  }
  if (state.phase === 'upgrade' && ['1', '2', '3'].includes(key)) {
    chooseUpgrade(state, Number(key) - 1);
    syncOverlays();
  }
  keys.add(key);
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));

function pointerSteer(e) {
  const rect = canvas.getBoundingClientRect();
  const nx = ((e.clientX - rect.left) / rect.width) * 2 - 1;
  const ny = ((e.clientY - rect.top) / rect.height) * 2 - 1;
  mouseSteer = {
    bank: Math.max(-1, Math.min(1, nx * 1.6)),
    pitch: Math.max(-1, Math.min(1, -ny * 1.6)),
  };
}
canvas.addEventListener('pointermove', pointerSteer);
canvas.addEventListener('pointerdown', (e) => { audio.unlock(); pointerSteer(e); });
document.getElementById('startButton').addEventListener('click', () => {
  audio.unlock(); startFlight(state); syncOverlays();
});
document.getElementById('restartButton').addEventListener('click', () => {
  audio.unlock(); restartGame(state); startFlight(state); syncOverlays();
});

// ---------------------------------------------------------------- drawing
function horizonY() {
  return 468 - (state.alt - 260) * 0.32 - state.pitch * 34;
}
function project(objX, objAlt, dz) {
  const scale = 300 / (dz + 140);
  return {
    x: W / 2 + (objX - state.x * 0.72) * 580 * scale,
    y: horizonY() + (262 - objAlt) * 0.92 * scale,
    scale,
  };
}

function drawSky() {
  const hy = horizonY();
  const sky = ctx.createLinearGradient(0, 0, 0, hy + 40);
  const dusk = 1 - Math.max(0, state.timeLeft) / 450;
  sky.addColorStop(0, dusk > 0.7 ? '#1d2a5e' : '#175d7d');
  sky.addColorStop(0.45, '#3d8fa8');
  sky.addColorStop(0.78, '#f2a65a');
  sky.addColorStop(1, '#ffd166');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, hy + 2);
  // Sun sinking toward the beacon line.
  const sunX = W * 0.72 - state.x * 40;
  const sunY = hy - 118 + dusk * 74;
  const glow = ctx.createRadialGradient(sunX, sunY, 8, sunX, sunY, 190);
  glow.addColorStop(0, 'rgba(255,236,170,0.95)');
  glow.addColorStop(0.25, 'rgba(255,190,90,0.55)');
  glow.addColorStop(1, 'rgba(255,160,70,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(sunX - 200, sunY - 200, 400, 400);
  ctx.fillStyle = '#fff3c4';
  ctx.beginPath(); ctx.arc(sunX, sunY, 42, 0, Math.PI * 2); ctx.fill();
  // Cloud banks drifting with parallax.
  ctx.fillStyle = 'rgba(255,244,220,0.75)';
  for (let i = 0; i < 9; i++) {
    const cx = ((i * 263 - state.traveled * (0.05 + i * 0.008) - state.x * 60) % (W + 340) + W + 340) % (W + 340) - 170;
    const cy = 56 + (i % 4) * 52 + Math.sin(renderTime * 0.2 + i) * 4;
    const s = 0.7 + (i % 3) * 0.35;
    ctx.beginPath();
    ctx.ellipse(cx, cy, 92 * s, 20 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx + 52 * s, cy + 6, 64 * s, 16 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(cx - 56 * s, cy + 8, 58 * s, 14 * s, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Distant island silhouettes, two parallax layers.
  drawIslandLayer(hy, 0.10, 'rgba(23,74,96,0.55)', 7, 46);
  drawIslandLayer(hy, 0.22, 'rgba(9,52,70,0.8)', 5, 78);
  // Gulls.
  ctx.strokeStyle = 'rgba(255,250,235,0.9)';
  ctx.lineWidth = 2.4;
  for (let i = 0; i < 7; i++) {
    const gx = ((i * 191 - state.traveled * 0.35) % (W + 120) + W + 120) % (W + 120) - 60;
    const gy = 120 + (i % 3) * 44 + Math.sin(renderTime * 2.2 + i * 1.7) * 7;
    const flap = Math.sin(renderTime * 7 + i * 2.1) * 6;
    ctx.beginPath();
    ctx.moveTo(gx - 13, gy + flap);
    ctx.quadraticCurveTo(gx - 4, gy - 5, gx, gy);
    ctx.quadraticCurveTo(gx + 4, gy - 5, gx + 13, gy + flap);
    ctx.stroke();
  }
}

function drawIslandLayer(hy, parallax, color, count, maxH) {
  ctx.fillStyle = color;
  for (let i = 0; i < count; i++) {
    const span = W + 420;
    const ix = ((i * 337 + i * i * 53 - state.traveled * parallax - state.x * 90 * parallax * 4) % span + span) % span - 210;
    const iw = 190 + ((i * 97) % 170);
    const ih = 26 + ((i * 61) % maxH);
    ctx.beginPath();
    ctx.moveTo(ix - iw / 2, hy + 2);
    ctx.quadraticCurveTo(ix - iw * 0.22, hy - ih, ix, hy - ih * 0.82);
    ctx.quadraticCurveTo(ix + iw * 0.28, hy - ih * 0.6, ix + iw / 2, hy + 2);
    ctx.closePath();
    ctx.fill();
  }
}

function drawSea() {
  const hy = horizonY();
  const sea = ctx.createLinearGradient(0, hy, 0, H);
  sea.addColorStop(0, '#e8905a');
  sea.addColorStop(0.12, '#2a7d94');
  sea.addColorStop(0.55, '#0e5a6d');
  sea.addColorStop(1, '#07303a');
  ctx.fillStyle = sea;
  ctx.fillRect(0, hy, W, H - hy);
  // Sun glitter path.
  ctx.fillStyle = 'rgba(255,220,140,0.5)';
  for (let i = 0; i < 46; i++) {
    const t = i / 46;
    const y = hy + 8 + t * t * (H - hy - 30);
    const wob = Math.sin(renderTime * 2.4 + i * 2.7) * (8 + t * 60);
    const len = 14 + t * 130 * (0.5 + 0.5 * Math.sin(i * 12.9));
    ctx.globalAlpha = 0.16 + t * 0.4;
    ctx.fillRect(W * 0.72 - state.x * 40 + wob - len / 2, y, len, 2.4 + t * 2.4);
  }
  ctx.globalAlpha = 1;
  // Wave dashes rushing past (speed made visible).
  ctx.strokeStyle = 'rgba(210,245,245,0.4)';
  ctx.lineWidth = 2.4;
  for (let i = 0; i < 34; i++) {
    const lane = (i % 9) - 4;
    const prog = ((i * 173 + state.traveled * 2.6) % 900) / 900;
    const y = hy + 16 + prog * prog * (H - hy - 24);
    const x = W / 2 + lane * (60 + prog * 210) - state.x * prog * 260;
    const len = 16 + prog * 92;
    ctx.globalAlpha = 0.12 + prog * 0.5;
    ctx.beginPath(); ctx.moveTo(x - len / 2, y); ctx.lineTo(x + len / 2, y); ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function drawThermal(t) {
  const dz = t.at - state.traveled;
  if (dz < -t.span / 2 || dz > 1500) return;
  const base = project(t.x, 0, Math.max(70, dz));
  const top = project(t.x, 470, Math.max(70, dz));
  const width = 300 * t.radius * base.scale * 2.1;
  if (t.stolen) {
    ctx.strokeStyle = 'rgba(200,215,220,0.28)';
    ctx.lineWidth = Math.max(1.5, 5 * base.scale);
    ctx.setLineDash([10, 16]);
    ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(top.x, top.y + 90 * base.scale); ctx.stroke();
    ctx.setLineDash([]);
    return;
  }
  const chargeFrac = t.charge / 100;
  const grad = ctx.createLinearGradient(0, base.y, 0, top.y);
  grad.addColorStop(0, 'rgba(255,179,64,' + (0.10 + chargeFrac * 0.16) + ')');
  grad.addColorStop(1, 'rgba(255,209,102,0.02)');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.moveTo(base.x - width / 2, base.y);
  ctx.lineTo(top.x - width * 0.34, top.y);
  ctx.lineTo(top.x + width * 0.34, top.y);
  ctx.lineTo(base.x + width / 2, base.y);
  ctx.closePath(); ctx.fill();
  // Spiral rings climbing the column — the theft made visible.
  for (let i = 0; i < 7; i++) {
    const frac = ((renderTime * 0.32 + i / 7) % 1);
    const y = base.y + (top.y - base.y) * frac;
    const w = width * (1 - frac * 0.32) * (0.72 + 0.28 * Math.sin(renderTime * 3 + i));
    ctx.strokeStyle = 'rgba(255,209,102,' + (0.25 + chargeFrac * 0.55) * (1 - frac * 0.5) + ')';
    ctx.lineWidth = Math.max(1.6, 6 * base.scale);
    ctx.beginPath();
    ctx.ellipse(base.x + Math.sin(renderTime * 2.6 + i * 1.4) * width * 0.08, y, w / 2, w * 0.13, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  // Rising motes.
  ctx.fillStyle = 'rgba(255,236,170,0.9)';
  for (let i = 0; i < 10; i++) {
    const frac = ((renderTime * (0.4 + (i % 3) * 0.14) + i * 0.37) % 1);
    const y = base.y + (top.y - base.y) * frac;
    const x = base.x + Math.sin(renderTime * 4 + i * 2.4) * width * 0.3 * (1 - frac * 0.4);
    ctx.globalAlpha = 0.25 + frac * 0.65;
    ctx.beginPath(); ctx.arc(x, y, Math.max(1.4, 4.4 * base.scale), 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
  if (dz > 60 && dz < 820) {
    label(base.x, top.y - 16 * base.scale - 8, 'THERMAL ' + Math.round(t.charge) + '%', '#ffd166', Math.min(25, Math.max(13, 30 * base.scale)));
  }
}

function drawRing(ring) {
  const dz = ring.at - state.traveled;
  if (dz < -40 || dz > 1500 || ring.missed) return;
  const p = project(ring.x, ring.alt, Math.max(70, dz));
  const radius = 118 * p.scale;
  ctx.strokeStyle = ring.taken ? 'rgba(160,255,200,0.5)' : '#ffd166';
  ctx.lineWidth = Math.max(2.5, 13 * p.scale);
  ctx.beginPath(); ctx.arc(p.x, p.y, radius, 0, Math.PI * 2); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,107,74,0.9)';
  ctx.lineWidth = Math.max(1.5, 5 * p.scale);
  ctx.beginPath(); ctx.arc(p.x, p.y, radius * 0.82, 0, Math.PI * 2); ctx.stroke();
  // Mail satchel at the centre.
  const s = Math.max(5, 34 * p.scale);
  ctx.fillStyle = '#8a4b21';
  ctx.fillRect(p.x - s / 2, p.y - s * 0.34, s, s * 0.68);
  ctx.fillStyle = '#fff3d6';
  ctx.fillRect(p.x - s * 0.34, p.y - s * 0.2, s * 0.68, s * 0.4);
  if (dz < 760 && !ring.taken) label(p.x, p.y - radius - 12, 'MAIL RING', '#fff3d6', Math.max(12, 26 * p.scale));
}

function drawGate(gate) {
  const dz = gate.at - state.traveled;
  if (dz < -30 || dz > 1600 || gate.passed) return;
  const eye = project(gate.gapX, gate.gapAlt, Math.max(90, dz));
  const eyeR = 235 * eye.scale;
  const wallW = W * (0.55 + eye.scale * 0.75);
  const wallTop = horizonY() - 430 * eye.scale - 60;
  const wallBot = horizonY() + 240 * eye.scale;
  ctx.fillStyle = 'rgba(38,44,74,0.92)';
  // Cloud wall built from overlapping blobs, leaving the eye clear.
  for (let i = 0; i < 26; i++) {
    const bx = eye.x - wallW / 2 + (wallW / 25) * i;
    for (let j = 0; j < 4; j++) {
      const by = wallTop + ((wallBot - wallTop) / 3) * j + Math.sin(i * 2.3 + j) * 16 * eye.scale;
      if (Math.hypot(bx - eye.x, by - eye.y) < eyeR * 1.5) continue;
      const br = (74 + ((i * 37 + j * 53) % 52)) * eye.scale + 12;
      ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fill();
    }
  }
  ctx.fillStyle = 'rgba(70,80,120,0.55)';
  for (let i = 0; i < 16; i++) {
    const bx = eye.x - wallW / 2 + (wallW / 15) * i;
    const by = wallTop + 30 * eye.scale + Math.sin(i * 3.1) * 20 * eye.scale;
    if (Math.hypot(bx - eye.x, by - eye.y) < eyeR * 1.4) continue;
    ctx.beginPath(); ctx.arc(bx, by, 52 * eye.scale + 8, 0, Math.PI * 2); ctx.fill();
  }
  // The eye: a lit opening you must thread.
  const eyeGlow = ctx.createRadialGradient(eye.x, eye.y, 4, eye.x, eye.y, eyeR * 1.25);
  eyeGlow.addColorStop(0, 'rgba(190,240,255,0.85)');
  eyeGlow.addColorStop(0.55, 'rgba(120,200,240,0.38)');
  eyeGlow.addColorStop(1, 'rgba(120,200,240,0)');
  ctx.fillStyle = eyeGlow;
  ctx.beginPath(); ctx.arc(eye.x, eye.y, eyeR * 1.25, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = '#8be9ff';
  ctx.lineWidth = Math.max(3, 9 * eye.scale);
  ctx.setLineDash([16, 10]);
  ctx.beginPath(); ctx.arc(eye.x, eye.y, eyeR * 0.92, renderTime * 0.7, renderTime * 0.7 + Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  // Lightning.
  if (Math.sin(renderTime * 9.3) > 0.86) {
    ctx.strokeStyle = 'rgba(200,240,255,0.95)';
    ctx.lineWidth = 3;
    let lx = eye.x - wallW * 0.3;
    let ly = wallTop + 40;
    ctx.beginPath(); ctx.moveTo(lx, ly);
    for (let i = 0; i < 5; i++) { lx += (i % 2 ? -18 : 22) * eye.scale; ly += 62 * eye.scale; ctx.lineTo(lx, ly); }
    ctx.stroke();
  }
  if (dz < 1100) label(eye.x, wallTop - 18, 'STORM GATE — THREAD THE EYE', '#bfe9ff', Math.max(14, 32 * eye.scale));
}

function drawRock(rock) {
  const dz = rock.at - state.traveled;
  if (dz < -40 || dz > 1500) return;
  const base = project(rock.x, 0, Math.max(70, dz));
  const top = project(rock.x, rock.height, Math.max(70, dz));
  const w = 190 * base.scale;
  ctx.fillStyle = '#23404d';
  ctx.beginPath();
  ctx.moveTo(base.x - w / 2, base.y + 6);
  ctx.lineTo(base.x - w * 0.18, top.y + (base.y - top.y) * 0.35);
  ctx.lineTo(top.x, top.y);
  ctx.lineTo(base.x + w * 0.24, top.y + (base.y - top.y) * 0.45);
  ctx.lineTo(base.x + w / 2, base.y + 6);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = 'rgba(255,179,64,0.35)';
  ctx.beginPath();
  ctx.moveTo(top.x, top.y);
  ctx.lineTo(base.x + w * 0.24, top.y + (base.y - top.y) * 0.45);
  ctx.lineTo(base.x + w * 0.05, base.y);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(230,250,250,0.7)';
  ctx.lineWidth = Math.max(1.5, 4 * base.scale);
  ctx.beginPath();
  ctx.ellipse(base.x, base.y + 4, w * 0.62, w * 0.1, 0, 0, Math.PI);
  ctx.stroke();
}

function drawBeacon() {
  const dz = state.legData.length - state.traveled;
  if (dz > 1700) return;
  const p = project(0, 0, Math.max(280, dz));
  const s = p.scale;
  const iw = 980 * s;
  const ih = 250 * s;
  ctx.fillStyle = '#14586b';
  ctx.beginPath();
  ctx.moveTo(p.x - iw / 2, p.y + 8);
  ctx.quadraticCurveTo(p.x - iw * 0.3, p.y - ih, p.x - iw * 0.05, p.y - ih * 0.92);
  ctx.quadraticCurveTo(p.x + iw * 0.3, p.y - ih * 0.7, p.x + iw / 2, p.y + 8);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#1d7a68';
  ctx.beginPath();
  ctx.ellipse(p.x, p.y - ih * 0.8, iw * 0.34, ih * 0.3, 0, 0, Math.PI * 2);
  ctx.fill();
  // Lighthouse with rotating beam.
  const lx = p.x + iw * 0.12;
  const ly = p.y - ih * 0.86;
  const lh = 300 * s;
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 ? '#ff6b4a' : '#fff3d6';
    const y0 = ly - (lh / 4) * i;
    const w0 = (52 - i * 7) * s;
    ctx.fillRect(lx - w0 / 2, y0 - lh / 4, w0, lh / 4);
  }
  ctx.fillStyle = '#07303a';
  ctx.fillRect(lx - 30 * s, ly - lh - 26 * s, 60 * s, 30 * s);
  const beamA = Math.sin(renderTime * 0.9) * 0.5 - 0.25;
  const beamGrad = ctx.createLinearGradient(lx, ly - lh, lx + Math.cos(beamA) * 620 * s, ly - lh + Math.sin(beamA) * 620 * s);
  beamGrad.addColorStop(0, 'rgba(255,240,180,0.75)');
  beamGrad.addColorStop(1, 'rgba(255,240,180,0)');
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(lx, ly - lh - 12 * s);
  ctx.lineTo(lx + Math.cos(beamA - 0.09) * 640 * s, ly - lh + Math.sin(beamA - 0.09) * 640 * s);
  ctx.lineTo(lx + Math.cos(beamA + 0.09) * 640 * s, ly - lh + Math.sin(beamA + 0.09) * 640 * s);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ffe9a8';
  ctx.beginPath(); ctx.arc(lx, ly - lh - 12 * s, Math.max(3, 17 * s), 0, Math.PI * 2); ctx.fill();
  // Harbour houses with lit windows.
  for (let i = 0; i < 6; i++) {
    const hx = p.x - iw * 0.3 + i * iw * 0.11;
    const hy2 = p.y - ih * (0.52 + (i % 3) * 0.1);
    const hw = 62 * s;
    const hh = 48 * s;
    ctx.fillStyle = '#fff3d6';
    ctx.fillRect(hx, hy2 - hh, hw, hh);
    ctx.fillStyle = '#c7512f';
    ctx.beginPath();
    ctx.moveTo(hx - 6 * s, hy2 - hh);
    ctx.lineTo(hx + hw / 2, hy2 - hh - 30 * s);
    ctx.lineTo(hx + hw + 6 * s, hy2 - hh);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#ffd166';
    ctx.fillRect(hx + hw * 0.18, hy2 - hh * 0.62, hw * 0.24, hh * 0.3);
    ctx.fillRect(hx + hw * 0.6, hy2 - hh * 0.62, hw * 0.24, hh * 0.3);
  }
  if (dz > 40 && dz < 1300) {
    label(p.x, ly - lh - 70 * s, ISLANDS[state.leg - 1].name.toUpperCase() + ' · ' + Math.max(0, Math.round(dz)) + 'm',
      '#fff3d6', Math.min(26, Math.max(15, 40 * s)));
  }
}

function label(x, y, text, color, size) {
  ctx.font = '900 ' + size + 'px "Avenir Next","Segoe UI",system-ui,sans-serif';
  ctx.textAlign = 'center';
  ctx.lineWidth = Math.max(3, size / 6);
  ctx.strokeStyle = 'rgba(4,34,43,0.85)';
  ctx.strokeText(text, x, y);
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawGlider() {
  const gx = W / 2 + state.x * 190;
  const gy = 566 - (state.alt - 260) * 0.22 + Math.sin(renderTime * 2.1) * 5 - state.pitch * 26;
  ctx.save();
  ctx.translate(gx + (shake ? (Math.random() - 0.5) * shake : 0), gy + (shake ? (Math.random() - 0.5) * shake : 0));
  ctx.rotate(-state.bank * 0.4);
  const flex = state.inThermal ? 16 : state.vario < -9 ? -8 : 4;
  // Speed lines.
  if (state.speed > 88) {
    ctx.strokeStyle = 'rgba(255,250,235,0.55)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const ly = -70 + i * 22;
      const lx = (i % 2 ? 1 : -1) * (250 + (i * 37) % 90);
      ctx.beginPath(); ctx.moveTo(lx, ly); ctx.lineTo(lx + (i % 2 ? 1 : -1) * 74, ly + 4); ctx.stroke();
    }
  }
  // Main wing (swept, ribbed, amber tips).
  const wing = (dir) => {
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.quadraticCurveTo(dir * 150, -26 - flex, dir * 268, -44 - flex * 1.7);
    ctx.lineTo(dir * 276, -18 - flex * 1.7);
    ctx.quadraticCurveTo(dir * 150, 8, 0, 16);
    ctx.closePath();
  };
  const wingGrad = ctx.createLinearGradient(-276, 0, 276, 0);
  wingGrad.addColorStop(0, '#ff8a3d');
  wingGrad.addColorStop(0.28, '#ffd166');
  wingGrad.addColorStop(0.5, '#fff3d6');
  wingGrad.addColorStop(0.72, '#ffd166');
  wingGrad.addColorStop(1, '#ff8a3d');
  ctx.fillStyle = wingGrad;
  wing(-1); ctx.fill();
  wing(1); ctx.fill();
  ctx.strokeStyle = 'rgba(122,63,18,0.55)';
  ctx.lineWidth = 2.4;
  for (let i = 1; i <= 6; i++) {
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(dir * i * 40, -4 - i * 3.4 - flex * (i / 6));
      ctx.lineTo(dir * i * 40, 12 - i * 1.2 - flex * (i / 8));
      ctx.stroke();
    }
  }
  ctx.fillStyle = '#c7512f';
  ctx.font = '900 25px "Avenir Next","Segoe UI",system-ui,sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('MAIL', -168, 2 - flex * 0.7);
  ctx.fillText('POST', 168, 2 - flex * 0.7);
  // Fuselage.
  const bodyGrad = ctx.createLinearGradient(0, -34, 0, 66);
  bodyGrad.addColorStop(0, '#fff8e6');
  bodyGrad.addColorStop(0.55, '#f2c98a');
  bodyGrad.addColorStop(1, '#b3541e');
  ctx.fillStyle = bodyGrad;
  ctx.beginPath();
  ctx.ellipse(0, 16, 37, 62, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0e5a6d';
  ctx.beginPath(); ctx.ellipse(0, -22, 26, 24, 0, 0, Math.PI * 2); ctx.fill();
  // Pilot: helmet, goggles, streaming scarf.
  ctx.fillStyle = '#8a4b21';
  ctx.beginPath(); ctx.arc(0, -30, 17, Math.PI, 0); ctx.fill();
  ctx.fillStyle = '#f2c094';
  ctx.beginPath(); ctx.arc(0, -24, 13.5, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#07303a';
  ctx.fillRect(-14, -30, 28, 7);
  ctx.fillStyle = '#8be9ff';
  ctx.fillRect(-12, -29, 9, 5);
  ctx.fillRect(3, -29, 9, 5);
  ctx.strokeStyle = '#ff6b4a';
  ctx.lineWidth = 9;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(10, -14);
  ctx.quadraticCurveTo(52, -8 + Math.sin(renderTime * 9) * 7, 92, 4 + Math.sin(renderTime * 11 + 1) * 11);
  ctx.stroke();
  ctx.lineCap = 'butt';
  // Tailplane.
  ctx.fillStyle = '#ffd166';
  ctx.beginPath();
  ctx.moveTo(-72, 66); ctx.lineTo(0, 50); ctx.lineTo(72, 66); ctx.lineTo(60, 82); ctx.lineTo(-60, 82);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ff6b4a';
  ctx.beginPath();
  ctx.moveTo(0, 44); ctx.lineTo(0, 84); ctx.lineTo(20, 84); ctx.lineTo(12, 50);
  ctx.closePath(); ctx.fill();
  // Mail satchel + remaining ballast bags.
  ctx.fillStyle = '#8a4b21';
  ctx.fillRect(-52, 22, 34, 28);
  ctx.fillStyle = '#fff3d6';
  ctx.fillRect(-46, 28, 22, 14);
  for (let i = 0; i < Math.min(5, state.ballast); i++) {
    ctx.fillStyle = '#5b6b73';
    ctx.beginPath(); ctx.ellipse(34 + i * 15, 44 + (i % 2) * 8, 9, 12, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#33424a';
    ctx.lineWidth = 2;
    ctx.beginPath(); ctx.moveTo(34 + i * 15, 34 + (i % 2) * 8); ctx.lineTo(34 + i * 15, 26); ctx.stroke();
  }
  ctx.restore();
  // Thermal updraft spiral around the glider while stealing.
  if (state.inThermal) {
    ctx.strokeStyle = 'rgba(255,209,102,0.85)';
    ctx.lineWidth = 4;
    for (let i = 0; i < 3; i++) {
      const yy = gy + 96 - ((renderTime * 190 + i * 74) % 220);
      const rr = 120 - (gy + 96 - yy) * 0.22;
      ctx.globalAlpha = 0.25 + ((yy - (gy - 124)) / 220) * 0.6;
      ctx.beginPath(); ctx.ellipse(gx, yy, Math.max(30, rr), Math.max(8, rr * 0.18), 0, 0, Math.PI * 2); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}

function panel(x, y, w, h) {
  ctx.fillStyle = 'rgba(4,34,43,0.78)';
  ctx.strokeStyle = 'rgba(255,209,102,0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 14);
  ctx.fill(); ctx.stroke();
}
function hudText(text, x, y, size, color, align = 'left', weight = 900) {
  ctx.font = weight + ' ' + size + 'px "Avenir Next","Segoe UI",system-ui,sans-serif';
  ctx.textAlign = align;
  ctx.fillStyle = color;
  ctx.fillText(text, x, y);
}

function drawHud() {
  if (state.phase !== 'flying') return;
  const leg = state.legData;
  // Top-left: route.
  panel(18, 16, 392, 104);
  const legTitle = 'LEG ' + state.leg + '/7 · ' + ISLANDS[state.leg - 1].name.toUpperCase();
  hudText(legTitle, 36, 50, legTitle.length > 24 ? 20 : 25, '#fff3d6');
  const remain = Math.max(0, Math.round(leg.length - state.traveled));
  hudText(remain + ' m to the beacon', 36, 80, 20, '#8be9ff', 'left', 700);
  for (let i = 0; i < 7; i++) {
    ctx.beginPath();
    ctx.arc(48 + i * 34, 102, 10, 0, Math.PI * 2);
    ctx.fillStyle = i < state.deliveries ? '#ffb340' : i === state.leg - 1 ? '#ff6b4a' : 'rgba(255,243,214,0.3)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(4,34,43,0.8)'; ctx.lineWidth = 2; ctx.stroke();
  }
  const prog = Math.min(1, state.traveled / leg.length);
  ctx.fillStyle = 'rgba(255,243,214,0.22)';
  ctx.fillRect(300, 94, 92, 12);
  ctx.fillStyle = '#ffd166';
  ctx.fillRect(300, 94, 92 * prog, 12);
  // Top-centre: score.
  panel(500, 16, 280, 104);
  hudText('SCORE', 640, 46, 18, '#8be9ff', 'center', 800);
  hudText(state.score.toLocaleString('en-US'), 640, 88, 44, '#ffd166', 'center');
  hudText(state.streak > 1 ? 'ring streak ×' + state.streak : 'steal lift · thread rings', 640, 112, 16, '#d9f2f2', 'center', 700);
  // Top-right: dusk clock.
  panel(872, 16, 390, 104);
  const mins = Math.floor(Math.max(0, state.timeLeft) / 60);
  const secs = Math.floor(Math.max(0, state.timeLeft) % 60);
  hudText('DUSK IN ' + mins + ':' + String(secs).padStart(2, '0'), 1244, 54, 32,
    state.timeLeft < 60 ? '#ff6b4a' : '#fff3d6', 'right');
  ctx.fillStyle = 'rgba(255,243,214,0.22)';
  ctx.fillRect(892, 72, 350, 16);
  ctx.fillStyle = state.timeLeft < 60 ? '#ff6b4a' : '#ffb340';
  ctx.fillRect(892, 72, 350 * Math.max(0, state.timeLeft / 450), 16);
  hudText('deliveries ' + state.deliveries + '/7 · stolen ' + state.stolen, 1244, 112, 18, '#d9f2f2', 'right', 700);
  // Left instruments: altitude, speed, vario.
  panel(18, 452, 196, 252);
  hudText('ALT', 36, 490, 19, '#8be9ff', 'left', 800);
  hudText(Math.round(state.alt) + ' m', 36, 532, 42, state.alt < 90 ? '#ff6b4a' : '#fff3d6');
  hudText('SPEED', 36, 572, 19, '#8be9ff', 'left', 800);
  hudText(Math.round(state.speed) + ' km/h', 36, 612, 36, state.speed < 48 ? '#ff6b4a' : '#fff3d6');
  const vario = state.vario;
  hudText('LIFT', 36, 650, 19, '#8be9ff', 'left', 800);
  hudText((vario >= 0 ? '▲ +' : '▼ ') + vario.toFixed(1) + ' m/s', 36, 688, 27,
    vario >= 0 ? '#9dffb0' : '#ffb3a0');
  // Right instruments: hull, ballast, thermal charge.
  panel(1066, 452, 196, 252);
  hudText('HULL', 1084, 490, 19, '#8be9ff', 'left', 800);
  ctx.fillStyle = 'rgba(255,243,214,0.22)';
  ctx.fillRect(1084, 504, 160, 20);
  ctx.fillStyle = state.hull < 30 ? '#ff6b4a' : '#9dffb0';
  ctx.fillRect(1084, 504, 160 * Math.max(0, state.hull / state.rig.maxHull), 20);
  hudText(Math.round(state.hull) + ' / ' + state.rig.maxHull, 1084, 552, 26, '#fff3d6');
  hudText('BALLAST', 1084, 590, 19, '#8be9ff', 'left', 800);
  for (let i = 0; i < Math.max(3, state.ballast); i++) {
    ctx.fillStyle = i < state.ballast ? '#ffd166' : 'rgba(255,243,214,0.22)';
    ctx.beginPath(); ctx.ellipse(1102 + i * 30, 618, 11, 14, 0, 0, Math.PI * 2); ctx.fill();
  }
  hudText(state.inThermal ? 'STEALING LIFT' : 'THERMALS STOLEN', 1084, 660, 18,
    state.inThermal ? '#ffd166' : '#8be9ff', 'left', 800);
  if (state.inThermal && state.thermalCharge !== null) {
    ctx.fillStyle = 'rgba(255,243,214,0.22)';
    ctx.fillRect(1084, 672, 160, 16);
    ctx.fillStyle = '#ffb340';
    ctx.fillRect(1084, 672, 160 * (state.thermalCharge / 100), 16);
    hudText(state.thermalCharge + '% left', 1084, 700, 18, '#fff3d6', 'left', 700);
  } else {
    hudText(String(state.stolen), 1084, 696, 34, '#ffd166');
  }
  // Bottom ticker + controls.
  panel(260, 736, 760, 48);
  hudText(ticker, 640, 768, 19, '#fff3d6', 'center', 800);
  if (state.phase === 'flying') {
    hudText('←→ bank · ↑ climb · ↓ dive · SPACE ballast', 640, 726, 17, 'rgba(255,243,214,0.85)', 'center', 700);
  }
}

function drawPopups(dt) {
  for (let i = popups.length - 1; i >= 0; i--) {
    const p = popups[i];
    p.age += dt;
    if (p.age > 2.1) { popups.splice(i, 1); continue; }
    const y = 300 - p.age * 46 - i * 34;
    ctx.globalAlpha = Math.max(0, 1 - p.age / 2.1);
    label(W / 2, y, p.text, p.color, 30);
    ctx.globalAlpha = 1;
  }
  for (let i = particles.length - 1; i >= 0; i--) {
    const pt = particles[i];
    pt.age += dt;
    if (pt.age > pt.life) { particles.splice(i, 1); continue; }
    pt.x += pt.vx * dt; pt.y += pt.vy * dt; pt.vy += 130 * dt;
    ctx.globalAlpha = 1 - pt.age / pt.life;
    ctx.fillStyle = pt.color;
    ctx.beginPath(); ctx.arc(pt.x, pt.y, pt.r, 0, Math.PI * 2); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

function consumeEvents() {
  for (const ev of state.events) {
    ticker = ev.label + (ev.points ? '  +' + ev.points : '');
    audio.play(ev.type);
    if (ev.type === 'storm-hit' || ev.type === 'rock-hit') shake = 16;
    if (['ring', 'steal', 'gate', 'delivery', 'achievement'].includes(ev.type)) {
      popups.push({ text: ev.label + (ev.points ? '  +' + ev.points : ''), age: 0,
        color: ev.type === 'achievement' ? '#ff9d7a' : '#ffd166' });
      const gx = W / 2 + state.x * 190;
      for (let i = 0; i < 22; i++) {
        particles.push({
          x: gx, y: 520, vx: (Math.random() - 0.5) * 340, vy: -Math.random() * 260 - 40,
          r: 2.5 + Math.random() * 4, age: 0, life: 0.9 + Math.random() * 0.6,
          color: i % 3 ? '#ffd166' : '#ff6b4a',
        });
      }
    }
  }
  state.events.length = 0;
}

function draw(dt) {
  ctx.clearRect(0, 0, W, H);
  drawSky();
  drawSea();
  const leg = state.legData;
  const items = [];
  for (const t of leg.thermals) items.push({ dz: t.at - state.traveled, draw: () => drawThermal(t) });
  for (const r of leg.rings) items.push({ dz: r.at - state.traveled, draw: () => drawRing(r) });
  for (const g of leg.gates) items.push({ dz: g.at - state.traveled, draw: () => drawGate(g) });
  for (const r of leg.rocks) items.push({ dz: r.at - state.traveled, draw: () => drawRock(r) });
  items.push({ dz: leg.length - state.traveled, draw: drawBeacon });
  items.sort((a, b) => b.dz - a.dz);
  for (const item of items) item.draw();
  for (const gate of leg.gates) {
    const dz = gate.at - state.traveled;
    if (gate.passed || dz < -30 || dz > 1200) continue;
    const eye = project(gate.gapX, gate.gapAlt, Math.max(90, dz));
    const eyeR = 235 * eye.scale;
    const glow = ctx.createRadialGradient(eye.x, eye.y, 2, eye.x, eye.y, eyeR * 1.15);
    glow.addColorStop(0, 'rgba(235,252,255,0.95)');
    glow.addColorStop(0.45, 'rgba(140,220,250,0.55)');
    glow.addColorStop(1, 'rgba(140,220,250,0)');
    ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(eye.x, eye.y, eyeR * 1.15, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = '#dff6ff';
    ctx.lineWidth = Math.max(3, 8 * eye.scale);
    ctx.setLineDash([18, 11]);
    ctx.beginPath(); ctx.arc(eye.x, eye.y, eyeR * 0.92, renderTime * 0.7, renderTime * 0.7 + Math.PI * 2); ctx.stroke();
    ctx.setLineDash([]);
    label(eye.x, eye.y + eyeR + 30, 'EYE', '#dff6ff', Math.min(26, Math.max(14, 34 * eye.scale)));
  }
  drawGlider();
  drawPopups(dt);
  drawHud();
}

// ---------------------------------------------------------------- loop + QA
let lastTs = performance.now();
let accumulator = 0;
function frame(ts) {
  const dt = Math.min(0.05, (ts - lastTs) / 1000);
  lastTs = ts;
  if (!staged) {
    renderTime += dt;
    if (state.phase === 'flying') {
      accumulator += dt;
      const input = pilotInput();
      while (accumulator >= 1 / 60) {
        step(state, input, 1 / 60);
        accumulator -= 1 / 60;
        if (state.phase !== 'flying') break;
      }
      consumeEvents();
      audio.setWind(state.speed, state.inThermal);
      syncOverlays();
    }
    shake = Math.max(0, shake - dt * 46);
  }
  draw(staged ? 0 : dt);
  requestAnimationFrame(frame);
}

if (shot) stageShot(shot);
syncOverlays();
draw(0);
requestAnimationFrame(frame);

// Headless QA hook: real state, real stepping, no gameplay shortcuts.
window.__game = {
  state,
  snapshot: () => snapshot(state),
  start: () => { startFlight(state); syncOverlays(); return snapshot(state); },
  restart: () => { restartGame(state); syncOverlays(); return snapshot(state); },
  choose: (i) => { chooseUpgrade(state, i); syncOverlays(); return snapshot(state); },
  stepN: (n, input) => {
    for (let i = 0; i < n; i++) {
      if (state.phase === 'upgrade') chooseUpgrade(state, 0);
      else if (state.phase === 'flying') step(state, input || autopilot(state), 1 / 30);
      else break;
    }
    consumeEvents();
    syncOverlays();
    draw(0);
    return snapshot(state);
  },
  autopilotStepN: (n) => window.__game.stepN(n, null),
};
window.__game.sync = syncOverlays;
window.ThermalThief = window.__game;
