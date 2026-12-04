import type { EngineEvent, TSpinType } from '@tetrax/engine';

const PENTATONIC_HZ: readonly number[] = [
  261.63, // C4
  293.66, // D4
  329.63, // E4
  392.0,  // G4
  440.0,  // A4
  523.25, // C5
  587.33, // D5
  659.25, // E5
  783.99, // G5
  880.0,  // A5
  1046.5, // C6
];

/**
 * Zero-latency Web Audio API procedural synthesizer.
 * Generates mechanical switches, punchy hard-drop thuds, and pentatonic combo chimes
 * with zero external audio asset fetches.
 */
export class ProceduralSynth {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private enabled = true;
  private volume = 0.7;

  public configure(enabled: boolean, volume: number): void {
    this.enabled = enabled;
    this.volume = Math.max(0, Math.min(1, volume));
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        this.enabled ? this.volume * 0.45 : 0,
        this.ctx.currentTime,
        0.01,
      );
    }
  }

  public unlock(): void {
    if (typeof window === 'undefined' || !this.enabled) return;
    if (!this.ctx) {
      const AudioCtor = window.AudioContext;
      if (!AudioCtor) return;
      this.ctx = new AudioCtor();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.enabled ? this.volume * 0.45 : 0;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private ensureContext(): { ctx: AudioContext; out: GainNode } | null {
    if (!this.enabled || this.volume <= 0) return null;
    this.unlock();
    if (!this.ctx || !this.masterGain || this.ctx.state !== 'running') {
      return null;
    }
    return { ctx: this.ctx, out: this.masterGain };
  }

  public playMove(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(240, now + 0.025);

    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.028);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.03);
  }

  public playRotate(tSpin: TSpinType): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = tSpin !== 'NONE' ? 'sine' : 'triangle';
    osc.frequency.setValueAtTime(tSpin !== 'NONE' ? 740 : 620, now);
    osc.frequency.exponentialRampToValueAtTime(tSpin !== 'NONE' ? 1110 : 420, now + 0.045);

    gain.gain.setValueAtTime(tSpin !== 'NONE' ? 0.25 : 0.16, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playWallSlam(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, now);
    osc.frequency.exponentialRampToValueAtTime(55, now + 0.045);

    gain.gain.setValueAtTime(0.22, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.055);
  }

  public playHold(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(440, now);
    osc.frequency.setValueAtTime(587.33, now + 0.025);

    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.075);

    osc.connect(gain);
    gain.connect(out);
    osc.start(now);
    osc.stop(now + 0.08);
  }

  public playHardDrop(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    // Punchy sub-bass thud
    const sub = ctx.createOscillator();
    const subGain = ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(160, now);
    sub.frequency.exponentialRampToValueAtTime(42, now + 0.095);

    subGain.gain.setValueAtTime(0.45, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 0.11);

    sub.connect(subGain);
    subGain.connect(out);
    sub.start(now);
    sub.stop(now + 0.115);

    // Crisp mechanical click
    const click = ctx.createOscillator();
    const clickGain = ctx.createGain();
    click.type = 'triangle';
    click.frequency.setValueAtTime(980, now);
    click.frequency.exponentialRampToValueAtTime(220, now + 0.022);

    clickGain.gain.setValueAtTime(0.18, now);
    clickGain.gain.exponentialRampToValueAtTime(0.001, now + 0.024);

    click.connect(clickGain);
    clickGain.connect(out);
    click.start(now);
    click.stop(now + 0.028);
  }

  public playLineClear(
    count: number,
    combo: number,
    tSpin: TSpinType,
    isAllClear: boolean,
    b2bStreak: number,
  ): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const noteIdx = Math.min(PENTATONIC_HZ.length - 1, Math.max(0, combo));
    const rootFreq = PENTATONIC_HZ[noteIdx]!;
    const chordOffsets =
      count >= 4 || tSpin === 'TSPIN' || isAllClear
        ? [1, 1.25, 1.5, 2]
        : count >= 2
          ? [1, 1.5]
          : [1];

    chordOffsets.forEach((ratio, idx) => {
      const start = now + idx * 0.032;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = b2bStreak >= 1 ? 'sawtooth' : 'triangle';

      const freq = rootFreq * ratio;
      osc.frequency.setValueAtTime(freq, start);

      const peak = b2bStreak >= 1 ? 0.18 : 0.24;
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(peak, start + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.24);

      if (b2bStreak >= 1) {
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(2200, start);
        osc.connect(filter);
        filter.connect(gain);
      } else {
        osc.connect(gain);
      }

      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.26);
    });
  }

  public playLevelUp(): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      const start = now + i * 0.04;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.16, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.15);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.16);
    });
  }

  public playGameOver(victory: boolean): void {
    const audio = this.ensureContext();
    if (!audio) return;
    const { ctx, out } = audio;
    const now = ctx.currentTime;

    const notes = victory ? [523.25, 659.25, 783.99, 1046.5] : [329.63, 293.66, 220.0, 164.81];
    notes.forEach((freq, i) => {
      const start = now + i * 0.08;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = victory ? 'triangle' : 'sawtooth';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.18, start);
      gain.gain.exponentialRampToValueAtTime(0.001, start + 0.25);
      osc.connect(gain);
      gain.connect(out);
      osc.start(start);
      osc.stop(start + 0.27);
    });
  }

  public processEngineEvents(events: readonly EngineEvent[]): void {
    for (const ev of events) {
      switch (ev.type) {
        case 'PIECE_MOVED':
          if (ev.dx !== 0) this.playMove();
          break;
        case 'WALL_SLAM':
          this.playWallSlam();
          break;
        case 'PIECE_ROTATED':
          this.playRotate(ev.tSpin);
          break;
        case 'PIECE_HELD':
          this.playHold();
          break;
        case 'HARD_DROP':
          this.playHardDrop();
          break;
        case 'LINES_CLEARED':
          this.playLineClear(
            ev.count,
            ev.combo,
            ev.tSpin,
            ev.isAllClear,
            ev.b2bStreak,
          );
          break;
        case 'LEVEL_UP':
          this.playLevelUp();
          break;
        case 'GAME_OVER':
          this.playGameOver(ev.status === 'COMPLETED');
          break;
        default:
          break;
      }
    }
  }
}

export const sharedSynth = new ProceduralSynth();
