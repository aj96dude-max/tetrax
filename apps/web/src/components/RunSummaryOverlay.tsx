'use client';

import {
  BLITZ_DURATION_TICKS,
  SPRINT_TARGET_LINES,
  TICK_DURATION_MS,
  type ReplayData,
  type TelemetryState,
} from '@tetrax/engine';
import { Play, RotateCcw, ShieldCheck, Trophy } from 'lucide-react';
import { useState } from 'react';
import { submitVerifiedRun } from '@/lib/api';
import { formatClockMs, formatPps } from '@/lib/formatters';
import { useHudStore } from '@/store/hudStore';
import { useSettingsStore } from '@/store/settingsStore';

interface RunSummaryOverlayProps {
  readonly telemetry: TelemetryState;
  readonly replay: ReplayData;
  readonly onRestart: () => void;
}

export function RunSummaryOverlay({
  telemetry,
  replay,
  onRestart,
}: RunSummaryOverlayProps) {
  const username = useSettingsStore((s) => s.username);
  const openReplayInTheater = useHudStore((s) => s.openReplayInTheater);
  const [submitting, setSubmitting] = useState(false);
  const [submitStatus, setSubmitStatus] = useState<string | null>(null);

  const isVictory = telemetry.status === 'COMPLETED';
  const canSubmit =
    telemetry.mode === 'MARATHON' ||
    telemetry.mode === 'BLITZ' ||
    (telemetry.mode === 'SPRINT' &&
      telemetry.status === 'COMPLETED' &&
      telemetry.lines >= SPRINT_TARGET_LINES);

  const displayTimeMs =
    telemetry.mode === 'BLITZ'
      ? Math.max(0, BLITZ_DURATION_TICKS * TICK_DURATION_MS - telemetry.elapsedMs)
      : telemetry.elapsedMs;

  const handleSubmit = async (): Promise<void> => {
    setSubmitting(true);
    const res = await submitVerifiedRun(username, replay);
    setSubmitStatus(res.message);
    setSubmitting(false);
  };

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-obsidian-backdrop/80 backdrop-blur-sm">
      <div className="w-full max-w-sm rounded-xl border border-obsidian-border bg-obsidian-panel p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.2em] text-obsidian-muted">
              {telemetry.mode}
            </p>
            <h2 className="font-display text-2xl font-bold tracking-tight text-obsidian-text">
              {isVictory ? 'RUN COMPLETE' : 'TOP OUT'}
            </h2>
          </div>
          <span
            className={`rounded-md border px-2.5 py-1 font-mono text-xs font-semibold ${
              isVictory
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
                : 'border-rose-500/40 bg-rose-500/10 text-rose-400'
            }`}
          >
            {telemetry.status}
          </span>
        </div>

        <div className="mb-5 grid grid-cols-2 gap-3">
          <div className="rounded-lg border border-obsidian-border bg-obsidian-well p-3">
            <div className="text-[11px] uppercase tracking-wider text-obsidian-muted">
              {telemetry.mode === 'SPRINT' ? 'Final Time' : 'Score'}
            </div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-obsidian-text">
              {telemetry.mode === 'SPRINT'
                ? formatClockMs(telemetry.elapsedMs)
                : telemetry.score.toLocaleString()}
            </div>
          </div>

          <div className="rounded-lg border border-obsidian-border bg-obsidian-well p-3">
            <div className="text-[11px] uppercase tracking-wider text-obsidian-muted">
              PPS
            </div>
            <div className="mt-1 font-mono text-xl font-bold tabular-nums text-cyan-400">
              {formatPps(telemetry.pps)}
            </div>
          </div>

          <div className="rounded-lg border border-obsidian-border bg-obsidian-well p-3">
            <div className="text-[11px] uppercase tracking-wider text-obsidian-muted">
              Lines
            </div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-obsidian-text">
              {telemetry.lines}
            </div>
          </div>

          <div className="rounded-lg border border-obsidian-border bg-obsidian-well p-3">
            <div className="text-[11px] uppercase tracking-wider text-obsidian-muted">
              {telemetry.mode === 'BLITZ' ? 'Time Left' : 'Elapsed'}
            </div>
            <div className="mt-1 font-mono text-lg font-semibold tabular-nums text-obsidian-text">
              {formatClockMs(displayTimeMs)}
            </div>
          </div>
        </div>

        {submitStatus && (
          <div className="mb-4 flex items-center gap-2 rounded-lg border border-cyan-500/30 bg-cyan-500/10 px-3 py-2 text-xs text-cyan-300">
            <ShieldCheck className="h-4 w-4 shrink-0" />
            <span>{submitStatus}</span>
          </div>
        )}

        <div className="flex flex-col gap-2">
          <button
            type="button"
            onClick={onRestart}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-cyan-500 px-4 py-2.5 font-display text-sm font-semibold text-obsidian-backdrop transition hover:bg-cyan-400"
          >
            <RotateCcw className="h-4 w-4" />
            Play Again (R)
          </button>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => openReplayInTheater(replay)}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-obsidian-border bg-obsidian-well px-3 py-2 text-xs font-medium text-obsidian-text transition hover:border-cyan-500/40"
            >
              <Play className="h-3.5 w-3.5" />
              Watch Replay
            </button>

            <button
              type="button"
              disabled={!canSubmit || submitting}
              onClick={() => void handleSubmit()}
              className="flex items-center justify-center gap-1.5 rounded-lg border border-obsidian-border bg-obsidian-well px-3 py-2 text-xs font-medium text-obsidian-text transition hover:border-amber-400/50 disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Trophy className="h-3.5 w-3.5 text-amber-400" />
              {submitting ? 'Verifying...' : 'Submit Run'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
