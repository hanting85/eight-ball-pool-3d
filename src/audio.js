// Procedural Web Audio API synthesizer for authentic pool table sounds

class PoolAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.noiseBuffer = null;
    this.lastBallHitTime = 0;
    this.lastRailHitTime = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this._createNoiseBuffer();
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _createNoiseBuffer() {
    const sampleRate = this.ctx.sampleRate;
    const length = Math.floor(sampleRate * 0.25);
    const buffer = this.ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < length; i++) {
      data[i] = Math.random() * 2 - 1;
    }
    this.noiseBuffer = buffer;
  }

  setMuted(m) {
    this.muted = Boolean(m);
  }

  toggleMute() {
    this.muted = !this.muted;
    return this.muted;
  }

  _ready() {
    if (this.muted) return false;
    if (!this.ctx || this.ctx.state !== 'running') return false;
    return true;
  }

  // Sharp phenolic resin ball-to-ball click
  playBallHit(intensity = 0.5) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastBallHitTime < 0.012) return;
    this.lastBallHitTime = now;

    const vol = Math.min(1, Math.max(0.04, intensity));

    // High resonant body click
    const osc = this.ctx.createOscillator();
    const oscGain = this.ctx.createGain();
    osc.type = 'triangle';
    const baseFreq = 2600 + Math.random() * 480;
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(720, now + 0.032);
    oscGain.gain.setValueAtTime(vol * 0.42, now);
    oscGain.gain.exponentialRampToValueAtTime(0.0008, now + 0.042);
    osc.connect(oscGain);
    oscGain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.05);

    // Crisp transient crack
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(3400 + Math.random() * 800, now);
      filter.Q.setValueAtTime(3.2, now);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(vol * 0.55, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.022);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.ctx.destination);
      noise.start(now);
      noise.stop(now + 0.03);
    }
  }

  // Cue stick chalky leather tip strike
  playCueStrike(power = 0.5) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(1, Math.max(0.12, power));

    // Wood shaft resonance
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(420 + vol * 180, now);
    osc.frequency.exponentialRampToValueAtTime(115, now + 0.085);
    gain.gain.setValueAtTime(vol * 0.5, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.095);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);

    // Leather tip snap
    if (this.noiseBuffer) {
      const noise = this.ctx.createBufferSource();
      noise.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.setValueAtTime(1600 + vol * 900, now);
      filter.Q.setValueAtTime(2.0, now);
      const nGain = this.ctx.createGain();
      nGain.gain.setValueAtTime(vol * 0.45, now);
      nGain.gain.exponentialRampToValueAtTime(0.001, now + 0.035);
      noise.connect(filter);
      filter.connect(nGain);
      nGain.connect(this.ctx.destination);
      noise.start(now);
      noise.stop(now + 0.045);
    }
  }

  // Soft rubber cushion thud
  playRailHit(intensity = 0.4) {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    if (now - this.lastRailHitTime < 0.025) return;
    this.lastRailHitTime = now;

    const vol = Math.min(0.85, Math.max(0.05, intensity));
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(135 + Math.random() * 25, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.075);
    gain.gain.setValueAtTime(vol * 0.36, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.1);
  }

  // Pocket leather drop & wood rattle
  playPocketDrop() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const hits = [0, 0.065, 0.135];
    hits.forEach((delay, idx) => {
      const t = now + delay;
      const amp = idx === 0 ? 0.38 : idx === 1 ? 0.22 : 0.14;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160 - idx * 24 + Math.random() * 18, t);
      osc.frequency.exponentialRampToValueAtTime(48, t + 0.08);
      gain.gain.setValueAtTime(amp, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.11);
    });
  }

  playFoul() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    [260, 195].forEach((freq, i) => {
      const t = now + i * 0.11;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'sawtooth';
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(600, t);
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.09, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.22);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.24);
    });
  }

  playWin() {
    if (!this._ready()) return;
    const now = this.ctx.currentTime;
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, i) => {
      const t = now + i * 0.09;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, t);
      gain.gain.setValueAtTime(0.14, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
      osc.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start(t);
      osc.stop(t + 0.44);
    });
  }
}

export const audio = new PoolAudio();
