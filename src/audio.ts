class CatAudio {
  private ctx: AudioContext | null = null;
  private purrEnabled = true;
  private meowEnabled = true;
  private keySoundEnabled = true;
  private graphReady = false;
  private masterGain: GainNode | null = null;
  private purrSources: AudioScheduledSourceNode[] = [];
  private purrStopTimer: number | null = null;
  private currentIntensity = 0;
  private clickNoise: AudioBuffer | null = null;
  private lastClickAt = -Infinity;
  private meowBuffer: AudioBuffer | null = null;
  private meowSource: AudioBufferSourceNode | null = null;
  private keyBus: GainNode | null = null;
  private keyCompressor: DynamicsCompressorNode | null = null;

  /** Unlock WebAudio from a real renderer gesture (Chromium autoplay policy). */
  public unlock(): void {
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
  }

  public setPurrEnabled(enabled: boolean): void {
    this.purrEnabled = enabled;
    if (!enabled) {
      this.setPurrIntensity(0);
      this.stopPurrGraph();
    }
  }

  public setMeowEnabled(enabled: boolean): void {
    this.meowEnabled = enabled;
    if (!enabled) {
      this.meowSource?.stop();
      this.meowSource = null;
    }
  }

  public setKeySoundEnabled(enabled: boolean): void {
    this.keySoundEnabled = enabled;
  }

  public playMeow(): void {
    if (!this.meowEnabled || this.meowSource) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;

    const source = ctx.createBufferSource();
    source.buffer = this.meowBuffer ??= this.createMeowBuffer(ctx);
    source.playbackRate.value = 0.97 + Math.random() * 0.06;
    source.connect(ctx.destination);
    this.meowSource = source;
    source.onended = () => {
      source.disconnect();
      if (this.meowSource === source) this.meowSource = null;
    };
    source.start();
  }

  private createMeowBuffer(ctx: AudioContext): AudioBuffer {
    const buffer = ctx.createBuffer(1, Math.round(ctx.sampleRate * 0.58), ctx.sampleRate);
    const samples = buffer.getChannelData(0);
    let phase = 0;
    for (let i = 0; i < samples.length; i++) {
      const u = i / samples.length;
      const t = i / ctx.sampleRate;
      const pitch = 510 + 245 * Math.sin(Math.PI * u) - 95 * u + 13 * Math.sin(2 * Math.PI * 8 * t);
      phase += 2 * Math.PI * pitch / ctx.sampleRate;

      // Open into the vowel, then round and soften the tail of the call.
      const mouth = Math.sin(Math.PI * u) ** 0.8;
      const firstFormant = 490 + 430 * mouth;
      const secondFormant = 1170 + 920 * mouth;
      let voice = 0;
      for (let harmonic = 1; harmonic <= 7; harmonic++) {
        const frequency = pitch * harmonic;
        const lowBand = (frequency - firstFormant) / 315;
        const highBand = (frequency - secondFormant) / 420;
        const resonance = 0.22 + Math.exp(-(lowBand ** 2)) + 0.82 * Math.exp(-(highBand ** 2));
        voice += Math.sin(phase * harmonic + harmonic * 0.23) * resonance / harmonic;
      }
      const envelope = Math.min(1, u / 0.10) * (1 - u) ** 1.35;
      const breath = (Math.random() * 2 - 1) * (1 - mouth) * 0.06;
      samples[i] = 0.23 * envelope * (voice + breath);
    }
    return buffer;
  }

  private clickBuffer(ctx: AudioContext): AudioBuffer {
    if (!this.clickNoise) {
      const length = Math.floor(ctx.sampleRate * 0.09);
      const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
      const data = buffer.getChannelData(0);
      for (let i = 0; i < length; i++) data[i] = Math.random() * 2 - 1;
      this.clickNoise = buffer;
    }
    return this.clickNoise;
  }

  /** Shared output bus keeps fast key bursts punchy without clipping. */
  private ensureKeyGraph(ctx: AudioContext): AudioNode {
    if (this.keyBus && this.keyCompressor) return this.keyBus;
    const bus = ctx.createGain();
    bus.gain.value = 0.72;
    const compressor = ctx.createDynamicsCompressor();
    compressor.threshold.value = -18;
    compressor.knee.value = 12;
    compressor.ratio.value = 4;
    compressor.attack.value = 0.001;
    compressor.release.value = 0.055;
    bus.connect(compressor).connect(ctx.destination);
    this.keyBus = bus;
    this.keyCompressor = compressor;
    return bus;
  }

  /** Short synthetic mahjong-tile clack: sharp noise attack + woody resonant body. */
  public playKeyClick(vk = 0): void {
    if (!this.keySoundEnabled) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || ctx.state === 'closed') return;
    const now = ctx.currentTime;
    if (now - this.lastClickAt < 0.018) return;
    this.lastClickAt = now;

    const variance = ((Math.abs(vk) * 37) % 11) / 11;
    const isLargeKey = vk === 32 || vk === 13 || vk === 8 || vk === 9 || vk === 160 || vk === 161;
    const out = this.ensureKeyGraph(ctx);

    // A very short broadband impact supplies the crisp switch/plate attack.
    const noise = ctx.createBufferSource();
    noise.buffer = this.clickBuffer(ctx);
    const noiseFilter = ctx.createBiquadFilter();
    noiseFilter.type = 'bandpass';
    noiseFilter.frequency.value = 2900 + variance * 1000;
    noiseFilter.Q.value = 1.15;
    const noiseGain = ctx.createGain();
    noiseGain.gain.setValueAtTime(0.0001, now);
    noiseGain.gain.exponentialRampToValueAtTime(isLargeKey ? 0.16 : 0.13, now + 0.0012);
    noiseGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.042);
    noise.connect(noiseFilter).connect(noiseGain).connect(out);
    noise.start(now);
    noise.stop(now + 0.05);

    // Low/woody resonance is the “tile body”; large keys get a deeper body.
    const body = ctx.createOscillator();
    body.type = 'sine';
    const base = (isLargeKey ? 430 : 560) + variance * (isLargeKey ? 170 : 230);
    body.frequency.setValueAtTime(base, now);
    body.frequency.exponentialRampToValueAtTime(base * 0.66, now + 0.075);
    const bodyGain = ctx.createGain();
    bodyGain.gain.setValueAtTime(0.0001, now);
    bodyGain.gain.exponentialRampToValueAtTime(isLargeKey ? 0.13 : 0.095, now + 0.002);
    bodyGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.085);
    body.connect(bodyGain).connect(out);
    body.start(now);
    body.stop(now + 0.095);

    // A second, slightly detuned resonance gives the hollow plastic/mahjong clack.
    const shell = ctx.createOscillator();
    shell.type = 'triangle';
    const shellBase = (isLargeKey ? 760 : 900) + variance * 260;
    shell.frequency.setValueAtTime(shellBase, now);
    shell.frequency.exponentialRampToValueAtTime(shellBase * 0.78, now + 0.045);
    const shellGain = ctx.createGain();
    shellGain.gain.setValueAtTime(0.0001, now);
    shellGain.gain.exponentialRampToValueAtTime(isLargeKey ? 0.055 : 0.07, now + 0.001);
    shellGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);
    shell.connect(shellGain).connect(out);
    shell.start(now);
    shell.stop(now + 0.065);

    // Bright return tick: the characteristic “mechanical” snap after the impact.
    const tick = ctx.createOscillator();
    tick.type = 'sine';
    tick.frequency.setValueAtTime(2050 + variance * 360, now);
    tick.frequency.exponentialRampToValueAtTime(1450 + variance * 180, now + 0.024);
    const tickGain = ctx.createGain();
    tickGain.gain.setValueAtTime(0.0001, now);
    tickGain.gain.exponentialRampToValueAtTime(isLargeKey ? 0.045 : 0.06, now + 0.0012);
    tickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);
    tick.connect(tickGain).connect(out);
    tick.start(now);
    tick.stop(now + 0.04);
  }

  private ensurePurrGraph(): boolean {
    if (!this.purrEnabled) return false;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }
    if (this.graphReady) return true;

    const ctx = this.ctx;
    if (this.purrStopTimer !== null) {
      window.clearTimeout(this.purrStopTimer);
      this.purrStopTimer = null;
    }
    const sampleRate = ctx.sampleRate;
    const bufLen = Math.floor(sampleRate * 3.0);
    const noiseBuf = ctx.createBuffer(1, bufLen, sampleRate);
    const data = noiseBuf.getChannelData(0);
    // Smooth warm noise buffer for organic feline throat & breath texture
    for (let i = 0; i < bufLen; i++) {
      data[i] = Math.random() * 2 - 1;
    }

    const noiseSrc = ctx.createBufferSource();
    noiseSrc.buffer = noiseBuf;
    noiseSrc.loop = true;

    // Layer 1: Warm chest rumble (~190 Hz)
    const warmFilter = ctx.createBiquadFilter();
    warmFilter.type = 'bandpass';
    warmFilter.frequency.value = 190;
    warmFilter.Q.value = 1.15;
    const warmGain = ctx.createGain();
    warmGain.gain.value = 1.45;

    // Layer 2: Soft breathy throat resonance (~520 Hz)
    const breathFilter = ctx.createBiquadFilter();
    breathFilter.type = 'bandpass';
    breathFilter.frequency.value = 520;
    breathFilter.Q.value = 1.4;
    const breathGain = ctx.createGain();
    breathGain.gain.value = 0.34;

    // 24.5 Hz feline purr flutter amplitude modulation (0.30 .. 1.00)
    const flutterGain = ctx.createGain();
    flutterGain.gain.value = 0.65;
    const flutterLfo = ctx.createOscillator();
    flutterLfo.type = 'sine';
    flutterLfo.frequency.value = 24.5;
    const flutterDepth = ctx.createGain();
    flutterDepth.gain.value = 0.35;
    flutterLfo.connect(flutterDepth);
    flutterDepth.connect(flutterGain.gain);

    // Slow cozy breathing cadence (~0.68 Hz: inhale/exhale swell)
    const breathCycleGain = ctx.createGain();
    breathCycleGain.gain.value = 0.76;
    const breathLfo = ctx.createOscillator();
    breathLfo.type = 'sine';
    breathLfo.frequency.value = 0.68;
    const breathDepth = ctx.createGain();
    breathDepth.gain.value = 0.24;
    breathLfo.connect(breathDepth);
    breathDepth.connect(breathCycleGain.gain);

    // Soft lowpass polish so it sounds cozy on both speakers & headphones
    const polishFilter = ctx.createBiquadFilter();
    polishFilter.type = 'lowpass';
    polishFilter.frequency.value = 1400;

    // Master output gain (starts silent, ramps smoothly during petting)
    const master = ctx.createGain();
    master.gain.value = 0;

    noiseSrc.connect(warmFilter);
    warmFilter.connect(warmGain);
    warmGain.connect(flutterGain);

    noiseSrc.connect(breathFilter);
    breathFilter.connect(breathGain);
    breathGain.connect(flutterGain);

    flutterGain.connect(breathCycleGain);
    breathCycleGain.connect(polishFilter);
    polishFilter.connect(master);
    master.connect(ctx.destination);

    noiseSrc.start();
    flutterLfo.start();
    breathLfo.start();
    this.purrSources = [noiseSrc, flutterLfo, breathLfo];

    this.masterGain = master;
    this.graphReady = true;
    return true;
  }

  /**
   * Smoothly drives real-time organic cat purring (0 = silent, 1 = full cozy purr).
   */
  public setPurrIntensity(intensity: number): void {
    const target = this.purrEnabled ? Math.max(0, Math.min(1, intensity)) : 0;
    if (target <= 0.01 && !this.graphReady) return;
    if (Math.abs(target - this.currentIntensity) < 0.005) return;
    this.currentIntensity = target;

    if (target <= 0.01 && this.graphReady && this.purrStopTimer === null) {
      this.purrStopTimer = window.setTimeout(() => {
        this.purrStopTimer = null;
        if (this.currentIntensity <= 0.01) this.stopPurrGraph();
      }, 700);
    }

    if (target > 0.01 && !this.ensurePurrGraph()) return;
    if (!this.ctx || !this.masterGain) return;

    if (target > 0.01 && this.ctx.state === 'suspended') {
      void this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;
    const targetGain = target * 0.26;
    const timeConst = target > 0.01 ? 0.14 : 0.22;
    this.masterGain.gain.setTargetAtTime(targetGain, now, timeConst);
  }

  private stopPurrGraph(): void {
    if (this.purrStopTimer !== null) {
      window.clearTimeout(this.purrStopTimer);
      this.purrStopTimer = null;
    }
    for (const source of this.purrSources) {
      try { source.stop(); } catch { /* source already ended */ }
    }
    this.purrSources = [];
    this.masterGain?.disconnect();
    this.masterGain = null;
    this.graphReady = false;
  }
}

export const catAudio = new CatAudio();
