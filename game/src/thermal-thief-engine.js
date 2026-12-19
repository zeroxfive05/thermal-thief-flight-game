(() => {
// THERMAL THIEF — pure flight engine. No DOM, no rendering: the whole
// simulation is plain data so it can be seeded, stepped and swept headless.
//
// The one twist: your mail glider has NO engine. Altitude is the only
// currency. Rising air columns (thermals) are the only income — and every
// thermal you ride is drained by your wings until it collapses behind you.
// Steal enough lift to reach the next island beacon before dusk, thread the
// storm gates, and never let the sea collect the debt.

const ISLANDS = [
  { name: 'Kestrel Post', trait: 'gull cliffs and a red lighthouse' },
  { name: 'Saltglass Cay', trait: 'mirror flats that breed fat thermals' },
  { name: 'Widow’s Tooth', trait: 'one rock, one bell, no harbour' },
  { name: 'Ember Shoals', trait: 'warm shallows, rising air all day' },
  { name: 'The Drowned Choir', trait: 'sunken arches that sing in crosswinds' },
  { name: 'Galeheart Rock', trait: 'the storm gates guard this leg' },
  { name: 'Duskfall Anchorage', trait: 'last light, last letter, home' },
];

// Twelve rig upgrades; three are offered after every delivery but the last.
const UPGRADES = [
  { id: 'broadwing', name: 'Broadwing Spars', text: '+18% lift from every thermal you steal', apply: (s) => { s.rig.lift *= 1.18; } },
  { id: 'slickskin', name: 'Slickskin Canvas', text: 'Sink rate −16%: altitude lasts longer', apply: (s) => { s.rig.sink *= 0.84; } },
  { id: 'patchkit', name: 'Patch Kit & Resin', text: 'Restore 34 hull right now', apply: (s) => { s.hull = Math.min(100, s.hull + 34); } },
  { id: 'ballast', name: 'Twin Ballast Bags', text: '+2 ballast bags to shed in a stall', apply: (s) => { s.ballast += 2; } },
  { id: 'feather', name: 'Feathered Tips', text: 'Bank 25% faster, carve tighter lines', apply: (s) => { s.rig.bank *= 1.25; } },
  { id: 'magnet', name: 'Satchel Magnet', text: 'Mail rings catch you from 60% farther', apply: (s) => { s.rig.ringCatch *= 1.6; } },
  { id: 'lantern', name: 'Storm Lantern', text: 'Storm gates wound you half as much', apply: (s) => { s.rig.gateArmor *= 0.5; } },
  { id: 'compass', name: 'Thief’s Compass', text: '+12% score on everything from now on', apply: (s) => { s.rig.scoreMult *= 1.12; } },
  { id: 'kettle', name: 'Kettle Black Paint', text: 'Thermals drain 30% slower under you', apply: (s) => { s.rig.drain *= 0.7; } },
  { id: 'tailwind', name: 'Tailwind Trim', text: 'Cruise speed +8 km/h, legs run shorter', apply: (s) => { s.rig.cruise += 8; } },
  { id: 'duskglass', name: 'Duskglass Goggles', text: '+35 seconds before the light fails', apply: (s) => { s.timeLeft += 35; } },
  { id: 'secondskin', name: 'Second Skin', text: '+20 max hull and mend 20 now', apply: (s) => { s.rig.maxHull += 20; s.hull = Math.min(s.rig.maxHull, s.hull + 20); } },
];

const ACHIEVEMENTS = [
  { id: 'first-theft', name: 'First Theft', text: 'Collapse your first thermal' },
  { id: 'serial-thief', name: 'Serial Thief', text: 'Steal 6 thermals in one run' },
  { id: 'storm-thread', name: 'Storm Threader', text: 'Slip a storm gate through its eye' },
  { id: 'ring-streak', name: 'Postman’s Streak', text: 'Thread 4 mail rings in a row' },
  { id: 'halfway', name: 'Halfway Home', text: 'Deliver to 4 islands' },
  { id: 'untouched', name: 'Untouched', text: 'Win with 70+ hull remaining' },
  { id: 'dusk-beater', name: 'Dusk Beater', text: 'Win with 60+ seconds of light left' },
];

function mulberry32(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

function buildLeg(state, leg) {
  const rand = mulberry32(state.seed * 7919 + leg * 104729);
  const length = 2500 + leg * 260;
  const thermals = [];
  const thermalCount = 5 + Math.min(2, leg);
  for (let i = 0; i < thermalCount; i++) {
    thermals.push({
      kind: 'thermal',
      at: 320 + (length - 640) * ((i + 0.25 + rand() * 0.5) / thermalCount),
      x: (rand() * 2 - 1) * 0.78,
      radius: 0.25 + rand() * 0.07,
      span: 420 + rand() * 180,
      charge: 100,
      stolen: false,
      touched: false,
    });
  }
  const rings = [];
  for (let i = 0; i < 6; i++) {
    rings.push({
      kind: 'ring',
      at: 420 + (length - 760) * ((i + 0.3 + rand() * 0.4) / 6),
      x: (rand() * 2 - 1) * 0.62,
      alt: 130 + rand() * 210,
      taken: false,
      missed: false,
    });
  }
  const gates = [];
  if (leg >= 2) {
    const gateCount = leg >= 5 ? 2 : 1;
    for (let i = 0; i < gateCount; i++) {
      gates.push({
        kind: 'gate',
        at: length * (0.42 + i * 0.34) + rand() * 160,
        gapX: (rand() * 2 - 1) * 0.5,
        gapAlt: 150 + rand() * 180,
        gapRadius: 0.30,
        passed: false,
        threaded: false,
      });
    }
  }
  const rocks = [];
  for (let i = 0; i < 5; i++) {
    rocks.push({
      kind: 'rock',
      at: 500 + (length - 900) * rand(),
      x: (rand() * 2 - 1) * 0.85,
      height: 90 + rand() * 150,
      hit: false,
    });
  }
  rocks.sort((a, b) => a.at - b.at);
  return { length, thermals, rings, gates, rocks };
}

function createGame(seed = 20261219) {
  const state = {
    seed,
    phase: 'title', // title | flying | upgrade | victory | defeat
    leg: 1,
    deliveries: 0,
    x: 0,
    alt: 245,
    speed: 68,
    pitch: 0,
    bank: 0,
    vario: 0,
    hull: 100,
    ballast: 3,
    score: 0,
    streak: 0,
    bestStreak: 0,
    stolen: 0,
    ringsHit: 0,
    gatesThreaded: 0,
    timeLeft: 450,
    elapsed: 0,
    traveled: 0,
    inThermal: false,
    thermalCharge: null,
    offered: [],
    ownedUpgrades: [],
    achievements: [],
    events: [],
    defeatReason: '',
    rig: {
      lift: 1, sink: 1, bank: 1, ringCatch: 1, gateArmor: 1,
      scoreMult: 1, drain: 1, cruise: 0, maxHull: 100,
    },
    legData: null,
  };
  state.legData = buildLeg(state, 1);
  return state;
}

function award(state, base, type, label) {
  const points = Math.round(base * state.rig.scoreMult);
  state.score += points;
  state.events.push({ type, label, points });
  return points;
}

function unlock(state, id) {
  if (!state.achievements.includes(id)) {
    state.achievements.push(id);
    const def = ACHIEVEMENTS.find((a) => a.id === id);
    state.events.push({ type: 'achievement', label: def ? def.name : id, points: 0 });
  }
}

function startFlight(state) {
  if (state.phase !== 'title') return state;
  state.phase = 'flying';
  state.events.push({ type: 'launch', label: 'Away to ' + ISLANDS[0].name, points: 0 });
  return state;
}

function restartGame(state) {
  const fresh = createGame(state.seed);
  Object.assign(state, fresh);
  return state;
}

function offerUpgrades(state) {
  const rand = mulberry32(state.seed * 31 + state.leg * 7717 + state.deliveries * 131);
  const pool = UPGRADES.filter((u) => !state.ownedUpgrades.includes(u.id));
  const offered = [];
  while (offered.length < 3 && pool.length > 0) {
    const idx = Math.floor(rand() * pool.length);
    offered.push(pool.splice(idx, 1)[0].id);
  }
  state.offered = offered;
}

function chooseUpgrade(state, index) {
  if (state.phase !== 'upgrade') return state;
  const id = state.offered[index];
  const def = UPGRADES.find((u) => u.id === id);
  if (!def) return state;
  def.apply(state);
  state.ownedUpgrades.push(id);
  state.offered = [];
  state.leg += 1;
  state.traveled = 0;
  state.x = 0;
  state.alt = Math.max(state.alt, 215);
  state.speed = 68 + state.rig.cruise;
  state.legData = buildLeg(state, state.leg);
  state.phase = 'flying';
  state.events.push({ type: 'launch', label: 'Away to ' + ISLANDS[state.leg - 1].name, points: 0 });
  return state;
}

function finishDelivery(state) {
  state.deliveries += 1;
  state.hull = Math.min(state.rig.maxHull, state.hull + 9); // harbour patch-up
  award(state, 400, 'delivery', 'Delivered: ' + ISLANDS[state.leg - 1].name);
  if (state.deliveries >= 4) unlock(state, 'halfway');
  if (state.leg >= ISLANDS.length) {
    state.phase = 'victory';
    award(state, Math.round(state.hull * 4 + state.timeLeft * 2), 'bonus', 'Dusk bonus');
    if (state.hull >= 70) unlock(state, 'untouched');
    if (state.timeLeft >= 60) unlock(state, 'dusk-beater');
    state.events.push({ type: 'victory', label: 'All seven letters home', points: 0 });
  } else {
    offerUpgrades(state);
    state.phase = 'upgrade';
  }
}

function defeat(state, reason) {
  state.phase = 'defeat';
  state.defeatReason = reason;
  state.events.push({ type: 'defeat', label: reason, points: 0 });
}

// One fixed simulation step. input: { bank: -1..1, pitch: -1..1, ballast: bool }
function step(state, input, dt) {
  if (state.phase !== 'flying') return state;
  const leg = state.legData;
  state.elapsed += dt;
  state.timeLeft -= dt;
  if (state.timeLeft <= 0) { state.timeLeft = 0; defeat(state, 'Dusk took the last of the light'); return state; }

  const bankTarget = clamp(input.bank || 0, -1, 1);
  const pitchTarget = clamp(input.pitch || 0, -1, 1);
  state.bank += (bankTarget - state.bank) * Math.min(1, dt * 5);
  state.pitch += (pitchTarget - state.pitch) * Math.min(1, dt * 4);

  if (input.ballast && state.ballast > 0) {
    state.ballast -= 1;
    state.alt += 30;
    state.speed += 7;
    state.events.push({ type: 'ballast', label: 'Ballast shed', points: 0 });
  }

  // Energy bookkeeping: diving buys speed, climbing spends it.
  const cruise = 64 + state.rig.cruise;
  state.speed += (-state.pitch * 13 - (state.speed - cruise) * 0.3) * dt;
  state.speed = clamp(state.speed, 32, 124);

  // Thermal income: ride a column and you drain it dry.
  let lift = 0;
  state.inThermal = false;
  state.thermalCharge = null;
  for (const t of leg.thermals) {
    if (t.stolen) continue;
    const along = Math.abs(state.traveled - t.at);
    if (along < t.span / 2 && Math.abs(state.x - t.x) < t.radius) {
      const strength = 1 - Math.abs(state.x - t.x) / t.radius;
      // A glider only climbs a thermal by circling in it: flying straight
      // through the column earns barely a third of the lift.
      const circling = 0.12 + 0.88 * Math.min(1, Math.abs(state.bank) / 0.55);
      lift = Math.max(lift, 35 * strength * circling * state.rig.lift);
      state.inThermal = true;
      state.thermalX = t.x;
      t.touched = true;
      t.charge -= 20 * state.rig.drain * dt * (0.5 + strength);
      state.thermalCharge = Math.max(0, Math.round(t.charge));
      if (t.charge <= 0) {
        t.charge = 0;
        t.stolen = true;
        state.stolen += 1;
        award(state, 150, 'steal', 'Thermal stolen — column collapsed');
        unlock(state, 'first-theft');
        if (state.stolen >= 6) unlock(state, 'serial-thief');
      }
    }
  }

  const stallSink = state.speed < 46 ? (46 - state.speed) * 0.55 : 0;
  const sink = (7.0 * state.rig.sink) + stallSink + Math.abs(state.bank) * 0.8;
  const climbFromPitch = state.pitch * (state.speed / 11);
  state.vario = lift - sink + climbFromPitch;
  state.alt += state.vario * dt;
  state.alt = Math.min(state.alt, 460);

  state.x += state.bank * dt * 0.92 * state.rig.bank * (state.speed / 70);
  // Circling inside a column orbits its core instead of drifting out of it.
  if (state.inThermal && Math.abs(state.bank) > 0.4 && state.thermalX !== undefined) {
    state.x += (state.thermalX - state.x) * Math.min(1, dt * 2.2);
  }
  state.x = clamp(state.x, -1.18, 1.18);

  const prevTraveled = state.traveled;
  state.traveled += (state.speed / 3.6) * 3.9 * dt;

  // Mail rings: thread the hoop for score and streak.
  for (const ring of leg.rings) {
    if (ring.taken || ring.missed) continue;
    if (prevTraveled < ring.at && state.traveled >= ring.at) {
      const dx = Math.abs(state.x - ring.x);
      const dAlt = Math.abs(state.alt - ring.alt);
      if (dx < 0.30 * state.rig.ringCatch && dAlt < 78 * state.rig.ringCatch) {
        ring.taken = true;
        state.ringsHit += 1;
        state.streak += 1;
        state.bestStreak = Math.max(state.bestStreak, state.streak);
        award(state, 90 + state.streak * 25, 'ring', 'Mail ring threaded ×' + state.streak);
        if (state.streak >= 4) unlock(state, 'ring-streak');
      } else {
        ring.missed = true;
        state.streak = 0;
        state.events.push({ type: 'miss', label: 'Ring missed — streak lost', points: 0 });
      }
    }
  }

  // Storm gates: a wall of weather with one eye to thread.
  for (const gate of leg.gates) {
    if (gate.passed) continue;
    if (prevTraveled < gate.at && state.traveled >= gate.at) {
      gate.passed = true;
      const dx = Math.abs(state.x - gate.gapX);
      const dAlt = Math.abs(state.alt - gate.gapAlt);
      if (dx < gate.gapRadius && dAlt < 95) {
        gate.threaded = true;
        state.gatesThreaded += 1;
        award(state, 220, 'gate', 'Storm gate threaded');
        unlock(state, 'storm-thread');
      } else {
        const damage = Math.round(22 * state.rig.gateArmor);
        state.hull -= damage;
        state.speed = Math.max(40, state.speed - 14);
        state.events.push({ type: 'storm-hit', label: 'Storm wall! Hull −' + damage, points: 0 });
      }
    }
  }

  // Sea stacks: low flight near a rock costs hull.
  for (const rock of leg.rocks) {
    if (rock.hit) continue;
    if (prevTraveled < rock.at && state.traveled >= rock.at) {
      if (Math.abs(state.x - rock.x) < 0.16 && state.alt < rock.height + 26) {
        rock.hit = true;
        state.hull -= 14;
        state.alt = rock.height + 44;
        state.events.push({ type: 'rock-hit', label: 'Clipped a sea stack! Hull −14', points: 0 });
      }
    }
  }

  if (state.hull <= 0) { state.hull = 0; defeat(state, 'The rig came apart over the Saltglass'); return state; }
  if (state.alt <= 10) { state.alt = 10; defeat(state, 'The sea collected its debt'); return state; }
  if (state.traveled >= leg.length) finishDelivery(state);
  return state;
}

// A competent house pilot: used by the headless sweep and screenshot staging.
// It hunts the next thermal, lines up rings and gate eyes, and trades
// altitude for speed like a human would.
function autopilot(state) {
  const leg = state.legData;
  let targetX = 0;
  let desiredAlt = 270;
  const gate = leg.gates.find((g) => !g.passed && g.at - state.traveled > -20 && g.at - state.traveled < 820);
  const thermal = leg.thermals
    .filter((t) => !t.stolen && t.at + t.span / 2 > state.traveled)
    .sort((a, b) => a.at - b.at)[0];
  const ring = leg.rings
    .filter((r) => !r.taken && !r.missed && r.at - state.traveled > 0 && r.at - state.traveled < 620)
    .sort((a, b) => a.at - b.at)[0];
  if (gate) {
    targetX = gate.gapX;
    desiredAlt = gate.gapAlt;
  } else if (thermal && (state.alt < 320 || state.inThermal)) {
    targetX = thermal.x;
  } else if (ring) {
    targetX = ring.x;
    desiredAlt = ring.alt;
  }
  for (const r of leg.rocks) {
    const ahead = r.at - state.traveled;
    if (ahead > 0 && ahead < 420 && Math.abs(state.x - r.x) < 0.3 && state.alt < r.height + 70) {
      targetX = r.x + (state.x >= r.x ? 0.55 : -0.55);
    }
  }
  let bank = clamp((targetX - state.x) * 2.6, -1, 1);
  if (state.inThermal && Math.abs(bank) < 0.62) {
    bank = 0.62 * (targetX >= state.x ? 1 : -1); // keep circling to climb
  }
  let pitch;
  if (state.inThermal) {
    pitch = 0.3;
  } else {
    pitch = clamp((desiredAlt - state.alt) / 115, -0.6, 0.6);
    if (state.speed < 55) pitch = Math.min(pitch, -0.32); // dive to buy speed
    if (state.speed > 102) pitch = Math.max(pitch, 0.3); // spend speed on height
    if (state.alt < 105 && !thermal) pitch = Math.min(pitch, -0.2);
  }
  return { bank, pitch, ballast: state.alt < 58 && state.ballast > 0 };
}

function snapshot(state) {
  return {
    phase: state.phase,
    leg: state.leg,
    island: ISLANDS[state.leg - 1].name,
    deliveries: state.deliveries,
    x: Math.round(state.x * 1000) / 1000,
    alt: Math.round(state.alt),
    speed: Math.round(state.speed),
    vario: Math.round(state.vario * 10) / 10,
    hull: Math.round(state.hull),
    ballast: state.ballast,
    score: state.score,
    streak: state.streak,
    stolen: state.stolen,
    ringsHit: state.ringsHit,
    gatesThreaded: state.gatesThreaded,
    timeLeft: Math.round(state.timeLeft),
    traveled: Math.round(state.traveled),
    legLength: state.legData.length,
    inThermal: state.inThermal,
    thermalCharge: state.thermalCharge,
    ownedUpgrades: [...state.ownedUpgrades],
    achievements: [...state.achievements],
    defeatReason: state.defeatReason,
  };
}

// Classic-script namespace (ES modules are blocked on file://, and this
// game must run opened straight from disk with no server and no network).
window.ThermalThiefEngine = {
  ISLANDS, UPGRADES, ACHIEVEMENTS,
  createGame, startFlight, restartGame, chooseUpgrade, step, autopilot, snapshot,
};

})();
