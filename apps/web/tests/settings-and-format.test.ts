import { describe, expect, it } from 'vitest';
import { formatClockMs, formatKeyCode, formatPps } from '@/lib/formatters';
import {
  DEFAULT_KEYBINDS,
  DEFAULT_SETTINGS,
  parseStoredSettings,
  resolveKeybindUpdate,
} from '@/store/settingsStore';

describe('Web Formatters and Settings Validation', () => {
  it('formats tabular-nums stopwatch clocks, PPS, and keycodes cleanly', () => {
    expect(formatClockMs(0)).toBe('00:00.000');
    expect(formatClockMs(65432)).toBe('01:05.432');
    expect(formatPps(2.4567)).toBe('2.46');
    expect(formatKeyCode('Space')).toBe('SPACE');
    expect(formatKeyCode('KeyR')).toBe('R');
    expect(formatKeyCode('ArrowLeft')).toBe('←');
  });

  it('validates persisted settings with Zod and falls back safely on invalid JSON', () => {
    expect(parseStoredSettings('not-json')).toEqual(DEFAULT_SETTINGS);
    expect(parseStoredSettings(JSON.stringify({ dasMs: 9999 }))).toEqual(DEFAULT_SETTINGS);

    const valid = parseStoredSettings(
      JSON.stringify({
        ...DEFAULT_SETTINGS,
        dasMs: 95,
        arrMs: 0,
        sonicDrop: true,
      }),
    );
    expect(valid.dasMs).toBe(95);
    expect(valid.arrMs).toBe(0);
    expect(valid.sonicDrop).toBe(true);
  });

  it('swaps conflicting keybinds cleanly when rebinding an existing key', () => {
    const updated = resolveKeybindUpdate(DEFAULT_KEYBINDS, 'hold', 'Space');
    expect(updated.hold).toBe('Space');
    expect(updated.hardDrop).toBe('KeyC');
  });
});
