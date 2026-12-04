import type { AddressInfo } from 'node:net';
import { io as ioc, type Socket } from 'socket.io-client';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { calculateEloUpdate } from '../src/ws/elo.js';
import { attachMultiplayerServer } from '../src/ws/multiplayerServer.js';

function waitForEvent<T>(socket: Socket, event: string): Promise<T> {
  return new Promise((resolve) => {
    socket.once(event, (data: T) => resolve(data));
  });
}

describe('ELO Rating & 1v1 Socket.io Multiplayer', () => {
  const openCleanups: Array<() => Promise<void>> = [];

  afterEach(async () => {
    while (openCleanups.length > 0) {
      const fn = openCleanups.pop()!;
      await fn();
    }
  });

  it('computes symmetric K=32 ELO rating updates accurately', () => {
    const equalWin = calculateEloUpdate(1200, 1200, 'A');
    expect(equalWin.eloANew).toBe(1216);
    expect(equalWin.eloBNew).toBe(1184);

    const upset = calculateEloUpdate(1000, 1400, 'A');
    expect(upset.deltaA).toBeGreaterThan(25);
    expect(upset.deltaB).toBeLessThan(-25);
  });

  it('pairs quickplay players with synchronized seed, relays 15Hz snapshots & garbage, and updates ELO on top-out', async () => {
    const { app, store } = await buildApp({ forceMemoryStore: true });
    attachMultiplayerServer(app, store, true);

    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address() as AddressInfo;
    const url = `http://127.0.0.1:${addr.port}`;

    const clientA = ioc(url, { transports: ['websocket'], forceNew: true });
    const clientB = ioc(url, { transports: ['websocket'], forceNew: true });

    openCleanups.push(async () => {
      clientA.disconnect();
      clientB.disconnect();
      await app.close();
    });

    await Promise.all([
      waitForEvent(clientA, 'connect'),
      waitForEvent(clientB, 'connect'),
    ]);

    const foundAPromise = waitForEvent<{ matchId: string; seed: number }>(
      clientA,
      'match:found',
    );
    const foundBPromise = waitForEvent<{ matchId: string; seed: number }>(
      clientB,
      'match:found',
    );

    clientA.emit('queue:join', { username: 'AlphaPlayer' });
    clientB.emit('queue:join', { username: 'BetaPlayer' });

    const [matchA, matchB] = await Promise.all([foundAPromise, foundBPromise]);
    expect(matchA.matchId).toBe(matchB.matchId);
    expect(matchA.seed).toBe(matchB.seed);

    // Relay snapshot
    const snapPromise = waitForEvent<{
      matchId: string;
      snapshot: { score: number; lines: number };
    }>(clientB, 'match:opponent_snapshot');
    clientA.emit('match:snapshot', {
      matchId: matchA.matchId,
      snapshot: {
        board: [],
        activePiece: null,
        ghostY: null,
        holdPiece: 'T',
        score: 1200,
        lines: 2,
        pps: 2.1,
        pendingGarbage: 0,
      },
    });
    const receivedSnap = await snapPromise;
    expect(receivedSnap.snapshot.score).toBe(1200);

    // Relay garbage attack
    const garbagePromise = waitForEvent<{ matchId: string; lines: number }>(
      clientB,
      'match:incoming_garbage',
    );
    clientA.emit('match:attack', { matchId: matchA.matchId, lines: 4 });
    const receivedGarbage = await garbagePromise;
    expect(receivedGarbage.lines).toBe(4);

    // Top-out ends match & updates ELO
    const endAPromise = waitForEvent<{
      winnerUsername: string;
      reason: string;
      selfEloNew: number;
    }>(clientA, 'match:ended');
    const endBPromise = waitForEvent<{
      winnerUsername: string;
      reason: string;
      selfEloNew: number;
    }>(clientB, 'match:ended');

    clientB.emit('match:topout', { matchId: matchB.matchId });
    const [endA, endB] = await Promise.all([endAPromise, endBPromise]);

    expect(endA.winnerUsername).toBe('AlphaPlayer');
    expect(endA.reason).toBe('TOP_OUT');
    expect(endA.selfEloNew).toBe(1216);
    expect(endB.selfEloNew).toBe(1184);
  });

  it('supports 6-char private rooms and awards forfeit win on opponent disconnect', async () => {
    const { app, store } = await buildApp({ forceMemoryStore: true });
    attachMultiplayerServer(app, store, true);

    await app.listen({ port: 0, host: '127.0.0.1' });
    const addr = app.server.address() as AddressInfo;
    const url = `http://127.0.0.1:${addr.port}`;

    const host = ioc(url, { transports: ['websocket'], forceNew: true });
    const guest = ioc(url, { transports: ['websocket'], forceNew: true });

    openCleanups.push(async () => {
      host.disconnect();
      guest.disconnect();
      await app.close();
    });

    await Promise.all([
      waitForEvent(host, 'connect'),
      waitForEvent(guest, 'connect'),
    ]);

    const roomCreated = waitForEvent<{ code: string }>(host, 'room:created');
    host.emit('room:create', { username: 'RoomHost' });
    const { code } = await roomCreated;
    expect(code).toHaveLength(6);

    const foundHost = waitForEvent<{ matchId: string; seed: number }>(
      host,
      'match:found',
    );
    const foundGuest = waitForEvent<{ matchId: string; seed: number }>(
      guest,
      'match:found',
    );
    guest.emit('room:join', { username: 'RoomGuest', code });
    const [mHost, mGuest] = await Promise.all([foundHost, foundGuest]);
    expect(mHost.seed).toBe(mGuest.seed);

    const endedHost = waitForEvent<{
      winnerUsername: string;
      reason: string;
    }>(host, 'match:ended');
    guest.disconnect();
    const result = await endedHost;
    expect(result.winnerUsername).toBe('RoomHost');
    expect(result.reason).toBe('DISCONNECT');
  });
});
