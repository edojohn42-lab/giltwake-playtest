// GILTWAKE — world.mjs
// One job: the world's manifest. Ten seas laid west to east, thirty
// ports, a hundred and fifty named charted isles, fifteen goods,
// fourteen ship classes, seven shot types, fourteen named captains,
// seven sea lords — each under his own signature sky — twenty refits,
// six officers, twenty feats, eight ranks and eighty-four commissions
// waiting at the factors' offices. Every name our own. Also the seeded
// random source and the small angle/number helpers every file shares.

export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a, b, t) => a + (b - a) * t;
export const TAU = Math.PI * 2;

export function wrapAngle(a) {
  while (a > Math.PI) a -= TAU;
  while (a < -Math.PI) a += TAU;
  return a;
}
export function angleLerp(a, b, t) {
  return a + wrapAngle(b - a) * t;
}
// Compass point name for a heading in radians (0 = north, clockwise).
const POINTS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export function compassPoint(rad) {
  const idx = Math.round(((rad % TAU) + TAU) % TAU / (TAU / 16)) % 16;
  return POINTS[idx];
}

// The world is one ocean, 9600 yards east-west by 2600 north-south,
// cut into ten seas of 960 yards each. x grows east, z grows south.
export const WORLD = { width: 9600, depth: 2600, seaWidth: 960 };
export const seaIndexAt = (x) => clamp(Math.floor(x / WORLD.seaWidth), 0, 9);

// Every sea has a CHARACTER — a trait with a name on the chart and
// teeth in the sailing: shoal water slows the deep-draught hulls,
// fog banks cut the sighting distance, tide races shove a hull
// sideways, squall lines gust, ash weathers canvas, and in the
// Sovereign Deep every gun reaches a little farther.
export const SEAS = [
  { name: 'THE LAMBENT SHALLOWS', windDir: 0.9, windKn: 11, fog: 0x9fc8c0, sky: 0xbfd9c8, trait: { name: 'SHOAL WATER', desc: 'Deep-draught hulls (class 9 and up) drag their keels: −18% speed' } },
  { name: 'THE GULL ROAD', windDir: 1.3, windKn: 13, fog: 0x8fbec4, sky: 0xb9d4dc, trait: { name: 'FAIR WINDS', desc: 'A soldier’s wind, steady astern: +8% speed for every sail' } },
  { name: 'THE BREAKER CHAIN', windDir: 1.8, windKn: 16, fog: 0x7fb0bd, sky: 0xaacbd8, trait: { name: 'REEF TEETH', desc: 'Grounding on a reef here scrapes the hull, not just the pride' } },
  { name: 'THE MONSOON STAIR', windDir: 2.4, windKn: 18, fog: 0x74a3b4, sky: 0x9dc2d4, trait: { name: 'CLIMBING SEAS', desc: 'The swell stands taller and the storm bites a watch earlier' } },
  { name: "THE WIDOW'S DEEP", windDir: 2.9, windKn: 15, fog: 0x6796ab, sky: 0x93bcd2, trait: { name: 'FOG BANKS', desc: 'Sails are sighted late here: lookout range cut near in half' } },
  { name: 'THE VERMILION EXPANSE', windDir: 3.4, windKn: 12, fog: 0x86a3a8, sky: 0xd8b490, trait: { name: 'ASH ON THE WIND', desc: 'Volcanic ash weathers canvas: sails fray as you sail' } },
  { name: 'THE ASHEN TIDE', windDir: 3.1, windKn: 14, fog: 0x9a968c, sky: 0xcfc8b8, trait: { name: 'TIDE RACES', desc: 'A cross-set current shoves every hull east on the north half, west on the south' } },
  { name: 'THE HOWLING MERIDIAN', windDir: 2.2, windKn: 21, fog: 0x7d9aa4, sky: 0xa9c4bc, trait: { name: 'SQUALL LINES', desc: 'The wind comes in gusts and lulls, never steady for long' } },
  { name: 'THE GLASS CALM', windDir: 1.6, windKn: 7, fog: 0xaacfc2, sky: 0xd4e4da, trait: { name: 'THE GREAT CALM', desc: 'What wind there is, halves itself on the glass' } },
  { name: 'THE SOVEREIGN DEEP', windDir: 3.8, windKn: 13, fog: 0x7d7484, sky: 0xc9a58e, trait: { name: 'THE LONG GUNS', desc: 'Clear air and a steady sea: every broadside reaches +12% farther' } },
];

// Thirty ports, three to a sea. x/z in world yards.
export const PORTS = [
  { name: 'Port Larkspur', sea: 0, x: 170, z: -820, note: 'Fishwives, cheap rum, no questions' },
  { name: 'Cinder Cove', sea: 0, x: 480, z: 760, note: 'A volcano smokes over the anchorage' },
  { name: 'Gullhaven', sea: 0, x: 790, z: -260, note: 'Net-menders and a patient harbourmaster' },
  { name: 'Saffron Roads', sea: 1, x: 1130, z: 640, note: 'The spice factors weigh everything twice' },
  { name: 'Port Malachite', sea: 1, x: 1440, z: -700, note: 'Green roofs, greener ledgers' },
  { name: 'Kestrel Bay', sea: 1, x: 1750, z: 180, note: 'Falconers, sailmakers, one honest priest' },
  { name: 'Tumbletide', sea: 2, x: 2090, z: -780, note: 'The tide here argues with the moon' },
  { name: 'Port Vermeil', sea: 2, x: 2400, z: 700, note: 'Gilt warehouses and armed clerks' },
  { name: 'Breaker’s Rest', sea: 2, x: 2710, z: -120, note: 'Wreckers turned innkeepers, mostly' },
  { name: 'Stairfoot', sea: 3, x: 3050, z: 780, note: 'Last calm water before the climb' },
  { name: 'Port Ochre', sea: 3, x: 3360, z: -640, note: 'Dye-works stain the whole harbour red' },
  { name: 'Halfway House', sea: 3, x: 3670, z: 240, note: 'Every eastbound crew drinks here once' },
  { name: 'Widowmere', sea: 4, x: 4010, z: -760, note: 'Black flags flown at half mast, always' },
  { name: 'Port Sorrow', sea: 4, x: 4320, z: 660, note: 'The chandlery sells candles and coffins' },
  { name: 'Lantern Deep', sea: 4, x: 4630, z: -180, note: 'A lighthouse that blinks in harbour code' },
  { name: 'Emberfall', sea: 5, x: 4970, z: 720, note: 'Ash drifts down like grey snow' },
  { name: 'Port Auric', sea: 5, x: 5280, z: -680, note: 'The mint pays double for old coin' },
  { name: 'Cinnabar Roads', sea: 5, x: 5590, z: 120, note: 'Red sails, redder sunsets, no questions' },
  { name: 'Ashenmouth', sea: 6, x: 5930, z: -720, note: 'Everything here is grey, including the gold' },
  { name: 'Gravelight', sea: 6, x: 6240, z: 640, note: 'A beacon built from a wrecked first rate' },
  { name: 'Port Sinter', sea: 6, x: 6550, z: -140, note: 'The foundries never cool, nor do the tempers' },
  { name: 'Shriekwater', sea: 7, x: 6890, z: 700, note: 'The wind here has a voice, and it is rude' },
  { name: 'Port Tempest', sea: 7, x: 7200, z: -660, note: 'Roofs are ballasted. So are the drinkers' },
  { name: 'The Wailing Quay', sea: 7, x: 7510, z: 160, note: 'Gulls, widows and wind, in that order' },
  { name: 'Stillwater Roads', sea: 8, x: 7850, z: -700, note: 'The calm is total, and faintly insulting' },
  { name: 'Port Vitrine', sea: 8, x: 8160, z: 620, note: 'Glasshouses, looking-glasses, glassy seas' },
  { name: 'Mirror Anchorage', sea: 8, x: 8470, z: -120, note: 'You can see your own wake arrive before you' },
  { name: 'Port Imperial', sea: 9, x: 8810, z: 680, note: 'Customs officers with excellent tailoring' },
  { name: 'The Last Mint', sea: 9, x: 9120, z: -640, note: 'Old coin is weighed, blessed and doubled' },
  { name: 'Far Lantern', sea: 9, x: 9430, z: 120, note: 'The last light of the Reach' },
];

// A hundred and fifty charted isles, every one named on the chart —
// scattered by a fixed seed so the chart is the same chart for every
// captain. Names are built from fifteen headlands and ten kinds of
// shore: Gull Skerry, Salt Rock, Ash Cay … one hundred and fifty.
const ISLE_PRE = ['Gull', 'Salt', 'Ash', 'Ember', 'Pale', 'Brine', 'Copper', 'Velvet', 'Saint', 'Widow', 'Amber', 'Iron', 'Coral', 'Marrow', 'Silent'];
const ISLE_SUF = ['Skerry', 'Rock', 'Cay', 'Holm', 'Reef', 'Isle', 'Point', 'Shore', 'Bank', 'Rest'];
export const ISLES = (() => {
  const rng = mulberry32(112358);
  const out = [];
  let guard = 0;
  while (out.length < 150 && guard++ < 9000) {
    const x = 90 + rng() * (WORLD.width - 180);
    const z = -WORLD.depth / 2 + 100 + rng() * (WORLD.depth - 200);
    if (PORTS.some((p) => Math.hypot(p.x - x, p.z - z) < 240)) continue;
    if (out.some((o) => Math.hypot(o.x - x, o.z - z) < 135)) continue;
    const i = out.length;
    out.push({
      name: `${ISLE_PRE[i % 15]} ${ISLE_SUF[Math.floor(i / 15)]}`,
      x: Math.round(x), z: Math.round(z), r: 34 + Math.round(rng() * 62),
    });
  }
  return out;
})();
// The two charted isles nearest a point — a treasure chart's landmarks.
export function nearestIsles(x, z, n) {
  return ISLES.map((isle, i) => ({ i, d: Math.hypot(isle.x - x, isle.z - z) }))
    .sort((a, b) => a.d - b.d).slice(0, n).map((e) => e.i);
}
// The compass bearing from a to b, in this sea's own reckoning:
// 0 is north, clockwise, x east and z south.
export const bearingOf = (ax, az, bx, bz) => Math.atan2(bx - ax, bz - az);

// Fifteen goods: base price in doubloons per ton.
export const GOODS = [
  { name: 'Nutmeg', base: 42 }, { name: 'Cloves', base: 55 }, { name: 'Mace', base: 61 },
  { name: 'Cinnamon', base: 36 }, { name: 'Black Pepper', base: 24 }, { name: 'Silk', base: 88 },
  { name: 'Tea', base: 47 }, { name: 'Coffee', base: 39 }, { name: 'Sugar', base: 18 },
  { name: 'Rum', base: 22 }, { name: 'Indigo', base: 66 }, { name: 'Sandalwood', base: 74 },
  { name: 'Camphor', base: 58 }, { name: 'Saffron', base: 95 }, { name: 'Mother-of-Pearl', base: 84 },
];
// Deterministic port price factor for a good: 0.55 .. 1.75 of base.
export function priceFactor(portIdx, goodIdx) {
  const s = Math.sin(portIdx * 127.1 + goodIdx * 311.7) * 43758.5453;
  return 0.55 + (s - Math.floor(s)) * 1.2;
}
export const priceAt = (portIdx, goodIdx) =>
  Math.max(2, Math.round(GOODS[goodIdx].base * priceFactor(portIdx, goodIdx)));

// Fourteen classes of ship. guns = total cannon; per side is half.
export const SHIP_CLASSES = [
  { name: 'Pinnace', guns: 4, hull: 55, crew: 14, hold: 18, masts: 1, speed: 1.12, price: 0 },
  { name: 'Sloop', guns: 8, hull: 70, crew: 22, hold: 26, masts: 1, speed: 1.08, price: 900 },
  { name: 'Cutter', guns: 10, hull: 82, crew: 28, hold: 30, masts: 2, speed: 1.04, price: 1600 },
  { name: 'Brigantine', guns: 14, hull: 100, crew: 38, hold: 38, masts: 2, speed: 1.0, price: 2600 },
  { name: 'Brig', guns: 18, hull: 118, crew: 48, hold: 44, masts: 2, speed: 0.97, price: 3900 },
  { name: 'Xebec', guns: 22, hull: 128, crew: 54, hold: 40, masts: 3, speed: 1.03, price: 5200 },
  { name: 'Frigate', guns: 26, hull: 145, crew: 68, hold: 52, masts: 3, speed: 0.94, price: 6200 },
  { name: 'Razee Frigate', guns: 30, hull: 158, crew: 76, hold: 48, masts: 3, speed: 0.95, price: 7800 },
  { name: 'Galleon', guns: 34, hull: 180, crew: 92, hold: 78, masts: 3, speed: 0.88, price: 9800 },
  { name: 'Treasure Galleon', guns: 40, hull: 205, crew: 104, hold: 104, masts: 3, speed: 0.85, price: 12500 },
  { name: "Man-o'-War", guns: 44, hull: 230, crew: 120, hold: 64, masts: 3, speed: 0.9, price: 15000 },
  { name: 'Three-Decker', guns: 50, hull: 262, crew: 138, hold: 70, masts: 3, speed: 0.88, price: 21000 },
  { name: 'First Rate', guns: 56, hull: 295, crew: 158, hold: 76, masts: 3, speed: 0.87, price: 29000 },
  { name: 'Sovereign of the Seas', guns: 64, hull: 340, crew: 185, hold: 88, masts: 3, speed: 0.86, price: 40000 },
];

// Seven shot types. dmg is per ball that strikes, split by target part.
// Round kills hulls; chain and bar kill rigging; grape and canister
// sweep decks; fire pot and heated shot set her burning.
export const SHOT_TYPES = [
  { name: 'ROUND SHOT', hull: 9, sail: 2, crew: 1, range: 1.0, spread: 0.055, powder: 1 },
  { name: 'CHAIN SHOT', hull: 2, sail: 10, crew: 1, range: 0.8, spread: 0.07, powder: 1 },
  { name: 'GRAPE SHOT', hull: 1, sail: 1, crew: 7, range: 0.55, spread: 0.11, powder: 1 },
  { name: 'FIRE POT', hull: 5, sail: 6, crew: 3, range: 0.7, spread: 0.08, powder: 2 },
  { name: 'BAR SHOT', hull: 4, sail: 13, crew: 1, range: 0.78, spread: 0.075, powder: 1 },
  { name: 'CANISTER', hull: 1, sail: 4, crew: 10, range: 0.42, spread: 0.13, powder: 1 },
  { name: 'HEATED SHOT', hull: 7, sail: 3, crew: 2, range: 0.9, spread: 0.06, powder: 2 },
];
export const MAX_RANGE = 620; // yards, for round shot

export const CAPTAINS = [
  { name: 'Mara Voss', ship: 'Salt Widow', cls: 3, skill: 0.5, trait: 'never pays a ransom' },
  { name: 'Old Tom Kestrel', ship: 'Kestrel’s Due', cls: 2, skill: 0.45, trait: 'sails by smell, not charts' },
  { name: 'Ines Duarte', ship: 'Santa Vermeil', cls: 4, skill: 0.55, trait: 'hears mass before battle' },
  { name: 'Black Barnaby', ship: 'Grave Tidings', cls: 4, skill: 0.6, trait: 'burns what he cannot carry' },
  { name: 'Sister Wren', ship: 'Small Hours', cls: 3, skill: 0.58, trait: 'strikes at the small hours' },
  { name: 'Casimir Holt', ship: 'The Reckoning', cls: 5, skill: 0.65, trait: 'keeps a ledger of insults' },
  { name: 'The Widow Ansa', ship: 'Mourning Star', cls: 5, skill: 0.68, trait: 'wears mourning, deals worse' },
  { name: 'Pieter Loom', ship: 'Threadbare', cls: 4, skill: 0.62, trait: 'counts every thread of canvas' },
  { name: 'Rook Mallory', ship: 'Carrion', cls: 5, skill: 0.7, trait: 'his gulls arrive before he does' },
  { name: 'Fenn Okafor', ship: 'Low Lantern', cls: 7, skill: 0.74, trait: 'navigates by lamplight' },
  { name: 'Madame Zuleika', ship: 'Gilt Confession', cls: 8, skill: 0.78, trait: 'confesses other men’s sins' },
  { name: 'Harun the Quiet', ship: 'No Reply', cls: 8, skill: 0.82, trait: 'has never been heard to speak' },
  { name: 'Tommaso Rhee', ship: 'Second Sermon', cls: 7, skill: 0.8, trait: 'preaches to the gulls before firing' },
  { name: 'Isolde Vane', ship: 'Widow’s Answer', cls: 9, skill: 0.85, trait: 'answers every challenge in person' },
];

// Seven sea lords, one to each of the seven eastern seas — and every
// one sails under his OWN sky: a signature light that takes over the
// heavens when his sails are near. top/horizon/sun/water are the
// colours the renderer bends toward while he is on the horizon.
export const SEA_LORDS = [
  { name: 'Lord Corvane', title: 'of the Monsoon Stair', ship: 'Pale Empire', cls: 12, sea: 3,
    sky: { name: 'THE GREEN GALE', top: 0x2e5d4b, horizon: 0x9fbf8f, sun: 0xd6edae, water: 0x6fae9d } },
  { name: 'The Gilded Wraith', title: 'of the Widow’s Deep', ship: 'Aurum Vane', cls: 12, sea: 4,
    sky: { name: 'THE GILT HAZE', top: 0x6b5a8e, horizon: 0xf2b25c, sun: 0xffd777, water: 0x7fa8a0 } },
  { name: 'Admiral Sans Merci', title: 'of the Vermilion Expanse', ship: 'Sans Merci', cls: 13, sea: 5,
    sky: { name: 'THE BLOOD DUSK', top: 0x46222f, horizon: 0xe2603c, sun: 0xff8a5c, water: 0x8a7f78 } },
  { name: 'Mother Typhoon', title: 'of the Ashen Tide', ship: 'Ninth Bell', cls: 13, sea: 6,
    sky: { name: 'THE STORM WRACK', top: 0x2f363c, horizon: 0x77848b, sun: 0xb9c4c9, water: 0x5f7a7d } },
  { name: 'The Salt Pope', title: 'of the Howling Meridian', ship: 'Mitre & Cutlass', cls: 12, sea: 7,
    sky: { name: 'THE ASHEN GLARE', top: 0x6e6a63, horizon: 0xdcd2be, sun: 0xf4ead2, water: 0x7d8b84 } },
  { name: 'Queen Marrow', title: 'of the Glass Calm', ship: 'Pale Court', cls: 12, sea: 8,
    sky: { name: 'THE PEARL CALM', top: 0x7fa8b8, horizon: 0xf6e3c8, sun: 0xffe9bb, water: 0x8fbdb2 } },
  { name: 'Baron Vane', title: 'of the Sovereign Deep', ship: 'Last Argument', cls: 13, sea: 9,
    sky: { name: 'THE EMBER DARK', top: 0x241a30, horizon: 0xc65a2e, sun: 0xff7a3c, water: 0x6d6a72 } },
];

// Names for letter targets and passing merchantmen.
export const SHIP_NAMES = [
  'Pale Ledger', 'Fortune’s Debt', 'Amber Promise', 'The Ninth Part', 'Copper Sermon',
  'Velvet Audit', 'Saint Ledger', 'The Quiet Share', 'Brine Confession', 'Two Widows',
  'Golden Audit', 'The Last Reckoning', 'Pepper Saint', 'Ivory Argument', 'The Long Sum',
  'Widow’s Portion', 'Saint Camphor', 'The Tenth Part', 'Amber Reckoning', 'Copper Psalm',
  'Velvet Ledger', 'The Silent Share', 'Brass Confession', 'Fortune’s Audit',
  'Brass Argument', 'The Eleventh Part', 'Saint Saffron', 'Velvet Reckoning', 'The Quiet Audit',
  'Copper Widow', 'Fortune’s Psalm', 'The Long Ledger', 'Amber Argument', 'Saint Indigo',
  'The Final Share', 'Pepper Reckoning',
];

// Twenty refits a port shipwright can fit, each with a plain effect key.
export const REFITS = [
  { name: 'Copper Sheathing', cost: 700, fx: 'speed', desc: '+8% speed, foul bottoms no more' },
  { name: 'Oakheart Hull', cost: 900, fx: 'hull', desc: '+25 max hull' },
  { name: 'Extra Gunports', cost: 1100, fx: 'guns', desc: '+4 cannon' },
  { name: 'Swivel Guns', cost: 500, fx: 'board', desc: '+20% boarding strength' },
  { name: 'Spacious Hold', cost: 650, fx: 'hold', desc: '+14 tons of hold' },
  { name: 'Fine Weather Sails', cost: 600, fx: 'sails', desc: '+20 max sails, faster trim' },
  { name: 'Iron Knees', cost: 450, fx: 'storm', desc: 'Storm damage halved' },
  { name: 'Double Pumps', cost: 400, fx: 'pump', desc: 'Repair hands pump twice as fast' },
  { name: 'Long Chasers', cost: 800, fx: 'range', desc: '+15% cannon range' },
  { name: 'Boarding Nets', cost: 350, fx: 'defboard', desc: 'Enemy boarding hurts them, not you' },
  { name: 'Grapnel Winches', cost: 550, fx: 'grapple', desc: 'Board from twice the distance' },
  { name: 'Smuggler’s Cache', cost: 750, fx: 'cache', desc: '6 tons of cargo weigh nothing' },
  { name: 'Reinforced Masts', cost: 500, fx: 'mast', desc: 'Chain shot does half damage to you' },
  { name: 'Storm Lanterns', cost: 300, fx: 'night', desc: 'No accuracy loss at night' },
  { name: 'Surgeon’s Chest', cost: 650, fx: 'medic', desc: 'Crew recover between fights' },
  { name: 'Chart Room', cost: 850, fx: 'chart', desc: 'Your wake inks the chart twice as wide' },
  { name: 'Heated-Shot Furnace', cost: 800, fx: 'furnace', desc: 'Heated shot at single powder, and it bites deeper' },
  { name: 'Bearing Compass', cost: 600, fx: 'bearings', desc: 'Take a treasure bearing from twice the distance' },
  { name: 'Deep Ballast', cost: 550, fx: 'ballast', desc: 'A steadier gun platform: broadsides fly truer' },
  { name: 'Silk Sails', cost: 700, fx: 'silk', desc: '+12% speed while the wind is light' },
];

export const OFFICERS = [
  { name: 'Beatrix Vale', role: 'Quartermaster', cost: 500, desc: 'Buys 10% cheaper, sells 10% dearer' },
  { name: 'Master Gunner Oyelaran', role: 'Master Gunner', cost: 550, desc: 'Broadsides reload a quarter faster' },
  { name: 'Doctor Ines Halvorsen', role: 'Surgeon', cost: 450, desc: 'The wounded come back; the dead stay fewer' },
  { name: 'Navigator Pramudya', role: 'Navigator', cost: 600, desc: '+6% speed and the chart inks itself ahead' },
  { name: 'Sailing Master Ibarra', role: 'Sailing Master', cost: 650, desc: 'Works the canvas like a tailor: trim near perfect' },
  { name: 'Purser Lindqvist', role: 'Purser', cost: 500, desc: 'Repairs and re-rigging billed a quarter cheaper' },
];

export const FEATS = [
  { id: 'first-blood', name: 'First Blood', desc: 'Land your first hit' },
  { id: 'broadside-artist', name: 'Broadside Artist', desc: 'Fire 10 broadsides in one fight' },
  { id: 'first-prize', name: 'First Prize', desc: 'Take your first ship' },
  { id: 'boarder', name: 'Boarder', desc: 'Win 3 boarding actions' },
  { id: 'treasure', name: 'Treasure Hunter', desc: 'Dig up 3 buried treasures' },
  { id: 'spice-baron', name: 'Spice Baron', desc: 'Hold 8 kinds of goods at once' },
  { id: 'storm-rider', name: 'Storm Rider', desc: 'Sail a full minute in the monsoon’s teeth' },
  { id: 'captain-taker', name: 'Captain Taker', desc: 'Defeat 4 named captains' },
  { id: 'lord-slayer', name: 'Sea Lord Slayer', desc: 'Beat a sea lord' },
  { id: 'letter-man', name: 'Letter Man', desc: 'Complete 6 letters of marque' },
  { id: 'eastbound', name: 'Eastbound', desc: 'Make all ten seas in one run' },
  { id: 'rich', name: 'Rich as Croesus', desc: 'Hold 5,000 doubloons at once' },
  { id: 'gunner', name: 'Great Gunner', desc: 'Sink 5 ships by gunfire' },
  { id: 'merciful', name: 'Merciful', desc: 'Let 3 beaten ships go free' },
  { id: 'well-found', name: 'Well Found', desc: 'Own 8 refits at once' },
  { id: 'full-company', name: 'Full Company', desc: 'Ship all six officers' },
  { id: 'true-bearings', name: 'True Bearings', desc: 'Fix two treasures by crossed bearings' },
  { id: 'sky-taker', name: 'Sky Taker', desc: 'Beat two sea lords under their own skies' },
  { id: 'greater-hull', name: 'A Greater Hull', desc: 'Sail a ship of the eighth class or above' },
  { id: 'chartmaker', name: 'Chartmaker', desc: 'Ink three hundred cells of the chart' },
];

export const RANKS = [
  { name: 'Landsman', at: 0 }, { name: 'Able Seaman', at: 300 }, { name: 'Freebooter', at: 900 },
  { name: 'Corsair', at: 1800 }, { name: 'Captain', at: 3200 }, { name: 'Sea Wolf', at: 5200 },
  { name: 'Commodore', at: 7000 }, { name: 'Scourge of the Reach', at: 8000 },
];
export function rankOf(score) {
  let r = 0;
  for (let i = 0; i < RANKS.length; i++) if (score >= RANKS[i].at) r = i;
  return r;
}

// Four powers keep standings with every privateer in the Reach. Take
// their ships and they cool; do their work and they warm. A standing
// runs −100..100 and reads in five words, hostile to friendly.
export const FACTIONS = [
  { key: 'factors', name: 'THE LARKSPUR FACTORS', note: 'the guild that writes the letters' },
  { key: 'company', name: 'THE REACH COMPANY', note: 'chartered hulls, galleons and their cargoes' },
  { key: 'anchorages', name: 'THE FREE ANCHORAGES', note: 'smugglers, wreckers and ports with no questions' },
  { key: 'admiralty', name: 'THE ADMIRALTY COURT', note: 'the crown’s law, when it bothers to sail' },
];
export function factionLabel(v) {
  if (v < -55) return 'HOSTILE';
  if (v < -18) return 'WARY';
  if (v < 18) return 'NEUTRAL';
  if (v < 55) return 'WARM';
  return 'FRIENDLY';
}

// Boarding is fought in orders, three of them, each with its answer:
// storming the sterncastle catches men climbing for the shrouds;
// severing the shrouds drops the rig on a line that stands to hold;
// and a held deck breaks a rush cold. Move i beats move (i+2) mod 3.
export const BOARD_MOVES = [
  { name: 'STORM THE STERNCASTLE', short: 'STORM' },
  { name: 'HOLD THE MAIN DECK', short: 'HOLD' },
  { name: 'SEVER THE SHROUDS', short: 'SEVER' },
];

// The factors' offices hold eighty-four commissions in all: letters of
// marque against named ships, each with an order, a deadline, a reward.
export const COMMISSIONS = 84;
export function makeLetter(rng, n, sea) {
  const verbs = [
    { v: 'SINK', text: 'SINK THE' }, { v: 'TAKE', text: 'TAKE THE' }, { v: 'SINK', text: 'SINK THE' },
  ];
  const pick = verbs[Math.floor(rng() * verbs.length)];
  return {
    n, verb: pick.v, verbText: pick.text,
    shipName: SHIP_NAMES[Math.floor(rng() * SHIP_NAMES.length)],
    sea, daysLeft: 2 + Math.floor(rng() * 4),
    reward: 350 + Math.floor(rng() * 500),
    done: false, failed: false,
  };
}
