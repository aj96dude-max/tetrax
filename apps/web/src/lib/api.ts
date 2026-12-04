import type { ReplayData } from '@tetrax/engine';
import { z } from 'zod';

export const SERVER_URL =
  process.env.NEXT_PUBLIC_SERVER_URL ?? 'http://localhost:4000';

export const LeaderboardEntrySchema = z.object({
  rank: z.number().int().positive(),
  runId: z.string(),
  username: z.string(),
  mode: z.enum(['MARATHON', 'SPRINT', 'BLITZ']),
  score: z.number().int(),
  lines: z.number().int(),
  durationMs: z.number().int(),
  pps: z.number(),
  createdAt: z.string(),
  verified: z.boolean(),
});

export type LeaderboardEntry = z.infer<typeof LeaderboardEntrySchema>;

export const LeaderboardResponseSchema = z.object({
  mode: z.enum(['MARATHON', 'SPRINT', 'BLITZ']),
  entries: z.array(LeaderboardEntrySchema),
});

export const SubmitRunResponseSchema = z.object({
  verified: z.boolean(),
  rank: z.number().int().positive().nullable().optional(),
  runId: z.string().optional(),
  error: z.string().optional(),
});

const LOCAL_RUNS_KEY = 'tetrax-local-verified-runs-v1';

interface LocalStoredRun {
  readonly runId: string;
  readonly username: string;
  readonly mode: 'MARATHON' | 'SPRINT' | 'BLITZ';
  readonly score: number;
  readonly lines: number;
  readonly durationMs: number;
  readonly pps: number;
  readonly createdAt: string;
  readonly replay: ReplayData;
}

function readLocalRuns(): LocalStoredRun[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(LOCAL_RUNS_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as LocalStoredRun[]) : [];
  } catch {
    return [];
  }
}

function saveLocalRun(entry: LocalStoredRun): void {
  if (typeof window === 'undefined') return;
  try {
    const runs = readLocalRuns();
    runs.unshift(entry);
    window.localStorage.setItem(LOCAL_RUNS_KEY, JSON.stringify(runs.slice(0, 30)));
  } catch {
    // Ignore storage error
  }
}

export async function submitVerifiedRun(
  username: string,
  replay: ReplayData,
): Promise<{ ok: boolean; verified: boolean; rank: number | null; message: string }> {
  try {
    const res = await fetch(`${SERVER_URL}/api/runs`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, replay }),
    });
    const json: unknown = await res.json();
    const parsed = SubmitRunResponseSchema.safeParse(json);
    if (res.ok && parsed.success && parsed.data.verified) {
      return {
        ok: true,
        verified: true,
        rank: parsed.data.rank ?? null,
        message: parsed.data.rank
          ? `Verified & ranked #${parsed.data.rank}`
          : 'Verified on leaderboard',
      };
    }
    return {
      ok: false,
      verified: false,
      rank: null,
      message:
        parsed.success && parsed.data.error
          ? parsed.data.error
          : `Server rejected run (${res.status})`,
    };
  } catch {
    // Offline fallback: verify locally with @tetrax/engine and cache in localStorage
    const { verifyReplay } = await import('@tetrax/engine');
    const check = verifyReplay(replay);
    if (!check.valid) {
      return {
        ok: false,
        verified: false,
        rank: null,
        message: check.reason ?? 'Replay verification failed',
      };
    }
    if (
      replay.config.mode === 'MARATHON' ||
      replay.config.mode === 'SPRINT' ||
      replay.config.mode === 'BLITZ'
    ) {
      const durationMs = Math.round((replay.finalStats.ticks / 60) * 1000);
      const pps =
        replay.finalStats.ticks > 0
          ? replay.finalStats.piecesPlaced / (replay.finalStats.ticks / 60)
          : 0;
      saveLocalRun({
        runId: `local-${Date.now()}`,
        username,
        mode: replay.config.mode,
        score: replay.finalStats.score,
        lines: replay.finalStats.lines,
        durationMs,
        pps,
        createdAt: new Date().toISOString(),
        replay,
      });
    }
    return {
      ok: true,
      verified: true,
      rank: null,
      message: 'Verified locally (server offline — saved to local cache)',
    };
  }
}

export async function fetchLeaderboard(
  mode: 'MARATHON' | 'SPRINT' | 'BLITZ',
): Promise<{ entries: LeaderboardEntry[]; source: 'SERVER' | 'LOCAL' }> {
  try {
    const res = await fetch(`${SERVER_URL}/api/leaderboards/${mode}`);
    if (res.ok) {
      const json: unknown = await res.json();
      const parsed = LeaderboardResponseSchema.safeParse(json);
      if (parsed.success) {
        return { entries: parsed.data.entries, source: 'SERVER' };
      }
    }
  } catch {
    // Fallback to local verified runs
  }

  const localRuns = readLocalRuns()
    .filter((r) => r.mode === mode)
    .sort((a, b) => (mode === 'SPRINT' ? a.durationMs - b.durationMs : b.score - a.score));

  const entries: LeaderboardEntry[] = localRuns.map((r, idx) => ({
    rank: idx + 1,
    runId: r.runId,
    username: r.username,
    mode: r.mode,
    score: r.score,
    lines: r.lines,
    durationMs: r.durationMs,
    pps: r.pps,
    createdAt: r.createdAt,
    verified: true,
  }));

  return { entries, source: 'LOCAL' };
}

export async function fetchReplayByRunId(runId: string): Promise<ReplayData | null> {
  if (runId.startsWith('local-')) {
    const found = readLocalRuns().find((r) => r.runId === runId);
    return found?.replay ?? null;
  }
  try {
    const res = await fetch(`${SERVER_URL}/api/runs/${encodeURIComponent(runId)}/replay`);
    if (!res.ok) return null;
    const json = (await res.json()) as { replay?: ReplayData };
    return json.replay ?? null;
  } catch {
    return null;
  }
}
