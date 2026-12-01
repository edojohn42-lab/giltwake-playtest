// GILTWAKE — economy.mjs
// One job: money and advancement. Port trade in fifteen goods, twenty
// refits from the shipwright, six officers to hire, repairs, powder and
// victuals, letters of marque accepted at the factors' office, treasure
// found the surveyor's way — by compass bearings crossed from two
// charted isles — and the twenty feats sealed as the run earns them.

import { WORLD, PORTS, GOODS, REFITS, OFFICERS, FEATS, ISLES, CAPTAINS, priceAt, priceFactor, bearingOf, clamp } from './world.mjs';
import { holdCapacity } from './sailing.mjs';
import { issueLetter, logLine } from './state.mjs';

export function cargoKinds(ship) {
  return Object.values(ship.cargo).filter((t) => t > 0).length;
}

export function cargoValue(ship) {
  let v = 0;
  for (const [g, tons] of Object.entries(ship.cargo)) v += tons * GOODS[g].base;
  return Math.round(v);
}

// The score the ranks are read from: coin, prizes, feats and fame.
export function scoreOf(game) {
  const c = game.counters;
  return Math.round(game.player.doubloons + cargoValue(game.player) * 0.5
    + c.captainsTaken * 260 + c.lordsBeaten * 700 + c.lettersDone * 220
    + c.treasuresDug * 180 + c.featsSealed * 120 + c.sinks * 90 + c.portsMade * 40);
}

export function nearestPort(game) {
  const p = game.player;
  let best = -1, bd = 1e9;
  PORTS.forEach((port, i) => {
    const d = Math.hypot(port.x - p.x, port.z - p.z);
    if (d < bd) { bd = d; best = i; }
  });
  return { idx: best, dist: bd };
}

export function enterPort(game, idx) {
  game.mode = 'port';
  game.portIdx = idx;
  if (!game.portsMadeSet.has(idx)) {
    game.portsMadeSet.add(idx);
    game.counters.portsMade += 1;
    logLine(game, `Made port at ${PORTS[idx].name}. ${PORTS[idx].note}.`);
  }
  // A surgeon's chest puts two wounded hands back on their feet.
  if (game.player.refits.has(14)) {
    game.player.crew = Math.min(game.player.crewMax, game.player.crew + 2);
  }
  game.events.push({ kind: 'banner', big: PORTS[idx].name.toUpperCase(), sub: PORTS[idx].note.toUpperCase() });
}

export function leavePort(game) {
  game.mode = 'sail';
  game.portIdx = -1;
  const p = game.player;
  p.x += 60; p.z += 40; // clear of the dock
}

export function buyGood(game, goodIdx) {
  const p = game.player;
  if (game.mode !== 'port') return false;
  const price = Math.round(priceAt(game.portIdx, goodIdx) * (p.officers.has(0) ? 0.9 : 1));
  if (p.doubloons < price || p.cargoTons >= holdCapacity(p)) return false;
  p.doubloons -= price;
  p.cargo[goodIdx] = (p.cargo[goodIdx] || 0) + 1;
  p.cargoTons += 1;
  return true;
}

export function sellGood(game, goodIdx) {
  const p = game.player;
  if (game.mode !== 'port' || !p.cargo[goodIdx]) return false;
  const price = Math.round(priceAt(game.portIdx, goodIdx) * (p.officers.has(0) ? 1.1 : 1));
  p.doubloons += price;
  p.cargo[goodIdx] -= 1;
  p.cargoTons -= 1;
  return true;
}

export function buyRefit(game, idx) {
  const p = game.player;
  if (game.mode !== 'port' || p.refits.has(idx) || p.doubloons < REFITS[idx].cost) return false;
  p.doubloons -= REFITS[idx].cost;
  p.refits.add(idx);
  if (idx === 1) { p.hullMax += 25; p.hull += 25; }        // Oakheart Hull
  if (idx === 5) { p.sailsMax = 120; p.sails = 120; }      // Fine Weather Sails
  game.events.push({ kind: 'note', text: `REFIT FITTED: ${REFITS[idx].name.toUpperCase()} — ${p.refits.size} OF ${REFITS.length}` });
  return true;
}

export function hireOfficer(game, idx) {
  const p = game.player;
  if (game.mode !== 'port' || p.officers.has(idx) || p.doubloons < OFFICERS[idx].cost) return false;
  p.doubloons -= OFFICERS[idx].cost;
  p.officers.add(idx);
  game.events.push({ kind: 'note', text: `${OFFICERS[idx].role.toUpperCase()} SHIPPED: ${OFFICERS[idx].name.toUpperCase()} — ${p.officers.size} OF ${OFFICERS.length}` });
  return true;
}

export function hireHands(game, n) {
  const p = game.player;
  if (game.mode !== 'port') return 0;
  let hired = 0;
  while (hired < n && p.crew < p.crewMax && p.doubloons >= 12) {
    p.doubloons -= 12; p.crew += 1; hired += 1;
  }
  return hired;
}

export function repair(game, what) {
  const p = game.player;
  if (game.mode !== 'port') return false;
  const bill = p.officers.has(5) ? 0.75 : 1; // the Purser talks the yard down
  if (what === 'hull') {
    const need = p.hullMax - p.hull, cost = Math.ceil(need * 1.2 * bill);
    if (need <= 0 || p.doubloons < cost) return false;
    p.doubloons -= cost; p.hull = p.hullMax; return true;
  }
  const need = p.sailsMax - p.sails, cost = Math.ceil(need * 0.8 * bill);
  if (need <= 0 || p.doubloons < cost) return false;
  p.doubloons -= cost; p.sails = p.sailsMax; return true;
}

export function buyPowder(game, n) {
  const p = game.player;
  if (game.mode !== 'port' || p.doubloons < n * 6) return false;
  p.doubloons -= n * 6; p.powder += n; return true;
}

export function buyVictuals(game, days) {
  const p = game.player;
  if (game.mode !== 'port' || p.doubloons < days * 4) return false;
  p.doubloons -= days * 4; p.victuals += days; return true;
}

export function acceptLetter(game) {
  if (game.mode !== 'port' || game.letter) return false;
  issueLetter(game);
  return true;
}

// --- treasure by bearings ---------------------------------------------------
// A chart names two charted isles. Sail within sight of one and take
// its bearing: the line is inked on the chart. Cross both lines and
// their intersection — the fix — is where the treasure lies.
export function currentChart(game) {
  return game.charts[game.chartIdx] || null;
}

// How close to a landmark isle you must lie to take its bearing; the
// Bearing Compass refit doubles the reach of the glass.
export function bearingRange(game) {
  return game.player.refits.has(17) ? 680 : 340;
}

// The current chart's landmark the player could take a bearing from
// right now: { which, isle, dist } or null.
export function nearMark(game) {
  const chart = currentChart(game);
  if (!chart || chart.dug || chart.fixed) return null;
  const p = game.player, range = bearingRange(game);
  for (let w = 0; w < 2; w++) {
    if (chart.taken[w]) continue;
    const isle = ISLES[chart.marks[w]];
    const d = Math.hypot(isle.x - p.x, isle.z - p.z);
    if (d <= range) return { which: w, isle, dist: d };
  }
  return null;
}

// Take the bearing from the landmark in reach. When the second line is
// laid, the two are crossed by plain trigonometry and the fix inked.
export function takeBearing(game) {
  const chart = currentChart(game);
  const nm = nearMark(game);
  if (!chart || !nm) return false;
  chart.taken[nm.which] = true;
  game.chartedIsles.add(chart.marks[nm.which]);
  const other = 1 - nm.which;
  game.events.push({ kind: 'note', text: `BEARING TAKEN FROM ${nm.isle.name.toUpperCase()} — ${chart.taken[0] && chart.taken[1] ? 'THE LINES CROSS' : 'ONE LINE INKED, ONE TO LAY'}` });
  if (chart.taken[other]) {
    // Two rays: landmark + t*(sin b, cos b). Solve for their crossing.
    const A = ISLES[chart.marks[0]], B = ISLES[chart.marks[1]];
    const dA = { x: Math.sin(chart.bearings[0]), z: Math.cos(chart.bearings[0]) };
    const dB = { x: Math.sin(chart.bearings[1]), z: Math.cos(chart.bearings[1]) };
    const den = dA.x * dB.z - dA.z * dB.x;
    if (Math.abs(den) > 1e-6) {
      const t = ((B.x - A.x) * dB.z - (B.z - A.z) * dB.x) / den;
      chart.fixX = A.x + dA.x * t;
      chart.fixZ = A.z + dA.z * t;
    } else { chart.fixX = chart.x; chart.fixZ = chart.z; }
    chart.fixed = true;
    game.counters.fixes += 1;
    game.events.push({ kind: 'banner', big: 'BEARINGS CROSSED!', sub: `CHART ${chart.n} — THE FIX IS INKED WHERE THE LINES MEET` });
    logLine(game, `Crossed bearings from ${ISLES[chart.marks[0]].name} and ${ISLES[chart.marks[1]].name}: the ${chart.n}th treasure is fixed.`);
  }
  return true;
}

// Dig where the crossed bearings fixed the treasure — and only there.
export function digTreasure(game) {
  const chart = currentChart(game);
  if (!chart || chart.dug || !chart.fixed) return false;
  const p = game.player;
  if (Math.hypot(chart.fixX - p.x, chart.fixZ - p.z) > 150) return false;
  chart.dug = true;
  game.chartIdx += 1;
  game.counters.treasuresDug += 1;
  p.doubloons += chart.gold;
  game.events.push({ kind: 'banner', big: 'TREASURE!', sub: `CHART ${chart.n} OF 12 GIVES UP ${chart.gold} DOUBLOONS` });
  logLine(game, `Dug the ${chart.n}th treasure: ${chart.gold} doubloons where the bearings crossed.`);
  return true;
}

// Seal any feat the run has just earned. Returns newly sealed ids.
export function checkFeats(game) {
  const c = game.counters, p = game.player;
  const have = (id) => game.feats.has(id);
  const seal = (id) => {
    if (have(id)) return;
    game.feats.add(id);
    c.featsSealed += 1;
    const f = FEATS.find((x) => x.id === id);
    game.events.push({ kind: 'feat', text: `FEAT SEALED: ${f.name.toUpperCase()} — ${c.featsSealed} OF ${FEATS.length}` });
  };
  if (c.hits > 0) seal('first-blood');
  if (c.broadsides >= 10) seal('broadside-artist');
  if (c.boardsWon >= 1) seal('first-prize');
  if (c.boardsWon >= 3) seal('boarder');
  if (c.treasuresDug >= 3) seal('treasure');
  if (cargoKinds(p) >= 8) seal('spice-baron');
  if (c.stormTime >= 60) seal('storm-rider');
  if (c.captainsTaken >= 4) seal('captain-taker');
  if (c.lordsBeaten >= 1) seal('lord-slayer');
  if (c.lettersDone >= 6) seal('letter-man');
  if (game.seasMadeSet.size >= 10) seal('eastbound');
  if (p.doubloons >= 5000) seal('rich');
  if (c.sinks >= 5) seal('gunner');
  if (c.freed >= 3) seal('merciful');
  if (p.refits.size >= 8) seal('well-found');
  if (p.officers.size >= 6) seal('full-company');
  if (c.fixes >= 2) seal('true-bearings');
  if (c.lordsBeaten >= 2) seal('sky-taker');
  if (p.cls >= 7) seal('greater-hull');
  if (game.inked.size >= 300) seal('chartmaker');
  return game.feats;
}

// Let a struck ship go free instead of taking her.
export function letGo(game, enemy) {
  if (enemy.sunk || !enemy.struck) return false;
  enemy.struck = false;
  enemy.aiState = 'flee';
  game.counters.freed += 1;
  shiftFaction(game, 'factors', 4);   // mercy is good business
  shiftFaction(game, 'admiralty', 3); // and the law notices it too
  game.events.push({ kind: 'note', text: `${enemy.name.toUpperCase()} LET GO — MERCY ${game.counters.freed} OF 3 FOR THE FEAT` });
  return true;
}

// --- the four powers -----------------------------------------------------
// Standings move when the Reach's powers hear of your work: sinkings,
// takings, letters fulfilled, prizes disposed of.
export function shiftFaction(game, key, amt) {
  game.factions[key] = clamp(game.factions[key] + amt, -100, 100);
}

// --- the chart's intelligence ---------------------------------------------
// The next captains still at large, with the bounties on their heads
// and the waters they were last reported working (deterministic pins).
export function wantedCaptains(game, n = 3) {
  const out = [];
  CAPTAINS.forEach((c, i) => {
    if (game.captainsDown.has(i) || out.length >= n) return;
    const sea = i % 10;
    out.push({
      idx: i, cap: c, bounty: 500 + i * 160, sea,
      x: sea * WORLD.seaWidth + 180 + ((i * 397) % 600),
      z: -1000 + ((i * 613) % 2000),
    });
  });
  return out;
}

// The letter's mark, as the chart reports her: a named ship and the
// bearing of her hunting ground from where you lie.
export function letterTarget(game) {
  if (!game.letter || game.letter.done) return null;
  const L = game.letter;
  const x = L.sea * WORLD.seaWidth + 480;
  const z = ((L.n * 331) % 1600) - 800;
  const deg = Math.round(((bearingOf(game.player.x, game.player.z, x, z) * 180 / Math.PI) + 360) % 360);
  return { shipName: L.shipName, sea: L.sea, x, z, bearingDeg: deg, reward: L.reward };
}

// What a sea sells cheap and buys dear, read off its first port's
// factors' prices — the chart panel's trade line.
export function seaTrade(seaIdx) {
  const portIdx = seaIdx * 3;
  const fac = GOODS.map((g, gi) => ({ name: g.name, f: priceFactor(portIdx, gi) }));
  const sells = [...fac].sort((a, b) => a.f - b.f).slice(0, 2).map((e) => e.name.toUpperCase());
  const buys = [...fac].sort((a, b) => b.f - a.f).slice(0, 2).map((e) => e.name.toUpperCase());
  return { sells, buys };
}

export { clamp };
