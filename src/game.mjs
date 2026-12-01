// GILTWAKE — game.mjs
// One job: the tick. Advance the clock, the weather and the monsoon;
// sail the player's hull; spawn and steer her enemies; land the shot;
// mind the letter's deadline, the chart's ink, the leaks and the feats.
// Pure logic — no DOM, no renderer — so the same file runs the headless
// simulation that proves the loop.

import { WORLD, PORTS, SHOT_TYPES, SEA_LORDS, ISLES, clamp, seaIndexAt } from './world.mjs';
import { stepWind } from './wind.mjs';
import { DAY_SECONDS, MONSOON_SECONDS, CHART_COLS, CHART_ROWS, CHART_CELL, spawnAmbient, spawnLord, logLine } from './state.mjs';
import { stepMotion } from './sailing.mjs';
import { stepEnemy, stepBalls, fireBroadside, canBoard, startBoarding, stepBoarding, chooseBoardMove, applyPrizeChoice, dist } from './combat.mjs';
import { nearestPort, enterPort, digTreasure, takeBearing, nearMark, letGo, checkFeats, currentChart, scoreOf } from './economy.mjs';

export function createInput() {
  return {
    turn: 0, sailUp: false, sailDown: false,
    fireP: false, fireS: false, cycleShot: false,
    board: false, dig: false, port: false, letGo: false, bearing: false,
    boardChoice: -1, prizeChoice: '', chartToggle: false,
  };
}

// Move one hand onto a station, taking him off the fullest other one.
export function adjustStation(game, which, delta) {
  const p = game.player, st = p.stations;
  if (delta > 0) {
    const total = st.sails + st.guns + st.repair;
    if (total >= p.crew) {
      const others = ['sails', 'guns', 'repair'].filter((k) => k !== which && st[k] > 0);
      if (!others.length) return;
      others.sort((a, b) => st[b] - st[a]);
      st[others[0]] -= 1;
    }
    st[which] += 1;
  } else if (st[which] > 0) st[which] -= 1;
}

function inkChart(game) {
  const p = game.player;
  const wide = (p.refits.has(15) ? 1 : 0) + (p.officers.has(3) ? 1 : 0);
  const cx = Math.floor(p.x / CHART_CELL), cz = Math.floor((p.z + WORLD.depth / 2) / CHART_CELL);
  for (let dx = -wide; dx <= wide; dx++) {
    for (let dz = -wide; dz <= wide; dz++) {
      const x = cx + dx, z = cz + dz;
      if (x >= 0 && x < CHART_COLS && z >= 0 && z < CHART_ROWS) game.inked.add(x + ',' + z);
    }
  }
}

function tickClock(game, dt) {
  game.t += dt;
  const dayFloat = game.t / DAY_SECONDS;
  game.dayFrac = dayFloat - Math.floor(dayFloat);
  game.day = Math.floor(dayFloat) + 1;
  game.monsoon = Math.max(0, MONSOON_SECONDS - (game.t - game.startT));
  game.stormFrac = 1 - game.monsoon / MONSOON_SECONDS;
  stepWind(game.wind, seaIndexAt(game.player.x), dt, game.stormFrac);
  // A new day: victuals eaten, the letter's clock ticks, the gold trail grows.
  if (game.day !== game.lastDay) {
    game.lastDay = game.day;
    game.player.victuals = Math.max(0, game.player.victuals - 1);
    game.goldTrail.push({ day: game.day, gold: game.player.doubloons });
    if (game.letter && !game.letter.done) {
      game.letter.daysLeft -= 1;
      if (game.letter.daysLeft < 0) {
        game.events.push({ kind: 'banner', big: 'LETTER LAPSED', sub: `THE ${game.letter.shipName.toUpperCase()} ESCAPES THE WRIT — TAKE ANOTHER AT ANY PORT` });
        game.letter = null;
      }
    }
  }
}

export function update(game, input, dt) {
  if (game.mode === 'over') return game;
  tickClock(game, dt);
  const p = game.player;

  if (game.monsoon <= 0 && game.mode !== 'over') {
    game.over = { title: 'THE MONSOON BREAKS', reason: 'The storm season closes over the Reach. The run is over; the ledger is what you made of it.' };
    game.mode = 'over';
  }

  if (game.mode === 'chart') {
    if (input.chartToggle) game.mode = 'sail';
    return game;
  }
  if (input.chartToggle && game.mode === 'sail') { game.mode = 'chart'; return game; }

  if (game.mode === 'board') {
    if (input.boardChoice >= 0) chooseBoardMove(game, input.boardChoice);
    stepBoarding(game, dt);
    stepBalls(game, dt);
    return game;
  }
  if (game.mode === 'prize') {
    if (input.prizeChoice) applyPrizeChoice(game, input.prizeChoice);
    return game;
  }
  if (game.mode === 'port') return game;

  // --- the player's own sailing -------------------------------------------
  // Hands lost overboard take their station posts with them.
  {
    const st = p.stations;
    let excess = st.sails + st.guns + st.repair - p.crew;
    for (const k of ['repair', 'sails', 'guns']) {
      const take = Math.min(st[k], Math.max(0, excess));
      st[k] -= take; excess -= take;
    }
  }
  if (input.sailUp) p.sailSet = clamp(p.sailSet + dt * 0.55, 0, 1);
  if (input.sailDown) p.sailSet = clamp(p.sailSet - dt * 0.55, 0, 1);
  stepMotion(game, p, dt, input.turn);
  p.reloadP = Math.max(0, p.reloadP - dt);
  p.reloadS = Math.max(0, p.reloadS - dt);
  p.warm = Math.max(0, p.warm - dt * 0.05);
  if (p.burning > 0) {
    p.burning -= dt;
    p.sails = Math.max(0, p.sails - 2.2 * dt);
  }
  // ASH ON THE WIND: in the Vermilion Expanse the canvas frays as she sails.
  if (seaIndexAt(p.x) === 5 && p.speedKn > 1) p.sails = Math.max(0, p.sails - dt * 0.05);
  // Leaks: a hull under a third strength takes water; repair hands pump.
  if (p.hull < p.hullMax * 0.32 && p.hull > 0) {
    const pump = p.stations.repair * (p.refits.has(7) ? 0.05 : 0.025);
    p.hull = clamp(p.hull - (0.22 - pump) * dt, 1, p.hullMax);
  } else if (p.stations.repair > 0 && p.hull < p.hullMax * 0.85) {
    p.hull = Math.min(p.hullMax * 0.85, p.hull + p.stations.repair * 0.012 * dt);
  }
  if (p.victuals <= 0 && game.rng() < dt * 0.02 && p.crew > 4) {
    p.crew -= 1;
    game.events.push({ kind: 'note', text: 'A HAND IS LOST TO HUNGER — BUY VICTUALS AT PORT' });
  }
  if (game.stormFrac > 0.6 && p.speedKn > 1) game.counters.stormTime += dt;
  if (game.stormFrac > 0.8 && game.rng() < dt * 0.05 && !p.refits.has(6)) {
    p.hull = Math.max(1, p.hull - 1);
    game.effects.push({ kind: 'stormhit', x: p.x, z: p.z });
  }
  inkChart(game);

  // --- the world answers ---------------------------------------------------
  game.spawnIn -= dt;
  const alive = game.enemies.filter((e) => !e.sunk).length;
  if (game.spawnIn <= 0 && alive < 4) {
    spawnAmbient(game);
    game.spawnIn = 20 + game.rng() * 16;
  }
  const sea = seaIndexAt(p.x);
  game.seasMadeSet.add(sea);
  // Isles the ship passes close aboard are charted by name.
  for (let ii = 0; ii < ISLES.length; ii++) {
    if (!game.chartedIsles.has(ii)) {
      const isle = ISLES[ii];
      if (Math.abs(isle.x - p.x) < 430 && Math.abs(isle.z - p.z) < 430 &&
          Math.hypot(isle.x - p.x, isle.z - p.z) < 430) game.chartedIsles.add(ii);
    }
  }
  // Each sea lord waits in his home sea, under his own sky.
  const lordIdx = SEA_LORDS.findIndex((l) => l.sea === sea);
  if (lordIdx >= 0 && !game.lordsDown.has(lordIdx) && !game.lordWarned.has(lordIdx) &&
      !game.enemies.some((e) => e.kind === 'lord')) {
    game.lordWarned.add(lordIdx);
    const lord = spawnLord(game, lordIdx);
    game.events.push({ kind: 'banner', big: 'A SEA LORD STIRS', sub: `${lord.captainName.toUpperCase()} SAILS UNDER ${SEA_LORDS[lordIdx].sky.name}` });
  }
  // The sighting the HUD calls out: nearest named sail within 2600
  // yards — barely half that in the Widow's Deep, where the FOG BANKS
  // hide a sail until she is close aboard.
  game.sighting = null;
  let bestD = sea === 4 ? 1450 : 2600;
  for (const e of game.enemies) {
    if (e.sunk) continue;
    const d = dist(p, e);
    if (d < bestD && (e.kind === 'captain' || e.kind === 'lord' || e.kind === 'letter')) {
      bestD = d; game.sighting = { ship: e, dist: d };
    }
  }
  for (const e of game.enemies) stepEnemy(game, e, dt);
  stepBalls(game, dt);
  game.enemies = game.enemies.filter((e) => !(e.sunk && e.sinkT > 6));

  // --- the player's orders -------------------------------------------------
  if (input.cycleShot) game.shotIdx = ((game.shotIdx || 0) + 1) % SHOT_TYPES.length;
  const target = nearestEnemy(game);
  if (input.fireP && target) fireBroadside(game, p, 'P', target, game.shotIdx || 0);
  if (input.fireS && target) fireBroadside(game, p, 'S', target, game.shotIdx || 0);
  if (input.board) {
    const prize = game.enemies.find((e) => e.kind !== 'consort' && canBoard(game, e));
    if (prize) startBoarding(game, prize);
  }
  if (input.letGo) {
    const struck = game.enemies.find((e) => e.kind !== 'consort' && e.struck && !e.sunk && dist(p, e) < 320);
    if (struck) letGo(game, struck);
  }
  game.nearMark = nearMark(game);
  if (input.bearing) takeBearing(game);
  if (input.dig) digTreasure(game);
  const np = nearestPort(game);
  // Alongside the island, at her dock: the harbour channel runs south
  // of every port, and a captain makes port from its mouth, not by
  // sailing through the beach.
  game.nearPort = np.dist < 235 ? np.idx : -1;
  if (input.port && game.nearPort >= 0) enterPort(game, game.nearPort);
  const chart = currentChart(game);
  game.nearChart = !!(chart && !chart.dug && chart.fixed &&
    Math.hypot(chart.fixX - p.x, chart.fixZ - p.z) < 150);
  if (p.x >= WORLD.width - 90 && game.mode === 'sail') {
    p.doubloons += 500;
    game.over = { title: 'THE FAR LANTERN — RUN COMPLETE', reason: 'You crossed all ten seas and came out the far side with your ledger full. The Reach will tell of it.' };
    game.mode = 'over';
  }
  checkFeats(game);
  game.score = scoreOf(game);
  return game;
}

export function nearestEnemy(game) {
  let best = null, bd = 1e9;
  for (const e of game.enemies) {
    if (e.sunk || e.kind === 'consort') continue; // never fire on our own consort
    const d = dist(game.player, e);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}

export { PORTS };
