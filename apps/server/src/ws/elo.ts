export interface EloResult {
  readonly eloANew: number;
  readonly eloBNew: number;
  readonly deltaA: number;
  readonly deltaB: number;
}

const K_FACTOR = 32;

/**
 * Standard FIDE/Tournament K=32 ELO rating update.
 */
export function calculateEloUpdate(
  eloA: number,
  eloB: number,
  winner: 'A' | 'B' | 'DRAW',
): EloResult {
  const expectedA = 1 / (1 + Math.pow(10, (eloB - eloA) / 400));
  const expectedB = 1 - expectedA;

  const scoreA = winner === 'A' ? 1 : winner === 'B' ? 0 : 0.5;
  const scoreB = 1 - scoreA;

  const deltaA = Math.round(K_FACTOR * (scoreA - expectedA));
  const deltaB = Math.round(K_FACTOR * (scoreB - expectedB));

  return {
    eloANew: Math.max(100, eloA + deltaA),
    eloBNew: Math.max(100, eloB + deltaB),
    deltaA,
    deltaB,
  };
}
