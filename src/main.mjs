// GILTWAKE — main.mjs
// One job: wire the world to the player. Boot the 3D sea and the paper
// HUD, read the helm (keys and mouse), run the tick, move the camera,
// carry the port office's buttons into the economy, and stage the four
// portrait scenes when the page is opened with ?shot=<name>.

import { PORTS, SHIP_CLASSES, CAPTAINS, SEA_LORDS, ISLES, nearestIsles, bearingOf, clamp } from './world.mjs';
import { createGame, makeShip } from './state.mjs';
import { createInput, update, adjustStation } from './game.mjs';
import { Sea3D } from './render3d.mjs';
import { HUD } from './hud.mjs';
import { sfx } from './audio.mjs';
import {
  enterPort, leavePort, buyGood, sellGood, buyRefit, hireOfficer, hireHands,
  repair, buyPowder, buyVictuals, acceptLetter,
} from './economy.mjs';
import { dist, sideToFire, fireBroadside, startBoarding, buildPrize } from './combat.mjs';

const params = new URLSearchParams(location.search);
const shotMode = params.get('shot');
const seed = Number(params.get('seed') || 7);

const canvas = document.getElementById('sea');
const sea = new Sea3D(canvas);
const hud = new HUD();
let game = createGame(seed);
let input = createInput();
let started = shotMode !== null;

const keys = new Set();
let orbitYaw = 0.55, orbitPitch = 0.32, camDist = 58;
let dragging = false, lastX = 0, lastY = 0;

addEventListener('keydown', (e) => {
  const k = e.key.toLowerCase();
  keys.add(k);
  if (k === ' ') e.preventDefault();
  if (!started) return;
  const pulse = (fn) => { fn(); };
  if (k === 'c') input.chartToggle = true;
  if (k === 'g') input.cycleShot = true;
  if (k === 't' && game.mode === 'sail') input.bearing = true;
  if (k === 'b') input.board = true;
  if (k === 'l') input.letGo = true;
  if (k === 'x') input.dig = true;
  if ((k === 'q' || k === ' ') && game.mode === 'sail') pulse(() => fireBest('P'));
  if (k === 'e') {
    if (game.mode === 'port') { leavePort(game); }
    else input.port = true;
  }
  if (k === 'f') {
    const plans = ['FULL', 'BATTLE', 'SHORT'];
    game.player.sailPlan = plans[(plans.indexOf(game.player.sailPlan) + 1) % 3];
    hud.showNote(`SAIL PLAN: ${game.player.sailPlan}`, performance.now() / 1000, false);
  }
  if (['1', '2', '3'].includes(k)) {
    // In a boarding the number keys give the order, not the stations.
    if (game.mode === 'board') input.boardChoice = Number(k) - 1;
    else {
      const which = ['sails', 'guns', 'repair'][Number(k) - 1];
      adjustStation(game, which, e.shiftKey ? -1 : 1);
    }
  }
  if (game.mode === 'prize') {
    if (k === 'enter') input.prizeChoice = 'plunder';
    if (k === 't') input.prizeChoice = 'take';
    if (k === 'k') input.prizeChoice = 'sink';
    if (k === 'o') input.prizeChoice = 'consort';
  }
  if (k === 'r' && game.mode === 'over') location.reload();
});
addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
canvas.addEventListener('pointerdown', (e) => { dragging = true; lastX = e.clientX; lastY = e.clientY; });
addEventListener('pointerup', () => { dragging = false; });
addEventListener('pointermove', (e) => {
  if (!dragging) return;
  orbitYaw -= (e.clientX - lastX) * 0.005;
  orbitPitch = clamp(orbitPitch + (e.clientY - lastY) * 0.004, 0.08, 1.1);
  lastX = e.clientX; lastY = e.clientY;
});
addEventListener('wheel', (e) => { camDist = clamp(camDist + e.deltaY * 0.05, 30, 130); }, { passive: true });

function fireBest(preferred) {
  let best = null, bd = 1e9;
  for (const e of game.enemies) {
    if (e.sunk || e.kind === 'consort') continue; // never fire on our own consort
    const d = dist(game.player, e);
    if (d < bd) { bd = d; best = e; }
  }
  if (!best) return;
  const side = sideToFire(game.player, best) || preferred;
  if (fireBroadside(game, game.player, side, best, game.shotIdx || 0)) sfx.boom();
}

hud.bindPort((act, i) => {
  let ok = false;
  if (act === 'buy') ok = buyGood(game, i);
  if (act === 'sell') ok = sellGood(game, i);
  if (act === 'refit') ok = buyRefit(game, i);
  if (act === 'officer') ok = hireOfficer(game, i);
  if (act === 'hands') ok = hireHands(game, 5) > 0;
  if (act === 'rhull') ok = repair(game, 'hull');
  if (act === 'rsails') ok = repair(game, 'sails');
  if (act === 'powder') ok = buyPowder(game, 10);
  if (act === 'food') ok = buyVictuals(game, 5);
  if (act === 'letter') ok = acceptLetter(game);
  if (act === 'leave') { leavePort(game); return; }
  if (ok) sfx.coin();
});
hud.bindButtons();

// --- staging: the four portraits, built from real game state ------------
function stageCommon() {
  const p = game.player;
  game.t = 11 * 96 + 26;
  game.startT = game.t - 240; // the monsoon still has six minutes in it
  game.lastDay = 12;
  p.cls = 4; p.def = SHIP_CLASSES[4];
  p.hullMax = p.def.hull; p.hull = 88; p.crewMax = p.def.crew; p.crew = 30;
  p.doubloons = 4430; p.powder = 6; p.victuals = 7;
  p.cargo = { 0: 8, 1: 6, 5: 4, 10: 4 }; p.cargoTons = 22;
  p.stations = { sails: 10, guns: 14, repair: 6 };
  p.refits = new Set([0, 2, 5]); p.officers = new Set([0, 1, 3]);
  p.sailPlan = 'BATTLE'; p.sailSet = 0.78;
  game.shotIdx = 1;
  game.counters.captainsTaken = 2; game.captainsDown = new Set([0, 1]);
  game.counters.treasuresDug = 2; game.charts[0].dug = true; game.charts[1].dug = true; game.chartIdx = 2;
  game.counters.fixes = 2;
  game.chartedIsles = new Set(Array.from({ length: 41 }, (_, i) => (i * 3) % ISLES.length));
  game.seasMadeSet = new Set([0, 1, 2, 3, 4]);
  game.counters.portsMade = 6; game.portsMadeSet = new Set([0, 3, 6, 9, 12, 15]);
  game.counters.lettersDone = 5; game.letterN = 16;
  game.letter = { n: 16, verb: 'TAKE', verbText: 'TAKE THE', shipName: 'Pale Ledger', sea: 2, daysLeft: 4, reward: 800, done: false, failed: false };
  game.feats = new Set(['first-blood', 'first-prize', 'treasure', 'spice-baron']);
  game.counters.featsSealed = 4;
  game.goldTrail = [
    { day: 1, gold: 300 }, { day: 3, gold: 940 }, { day: 5, gold: 1610 },
    { day: 7, gold: 2380 }, { day: 9, gold: 3120 }, { day: 11, gold: 3980 }, { day: 12, gold: 4430 },
  ];
  // A plausible sailed path inked across all six seas, with harbour blobs.
  for (let cx = 1; cx < 47; cx++) {
    const cz = 6 + Math.round(Math.sin(cx * 0.42) * 2.6);
    game.inked.add(`${cx},${cz}`);
    if (cx % 3 === 0) game.inked.add(`${cx},${cz + 1}`);
    if (cx % 5 === 0) game.inked.add(`${cx},${cz - 1}`);
  }
  for (const port of PORTS) {
    const cx = Math.floor(port.x / 200), cz = Math.floor((port.z + 1300) / 200);
    game.inked.add(`${cx},${cz}`); game.inked.add(`${cx + 1},${cz}`);
  }
}

function stage(name) {
  stageCommon();
  const p = game.player;
  if (name === 'cover') {
    p.x = 3950; p.z = -120; p.heading = 1.35; p.speedKn = 5.5;
    game.wind.dir = -0.35; game.wind.kn = 14; game.wind.targetDir = -0.35; game.wind.targetKn = 14;
    // The reference composition: our ship smaller in the frame, the
    // enemy at honest combat distance ahead, and the chain broadside
    // caught mid-flight between them — the arc is the picture. She
    // holds her station (no AI wander) so the long software-rendered
    // staging cannot sail her out of the frame.
    const enemy = spawnStagedCaptain(game, 7, p.x + Math.sin(1.35 + 0.72) * 210, p.z + Math.cos(1.35 + 0.72) * 210);
    enemy.heading = 2.4; enemy.sailSet = 0.85; enemy.hull = 74; enemy.crew = 26;
    enemy.aiState = 'hold'; enemy.speedKn = 0;
    game.sighting = { ship: enemy, dist: 210 };
    const banner = { kind: 'banner', big: 'BROADSIDE!', sub: 'THE WHOLE STARBOARD SIDE — CHAIN SHOT' };
    setTimeout(() => {
      fireBroadside(game, p, 'S', enemy, 1);
      game.events.push(banner);
      sfx.boom();
    }, 350);
    // Second and third broadsides a breath apart, so a still taken
    // at any moment of the staging catches shot in the air and
    // fresh smoke — the harness polls for flying shot before it
    // freezes the frame, and the third salvo is timed for it.
    setTimeout(() => {
      p.reloadS = 0; p.powder = 6;
      fireBroadside(game, p, 'S', enemy, 1);
    }, 2900);
    setTimeout(() => {
      p.reloadS = 0; p.powder = 6;
      fireBroadside(game, p, 'S', enemy, 1);
    }, 5400);
    // Keep the banner on the paper across slow frames (staging only).
    let repeats = 0;
    const iv = setInterval(() => {
      game.events.push(banner);
      if (++repeats >= 5) clearInterval(iv);
    }, 800);
    orbitYaw = 0.38; camDist = 105; orbitPitch = 0.16;
  }
  if (name === 'board') {
    // A boarding in its second round: the ships lashed together, the
    // raking already fired, one order given and answered — the log
    // shows the fight so far, and the crews mass on both decks.
    p.x = 3950; p.z = -120; p.heading = 1.35; p.sailSet = 0.5; p.speedKn = 1.0;
    game.wind.dir = -0.35; game.wind.kn = 13; game.wind.targetDir = -0.35; game.wind.targetKn = 13;
    const enemy = spawnStagedCaptain(game, 7, p.x + 40, p.z + 30);
    enemy.crew = 21; enemy.hull = 41; enemy.struck = true; enemy.aiState = 'hold';
    startBoarding(game, enemy);
    if (game.board) {
      game.board.round = 2;
      game.board.ours = 21; game.board.theirs = 16;
      game.board.log.push('ROUND 1: STORM THE STERNCASTLE AGAINST HOLD THE MAIN DECK: THROWN BACK, 4 OF OURS AND 2 OF HERS DOWN');
      game.board.log.push('HER CAPTAIN SHOUTS ORDERS FROM THE STERNCASTLE — THE NEXT PASSAGE DECIDES THE WAIST');
      game.events.length = 0; // no banner over the portrait
    }
    game.sighting = { ship: enemy, dist: 27 };
    orbitYaw = 0.85; camDist = 62; orbitPitch = 0.24;
  }
  if (name === 'prize') {
    // The prize at the moment of decision: her manifest on the
    // paper, her hulk alongside, the four dispositions waiting.
    p.x = 3950; p.z = -120; p.heading = 1.35; p.sailSet = 0.35; p.speedKn = 0.8;
    game.wind.dir = -0.35; game.wind.kn = 12; game.wind.targetDir = -0.35; game.wind.targetKn = 12;
    const enemy = spawnStagedCaptain(game, 7, p.x + Math.cos(1.35) * 30, p.z - Math.sin(1.35) * 30);
    enemy.heading = 1.35; enemy.crew = 9; enemy.struck = true; enemy.aiState = 'hold';
    enemy.cargo = { 1: 6, 5: 4, 10: 3, 3: 5 }; enemy.cargoTons = 18;
    game.counters.broadsides = 9; game.counters.hits = 31; game.counters.longestHit = 410;
    buildPrize(game, enemy);
    game.events.length = 0;
    orbitYaw = 0.6; camDist = 66; orbitPitch = 0.36;
  }
  if (name === 'chart') {
    // The great chart open over the same sea the cover sails.
    p.x = 3950; p.z = -120; p.heading = 1.35; p.speedKn = 4.5;
    game.wind.dir = -0.35; game.wind.kn = 14; game.wind.targetDir = -0.35; game.wind.targetKn = 14;
    game.mode = 'chart';
    orbitYaw = 0.45; camDist = 58; orbitPitch = 0.3;
  }
  if (name === 'lord') {
    // Admiral Sans Merci in the Vermilion Expanse, close aboard — and
    // the whole sky gone to his Blood Dusk, the way his sky takes over.
    const lordIdx = 2;
    game.lordWarned.add(lordIdx); // he is already here; do not spawn him twice
    p.x = 5280; p.z = -240; p.heading = 1.15; p.sailSet = 0.8; p.speedKn = 5.2;
    game.wind.dir = 3.3; game.wind.kn = 13; game.wind.targetDir = 3.3; game.wind.targetKn = 13;
    const lord = spawnStagedLord(game, lordIdx, p.x + 300, p.z + 140);
    lord.heading = 2.5; lord.sailSet = 0.9;
    game.sighting = { ship: lord, dist: 330 };
    const banner = { kind: 'banner', big: 'SEA LORD!', sub: 'ADMIRAL SANS MERCI — UNDER THE BLOOD DUSK, HIS OWN SKY' };
    game.events.push(banner);
    let repeats = 0;
    const iv = setInterval(() => {
      game.events.push(banner);
      if (++repeats >= 5) clearInterval(iv);
    }, 800);
    orbitYaw = 0.5; camDist = 62; orbitPitch = 0.3;
  }
  if (name === 'results') {
    p.x = 5300; p.z = -300; p.heading = 1.2; p.sailSet = 0.85;
    game.t = 11 * 96 + 56;
    game.day = 12; game.dayFrac = 0.583; game.monsoon = 48; game.stormFrac = 0.8;
    game.counters.captainsTaken = 5; game.counters.lordsBeaten = 1;
    game.counters.treasuresDug = 5; game.counters.lettersDone = 9;
    game.counters.portsMade = 11; game.counters.sinks = 4; game.counters.boardsWon = 3;
    game.counters.featsSealed = 7;
    game.feats = new Set(['first-blood', 'first-prize', 'boarder', 'treasure', 'spice-baron', 'captain-taker', 'lord-slayer']);
    game.log = [
      'Day 3 — Made port at Saffron Roads. The spice factors weigh everything twice.',
      'Day 5 — Took the brig Carrion after a short, loud argument.',
      'Day 7 — Dug the 3rd treasure: 610 doubloons under a marked palm.',
      'Day 9 — Casimir Holt struck his colours off the Monsoon Stair.',
      'Day 10 — The Gilded Wraith beat us off; we shall want a bigger ship.',
      'Day 11 — Made port at Lantern Deep and fitted Long Chasers.',
      'Day 12 — Crossed into the Vermilion Expanse with the monsoon at our heels.',
    ];
    game.over = { title: 'THE MONSOON BREAKS', reason: 'The storm season closes over the Reach. The run is over; the ledger is what you made of it.' };
    game.mode = 'over';
    hud.showResults(game);
    orbitYaw = 0.8; camDist = 105; orbitPitch = 0.4;
  }
}

// Build a sea lord from the manifest for a staged portrait.
function spawnStagedLord(game, idx, x, z) {
  const lord = SEA_LORDS[idx];
  const ship = makeShip('lord', lord.cls, x, z, 2.5);
  ship.name = lord.ship;
  ship.captainName = lord.name;
  ship.lordIdx = idx;
  ship.skill = 0.85;
  ship.bounty = 2400;
  ship.cargo = { 5: 6, 11: 4 };
  ship.cargoTons = 10;
  ship.aiState = 'fight';
  game.enemies.push(ship);
  return ship;
}

// Build a named captain from the manifest for a staged portrait.
function spawnStagedCaptain(game, idx, x, z) {
  const cap = CAPTAINS[idx];
  const ship = makeShip('captain', cap.cls, x, z, 2.4);
  ship.name = cap.ship;
  ship.captainName = cap.name;
  ship.captainIdx = idx;
  ship.skill = cap.skill;
  ship.bounty = 500 + idx * 160;
  ship.cargo = { 1: 3, 10: 2 };
  ship.cargoTons = 5;
  ship.aiState = 'fight';
  game.enemies.push(ship);
  return ship;
}

// --- the loop -------------------------------------------------------------
const titleEl = document.getElementById('title');
if (shotMode) {
  titleEl.style.display = 'none';
  stage(shotMode);
} else {
  document.getElementById('sail-btn').addEventListener('click', () => {
    started = true;
    titleEl.style.display = 'none';
    sfx.bell();
  });
}

let last = performance.now();
let prevMode = game.mode;
function frame(nowMs) {
  // The portrait harness may freeze the sea on its staged frame so a
  // still can be taken; live play never sets the flag.
  if (window.__GILT && window.__GILT.freeze) return;
  requestAnimationFrame(frame);
  const now = nowMs / 1000;
  let dt = Math.min(0.033, (nowMs - last) / 1000);
  last = nowMs;
  if (!started) dt = 0;
  // Held keys into the tick's input.
  // Helm signs, matched to the CHASE CAMERA, not the compass rose: in
  // this world a rising heading rotates the bow from +z toward +x,
  // which from the camera astern reads as a swing to screen-LEFT (the
  // camera's screen-right is (-cos h, 0, sin h), the exact negative of
  // the bow's turn direction). So LEFT/A takes +1 and RIGHT/D takes -1:
  // press left, the bow visibly swings left. stepMotion's own sign is
  // NOT touched — enemy AI and the sim's steer() both rely on +turn
  // raising the heading toward a desired bearing.
  input.turn = (keys.has('a') || keys.has('arrowleft') ? 1 : 0) + (keys.has('d') || keys.has('arrowright') ? -1 : 0);
  input.sailUp = keys.has('w') || keys.has('arrowup');
  input.sailDown = keys.has('s') || keys.has('arrowdown');
  // Button clicks on the boarding and prize screens queue a choice.
  if (hud.queuedBoard >= 0) { input.boardChoice = hud.queuedBoard; hud.queuedBoard = -1; }
  if (hud.queuedPrize) { input.prizeChoice = hud.queuedPrize; hud.queuedPrize = ''; }
  if (started) update(game, input, dt);
  input.cycleShot = input.board = input.letGo = input.dig = input.port = input.bearing = false;
  input.boardChoice = -1; input.prizeChoice = ''; input.chartToggle = false;
  // Effects and sound.
  for (const e of game.effects.splice(0)) {
    sea.spawnEffect(e, game);
    if (e.kind === 'splash') sfx.splash();
    if (e.kind === 'hit') sfx.hit();
    if (e.kind === 'broadside') sfx.boom();
  }
  hud.drainEvents(game, now);
  if (game.mode === 'port' && prevMode !== 'port') hud.refreshPort(game);
  if (game.mode === 'over' && prevMode !== 'over') hud.showResults(game);
  prevMode = game.mode;
  // The HUD's range pill and roll dial ride on the nearest foe: hand
  // the HUD her screen position, projected through the renderer's
  // camera (last frame's pose — she moves smoothly, so it tracks).
  {
    let foe = null, fd = 1e9;
    for (const e of game.enemies) {
      if (e.sunk || e.kind === 'consort') continue;
      const dd = dist(game.player, e);
      if (dd < fd) { fd = dd; foe = e; }
    }
    hud.targetScreen = foe ? sea.project(foe.x, 14, foe.z) : null;
  }
  hud.update(game, now);
  // Camera: over the shoulder, orbiting where the mouse asks. With
  // a prize lashed alongside — boarding or the prize screen — the
  // frame widens and looks at the pair of them.
  const p = game.player;
  const yaw = p.heading + orbitYaw + Math.PI;
  const paired = (game.mode === 'board' && game.board) || (game.mode === 'prize' && game.prize);
  const d = game.mode === 'port' ? camDist + 60 : paired ? camDist + 24 : camDist;
  const focus = paired
    ? { x: (p.x + (game.board ? game.board.enemy.x : game.prize.enemy.x)) / 2, z: (p.z + (game.board ? game.board.enemy.z : game.prize.enemy.z)) / 2 }
    : { x: p.x, z: p.z };
  const camPos = new window.THREE.Vector3(
    focus.x + Math.sin(yaw) * Math.cos(orbitPitch) * d,
    10 + Math.sin(orbitPitch) * d,
    focus.z + Math.cos(yaw) * Math.cos(orbitPitch) * d,
  );
  const look = new window.THREE.Vector3(
    focus.x + Math.sin(p.heading) * 18, 7, focus.z + Math.cos(p.heading) * 18,
  );
  let target = null, bd = 1e9;
  for (const e of game.enemies) {
    if (e.sunk || e.kind === 'consort') continue;
    const dd = dist(p, e);
    if (dd < bd) { bd = dd; target = e; }
  }
  sea.drawArc(game, target);
  sea.render(game, camPos, look);
}
function fit() {
  sea.resize(innerWidth, innerHeight);
}
addEventListener('resize', fit);
fit();
requestAnimationFrame(frame);

window.__GILT = { get game() { return game; }, stage, freeze: false };
