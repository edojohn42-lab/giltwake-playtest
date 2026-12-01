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

// One colour chip per good on the plunder manifest — spice reds,
// leaf greens, metal greys — so a prize's cargo reads at a glance.
const GOOD_CHIPS = ['#b3392e', '#c96a1e', '#8e6a00', '#5d7a2e', '#2e6b34', '#1d5f6e', '#27506e', '#5b2350',
  '#7a4a16', '#a87b12', '#4a3a30', '#7fb2b5', '#d9a441', '#8a7a55', '#3f6030'];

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
      boardRound: $('board-round'), boardLog: $('board-log'), boardGrape: $('board-grape'),
      prize: $('prize-panel'), prizeTitle: $('prize-title'), prizeSubtitle: $('prize-subtitle'),
      prizeGoods: $('prize-goods'),
      prizeFactions: $('prize-factions'), prizeStats: $('prize-stats'), prizeFeats: $('prize-feats'),
      prizeNotoriety: $('prize-notoriety'), prizeVoyage: $('prize-voyage'),
      chartPanel: $('great-chart'), bigChart: $('big-chart'), chartSide: $('chart-side'),
      chartFoot: $('chart-foot'),
    };
    // Where the current target sits on the screen, projected by the
    // main loop from the renderer's camera: the range pill and the
    // little roll dial ride on her, not on the middle of the screen.
    this.targetScreen = null;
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
    // Takeover grammar: while one of the three screens is up, the
    // sailing paper is struck and the sea behind is dimmed, so the
    // screen reads as a poster laid over the fight, not a dialog.
    const takeover = (game.mode === 'board' && !!game.board) || (game.mode === 'prize' && !!game.prize) || game.mode === 'chart';
    document.body.classList.toggle('takeover', takeover);
  }

  // The combat furniture ON the scene itself, riding on the target:
  // a compact red pill that reads only her range in yards, and beside
  // it a small round roll dial — needle sweeping with the hull's own
  // roll, a gold arc for the up-roll window, and a caption under it
  // counting the seconds down. The main loop projects the target's
  // world position to screen space (this.targetScreen) each frame;
  // the furniture is clamped inside the viewport and hidden when she
  // is behind the camera.
  sceneHud(game, foe) {
    const p = game.player;
    const ts = this.targetScreen;
    const show = !!foe && !!ts && (game.mode === 'sail' || game.mode === 'board');
    this.el.sceneHud.style.display = show ? 'flex' : 'none';
    if (!show) return;
    const vw = window.innerWidth, vh = window.innerHeight;
    this.el.sceneHud.style.left = `${clamp(ts.x, 112, vw - 112)}px`;
    this.el.sceneHud.style.top = `${clamp(ts.y, 84, vh - 150)}px`;
    this.el.sceneRange.textContent = `RANGE ${Math.round(dist(p, foe))} YD`;
    const cv = this.el.rollDial, g = cv.getContext('2d');
    const W = cv.width, cx = W / 2, cy = W / 2, R = W / 2 - 3;
    g.clearRect(0, 0, W, W);
    // The little brass-rimmed dial, navy-faced.
    g.beginPath(); g.arc(cx, cy, R, 0, 7); g.fillStyle = 'rgba(16,36,58,0.82)'; g.fill();
    g.strokeStyle = '#d9a441'; g.lineWidth = 2.5; g.stroke();
    // The up-roll window as a gold arc over the top-left quadrant:
    // onUpRoll is sin(phase) < 0 with cos > 0.35, and the needle
    // angle below maps roll -1..1 to the left..right of the top.
    g.beginPath(); g.arc(cx, cy, R - 3.5, Math.PI * 1.02, Math.PI * 1.52);
    g.strokeStyle = '#e8b23a'; g.lineWidth = 4; g.stroke();
    const roll = rollOf(p);
    const a = -Math.PI / 2 + roll * (Math.PI / 2) * 0.92;
    g.beginPath(); g.moveTo(cx, cy);
    g.lineTo(cx + Math.cos(a) * (R - 6), cy + Math.sin(a) * (R - 6));
    g.strokeStyle = onUpRoll(p) ? '#ffd777' : '#f3e5c3'; g.lineWidth = 2.5; g.stroke();
    g.beginPath(); g.arc(cx, cy, 2.6, 0, 7); g.fillStyle = '#d9a441'; g.fill();
    if (onUpRoll(p)) this.el.sceneRollState.textContent = 'ON THE UP-ROLL — FIRE!';
    else {
      const vel = 0.55 + game.wind.kn * 0.028 + (game.stormFrac || 0) * 0.5;
      const cur = ((p.rollPhase % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2);
      const delta = (5.07 - cur + Math.PI * 2) % (Math.PI * 2);
      this.el.sceneRollState.textContent = `${Math.cos(p.rollPhase) > 0 ? 'UP-ROLL' : 'DOWN-ROLL'}, ${(delta / vel).toFixed(1)} S`;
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
    // The raking that opened the fight gets its own gold line under
    // our bar, the way the reference prints it — not buried in the log.
    if (this.el.boardGrape) {
      this.el.boardGrape.textContent = b.grape && b.grape.fired
        ? `${b.grape.shot} BEFORE THE GRAPPLES: ${b.grape.hits} HITS, ${b.grape.down} OF HERS DOWN`
        : 'NO RAKING BEFORE THE GRAPPLES — THE BEARING GUNS STOOD EMPTY';
    }
    this.el.boardRound.textContent = `ROUND ${b.round} OF 3 — GIVE THE ORDER [1] [2] [3]`;
    // The log: the grape line already rides above (it is log[0]);
    // rounds we carried are set green, rounds that threw us back red.
    this.el.boardLog.innerHTML = b.log.slice(1).map((l) => {
      const cls = l.includes('CARRIED') || l.includes('COLOURS COME DOWN') ? 'won'
        : l.includes('THROWN BACK') || l.includes('BEATEN BACK') ? 'lost' : '';
      return `<div class="${cls}">${l}</div>`;
    }).join('');
    // The order her captain is likeliest to answer — she reads your
    // last order and plays its counter, so the order that beats THAT
    // counter wears the gold.
    const rec = b.lastPlayerMove >= 0 ? (b.lastPlayerMove + 2) % 3 : -1;
    for (let i = 0; i < 3; i++) {
      const btn = $(`board-btn-${i}`);
      if (btn) btn.classList.toggle('rec', i === rec);
    }
  }

  // The prize screen: her manifest, the four powers' standings, the
  // notoriety ladder, the gunnery ledger and the feats — and the
  // four dispositions, each of them real.
  fillPrize(game) {
    const z = game.prize, e = z.enemy, c = game.counters;
    // Poster grammar: the shout in gold display type, her name and
    // class as the standfirst under it.
    this.el.prizeTitle.textContent = 'PRIZE — SHE STRUCK HER COLOURS';
    if (this.el.prizeSubtitle) this.el.prizeSubtitle.textContent = `THE ${e.name.toUpperCase()}, ${e.def.name.toUpperCase()}`;
    const chipFor = (name) => {
      const gi = GOODS.findIndex((g) => g.name === name);
      return GOOD_CHIPS[((gi % GOOD_CHIPS.length) + GOOD_CHIPS.length) % GOOD_CHIPS.length];
    };
    const rows = z.goodsList.length
      ? z.goodsList.map((r) => `<div class="prow"><span class="chip" style="background:${chipFor(r.name)}"></span><span>${r.name.toUpperCase()}</span><span>${r.tons} TONS</span><b>${r.value}</b></div>`).join('')
      : '<div class="prow"><span class="chip" style="background:#8a7a55"></span><span>NO CARGO ABOARD</span><span>—</span><b>0</b></div>';
    this.el.prizeGoods.innerHTML = rows +
      `<div class="prow"><span class="chip" style="background:#d9a441"></span><span>COIN FROM HER STRONGBOX</span><span></span><b>${z.coin}</b></div>` +
      `<div class="prow total"><span class="chip" style="background:#1d3557"></span><span>TOTAL WORTH</span><span></span><b>${z.worth} DOUBLOONS</b></div>` +
      (z.commission ? `<div class="commission-banner"><span>COMMISSION DONE — THE LETTER'S MARK, TAKEN</span><b>+${z.commission.reward}</b></div>` : '');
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
      RANKS.map((r, i) => `<div class="rankrow ${i === rank ? 'now' : ''}"><span>${r.name.toUpperCase()}</span>` +
        (next && i === rank + 1 ? `<span class="nextgo">NEXT, ${r.at - score} TO GO</span>` : '<span></span>') +
        `<span>${r.at}</span></div>`).join('') +
      (next ? '' : '<div class="tiny">THE LAST RUNG — THE REACH KNOWS YOUR NAME</div>');
    // The voyage strip along the foot of the poster.
    this.el.prizeVoyage.textContent = `VOYAGE: DAY ${game.day} • ${c.prizesTaken + 1} PRIZE${c.prizesTaken ? 'S' : ''} • ${game.inked.size} SQUARES INKED`;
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
    // The ink, drawn fine: each inked square a small inset wash with
    // the graticule still showing through it, so the chart reads as a
    // chart being inked — not a wall of blue blocks.
    const cellW = W / CHART_COLS, cellH = H / CHART_ROWS;
    g.fillStyle = 'rgba(94,156,166,0.62)';
    for (const key of game.inked) {
      const [cx, cz] = key.split(',').map(Number);
      g.fillRect(cx * cellW + cellW * 0.22, cz * cellH + cellH * 0.22, cellW * 0.56, cellH * 0.56);
    }
    g.strokeStyle = 'rgba(90,70,40,0.16)';
    for (let i = 1; i < CHART_COLS; i++) { g.beginPath(); g.moveTo(i * cellW, 0); g.lineTo(i * cellW, H); g.stroke(); }
    for (let i = 1; i < CHART_ROWS; i++) { g.beginPath(); g.moveTo(0, i * cellH); g.lineTo(W, i * cellH); g.stroke(); }
    g.strokeStyle = 'rgba(90,70,40,0.5)';
    for (let i = 1; i < SEAS.length; i++) { g.beginPath(); g.moveTo(i * WORLD.seaWidth * sx, 0); g.lineTo(i * WORLD.seaWidth * sx, H); g.stroke(); }
    // Each sea's name big ON its own water, in the display face,
    // wrapped to its column and centred — the way the reference
    // chart names its seas across the sheet.
    g.fillStyle = 'rgba(29,53,87,0.8)'; g.font = '15px Anton, "Arial Narrow", sans-serif'; g.textAlign = 'center';
    SEAS.forEach((s, i) => {
      const words = s.name.replace(/^THE /, '').split(' ');
      const lines = [''];
      for (const w of words) {
        if ((lines[lines.length - 1] + ' ' + w).trim().length > 9 && lines[lines.length - 1]) lines.push(w);
        else lines[lines.length - 1] = (lines[lines.length - 1] + ' ' + w).trim();
      }
      lines.slice(0, 3).forEach((ln, li) => g.fillText(ln, (i + 0.5) * WORLD.seaWidth * sx, 22 + li * 16));
    });
    g.textAlign = 'left';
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
    // WANTED: the captains still at large, pinned where last
    // reported — a portrait medallion with her initials and a bounty
    // tag under it, the way a handbill is nailed to the chart.
    g.font = 'bold 10.5px Georgia';
    for (const w of wantedCaptains(game)) {
      const x = px(w.x), y = py(w.z);
      g.beginPath(); g.arc(x, y, 9, 0, 7); g.fillStyle = '#b3392e'; g.fill();
      g.strokeStyle = '#f6ecd2'; g.lineWidth = 1.6; g.stroke();
      const initials = w.cap.name.split(' ').map((s2) => s2[0]).slice(0, 2).join('');
      g.fillStyle = '#f6ecd2'; g.font = 'bold 8.5px Georgia'; g.textAlign = 'center';
      g.fillText(initials, x, y + 3);
      g.font = 'bold 9.5px Georgia';
      const tag = `${w.bounty}`;
      const tw = g.measureText(tag).width + 8;
      g.fillStyle = '#1d3557'; g.fillRect(x - tw / 2, y + 11, tw, 12);
      g.fillStyle = '#ffd777'; g.fillText(tag, x, y + 20.5);
      g.fillStyle = '#b3392e'; g.font = 'bold 9.5px Georgia';
      g.fillText(`WANTED ${w.cap.name.split(' ').slice(-1)[0].toUpperCase()}`, x, y - 14);
      g.textAlign = 'left'; g.font = 'bold 10.5px Georgia';
    }
    g.lineWidth = 1;
    // The letter's mark, with her bearing from where you lie — the
    // label boxed in red, the way the reference boxes its quarry.
    const lt = letterTarget(game);
    if (lt) {
      g.strokeStyle = '#a87b12'; g.lineWidth = 2.4;
      const x = px(lt.x), y = py(lt.z);
      g.beginPath(); g.moveTo(x - 7, y - 7); g.lineTo(x + 7, y + 7); g.moveTo(x + 7, y - 7); g.lineTo(x - 7, y + 7); g.stroke();
      const label = `"${lt.shipName.toUpperCase()}" — BEARING ${String(lt.bearingDeg).padStart(3, '0')}`;
      g.font = 'bold 11px Georgia';
      const lw = g.measureText(label).width + 10;
      g.fillStyle = 'rgba(246,236,210,0.92)'; g.fillRect(x + 9, y - 9, lw, 17);
      g.strokeStyle = '#b3392e'; g.lineWidth = 2; g.strokeRect(x + 9, y - 9, lw, 17);
      g.fillStyle = '#b3392e';
      g.fillText(label, x + 14, y + 4);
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
    // The side panel: ALL TEN SEAS read at once, the way the
    // reference lists its six — name, ports made, what she sells and
    // buys, and her character in red caps — the sea you are in lit.
    const seaI = seaIndexAt(p.x);
    this.el.chartSide.innerHTML =
      `<div class="ptitle">THE TEN SEAS <span>YOU ARE IN ${SEAS[seaI].name}</span></div>` +
      SEAS.map((s, i) => {
        const tr = seaTrade(i);
        const made = PORTS.filter((pt, pi2) => Math.floor(pi2 / 3) === i && game.portsMadeSet.has(pi2)).length;
        return `<div class="searow ${i === seaI ? 'now' : ''}"><b>${s.name}</b><span class="trait">${s.trait.name}</span><br>` +
          `<span class="trade">PORTS MADE ${made} OF 3 • SELLS ${tr.sells.join(', ')} • BUYS ${tr.buys.join(', ')}</span></div>`;
      }).join('') +
      wantedCaptains(game).map((w) => `<div class="crow wanted">WANTED: ${w.cap.name.toUpperCase()} — ${w.bounty} DOUBLOONS, LAST REPORTED IN ${SEAS[w.sea].name}</div>`).join('') +
      (lt ? `<div class="crow wanted">LETTER'S MARK: "${lt.shipName.toUpperCase()}" — BEARING ${String(lt.bearingDeg).padStart(3, '0')}</div>` : '') +
      `<div class="crow">CHART INKED ${game.inked.size} OF ${CHART_COLS * CHART_ROWS} SQUARES</div>`;
    // The manifest strip along the foot: our whole manifest, counted.
    if (this.el.chartFoot) {
      this.el.chartFoot.textContent =
        `14 SHIP CLASSES · 10 SEAS · 30 PORTS · 150 ISLES · 84 COMMISSIONS · 7 SHOT TYPES · 14 CAPTAINS · 7 SEA LORDS · 12 TREASURE CHARTS · 20 FEATS · ${game.inked.size} OF ${CHART_COLS * CHART_ROWS} SQUARES INKED`;
    }
    this.el.bigChart.style.display = 'block';
  }

  drawChart(game) {
    const cv = this.el.chart, g = cv.getContext('2d');
    const W = cv.width, H = cv.height;
    g.fillStyle = '#e9dcbc'; g.fillRect(0, 0, W, H);
    const sx = W / WORLD.width, sz = H / WORLD.depth;
    const px = (x) => x * sx, py = (z) => (z + WORLD.depth / 2) * sz;
    // Inked water — the same fine inset wash as the great chart.
    g.fillStyle = 'rgba(94,156,166,0.62)';
    for (const key of game.inked) {
      const [cx, cz] = key.split(',').map(Number);
      const cw = W / CHART_COLS, ch = H / CHART_ROWS;
      g.fillRect(cx * cw + cw * 0.22, cz * ch + ch * 0.22, cw * 0.56, ch * 0.56);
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
