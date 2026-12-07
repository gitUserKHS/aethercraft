import { SoundGroup } from '../types/blocks';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  public muted = false;

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.noiseBuffer = this.createNoiseBuffer(this.ctx);
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
  }

  private createNoiseBuffer(ctx: AudioContext): AudioBuffer {
    const length = ctx.sampleRate * 0.5;
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    return buffer;
  }

  public playBlockAction(group: SoundGroup, action: 'break' | 'place' | 'step'): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    const gainScale = action === 'step' ? 0.08 : action === 'place' ? 0.16 : 0.22;
    const pitchJitter = 0.9 + Math.random() * 0.22;

    if (group === 'glass') {
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime((action === 'break' ? 1450 : 980) * pitchJitter, now);
      osc.frequency.exponentialRampToValueAtTime(520, now + 0.11);
      gain.gain.setValueAtTime(gainScale * 0.65, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
      osc.connect(gain).connect(this.ctx.destination);
      osc.start(now);
      osc.stop(now + 0.13);
      return;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();

    let freq = 700;
    let q = 1.4;
    let dur = 0.09;

    switch (group) {
      case 'stone':
        freq = action === 'place' ? 520 : 420;
        q = 2.6;
        dur = 0.085;
        break;
      case 'wood':
        freq = action === 'place' ? 460 : 380;
        q = 3.2;
        dur = 0.095;
        break;
      case 'sand':
        freq = 1650;
        q = 0.8;
        dur = 0.11;
        break;
      case 'foliage':
        freq = 2100;
        q = 0.7;
        dur = 0.12;
        break;
      case 'water':
        freq = 860;
        q = 2.0;
        dur = 0.14;
        break;
      case 'grass':
      default:
        freq = 950;
        q = 1.1;
        dur = 0.09;
        break;
    }

    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(freq * pitchJitter, now);
    filter.Q.setValueAtTime(q, now);

    gain.gain.setValueAtTime(gainScale, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + dur);

    src.connect(filter).connect(gain).connect(this.ctx.destination);
    src.start(now, Math.random() * 0.15, dur + 0.02);
  }

  public playUiClick(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx) return;

    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(760, now + 0.045);
    gain.gain.setValueAtTime(0.055, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(gain).connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playSplash(): void {
    this.playBlockAction('water', 'break');
  }

  public playLand(): void {
    if (this.muted) return;
    this.unlock();
    if (!this.ctx || !this.noiseBuffer) return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(340, now);
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.14, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    src.connect(filter).connect(gain).connect(this.ctx.destination);
    src.start(now, 0, 0.1);
  }
}
