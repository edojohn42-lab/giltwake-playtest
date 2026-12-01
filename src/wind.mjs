// GILTWAKE — wind.mjs
// One job: the weather. A wind that veers and freshens by sea, a glass
// that falls before the monsoon, and the points of sail — how much of
// the wind a hull can use at a given angle, from in-irons to running.

import { SEAS, clamp, wrapAngle, mulberry32 } from './world.mjs';

// Points of sail, judged by the angle between heading and the direction
// the wind blows FROM. factor: fraction of full speed the rig can make.
export const POINTS_OF_SAIL = [
  { name: 'IN IRONS', max: 0.61, factor: 0.04 },
  { name: 'CLOSE HAULED', max: 1.05, factor: 0.55 },
  { name: 'CLOSE REACH', max: 1.45, factor: 0.8 },
  { name: 'BEAM REACH', max: 1.92, factor: 1.0 },
  { name: 'BROAD REACH', max: 2.62, factor: 0.92 },
  { name: 'RUNNING', max: Math.PI + 0.01, factor: 0.78 },
];

export function pointOfSail(heading, windFrom) {
  const rel = Math.abs(wrapAngle(heading - windFrom));
  for (const p of POINTS_OF_SAIL) if (rel <= p.max) return p;
  return POINTS_OF_SAIL[POINTS_OF_SAIL.length - 1];
}

// The weather state: direction the wind blows from, strength in knots,
// and the glass (barometer) trend the HUD reads.
export function createWind(seed) {
  const rng = mulberry32(seed * 7919 + 13);
  return {
    rng,
    dir: SEAS[0].windDir,
    kn: SEAS[0].windKn,
    targetDir: SEAS[0].windDir,
    targetKn: SEAS[0].windKn,
    veerIn: 20 + rng() * 25,
    glass: 30.05, // inches, steady at the start of a run
  };
}

export function stepWind(wind, seaIdx, dt, stormFrac) {
  wind.t = (wind.t || 0) + dt;
  wind.veerIn -= dt;
  if (wind.veerIn <= 0) {
    const sea = SEAS[seaIdx];
    wind.targetDir = sea.windDir + (wind.rng() - 0.5) * 1.1;
    wind.targetKn = clamp(sea.windKn + (wind.rng() - 0.5) * 7 + stormFrac * 14, 4, 38);
    if (seaIdx === 8) wind.targetKn *= 0.5; // THE GREAT CALM halves its own wind
    wind.veerIn = 18 + wind.rng() * 26;
  }
  const k = 1 - Math.exp(-dt / 9);
  wind.dir += wrapAngle(wind.targetDir - wind.dir) * k;
  wind.kn += (wind.targetKn - wind.kn) * k;
  // SQUALL LINES on the Howling Meridian: the wind breathes in gusts.
  if (seaIdx === 7) wind.kn = clamp(wind.kn + Math.sin(wind.t * 0.55) * 9 * dt, 4, 40);
  // The glass falls as the monsoon closes in, steadies otherwise.
  const glassTarget = 30.1 - stormFrac * 1.5 + Math.sin(wind.veerIn * 0.7) * 0.03;
  wind.glass += (glassTarget - wind.glass) * (1 - Math.exp(-dt / 20));
  return wind;
}

export function glassWord(glass, prev) {
  const d = glass - prev;
  if (d < -0.004) return 'FALLING';
  if (d > 0.004) return 'RISING';
  return 'STEADY';
}
