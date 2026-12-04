import { describe, expect, it } from 'vitest';
import {
  BotController,
  GameEngine,
  findBestBotMove,
} from '../src/index.js';

describe('Heuristic AI Bot', () => {
  it('produces identical deterministic decisions for the same snapshot and seed', () => {
    const engineA = new GameEngine({ mode: 'VS', seed: 4242, startLevel: 1 });
    const engineB = new GameEngine({ mode: 'VS', seed: 4242, startLevel: 1 });

    const moveA = findBestBotMove(engineA.getSnapshot(), 'CLUB', 1);
    const moveB = findBestBotMove(engineB.getSnapshot(), 'CLUB', 1);

    expect(moveA).not.toBeNull();
    expect(moveA).toEqual(moveB);
  });

  it('finds the open Tetris column immediately on a Tetris-ready well', () => {
    const engine = new GameEngine({ mode: 'VS', seed: 77, startLevel: 1 });
    for (let y = 0; y < 4; y++) {
      for (let x = 0; x < 9; x++) {
        engine.setCellForTest(x, y, 'G');
      }
    }
    engine.setActivePieceForTest({
      type: 'I',
      x: 3,
      y: 18,
      rotation: '0',
      lowestY: 18,
      lockTimerTicks: 0,
      lockResets: 0,
      wasLastMoveRotation: false,
      lastKickIndex: -1,
    });

    const move = findBestBotMove(engine.getSnapshot(), 'MASTER');
    expect(move).not.toBeNull();
    // I in state 'R' at targetX = 7 places cells at dx=2 -> col 9 (completing 4-line Tetris!)
    // Or state 'L' at targetX = 8 places cells at dx=1 -> col 9!
    expect(
      (move!.targetRotation === 'R' && move!.targetX === 7) ||
        (move!.targetRotation === 'L' && move!.targetX === 8),
    ).toBe(true);
    expect(move!.actions[move!.actions.length - 1]).toBe('HARD_DROP');
  });

  it('survives 120+ piece placements on Grandmaster without topping out', () => {
    const engine = new GameEngine({ mode: 'VS', seed: 9001, startLevel: 1 });
    const bot = new BotController('GRANDMASTER');

    for (let tick = 0; tick < 2000; tick++) {
      if (engine.getStatus() !== 'PLAYING') break;
      const actions = bot.nextTickActions(engine.getSnapshot());
      engine.stepTick(actions);
      if (engine.getTelemetry().piecesPlaced >= 120) break;
    }

    expect(engine.getStatus()).toBe('PLAYING');
    expect(engine.getTelemetry().piecesPlaced).toBeGreaterThanOrEqual(120);
  });
});
