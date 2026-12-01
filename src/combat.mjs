// GILTWAKE — combat.mjs
// One job: the fighting. Broadsides fired gun by gun so the shot draws
// its dotted arc on the water, seven kinds of shot striking hull, sails
// or crew — round for hulls, chain and bar for rigging, grape and
// canister for decks, fire pot and heated shot for flames — enemies
// that close, fire and run, and boarding actions that end with a prize
// taken, sunk or let go.

import { SHOT_TYPES, CAPTAINS, SEA_LORDS, GOODS, BOARD_MOVES, MAX_RANGE, clamp, wrapAngle, seaIndexAt } from './world.mjs';
import { stepMotion, reloadSeconds, onUpRoll, gunsTotal, holdCapacity } from './sailing.mjs';
import { shiftFaction } from './economy.mjs';
import { logLine } from './state.mjs';

export const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
export const bearingTo = (a, b) => Math.atan2(b.x - a.x, b.z - a.z);

// Which broadside bears on a target: 'P' port, 'S' starboard, or null.
export function sideToFire(ship, target) {
  const rel = wrapAngle(bearingTo(ship, target) - ship.heading);
  if (rel > 0.5 && rel < 2.2) return 'S';
  if (rel < -0.5 && rel > -2.2) return 'P';
  return null;
}

export function gunsPerSide(ship) {
  return Math.max(1, Math.round(gunsTotal(ship) / 2));
}

export function sideReady(ship, side) {
  return side === 'P' ? ship.reloadP <= 0 : ship.reloadS <= 0;
}

export function rangeOf(game, ship) {
  // Long Chasers stretch a broadside; so does the Sovereign Deep's
  // clear air (THE LONG GUNS), for every hull that sails it.
  const base = MAX_RANGE * (ship.refits && ship.refits.has(8) ? 1.15 : 1)
    * (seaIndexAt(ship.x) === 9 ? 1.12 : 1);
  return base;
}

// Fire one broadside. Balls leave gun by gun, 70 ms apart, so a ripple
// of shot draws the arc. Hits are rolled now, landed when the ball does.
export function fireBroadside(game, shooter, side, target, shotIdx) {
  const shot = SHOT_TYPES[shotIdx];
  const guns = gunsPerSide(shooter);
  const d = dist(shooter, target);
  const range = rangeOf(game, shooter) * shot.range;
  if (d > range * 1.25) return false;
  if (shooter.kind === 'player') {
    // The Heated-Shot Furnace (refit 16) keeps the shot hot on a
    // single measure of powder.
    const powderCost = shotIdx === 6 && shooter.refits.has(16) ? 1 : shot.powder;
    if (game.player.powder < powderCost) {
      game.events.push({ kind: 'note', text: 'POWDER GONE — MAKE PORT AND BUY MORE' });
      return false;
    }
    game.player.powder -= powderCost;
    game.counters.broadsides += 1;
    game.counters.shotsFired += guns;
  }
  const isPlayer = shooter.kind === 'player';
  const skill = isPlayer ? 0.62 : shooter.skill * 0.8;
  let acc = skill * clamp(1.15 - d / (range * 1.6), 0.25, 1);
  if (isPlayer && onUpRoll(shooter)) acc *= 1.3;
  if (isPlayer && shooter.refits.has(18)) acc *= 1.12; // Deep Ballast: a steady platform
  if (target.speedKn > 8) acc *= 0.85;
  const night = game.dayFrac > 0.78 || game.dayFrac < 0.2;
  if (night && !(shooter.refits && shooter.refits.has(13))) acc *= 0.85;
  const sideSign = side === 'S' ? 1 : -1;
  const mx = shooter.x + Math.cos(shooter.heading) * sideSign * 9;
  const mz = shooter.z - Math.sin(shooter.heading) * sideSign * 9;
  for (let i = 0; i < guns; i++) {
    const lead = 0.55;
    const tx = target.x + Math.sin(target.heading) * target.speedKn * 2.35 * lead;
    const tz = target.z + Math.cos(target.heading) * target.speedKn * 2.35 * lead;
    const hit = game.rng() < acc;
    const missX = (game.rng() - 0.5) * 90, missZ = (game.rng() - 0.5) * 90;
    const gx = hit ? tx : tx + missX, gz = hit ? tz : tz + missZ;
    const flight = clamp(Math.hypot(gx - mx, gz - mz) / 300, 0.5, 2.4);
    game.balls.push({
      x: mx, y: 7, z: mz, t: -i * 0.07, flight,
      vx: (gx - mx) / flight, vz: (gz - mz) / flight,
      vy: 30 * flight * 0.5,
      hit, target, shooter, shotIdx, side, rangeYd: d,
    });
  }
  if (side === 'P') shooter.reloadP = reloadSeconds(game, shooter);
  else shooter.reloadS = reloadSeconds(game, shooter);
  shooter.warm = Math.min(1, shooter.warm + 0.34);
  game.effects.push({ kind: 'broadside', x: mx, z: mz, side });
  if (isPlayer) game.events.push({ kind: 'fired', side, shot: shot.name, up: onUpRoll(shooter) });
  return true;
}

function applyHit(game, ball) {
  const t = ball.target;
  if (t.sunk) return;
  const shot = SHOT_TYPES[ball.shotIdx];
  const fromPlayer = ball.shooter.kind === 'player';
  let hull = shot.hull, sail = shot.sail, crew = shot.crew;
  if (t.kind === 'player' && (ball.shotIdx === 1 || ball.shotIdx === 4) && t.refits.has(12)) sail *= 0.5; // Reinforced Masts blunt chain and bar
  t.hull -= hull * (0.8 + game.rng() * 0.5);
  t.sails = Math.max(0, t.sails - sail * (0.8 + game.rng() * 0.5));
  // No single ball takes more than a twentieth of a crew: grape and
  // canister bite by the broadside, not by the ball.
  const crewHit = Math.min(Math.round(crew * (0.5 + game.rng())), Math.max(1, Math.ceil(t.crewMax * 0.05)));
  if (crewHit > 0) t.crew = Math.max(0, t.crew - crewHit);
  if (ball.shotIdx === 3) t.burning = Math.min(6, t.burning + 2.5); // Fire Pot
  if (ball.shotIdx === 6) { // Heated Shot: fewer flames, but real ones
    const fromFurnace = ball.shooter.kind === 'player' && ball.shooter.refits.has(16);
    t.burning = Math.min(6, t.burning + (fromFurnace ? 2.2 : 1.4));
  }
  if (fromPlayer) {
    game.counters.hits += 1;
    if (ball.rangeYd) game.counters.longestHit = Math.max(game.counters.longestHit, ball.rangeYd);
  }
  game.effects.push({ kind: 'hit', x: t.x, z: t.z, part: hull >= sail ? 'hull' : 'sail' });
  if (t.hull <= 0 && !t.sunk) sinkShip(game, t, ball.shooter);
}

export function sinkShip(game, ship, byWhom) {
  ship.sunk = true; ship.sinkT = 0;
  const byPlayer = byWhom && byWhom.kind === 'player';
  if (ship.kind === 'player') {
    game.over = { title: 'THE GILTWAKE GOES DOWN', reason: 'Your hull gave out under fire. The Reach keeps what it catches.' };
    game.mode = 'over';
    return;
  }
  if (byPlayer) {
    game.counters.sinks += 1;
    game.player.doubloons += Math.round(ship.bounty / 2);
    if (ship.kind === 'merchant' || ship.kind === 'letter') {
      shiftFaction(game, 'company', -6); // the Company counts its hulls
      shiftFaction(game, 'factors', -3);
    }
    if (ship.kind === 'captain' || ship.kind === 'lord') shiftFaction(game, 'admiralty', 8);
    if (ship.kind === 'raider') shiftFaction(game, 'admiralty', 4);
    if (ship.kind === 'captain') defeatCaptain(game, ship, 'sunk');
    if (ship.kind === 'lord') defeatLord(game, ship);
    if (ship.kind === 'letter') completeLetter(game, 'sunk');
    game.events.push({ kind: 'banner', big: 'SUNK!', sub: `${ship.name.toUpperCase()} GOES DOWN — SALVAGE ${Math.round(ship.bounty / 2)} DOUBLOONS` });
  }
  game.effects.push({ kind: 'sinking', x: ship.x, z: ship.z });
}

export function defeatCaptain(game, ship, how) {
  if (ship.captainIdx !== undefined && !game.captainsDown.has(ship.captainIdx)) {
    game.captainsDown.add(ship.captainIdx);
    game.counters.captainsTaken += 1;
    game.events.push({ kind: 'banner', big: 'CAPTAIN TAKEN!', sub: `${ship.captainName.toUpperCase()} IS BEATEN — ${game.counters.captainsTaken} OF ${CAPTAINS.length}` });
  }
  void how;
}

export function defeatLord(game, ship) {
  if (ship.lordIdx !== undefined && !game.lordsDown.has(ship.lordIdx)) {
    game.lordsDown.add(ship.lordIdx);
    game.counters.lordsBeaten += 1;
    game.events.push({ kind: 'banner', big: 'SEA LORD BEATEN!', sub: `${ship.captainName.toUpperCase()} STRIKES — ${game.counters.lordsBeaten} OF ${SEA_LORDS.length}` });
  }
}

export function completeLetter(game, how) {
  if (!game.letter || game.letter.done) return;
  // A TAKE mark sunk instead of taken still closes the writ — at half
  // pay, for the factors wanted her afloat.
  const half = how === 'sunk' && game.letter.verb === 'TAKE';
  game.letter.done = true;
  game.counters.lettersDone += 1;
  shiftFaction(game, 'factors', 6); // the guild pays its debts, and remembers
  const pay = half ? Math.floor(game.letter.reward / 2) : game.letter.reward;
  game.player.doubloons += pay;
  game.events.push({ kind: 'banner', big: 'LETTER FULFILLED!', sub: half
    ? `THE ${game.letter.shipName.toUpperCase()} SUNK, NOT TAKEN — THE FACTORS PAY HALF, ${pay} DOUBLOONS`
    : `THE ${game.letter.shipName.toUpperCase()} — ${pay} DOUBLOONS FROM THE FACTORS` });
}

// Step every ball in flight; land the ones whose arc is done.
export function stepBalls(game, dt) {
  const keep = [];
  for (const b of game.balls) {
    b.t += dt;
    if (b.t < 0) { keep.push(b); continue; }
    const f = b.t / b.flight;
    if (f >= 1) {
      if (b.hit) applyHit(game, b);
      else game.effects.push({ kind: 'splash', x: b.x + b.vx * b.flight, z: b.z + b.vz * b.flight });
      continue;
    }
    b.px = b.x + b.vx * b.t;
    b.pz = b.z + b.vz * b.t;
    b.py = 7 + b.vy * b.t - 30 * b.t * b.t;
    keep.push(b);
  }
  game.balls = keep;
}

// Boarding: close enough, and she is beaten enough to take.
export function canBoard(game, enemy) {
  if (enemy.sunk || game.mode !== 'sail') return false;
  const reach = game.player.refits.has(10) ? 150 : 78;
  if (dist(game.player, enemy) > reach) return false;
  return enemy.struck || enemy.crew <= enemy.crewMax * 0.35 || enemy.hull <= enemy.hullMax * 0.28;
}

// --- boarding, fought in orders -------------------------------------------
// The grapples go over, a point-blank raking is fired if the bearing
// side stands loaded, and then it is orders against orders for up to
// three rounds: STORM THE STERNCASTLE, HOLD THE MAIN DECK, SEVER THE
// SHROUDS — each with its answer (move i beats move (i+2) mod 3). Her
// captain reads your last order if he is skilled. Win, and she is a
// prize to dispose of; lose, and the boarders are spent.
export function startBoarding(game, enemy) {
  const p = game.player;
  // Lash her alongside: matched heading, a hull's breadth to starboard.
  enemy.x = p.x + Math.cos(p.heading) * 27;
  enemy.z = p.z - Math.sin(p.heading) * 27;
  enemy.heading = p.heading;
  enemy.speedKn = 0; enemy.sailSet = 0.22;
  p.speedKn = Math.min(p.speedKn, 1.2);
  const board = {
    enemy, round: 1, phase: 'choose', waitT: 0,
    oursStart: Math.max(4, p.crew - 5), theirsStart: Math.max(1, enemy.crew),
    ours: 0, theirs: 0, log: [], lastPlayerMove: -1, grape: null,
  };
  board.ours = board.oursStart;
  board.theirs = board.theirsStart;
  // The raking before the grapples: grape or canister if that is what
  // stands loaded, round shot's splinters if it is all there is.
  const side = sideToFire(p, enemy);
  if (side && sideReady(p, side) && p.powder > 0) {
    if (side === 'P') p.reloadP = reloadSeconds(game, p); else p.reloadS = reloadSeconds(game, p);
    p.powder -= 1;
    const guns = gunsPerSide(p);
    const hits = Math.max(1, Math.round(guns * (0.35 + game.rng() * 0.3)));
    const sweep = (game.shotIdx === 2 || game.shotIdx === 5) ? 1.5 : 1;
    const down = Math.min(board.theirs - 2, Math.round(hits * sweep * (0.8 + game.rng() * 0.6)));
    board.grape = { fired: true, hits, down: Math.max(0, down), shot: SHOT_TYPES[game.shotIdx || 0].name };
    board.theirs -= board.grape.down;
    enemy.crew = board.theirs;
    board.log.push(`${board.grape.shot} BEFORE THE GRAPPLES: ${hits} HITS, ${board.grape.down} OF HERS DOWN`);
  } else {
    board.grape = { fired: false, hits: 0, down: 0, shot: '' };
    board.log.push('NO RAKING BEFORE THE GRAPPLES — THE BEARING GUNS STOOD EMPTY');
  }
  if (p.refits.has(3)) { board.ours = Math.round(board.ours * 1.2); board.oursStart = board.ours; } // Swivel Guns
  game.board = board;
  game.mode = 'board';
  game.events.push({ kind: 'banner', big: 'BOARDING ACTION!', sub: `GRAPPLES AWAY — ${board.ours} BOARDERS AGAINST ${board.theirs} ABOARD THE ${enemy.name.toUpperCase()}` });
}

export function chooseBoardMove(game, move) {
  const b = game.board;
  if (!b || b.phase !== 'choose' || game.mode !== 'board') return false;
  const p = game.player, e = b.enemy;
  // Her captain answers: a skilled one reads your last order and
  // plays its counter; a green one answers at hazard.
  let em;
  if (b.lastPlayerMove >= 0 && game.rng() < e.skill * 0.55) em = (b.lastPlayerMove + 1) % 3;
  else em = Math.floor(game.rng() * 3);
  const diff = ((move - em) % 3 + 3) % 3;
  const ratio = b.ours / Math.max(1, b.theirs);
  let ourLoss, theirLoss, verdict;
  if (diff === 1) {
    verdict = 'CARRIED';
    theirLoss = Math.round((3 + game.rng() * 5) * (0.7 + ratio * 0.5)) + (e.kind === 'lord' ? 0 : 1);
    ourLoss = Math.round(game.rng() * 3);
    if (move === 1) ourLoss = Math.min(ourLoss, 1); // a held deck bleeds least
  } else if (diff === 2) {
    verdict = 'THROWN BACK';
    ourLoss = Math.round((3 + game.rng() * 5) * (0.7 + Math.max(0, 1.2 - ratio) * 0.5));
    theirLoss = Math.round(game.rng() * 3);
  } else {
    verdict = 'HAND TO HAND';
    ourLoss = Math.round(2 + game.rng() * 3);
    theirLoss = Math.round(2 + game.rng() * 3);
  }
  if (move === 2 && diff === 1) e.sails = Math.max(0, e.sails - 18); // severed shrouds bring her rig down
  ourLoss = Math.min(ourLoss, Math.max(0, b.ours - 1));
  theirLoss = Math.min(theirLoss, b.theirs);
  b.ours -= ourLoss; b.theirs -= theirLoss;
  p.crew = Math.max(1, p.crew - ourLoss);
  e.crew = Math.max(0, b.theirs);
  b.log.push(`ROUND ${b.round}: ${BOARD_MOVES[move].name} AGAINST ${BOARD_MOVES[em].name}: ${verdict}, ${ourLoss} OF OURS AND ${theirLoss} OF HERS DOWN`);
  b.lastPlayerMove = move;
  b.waitT = 0;
  if (b.theirs <= 0) return finishBoardingWin(game);
  if (b.ours <= 2) return finishBoardingLoss(game);
  if (b.round >= 3) {
    // Three rounds fought: the deck is decided by who still stands.
    if (b.ours >= Math.ceil(b.theirs * 0.7)) {
      b.log.push('AT THE THIRD ROUND HER COLOURS COME DOWN — THE DECK IS OURS');
      return finishBoardingWin(game);
    }
    b.log.push('AT THE THIRD ROUND WE ARE BEATEN BACK TO THE GRAPPLES');
    return finishBoardingLoss(game);
  }
  b.round += 1;
  if (b.round === 3) b.log.push('ROUND 3 OF 3. HER SURVIVORS CROWD THE STERNCASTLE WITH PIKES AND PISTOLS.');
  return true;
}

function finishBoardingWin(game) {
  const b = game.board;
  game.counters.boardsWon += 1;
  buildPrize(game, b.enemy);
  game.events.push({ kind: 'banner', big: 'PRIZE TAKEN!', sub: `THE ${b.enemy.name.toUpperCase()} STRUCK HER COLOURS` });
  return true;
}

function finishBoardingLoss(game) {
  const p = game.player, e = game.board.enemy;
  p.hull = Math.max(1, p.hull - 12);
  e.struck = false;
  game.events.push({ kind: 'banner', big: 'REPELLED!', sub: `THROWN BACK FROM ${e.name.toUpperCase()} — THE BOARDERS ARE SPENT` });
  game.board = null;
  game.mode = 'sail';
  return true;
}

// While the player weighs an order, the fight does not wait forever:
// left alone, the men hold the deck by default.
export function stepBoarding(game, dt) {
  const b = game.board;
  if (!b || b.phase !== 'choose') return;
  b.waitT += dt;
  if (b.waitT > 4) chooseBoardMove(game, 1);
}

// --- the prize --------------------------------------------------------------
// A taken ship is a ledger page: her cargo by the ton and its worth,
// her coin, the commission she may close — and four ways to dispose
// of her, each with its own consequences in the world.
export function buildPrize(game, e) {
  const goodsList = Object.entries(e.cargo)
    .filter(([, tons]) => tons > 0)
    .map(([g, tons]) => ({ good: Number(g), name: GOODS[Number(g)].name, tons, value: tons * GOODS[Number(g)].base }));
  const goodsValue = goodsList.reduce((s, r) => s + r.value, 0);
  const coin = Math.round(e.bounty * 0.6) + 40 + Math.floor(game.rng() * 60);
  game.prize = {
    enemy: e, goodsList, goodsValue, coin, worth: coin + goodsValue,
    commission: e.kind === 'letter' && game.letter && !game.letter.done
      ? { shipName: e.name, reward: game.letter.reward } : null,
    broadsides: game.counters.broadsides, hits: game.counters.hits,
    longestHit: Math.round(game.counters.longestHit),
  };
  game.mode = 'prize';
}

function moveCargo(game, e) {
  const p = game.player;
  let moved = 0;
  for (const [g, tons] of Object.entries(e.cargo)) {
    const room = holdCapacity(p) - p.cargoTons;
    const take = Math.min(tons, Math.max(0, room - moved));
    if (take > 0) { p.cargo[g] = (p.cargo[g] || 0) + take; moved += take; }
  }
  p.cargoTons += moved;
  return moved;
}

function prizeTaken(game, e, how) {
  if (e.kind === 'captain') defeatCaptain(game, e, how);
  if (e.kind === 'lord') defeatLord(game, e);
  if (e.kind === 'letter') completeLetter(game, how);
}

export function applyPrizeChoice(game, choice) {
  const prize = game.prize;
  if (!prize || game.mode !== 'prize') return false;
  const p = game.player, e = prize.enemy;
  game.counters.prizesTaken += 1;
  if (choice === 'plunder') {
    const moved = moveCargo(game, e);
    p.doubloons += prize.coin;
    shiftFaction(game, 'anchorages', 4);
    if (e.kind === 'merchant') shiftFaction(game, 'factors', -5);
    prizeTaken(game, e, 'taken');
    game.events.push({ kind: 'banner', big: 'PLUNDERED!', sub: `${moved} TONS AND ${prize.coin} DOUBLOONS OVER THE SIDE — THE HULK IS LEFT TO THE REACH` });
    e.sunk = true; e.sinkT = 99;
  } else if (choice === 'take') {
    moveCargo(game, e);
    prizeTaken(game, e, 'taken');
    if (e.cls > p.cls) {
      const frac = clamp(e.hull / e.hullMax, 0.3, 0.9);
      const old = p.def;
      p.cls = e.cls; p.def = e.def;
      p.hullMax = e.def.hull + (p.refits.has(1) ? 25 : 0);
      p.hull = Math.round(p.hullMax * frac);
      p.crewMax = e.def.crew;
      p.crew = Math.min(p.crew + Math.floor(e.crew / 2), p.crewMax);
      p.doubloons += prize.coin;
      game.events.push({ kind: 'banner', big: 'A FINER SHIP!', sub: `YOU SAIL THE ${e.def.name.toUpperCase()} NOW — ${old.name.toUpperCase()} LEFT TO THE REACH` });
    } else {
      p.doubloons += prize.worth;
      p.crew = Math.max(5, p.crew - 4); // a prize crew sails her in
      game.events.push({ kind: 'banner', big: 'SENT IN!', sub: `THE ${e.name.toUpperCase()} MAKES PORT UNDER A PRIZE CREW — ${prize.worth} DOUBLOONS OF WORTH` });
    }
    e.sunk = true; e.sinkT = 99;
  } else if (choice === 'sink') {
    p.doubloons += Math.round(prize.coin / 2);
    game.counters.sinks += 1;
    shiftFaction(game, 'admiralty', -4);
    if (e.kind === 'merchant' || e.kind === 'letter') shiftFaction(game, 'company', -4);
    prizeTaken(game, e, 'sunk');
    game.events.push({ kind: 'banner', big: 'SENT DOWN!', sub: `THE ${e.name.toUpperCase()} GOES TO THE BOTTOM — SALVAGE ${Math.round(prize.coin / 2)} DOUBLOONS` });
    game.effects.push({ kind: 'sinking', x: e.x, z: e.z });
    e.sunk = true; e.sinkT = 0;
  } else if (choice === 'consort') {
    p.doubloons += Math.round(prize.coin / 2);
    shiftFaction(game, 'anchorages', 3);
    prizeTaken(game, e, 'taken');
    e.kind = 'consort';
    e.struck = false; e.sunk = false; e.aiState = 'follow';
    e.crew = Math.max(6, e.crew);
    e.fireCd = 3;
    game.events.push({ kind: 'banner', big: 'IN CONSORT!', sub: `THE ${e.name.toUpperCase()} SAILS UNDER YOUR FLAG — SHE WILL FIGHT BESIDE YOU` });
  } else return false;
  logLine(game, `Took the ${e.name} and chose to ${choice} her.`);
  game.prize = null;
  game.board = null;
  game.mode = 'sail';
  return true;
}

// One enemy's helm and guns for this tick.
export function stepEnemy(game, e, dt) {
  if (e.sunk) { e.sinkT += dt; return; }
  const p = game.player;
  if (e.kind === 'consort') {
    // A prize sailing in consort: she holds a station off the
    // player's quarter, and her guns answer any hostile sail.
    if (e.burning > 0) { e.burning -= dt; e.sails = Math.max(0, e.sails - 2.2 * dt); }
    const fx = p.x - Math.sin(p.heading) * 95 + Math.cos(p.heading) * 58;
    const fz = p.z - Math.cos(p.heading) * 95 - Math.sin(p.heading) * 58;
    const dF = Math.hypot(fx - e.x, fz - e.z);
    let desired = Math.atan2(fx - e.x, fz - e.z);
    let sail = dF > 280 ? 1 : dF > 70 ? 0.62 : 0.22;
    let foe = null, fd = 1e9;
    for (const o of game.enemies) {
      if (o === e || o.sunk || o.kind === 'consort') continue;
      const dd = dist(e, o);
      if (dd < fd) { fd = dd; foe = o; }
    }
    if (foe && fd < 430) {
      const brg = bearingTo(e, foe);
      const side = sideToFire(e, foe);
      desired = side ? e.heading : brg + (wrapAngle(e.heading - brg) > 0 ? 1.35 : -1.35);
      sail = fd > 380 ? 0.9 : 0.45;
      e.fireCd -= dt;
      if (side && e.fireCd <= 0 && fd < rangeOf(game, e)) {
        if (fireBroadside(game, e, side, foe, 0)) e.fireCd = 7 + game.rng() * 4;
        else e.fireCd = 1.5;
      }
    }
    e.sailSet += clamp(sail - e.sailSet, -dt, dt);
    const turn = clamp(wrapAngle(desired - e.heading) * 1.6, -1, 1);
    stepMotion(game, e, dt, turn);
    return;
  }
  const d = dist(e, p);
  e.think -= dt;
  // Fire pots burn: sails crisp, crew fight the flames.
  if (e.burning > 0) {
    e.burning -= dt;
    e.sails = Math.max(0, e.sails - 2.2 * dt);
    if (game.rng() < dt * 0.3) e.crew = Math.max(0, e.crew - 1);
  }
  const beaten = e.hull <= e.hullMax * 0.25 || e.crew <= e.crewMax * 0.2;
  if (e.kind === 'merchant') {
    if (d < 500 && p.speedKn > 2) e.aiState = 'flee';
    else if (e.aiState !== 'flee') e.aiState = 'sail';
  } else if (beaten && e.kind !== 'lord') {
    e.aiState = 'flee';
    if (d < 200) e.struck = true;
  } else if (d > 430) e.aiState = 'approach';
  else e.aiState = 'fight';

  let desired = e.heading, sail = 0.75;
  if (e.aiState === 'sail') { desired = 1.35; sail = 0.8; }
  if (e.aiState === 'approach') { desired = bearingTo(e, p); sail = 1; }
  if (e.aiState === 'flee') { desired = bearingTo(p, e); sail = 1; }
  if (e.aiState === 'fight') {
    // Hold her broadside to the player: course perpendicular to the bearing.
    const brg = bearingTo(e, p);
    const side = sideToFire(e, p);
    desired = side ? e.heading : brg + (wrapAngle(e.heading - brg) > 0 ? 1.35 : -1.35);
    sail = d > 380 ? 0.9 : 0.45;
    e.fireCd -= dt;
    if (side && e.fireCd <= 0 && d < rangeOf(game, e)) {
      // Shot chosen like a gunner: canister point-blank, grape against
      // a fuller deck, bar and chain for a fast target's rigging,
      // heated shot from a sea lord's furnace, round shot otherwise.
      let shotIdx = 0;
      if (d < 170) shotIdx = 5;
      else if (d < 230 && e.crew < p.crew) shotIdx = 2;
      else if (p.speedKn > 8) shotIdx = game.rng() < 0.5 ? 1 : 4;
      else if (e.kind === 'lord' && game.rng() < 0.4) shotIdx = 6;
      if (fireBroadside(game, e, side, p, shotIdx)) e.fireCd = 6 + game.rng() * 5;
      else e.fireCd = 1.5;
    }
  }
  e.sailSet += clamp(sail - e.sailSet, -dt, dt);
  const turn = clamp(wrapAngle(desired - e.heading) * 1.6, -1, 1);
  stepMotion(game, e, dt, e.aiState === 'sail' ? turn * 0.3 : turn);
}
