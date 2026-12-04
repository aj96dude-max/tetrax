'use client';

import { Play, RefreshCw, ShieldCheck, Trophy } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import {
  fetchLeaderboard,
  fetchReplayByRunId,
  type LeaderboardEntry,
} from '@/lib/api';
import { formatClockMs, formatPps } from '@/lib/formatters';
import { useHudStore } from '@/store/hudStore';

type LbMode = 'SPRINT' | 'BLITZ' | 'MARATHON';

const MODES: readonly { readonly id: LbMode; readonly label: string }[] = [
  { id: 'SPRINT', label: '40L SPRINT' },
  { id: 'BLITZ', label: '2M BLITZ' },
  { id: 'MARATHON', label: 'MARATHON' },
];

export function LeaderboardPanel() {
  const [mode, setMode] = useState<LbMode>('SPRINT');
  const [entries, setEntries] = useState<LeaderboardEntry[]>([]);
  const [source, setSource] = useState<'SERVER' | 'LOCAL'>('SERVER');
  const [loading, setLoading] = useState(true);
  const openReplayInTheater = useHudStore((s) => s.openReplayInTheater);

  const load = useCallback(async (targetMode: LbMode): Promise<void> => {
    setLoading(true);
    const res = await fetchLeaderboard(targetMode);
    setEntries(res.entries);
    setSource(res.source);
    setLoading(false);
  }, []);

  useEffect(() => {
    void load(mode);
  }, [mode, load]);

  const handleWatch = async (runId: string): Promise<void> => {
    const replay = await fetchReplayByRunId(runId);
    if (replay) {
      openReplayInTheater(replay);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-4 px-4 py-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Trophy className="h-5 w-5 text-amber-400" />
          <h1 className="font-display text-xl font-bold tracking-tight">
            VERIFIED LEADERBOARDS
          </h1>
          <span className="rounded border border-obsidian-border bg-obsidian-panel px-2 py-0.5 font-mono text-[10px] text-obsidian-muted">
            {source === 'SERVER' ? 'REDIS ZSET' : 'LOCAL VERIFIED CACHE'}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center rounded-lg border border-obsidian-border bg-obsidian-panel p-1">
            {MODES.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMode(m.id)}
                className={`rounded-md px-3 py-1.5 font-display text-xs font-semibold transition ${
                  mode === m.id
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
            onClick={() => void load(mode)}
            className="rounded-lg border border-obsidian-border bg-obsidian-panel p-2 text-obsidian-muted hover:text-obsidian-text"
            title="Refresh"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-obsidian-border bg-obsidian-panel">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-obsidian-border bg-obsidian-well font-mono text-[11px] uppercase tracking-wider text-obsidian-muted">
            <tr>
              <th className="px-4 py-3">Rank</th>
              <th className="px-4 py-3">Player</th>
              <th className="px-4 py-3 text-right">
                {mode === 'SPRINT' ? 'Time' : 'Score'}
              </th>
              <th className="px-4 py-3 text-right">PPS</th>
              <th className="px-4 py-3 text-right">Lines</th>
              <th className="px-4 py-3 text-center">Integrity</th>
              <th className="px-4 py-3 text-right">Replay</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-obsidian-border/70">
            {entries.map((row) => (
              <tr
                key={row.runId}
                className="transition hover:bg-obsidian-well/60"
              >
                <td className="px-4 py-3 font-mono font-bold tabular-nums text-cyan-400">
                  #{row.rank}
                </td>
                <td className="px-4 py-3 font-medium text-obsidian-text">
                  {row.username}
                </td>
                <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                  {mode === 'SPRINT'
                    ? formatClockMs(row.durationMs)
                    : row.score.toLocaleString()}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-cyan-300">
                  {formatPps(row.pps)}
                </td>
                <td className="px-4 py-3 text-right font-mono tabular-nums text-obsidian-muted">
                  {row.lines}
                </td>
                <td className="px-4 py-3 text-center">
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] text-emerald-400">
                    <ShieldCheck className="h-3 w-3" />
                    VERIFIED
                  </span>
                </td>
                <td className="px-4 py-3 text-right">
                  <button
                    type="button"
                    onClick={() => void handleWatch(row.runId)}
                    className="inline-flex items-center gap-1 rounded-md border border-obsidian-border bg-obsidian-well px-2.5 py-1 font-mono text-xs text-obsidian-text hover:border-cyan-500/40"
                  >
                    <Play className="h-3 w-3 text-cyan-400" />
                    WATCH
                  </button>
                </td>
              </tr>
            ))}
            {!loading && entries.length === 0 && (
              <tr>
                <td
                  colSpan={7}
                  className="px-4 py-10 text-center font-mono text-xs text-obsidian-muted"
                >
                  No verified runs recorded yet for {mode}. Complete a run and submit!
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
