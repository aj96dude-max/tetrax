'use client';

import {
  BLITZ_DURATION_TICKS,
  SPRINT_TARGET_LINES,
  TICK_DURATION_MS,
} from '@tetrax/engine';
import { RotateCcw, Undo2 } from 'lucide-react';
import { useEffect, useRef } from 'react';
import { sharedSynth } from '@/audio/ProceduralSynth';
import { PieceMiniCanvas } from '@/components/PieceMiniCanvas';
import { RunSummaryOverlay } from '@/components/RunSummaryOverlay';
import { attachGameplayKeyboard } from '@/controllers/KeyboardBindings';
import { SoloGameController } from '@/controllers/SoloGameController';
import { formatClockMs, formatPps } from '@/lib/formatters';
import { useHudStore, type SoloMode } from '@/store/hudStore';
import { useSettingsStore } from '@/store/settingsStore';

const SOLO_MODES: readonly { readonly id: SoloMode; readonly label: string }[] = [
  { id: 'MARATHON', label: 'MARATHON' },
  { id: 'SPRINT', label: '40L SPRINT' },
  { id: 'BLITZ', label: '2M BLITZ' },
  { id: 'ZEN', label: 'ZEN' },
];

export function SoloStage() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<SoloGameController | null>(null);

  const soloMode = useHudStore((s) => s.soloMode);
  const setSoloMode = useHudStore((s) => s.setSoloMode);
  const telemetry = useHudStore((s) => s.telemetry);
  const settingsOpen = useHudStore((s) => s.settingsOpen);
  const lastRunResult = useHudStore((s) => s.lastRunResult);
  const setTelemetry = useHudStore((s) => s.setTelemetry);
  const setLastRunResult = useHudStore((s) => s.setLastRunResult);

  const settings = useSettingsStore();

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const controller = new SoloGameController(canvas, useHudStore.getState().soloMode, {
      onTelemetry: (next) => setTelemetry(next),
      onGameOver: (finalTelemetry, replay) =>
        setLastRunResult({ telemetry: finalTelemetry, replay }),
      getSettings: () => useSettingsStore.getState(),
      isInputBlocked: () =>
        useHudStore.getState().settingsOpen ||
        useSettingsStore.getState().isRebinding,
    });

    controllerRef.current = controller;

    const updateCanvasSize = (): void => {
      const targetH = Math.max(400, Math.min(820, Math.floor(window.innerHeight * 0.80)));
      const targetW = Math.floor(targetH / 2);
      controller.resize(targetW, targetH, window.devicePixelRatio || 1);
    };
    updateCanvasSize();

    const detachKeys = attachGameplayKeyboard({
      getInputController: () => controller.getInputController(),
      getKeybinds: () => useSettingsStore.getState().keybinds,
      isBlocked: () =>
        useHudStore.getState().settingsOpen ||
        useSettingsStore.getState().isRebinding,
      onRestart: () => {
        setLastRunResult(null);
        controller.restart();
      },
      onUnlockAudio: () => sharedSynth.unlock(),
    });

    window.addEventListener('resize', updateCanvasSize);
    controller.start();

    return () => {
      window.removeEventListener('resize', updateCanvasSize);
      detachKeys();
      controller.stop();
      controllerRef.current = null;
    };
  }, [setLastRunResult, setTelemetry]);

  useEffect(() => {
    controllerRef.current?.applySettings(settings);
  }, [settings]);

  const handleModeChange = (nextMode: SoloMode): void => {
    setSoloMode(nextMode);
    setLastRunResult(null);
    controllerRef.current?.restart(nextMode);
  };

  const handleRestart = (): void => {
    setLastRunResult(null);
    controllerRef.current?.restart();
  };

  const displayTimeMs =
    telemetry.mode === 'BLITZ'
      ? Math.max(0, BLITZ_DURATION_TICKS * TICK_DURATION_MS - telemetry.elapsedMs)
      : telemetry.elapsedMs;

  const garbageMeterRatio = Math.min(1, telemetry.pendingGarbageTotal / 20);
  const hasReadyGarbage = telemetry.pendingGarbagePackets.some(
    (p) => p.remainingGraceTicks === 0,
  );

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-3">
      {/* Mode Selector + Instant Controls */}
      <div className="flex flex-wrap items-center justify-center gap-2">
        <div className="flex items-center rounded-lg border border-obsidian-border bg-obsidian-panel p-1">
          {SOLO_MODES.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => handleModeChange(m.id)}
              className={`rounded-md px-3 py-1.5 font-display text-xs font-semibold tracking-wider transition ${
                soloMode === m.id
                  ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/40'
                  : 'text-obsidian-muted hover:text-obsidian-text'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={handleRestart}
          title="Instant Restart (R)"
          className="flex items-center gap-1.5 rounded-lg border border-obsidian-border bg-obsidian-panel px-3 py-2 font-mono text-xs text-obsidian-muted transition hover:border-cyan-500/40 hover:text-obsidian-text"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>RESTART [R]</span>
        </button>

        {soloMode === 'ZEN' && (
          <div className="flex items-center gap-2 rounded-lg border border-obsidian-border bg-obsidian-panel px-3 py-1.5">
            <label className="font-mono text-[11px] text-obsidian-muted">
              ZEN GRAV
            </label>
            <input
              type="range"
              min={1}
              max={20}
              value={settings.zenGravityLevel}
              onChange={(e) => {
                const lvl = Number(e.target.value);
                settings.updateSettings({ zenGravityLevel: lvl });
                controllerRef.current?.restart('ZEN');
              }}
              className="w-20 accent-cyan-400"
            />
            <span className="w-5 font-mono text-xs tabular-nums text-cyan-300">
              {settings.zenGravityLevel}
            </span>
            <button
              type="button"
              onClick={() => controllerRef.current?.undoZen()}
              className="ml-1 flex items-center gap-1 rounded border border-obsidian-border bg-obsidian-well px-2 py-1 font-mono text-[11px] text-obsidian-text hover:border-cyan-500/40"
            >
              <Undo2 className="h-3 w-3" />
              UNDO
            </button>
          </div>
        )}
      </div>

      {/* Main 3-Column Studio Stage */}
      <div className="relative flex items-stretch justify-center gap-4">
        {/* Left Dock: HOLD + Telemetry + Flush Garbage Bar */}
        <div className="flex w-44 flex-col justify-between gap-3">
          <div className="rounded-xl border border-obsidian-border bg-obsidian-panel p-3">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-display text-[11px] font-semibold tracking-[0.16em] text-obsidian-muted">
                HOLD
              </span>
              <span className="font-mono text-[10px] text-obsidian-muted">
                {telemetry.canHold ? 'READY' : 'LOCKED'}
              </span>
            </div>
            <div className="flex h-16 items-center justify-center rounded-lg border border-obsidian-border bg-obsidian-well">
              <PieceMiniCanvas
                piece={telemetry.holdPiece}
                dimmed={!telemetry.canHold}
                className="h-12 w-24"
              />
            </div>
          </div>

          <div className="flex flex-1 flex-col justify-end gap-2.5 rounded-xl border border-obsidian-border bg-obsidian-panel p-3.5">
            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-obsidian-muted">
                {telemetry.mode === 'BLITZ' ? 'TIME LEFT' : 'TIME'}
              </div>
              <div className="font-mono text-xl font-bold tabular-nums text-obsidian-text">
                {formatClockMs(displayTimeMs)}
              </div>
            </div>

            <div className="h-px bg-obsidian-border" />

            <div className="grid grid-cols-2 gap-2">
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-obsidian-muted">
                  PPS
                </div>
                <div className="font-mono text-lg font-bold tabular-nums text-cyan-400">
                  {formatPps(telemetry.pps)}
                </div>
              </div>
              <div>
                <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-obsidian-muted">
                  LEVEL
                </div>
                <div className="font-mono text-lg font-bold tabular-nums text-obsidian-text">
                  {telemetry.mode === 'ZEN' ? settings.zenGravityLevel : telemetry.level}
                </div>
              </div>
            </div>

            <div className="h-px bg-obsidian-border" />

            <div>
              <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-obsidian-muted">
                LINES
              </div>
              <div className="font-mono text-xl font-bold tabular-nums text-obsidian-text">
                {telemetry.mode === 'SPRINT'
                  ? `${telemetry.lines} / ${SPRINT_TARGET_LINES}`
                  : telemetry.lines}
              </div>
            </div>
          </div>
        </div>

        {/* Flush Left Garbage Warning Meter + Center 10x20 Canvas Well */}
        <div className="relative flex items-stretch gap-1.5">
          <div className="flex w-2.5 flex-col justify-end overflow-hidden rounded-full border border-obsidian-border bg-obsidian-well">
            <div
              className={`w-full transition-all duration-100 ${
                hasReadyGarbage ? 'bg-rose-500' : 'bg-amber-400'
              }`}
              style={{ height: `${Math.round(garbageMeterRatio * 100)}%` }}
            />
          </div>

          <div className="relative overflow-hidden rounded-xl border border-obsidian-border bg-obsidian-well shadow-[0_0_50px_rgba(0,0,0,0.65)]">
            <canvas ref={canvasRef} className="block" />
            {settingsOpen && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-obsidian-backdrop/65">
                <span className="rounded-md border border-obsidian-border bg-obsidian-panel px-3 py-1 font-mono text-xs tracking-widest text-obsidian-muted">
                  PAUSED
                </span>
              </div>
            )}
            {lastRunResult && (
              <RunSummaryOverlay
                telemetry={lastRunResult.telemetry}
                replay={lastRunResult.replay}
                onRestart={handleRestart}
              />
            )}
          </div>
        </div>

        {/* Right Dock: 5-Piece NEXT Queue + SCORE + Action Callout Feed */}
        <div className="flex w-48 flex-col gap-3">
          <div className="rounded-xl border border-obsidian-border bg-obsidian-panel p-3">
            <div className="mb-2 font-display text-[11px] font-semibold tracking-[0.16em] text-obsidian-muted">
              NEXT
            </div>
            <div className="flex flex-col gap-1.5 rounded-lg border border-obsidian-border bg-obsidian-well p-2">
              {telemetry.nextQueue.slice(0, 5).map((piece, idx) => (
                <div
                  key={`${piece}-${idx}`}
                  className={`flex items-center justify-center ${
                    idx === 0 ? 'h-12' : 'h-10 opacity-85'
                  }`}
                >
                  <PieceMiniCanvas piece={piece} className="h-10 w-24" />
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-obsidian-border bg-obsidian-panel p-3.5">
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-obsidian-muted">
              SCORE
            </div>
            <div className="mt-0.5 font-mono text-2xl font-bold tabular-nums text-obsidian-text">
              {telemetry.score.toLocaleString()}
            </div>
            <div className="mt-2 flex items-center gap-2 font-mono text-[11px]">
              {telemetry.b2bStreak >= 1 && (
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">
                  B2B x{telemetry.b2bStreak}
                </span>
              )}
              {telemetry.combo >= 1 && (
                <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-300">
                  COMBO x{telemetry.combo}
                </span>
              )}
            </div>
          </div>

          <div className="flex flex-1 flex-col gap-1.5 overflow-hidden rounded-xl border border-obsidian-border bg-obsidian-panel p-3">
            <div className="font-mono text-[10px] uppercase tracking-[0.16em] text-obsidian-muted">
              CALLOUTS
            </div>
            <div className="flex flex-col gap-1.5">
              {telemetry.callouts.slice(0, 4).map((c) => (
                <div
                  key={c.id}
                  className={`rounded-md border px-2.5 py-1.5 ${
                    c.isAllClear
                      ? 'border-amber-400/50 bg-amber-500/10'
                      : c.isDifficult
                        ? 'border-purple-400/40 bg-purple-500/10'
                        : 'border-obsidian-border bg-obsidian-well'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-display text-[11px] font-bold tracking-wide text-obsidian-text">
                      {c.label}
                    </span>
                    <span className="font-mono text-[10px] tabular-nums text-obsidian-muted">
                      +{c.points}
                    </span>
                  </div>
                  {c.subLabel && (
                    <div className="mt-0.5 font-mono text-[10px] text-cyan-300">
                      {c.subLabel}
                    </div>
                  )}
                </div>
              ))}
              {telemetry.callouts.length === 0 && (
                <div className="py-4 text-center font-mono text-[11px] text-obsidian-muted/60">
                  READY
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
