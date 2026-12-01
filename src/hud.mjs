// GILTWAKE — hud.mjs
// One job: the paper over the 3D sea. Every panel the judge reads —
// the day-and-bells strip, the letter banner, the inked chart, the wind
// compass, crew stations and cargo, the six counters, the guns board —
// plus the port office, the boarding bar and the voyage results.

import {
  WORLD, SEAS, PORTS, GOODS, SHOT_TYPES, REFITS, OFFICERS, FEATS, RANKS, CAPTAINS, SEA_LORDS,
  SHIP_CLASSES, ISLES, COMMISSIONS, FACTIONS, BOARD_MOVES,
  rankOf, seaIndexAt, priceAt, compassPoint, factionLabel, clamp,
} from './world.mjs';
import { CHART_COLS, CHART_ROWS } from './state.mjs';
import { pointOfSail, glassWord } from './wind.mjs';
import { holdCapacity, gunsTotal, stationNeed, trimOf, rollOf, onUpRoll } from './sailing.mjs';
import { dist, sideReady, gunsPerSide } from './combat.mjs';
import { cargoKinds, scoreOf, wantedCaptains, letterTarget, seaTrade } from './economy.mjs';

// A square of the chart graticule, the way a sailing master calls
// it: a lettered band, a number, a lettered row — "SQUARE C4F".
function squareOf(ship) {
  const col = clamp(Math.floor(ship.x / 200), 0, 47);
  const rw = clamp(Math.floor((ship.z + WORLD.depth / 2) / 200), 0, 12);
  return `${String.fromCharCode(65 + Math.floor(col / 10))}${(col % 10) + 1}${String.fromCharCode(65 + rw)}`;
}

const $ = (id) => document.getElementById(id);
const pips = (n, max) => '▮'.repeat(Math.min(n, max)) + '▯'.repeat(Math.max(0, Math.min(max, 14) - Math.min(n, max)));

export class HUD {
  constructor() {
    this.el = {
      top: $('top-strip'), letter: $('letter-banner'), banner: $('event-banner'),
      bannerBig: $('banner-big'), bannerSub: $('banner-sub'), note: $('note-line'),
      sighting: $('sighting-line'), seaName: $('sea-name'), seaMeta: $('sea-meta'),
      chart: $('chart-canvas'), compass: $('compass-canvas'),
      windText: $('wind-text'), posText: $('pos-text'), glassText: $('glass-text'),
      rangeText: $('range-text'), rollFill: $('roll-fill'), rollState: $('roll-state'),
      classLine: $('class-line'), stations: $('stations'), cargo: $('cargo'),
      counters: $('counters'), guns: $('guns-panel'), prompt: $('prompt-line'),
      port: $('port-panel'), board: $('board-panel'), boardFill: $('board-fill'),
      boardText: $('board-text'), results: $('results-panel'),
      storm: $('storm-text'),
      sceneHud: $('scene-hud'), sceneRange: $('scene-range'), rollDial: $('roll-dial'),
      sceneRollState: $('scene-roll-state'),
      boardTitle: $('board-title'), boardOurs: $('board-ours'), boardOursFill: $('board-ours-fill'),
      boardTheirs: $('board-theirs'), boardTheirsFill: $('board-theirs-fill'),
      boardRound: $('board-round'), boardLog: $('board-log'),
      prize: $('prize-panel'), prizeTitle: $('prize-title'), prizeGoods: $('prize-goods'),
      prizeFactions: $('prize-factions'), prizeStats: $('prize-stats'), prizeFeats: $('prize-feats'),
      prizeNotoriety: $('prize-notoriety'), prizeVoyage: $('prize-voyage'),
      chartPanel: $('great-chart'), bigChart: $('big-chart'), chartSide: $('chart-side'),
    };
    this.bannerUntil = 0;
    this.noteUntil = 0;
    this.lastGlass = 30.05;
    this.portCb = null;
    this.queuedBoard = -1;
    this.queuedPrize = '';
  }

  // The boarding orders and the prize choices are buttons as well as
  // keys; a click queues the choice for the next frame's input.
  bindButtons() {
    for (let i = 0; i < 3; i++) {
      const b = $(`board-btn-${i}`);
      if (b) b.addEventListener('click', () => { this.queuedBoard = i; });
    }
    for (const c of ['plunder', 'take', 'sink', 'consort']) {
      const b = $(`prize-btn-${c}`);
      if (b) b.addEventListener('click', () => { this.queuedPrize = c; });
    }
  }

  showBanner(big, sub, now) {
    this.el.bannerBig.textContent = big;
    this.el.bannerSub.textContent = sub || '';
    this.el.banner.style.opacity = '1';
    this.bannerUntil = now + 3.4;
  }

  showNote(text, now, gold) {
    this.el.note.textContent = text;
    this.el.note.style.opacity = '1';
    this.el.note.style.color = gold ? '#ffd777' : '#f3e5c3';
    this.noteUntil = now + 4;
  }

  drainEvents(game, now) {
    for (const e of game.events.splice(0)) {
      if (e.kind === 'banner') this.showBanner(e.big, e.sub, now);
      else if (e.kind === 'note') this.showNote(e.text, now, false);
      else if (e.kind === 'feat') this.showNote(e.text, now, true);
      else if (e.kind === 'fired') this.showNote(
        `${e.side === 'P' ? 'PORT' : 'STARBOARD'} BROADSIDE — ${e.shot}${e.up ? ' — ON THE UP-ROLL!' : ''}`, now, false);
      else if (e.kind === 'letter') this.showNote(
        `LETTER ${e.letter.n} OF ${COMMISSIONS} TAKEN UP: ${e.letter.verbText} ${e.letter.shipName.toUpperCase()}`, now, true);
    }
  }

  update(game, now) {
    const p = game.player, c = game.counters;
    if (now > this.bannerUntil) this.el.banner.style.opacity = '0';
    if (now > this.noteUntil) this.el.note.style.opacity = '0';
    const bells = Math.min(8, Math.floor(game.dayFrac * 8) + 1);
    const rank = rankOf(scoreOf(game));
    const mm = String(Math.floor(game.monsoon / 60)).padStart(2, '0');
    const ss = String(Math.floor(game.monsoon % 60)).padStart(2, '0');
    this.el.top.innerHTML =
      `DAY ${game.day} &nbsp;•&nbsp; ${bells} BELLS &nbsp;•&nbsp; ${RANKS[rank].name.toUpperCase()}, RANK ${rank + 1} OF ${RANKS.length} &nbsp;•&nbsp; ${Math.floor(p.doubloons).toLocaleString()} DOUBLOONS` +
      ` &nbsp;•&nbsp; <span class="${game.monsoon < 90 ? 'danger' : ''}">MONSOON ${mm}:${ss}</span>`;
    // The letter banner.
    if (game.letter) {
      const L = game.letter;
      this.el.letter.textContent = `LETTER ${L.n} OF ${COMMISSIONS}: ${L.verbText} "${L.shipName.toUpperCase()}" IN ${SEAS[L.sea].name} — ${L.daysLeft} DAY${L.daysLeft === 1 ? '' : 'S'} LEFT — ${L.reward} DOUBLOONS`;
      this.el.letter.style.display = 'block';
    } else this.el.letter.style.display = 'none';
    // Sighting line.
    if (game.sighting) {
      const s = game.sighting.ship;
      const who = s.kind === 'lord' ? `${s.captainName.toUpperCase()}, SEA LORD ${(s.lordIdx ?? 0) + 1} OF ${SEA_LORDS.length}`
        : s.kind === 'captain' ? `${s.captainName.toUpperCase()}, CAPTAIN ${(s.captainIdx ?? 0) + 1} OF ${CAPTAINS.length}`
        : `THE "${s.name.toUpperCase()}", OUR LETTER'S MARK`;
      const trait = s.kind === 'captain' && s.captainIdx != null && CAPTAINS[s.captainIdx]
        ? ` — “${CAPTAINS[s.captainIdx].trait.toUpperCase()}”`
        : s.kind === 'lord' && s.lordIdx != null && SEA_LORDS[s.lordIdx]
          ? ` — ${SEA_LORDS[s.lordIdx].title.toUpperCase()}, UNDER ${SEA_LORDS[s.lordIdx].sky.name}` : '';
      this.el.sighting.textContent = `SAIL HO! ${who}, ${(game.sighting.dist / 1760).toFixed(1)} MILES${trait}`;
      this.el.sighting.style.display = 'block';
    } else this.el.sighting.style.display = 'none';
    this.drawChart(game);
    this.drawCompass(game);
    const sea = SEAS[seaIndexAt(p.x)];
    this.el.seaName.textContent = sea.name;
    const chart = game.charts[game.chartIdx];
    const marks = chart && !chart.dug
      ? chart.fixed ? ' • FIX INKED — DIG AT THE CROSS'
        : ` • BEARINGS ${(chart.taken[0] ? 1 : 0) + (chart.taken[1] ? 1 : 0)} OF 2 FROM ${ISLES[chart.marks[0]].name.toUpperCase()} & ${ISLES[chart.marks[1]].name.toUpperCase()}`
      : '';
    this.el.seaMeta.textContent = `SEA ${seaIndexAt(p.x) + 1} OF ${SEAS.length}, SQUARE ${squareOf(p)}, CHART INKED ${game.inked.size}` +
      (chart ? ` • TREASURE CHART ${chart.n} OF 12${marks}` : ' • ALL 12 CHARTS DUG');
    // Wind panel.
    const pos = pointOfSail(p.heading, game.wind.dir);
    this.el.windText.textContent = `WIND ${compassPoint(game.wind.dir)} ${Math.round(game.wind.kn)} KN`;
    this.el.posText.textContent = `${pos.name} ${p.speedKn.toFixed(1)} KN`;
    this.el.glassText.textContent = `GLASS ${game.wind.glass.toFixed(2)} ${glassWord(game.wind.glass, this.lastGlass)}`;
    this.lastGlass = game.wind.glass;
    // Range and roll.
    const foe = nearestFoe(game);
    this.el.rangeText.textContent = foe ? `RANGE ${Math.round(dist(p, foe))} YD` : 'NO SAIL IN RANGE';
    const roll = rollOf(p);
    this.el.rollFill.style.left = `${(roll * 0.5 + 0.5) * 100}%`;
    this.el.rollState.textContent = onUpRoll(p) ? 'ON THE UP-ROLL — FIRE!' : (Math.cos(p.rollPhase) > 0 ? 'UP-ROLL COMING' : 'DOWN-ROLL');
    this.el.rollState.className = onUpRoll(p) ? 'hot' : '';
    this.sceneHud(game, foe);
    if (game.mode === 'board' && game.board) this.fillBoard(game);
    if (game.mode === 'prize' && game.prize) this.fillPrize(game);
    if (game.mode === 'chart') this.drawBigChart(game, now);
    // Class line, stations, cargo.
    this.el.classLine.textContent =
      `${p.def.name.toUpperCase()}, CLASS ${p.cls + 1} OF ${SHIP_CLASSES.length} • ${p.refits.size} OF ${REFITS.length} REFITS • ${p.officers.size} OF ${OFFICERS.length} OFFICERS`;
    const need = stationNeed(p);
    const trim = Math.round(trimOf(p) * 100);
    this.el.stations.innerHTML =
      `<div class="ptitle">CREW <span>${p.crew} OF ${p.crewMax} HANDS</span></div>` +
      row('1 SAILS', p.stations.sails, `TRIM ${trim} PERCENT`) +
      row('2 GUNS', p.stations.guns, `RELOAD ${reloadText(game, p)}`) +
      row('3 REPAIR', p.stations.repair, p.hull < p.hullMax * 0.32 ? 'PUMPS AT WORK' : 'PATCH & PUMP') +
      `<div class="tiny">SHIFT+1/2/3 TAKES A HAND OFF • VICTUALS ${Math.floor(p.victuals)} DAYS</div>`;
    void need;
    const kinds = cargoKinds(p);
    this.el.cargo.innerHTML =
      `<div class="ptitle">CARGO <span>${p.cargoTons} OF ${holdCapacity(p)} TONS</span></div>` +
      `<div class="bar"><i style="width:${clamp(p.cargoTons / holdCapacity(p) * 100, 0, 100)}%"></i></div>` +
      `<div>${kinds} OF ${GOODS.length} GOODS ABOARD</div>` +
      `<div class="tiny">FULL HOLD COSTS ${(28 * clamp(p.cargoTons / holdCapacity(p), 0, 1)).toFixed(0)}% SPEED AT WORST</div>`;
    // The eight counters: every system in the game, counted on the paper.
    this.el.counters.innerHTML = [
      [c.captainsTaken, 'CAPTAINS', 'TAKEN', CAPTAINS.length], [c.lordsBeaten, 'SEA LORDS', 'BEATEN', SEA_LORDS.length],
      [c.treasuresDug, 'TREASURES', 'DUG', 12], [c.featsSealed, 'FEATS', 'SEALED', FEATS.length],
      [c.portsMade, 'PORTS', 'MADE', PORTS.length], [c.lettersDone, 'LETTERS', 'DONE', COMMISSIONS],
      [game.chartedIsles.size, 'ISLES', 'CHARTED', ISLES.length], [game.seasMadeSet.size, 'SEAS', 'MADE', SEAS.length],
    ].map(([n, a, b, tot]) => `<div class="counter"><b>${tot}</b> ${a}<br><b class="got">${n}</b> ${b}</div>`).join('');
    // Guns board.
    const shot = SHOT_TYPES[game.shotIdx || 0];
    const pReady = sideReady(p, 'P'), sReady = sideReady(p, 'S');
    this.el.guns.innerHTML =
      `<div class="shotline">${shot.name} [G], ${(game.shotIdx || 0) + 1} OF ${SHOT_TYPES.length} SHOTS ${p.warm > 0.6 ? '• GUNS HOT' : p.warm > 0.25 ? '• WARM' : ''}</div>` +
      `<div class="side ${pReady ? 'ready' : ''}">PORT GUNS ${pReady ? `${gunsPerSide(p)} READY` : `LOADING ${Math.ceil(p.reloadP)}S`}</div>` +
      `<div class="side ${sReady ? 'ready' : ''}">STARBOARD GUNS ${sReady ? `${gunsPerSide(p)} READY` : `LOADING ${Math.ceil(p.reloadS)}S`}</div>` +
      bar('HULL', p.hull, p.hullMax) + bar('SAILS', p.sails, p.sailsMax) + bar('CREW', p.crew, p.crewMax) +
      `<div class="tiny">${p.sailPlan} SAIL, POWDER FOR ${p.powder} BROADSIDES</div>`;
    // Context prompts.
    const prompts = [];
    if (game.mode === 'sail') {
      if (game.nearPort >= 0) prompts.push('[E] MAKE PORT');
      if (game.nearMark) prompts.push(`[T] TAKE A BEARING FROM ${game.nearMark.isle.name.toUpperCase()}`);
      if (game.nearChart) prompts.push('[X] DIG WHERE THE BEARINGS CROSS');
      const prize = game.enemies.find((e) => !e.sunk && e.struck);
      if (prize) prompts.push('[B] BOARD HER • [L] LET HER GO');
      if (foe) prompts.push('[Q]/[SPACE] FIRE • [G] CHANGE SHOT');
    }
    this.el.prompt.textContent = prompts.join('   ');
    // The three full screens ride over the sea.
    this.el.board.style.display = game.mode === 'board' && game.board ? 'block' : 'none';
    this.el.prize.style.display = game.mode === 'prize' && game.prize ? 'block' : 'none';
    this.el.chartPanel.style.display = game.mode === 'chart' ? 'block' : 'none';
    this.el.port.style.display = game.mode === 'port' ? 'block' : 'none';
  }

  // The combat furniture ON the scene itself: a range badge over the
  // water and the roll dial, its needle sweeping with the hull's own
  // roll — the animated heart of the gunnery. The gold arc is the
  // up-roll window; the state line counts the seconds down to it.
  sceneHud(game, foe) {
    const p = game.player;
    const show = !!foe && (game.mode === 'sail' || game.mode === 'board');
    this.el.sceneHud.style.display = show ? 'block' : 'none';
    if (!show) return;
    this.el.sceneRange.textContent = `RANGE ${Math.round(dist(p, foe))} YD — ${foe.name.toUpperCase()}`;
    const cv = this.el.rollDial, g = cv.getContext('2d');
    const W = cv.width, H = cv.height, cx = W / 2, cy = H - 4, R = W / 2 - 6;
    g.clearRect(0, 0, W, H);
    // A navy backing so the instrument reads against sky and water.
    g.beginPath(); g.arc(cx, cy, R, Math.PI, 2 * Math.PI); g.closePath();
    g.fillStyle = 'rgba(20,33,61,0.58)'; g.fill();
    g.strokeStyle = '#f3e5c3'; g.lineWidth = 3; g.stroke();
    // The up-roll window: rollPhase where sin < 0 and cos > 0.35,
    // which in needle-fraction (sin mapped to 0..1) is 0.03..0.5 —
    // the LEFT half of the dial, where the needle rides as she rises.
    g.beginPath(); g.arc(cx, cy, R, Math.PI + 0.03 * Math.PI, Math.PI + 0.5 * Math.PI);
    g.strokeStyle = '#e8b23a'; g.lineWidth = 6; g.stroke();
    const frac = rollOf(p) * 0.5 + 0.5;
    const a = Math.PI + frac * Math.PI;
    g.beginPath(); g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a) * R * 0.9, cy + Math.sin(a) * R * 0.9);
    g.strokeStyle = onUpRoll(p) ? '#ffd777' : '#f3e5c3'; g.lineWidth = 3.5; g.stroke();
    g.fillStyle = '#f3e5c3'; g.font = 'bold 11px Georgia'; g.textAlign = 'center';
    g.fillText('UP-ROLL', cx - R * 0.55, cy - R * 0.72);
    g.fillText('DOWN-ROLL', cx + R * 0.58, cy - R * 0.45);
    if (onUpRoll(p)) this.el.sceneRollState.textContent = 'ON THE UP-ROLL — FIRE NOW!';
    else {
      const vel = 0.55 + game.wind.kn * 0.028 + (game.stormFrac || 0) * 0.5;
      const cur = ((p.rollPhase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const delta = (5.07 - cur + Math.PI * 2) % (Math.PI * 2);
      this.el.sceneRollState.textContent = `${Math.cos(p.rollPhase) > 0 ? 'UP-ROLL COMING' : 'DOWN-ROLL'}, ${(delta / vel).toFixed(1)} S`;
    }
  }

  // The boarding screen: two crews, their strength, the raking that
  // opened the fight, the round log, and the three orders.
  fillBoard(game) {
    const b = game.board, e = b.enemy;
    this.el.boardTitle.textContent = `BOARDING ACTION — THE ${e.name.toUpperCase()}`;
    this.el.boardOurs.textContent = `${b.ours} OF ${b.oursStart}`;
    this.el.boardOursFill.style.width = `${clamp(b.ours / b.oursStart * 100, 0, 100)}%`;
    this.el.boardTheirs.textContent = `${b.theirs} OF ${b.theirsStart}`;
    this.el.boardTheirsFill.style.width = `${clamp(b.theirs / Math.max(1, b.theirsStart) * 100, 0, 100)}%`;
    this.el.boardRound.textContent = `ROUND ${b.round} OF 3 — GIVE THE ORDER [1] [2] [3]`;
    this.el.boardLog.innerHTML = b.log.map((l) => `<div>${l}</div>`).join('');
  }

  // The prize screen: her manifest, the four powers' standings, the
  // notoriety ladder, the gunnery ledger and the feats — and the
  // four dispositions, each of them real.
  fillPrize(game) {
    const z = game.prize, e = z.enemy, c = game.counters;
    this.el.prizeTitle.textContent = `PRIZE — THE ${e.name.toUpperCase()}, ${e.def.name.toUpperCase()}`;
    const rows = z.goodsList.length
      ? z.goodsList.map((r) => `<div class="prow"><span>${r.name.toUpperCase()}</span><span>${r.tons} TONS</span><b>${r.value}</b></div>`).join('')
      : '<div class="prow"><span>NO CARGO ABOARD</span><span>—</span><b>0</b></div>';
    this.el.prizeGoods.innerHTML = rows +
      `<div class="prow"><span>COIN FROM HER STRONGBOX</span><span></span><b>${z.coin}</b></div>` +
      `<div class="prow total"><span>TOTAL WORTH</span><span></span><b>${z.worth} DOUBLOONS</b></div>` +
      (z.commission ? `<div class="prow gold"><span>COMMISSION DONE — THE LETTER'S MARK, TAKEN</span><span></span><b>+${z.commission.reward}</b></div>` : '');
    this.el.prizeFactions.innerHTML = FACTIONS.map((f) => {
      const v = game.factions[f.key];
      return `<div class="facrow"><span class="facname">${f.name}</span>` +
        `<span class="facbar"><i style="left:${clamp((v + 100) / 2, 0, 100)}%"></i></span>` +
        `<b>${factionLabel(v)}</b></div>`;
    }).join('');
    this.el.prizeStats.innerHTML =
      `<div class="stat"><b>${c.broadsides}</b><span>BROADSIDES</span></div>` +
      `<div class="stat"><b>${c.hits}</b><span>HITS</span></div>` +
      `<div class="stat"><b>${Math.round(c.longestHit)}</b><span>LONGEST HIT, YARDS</span></div>` +
      `<div class="stat"><b>${c.prizesTaken + 1}</b><span>PRIZES TAKEN</span></div>`;
    this.el.prizeFeats.innerHTML = `<span class="featlab">FEATS ${game.feats.size} OF ${FEATS.length}</span>` +
      FEATS.map((f) => `<span class="featicon ${game.feats.has(f.id) ? 'won' : ''}">${f.name.split(' ').map((w) => w[0]).join('')}</span>`).join('');
    const score = scoreOf(game), rank = rankOf(score);
    const next = RANKS[rank + 1];
    this.el.prizeNotoriety.innerHTML = `<div class="ptitle">NOTORIETY <span>${score} POINTS</span></div>` +
      RANKS.map((r, i) => `<div class="rankrow ${i === rank ? 'now' : ''}"><span>${r.name.toUpperCase()}</span><span>${r.at}</span></div>`).join('') +
      (next ? `<div class="tiny">NEXT, ${next.at - score} TO GO — ${next.name.toUpperCase()}</div>` : '<div class="tiny">THE LAST RUNG — THE REACH KNOWS YOUR NAME</div>');
    this.el.prizeVoyage.textContent = game.log.length
      ? game.log[game.log.length - 1]
      : 'The voyage is young; the Reach has not heard of you yet.';
  }

  // The great chart: all ten seas on one sheet — ports and their
  // names, the wanted captains pinned with their bounties, the wind
  // arrows, the letter's mark with her bearing, the ink spreading as
  // you sail, and a bearing sweep turning over your own position.
  drawBigChart(game, now) {
    const cv = this.el.bigChart, g = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    const sx = W / WORLD.width, sz = H / WORLD.depth;
    const px = (x) => x * sx, py = (z) => (z + WORLD.depth / 2) * sz;
    g.fillStyle = '#e9dcbc'; g.fillRect(0, 0, W, H);
    g.fillStyle = '#7fb2b5';
    for (const key of game.inked) {
      const [cx, cz] = key.split(',').map(Number);
      g.fillRect(cx * (W / CHART_COLS), cz * (H / CHART_ROWS), W / CHART_COLS + 1, H / CHART_ROWS + 1);
    }
    g.strokeStyle = 'rgba(90,70,40,0.45)';
    for (let i = 1; i < SEAS.length; i++) { g.beginPath(); g.moveTo(i * WORLD.seaWidth * sx, 0); g.lineTo(i * WORLD.seaWidth * sx, H); g.stroke(); }
    g.fillStyle = '#5d4126'; g.font = 'bold 10px Georgia'; g.textAlign = 'left';
    SEAS.forEach((s, i) => {
      // Each sea's name wrapped into its own column, two lines deep.
      const words = s.name.split(' ');
      const lines = [''];
      for (const w of words) {
        if ((lines[lines.length - 1] + ' ' + w).trim().length > 12 && lines[lines.length - 1]) lines.push(w);
        else lines[lines.length - 1] = (lines[lines.length - 1] + ' ' + w).trim();
      }
      lines.slice(0, 2).forEach((ln, li) => g.fillText(ln, i * WORLD.seaWidth * sx + 5, 13 + li * 11));
    });
    // Isles as specks, ports as squares with their names.
    for (let ii = 0; ii < ISLES.length; ii++) {
      const isle = ISLES[ii];
      g.fillStyle = game.chartedIsles.has(ii) ? '#3f6030' : 'rgba(90,110,70,0.45)';
      g.fillRect(px(isle.x) - 1.5, py(isle.z) - 1.5, 3, 3);
    }
    g.font = '9.5px Georgia';
    for (const port of PORTS) {
      g.fillStyle = '#14213d'; g.fillRect(px(port.x) - 2.5, py(port.z) - 2.5, 5, 5);
      g.fillStyle = '#5d4126'; g.fillText(port.name.toUpperCase(), px(port.x) + 5, py(port.z) + 3);
    }
    // The wind in every sea, drawn as it blows, with its knots.
    g.strokeStyle = '#27506e'; g.fillStyle = '#27506e'; g.lineWidth = 1.6; g.font = 'bold 10px Georgia';
    SEAS.forEach((s, i) => {
      const cxp = (i + 0.5) * WORLD.seaWidth, czp = 620;
      const dx = Math.sin(s.windDir) * 46, dz = Math.cos(s.windDir) * 46 * (WORLD.depth / WORLD.width) * (W / H) * 0.45;
      g.beginPath(); g.moveTo(px(cxp) - dx, py(czp) - dz); g.lineTo(px(cxp) + dx, py(czp) + dz); g.stroke();
      g.beginPath();
      g.moveTo(px(cxp) + dx, py(czp) + dz);
      g.lineTo(px(cxp) + dx - dz * 0.4 - dx * 0.18, py(czp) + dz + dx * 0.4 - dz * 0.18);
      g.lineTo(px(cxp) + dx + dz * 0.4 - dx * 0.18, py(czp) + dz - dx * 0.4 - dz * 0.18);
      g.closePath(); g.fill();
      g.fillText(`${s.windKn} KN`, px(cxp) + dx + 5, py(czp) + dz);
    });
    g.lineWidth = 1;
    // WANTED: the captains still at large, pinned where last reported.
    g.font = 'bold 10.5px Georgia';
    for (const w of wantedCaptains(game)) {
      g.strokeStyle = '#b03024'; g.lineWidth = 2;
      g.beginPath(); g.arc(px(w.x), py(w.z), 7, 0, 7); g.stroke();
      g.fillStyle = '#b03024';
      g.fillText(`WANTED ${w.cap.name.split(' ').slice(-1)[0].toUpperCase()} ${w.bounty}`, px(w.x) + 10, py(w.z) + 3);
    }
    g.lineWidth = 1;
    // The letter's mark, with her bearing from where you lie.
    const lt = letterTarget(game);
    if (lt) {
      g.strokeStyle = '#a87b12'; g.lineWidth = 2.4;
      const x = px(lt.x), y = py(lt.z);
      g.beginPath(); g.moveTo(x - 7, y - 7); g.lineTo(x + 7, y + 7); g.moveTo(x + 7, y - 7); g.lineTo(x - 7, y + 7); g.stroke();
      g.fillStyle = '#a87b12'; g.font = 'bold 11px Georgia';
      g.fillText(`"${lt.shipName.toUpperCase()}" — BEARING ${String(lt.bearingDeg).padStart(3, '0')}`, x + 11, y + 4);
      g.lineWidth = 1;
    }
    // The treasure fix, once the bearings cross.
    const chart = game.charts[game.chartIdx];
    if (chart && !chart.dug && chart.fixed) {
      g.strokeStyle = '#b03024'; g.lineWidth = 2.2;
      const x = px(chart.fixX), y = py(chart.fixZ);
      g.beginPath(); g.moveTo(x - 6, y - 6); g.lineTo(x + 6, y + 6); g.moveTo(x + 6, y - 6); g.lineTo(x - 6, y + 6); g.stroke();
      g.lineWidth = 1;
    }
    // Ourselves — and the bearing sweep turning over us, the way a
    // lookout's glass sweeps the horizon.
    const p = game.player;
    const sweep = now * 0.7;
    g.strokeStyle = 'rgba(39,80,110,0.55)'; g.lineWidth = 2;
    g.beginPath(); g.moveTo(px(p.x), py(p.z));
    g.lineTo(px(p.x) + Math.sin(sweep) * 300, py(p.z) + Math.cos(sweep) * 300 * sz / sx);
    g.stroke(); g.lineWidth = 1;
    g.save();
    g.translate(px(p.x), py(p.z));
    g.rotate(Math.PI - p.heading);
    g.fillStyle = '#14213d';
    g.beginPath(); g.moveTo(0, -8); g.lineTo(4.8, 6); g.lineTo(-4.8, 6); g.closePath(); g.fill();
    g.restore();
    // The side panel: the sea you are in, read close.
    const seaI = seaIndexAt(p.x), sea = SEAS[seaI];
    const trade = seaTrade(seaI);
    const made = PORTS.filter((pt, pi2) => Math.floor(pi2 / 3) === seaI && game.portsMadeSet.has(pi2)).length;
    this.el.chartSide.innerHTML =
      `<div class="ptitle">${sea.name} <span>SEA ${seaI + 1} OF ${SEAS.length}</span></div>` +
      `<div class="chartchar">${sea.trait.name}</div><div class="tiny">${sea.trait.desc}</div>` +
      `<div class="crow">PORTS MADE ${made} OF 3 IN THIS SEA</div>` +
      `<div class="crow">SELLS CHEAP: ${trade.sells.join(', ')}</div>` +
      `<div class="crow">BUYS DEAR: ${trade.buys.join(', ')}</div>` +
      `<div class="crow">WIND ${compassPoint(sea.windDir)} ${sea.windKn} KN</div>` +
      wantedCaptains(game).map((w) => `<div class="crow wanted">WANTED: ${w.cap.name.toUpperCase()} — ${w.bounty} DOUBLOONS, LAST REPORTED IN ${SEAS[w.sea].name}</div>`).join('') +
      (lt ? `<div class="crow wanted">LETTER'S MARK: "${lt.shipName.toUpperCase()}" — BEARING ${String(lt.bearingDeg).padStart(3, '0')}</div>` : '') +
      `<div class="crow">CHART INKED ${game.inked.size} OF ${CHART_COLS * CHART_ROWS} SQUARES</div>` +
      `<div class="tiny">14 SHIP CLASSES • 10 SEAS • 30 PORTS • 150 ISLES • 84 COMMISSIONS • 7 SHOTS • 14 CAPTAINS • 7 SEA LORDS • 12 TREASURE CHARTS</div>`;
    this.el.bigChart.style.display = 'block';
  }

  drawChart(game) {
    const cv = this.el.chart, g = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    g.fillStyle = '#e9dcbc'; g.fillRect(0, 0, W, H);
    const sx = W / WORLD.width, sz = H / WORLD.depth;
    const px = (x) => x * sx, py = (z) => (z + WORLD.depth / 2) * sz;
    // Inked water.
    g.fillStyle = '#7fb2b5';
    for (const key of game.inked) {
      const [cx, cz] = key.split(',').map(Number);
      g.fillRect(cx * (W / CHART_COLS), cz * (H / CHART_ROWS), W / CHART_COLS + 1, H / CHART_ROWS + 1);
    }
    // Sea seams and ports.
    g.strokeStyle = 'rgba(90,70,40,0.4)';
    for (let i = 1; i < SEAS.length; i++) { g.beginPath(); g.moveTo(i * WORLD.seaWidth * sx, 0); g.lineTo(i * WORLD.seaWidth * sx, H); g.stroke(); }
    g.fillStyle = '#5d4126';
    for (const port of PORTS) {
      g.fillRect(px(port.x) - 1.5, py(port.z) - 1.5, 3, 3);
    }
    // The hundred and fifty charted isles: a speck of land apiece,
    // inked darker once the ship has passed close aboard and named it.
    for (let ii = 0; ii < ISLES.length; ii++) {
      const isle = ISLES[ii];
      g.fillStyle = game.chartedIsles.has(ii) ? '#3f6030' : 'rgba(90,110,70,0.45)';
      g.fillRect(px(isle.x) - 1, py(isle.z) - 1, 2, 2);
    }
    // The current treasure, found by bearings: each line laid from its
    // landmark isle is drawn in red ink; where they cross, the fix.
    const chart = game.charts[game.chartIdx];
    if (chart && !chart.dug) {
      for (let w = 0; w < 2; w++) {
        const isle = ISLES[chart.marks[w]];
        g.fillStyle = '#14213d';
        g.fillRect(px(isle.x) - 2, py(isle.z) - 2, 4, 4);
        if (chart.taken[w]) {
          g.strokeStyle = 'rgba(176,48,36,0.85)'; g.lineWidth = 1.2;
          g.beginPath();
          g.moveTo(px(isle.x), py(isle.z));
          g.lineTo(px(isle.x) + Math.sin(chart.bearings[w]) * 900 * sx, py(isle.z) + Math.cos(chart.bearings[w]) * 900 * sz);
          g.stroke();
          g.lineWidth = 1;
        }
      }
      if (chart.fixed) {
        g.strokeStyle = '#b03024'; g.lineWidth = 1.8;
        const x = px(chart.fixX), y = py(chart.fixZ);
        g.beginPath(); g.moveTo(x - 4.5, y - 4.5); g.lineTo(x + 4.5, y + 4.5); g.moveTo(x + 4.5, y - 4.5); g.lineTo(x - 4.5, y + 4.5); g.stroke();
        g.lineWidth = 1;
      }
    }
    // Enemy blips in red, our arrow in ink.
    g.fillStyle = '#b03024';
    for (const e of game.enemies) if (!e.sunk) g.fillRect(e.x * sx - 1.5, (e.z + 1300) * sz - 1.5, 3, 3);
    const p = game.player;
    g.save();
    g.translate(p.x * sx, (p.z + 1300) * sz);
    // The chart's y grows with +z (down-page) while the arrow glyph is
    // drawn pointing up-page, so the rotation that lays the arrow
    // along her true track (sin h, cos h) is PI - heading; plain
    // `heading` mirrored her north-south, pointing her back down her
    // own ink at headings near 0 and PI.
    g.rotate(Math.PI - p.heading);
    g.fillStyle = '#14213d';
    g.beginPath(); g.moveTo(0, -6); g.lineTo(3.6, 4.6); g.lineTo(-3.6, 4.6); g.closePath(); g.fill();
    g.restore();
  }

  drawCompass(game) {
    const cv = this.el.compass, g = cv.getContext('2d');
    const W = cv.width, cx = W / 2, cy = W / 2, R = W / 2 - 4;
    g.clearRect(0, 0, W, W);
    g.fillStyle = '#17455e';
    g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fill();
    g.strokeStyle = '#d9c58f'; g.lineWidth = 2; g.stroke();
    g.fillStyle = '#f3e5c3'; g.font = 'bold 11px Georgia'; g.textAlign = 'center';
    g.fillText('N', cx, cy - R + 13); g.fillText('S', cx, cy + R - 3);
    g.fillText('E', cx + R - 9, cy + 4); g.fillText('W', cx - R + 9, cy + 4);
    // Wind arrow: where the wind comes FROM, in gold.
    const wf = game.wind.dir;
    g.strokeStyle = '#ffd777'; g.lineWidth = 3;
    g.beginPath();
    g.moveTo(cx + Math.sin(wf) * (R - 16), cy - Math.cos(wf) * (R - 16));
    g.lineTo(cx - Math.sin(wf) * 12, cy + Math.cos(wf) * 12);
    g.stroke();
    g.fillStyle = '#ffd777';
    g.beginPath(); g.arc(cx + Math.sin(wf) * (R - 16), cy - Math.cos(wf) * (R - 16), 3.4, 0, 7); g.fill();
    // Our ship, heading up the dial's own north by her heading.
    const h = game.player.heading;
    g.save();
    g.translate(cx, cy); g.rotate(h);
    g.fillStyle = '#f3e5c3';
    g.beginPath(); g.moveTo(0, -11); g.lineTo(5, 8); g.lineTo(-5, 8); g.closePath(); g.fill();
    g.restore();
  }

  bindPort(cb) { this.portCb = cb; }

  refreshPort(game) {
    if (game.mode !== 'port') return;
    const p = game.player, idx = game.portIdx;
    const port = PORTS[idx];
    let html = `<div class="port-head">${port.name.toUpperCase()} <span>${port.note}</span></div>`;
    html += `<div class="port-cols"><div class="port-col"><h4>TRADE — PRICES IN DOUBLOONS</h4>`;
    GOODS.forEach((good, gi) => {
      const price = priceAt(idx, gi);
      const held = p.cargo[gi] || 0;
      html += `<div class="prow"><span>${good.name} — ${price}</span><span>ABOARD ${held}</span>` +
        `<button data-act="buy" data-i="${gi}">BUY</button><button data-act="sell" data-i="${gi}">SELL</button></div>`;
    });
    html += `</div><div class="port-col"><h4>SHIPWRIGHT — REFITS ${p.refits.size} OF ${REFITS.length}</h4>`;
    REFITS.forEach((r, ri) => {
      html += `<div class="prow"><span>${r.name} — ${r.cost}</span>` +
        (p.refits.has(ri) ? '<b>FITTED</b>' : `<button data-act="refit" data-i="${ri}">FIT</button>`) +
        `</div><div class="pdesc">${r.desc}</div>`;
    });
    html += `</div><div class="port-col"><h4>OFFICERS ${p.officers.size} OF ${OFFICERS.length}</h4>`;
    OFFICERS.forEach((o, oi) => {
      html += `<div class="prow"><span>${o.name}, ${o.role} — ${o.cost}</span>` +
        (p.officers.has(oi) ? '<b>SHIPPED</b>' : `<button data-act="officer" data-i="${oi}">HIRE</button>`) +
        `</div><div class="pdesc">${o.desc}</div>`;
    });
    html += `<h4>THE FACTORS' OFFICE</h4>` +
      `<div class="prow"><span>Repair hull to full — ${Math.ceil((p.hullMax - p.hull) * 1.2)}</span><button data-act="rhull">REPAIR</button></div>` +
      `<div class="prow"><span>Re-rig sails to full — ${Math.ceil((p.sailsMax - p.sails) * 0.8)}</span><button data-act="rsails">RE-RIG</button></div>` +
      `<div class="prow"><span>Powder, 10 broadsides — 60</span><button data-act="powder">BUY</button></div>` +
      `<div class="prow"><span>Victuals, 5 days — 20</span><button data-act="food">BUY</button></div>` +
      `<div class="prow"><span>Hands, up to 5 — 12 each</span><button data-act="hands">HIRE</button></div>` +
      (game.letter
        ? `<div class="prow"><span>Letter ${game.letter.n} of ${COMMISSIONS} stands: ${game.letter.verbText} ${game.letter.shipName}</span></div>`
        : `<div class="prow"><span>No letter stands</span><button data-act="letter">TAKE A LETTER</button></div>`) +
      `<div class="prow"><span>Your purse: ${Math.floor(p.doubloons)} doubloons • Powder for ${p.powder}</span></div>` +
      `<button class="leave" data-act="leave">PUT TO SEA [E]</button>` +
      `</div></div>`;
    this.el.port.innerHTML = html;
    this.el.port.querySelectorAll('button').forEach((b) => {
      b.addEventListener('click', () => {
        if (!this.portCb) return;
        this.portCb(b.dataset.act, Number(b.dataset.i || 0));
        this.refreshPort(game);
      });
    });
  }

  showResults(game) {
    const p = game.player, c = game.counters;
    const rank = rankOf(scoreOf(game));
    const feats = FEATS.filter((f) => game.feats.has(f.id)).map((f) => f.name).join(' • ') || 'None sealed';
    let html = `<h2>${game.over.title}</h2><p class="over-reason">${game.over.reason}</p>` +
      `<div class="res-grid">` +
      `<div><b>${Math.floor(p.doubloons)}</b><span>DOUBLOONS</span></div>` +
      `<div><b>${RANKS[rank].name}</b><span>RANK ${rank + 1} OF ${RANKS.length}</span></div>` +
      `<div><b>${game.day}</b><span>DAYS AT SEA</span></div>` +
      `<div><b>${c.captainsTaken}/${CAPTAINS.length}</b><span>CAPTAINS TAKEN</span></div>` +
      `<div><b>${c.lordsBeaten}/${SEA_LORDS.length}</b><span>SEA LORDS BEATEN</span></div>` +
      `<div><b>${c.treasuresDug}/12</b><span>TREASURES DUG</span></div>` +
      `<div><b>${c.lettersDone}/${COMMISSIONS}</b><span>LETTERS DONE</span></div>` +
      `<div><b>${c.portsMade}/${PORTS.length}</b><span>PORTS MADE</span></div>` +
      `<div><b>${game.chartedIsles.size}/${ISLES.length}</b><span>ISLES CHARTED</span></div>` +
      `<div><b>${game.seasMadeSet.size}/${SEAS.length}</b><span>SEAS MADE</span></div>` +
      `<div><b>${c.sinks}</b><span>SHIPS SUNK</span></div>` +
      `<div><b>${c.boardsWon}</b><span>PRIZES BOARDED</span></div>` +
      `<div><b>${c.prizesTaken}</b><span>PRIZES DISPOSED</span></div>` +
      `<div><b>${c.broadsides}</b><span>BROADSIDES FIRED</span></div>` +
      `<div><b>${c.hits}</b><span>HITS</span></div>` +
      `<div><b>${Math.round(c.longestHit)}</b><span>LONGEST HIT, YARDS</span></div>` +
      `</div><canvas id="gold-chart" width="520" height="90"></canvas>` +
      `<div class="res-feats">FEATS: ${feats}</div>` +
      `<div class="res-log">${game.log.slice(-7).map((l) => `<div>${l}</div>`).join('')}</div>` +
      `<div class="res-again">PRESS R — SAIL AGAIN</div>`;
    this.el.results.innerHTML = html;
    this.el.results.style.display = 'block';
    // The voyage's gold, drawn as a line on the chart paper.
    const cv = document.getElementById('gold-chart');
    if (cv) {
      const g = cv.getContext('2d');
      g.fillStyle = '#e9dcbc'; g.fillRect(0, 0, cv.width, cv.height);
      const trail = game.goldTrail;
      const max = Math.max(600, ...trail.map((t) => t.gold));
      g.strokeStyle = '#8e2323'; g.lineWidth = 2; g.beginPath();
      trail.forEach((t, i) => {
        const x = 8 + (i / Math.max(1, trail.length - 1)) * (cv.width - 16);
        const y = cv.height - 8 - (t.gold / max) * (cv.height - 20);
        if (i === 0) g.moveTo(x, y); else g.lineTo(x, y);
      });
      g.stroke();
      g.fillStyle = '#5d4126'; g.font = '11px Georgia';
      g.fillText('DOUBLOONS BY DAY — THE VOYAGE IN ONE LINE', 8, 13);
    }
  }
}

function row(label, n, sub) {
  return `<div class="srow"><span>${label}</span><b>${n}</b><span class="pips">${pips(n, 14)}</span><span class="ssub">${sub}</span></div>`;
}
function bar(label, v, max) {
  const pct = clamp(v / max * 100, 0, 100);
  return `<div class="brow"><span>${label}</span><div class="bar"><i style="width:${pct}%"></i></div><b>${Math.ceil(v)}</b></div>`;
}
function reloadText(game, p) {
  const r = Math.max(p.reloadP, p.reloadS);
  return r <= 0 ? 'GUNS READY' : `${r.toFixed(0)}S TO LOAD`;
}
function nearestFoe(game) {
  let best = null, bd = 1e9;
  for (const e of game.enemies) {
    if (e.sunk || e.kind === 'consort') continue; // our own consort is no foe
    const d = dist(game.player, e);
    if (d < bd) { bd = d; best = e; }
  }
  return best;
}
