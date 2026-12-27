import type { SimulationState } from '../physics/types';

/**
 * Pure Web Audio API piezo buzzer synthesizer (880 Hz soft sine tone, zero mp3).
 * Lazily creates AudioContext on first active tone and stops immediately when
 * muted, simulation stops, short circuit occurs, or buzzer is removed.
 */
export class BuzzerAudio {
  private ctx: AudioContext | null = null;
  private osc: OscillatorNode | null = null;
  private gain: GainNode | null = null;
  private muted = false;
  private playing = false;

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) {
      this.stopTone();
    }
  }

  updateFromState(state: SimulationState): void {
    const shouldPlay =
      !this.muted &&
      state.running &&
      !state.shortCircuit &&
      Object.values(state.buzzers).some((b) => b.active);

    if (shouldPlay) {
      this.startTone();
    } else {
      this.stopTone();
    }
  }

  private startTone(): void {
    if (this.playing) return;
    if (typeof window === 'undefined') return;
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    if (!this.ctx) {
      this.ctx = new AudioCtx();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, this.ctx.currentTime);
    gain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.06, this.ctx.currentTime + 0.03);

    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start();

    this.osc = osc;
    this.gain = gain;
    this.playing = true;
  }

  private stopTone(): void {
    if (!this.playing) return;
    this.playing = false;
    const osc = this.osc;
    const gain = this.gain;
    this.osc = null;
    this.gain = null;

    if (osc) {
      try {
        osc.stop();
      } catch {
        // Already stopped
      }
      osc.disconnect();
    }
    if (gain) {
      gain.disconnect();
    }
  }

  dispose(): void {
    this.stopTone();
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
  }
}
