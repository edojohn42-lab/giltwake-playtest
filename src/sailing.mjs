// GILTWAKE — sailing.mjs
// One job: how a hull moves. Points of sail against the wind, trim from
// the hands on the sails station, cargo dragging at speed, sail damage
// slowing the rig, and the roll of the hull that gunners time by.

import { WORLD, ISLES, PORTS, clamp, wrapAngle, seaIndexAt } from './world.mjs';
import { pointOfSail } from './wind.mjs';

// Tons in the hold against capacity; the Smuggler's Cache (refit 11)
// hides six of them from the reckoning.
export function loadFactor(ship) {
  const hidden = ship.refits && ship.refits.has(11) ? 6 : 0;
  const tons = Math.max(0, (ship.cargoTons || 0) - hidden);
  return 1 - 0.28 * clamp(tons / holdCapacity(ship), 0, 1);
}

export function holdCapacity(ship) {
  return ship.def.hold + (ship.refits && ship.refits.has(4) ? 14 : 0);
}

export function gunsTotal(ship) {
  return ship.def.guns + (ship.refits && ship.refits.has(2) ? 4 : 0);
}

// Hands wanted on each station for a full crew's work.
export function stationNeed(ship) {
  return Math.max(2, Math.round(ship.crewMax / 6));
}

// Trim: how well the sails are worked, 0..1, from hands and sail plan.
// A shipped Sailing Master (officer 4) keeps her near perfect.
export function trimOf(ship) {
  if (!ship.stations) return 0.85;
  const need = stationNeed(ship);
  const base = clamp(0.45 + 0.55 * (ship.stations.sails / need), 0.4, 1);
  return ship.officers && ship.officers.has(4) ? Math.min(1, base + 0.15) : base;
}

export function maxSpeedKn(game, ship) {
  const pos = pointOfSail(ship.heading, game.wind.dir);
  const windF = clamp(game.wind.kn / 14, 0.45, 1.3);
  const sailF = 0.35 + 0.65 * (ship.sails / ship.sailsMax);
  const planF = ship.sailPlan === 'BATTLE' ? 0.72 : ship.sailPlan === 'SHORT' ? 0.45 : 1;
  let v = 11.5 * ship.def.speed * ship.sailSet * pos.factor * windF * sailF * planF * loadFactor(ship);
  const homeSea = seaIndexAt(ship.x);
  if (homeSea === 1) v *= 1.08;                    // FAIR WINDS on the Gull Road
  if (homeSea === 0 && ship.cls >= 8) v *= 0.82;   // SHOAL WATER drags a deep keel
  if (ship.kind === 'player') {
    v *= trimOf(ship);
    if (ship.refits.has(0)) v *= 1.08;              // Copper Sheathing
    if (ship.refits.has(19) && game.wind.kn < 12) v *= 1.12; // Silk Sails, in light airs
    if (ship.officers.has(3)) v *= 1.06;            // Navigator
    if (ship.victuals <= 0) v *= 0.8;               // hungry crew
  }
  return v;
}

// Advance one hull. turn is -1..1 (port..starboard). Returns speed made.
export function stepMotion(game, ship, dt, turn) {
  const target = maxSpeedKn(game, ship);
  const accel = (ship.kind === 'player' ? 1.6 : 1.1) * (0.5 + trimOf(ship) * 0.5);
  ship.speedKn += clamp(target - ship.speedKn, -accel * dt * 3, accel * dt);
  const turnRate = (0.3 + ship.speedKn * 0.028) * (ship.sailPlan === 'BATTLE' ? 1.25 : 1);
  ship.heading = wrapAngle(ship.heading + turn * turnRate * dt * (ship.speedKn > 0.4 ? 1 : 0.6));
  const units = ship.speedKn * 2.35; // knots to yards a second, game scale
  ship.x += Math.sin(ship.heading) * units * dt;
  ship.z += Math.cos(ship.heading) * units * dt;
  // TIDE RACES: the Ashen Tide's cross-set shoves every hull sideways,
  // east on the north half of the sea, west on the south.
  if (seaIndexAt(ship.x) === 6) ship.x += (ship.z < 0 ? 5.2 : -5.2) * dt;
  // The chart's edges are shoals: they slow and turn a hull, never sink it.
  const m = 60;
  if (ship.z < -WORLD.depth / 2 + m) { ship.z = -WORLD.depth / 2 + m; ship.speedKn *= 0.98; }
  if (ship.z > WORLD.depth / 2 - m) { ship.z = WORLD.depth / 2 - m; ship.speedKn *= 0.98; }
  if (ship.x < m) { ship.x = m; ship.speedKn *= 0.98; }
  if (ship.x > WORLD.width - m) ship.x = WORLD.width - m;
  groundShip(game, ship, dt);
  ship.rollPhase += dt * (0.55 + game.wind.kn * 0.028 + (game.stormFrac || 0) * 0.5);
  return ship.speedKn;
}

// Grounding: the charted isles and the port islands are solid shore.
// A hull that touches is pushed back into deep water and checked hard
// by the check of the sea; on the Breaker Chain her reefs also take
// paint and plank (the REEF TEETH trait). A port's harbour mouth faces
// south, so the southern approach is a dredged channel, not beach.
function groundShip(game, ship, dt) {
  for (let ii = 0; ii < ISLES.length; ii++) {
    const isle = ISLES[ii];
    const dx = ship.x - isle.x, dz = ship.z - isle.z;
    const rr = isle.r + 12;
    const d2 = dx * dx + dz * dz;
    if (d2 < rr * rr && d2 > 0.01) {
      const d = Math.sqrt(d2);
      ship.x = isle.x + (dx / d) * rr;
      ship.z = isle.z + (dz / d) * rr;
      ship.speedKn *= Math.max(0, 1 - 3.2 * dt);
      scrape(game, ship, dt);
    }
  }
  for (let pi = 0; pi < PORTS.length; pi++) {
    const port = PORTS[pi];
    if (ship.z > port.z + 30) continue; // in the harbour channel
    const dx = ship.x - port.x, dz = ship.z - port.z;
    const rr = 168;
    const d2 = dx * dx + dz * dz;
    if (d2 < rr * rr && d2 > 0.01) {
      const d = Math.sqrt(d2);
      ship.x = port.x + (dx / d) * rr;
      ship.z = port.z + (dz / d) * rr;
      ship.speedKn *= Math.max(0, 1 - 3.2 * dt);
      scrape(game, ship, dt);
    }
  }
}

function scrape(game, ship, dt) {
  if (ship.kind !== 'player' || seaIndexAt(ship.x) !== 2) return;
  ship.hull = Math.max(1, ship.hull - 1.1 * dt);
  if (!ship.groundT || game.t - ship.groundT > 6) {
    ship.groundT = game.t;
    game.events.push({ kind: 'note', text: 'REEF TEETH — SHE GRATES ALONG THE ROCK' });
  }
}

// The hull's roll, -1..1, and whether she is on the up-roll — the moment
// a good gunner fires, when the guns bear truest.
export function rollOf(ship) {
  return Math.sin(ship.rollPhase);
}
export function onUpRoll(ship) {
  return Math.cos(ship.rollPhase) > 0.25 && Math.sin(ship.rollPhase) > -0.2;
}

// Time for one side's guns to load again, from class, hands and officers.
export function reloadSeconds(game, ship) {
  const base = 5.2 + ship.def.guns * 0.14;
  let f = 1;
  if (ship.stations) {
    const need = stationNeed(ship);
    f = clamp(1.25 - 0.45 * (ship.stations.guns / need), 0.7, 1.3);
  }
  if (ship.officers && ship.officers.has(1)) f *= 0.75; // Master Gunner
  return base * f;
}
