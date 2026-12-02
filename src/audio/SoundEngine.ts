/**
 * Lightweight Web Audio API sound synthesizer for Lanternhold.
 * Requires zero external audio assets and respects the user's volume setting.
 */
export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private compressor: DynamicsCompressorNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private volume = 0.7;

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.01);
    }
  }

  public unlock(): void {
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const masterGain = ctx.createGain();
        masterGain.gain.value = this.volume;
        const compressor = ctx.createDynamicsCompressor();
        compressor.threshold.value = -10;
        compressor.knee.value = 12;
        compressor.ratio.value = 8;
        compressor.attack.value = 0.003;
        compressor.release.value = 0.12;
        masterGain.connect(compressor);
        compressor.connect(ctx.destination);
        this.ctx = ctx;
        this.masterGain = masterGain;
        this.compressor = compressor;
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {
        // Ignore autoplay resume errors
      });
    }
  }

  public dispose(): void {
    this.noiseBuffer = null;
    this.masterGain?.disconnect();
    this.compressor?.disconnect();
    this.masterGain = null;
    this.compressor = null;
    if (this.ctx) {
      this.ctx.close().catch(() => {
        // Ignore close errors if context is already closed
      });
      this.ctx = null;
    }
  }

  private getNoiseBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.noiseBuffer) {
      const sampleRate = ctx.sampleRate;
      const buffer = ctx.createBuffer(1, sampleRate, sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < sampleRate; i++) {
        data[i] = Math.random() * 2 - 1;
      }
      this.noiseBuffer = buffer;
    }
    return this.noiseBuffer;
  }

  private playTone(
    type: OscillatorType,
    startFreq: number,
    endFreq: number,
    duration: number,
    gainPeak: number,
    delay = 0,
  ): void {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(gainPeak, now + Math.min(0.015, duration * 0.2));
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }

  private playNoise(duration: number, gainPeak: number, filterFreq: number): void {
    if (!this.ctx || !this.masterGain || this.volume <= 0.001) return;
    const noise = this.ctx.createBufferSource();
    noise.buffer = this.getNoiseBuffer(this.ctx);
    noise.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = filterFreq;
    filter.Q.value = 1.2;

    const gain = this.ctx.createGain();
    const now = this.ctx.currentTime;
    gain.gain.setValueAtTime(gainPeak, now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.masterGain);
    noise.start(now);
    noise.stop(now + duration + 0.01);
  }

  public playRifleShot(): void {
    this.playTone('triangle', 740, 220, 0.11, 0.22);
    this.playTone('sine', 1200, 480, 0.07, 0.1);
  }

  public playHitConfirm(): void {
    this.playTone('sine', 1320, 1760, 0.06, 0.16);
  }

  public playOverheat(): void {
    this.playNoise(0.42, 0.24, 1800);
    this.playTone('sawtooth', 320, 140, 0.32, 0.14);
  }

  public playCooled(): void {
    this.playTone('sine', 523.25, 659.25, 0.12, 0.15);
    this.playTone('sine', 659.25, 880, 0.15, 0.15, 0.09);
  }

  public playProwlerWindup(): void {
    this.playTone('sawtooth', 145, 220, 0.38, 0.16);
    this.playTone('triangle', 110, 170, 0.45, 0.12, 0.12);
  }

  public playProwlerSwing(): void {
    this.playNoise(0.14, 0.22, 650);
  }

  public playSpitterWindup(): void {
    this.playTone('sine', 280, 620, 0.55, 0.15);
  }

  public playSpitterFire(): void {
    this.playTone('triangle', 460, 190, 0.16, 0.18);
  }

  public playGuardianWindup(): void {
    this.playTone('triangle', 95, 190, 0.8, 0.28);
    this.playNoise(0.65, 0.14, 460);
  }

  public playGuardianCrash(): void {
    this.playTone('sawtooth', 110, 50, 0.25, 0.3);
    this.playNoise(0.25, 0.27, 540);
  }

  public playGuardianWeakPointHit(): void {
    this.playTone('triangle', 760, 1320, 0.11, 0.24);
    this.playTone('sine', 1320, 1760, 0.13, 0.18, 0.04);
  }

  public playEnemyDefeat(): void {
    this.playTone('triangle', 523.25, 659.25, 0.11, 0.18, 0);
    this.playTone('triangle', 659.25, 783.99, 0.11, 0.18, 0.07);
    this.playTone('sine', 783.99, 1046.5, 0.22, 0.2, 0.14);
  }

  public playPlayerHurt(): void {
    this.playTone('sawtooth', 140, 65, 0.22, 0.26);
    this.playNoise(0.12, 0.16, 400);
  }

  public playMedkit(): void {
    this.playTone('sine', 440, 554.37, 0.12, 0.18, 0);
    this.playTone('sine', 554.37, 659.25, 0.14, 0.18, 0.08);
    this.playTone('sine', 659.25, 880, 0.22, 0.18, 0.16);
  }

  public playSealActivate(): void {
    this.playTone('triangle', 392, 523.25, 0.16, 0.2, 0);
    this.playTone('triangle', 523.25, 659.25, 0.18, 0.2, 0.11);
    this.playTone('sine', 659.25, 1046.5, 0.35, 0.22, 0.22);
  }

  public playDoorOpen(): void {
    this.playTone('sawtooth', 120, 185, 0.45, 0.14);
    this.playNoise(0.35, 0.12, 320);
  }

  public playLockedBuzz(): void {
    this.playTone('sawtooth', 165, 130, 0.14, 0.14);
  }

  public playMaraFreed(): void {
    this.playTone('sine', 523.25, 659.25, 0.16, 0.2, 0);
    this.playTone('sine', 659.25, 783.99, 0.16, 0.2, 0.12);
    this.playTone('sine', 783.99, 1046.5, 0.28, 0.22, 0.24);
    this.playTone('triangle', 1046.5, 1318.5, 0.35, 0.18, 0.36);
  }

  public playVictoryFanfare(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((n, idx) => {
      this.playTone('triangle', n, n * 1.01, 0.28, 0.2, idx * 0.11);
    });
  }

  public playCheckpoint(): void {
    this.playTone('sine', 587.33, 739.99, 0.15, 0.18, 0);
    this.playTone('sine', 880, 1174.66, 0.26, 0.18, 0.1);
  }
}
