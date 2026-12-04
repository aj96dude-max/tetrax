'use client';

import {
  BotController,
  GameEngine,
  ReplayPlayer,
  ReplayRecorder,
  verifyReplay,
  type ReplayData,
  type TelemetryState,
} from '@tetrax/engine';
import {
  Pause,
  Play,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { PieceMiniCanvas } from '@/components/PieceMiniCanvas';
import { formatClockMs, formatPps } from '@/lib/formatters';
import { BoardCanvasRenderer } from '@/renderer/BoardCanvasRenderer';
import { INITIAL_TELEMETRY, useHudStore } from '@/store/hudStore';
import { useSettingsStore } from '@/store/settingsStore';

function createDemoReplay(): ReplayData {
  const config = {
    mode: 'SPRINT' as const,
    seed: 202604,
    startLevel: 1,
    allow180: true,
  };
  const engine = new GameEngine(config);
  const recorder = new ReplayRecorder(config);
  const bot = new BotController('GRANDMASTER');

  for (let i = 0; i < 4200; i++) {
    if (engine.getStatus() !== 'PLAYING') break;
    const actions = bot.nextTickActions(engine.getSnapshot());
    const targetTick = engine.getTick() + 1;
    if (actions.length > 0) {
      recorder.recordActions(targetTick, actions);
    }
    engine.stepTick(actions);
  }
  return recorder.export(engine);
}

const SPEEDS: readonly (0.5 | 1 | 2)[] = [0.5, 1, 2];

export function ReplayTheater() {
  const activeReplay = useHudStore((s) => s.activeReplay);
  const openReplayInTheater = useHudStore((s) => s.openReplayInTheater);

  const replay = useMemo(
    () => activeReplay ?? createDemoReplay(),
    [activeReplay],
  );
  const verification = useMemo(() => verifyReplay(replay), [replay]);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const playerRef = useRef<ReplayPlayer | null>(null);
  const rendererRef = useRef<BoardCanvasRenderer | null>(null);

  const [playing, setPlaying] = useState(true);
  const [speed, setSpeed] = useState<0.5 | 1 | 2>(1);
  const [telemetry, setTelemetry] = useState<TelemetryState>(INITIAL_TELEMETRY);
  const [importText, setImportText] = useState('');
  const [importError, setImportError] = useState<string | null>(null);

  const playingRef = useRef(playing);
  const speedRef = useRef(speed);
  playingRef.current = playing;
  speedRef.current = speed;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const renderer = new BoardCanvasRenderer(canvas);
    renderer.resize(290, 580, window.devicePixelRatio || 1);
    rendererRef.current = renderer;

    const player = new ReplayPlayer(replay);
    playerRef.current = player;
    setTelemetry(player.getEngine().getTelemetry());

    let rafId = 0;
    let last = performance.now();
    let hudAcc = 0;

    const loop = (now: number): void => {
      const dt = Math.min(50, Math.max(0, now - last));
      last = now;

      const curSettings = useSettingsStore.getState();

      if (playingRef.current && !player.isFinished()) {
        const steps = player.updateByDeltaMs(dt, speedRef.current);
        if (steps > 0) {
          const events = player.getEngine().drainEvents();
          for (const ev of events) {
            if (ev.type === 'LINES_CLEARED') {
              renderer.emitLineClear(
                ev.rows,
                curSettings.colorblindMode,
                curSettings.particles,
              );
            } else if (ev.type === 'HARD_DROP') {
              renderer.emitHardDropTrail(
                ev.cells,
                ev.piece,
                curSettings.colorblindMode,
              );
            }
          }
          if (player.isFinished()) {
            setPlaying(false);
            setTelemetry(player.getEngine().getTelemetry());
          }
        }
      }

      renderer.stepEffects(dt);
      const engine = player.getEngine();
      renderer.render({
        board: engine.getBoard(),
        activePiece: engine.getActivePiece(),
        ghostY: engine.getGhostPieceY(),
        colorblindMode: curSettings.colorblindMode,
        boardNudgeEnabled: false,
        particlesEnabled: curSettings.particles,
      });

      hudAcc += dt;
      if (hudAcc >= 66) {
        hudAcc = 0;
        setTelemetry(engine.getTelemetry());
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [replay]);

  const handleSeek = (tick: number): void => {
    const player = playerRef.current;
    if (!player) return;
    player.seekToTick(tick);
    rendererRef.current?.clearEffects();
    setTelemetry(player.getEngine().getTelemetry());
  };

  const handleRestart = (): void => {
    const player = playerRef.current;
    if (!player) return;
    player.reset();
    rendererRef.current?.clearEffects();
    setTelemetry(player.getEngine().getTelemetry());
    setPlaying(true);
  };

  const handleImportJson = (): void => {
    try {
      const parsed = JSON.parse(importText) as ReplayData;
      const res = verifyReplay(parsed);
      if (!res.valid) {
        setImportError(res.reason ?? 'Invalid replay signature');
        return;
      }
      setImportError(null);
      openReplayInTheater(parsed);
      setImportText('');
    } catch {
      setImportError('Invalid JSON format');
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-4 px-4 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <h1 className="font-display text-xl font-bold tracking-tight">
            REPLAY THEATER
          </h1>
          <span
            className={`inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 font-mono text-xs ${
              verification.valid
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-400'
            }`}
          >
            {verification.valid ? (
              <ShieldCheck className="h-3.5 w-3.5" />
            ) : (
              <ShieldAlert className="h-3.5 w-3.5" />
            )}
            {verification.valid
              ? 'HASH VERIFIED'
              : verification.reason ?? 'INVALID'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setPlaying((p) => !p)}
            className="flex items-center gap-1.5 rounded-lg bg-cyan-500 px-3 py-1.5 font-mono text-xs font-semibold text-obsidian-backdrop hover:bg-cyan-400"
          >
            {playing ? (
              <>
                <Pause className="h-3.5 w-3.5" /> PAUSE
              </>
            ) : (
              <>
                <Play className="h-3.5 w-3.5" /> PLAY
              </>
            )}
          </button>

          <button
            type="button"
            onClick={handleRestart}
            className="rounded-lg border border-obsidian-border bg-obsidian-panel p-2 text-obsidian-muted hover:text-obsidian-text"
            title="Restart Replay"
          >
            <RotateCcw className="h-4 w-4" />
          </button>

          <div className="flex items-center rounded-lg border border-obsidian-border bg-obsidian-panel p-1">
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSpeed(s)}
                className={`rounded px-2.5 py-1 font-mono text-xs ${
                  speed === s
                    ? 'bg-cyan-500/20 text-cyan-300'
                    : 'text-obsidian-muted hover:text-obsidian-text'
                }`}
              >
                {s}x
              </button>
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-start justify-center gap-6">
        <div className="flex items-stretch gap-3">
          <div className="flex w-36 flex-col gap-3">
            <div className="rounded-xl border border-obsidian-border bg-obsidian-panel p-3">
              <div className="mb-1 font-mono text-[10px] text-obsidian-muted">
                HOLD
              </div>
              <div className="flex h-12 items-center justify-center rounded-lg border border-obsidian-border bg-obsidian-well">
                <PieceMiniCanvas piece={telemetry.holdPiece} className="h-10 w-20" />
              </div>
            </div>
            <div className="rounded-xl border border-obsidian-border bg-obsidian-panel p-3 font-mono">
              <div className="text-[10px] text-obsidian-muted">TIME</div>
              <div className="text-base font-bold tabular-nums">
                {formatClockMs(telemetry.elapsedMs)}
              </div>
              <div className="mt-2 text-[10px] text-obsidian-muted">SCORE</div>
              <div className="text-base font-bold tabular-nums">
                {telemetry.score.toLocaleString()}
              </div>
              <div className="mt-2 text-[10px] text-obsidian-muted">PPS · LINES</div>
              <div className="text-sm tabular-nums text-cyan-400">
                {formatPps(telemetry.pps)} · {telemetry.lines}
              </div>
            </div>
          </div>

          <div className="overflow-hidden rounded-xl border border-obsidian-border bg-obsidian-well shadow-2xl">
            <canvas ref={canvasRef} className="block" />
          </div>

          <div className="flex w-36 flex-col gap-3">
            <div className="rounded-xl border border-obsidian-border bg-obsidian-panel p-3">
              <div className="mb-1 font-mono text-[10px] text-obsidian-muted">
                NEXT
              </div>
              <div className="flex flex-col gap-1 rounded-lg border border-obsidian-border bg-obsidian-well p-1.5">
                {telemetry.nextQueue.slice(0, 5).map((p, idx) => (
                  <div key={`${p}-${idx}`} className="flex h-9 items-center justify-center">
                    <PieceMiniCanvas piece={p} className="h-8 w-20" />
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Scrubber & JSON Loader */}
        <div className="flex w-full max-w-xs flex-col gap-4 rounded-xl border border-obsidian-border bg-obsidian-panel p-4">
          <div>
            <div className="mb-1 flex justify-between font-mono text-xs">
              <span>TICK SCRUBBER</span>
              <span className="tabular-nums text-cyan-400">
                {telemetry.tick} / {replay.finalStats.ticks}
              </span>
            </div>
            <input
              type="range"
              min={0}
              max={replay.finalStats.ticks}
              value={telemetry.tick}
              onChange={(e) => handleSeek(Number(e.target.value))}
              className="w-full accent-cyan-400"
            />
          </div>

          <div className="h-px bg-obsidian-border" />

          <div>
            <label className="mb-1.5 block font-mono text-[11px] uppercase tracking-wider text-obsidian-muted">
              Import Replay JSON
            </label>
            <textarea
              rows={4}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder='{"version":1,...}'
              className="w-full rounded-lg border border-obsidian-border bg-obsidian-well p-2 font-mono text-xs text-obsidian-text focus:border-cyan-500 focus:outline-none"
            />
            {importError && (
              <p className="mt-1 font-mono text-[11px] text-rose-400">
                {importError}
              </p>
            )}
            <button
              type="button"
              onClick={handleImportJson}
              className="mt-2 w-full rounded-lg border border-obsidian-border bg-obsidian-well py-2 font-mono text-xs text-obsidian-text hover:border-cyan-500/40"
            >
              Verify &amp; Load Replay
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
