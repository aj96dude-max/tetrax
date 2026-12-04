'use client';

import type {
  GameMode,
  ReplayData,
  TelemetryState,
} from '@tetrax/engine';
import { create } from 'zustand';

export type AppTab = 'SOLO' | 'VS_AI' | 'MULTIPLAYER' | 'LEADERBOARDS' | 'REPLAY';
export type SoloMode = Exclude<GameMode, 'VS'>;

export const INITIAL_TELEMETRY: TelemetryState = {
  mode: 'MARATHON',
  status: 'PLAYING',
  tick: 0,
  elapsedMs: 0,
  score: 0,
  lines: 0,
  level: 1,
  piecesPlaced: 0,
  pps: 0,
  b2bStreak: -1,
  combo: -1,
  holdPiece: null,
  canHold: true,
  nextQueue: ['I', 'O', 'T', 'S', 'Z'],
  pendingGarbageTotal: 0,
  pendingGarbagePackets: [],
  callouts: [],
  lastTSpin: 'NONE',
};

export interface RunResultPayload {
  readonly telemetry: TelemetryState;
  readonly replay: ReplayData;
}

export interface HudStoreState {
  activeTab: AppTab;
  soloMode: SoloMode;
  settingsOpen: boolean;
  telemetry: TelemetryState;
  lastRunResult: RunResultPayload | null;
  activeReplay: ReplayData | null;
  setActiveTab: (tab: AppTab) => void;
  setSoloMode: (mode: SoloMode) => void;
  setSettingsOpen: (open: boolean) => void;
  setTelemetry: (telemetry: TelemetryState) => void;
  setLastRunResult: (result: RunResultPayload | null) => void;
  openReplayInTheater: (replay: ReplayData) => void;
}

export const useHudStore = create<HudStoreState>((set) => ({
  activeTab: 'SOLO',
  soloMode: 'MARATHON',
  settingsOpen: false,
  telemetry: INITIAL_TELEMETRY,
  lastRunResult: null,
  activeReplay: null,
  setActiveTab: (activeTab) => set({ activeTab }),
  setSoloMode: (soloMode) => set({ soloMode, lastRunResult: null }),
  setSettingsOpen: (settingsOpen) => set({ settingsOpen }),
  setTelemetry: (telemetry) => set({ telemetry }),
  setLastRunResult: (lastRunResult) => set({ lastRunResult }),
  openReplayInTheater: (activeReplay) =>
    set({ activeReplay, activeTab: 'REPLAY', lastRunResult: null }),
}));
