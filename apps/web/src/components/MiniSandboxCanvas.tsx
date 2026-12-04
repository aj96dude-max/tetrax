'use client';

import {
  GameEngine,
  InputController,
  TICK_DURATION_MS,
} from '@tetrax/engine';
import { useEffect, useRef } from 'react';
import { attachGameplayKeyboard } from '@/controllers/KeyboardBindings';
import { BoardCanvasRenderer } from '@/renderer/BoardCanvasRenderer';
import { useSettingsStore } from '@/store/settingsStore';

/**
 * Live mini-board DAS/ARR/SDF sandbox embedded inside the Settings Drawer
 * so players can immediately feel handling changes before closing settings.
 */
export function MiniSandboxCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const settings = useSettingsStore();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new BoardCanvasRenderer(canvas);
    renderer.resize(170, 340, window.devicePixelRatio || 1);

    let engine = new GameEngine({
      mode: 'ZEN',
      seed: 1337,
      startLevel: 1,
      allow180: useSettingsStore.getState().allow180,
      zenGravityLevel: 1,
    });
    const input = new InputController({
      dasMs: useSettingsStore.getState().dasMs,
      arrMs: useSettingsStore.getState().arrMs,
      sdf: useSettingsStore.getState().sonicDrop
        ? Infinity
        : useSettingsStore.getState().sdf,
    });

    const detach = attachGameplayKeyboard({
      getInputController: () => input,
      getKeybinds: () => useSettingsStore.getState().keybinds,
      isBlocked: () => useSettingsStore.getState().isRebinding,
      onRestart: () => {
        input.reset();
        engine = new GameEngine({
          mode: 'ZEN',
          seed: 1337,
          startLevel: 1,
          allow180: useSettingsStore.getState().allow180,
          zenGravityLevel: 1,
        });
      },
    });

    let rafId = 0;
    let last = performance.now();
    let acc = 0;

    const loop = (now: number): void => {
      const dt = Math.min(50, Math.max(0, now - last));
      last = now;

      const s = useSettingsStore.getState();
      const effectiveSdf = s.sonicDrop ? Infinity : s.sdf;
      input.setConfig({
        dasMs: s.dasMs,
        arrMs: s.arrMs,
        sdf: effectiveSdf,
      });
      engine.setSoftDropFactor(effectiveSdf);

      const actions = input.update(dt);
      for (const action of actions) {
        engine.applyAction(action);
      }

      acc += dt;
      while (acc >= TICK_DURATION_MS) {
        acc -= TICK_DURATION_MS;
        engine.stepTick();
      }

      const events = engine.drainEvents();
      for (const ev of events) {
        if (ev.type === 'WALL_SLAM' && s.boardNudge) {
          renderer.triggerNudge(ev.direction * 3, 0);
        } else if (ev.type === 'HARD_DROP' && s.boardNudge) {
          renderer.triggerNudge(0, 3);
        } else if (ev.type === 'LINES_CLEARED') {
          renderer.emitLineClear(ev.rows, s.colorblindMode, s.particles);
        }
      }

      renderer.stepEffects(dt);
      renderer.render({
        board: engine.getBoard(),
        activePiece: engine.getActivePiece(),
        ghostY: engine.getGhostPieceY(),
        colorblindMode: s.colorblindMode,
        boardNudgeEnabled: s.boardNudge,
        particlesEnabled: s.particles,
      });

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      detach();
    };
  }, []);

  return (
    <div className="flex flex-col items-center rounded-xl border border-obsidian-border bg-obsidian-well p-3">
      <div className="mb-2 flex w-full items-center justify-between">
        <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-cyan-400">
          LIVE DAS/ARR SANDBOX
        </span>
        <span className="font-mono text-[10px] text-obsidian-muted">
          DAS {settings.dasMs}ms · ARR {settings.arrMs}ms
        </span>
      </div>
      <div className="overflow-hidden rounded-lg border border-obsidian-border">
        <canvas ref={canvasRef} className="block" />
      </div>
      <p className="mt-2 text-center font-mono text-[10px] text-obsidian-muted">
        Hold Move Left/Right to feel tuning live · [R] clears
      </p>
    </div>
  );
}
