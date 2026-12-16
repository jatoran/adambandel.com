/* Quiet, gesture-unlocked feedback. No network assets and no audio during trailer capture. */
(function () {
  'use strict';
  const SS = window.SS, log = SS.log.child('audio');
  class AudioFeedback {
    constructor() {
      this.ctx = null; this.last = new Map(); this.muted = false;
      try { this.muted = localStorage.getItem('expanding-station.muted') === '1'; } catch (_) {}
      const button = document.createElement('button');
      button.className = 'btn'; button.id = 'btn-audio'; button.title = 'Toggle game sound';
      this.button = button; this.label();
      document.getElementById('zooms').appendChild(button);
      button.addEventListener('click', () => {
        this.muted = !this.muted; this.label();
        try { localStorage.setItem('expanding-station.muted', this.muted ? '1' : '0'); } catch (_) {}
        log.info('audio-setting', { muted: this.muted });
      });
      document.addEventListener('pointerdown', () => this.unlock());
      document.addEventListener('keydown', () => this.unlock());
    }
    label() { this.button.textContent = this.muted ? 'SOUND OFF' : 'SOUND ON'; this.button.setAttribute('aria-pressed', String(!this.muted)); }
    unlock() {
      if (this.muted) return;
      if (!this.ctx) {
        const C = window.AudioContext || window.webkitAudioContext;
        if (!C) return;
        this.ctx = new C(); this.master = this.ctx.createGain();
        this.master.gain.value = 0.09; this.master.connect(this.ctx.destination);
        log.info('audio-initialized');
      }
      if (this.ctx.state === 'suspended') this.ctx.resume().catch((e) => log.warn('audio-resume-failed', { message: e.message }));
    }
    play(sound) {
      if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
      const t = this.ctx.currentTime;
      if (t - (this.last.get(sound) || -10) < (sound === 'pickup' ? 0.16 : 0.08)) return;
      this.last.set(sound, t);
      const notes = { pickup: [660, 990, 0.10, 'sine'], shatter: [140, 45, 0.25, 'triangle'], kill: [180, 60, 0.18, 'sawtooth'], clear: [440, 880, 0.5, 'sine'], build: [330, 660, 0.24, 'triangle'] };
      const n = notes[sound]; if (!n) return;
      const o = this.ctx.createOscillator(), gain = this.ctx.createGain();
      o.type = n[3]; o.frequency.setValueAtTime(n[0], t); o.frequency.exponentialRampToValueAtTime(n[1], t + n[2]);
      gain.gain.setValueAtTime(0.001, t); gain.gain.exponentialRampToValueAtTime(sound === 'pickup' ? 0.24 : 0.45, t + 0.008); gain.gain.exponentialRampToValueAtTime(0.001, t + n[2]);
      o.connect(gain); gain.connect(this.master); o.start(t); o.stop(t + n[2] + 0.02);
      o.onended = () => { o.disconnect(); gain.disconnect(); };
    }
  }
  SS.AudioFeedback = AudioFeedback;
})();
