import {
  findBestBotMove,
  type BotDifficulty,
  type EngineSnapshot,
  type InputAction,
} from '@tetrax/engine';

export interface BotWorkerRequest {
  readonly requestId: number;
  readonly snapshot: EngineSnapshot;
  readonly difficulty: BotDifficulty;
  readonly noiseSeed: number;
}

export interface BotWorkerResponse {
  readonly requestId: number;
  readonly actions: readonly InputAction[];
}

const workerScope = self as unknown as {
  onmessage: ((event: MessageEvent<BotWorkerRequest>) => void) | null;
  postMessage: (message: BotWorkerResponse) => void;
};

workerScope.onmessage = (event: MessageEvent<BotWorkerRequest>): void => {
  const { requestId, snapshot, difficulty, noiseSeed } = event.data;
  const decision = findBestBotMove(snapshot, difficulty, noiseSeed);
  workerScope.postMessage({
    requestId,
    actions: decision ? decision.actions : ['HARD_DROP'],
  });
};
