'use client';

import {
  DEFAULT_ARR_MS,
  DEFAULT_DAS_MS,
  DEFAULT_SDF,
} from '@tetrax/engine';
import { z } from 'zod';
import { create } from 'zustand';

export type KeyAction =
  | 'moveLeft'
  | 'moveRight'
  | 'softDrop'
  | 'hardDrop'
  | 'rotateCW'
  | 'rotateCCW'
  | 'rotate180'
  | 'hold'
  | 'restart';

export const KeybindsSchema = z.object({
  moveLeft: z.string().min(1),
  moveRight: z.string().min(1),
  softDrop: z.string().min(1),
  hardDrop: z.string().min(1),
  rotateCW: z.string().min(1),
  rotateCCW: z.string().min(1),
  rotate180: z.string().min(1),
  hold: z.string().min(1),
  restart: z.string().min(1),
});

export type Keybinds = z.infer<typeof KeybindsSchema>;

export const UserSettingsSchema = z.object({
  dasMs: z.number().min(30).max(300),
  arrMs: z.number().min(0).max(100),
  sdf: z.number().min(1).max(40),
  sonicDrop: z.boolean(),
  allow180: z.boolean(),
  colorblindMode: z.boolean(),
  boardNudge: z.boolean(),
  particles: z.boolean(),
  soundEnabled: z.boolean(),
  masterVolume: z.number().min(0).max(1),
  zenGravityLevel: z.number().int().min(1).max(20),
  username: z.string().trim().min(2).max(20),
  keybinds: KeybindsSchema,
});

export type UserSettings = z.infer<typeof UserSettingsSchema>;

export const DEFAULT_KEYBINDS: Keybinds = {
  moveLeft: 'ArrowLeft',
  moveRight: 'ArrowRight',
  softDrop: 'ArrowDown',
  hardDrop: 'Space',
  rotateCW: 'ArrowUp',
  rotateCCW: 'KeyZ',
  rotate180: 'KeyA',
  hold: 'KeyC',
  restart: 'KeyR',
};

export const DEFAULT_SETTINGS: UserSettings = {
  dasMs: DEFAULT_DAS_MS,
  arrMs: DEFAULT_ARR_MS,
  sdf: DEFAULT_SDF,
  sonicDrop: false,
  allow180: true,
  colorblindMode: false,
  boardNudge: true,
  particles: true,
  soundEnabled: true,
  masterVolume: 0.7,
  zenGravityLevel: 1,
  username: 'Operator',
  keybinds: DEFAULT_KEYBINDS,
};

const STORAGE_KEY = 'tetrax-settings-v1';

export function parseStoredSettings(raw: string | null): UserSettings {
  if (!raw) return DEFAULT_SETTINGS;
  try {
    const parsed: unknown = JSON.parse(raw);
    const result = UserSettingsSchema.safeParse(parsed);
    if (result.success) {
      return result.data;
    }
  } catch {
    // Ignore malformed localStorage data
  }
  return DEFAULT_SETTINGS;
}

function saveSettings(settings: UserSettings): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage quota errors
  }
}

export interface SettingsStoreState extends UserSettings {
  hydrated: boolean;
  isRebinding: boolean;
  hydrate: () => void;
  updateSettings: (patch: Partial<UserSettings>) => void;
  setKeybind: (action: KeyAction, code: string) => void;
  setIsRebinding: (rebinding: boolean) => void;
  resetDefaults: () => void;
}

export function resolveKeybindUpdate(
  current: Keybinds,
  action: KeyAction,
  code: string,
): Keybinds {
  const next: Keybinds = { ...current };
  const existingAction = (Object.keys(next) as KeyAction[]).find(
    (k) => k !== action && next[k] === code,
  );
  if (existingAction) {
    next[existingAction] = current[action];
  }
  next[action] = code;
  return next;
}

export const useSettingsStore = create<SettingsStoreState>((set, get) => ({
  ...DEFAULT_SETTINGS,
  hydrated: false,
  isRebinding: false,
  hydrate: () => {
    if (get().hydrated || typeof window === 'undefined') return;
    const loaded = parseStoredSettings(window.localStorage.getItem(STORAGE_KEY));
    set({ ...loaded, hydrated: true });
  },
  updateSettings: (patch) => {
    set((state) => {
      const merged: UserSettings = {
        dasMs: patch.dasMs ?? state.dasMs,
        arrMs: patch.arrMs ?? state.arrMs,
        sdf: patch.sdf ?? state.sdf,
        sonicDrop: patch.sonicDrop ?? state.sonicDrop,
        allow180: patch.allow180 ?? state.allow180,
        colorblindMode: patch.colorblindMode ?? state.colorblindMode,
        boardNudge: patch.boardNudge ?? state.boardNudge,
        particles: patch.particles ?? state.particles,
        soundEnabled: patch.soundEnabled ?? state.soundEnabled,
        masterVolume: patch.masterVolume ?? state.masterVolume,
        zenGravityLevel: patch.zenGravityLevel ?? state.zenGravityLevel,
        username: patch.username ?? state.username,
        keybinds: patch.keybinds ?? state.keybinds,
      };
      const validated = UserSettingsSchema.safeParse(merged);
      const finalSettings = validated.success ? validated.data : merged;
      saveSettings(finalSettings);
      return finalSettings;
    });
  },
  setKeybind: (action, code) => {
    const nextKeybinds = resolveKeybindUpdate(get().keybinds, action, code);
    get().updateSettings({ keybinds: nextKeybinds });
  },
  setIsRebinding: (isRebinding) => {
    if (get().isRebinding === isRebinding) return;
    set({ isRebinding });
  },
  resetDefaults: () => {
    saveSettings(DEFAULT_SETTINGS);
    set({ ...DEFAULT_SETTINGS });
  },
}));
