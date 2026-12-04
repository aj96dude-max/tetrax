import { randomInt } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { Server, type Socket } from 'socket.io';
import type { TetraxStore } from '../storage/store.js';
import { calculateEloUpdate } from './elo.js';
import {
  MatchAttackPayloadSchema,
  MatchSnapshotPayloadSchema,
  MatchTopOutPayloadSchema,
  QueueJoinPayloadSchema,
  RoomCreatePayloadSchema,
  RoomJoinPayloadSchema,
} from './wsSchemas.js';

interface QueuedPlayerMeta {
  readonly socketId: string;
  readonly username: string;
  readonly elo: number;
}

interface WaitingRoom {
  readonly code: string;
  readonly hostSocketId: string;
  readonly hostUsername: string;
  readonly hostElo: number;
}

interface ActiveMatch {
  readonly id: string;
  readonly roomCode: string | null;
  readonly seed: number;
  readonly playerASocketId: string;
  readonly playerBSocketId: string;
  readonly playerAUsername: string;
  readonly playerBUsername: string;
  readonly playerAElo: number;
  readonly playerBElo: number;
  finished: boolean;
}

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function generateRoomCode(): string {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += ROOM_ALPHABET[randomInt(0, ROOM_ALPHABET.length)]!;
  }
  return code;
}

export function attachMultiplayerServer(
  app: FastifyInstance,
  store: TetraxStore,
  corsOrigin: string | boolean = true,
): Server {
  const io = new Server(app.server, {
    cors: {
      origin: corsOrigin,
      methods: ['GET', 'POST'],
    },
  });

  const queueMeta = new Map<string, QueuedPlayerMeta>();
  const waitingRooms = new Map<string, WaitingRoom>();
  const socketToRoom = new Map<string, string>();
  const activeMatches = new Map<string, ActiveMatch>();
  const socketToMatch = new Map<string, string>();
  const lastSnapshotAt = new Map<string, number>();

  let nextMatchSeq = 1;

  const startMatch = (
    socketA: Socket,
    userA: { username: string; elo: number },
    socketB: Socket,
    userB: { username: string; elo: number },
    roomCode: string | null,
  ): void => {
    const matchId = `match-${Date.now()}-${nextMatchSeq++}`;
    const seed = randomInt(1, 0x7fffffff);

    const match: ActiveMatch = {
      id: matchId,
      roomCode,
      seed,
      playerASocketId: socketA.id,
      playerBSocketId: socketB.id,
      playerAUsername: userA.username,
      playerBUsername: userB.username,
      playerAElo: userA.elo,
      playerBElo: userB.elo,
      finished: false,
    };

    activeMatches.set(matchId, match);
    socketToMatch.set(socketA.id, matchId);
    socketToMatch.set(socketB.id, matchId);

    socketA.emit('match:found', {
      matchId,
      seed,
      self: { username: userA.username, elo: userA.elo },
      opponent: { username: userB.username, elo: userB.elo },
    });
    socketB.emit('match:found', {
      matchId,
      seed,
      self: { username: userB.username, elo: userB.elo },
      opponent: { username: userA.username, elo: userA.elo },
    });
  };

  const finishMatch = async (
    match: ActiveMatch,
    winnerSlot: 'A' | 'B',
    reason: 'TOP_OUT' | 'DISCONNECT',
  ): Promise<void> => {
    if (match.finished) return;
    match.finished = true;

    activeMatches.delete(match.id);
    socketToMatch.delete(match.playerASocketId);
    socketToMatch.delete(match.playerBSocketId);

    const eloRes = calculateEloUpdate(match.playerAElo, match.playerBElo, winnerSlot);
    const winnerUsername =
      winnerSlot === 'A' ? match.playerAUsername : match.playerBUsername;

    await store.recordMultiplayerMatch({
      roomCode: match.roomCode,
      seed: match.seed,
      playerAUsername: match.playerAUsername,
      playerBUsername: match.playerBUsername,
      winnerUsername,
      reason,
      playerAEloOld: match.playerAElo,
      playerAEloNew: eloRes.eloANew,
      playerBEloOld: match.playerBElo,
      playerBEloNew: eloRes.eloBNew,
    });

    const socketA = io.sockets.sockets.get(match.playerASocketId);
    const socketB = io.sockets.sockets.get(match.playerBSocketId);

    if (socketA) {
      socketA.emit('match:ended', {
        matchId: match.id,
        winnerUsername,
        reason,
        selfEloOld: match.playerAElo,
        selfEloNew: eloRes.eloANew,
        opponentEloOld: match.playerBElo,
        opponentEloNew: eloRes.eloBNew,
      });
    }

    if (socketB) {
      socketB.emit('match:ended', {
        matchId: match.id,
        winnerUsername,
        reason,
        selfEloOld: match.playerBElo,
        selfEloNew: eloRes.eloBNew,
        opponentEloOld: match.playerAElo,
        opponentEloNew: eloRes.eloANew,
      });
    }
  };

  const tryPairFromQueue = async (joining: QueuedPlayerMeta): Promise<void> => {
    const entries = await store.getMatchmakingQueueEntries();
    let bestOpponent: QueuedPlayerMeta | null = null;
    let smallestDiff = Infinity;

    for (const entry of entries) {
      if (entry.socketId === joining.socketId) continue;
      const meta = queueMeta.get(entry.socketId);
      const sock = io.sockets.sockets.get(entry.socketId);
      if (!meta || !sock) {
        await store.dequeueMatchmaking(entry.socketId);
        queueMeta.delete(entry.socketId);
        continue;
      }
      const diff = Math.abs(meta.elo - joining.elo);
      if (diff < smallestDiff) {
        smallestDiff = diff;
        bestOpponent = meta;
      }
    }

    const joinSocket = io.sockets.sockets.get(joining.socketId);
    if (!bestOpponent || !joinSocket) return;
    const oppSocket = io.sockets.sockets.get(bestOpponent.socketId);
    if (!oppSocket) return;

    await store.dequeueMatchmaking(joining.socketId);
    await store.dequeueMatchmaking(bestOpponent.socketId);
    queueMeta.delete(joining.socketId);
    queueMeta.delete(bestOpponent.socketId);

    startMatch(
      oppSocket,
      { username: bestOpponent.username, elo: bestOpponent.elo },
      joinSocket,
      { username: joining.username, elo: joining.elo },
      null,
    );
  };

  io.on('connection', (socket) => {
    socket.on('queue:join', async (raw: unknown) => {
      const parsed = QueueJoinPayloadSchema.safeParse(raw);
      if (!parsed.success) {
        socket.emit('ws:error', { error: 'Invalid queue:join payload' });
        return;
      }
      if (socketToMatch.has(socket.id)) return;

      const user = await store.getOrCreateUser(parsed.data.username);
      const meta: QueuedPlayerMeta = {
        socketId: socket.id,
        username: user.username,
        elo: user.elo,
      };
      queueMeta.set(socket.id, meta);
      await store.enqueueMatchmaking(socket.id, user.elo);
      socket.emit('queue:joined', { username: user.username, elo: user.elo });

      await tryPairFromQueue(meta);
    });

    socket.on('queue:leave', async () => {
      queueMeta.delete(socket.id);
      await store.dequeueMatchmaking(socket.id);
      socket.emit('queue:left');
    });

    socket.on('room:create', async (raw: unknown) => {
      const parsed = RoomCreatePayloadSchema.safeParse(raw);
      if (!parsed.success) {
        socket.emit('ws:error', { error: 'Invalid room:create payload' });
        return;
      }
      if (socketToMatch.has(socket.id)) return;

      const oldCode = socketToRoom.get(socket.id);
      if (oldCode) {
        waitingRooms.delete(oldCode);
      }

      const user = await store.getOrCreateUser(parsed.data.username);
      let code = generateRoomCode();
      while (waitingRooms.has(code)) {
        code = generateRoomCode();
      }

      waitingRooms.set(code, {
        code,
        hostSocketId: socket.id,
        hostUsername: user.username,
        hostElo: user.elo,
      });
      socketToRoom.set(socket.id, code);
      socket.emit('room:created', { code, elo: user.elo });
    });

    socket.on('room:join', async (raw: unknown) => {
      const parsed = RoomJoinPayloadSchema.safeParse(raw);
      if (!parsed.success) {
        socket.emit('ws:error', { error: 'Room code must be 6 characters' });
        return;
      }
      const room = waitingRooms.get(parsed.data.code);
      if (!room) {
        socket.emit('ws:error', { error: `Room ${parsed.data.code} not found` });
        return;
      }
      if (room.hostSocketId === socket.id) {
        socket.emit('ws:error', { error: 'Cannot join your own room' });
        return;
      }
      const hostSocket = io.sockets.sockets.get(room.hostSocketId);
      if (!hostSocket) {
        waitingRooms.delete(room.code);
        socket.emit('ws:error', { error: 'Room host disconnected' });
        return;
      }

      waitingRooms.delete(room.code);
      socketToRoom.delete(room.hostSocketId);

      const guestUser = await store.getOrCreateUser(parsed.data.username);
      startMatch(
        hostSocket,
        { username: room.hostUsername, elo: room.hostElo },
        socket,
        { username: guestUser.username, elo: guestUser.elo },
        room.code,
      );
    });

    socket.on('match:snapshot', (raw: unknown) => {
      const parsed = MatchSnapshotPayloadSchema.safeParse(raw);
      if (!parsed.success) return;

      const now = Date.now();
      const prev = lastSnapshotAt.get(socket.id) ?? 0;
      if (now - prev < 45) return; // Cap relay frequency around <= 20Hz
      lastSnapshotAt.set(socket.id, now);

      const match = activeMatches.get(parsed.data.matchId);
      if (!match || match.finished) return;

      const oppId =
        match.playerASocketId === socket.id
          ? match.playerBSocketId
          : match.playerBSocketId === socket.id
            ? match.playerASocketId
            : null;
      if (!oppId) return;

      io.sockets.sockets.get(oppId)?.emit('match:opponent_snapshot', {
        matchId: match.id,
        snapshot: parsed.data.snapshot,
      });
    });

    socket.on('match:attack', (raw: unknown) => {
      const parsed = MatchAttackPayloadSchema.safeParse(raw);
      if (!parsed.success) return;

      const match = activeMatches.get(parsed.data.matchId);
      if (!match || match.finished) return;

      const oppId =
        match.playerASocketId === socket.id
          ? match.playerBSocketId
          : match.playerBSocketId === socket.id
            ? match.playerASocketId
            : null;
      if (!oppId) return;

      io.sockets.sockets.get(oppId)?.emit('match:incoming_garbage', {
        matchId: match.id,
        lines: parsed.data.lines,
      });
    });

    socket.on('match:topout', async (raw: unknown) => {
      const parsed = MatchTopOutPayloadSchema.safeParse(raw);
      if (!parsed.success) return;

      const match = activeMatches.get(parsed.data.matchId);
      if (!match || match.finished) return;

      const winnerSlot =
        match.playerASocketId === socket.id
          ? 'B'
          : match.playerBSocketId === socket.id
            ? 'A'
            : null;
      if (!winnerSlot) return;

      await finishMatch(match, winnerSlot, 'TOP_OUT');
    });

    socket.on('disconnect', async () => {
      lastSnapshotAt.delete(socket.id);
      queueMeta.delete(socket.id);
      await store.dequeueMatchmaking(socket.id);

      const roomCode = socketToRoom.get(socket.id);
      if (roomCode) {
        socketToRoom.delete(socket.id);
        waitingRooms.delete(roomCode);
      }

      const matchId = socketToMatch.get(socket.id);
      if (matchId) {
        const match = activeMatches.get(matchId);
        if (match && !match.finished) {
          const winnerSlot = match.playerASocketId === socket.id ? 'B' : 'A';
          await finishMatch(match, winnerSlot, 'DISCONNECT');
        }
      }
    });
  });

  app.addHook('onClose', async () => {
    await io.close();
  });

  return io;
}
