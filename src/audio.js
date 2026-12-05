/**
 * SignalShift Daily — Web Audio API Synth Sound Effects
 *
 * Zero external audio assets. Muted by default until the user toggles audio on.
 */

export class SynthAudio {
  constructor() {
    this.enabled = false;
    this.ctx = null;
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.enabled) {
      this._ensureContext();
      this.playClick();
    }
    return this.enabled;
  }

  _ensureContext() {
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _tone(freq, duration = 0.08, type = 'sine', gainVal = 0.09, delay = 0) {
    if (!this.enabled) return;
    this._ensureContext();
    if (!this.ctx) return;

    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(gainVal, now + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    osc.connect(gain);
    gain.connect(this.ctx.destination);

    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playClick() {
    this._tone(420, 0.055, 'triangle', 0.08);
    this._tone(640, 0.04, 'sine', 0.04, 0.015);
  }

  playTargetLit(count = 1) {
    const notes = [523.25, 659.25, 783.99];
    const freq = notes[Math.min(notes.length - 1, Math.max(0, count - 1))];
    this._tone(freq, 0.16, 'sine', 0.11);
    this._tone(freq * 1.5, 0.18, 'triangle', 0.06, 0.04);
  }

  playHint() {
    this._tone(330, 0.1, 'sine', 0.07);
    this._tone(440, 0.12, 'sine', 0.07, 0.08);
  }

  playVictory() {
    const chord = [523.25, 659.25, 783.99, 1046.5];
    chord.forEach((freq, idx) => {
      this._tone(freq, 0.32, 'triangle', 0.1, idx * 0.075);
    });
  }
}
