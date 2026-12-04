'use client';

import type { BotDifficulty } from '@tetrax/engine';
import { Bot, RotateCcw, Swords } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { sharedSynth } from '@/audio/ProceduralSynth';
import { PieceMiniCanvas } from '@/components/PieceMiniCanvas';
import { attachGameplayKeyboard } from '@/controllers/KeyboardBindings';
import { VsAiController, type VsAiMatchState } from '@/controllers/VsAiController';
import { formatPps } from '@/lib/formatters';
import { INITIAL_TELEMETRY, useHudStore } from '@/store/hudStore';
import { useSettingsStore } from '@/store/settingsStore';

const DIFFICULTIES: readonly { readonly id: BotDifficulty; readonly label: string }[] = [
  { id: 'BEGINNER', label: 'Beginner' },
  { id: 'CLUB', label: 'Club' },
  { id: 'MASTER', label: 'Master' },
  { id: 'GRANDMASTER', label: 'Grandmaster' },
];

export function VsAiArena() {
  const playerCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const botCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const controllerRef = useRef<VsAiController | null>(null);

  const [difficulty, setDifficulty] = useState<BotDifficulty>('CLUB');
  const [matchState, setMatchState] = useState<VsAiMatchState>({
    player: INITIAL_TELEMETRY,
    bot: INITIAL_TELEMETRY,
    winner: null,
    difficulty: 'CLUB',
  });

  const settings = useSettingsStore();

  useEffect(() => {
    const pCanvas = playerCanvasRef.current;
    const bCanvas = botCanvasRef.current;
    if (!pCanvas || !bCanvas) return;

    const controller = new VsAiController(pCanvas, bCanvas, 'CLUB', {
      onState: (next) => setMatchState(next),
      getSettings: () => useSettingsStore.getState(),
      isInputBlocked: () =>
        useHudStore.getState().settingsOpen ||
        useSettingsStore.getState().isRebinding,
    });
    controllerRef.current = controller;

    const updateSize = (): void => {
      const targetH = Math.max(360, Math.min(640, Math.floor(window.innerHeight * 0.68)));
      const targetW = Math.floor(targetH / 2);
      controller.resize(targetW, targetH, window.devicePixelRatio || 1);
    };
    updateSize();

    const detach = attachGameplayKeyboard({
      getInputController: () => controller.getInputController(),
      getKeybinds: () => useSettingsStore.getState().keybinds,
      isBlocked: () =>
        useHudStore.getState().settingsOpen ||
        useSettingsStore.getState().isRebinding,
      onRestart: () => controller.restart(),
      onUnlockAudio: () => sharedSynth.unlock(),
    });

    window.addEventListener('resize', updateSize);
    controller.start();

    return () => {
      window.removeEventListener('resize', updateSize);
      detach();
      controller.stop();
      controllerRef.current = null;
    };
  }, []);

  useEffect(() => {
    controllerRef.current?.applySettings(settings);
  }, [settings]);

  const handleDifficultyChange = (nextDiff: BotDifficulty): void => {
    setDifficulty(nextDiff);
    controllerRef.current?.restart(nextDiff);
  };

  const pGarbageRatio = Math.min(1, matchState.player.pendingGarbageTotal / 20);
  const bGarbageRatio = Math.min(1, matchState.bot.pendingGarbageTotal / 20);

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-3">
      {/* Difficulty Tier Bar */}
      <div className="flex flex-wrap items-center justify-center gap-3">
        <div className="flex items-center rounded-lg border border-obsidian-border bg-obsidian-panel p-1">
          {DIFFICULTIES.map((d) => (
            <button
              key={d.id}
              type="button"
              onClick={() => handleDifficultyChange(d.id)}
              className={`rounded-md px-3 py-1.5 font-display text-xs font-semibold transition ${
                difficulty === d.id
                  ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/40'
                  : 'text-obsidian-muted hover:text-obsidian-text'
              }`}
            >
              {d.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => controllerRef.current?.restart()}
          className="flex items-center gap-1.5 rounded-lg border border-obsidian-border bg-obsidian-panel px-3 py-2 font-mono text-xs text-obsidian-muted hover:border-cyan-500/40 hover:text-obsidian-text"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          REMATCH [R]
        </button>
      </div>

      {/* Split-Screen Arena */}
      <div className="relative flex flex-wrap items-center justify-center gap-6">
        {/* Player Side */}
        <div className="flex items-stretch gap-3">
          <div className="flex w-32 flex-col justify-between gap-2">
            <div className="rounded-xl border border-obsidian-border bg-obsidian-panel p-2.5">
              <div className="mb-1 font-mono text-[10px] text-obsidian-muted">
                HOLD
              </div>
              <div className="flex h-12 items-center justify-center rounded-lg border border-obsidian-border bg-obsidian-well">
                <PieceMiniCanvas
                  piece={matchState.player.holdPiece}
                  dimmed={!matchState.player.canHold}
                  className="h-10 w-20"
                />
              </div>
            </div>

            <div className="rounded-xl border border-obsidian-border bg-obsidian-panel p-3">
              <div className="font-mono text-[10px] text-cyan-400">
                {settings.username}
              </div>
              <div className="mt-2 font-mono text-[10px] text-obsidian-muted">
                SCORE
              </div>
              <div className="font-mono text-base font-bold tabular-nums">
                {matchState.player.score.toLocaleString()}
              </div>
              <div className="mt-2 font-mono text-[10px] text-obsidian-muted">
                PPS / LINES
              </div>
              <div className="font-mono text-sm tabular-nums text-cyan-300">
                {formatPps(matchState.player.pps)} · {matchState.player.lines}
              </div>
            </div>
          </div>

          <div className="flex items-stretch gap-1.5">
            <div className="flex w-2 flex-col justify-end overflow-hidden rounded-full border border-obsidian-border bg-obsidian-well">
              <div
                className="w-full bg-rose-500 transition-all duration-100"
                style={{ height: `${Math.round(pGarbageRatio * 100)}%` }}
              />
            </div>
            <div className="overflow-hidden rounded-xl border border-obsidian-border bg-obsidian-well shadow-2xl">
              <canvas ref={playerCanvasRef} className="block" />
            </div>
          </div>
        </div>

        {/* Center VS Badge */}
        <div className="flex flex-col items-center gap-2">
          <div className="flex h-11 w-11 items-center justify-center rounded-full border border-obsidian-border bg-obsidian-panel text-cyan-400">
            <Swords className="h-5 w-5" />
          </div>
          <span className="font-mono text-[10px] tracking-widest text-obsidian-muted">
            VS AI
          </span>
        </div>

        {/* AI Bot Side */}
        <div className="flex items-stretch gap-3">
          <div className="flex items-stretch gap-1.5">
            <div className="overflow-hidden rounded-xl border border-obsidian-border bg-obsidian-well shadow-2xl">
              <canvas ref={botCanvasRef} className="block" />
            </div>
            <div className="flex w-2 flex-col justify-end overflow-hidden rounded-full border border-obsidian-border bg-obsidian-well">
              <div
                className="w-full bg-amber-400 transition-all duration-100"
                style={{ height: `${Math.round(bGarbageRatio * 100)}%` }}
              />
            </div>
          </div>

          <div className="flex w-32 flex-col justify-between gap-2">
            <div className="rounded-xl border border-obsidian-border bg-obsidian-panel p-2.5">
              <div className="mb-1 font-mono text-[10px] text-obsidian-muted">
                BOT NEXT
              </div>
              <div className="flex flex-col gap-1 rounded-lg border border-obsidian-border bg-obsidian-well p-1.5">
                {matchState.bot.nextQueue.slice(0, 3).map((p, idx) => (
                  <div key={`${p}-${idx}`} className="flex h-8 items-center justify-center">
                    <PieceMiniCanvas piece={p} className="h-8 w-20" />
                  </div>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-obsidian-border bg-obsidian-panel p-3">
              <div className="flex items-center gap-1 font-mono text-[10px] text-purple-300">
                <Bot className="h-3 w-3" />
                <span>{difficulty}</span>
              </div>
              <div className="mt-2 font-mono text-[10px] text-obsidian-muted">
                SCORE
              </div>
              <div className="font-mono text-base font-bold tabular-nums">
                {matchState.bot.score.toLocaleString()}
              </div>
              <div className="mt-2 font-mono text-[10px] text-obsidian-muted">
                PPS / LINES
              </div>
              <div className="font-mono text-sm tabular-nums text-purple-300">
                {formatPps(matchState.bot.pps)} · {matchState.bot.lines}
              </div>
            </div>
          </div>
        </div>

        {/* Winner Overlay */}
        {matchState.winner && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-obsidian-backdrop/80 backdrop-blur-sm">
            <div className="rounded-xl border border-obsidian-border bg-obsidian-panel px-8 py-6 text-center shadow-2xl">
              <div className="font-mono text-xs uppercase tracking-[0.2em] text-obsidian-muted">
                VS {difficulty}
              </div>
              <h2
                className={`mt-1 font-display text-3xl font-bold ${
                  matchState.winner === 'PLAYER'
                    ? 'text-emerald-400'
                    : 'text-rose-400'
                }`}
              >
                {matchState.winner === 'PLAYER' ? 'VICTORY' : 'DEFEAT'}
              </h2>
              <p className="mt-2 font-mono text-xs tabular-nums text-obsidian-muted">
                You {formatPps(matchState.player.pps)} PPS vs Bot{' '}
                {formatPps(matchState.bot.pps)} PPS
              </p>
              <button
                type="button"
                onClick={() => controllerRef.current?.restart()}
                className="mt-5 inline-flex items-center gap-2 rounded-lg bg-cyan-500 px-5 py-2.5 font-display text-sm font-semibold text-obsidian-backdrop hover:bg-cyan-400"
              >
                <RotateCcw className="h-4 w-4" />
                Rematch (R)
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
