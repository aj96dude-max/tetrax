'use client';

import {
  Bot,
  Film,
  Gamepad2,
  SlidersHorizontal,
  Swords,
  Trophy,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { useEffect } from 'react';
import { LeaderboardPanel } from '@/components/LeaderboardPanel';
import { MultiplayerArena } from '@/components/MultiplayerArena';
import { ReplayTheater } from '@/components/ReplayTheater';
import { SettingsDrawer } from '@/components/SettingsDrawer';
import { SoloStage } from '@/components/SoloStage';
import { VsAiArena } from '@/components/VsAiArena';
import { useHudStore, type AppTab } from '@/store/hudStore';
import { useSettingsStore } from '@/store/settingsStore';

const TABS: readonly {
  readonly id: AppTab;
  readonly label: string;
  readonly icon: typeof Gamepad2;
}[] = [
  { id: 'SOLO', label: 'SOLO', icon: Gamepad2 },
  { id: 'VS_AI', label: 'VS AI', icon: Bot },
  { id: 'MULTIPLAYER', label: '1V1 ONLINE', icon: Swords },
  { id: 'LEADERBOARDS', label: 'LEADERBOARDS', icon: Trophy },
  { id: 'REPLAY', label: 'REPLAY', icon: Film },
];

export default function TetraxHomePage() {
  const hydrate = useSettingsStore((s) => s.hydrate);
  const soundEnabled = useSettingsStore((s) => s.soundEnabled);
  const updateSettings = useSettingsStore((s) => s.updateSettings);

  const activeTab = useHudStore((s) => s.activeTab);
  const setActiveTab = useHudStore((s) => s.setActiveTab);
  const setSettingsOpen = useHudStore((s) => s.setSettingsOpen);

  useEffect(() => {
    hydrate();
  }, [hydrate]);

  return (
    <div className="flex min-h-screen flex-col bg-obsidian-backdrop text-obsidian-text">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-obsidian-border bg-obsidian-panel/80 px-6 py-2.5 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="h-2.5 w-2.5 rounded-sm bg-cyan-400 shadow-[0_0_12px_#00E5FF]" />
          <span className="font-display text-lg font-bold tracking-[0.18em]">
            TETRAX
          </span>
        </div>

        <nav className="flex items-center gap-1 rounded-lg border border-obsidian-border bg-obsidian-well p-1">
          {TABS.map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 font-display text-xs font-semibold tracking-wider transition ${
                  active
                    ? 'bg-cyan-500/15 text-cyan-300 ring-1 ring-cyan-500/40'
                    : 'text-obsidian-muted hover:text-obsidian-text'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => updateSettings({ soundEnabled: !soundEnabled })}
            className="rounded-lg border border-obsidian-border bg-obsidian-well p-2 text-obsidian-muted transition hover:text-obsidian-text"
            title={soundEnabled ? 'Mute Synth' : 'Enable Synth'}
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4 text-cyan-400" />
            ) : (
              <VolumeX className="h-4 w-4" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex items-center gap-1.5 rounded-lg border border-obsidian-border bg-obsidian-well px-3 py-2 font-mono text-xs text-obsidian-text transition hover:border-cyan-500/40"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-cyan-400" />
            <span>SETTINGS</span>
          </button>
        </div>
      </header>

      <main className="flex flex-1 flex-col">
        {activeTab === 'SOLO' && <SoloStage />}
        {activeTab === 'VS_AI' && <VsAiArena />}
        {activeTab === 'MULTIPLAYER' && <MultiplayerArena />}
        {activeTab === 'LEADERBOARDS' && <LeaderboardPanel />}
        {activeTab === 'REPLAY' && <ReplayTheater />}
      </main>

      <SettingsDrawer />
    </div>
  );
}
