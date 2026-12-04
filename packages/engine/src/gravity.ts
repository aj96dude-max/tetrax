import { TICK_RATE } from './constants.js';

/**
 * Guideline gravity formula:
 * secondsPerRow(level) = (0.8 - (level - 1) * 0.007) ^ (level - 1)
 * Returns cells dropped per 60Hz tick. Level 20+ reaches 20G (20 cells/tick).
 */
export function getGravityPerTick(level: number): number {
  const clampedLevel = Math.max(1, Math.floor(level));
  if (clampedLevel >= 20) {
    return 20;
  }
  const base = 0.8 - (clampedLevel - 1) * 0.007;
  const secondsPerRow = Math.pow(Math.max(base, 0.001), clampedLevel - 1);
  const cellsPerTick = 1 / (secondsPerRow * TICK_RATE);
  return Math.min(20, cellsPerTick);
}
