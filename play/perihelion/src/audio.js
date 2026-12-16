export class AmbientAudio {
  constructor() { this.context = null; this.enabled = false; this.nodes = []; }
  async toggle() {
    if (!this.context) {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) throw new Error('This browser does not support ambient audio.');
      this.context = new AudioContext();
      this.master = this.context.createGain(); this.master.gain.value = 0; this.master.connect(this.context.destination);
      // A quiet, warm suspended chord over the station's ventilation hum.
      for (const [frequency, volume] of [[55, .11], [110, .04], [164.81, .025], [220, .018], [277.18, .012]]) {
        const tone = this.context.createOscillator(), gain = this.context.createGain(); tone.type = 'sine'; tone.frequency.value = frequency; gain.gain.value = volume;
        tone.connect(gain).connect(this.master); tone.start(); this.nodes.push(tone);
      }
      const buffer = this.context.createBuffer(1, this.context.sampleRate * 3, this.context.sampleRate), data = buffer.getChannelData(0);
      let previous = 0;
      for (let i = 0; i < data.length; i++) { previous = (previous + (Math.random() * 2 - 1) * .018) / 1.02; data[i] = previous; }
      const source = this.context.createBufferSource(), filter = this.context.createBiquadFilter(), gain = this.context.createGain();
      source.buffer = buffer; source.loop = true; filter.type = 'lowpass'; filter.frequency.value = 450; gain.gain.value = .14;
      source.connect(filter).connect(gain).connect(this.master); source.start(); this.nodes.push(source);
    }
    await this.context.resume(); this.enabled = !this.enabled;
    this.master.gain.setTargetAtTime(this.enabled ? .55 : 0, this.context.currentTime, .4);
    return this.enabled;
  }
}
