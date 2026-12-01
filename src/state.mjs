// GILTWAKE — state.mjs
// One job: build the world as a run begins — the player's ship, the
// weather, the first letter of marque, the treasure charts — and spawn
// the sails the player will meet: merchants, raiders, named captains,
// sea lords and the letter's named target.

import {
  WORLD, SEAS, PORTS, SHIP_CLASSES, CAPTAINS, SEA_LORDS, SHIP_NAMES, ISLES,
  COMMISSIONS, nearestIsles, bearingOf,
  makeLetter, mulberry32, clamp, seaIndexAt,
} from './world.mjs';
import { createWind } from './wind.mjs';

export const DAY_SECONDS = 96;      // one game day of sailing
export const MONSOON_SECONDS = 600; // the storm clock of the whole run
export const CHART_COLS = 48, CHART_ROWS = 13, CHART_CELL = 200;

let shipSeq = 0;
export function makeShip(kind, clsIdx, x, z, heading) {
  const def = SHIP_CLASSES[clsIdx];
  return {
    id: ++shipSeq,
    kind, cls: clsIdx, def,
    name: '', captainName: '',
    x, z, heading, speedKn: 0, sailSet: kind === 'player' ? 0 : 0.7, rudder: 0,
    hull: def.hull, hullMax: def.hull,
    sails: 100, sailsMax: 100,
    crew: def.crew, crewMax: def.crew,
    reloadP: 0, reloadS: 0, warm: 0,
    fireCd: 2 + Math.random() * 3,
    rollPhase: Math.random() * Math.PI * 2,
    aiState: 'approach', think: 0,
    sunk: false, struck: false, burning: 0,
    cargo: {}, cargoTons: 0,
    bounty: 0, skill: 0.5, sea: seaIndexAt(x),
  };
}

export function newPlayer() {
  const p = makeShip('player', 3, PORTS[0].x + 130, PORTS[0].z + 90, 2.2);
  p.name = 'Giltwake';
  p.doubloons = 300;
  p.powder = 40;
  p.victuals = 9; // days of food
  p.stations = { sails: 10, guns: 16, repair: 6 };
  p.refits = new Set();
  p.officers = new Set();
  p.sailPlan = 'FULL'; // FULL / BATTLE / SHORT
  return p;
}

export function createGame(seed) {
  const rng = mulberry32(seed);
  const game = {
    seed, rng,
    t: 0, startT: 0, mode: 'sail', over: null,
    day: 1, lastDay: 1, dayFrac: 0, stormFrac: 0, score: 0, shotIdx: 0,
    nearPort: -1, nearChart: false,
    monsoon: MONSOON_SECONDS,
    wind: createWind(seed),
    player: newPlayer(),
    enemies: [], balls: [], effects: [], events: [],
    letterN: 0, letter: null,
    captainsDown: new Set(), lordsDown: new Set(),
    counters: {
      captainsTaken: 0, lordsBeaten: 0, treasuresDug: 0, featsSealed: 0,
      portsMade: 0, lettersDone: 0, sinks: 0, boardsWon: 0, freed: 0,
      broadsides: 0, hits: 0, shotsFired: 0, stormTime: 0, fixes: 0,
      longestHit: 0, prizesTaken: 0,
    },
    // Standings with the four powers of the Reach, −100..100.
    factions: { factors: 5, company: 0, anchorages: 25, admiralty: -15 },
    prize: null,
    feats: new Set(),
    inked: new Set(),
    chartedIsles: new Set(),
    seasMadeSet: new Set([0]),
    nearMark: null,
    portsMadeSet: new Set(),
    charts: [], chartIdx: 0,
    log: [], goldTrail: [{ day: 1, gold: 300 }],
    board: null, portIdx: -1,
    sighting: null, spawnIn: 14, lordWarned: new Set(),
    stats: { fights: 0 },
  };
  // Twelve treasure charts, spread over the ten seas. No chart names
  // its cross outright: each names two charted isles, and the treasure
  // lies where compass bearings taken from those landmarks cross.
  for (let i = 0; i < 12; i++) {
    const sea = i % 10;
    const x = sea * WORLD.seaWidth + 160 + rng() * (WORLD.seaWidth - 320);
    const z = -WORLD.depth / 2 + 200 + rng() * (WORLD.depth - 400);
    const marks = nearestIsles(x, z, 2);
    game.charts.push({
      n: i + 1, sea, x, z,
      marks,
      bearings: marks.map((mi) => bearingOf(ISLES[mi].x, ISLES[mi].z, x, z)),
      taken: [false, false],
      fixed: false, fixX: 0, fixZ: 0,
      dug: false, gold: 250 + Math.floor(rng() * 650),
    });
  }
  issueLetter(game);
  logLine(game, 'Took the brigantine Giltwake out of Port Larkspur with 300 doubloons and a letter of marque.');
  return game;
}

export function logLine(game, text) {
  const day = Math.floor(game.t / DAY_SECONDS) + 1;
  game.log.push(`Day ${day} — ${text}`);
  if (game.log.length > 40) game.log.shift();
}

export function issueLetter(game) {
  if (game.letterN >= COMMISSIONS) { game.letter = null; return; }
  game.letterN += 1;
  const sea = clamp(seaIndexAt(game.player.x) + (game.rng() < 0.5 ? 0 : 1), 0, SEAS.length - 1);
  game.letter = makeLetter(game.rng, game.letterN, sea);
  game.events.push({ kind: 'letter', letter: game.letter });
}

// Spawn a sail on the horizon, 1400–2100 yards off, inside the sea —
// closer in the Widow's Deep, where the fog banks hide them late.
export function spawnAmbient(game) {
  const p = game.player;
  const sea = seaIndexAt(p.x);
  const roll = game.rng();
  let ship = null;
  const ang = game.rng() * Math.PI * 2;
  const dist = sea === 4 ? 850 + game.rng() * 450 : 1400 + game.rng() * 700;
  const x = clamp(p.x + Math.sin(ang) * dist, sea * WORLD.seaWidth + 120, (sea + 1) * WORLD.seaWidth - 120);
  const z = clamp(p.z + Math.cos(ang) * dist, -WORLD.depth / 2 + 120, WORLD.depth / 2 - 120);
  const heading = Math.atan2(p.x - x, p.z - z);

  // The letter's target sails in its sea until taken.
  if (game.letter && !game.letter.done && sea === game.letter.sea &&
      !game.enemies.some((e) => e.kind === 'letter')) {
    ship = makeShip('letter', 3 + Math.floor(game.rng() * 3), x, z, heading);
    ship.name = game.letter.shipName;
    ship.captainName = 'her captain';
    ship.bounty = game.letter.reward;
    ship.cargo[0] = 4; ship.cargo[5] = 2; ship.cargoTons = 6;
  } else if (roll < 0.16) {
    // The next undefeated captain, hunting in order.
    const idx = CAPTAINS.findIndex((c, i) => !game.captainsDown.has(i));
    if (idx >= 0) {
      const c = CAPTAINS[idx];
      ship = makeShip('captain', c.cls, x, z, heading);
      ship.name = c.ship; ship.captainName = c.name; ship.captainIdx = idx;
      ship.skill = c.skill; ship.bounty = 500 + idx * 160;
      ship.cargo[1] = 3; ship.cargo[10] = 2; ship.cargoTons = 5;
    }
  }
  if (!ship && roll < 0.55) {
    ship = makeShip('merchant', 1 + Math.floor(game.rng() * 3), x, z, heading);
    ship.name = SHIP_NAMES[Math.floor(game.rng() * SHIP_NAMES.length)];
    ship.captainName = 'a cautious master';
    ship.skill = 0.3;
    const g1 = Math.floor(game.rng() * 15), g2 = Math.floor(game.rng() * 15);
    ship.cargo[g1] = 3 + Math.floor(game.rng() * 4);
    ship.cargo[g2] = 2 + Math.floor(game.rng() * 3);
    ship.cargoTons = (ship.cargo[g1] || 0) + (ship.cargo[g2] || 0);
    ship.aiState = 'sail';
  }
  if (!ship) {
    ship = makeShip('raider', 2 + Math.floor(game.rng() * 3), x, z, heading);
    ship.name = SHIP_NAMES[Math.floor(game.rng() * SHIP_NAMES.length)];
    ship.captainName = 'a nameless raider';
    ship.skill = 0.42 + game.rng() * 0.2;
    ship.bounty = 120 + Math.floor(game.rng() * 200);
  }
  game.enemies.push(ship);
  return ship;
}

// A sea lord waits in his home sea (SEA_LORDS[i].sea), under his own sky.
export function spawnLord(game, lordIdx) {
  const lord = SEA_LORDS[lordIdx];
  const p = game.player;
  const x = clamp(p.x + 1500, 0, WORLD.width - 200);
  const z = clamp(p.z - 500, -WORLD.depth / 2 + 150, WORLD.depth / 2 - 150);
  const ship = makeShip('lord', lord.cls, x, z, Math.atan2(p.x - x, p.z - z));
  ship.name = lord.ship; ship.captainName = lord.name; ship.lordIdx = lordIdx;
  ship.skill = 0.85; ship.bounty = 2400;
  ship.cargo[5] = 6; ship.cargo[11] = 4; ship.cargoTons = 10;
  game.enemies.push(ship);
  return ship;
}
