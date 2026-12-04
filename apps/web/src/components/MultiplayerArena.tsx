'use client';

import {
  GameEngine,
  InputController,
  TICK_DURATION_MS,
  VISIBLE_HEIGHT,
  type ActivePiece,
  type CellValue,
  type InputAction,
  type PieceType,
  type RotationState,
  type TelemetryState,
} from '@tetrax/engine';
import { Copy, Globe, KeyRound, Swords, Users } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { sharedSynth } from '@/audio/ProceduralSynth';
import { PieceMiniCanvas } from '@/components/PieceMiniCanvas';
import { attachGameplayKeyboard } from '@/controllers/KeyboardBindings';
import { SERVER_URL } from '@/lib/api';
import { formatPps } from '@/lib/formatters';
import { BoardCanvasRenderer } from '@/renderer/BoardCanvasRenderer';
import { INITIAL_TELEMETRY, useHudStore } from '@/store/hudStore';
import { useSettingsStore } from '@/store/settingsStore';

interface OpponentSnapshotDto {
  readonly board: readonly (readonly CellValue[])[];
  readonly activePiece: {
    readonly type: PieceType;
    readonly x: number;
    readonly y: number;
    readonly rotation: RotationState;
  } | null;
  readonly ghostY: number | null;
  readonly holdPiece: PieceType | null;
  readonly score: number;
  readonly lines: number;
  readonly pps: number;
  readonly pendingGarbage: number;
}

interface MatchFoundPayload {
  readonly matchId: string;
  readonly seed: number;
  readonly self: { readonly username: string; readonly elo: number };
  readonly opponent: { readonly username: string; readonly elo: number };
}

interface MatchEndedPayload {
  readonly matchId: string;
  readonly winnerUsername: string;
  readonly reason: 'TOP_OUT' | 'DISCONNECT';
  readonly selfEloOld: number;
  readonly selfEloNew: number;
  readonly opponentEloOld: number;
  readonly opponentEloNew: number;
}

type LobbyPhase = 'IDLE' | 'QUEUING' | 'ROOM_WAITING' | 'PLAYING' | 'ENDED';

export function MultiplayerArena() {
  const settings = useSettingsStore();

  const [phase, setPhase] = useState<LobbyPhase>('IDLE');
  const [connected, setConnected] = useState(false);
  const [selfElo, setSelfElo] = useState(1200);
  const [roomCode, setRoomCode] = useState<string | null>(null);
  const [joinCode, setJoinCode] = useState('');
  const [statusError, setStatusError] = useState<string | null>(null);
  const [matchInfo, setMatchInfo] = useState<MatchFoundPayload | null>(null);
  const [matchEnd, setMatchEnd] = useState<MatchEndedPayload | null>(null);

  const [selfTelemetry, setSelfTelemetry] =
    useState<TelemetryState>(INITIAL_TELEMETRY);
  const [oppTelemetry, setOppTelemetry] = useState<{
    score: number;
    lines: number;
    pps: number;
    holdPiece: PieceType | null;
    pendingGarbage: number;
  }>({
    score: 0,
    lines: 0,
    pps: 0,
    holdPiece: null,
    pendingGarbage: 0,
  });

  const socketRef = useRef<Socket | null>(null);
  const selfCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const oppCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const engineRef = useRef<GameEngine | null>(null);
  const oppSnapshotRef = useRef<OpponentSnapshotDto | null>(null);
  const phaseRef = useRef<LobbyPhase>(phase);
  phaseRef.current = phase;

  // Sync profile ELO on mount
  useEffect(() => {
    const socket = io(SERVER_URL, {
      transports: ['websocket', 'polling'],
      autoConnect: true,
    });
    socketRef.current = socket;

    socket.on('connect', () => {
      setConnected(true);
      setStatusError(null);
    });
    socket.on('disconnect', () => {
      setConnected(false);
    });
    socket.on('connect_error', () => {
      setConnected(false);
      setStatusError('Multiplayer server offline — start apps/server on port 4000');
    });
    socket.on('ws:error', (payload: { error?: string }) => {
      setStatusError(payload.error ?? 'WebSocket error');
    });
    socket.on('queue:joined', (payload: { elo: number }) => {
      setSelfElo(payload.elo);
      setPhase('QUEUING');
      setStatusError(null);
    });
    socket.on('queue:left', () => {
      setPhase('IDLE');
    });
    socket.on('room:created', (payload: { code: string; elo: number }) => {
      setRoomCode(payload.code);
      setSelfElo(payload.elo);
      setPhase('ROOM_WAITING');
      setStatusError(null);
    });
    socket.on('match:found', (payload: MatchFoundPayload) => {
      setMatchInfo(payload);
      setMatchEnd(null);
      setSelfElo(payload.self.elo);
      setRoomCode(null);
      oppSnapshotRef.current = null;
      setOppTelemetry({
        score: 0,
        lines: 0,
        pps: 0,
        holdPiece: null,
        pendingGarbage: 0,
      });
      setPhase('PLAYING');
    });
    socket.on(
      'match:opponent_snapshot',
      (payload: { matchId: string; snapshot: OpponentSnapshotDto }) => {
        oppSnapshotRef.current = payload.snapshot;
        setOppTelemetry({
          score: payload.snapshot.score,
          lines: payload.snapshot.lines,
          pps: payload.snapshot.pps,
          holdPiece: payload.snapshot.holdPiece,
          pendingGarbage: payload.snapshot.pendingGarbage,
        });
      },
    );
    socket.on(
      'match:incoming_garbage',
      (payload: { matchId: string; lines: number }) => {
        engineRef.current?.enqueueGarbage(payload.lines);
      },
    );
    socket.on('match:ended', (payload: MatchEndedPayload) => {
      setMatchEnd(payload);
      setSelfElo(payload.selfEloNew);
      setPhase('ENDED');
      sharedSynth.playGameOver(
        payload.winnerUsername === useSettingsStore.getState().username,
      );
    });

    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, []);

  // Run 60Hz local engine + 15Hz snapshot relay while matchInfo is active
  useEffect(() => {
    if (!matchInfo || phaseRef.current === 'IDLE' || phaseRef.current === 'QUEUING' || phaseRef.current === 'ROOM_WAITING') {
      return;
    }

    const sCanvas = selfCanvasRef.current;
    const oCanvas = oppCanvasRef.current;
    if (!sCanvas || !oCanvas) return;

    const selfRenderer = new BoardCanvasRenderer(sCanvas);
    const oppRenderer = new BoardCanvasRenderer(oCanvas);
    const targetH = Math.max(360, Math.min(620, Math.floor(window.innerHeight * 0.66)));
    const targetW = Math.floor(targetH / 2);
    selfRenderer.resize(targetW, targetH, window.devicePixelRatio || 1);
    oppRenderer.resize(targetW, targetH, window.devicePixelRatio || 1);

    const s = useSettingsStore.getState();
    const engine = new GameEngine({
      mode: 'VS',
      seed: matchInfo.seed,
      startLevel: 1,
      allow180: s.allow180,
    });
    engine.setSoftDropFactor(s.sonicDrop ? Infinity : s.sdf);
    engineRef.current = engine;

    const input = new InputController({
      dasMs: s.dasMs,
      arrMs: s.arrMs,
      sdf: s.sonicDrop ? Infinity : s.sdf,
    });

    const detach = attachGameplayKeyboard({
      getInputController: () => input,
      getKeybinds: () => useSettingsStore.getState().keybinds,
      isBlocked: () =>
        phaseRef.current !== 'PLAYING' ||
        useHudStore.getState().settingsOpen ||
        useSettingsStore.getState().isRebinding,
      onRestart: () => {
        // No local restart during online 1v1 matches
      },
      onUnlockAudio: () => sharedSynth.unlock(),
    });

    let rafId = 0;
    let last = performance.now();
    let simAcc = 0;
    let snapAcc = 0;
    let hudAcc = 0;
    let pendingActions: InputAction[] = [];
    let sentTopOut = false;

    const loop = (now: number): void => {
      const dt = Math.min(50, Math.max(0, now - last));
      last = now;

      const curSettings = useSettingsStore.getState();
      const effectiveSdf = curSettings.sonicDrop ? Infinity : curSettings.sdf;
      input.setConfig({
        dasMs: curSettings.dasMs,
        arrMs: curSettings.arrMs,
        sdf: effectiveSdf,
      });
      engine.setSoftDropFactor(effectiveSdf);
      sharedSynth.configure(curSettings.soundEnabled, curSettings.masterVolume);

      if (phaseRef.current === 'PLAYING' && engine.getStatus() === 'PLAYING') {
        const sub = input.update(dt);
        if (sub.length > 0) pendingActions.push(...sub);

        simAcc += dt;
        while (simAcc >= TICK_DURATION_MS && engine.getStatus() === 'PLAYING') {
          simAcc -= TICK_DURATION_MS;
          const act = pendingActions;
          pendingActions = [];
          engine.stepTick(act);

          const events = engine.drainEvents();
          sharedSynth.processEngineEvents(
            events.filter((e) => e.type !== 'GAME_OVER'),
          );
          for (const ev of events) {
            if (ev.type === 'WALL_SLAM' && curSettings.boardNudge) {
              selfRenderer.triggerNudge(ev.direction * 3, 0);
            } else if (ev.type === 'HARD_DROP') {
              selfRenderer.emitHardDropTrail(
                ev.cells,
                ev.piece,
                curSettings.colorblindMode,
              );
              if (curSettings.boardNudge) selfRenderer.triggerNudge(0, 3);
            } else if (ev.type === 'LINES_CLEARED') {
              selfRenderer.emitLineClear(
                ev.rows,
                curSettings.colorblindMode,
                curSettings.particles,
              );
            } else if (ev.type === 'ATTACK_SENT') {
              socketRef.current?.emit('match:attack', {
                matchId: matchInfo.matchId,
                lines: ev.lines,
              });
            }
          }
        }

        if (engine.getStatus() === 'TOP_OUT' && !sentTopOut) {
          sentTopOut = true;
          socketRef.current?.emit('match:topout', { matchId: matchInfo.matchId });
        }

        // 15Hz (66.7ms) throttled board snapshot relay
        snapAcc += dt;
        if (snapAcc >= 66.7) {
          snapAcc = 0;
          const t = engine.getTelemetry();
          const ap = engine.getActivePiece();
          socketRef.current?.emit('match:snapshot', {
            matchId: matchInfo.matchId,
            snapshot: {
              board: engine.getBoard().slice(0, VISIBLE_HEIGHT),
              activePiece: ap
                ? {
                    type: ap.type,
                    x: ap.x,
                    y: ap.y,
                    rotation: ap.rotation,
                  }
                : null,
              ghostY: engine.getGhostPieceY(),
              holdPiece: t.holdPiece,
              score: t.score,
              lines: t.lines,
              pps: t.pps,
              pendingGarbage: t.pendingGarbageTotal,
            },
          });
        }
      }

      selfRenderer.stepEffects(dt);
      selfRenderer.render({
        board: engine.getBoard(),
        activePiece: engine.getActivePiece(),
        ghostY: engine.getGhostPieceY(),
        colorblindMode: curSettings.colorblindMode,
        boardNudgeEnabled: curSettings.boardNudge,
        particlesEnabled: curSettings.particles,
      });

      const opp = oppSnapshotRef.current;
      const oppActive: ActivePiece | null = opp?.activePiece
        ? {
            ...opp.activePiece,
            lowestY: opp.activePiece.y,
            lockTimerTicks: 0,
            lockResets: 0,
            wasLastMoveRotation: false,
            lastKickIndex: -1,
          }
        : null;
      oppRenderer.render({
        board: opp ? opp.board : [],
        activePiece: oppActive,
        ghostY: opp?.ghostY ?? null,
        colorblindMode: curSettings.colorblindMode,
        boardNudgeEnabled: false,
        particlesEnabled: false,
      });

      hudAcc += dt;
      if (hudAcc >= 66) {
        hudAcc = 0;
        setSelfTelemetry(engine.getTelemetry());
      }

      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      detach();
      engineRef.current = null;
    };
  }, [matchInfo]);

  const handleJoinQueue = (): void => {
    setStatusError(null);
    socketRef.current?.emit('queue:join', { username: settings.username });
  };

  const handleLeaveQueue = (): void => {
    socketRef.current?.emit('queue:leave');
  };

  const handleCreateRoom = (): void => {
    setStatusError(null);
    socketRef.current?.emit('room:create', { username: settings.username });
  };

  const handleJoinRoom = (): void => {
    if (joinCode.trim().length !== 6) {
      setStatusError('Enter a 6-character room code');
      return;
    }
    setStatusError(null);
    socketRef.current?.emit('room:join', {
      username: settings.username,
      code: joinCode.trim().toUpperCase(),
    });
  };

  if (phase === 'PLAYING' || phase === 'ENDED') {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 py-3">
        <div className="relative flex flex-wrap items-center justify-center gap-6">
          {/* Self Side */}
          <div className="flex items-stretch gap-3">
            <div className="flex w-36 flex-col justify-between rounded-xl border border-obsidian-border bg-obsidian-panel p-3">
              <div>
                <div className="font-mono text-xs font-bold text-cyan-400">
                  {matchInfo?.self.username}
                </div>
                <div className="font-mono text-[10px] text-obsidian-muted">
                  ELO {matchInfo?.self.elo}
                </div>
                <div className="mt-3 font-mono text-[10px] text-obsidian-muted">
                  HOLD
                </div>
                <div className="mt-1 flex h-12 items-center justify-center rounded-lg border border-obsidian-border bg-obsidian-well">
                  <PieceMiniCanvas
                    piece={selfTelemetry.holdPiece}
                    dimmed={!selfTelemetry.canHold}
                    className="h-10 w-20"
                  />
                </div>
              </div>
              <div className="font-mono">
                <div className="text-[10px] text-obsidian-muted">SCORE</div>
                <div className="text-base font-bold tabular-nums">
                  {selfTelemetry.score.toLocaleString()}
                </div>
                <div className="mt-2 text-[10px] text-obsidian-muted">
                  PPS · LINES
                </div>
                <div className="text-sm tabular-nums text-cyan-300">
                  {formatPps(selfTelemetry.pps)} · {selfTelemetry.lines}
                </div>
              </div>
            </div>

            <div className="flex items-stretch gap-1.5">
              <div className="flex w-2 flex-col justify-end overflow-hidden rounded-full border border-obsidian-border bg-obsidian-well">
                <div
                  className="w-full bg-rose-500 transition-all duration-100"
                  style={{
                    height: `${Math.min(100, selfTelemetry.pendingGarbageTotal * 5)}%`,
                  }}
                />
              </div>
              <div className="overflow-hidden rounded-xl border border-obsidian-border bg-obsidian-well shadow-2xl">
                <canvas ref={selfCanvasRef} className="block" />
              </div>
            </div>
          </div>

          <div className="flex flex-col items-center gap-1">
            <Swords className="h-6 w-6 text-cyan-400" />
            <span className="font-mono text-[10px] tracking-widest text-obsidian-muted">
              1V1
            </span>
          </div>

          {/* Opponent Side */}
          <div className="flex items-stretch gap-3">
            <div className="flex items-stretch gap-1.5">
              <div className="overflow-hidden rounded-xl border border-obsidian-border bg-obsidian-well shadow-2xl">
                <canvas ref={oppCanvasRef} className="block" />
              </div>
              <div className="flex w-2 flex-col justify-end overflow-hidden rounded-full border border-obsidian-border bg-obsidian-well">
                <div
                  className="w-full bg-amber-400 transition-all duration-100"
                  style={{
                    height: `${Math.min(100, oppTelemetry.pendingGarbage * 5)}%`,
                  }}
                />
              </div>
            </div>

            <div className="flex w-36 flex-col justify-between rounded-xl border border-obsidian-border bg-obsidian-panel p-3">
              <div>
                <div className="font-mono text-xs font-bold text-purple-300">
                  {matchInfo?.opponent.username}
                </div>
                <div className="font-mono text-[10px] text-obsidian-muted">
                  ELO {matchInfo?.opponent.elo}
                </div>
                <div className="mt-3 font-mono text-[10px] text-obsidian-muted">
                  OPP HOLD
                </div>
                <div className="mt-1 flex h-12 items-center justify-center rounded-lg border border-obsidian-border bg-obsidian-well">
                  <PieceMiniCanvas
                    piece={oppTelemetry.holdPiece}
                    className="h-10 w-20"
                  />
                </div>
              </div>
              <div className="font-mono">
                <div className="text-[10px] text-obsidian-muted">SCORE</div>
                <div className="text-base font-bold tabular-nums">
                  {oppTelemetry.score.toLocaleString()}
                </div>
                <div className="mt-2 text-[10px] text-obsidian-muted">
                  PPS · LINES
                </div>
                <div className="text-sm tabular-nums text-purple-300">
                  {formatPps(oppTelemetry.pps)} · {oppTelemetry.lines}
                </div>
              </div>
            </div>
          </div>

          {matchEnd && (
            <div className="absolute inset-0 z-20 flex items-center justify-center bg-obsidian-backdrop/85 backdrop-blur-sm">
              <div className="rounded-xl border border-obsidian-border bg-obsidian-panel px-8 py-6 text-center shadow-2xl">
                <div className="font-mono text-xs uppercase tracking-[0.2em] text-obsidian-muted">
                  {matchEnd.reason === 'DISCONNECT'
                    ? 'OPPONENT DISCONNECTED'
                    : 'MATCH COMPLETE'}
                </div>
                <h2
                  className={`mt-1 font-display text-3xl font-bold ${
                    matchEnd.winnerUsername === matchInfo?.self.username
                      ? 'text-emerald-400'
                      : 'text-rose-400'
                  }`}
                >
                  {matchEnd.winnerUsername === matchInfo?.self.username
                    ? 'VICTORY'
                    : 'DEFEAT'}
                </h2>
                <div className="mt-3 font-mono text-sm tabular-nums text-obsidian-text">
                  ELO {matchEnd.selfEloOld} →{' '}
                  <span className="text-cyan-400">{matchEnd.selfEloNew}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMatchInfo(null);
                    setMatchEnd(null);
                    setPhase('IDLE');
                  }}
                  className="mt-5 rounded-lg bg-cyan-500 px-5 py-2 font-display text-sm font-semibold text-obsidian-backdrop hover:bg-cyan-400"
                >
                  Back to Lobby
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col items-center justify-center gap-6 px-4 py-8">
      <div className="flex w-full items-center justify-between rounded-xl border border-obsidian-border bg-obsidian-panel px-5 py-4">
        <div>
          <div className="font-mono text-[11px] uppercase tracking-wider text-obsidian-muted">
            Ranked Operator
          </div>
          <div className="font-display text-lg font-bold text-obsidian-text">
            {settings.username}{' '}
            <span className="ml-2 font-mono text-sm text-cyan-400">
              {selfElo} ELO
            </span>
          </div>
        </div>
        <span
          className={`flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-xs ${
            connected
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-400'
              : 'border-rose-500/40 bg-rose-500/10 text-rose-400'
          }`}
        >
          <Globe className="h-3.5 w-3.5" />
          {connected ? 'ONLINE' : 'OFFLINE'}
        </span>
      </div>

      {statusError && (
        <div className="w-full rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 font-mono text-xs text-rose-300">
          {statusError}
        </div>
      )}

      <div className="grid w-full grid-cols-1 gap-4 md:grid-cols-2">
        {/* Quickplay Card */}
        <div className="flex flex-col justify-between rounded-xl border border-obsidian-border bg-obsidian-panel p-6">
          <div>
            <div className="flex items-center gap-2 font-display text-base font-bold">
              <Swords className="h-4 w-4 text-cyan-400" />
              <span>RANKED QUICKPLAY</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-obsidian-muted">
              Redis ELO queue matching with synchronized 7-bag PRNG seed and
              real-time garbage combat.
            </p>
          </div>

          {phase === 'QUEUING' ? (
            <button
              type="button"
              onClick={handleLeaveQueue}
              className="mt-6 w-full rounded-lg border border-amber-400/50 bg-amber-500/10 py-2.5 font-mono text-xs font-semibold text-amber-300"
            >
              SEARCHING FOR OPPONENT... (CANCEL)
            </button>
          ) : (
            <button
              type="button"
              disabled={!connected}
              onClick={handleJoinQueue}
              className="mt-6 w-full rounded-lg bg-cyan-500 py-2.5 font-display text-sm font-semibold text-obsidian-backdrop transition hover:bg-cyan-400 disabled:opacity-40"
            >
              Find 1v1 Match
            </button>
          )}
        </div>

        {/* Private Room Card */}
        <div className="flex flex-col justify-between rounded-xl border border-obsidian-border bg-obsidian-panel p-6">
          <div>
            <div className="flex items-center gap-2 font-display text-base font-bold">
              <Users className="h-4 w-4 text-purple-400" />
              <span>PRIVATE ROOM</span>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-obsidian-muted">
              Generate a 6-character invite code or join a friend directly.
            </p>
          </div>

          {phase === 'ROOM_WAITING' && roomCode ? (
            <div className="mt-6 flex items-center justify-between rounded-lg border border-cyan-500/40 bg-obsidian-well px-4 py-2.5">
              <span className="font-mono text-lg font-bold tracking-[0.25em] text-cyan-300">
                {roomCode}
              </span>
              <button
                type="button"
                onClick={() => void navigator.clipboard?.writeText(roomCode)}
                className="flex items-center gap-1 font-mono text-xs text-obsidian-muted hover:text-obsidian-text"
              >
                <Copy className="h-3.5 w-3.5" /> COPY
              </button>
            </div>
          ) : (
            <div className="mt-6 space-y-2.5">
              <button
                type="button"
                disabled={!connected}
                onClick={handleCreateRoom}
                className="w-full rounded-lg border border-obsidian-border bg-obsidian-well py-2 font-mono text-xs font-semibold text-obsidian-text hover:border-cyan-500/40 disabled:opacity-40"
              >
                Create 6-Char Room
              </button>
              <div className="flex gap-2">
                <input
                  type="text"
                  maxLength={6}
                  value={joinCode}
                  onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                  placeholder="CODE"
                  className="w-full rounded-lg border border-obsidian-border bg-obsidian-well px-3 py-2 font-mono text-xs uppercase tracking-widest text-obsidian-text focus:border-cyan-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={!connected}
                  onClick={handleJoinRoom}
                  className="flex shrink-0 items-center gap-1 rounded-lg bg-purple-500 px-4 py-2 font-mono text-xs font-semibold text-white hover:bg-purple-400 disabled:opacity-40"
                >
                  <KeyRound className="h-3.5 w-3.5" />
                  JOIN
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
