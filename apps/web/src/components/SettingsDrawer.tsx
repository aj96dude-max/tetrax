'use client';

import { RotateCcw, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { MiniSandboxCanvas } from '@/components/MiniSandboxCanvas';
import { formatKeyCode } from '@/lib/formatters';
import { useHudStore } from '@/store/hudStore';
import { useSettingsStore, type KeyAction } from '@/store/settingsStore';

const KEYBIND_LABELS: readonly { readonly action: KeyAction; readonly label: string }[] = [
  { action: 'moveLeft', label: 'Move Left' },
  { action: 'moveRight', label: 'Move Right' },
  { action: 'softDrop', label: 'Soft Drop' },
  { action: 'hardDrop', label: 'Hard Drop' },
  { action: 'rotateCW', label: 'Rotate CW' },
  { action: 'rotateCCW', label: 'Rotate CCW' },
  { action: 'rotate180', label: 'Rotate 180°' },
  { action: 'hold', label: 'Hold Piece' },
  { action: 'restart', label: 'Instant Restart' },
];

export function SettingsDrawer() {
  const settingsOpen = useHudStore((s) => s.settingsOpen);
  const setSettingsOpen = useHudStore((s) => s.setSettingsOpen);

  const settings = useSettingsStore();
  const setIsRebinding = useSettingsStore((s) => s.setIsRebinding);
  const setKeybind = useSettingsStore((s) => s.setKeybind);
  const [rebindingAction, setRebindingAction] = useState<KeyAction | null>(null);

  useEffect(() => {
    setIsRebinding(rebindingAction !== null);
  }, [rebindingAction, setIsRebinding]);

  useEffect(() => {
    if (!rebindingAction) return;
    const onKeyDown = (event: KeyboardEvent): void => {
      event.preventDefault();
      event.stopPropagation();
      if (event.code !== 'Escape') {
        setKeybind(rebindingAction, event.code);
      }
      setRebindingAction(null);
    };
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => window.removeEventListener('keydown', onKeyDown, { capture: true });
  }, [rebindingAction, setKeybind]);

  if (!settingsOpen) {
    return null;
  }

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/60 backdrop-blur-sm">
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-obsidian-border bg-obsidian-panel shadow-2xl">
        <div className="flex items-center justify-between border-b border-obsidian-border px-6 py-4">
          <div>
            <h2 className="font-display text-lg font-bold tracking-tight text-obsidian-text">
              HANDLING &amp; STUDIO SETTINGS
            </h2>
            <p className="font-mono text-xs text-obsidian-muted">
              Changes apply immediately and save locally
            </p>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => settings.resetDefaults()}
              className="flex items-center gap-1.5 rounded-lg border border-obsidian-border bg-obsidian-well px-3 py-1.5 font-mono text-xs text-obsidian-muted hover:text-obsidian-text"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Defaults
            </button>
            <button
              type="button"
              onClick={() => {
                setRebindingAction(null);
                setSettingsOpen(false);
              }}
              className="rounded-lg border border-obsidian-border bg-obsidian-well p-1.5 text-obsidian-muted hover:text-obsidian-text"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        <div className="grid flex-1 grid-cols-1 gap-6 overflow-y-auto p-6 md:grid-cols-[1fr_220px]">
          <div className="space-y-6">
            {/* Player Handle */}
            <div>
              <label className="mb-1.5 block font-mono text-xs uppercase tracking-wider text-obsidian-muted">
                Player Handle
              </label>
              <input
                type="text"
                maxLength={20}
                value={settings.username}
                onChange={(e) => settings.updateSettings({ username: e.target.value })}
                className="w-full rounded-lg border border-obsidian-border bg-obsidian-well px-3 py-2 font-mono text-sm text-obsidian-text focus:border-cyan-500 focus:outline-none"
              />
            </div>

            {/* Handling Tuning */}
            <div className="space-y-4 rounded-xl border border-obsidian-border bg-obsidian-well p-4">
              <div className="font-display text-xs font-semibold uppercase tracking-wider text-obsidian-muted">
                Handling (DAS / ARR / SDF)
              </div>

              <div>
                <div className="mb-1 flex justify-between font-mono text-xs">
                  <span>DAS (Delayed Auto Shift)</span>
                  <span className="tabular-nums text-cyan-400">{settings.dasMs} ms</span>
                </div>
                <input
                  type="range"
                  min={40}
                  max={250}
                  step={1}
                  value={settings.dasMs}
                  onChange={(e) =>
                    settings.updateSettings({ dasMs: Number(e.target.value) })
                  }
                  className="w-full accent-cyan-400"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between font-mono text-xs">
                  <span>ARR (Auto Repeat Rate)</span>
                  <span className="tabular-nums text-cyan-400">
                    {settings.arrMs === 0 ? '0 ms (INSTANT)' : `${settings.arrMs} ms`}
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={60}
                  step={1}
                  value={settings.arrMs}
                  onChange={(e) =>
                    settings.updateSettings({ arrMs: Number(e.target.value) })
                  }
                  className="w-full accent-cyan-400"
                />
              </div>

              <div>
                <div className="mb-1 flex justify-between font-mono text-xs">
                  <span>SDF (Soft Drop Factor)</span>
                  <span className="tabular-nums text-cyan-400">
                    {settings.sonicDrop ? '∞ SONIC' : `${settings.sdf}x`}
                  </span>
                </div>
                <div className="flex items-center gap-3">
                  <input
                    type="range"
                    min={1}
                    max={40}
                    step={1}
                    disabled={settings.sonicDrop}
                    value={settings.sdf}
                    onChange={(e) =>
                      settings.updateSettings({ sdf: Number(e.target.value) })
                    }
                    className="w-full accent-cyan-400 disabled:opacity-40"
                  />
                  <label className="flex shrink-0 items-center gap-1.5 font-mono text-xs">
                    <input
                      type="checkbox"
                      checked={settings.sonicDrop}
                      onChange={(e) =>
                        settings.updateSettings({ sonicDrop: e.target.checked })
                      }
                      className="accent-cyan-400"
                    />
                    ∞
                  </label>
                </div>
              </div>
            </div>

            {/* Visual, Audio & Gameplay Toggles */}
            <div className="grid grid-cols-2 gap-2.5">
              {(
                [
                  ['allow180', '180° Rotation'],
                  ['colorblindMode', 'Colorblind Palette'],
                  ['boardNudge', '3px Board Nudge'],
                  ['particles', 'Line Particles'],
                  ['soundEnabled', 'Synth Audio'],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex cursor-pointer items-center justify-between rounded-lg border border-obsidian-border bg-obsidian-well px-3 py-2 text-xs"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={settings[key]}
                    onChange={(e) =>
                      settings.updateSettings({ [key]: e.target.checked })
                    }
                    className="accent-cyan-400"
                  />
                </label>
              ))}

              <div className="flex flex-col justify-center rounded-lg border border-obsidian-border bg-obsidian-well px-3 py-2">
                <div className="mb-1 flex justify-between font-mono text-[11px]">
                  <span>Volume</span>
                  <span className="tabular-nums text-cyan-400">
                    {Math.round(settings.masterVolume * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={settings.masterVolume}
                  onChange={(e) =>
                    settings.updateSettings({ masterVolume: Number(e.target.value) })
                  }
                  className="w-full accent-cyan-400"
                />
              </div>
            </div>

            {/* Keybind Remapper */}
            <div className="rounded-xl border border-obsidian-border bg-obsidian-well p-4">
              <div className="mb-3 font-display text-xs font-semibold uppercase tracking-wider text-obsidian-muted">
                Keybinds
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {KEYBIND_LABELS.map((item) => {
                  const active = rebindingAction === item.action;
                  return (
                    <button
                      key={item.action}
                      type="button"
                      onClick={() => setRebindingAction(item.action)}
                      className={`flex items-center justify-between rounded-lg border px-3 py-2 text-xs transition ${
                        active
                          ? 'border-cyan-400 bg-cyan-500/15 text-cyan-300'
                          : 'border-obsidian-border bg-obsidian-panel text-obsidian-text hover:border-cyan-500/40'
                      }`}
                    >
                      <span>{item.label}</span>
                      <span className="font-mono text-[11px] font-semibold">
                        {active
                          ? 'PRESS KEY...'
                          : formatKeyCode(settings.keybinds[item.action])}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          <div className="flex flex-col gap-3">
            <MiniSandboxCanvas />
          </div>
        </div>
      </div>
    </div>
  );
}
