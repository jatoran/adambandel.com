// HOLLOW MOUNTAIN v2 - generative audio. Everything is synthesized WebAudio;
// no assets. The module composes the aloneness: low drones felt more than
// heard, sparse echoing drips and settling rumbles, the ascending pentatonic
// ore melody, and the combo music ladder - the mountain sings when you are
// in flow, and goes quiet when the chain breaks.
//
// Contract (architecture.md):
//   MS.audio.init()            - lazy, called after first user gesture
//   MS.audio.update(dt)        - ambient/music scheduler tick
//   MS.audio.setStratum(s)     - ~4s drone crossfade to stratum root/timbre
//   MS.audio.setState(state)   - 'title'|'camp'|'run'|'levelup'|'paused'
//   MS.audio.setVolume(v)      - master volume 0..1 (default 0.7)
//
// Every public method and event handler no-ops safely before init().
'use strict';
window.MS = window.MS || {};

MS.audio = (function () {
  const COMP = 'audio';

  let ctx = null;
  let ready = false;

  // ---- master chain nodes -------------------------------------------------
  let busIn = null;        // everything mixes here
  let duckGain = null;     // levelup/paused bed duck (~0.55)
  let waterLP = null;      // dedicated underwater lowpass (open -> ~600Hz)
  let gasLP = null;        // gas muffle lowpass (open -> ~4kHz)
  let sendWet = null;      // extra-reverb send (drips, music box, bells)
  let masterGain = null;   // volume control, last before destination

  // shared resources
  let noiseBuf = null;     // 2s white noise, reused by all noise sources
  let pluckDelayIn = null; // melodic feedback delay send (ore plucks)
  let caveDelayIn = null;  // long dark delay send (drips)

  // drone / wind
  let droneBus = null;     // state-controlled level for the stratum drone
  let droneSwell = null;   // combo tier-4 swell multiplier (1.0 -> ~1.65)
  let droneVoice = null;   // active voice {gain, oscs:[], nodes:[]}
  let windLevel = null;    // state-controlled level for surface wind

  // combo music layers (persistent gain nodes; voices route through them)
  let harmonyLayer = null; // tier 2+: parallel fifth/third voice on pickups
  let percLayer = null;    // tier 3+: sparse felt percussion
  let padVoice = null;     // tier 4: shimmering high pad {gain, oscs, nodes}
  let shimmerVoice = null; // overdrive-ready sustained shimmer

  // ---- state --------------------------------------------------------------
  let gameState = 'title';
  let volume = 0.7;
  let currentStratum = (MS.config && MS.config.strata && MS.config.strata[0]) || null;
  let currentRoot = currentStratum ? currentStratum.root : 57;
  let stratumIndex = 0;
  let comboTier = 0;
  let harmonyFlip = false; // alternate fifth/third on harmony pickups
  let underwater = false;

  // schedulers / limiters
  let ambTimer = 9;               // seconds until next ambient event
  let boxTimer = 14;              // seconds until next camp music-box note
  let bubbleTimer = 0;            // underwater blip scheduler
  let lampActive = false;
  let lampTimer = 0;
  let heatFrac = 0;               // live heat fraction (seeded by heatWarn)
  let heatTimer = 0;
  let percOn = false;             // percussion grid scheduling active
  let percStep = 0;               // 8th-note step within a 4-beat bar
  let percNext = 0;               // ctx-time of the next grid step
  const PERC_STEP = 60 / 70 / 2;  // 8ths on a ~70bpm internal clock
  let lastThumperT = null;
  let lastBoomAt = -10;
  let lastDigAt = -10;
  let lastBreakAt = -10;
  let lastPluckAt = -10;
  let lastBlockedAt = -10;
  let activeVoices = 0;
  const MAX_VOICES = 32;
  const DIG_MIN_GAP = 1 / 12;     // <= 12 ticks/sec
  const LP_OPEN = 18000;          // "no filtering" frequency for the gate filters

  // ---- small helpers --------------------------------------------------------
  function midiHz(m) { return 440 * Math.pow(2, (m - 69) / 12); }
  function now() { return ctx.currentTime; }
  function rand(a, b) { return a + Math.random() * (b - a); }
  function clamp01(v) { return v < 0 ? 0 : v > 1 ? 1 : v; }

  function mkGain(v) {
    const g = ctx.createGain();
    g.gain.value = v;
    return g;
  }

  // Register a one-shot source: count it against the voice budget and tear
  // down its whole node chain when it ends. Never leaks.
  function reap(src, nodes) {
    activeVoices++;
    src.onended = function () {
      activeVoices--;
      for (let i = 0; i < nodes.length; i++) {
        try { nodes[i].disconnect(); } catch (e) { /* already gone */ }
      }
    };
  }

  function ramp(param, target, t0, dur) {
    param.cancelScheduledValues(t0);
    param.setValueAtTime(param.value, t0);
    param.linearRampToValueAtTime(target, t0 + dur);
  }

  // ---- graph construction ---------------------------------------------------
  function makeNoiseBuffer() {
    const len = Math.floor(ctx.sampleRate * 2);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  // Convolver impulse: ~3.5s of exponentially decaying stereo noise.
  function makeImpulse(seconds) {
    const len = Math.floor(ctx.sampleRate * seconds);
    const buf = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) {
        const t = i / len;
        d[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, 2.8);
      }
    }
    return buf;
  }

  function buildGraph() {
    noiseBuf = makeNoiseBuffer();

    // sources -> busIn -> duck -> waterLP -> gasLP -> lowpass
    //   -> [dry | convolver -> wet] -> compressor -> masterGain -> destination
    // The 0.85 factor is intentional gain-staging headroom under the
    // contract's 0.7 default (keeps the compressor out of hard knee);
    // do not "fix" it to raw volume.
    masterGain = mkGain(volume * 0.85);
    masterGain.connect(ctx.destination);

    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 20;
    comp.ratio.value = 3;
    comp.attack.value = 0.01;
    comp.release.value = 0.3;
    comp.connect(masterGain);

    const convolver = ctx.createConvolver();
    convolver.buffer = makeImpulse(3.5);
    const wet = mkGain(0.35);
    convolver.connect(wet);
    wet.connect(comp);

    const dry = mkGain(0.65);
    dry.connect(comp);

    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.value = 6500;
    lowpass.Q.value = 0.4;
    lowpass.connect(dry);
    lowpass.connect(convolver);

    // gate filters: wide open until water/gas close them
    gasLP = ctx.createBiquadFilter();
    gasLP.type = 'lowpass';
    gasLP.frequency.value = LP_OPEN;
    gasLP.Q.value = 0.3;
    gasLP.connect(lowpass);

    waterLP = ctx.createBiquadFilter();
    waterLP.type = 'lowpass';
    waterLP.frequency.value = LP_OPEN;
    waterLP.Q.value = 0.5;
    waterLP.connect(gasLP);

    duckGain = mkGain(1.0);
    duckGain.connect(waterLP);

    busIn = mkGain(0.9);
    busIn.connect(duckGain);

    // NOTE: the reverb send bypasses the duck/water/gas gates on purpose -
    // wet tails staying open keeps muffled states from sounding dead.
    sendWet = mkGain(1.0);
    sendWet.connect(convolver);

    // melodic feedback delay for ore plucks
    pluckDelayIn = mkGain(1.0);
    const pd = ctx.createDelay(1.0);
    pd.delayTime.value = 0.31;
    const pdFilt = ctx.createBiquadFilter();
    pdFilt.type = 'lowpass';
    pdFilt.frequency.value = 2800;
    const pdFb = mkGain(0.35);
    const pdOut = mkGain(0.35);
    pluckDelayIn.connect(pd);
    pd.connect(pdFilt);
    pdFilt.connect(pdFb);
    pdFb.connect(pd);
    pd.connect(pdOut);
    pdOut.connect(busIn);

    // long dark delay for cave drips
    caveDelayIn = mkGain(1.0);
    const cd = ctx.createDelay(1.5);
    cd.delayTime.value = 0.52;
    const cdFilt = ctx.createBiquadFilter();
    cdFilt.type = 'lowpass';
    cdFilt.frequency.value = 1500;
    const cdFb = mkGain(0.5);
    const cdOut = mkGain(0.5);
    caveDelayIn.connect(cd);
    cd.connect(cdFilt);
    cdFilt.connect(cdFb);
    cdFb.connect(cd);
    cd.connect(cdOut);
    cdOut.connect(busIn);

    // drone bus (level driven by game state, swell driven by combo tier 4)
    droneSwell = mkGain(1.0);
    droneSwell.connect(busIn);
    droneBus = mkGain(0.0);
    droneBus.connect(droneSwell);

    // combo layers
    harmonyLayer = mkGain(0.0);
    harmonyLayer.connect(busIn);
    percLayer = mkGain(0.0);
    percLayer.connect(busIn);

    // wind: looped noise -> slowly wandering bandpass -> modulated gain
    windLevel = mkGain(0.0);
    windLevel.connect(busIn);
    const windMod = mkGain(0.75);
    windMod.connect(windLevel);
    const windBp = ctx.createBiquadFilter();
    windBp.type = 'bandpass';
    windBp.frequency.value = 480;
    windBp.Q.value = 0.6;
    windBp.connect(windMod);
    const windSrc = ctx.createBufferSource();
    windSrc.buffer = noiseBuf;
    windSrc.loop = true;
    windSrc.connect(windBp);
    windSrc.start();
    const windLfo = ctx.createOscillator();
    windLfo.type = 'sine';
    windLfo.frequency.value = 0.06;
    const windLfoG = mkGain(240);
    windLfo.connect(windLfoG);
    windLfoG.connect(windBp.frequency);
    windLfo.start();
    const windAmpLfo = ctx.createOscillator();
    windAmpLfo.type = 'sine';
    windAmpLfo.frequency.value = 0.043;
    const windAmpG = mkGain(0.22);
    windAmpLfo.connect(windAmpG);
    windAmpG.connect(windMod.gain);
    windAmpLfo.start();
  }

  // ---- drone ---------------------------------------------------------------
  // Root + fifth, detuned, through a slowly breathing lowpass. Felt more
  // than heard. Crossfaded ~4s between strata.
  function buildDroneVoice(stratum) {
    const t = now();
    const rootHz = midiHz(stratum.root);
    const fifthHz = midiHz(stratum.root + 7);

    const vGain = mkGain(0.0001);
    vGain.connect(droneBus);

    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = rootHz * 3.2;
    filt.Q.value = 0.7;
    filt.connect(vGain);

    // slow filter LFO - the mountain breathing
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = rand(0.045, 0.07);
    const lfoG = mkGain(rootHz * 1.1);
    lfo.connect(lfoG);
    lfoG.connect(filt.frequency);
    lfo.start(t);

    const oscs = [lfo];
    const nodes = [vGain, filt, lfo, lfoG];

    function osc(type, hz, cents, level) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = hz;
      o.detune.value = cents;
      const g = mkGain(level);
      o.connect(g);
      g.connect(filt);
      o.start(t);
      oscs.push(o);
      nodes.push(o, g);
    }

    osc('sine', rootHz, -5, 1.0);
    osc('triangle', rootHz, 6, 0.45);
    osc('sine', fifthHz, 3, 0.55);
    osc('sine', rootHz / 2, -2, 0.7); // sub octave, barely there

    return { gain: vGain, oscs, nodes };
  }

  function crossfadeDrone(stratum) {
    const t = now();
    const FADE = 4.0;
    if (droneVoice) {
      const old = droneVoice;
      ramp(old.gain.gain, 0.0001, t, FADE);
      for (let i = 0; i < old.oscs.length; i++) {
        try { old.oscs[i].stop(t + FADE + 0.3); } catch (e) { /* already stopped */ }
      }
      // one onended tears down the whole voice
      old.oscs[0].onended = function () {
        for (let i = 0; i < old.nodes.length; i++) {
          try { old.nodes[i].disconnect(); } catch (e) { /* ok */ }
        }
      };
    }
    droneVoice = buildDroneVoice(stratum);
    ramp(droneVoice.gain.gain, 0.055, t, FADE);
  }

  // ---- one-shot voices -------------------------------------------------------
  // Generic enveloped oscillator. spec: {type, freq, endFreq, at, attack,
  // decay, peak, filterFreq, filterQ, filterEnd, wet, delaySend, caveSend,
  // detune, out (destination node, default busIn)}
  function playTone(spec) {
    const t = spec.at !== undefined ? spec.at : now();
    const attack = spec.attack !== undefined ? spec.attack : 0.005;
    const decay = spec.decay !== undefined ? spec.decay : 0.5;
    const dur = attack + decay + 0.1;

    const o = ctx.createOscillator();
    o.type = spec.type || 'sine';
    o.frequency.setValueAtTime(spec.freq, t);
    if (spec.endFreq) o.frequency.exponentialRampToValueAtTime(Math.max(1, spec.endFreq), t + attack + decay * 0.6);
    if (spec.detune) o.detune.value = spec.detune;

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(spec.peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);

    const nodes = [o, g];
    let head = o;
    if (spec.filterFreq) {
      // clamp under Nyquist: high roots (e.g. diamond motif f*4) can compute
      // filter targets past sampleRate/2, which browsers clamp with warnings
      const nyq = ctx.sampleRate / 2 - 100;
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = spec.filterQ !== undefined ? spec.filterQ : 0.7;
      f.frequency.setValueAtTime(Math.min(spec.filterFreq, nyq), t);
      if (spec.filterEnd) f.frequency.exponentialRampToValueAtTime(Math.min(Math.max(20, spec.filterEnd), nyq), t + attack + decay * 0.8);
      head.connect(f);
      head = f;
      nodes.push(f);
    }
    head.connect(g);
    g.connect(spec.out || busIn);
    if (spec.wet) {
      const s = mkGain(spec.wet);
      g.connect(s);
      s.connect(sendWet);
      nodes.push(s);
    }
    if (spec.delaySend) {
      const s = mkGain(spec.delaySend);
      g.connect(s);
      s.connect(pluckDelayIn);
      nodes.push(s);
    }
    if (spec.caveSend) {
      const s = mkGain(spec.caveSend);
      g.connect(s);
      s.connect(caveDelayIn);
      nodes.push(s);
    }
    o.start(t);
    o.stop(t + dur);
    reap(o, nodes);
  }

  // Enveloped noise burst. spec: {at, attack, decay, peak, filterType,
  // filterFreq, filterQ, filterEnd, wet, rate, out}
  function playNoise(spec) {
    const t = spec.at !== undefined ? spec.at : now();
    const attack = spec.attack !== undefined ? spec.attack : 0.005;
    const decay = spec.decay !== undefined ? spec.decay : 0.15;
    const dur = attack + decay + 0.05;

    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.playbackRate.value = spec.rate !== undefined ? spec.rate : rand(0.85, 1.15);

    const nyq = ctx.sampleRate / 2 - 100;   // keep filter targets under Nyquist
    const f = ctx.createBiquadFilter();
    f.type = spec.filterType || 'lowpass';
    f.Q.value = spec.filterQ !== undefined ? spec.filterQ : 0.8;
    f.frequency.setValueAtTime(Math.min(spec.filterFreq, nyq), t);
    if (spec.filterEnd) f.frequency.exponentialRampToValueAtTime(Math.min(Math.max(20, spec.filterEnd), nyq), t + attack + decay * 0.8);

    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(spec.peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);

    src.connect(f);
    f.connect(g);
    g.connect(spec.out || busIn);
    const nodes = [src, f, g];
    if (spec.wet) {
      const s = mkGain(spec.wet);
      g.connect(s);
      s.connect(sendWet);
      nodes.push(s);
    }
    src.start(t);
    src.stop(t + dur);
    reap(src, nodes);
  }

  // ---- gameplay sounds -------------------------------------------------------
  // The emotional core: ascending pentatonic pluck as a vein is traced.
  // At combo tier 2+ a soft harmony voice (parallel third/fifth within the
  // scale) blooms under each pickup, faded by harmonyLayer.
  function orePluck(oreId, comboCount) {
    const ores = MS.config.ores;
    const ore = ores && ores[oreId];
    if (!ore) return;
    const t = now();
    if (t - lastPluckAt < 0.03) return;
    lastPluckAt = t;
    if (activeVoices > MAX_VOICES) return;

    const scale = MS.config.scale;
    const count = Math.max(0, Math.round(comboCount || 0));
    const step = ((ore.tone || 0) + count) % scale.length;
    const midi = currentRoot + 12 + scale[step];
    const f = midiHz(midi);

    // tier 0: a plainer, closer pluck; tier 1+: the full singing melody
    const melodic = comboTier >= 1;
    playTone({
      type: 'triangle', freq: f, at: t,
      attack: 0.005, decay: melodic ? 0.5 : 0.38, peak: 0.16,
      filterFreq: f * 5, filterEnd: f * 1.4, filterQ: 0.8,
      delaySend: melodic ? 0.32 : 0.1, wet: melodic ? 0.25 : 0.15,
    });

    // harmony voice (tier 2+): parallel scale third, alternating with a fifth
    if (comboTier >= 2) {
      harmonyFlip = !harmonyFlip;
      const off = harmonyFlip ? 2 : 3;      // scale steps up: ~third / ~fifth
      let hi = step + off;
      let hv;
      if (hi >= scale.length) hv = scale[hi - scale.length] + 12;
      else hv = scale[hi];
      // the scale spans 27 semitones over 12 steps, so a wrapped +12 can land
      // BELOW the melody near the top of the scale; lift until it blooms above
      while (hv <= scale[step]) hv += 12;
      const hf = midiHz(currentRoot + 12 + hv);
      playTone({
        type: 'triangle', freq: hf, at: t + 0.014,
        attack: 0.01, decay: 0.46, peak: 0.075,
        filterFreq: hf * 4, filterEnd: hf * 1.5,
        wet: 0.3, out: harmonyLayer,
      });
    } else if (count >= 4) {
      // pre-ladder: a soft fifth blooming under the melody (v1 behavior)
      playTone({
        type: 'triangle', freq: f * 1.5, at: t + 0.012,
        attack: 0.008, decay: 0.42, peak: 0.055,
        filterFreq: f * 4, filterEnd: f * 1.5,
        delaySend: 0.2, wet: 0.2,
      });
    }
  }

  // One low muted felt-piano thud - the chain going quiet.
  function comboThud() {
    playTone({
      type: 'sine', freq: 92, endFreq: 56,
      attack: 0.006, decay: 0.32, peak: 0.12,
      filterFreq: 220, filterEnd: 90, wet: 0.15,
    });
  }

  function digTick(mat) {
    if (activeVoices > MAX_VOICES) return;
    const m = mat || 1;
    playNoise({
      attack: 0.003, decay: 0.045, peak: 0.032,
      filterType: 'bandpass', filterFreq: 650 + m * 130 + rand(-70, 70), filterQ: 1.3,
    });
  }

  function breakThump(mat) {
    const m = Math.max(1, Math.min(8, mat || 1));
    const body = 175 - Math.min(6, m) * 16; // harder rock lands deeper
    playTone({
      type: 'sine', freq: body * 1.7, endFreq: body,
      attack: 0.004, decay: 0.28, peak: 0.11,
      filterFreq: 500, filterEnd: 150,
    });
    playNoise({
      attack: 0.002, decay: 0.07, peak: 0.045,
      filterFreq: 900 - Math.min(6, m) * 90, filterQ: 0.7,
    });
  }

  function thumperBoom() {
    playTone({
      type: 'sine', freq: 52, endFreq: 33,
      attack: 0.03, decay: 0.9, peak: 0.2,
      filterFreq: 160, wet: 0.3,
    });
    playNoise({
      attack: 0.02, decay: 0.5, peak: 0.05,
      filterFreq: 140, wet: 0.25,
    });
  }

  // ---- combo music ladder ------------------------------------------------------
  // tier 0: plucks only. 1: melody. 2: +harmony. 3: +felt percussion on a
  // ~70bpm grid. 4: +drone swell and a shimmering high pad. Layers fade ~1s.
  function startPad() {
    if (padVoice) return;
    const t = now();
    const g = mkGain(0.0001);
    g.connect(busIn);
    const ws = mkGain(0.6);
    g.connect(ws);
    ws.connect(sendWet);

    const filt = ctx.createBiquadFilter();
    filt.type = 'lowpass';
    filt.frequency.value = 4200;
    filt.Q.value = 0.5;
    filt.connect(g);

    // slow filter drift - the shimmer breathes
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.13;
    const lfoG = mkGain(1400);
    lfo.connect(lfoG);
    lfoG.connect(filt.frequency);
    lfo.start(t);

    const oscs = [lfo];
    const nodes = [g, ws, filt, lfo, lfoG];
    function osc(midi, cents, level) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = midiHz(midi);
      o.detune.value = cents;
      const og = mkGain(level);
      o.connect(og);
      og.connect(filt);
      o.start(t);
      oscs.push(o);
      nodes.push(o, og);
    }
    osc(currentRoot + 36, -4, 0.5);   // high tonic, detuned pair beating
    osc(currentRoot + 36, 5, 0.5);
    osc(currentRoot + 43, 2, 0.32);   // fifth above

    padVoice = { gain: g, oscs, nodes };
    ramp(g.gain, 0.032, t, 1.0);
  }

  function stopPad(fade) {
    if (!padVoice) return;
    const v = padVoice;
    padVoice = null;
    const t = now();
    const f = fade !== undefined ? fade : 1.0;
    ramp(v.gain.gain, 0.0001, t, f);
    for (let i = 0; i < v.oscs.length; i++) {
      try { v.oscs[i].stop(t + f + 0.25); } catch (e) { /* already stopped */ }
    }
    v.oscs[0].onended = function () {
      for (let i = 0; i < v.nodes.length; i++) {
        try { v.nodes[i].disconnect(); } catch (e) { /* ok */ }
      }
    };
  }

  // One sparse felt-percussion grid step. Filtered noise, felt not heard.
  function percHit(at, step) {
    if (activeVoices > MAX_VOICES) return;
    if (step === 0) {
      playNoise({
        at: at, attack: 0.004, decay: 0.1, peak: 0.032,
        filterType: 'bandpass', filterFreq: 170, filterQ: 1.2, rate: 0.8,
        out: percLayer,
      });
    } else if (step === 4) {
      if (Math.random() < 0.7) {
        playNoise({
          at: at, attack: 0.004, decay: 0.08, peak: 0.022,
          filterType: 'bandpass', filterFreq: 210, filterQ: 1.2, rate: 0.8,
          out: percLayer,
        });
      }
    } else if (step === 2 || step === 6) {
      if (Math.random() < 0.22) {
        playNoise({
          at: at, attack: 0.002, decay: 0.03, peak: 0.014,
          filterType: 'bandpass', filterFreq: 2300, filterQ: 3.0,
          out: percLayer,
        });
      }
    } else if (step === 3 || step === 7) {
      if (Math.random() < 0.1) {
        playNoise({
          at: at, attack: 0.002, decay: 0.025, peak: 0.011,
          filterType: 'bandpass', filterFreq: 3100, filterQ: 3.0,
          out: percLayer,
        });
      }
    }
  }

  function setMusicTier(tier) {
    tier = Math.max(0, Math.min(4, tier | 0));
    if (!ready) { comboTier = tier; return; }
    const changed = tier !== comboTier;
    comboTier = tier;
    if (!changed) return;
    const t = now();

    // tier 2+: harmony voice
    ramp(harmonyLayer.gain, tier >= 2 ? 1.0 : 0.0001, t, 1.0);

    // tier 3+: percussion grid
    const wantPerc = tier >= 3;
    if (wantPerc && !percOn) {
      percOn = true;
      percStep = 0;
      percNext = t + 0.25;
    } else if (!wantPerc) {
      percOn = false;
    }
    ramp(percLayer.gain, wantPerc ? 1.0 : 0.0001, t, 1.0);

    // tier 4: drone swell + pad
    if (tier >= 4) {
      ramp(droneSwell.gain, 1.65, t, 1.2);
      startPad();
    } else {
      ramp(droneSwell.gain, 1.0, t, 1.2);
      stopPad(1.0);
    }
    MS.log('debug', COMP, 'music tier', { tier: tier });
  }

  // ---- overdrive ----------------------------------------------------------------
  function startShimmer() {
    if (shimmerVoice) return;
    const t = now();
    const g = mkGain(0.0001);
    g.connect(busIn);
    const ws = mkGain(0.8);
    g.connect(ws);
    ws.connect(sendWet);

    const oscs = [];
    const nodes = [g, ws];
    const base = midiHz(currentRoot + 48);
    for (let i = 0; i < 2; i++) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = base * (i === 0 ? 1.0 : 1.004); // slow beating
      const og = mkGain(0.5);
      o.connect(og);
      og.connect(g);
      o.start(t);
      oscs.push(o);
      nodes.push(o, og);
    }
    // gentle amplitude wander
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.4;
    const lfoG = mkGain(0.004);
    lfo.connect(lfoG);
    lfoG.connect(g.gain);
    lfo.start(t);
    oscs.push(lfo);
    nodes.push(lfo, lfoG);

    shimmerVoice = { gain: g, oscs, nodes };
    ramp(g.gain, 0.012, t, 0.9);
  }

  function stopShimmer(fade) {
    if (!shimmerVoice) return;
    const v = shimmerVoice;
    shimmerVoice = null;
    const t = now();
    const f = fade !== undefined ? fade : 0.3;
    ramp(v.gain.gain, 0.0001, t, f);
    for (let i = 0; i < v.oscs.length; i++) {
      try { v.oscs[i].stop(t + f + 0.2); } catch (e) { /* already stopped */ }
    }
    v.oscs[0].onended = function () {
      for (let i = 0; i < v.nodes.length; i++) {
        try { v.nodes[i].disconnect(); } catch (e) { /* ok */ }
      }
    };
  }

  function overdriveBoom() {
    const t = now();
    playTone({
      type: 'sine', freq: 60, endFreq: 24, at: t,
      attack: 0.012, decay: 1.6, peak: 0.22,
      filterFreq: 220, filterEnd: 60, wet: 0.7,
    });
    playTone({
      type: 'sine', freq: 34, at: t + 0.03,
      attack: 0.05, decay: 2.0, peak: 0.1, wet: 0.6,
    });
    playNoise({
      at: t, attack: 0.01, decay: 1.0, peak: 0.07,
      filterFreq: 140, wet: 0.55, rate: 0.7,
    });
  }

  // ---- moments ----------------------------------------------------------------
  function stratumBell(root) {
    const f = midiHz((typeof root === 'number' ? root : currentRoot) + 12);
    // inharmonic partials read as a bell
    playTone({ type: 'sine', freq: f, attack: 0.01, decay: 3.2, peak: 0.085, wet: 0.6 });
    playTone({ type: 'sine', freq: f * 2.0, attack: 0.01, decay: 2.1, peak: 0.032, wet: 0.5 });
    playTone({ type: 'sine', freq: f * 2.94, attack: 0.01, decay: 1.3, peak: 0.016, wet: 0.5 });
  }

  function chime(intervals, base, peak) {
    const t = now();
    for (let i = 0; i < intervals.length; i++) {
      const f = midiHz(base + intervals[i]);
      playTone({
        type: 'sine', freq: f, at: t + i * 0.09,
        attack: 0.004, decay: 0.9, peak: peak,
        wet: 0.4, delaySend: 0.12,
      });
    }
  }

  function resolveChord() {
    // gentle rising resolve: root, fifth, octave, tenth
    const t = now();
    const iv = [0, 7, 12, 16];
    for (let i = 0; i < iv.length; i++) {
      playTone({
        type: 'triangle', freq: midiHz(currentRoot + 12 + iv[i]), at: t + i * 0.16,
        attack: 0.15, decay: 1.5, peak: 0.05,
        filterFreq: 1800, wet: 0.45,
      });
    }
  }

  // Soft suspended two-note sting: fifth, then the minor seventh hanging
  // unresolved - a question asked in the dark. No fanfare ever.
  function levelSting() {
    const t = now();
    playTone({
      type: 'triangle', freq: midiHz(currentRoot + 24 + 7), at: t,
      attack: 0.03, decay: 2.0, peak: 0.055,
      filterFreq: 2400, wet: 0.55,
    });
    playTone({
      type: 'triangle', freq: midiHz(currentRoot + 24 + 10), at: t + 0.3,
      attack: 0.04, decay: 2.4, peak: 0.05,
      filterFreq: 2200, wet: 0.6,
    });
  }

  // Quiet confirming resolve: third settling onto the tonic.
  function cardResolve() {
    const t = now();
    playTone({
      type: 'triangle', freq: midiHz(currentRoot + 24 + 3), at: t,
      attack: 0.02, decay: 0.9, peak: 0.045,
      filterFreq: 2200, wet: 0.4,
    });
    playTone({
      type: 'triangle', freq: midiHz(currentRoot + 24), at: t + 0.18,
      attack: 0.02, decay: 1.3, peak: 0.05,
      filterFreq: 2000, wet: 0.45,
    });
  }

  function lampPulse() {
    // two soft low beats - heartbeat-adjacent, not scary
    const t = now();
    playTone({ type: 'sine', freq: 60, endFreq: 48, at: t, attack: 0.02, decay: 0.22, peak: 0.07 });
    playTone({ type: 'sine', freq: 58, endFreq: 46, at: t + 0.34, attack: 0.02, decay: 0.2, peak: 0.045 });
  }

  function musicBoxNote() {
    if (activeVoices > MAX_VOICES) return;
    const scale = MS.config.scale;
    const midi = 81 + scale[Math.floor(rand(0, 5))];
    const f = midiHz(midi);
    playTone({ type: 'sine', freq: f, attack: 0.002, decay: 2.2, peak: 0.042, wet: 0.8 });
    playTone({ type: 'sine', freq: f * 3, attack: 0.002, decay: 0.7, peak: 0.008, wet: 0.6 });
  }

  // ---- discovery motifs ----------------------------------------------------------
  // Each landmark has its own tiny theme: 2-4 quiet notes, mostly reverb.
  // Offsets are semitones over (currentRoot + 12 + oct).
  const MOTIFS = {
    river:    { notes: [12, 14, 10, 7],  gap: 0.15, decay: 1.0, peak: 0.05,  type: 'sine',     oct: 12 },
    crevasse: { notes: [0, -5],          gap: 0.6,  decay: 2.8, peak: 0.055, type: 'sine',     oct: -12 },
    diamond:  { notes: [12, 16, 19, 24], gap: 0.09, decay: 1.5, peak: 0.045, type: 'sine',     oct: 24 },
    lake:     { notes: [7, 0, 3],        gap: 0.5,  decay: 2.4, peak: 0.05,  type: 'sine',     oct: 0 },
    magma:    { notes: [0, 3, 2],        gap: 0.3,  decay: 1.4, peak: 0.05,  type: 'triangle', oct: 0 },
    ruin:     { notes: [12, 11, 7, 12],  gap: 0.42, decay: 2.2, peak: 0.048, type: 'sine',     oct: 12 },
  };

  function landmarkMotif(kind) {
    const m = MOTIFS[kind];
    if (!m) { chime([0, 7, 12], currentRoot + 24, 0.05); return; }
    const t = now();
    for (let i = 0; i < m.notes.length; i++) {
      const f = midiHz(currentRoot + 12 + m.oct + m.notes[i]);
      playTone({
        type: m.type, freq: f, at: t + i * m.gap,
        attack: 0.02, decay: m.decay, peak: m.peak,
        filterFreq: Math.max(600, f * 4), wet: 0.6, caveSend: 0.25,
      });
    }
  }

  function cacheThunk() {
    const t = now();
    // wooden thunk: dull knock + boxy noise
    playTone({
      type: 'sine', freq: 120, endFreq: 74, at: t,
      attack: 0.004, decay: 0.16, peak: 0.1,
      filterFreq: 380, filterEnd: 140,
    });
    playNoise({
      at: t, attack: 0.002, decay: 0.09, peak: 0.05,
      filterType: 'bandpass', filterFreq: 260, filterQ: 1.4, rate: 0.75,
    });
    // and a small chime blooming out of the crate
    setTimeout(function () {
      if (!ready) return;
      chime([0, 7, 12], currentRoot + 36, 0.04);
    }, 160);
  }

  // Warm hammer-and-bell: two taps on the anvil, then a warm bell.
  function hammerBell(bellMidi) {
    const t = now();
    for (let i = 0; i < 2; i++) {
      const at = t + i * 0.24;
      playNoise({
        at: at, attack: 0.002, decay: 0.05, peak: 0.05,
        filterType: 'bandpass', filterFreq: 1900 + i * 250, filterQ: 2.2,
      });
      playTone({
        type: 'sine', freq: 900 + i * 110, endFreq: 620, at: at,
        attack: 0.002, decay: 0.11, peak: 0.045, wet: 0.3,
      });
    }
    const f = midiHz(bellMidi);
    playTone({ type: 'sine', freq: f, at: t + 0.52, attack: 0.008, decay: 2.6, peak: 0.07, wet: 0.6 });
    playTone({ type: 'sine', freq: f * 2.0, at: t + 0.52, attack: 0.008, decay: 1.6, peak: 0.026, wet: 0.5 });
    playTone({ type: 'sine', freq: f * 2.94, at: t + 0.52, attack: 0.008, decay: 1.0, peak: 0.012, wet: 0.5 });
  }

  // Rope creak + receding winch clicks.
  function podSound() {
    const t = now();
    playNoise({
      at: t, attack: 0.03, decay: 0.4, peak: 0.06,
      filterType: 'bandpass', filterFreq: 330, filterQ: 3.5, rate: 0.55,
    });
    playNoise({
      at: t + 0.18, attack: 0.03, decay: 0.3, peak: 0.04,
      filterType: 'bandpass', filterFreq: 420, filterQ: 3.5, rate: 0.5,
    });
    // winch clicks receding upward: quieter, slightly quicker, higher
    let at = t + 0.45;
    let gap = 0.2;
    for (let i = 0; i < 9; i++) {
      playNoise({
        at: at, attack: 0.002, decay: 0.03, peak: 0.038 * Math.pow(0.78, i),
        filterType: 'bandpass', filterFreq: 850 + i * 60, filterQ: 2.5,
        wet: 0.2 + i * 0.04,
      });
      at += gap;
      gap *= 0.94;
    }
  }

  // Soft rising whoosh - the heat suit pulling you home. Gentle, not alarming.
  function recallWhoosh() {
    const t = now();
    playNoise({
      at: t, attack: 0.5, decay: 1.0, peak: 0.08,
      filterFreq: 380, filterEnd: 3200, filterQ: 0.9, wet: 0.5, rate: 0.9,
    });
    playTone({
      type: 'sine', freq: midiHz(currentRoot), endFreq: midiHz(currentRoot + 12), at: t + 0.15,
      attack: 0.4, decay: 1.1, peak: 0.045, wet: 0.6,
    });
  }

  function heatTick() {
    if (activeVoices > MAX_VOICES) return;
    // dry: no reverb send - close, clinical, gentle
    playNoise({
      attack: 0.001, decay: 0.02, peak: 0.02 + 0.02 * heatFrac,
      filterType: 'bandpass', filterFreq: rand(3600, 4600), filterQ: 4.0,
    });
  }

  function bubbleBlip() {
    if (activeVoices > MAX_VOICES) return;
    const f = rand(240, 420);
    playTone({
      type: 'sine', freq: f, endFreq: f * rand(1.5, 2.1),
      attack: 0.01, decay: rand(0.1, 0.2), peak: 0.05,
      filterFreq: 900, wet: 0.3,
    });
  }

  function blockedKnock() {
    // movement refused by missing gear: one dull, patient knock
    playTone({
      type: 'sine', freq: 150, endFreq: 95,
      attack: 0.004, decay: 0.12, peak: 0.06,
      filterFreq: 320, filterEnd: 140,
    });
  }

  function pingBlip() {
    const t = now();
    playTone({
      type: 'sine', freq: 1240, endFreq: 880, at: t,
      attack: 0.004, decay: 0.5, peak: 0.045,
      wet: 0.5, caveSend: 0.6,
    });
  }

  function assayTick() {
    const t = now();
    playNoise({
      at: t, attack: 0.002, decay: 0.03, peak: 0.03,
      filterType: 'bandpass', filterFreq: 1500, filterQ: 2.5,
    });
    playNoise({
      at: t + 0.12, attack: 0.002, decay: 0.03, peak: 0.022,
      filterType: 'bandpass', filterFreq: 1750, filterQ: 2.5,
    });
  }

  // ---- ambience ------------------------------------------------------------------
  function drip() {
    if (activeVoices > MAX_VOICES) return;
    const f = Math.max(500, rand(1500, 2500) - stratumIndex * 140);
    playTone({
      type: 'sine', freq: f * 1.15, endFreq: f,
      attack: 0.003, decay: 0.05, peak: 0.05,
      caveSend: 0.9, wet: 0.9,
    });
  }

  function rumble() {
    if (activeVoices > MAX_VOICES) return;
    // distant settling: a slow lowpassed noise swell, 2-4s
    const dur = rand(2, 4);
    const t = now();
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    src.loop = true;
    src.playbackRate.value = 0.7;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = rand(70, 150) - stratumIndex * 6;
    f.Q.value = 0.6;
    const g = ctx.createGain();
    const peak = rand(0.04, 0.07);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(peak, t + dur * 0.4);
    g.gain.linearRampToValueAtTime(0.0001, t + dur);
    const s = mkGain(0.35);
    src.connect(f);
    f.connect(g);
    g.connect(busIn);
    g.connect(s);
    s.connect(sendWet);
    src.start(t);
    src.stop(t + dur + 0.05);
    reap(src, [src, f, g, s]);
  }

  function deepTone() {
    // The Silence: one rare deep tone, given all the space in the world
    playTone({
      type: 'sine', freq: midiHz(currentRoot - 12),
      attack: 1.2, decay: 3.8, peak: 0.06, wet: 0.7,
    });
  }

  function playAmbient() {
    if (!currentStratum) return;
    if (currentStratum.key === 'silence') {
      deepTone();
      return;
    }
    const dripProb = MS.util.clamp((currentStratum.caveScale || 0.3) * 1.5, 0.25, 0.75);
    if (Math.random() < dripProb) drip();
    else rumble();
  }

  function nextAmbInterval() {
    if (currentStratum && currentStratum.key === 'silence') return rand(18, 45);
    return rand(6, 20);
  }

  // ---- state / stratum -------------------------------------------------------------
  function applyState(state) {
    const t = now();
    let droneLv = 0, windLv = 0, duck = 1.0;
    if (state === 'run') { droneLv = 1.0; }
    else if (state === 'levelup') { droneLv = 1.0; duck = 0.55; } // bed continues, ducked
    else if (state === 'paused') { droneLv = 1.0; duck = 0.55; }
    else if (state === 'camp') { windLv = 0.045; }
    else if (state === 'title') { droneLv = 0.2; windLv = 0.035; } // drones nearly silent
    ramp(droneBus.gain, droneLv, t, 2.0);
    ramp(windLevel.gain, windLv, t, 2.5);
    ramp(duckGain.gain, duck, t, 0.5);
  }

  // Everything run-scoped goes quiet/open: combo layers, shimmer, heat
  // ticking, water/gas filters. Called on run end and on leaving run states.
  function resetRunAudio() {
    setMusicTier(0);
    stopShimmer(0.6);
    heatFrac = 0;
    heatTimer = 0;
    lampActive = false;
    underwater = false;
    if (ready) {
      const t = now();
      ramp(waterLP.frequency, LP_OPEN, t, 0.5);
      ramp(gasLP.frequency, LP_OPEN, t, 0.5);
    }
  }

  function findStratumIndex(stratum) {
    const list = MS.config.strata;
    for (let i = 0; i < list.length; i++) if (list[i].key === stratum.key) return i;
    return 0;
  }

  // ---- thumper polling (no dedicated event; MS.player exposes last pulse) -----------
  function pollThumper() {
    if (gameState !== 'run') return;
    const p = window.MS && MS.player && typeof MS.player.thumperPulse === 'function';
    if (!p) return;
    let pulse = null;
    try { pulse = MS.player.thumperPulse(); } catch (e) { return; }
    if (!pulse || typeof pulse.t !== 'number') { lastThumperT = null; return; }
    const fresh = pulse.t < 0.2 && (lastThumperT === null || pulse.t < lastThumperT);
    if (fresh) {
      const t = now();
      if (t - lastBoomAt > 1.2) {
        lastBoomAt = t;
        thumperBoom();
      }
    }
    lastThumperT = pulse.t;
  }

  // ---- public API ----------------------------------------------------------------------
  function init() {
    if (ready) {
      if (ctx && ctx.state === 'suspended') {
        ctx.resume().catch(function () { /* browser will retry on next gesture */ });
      }
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) {
      MS.log('error', COMP, 'WebAudio unavailable; audio disabled');
      return;
    }
    try {
      ctx = new AC();
    } catch (e) {
      MS.log('error', COMP, 'AudioContext creation failed', { err: String(e) });
      ctx = null;
      return;
    }
    if (ctx.state === 'suspended') {
      ctx.resume().catch(function () { /* first gesture will resume */ });
    }
    try {
      buildGraph();
    } catch (e) {
      MS.log('error', COMP, 'graph build failed', { err: String(e) });
      ctx = null;
      return;
    }
    ready = true;
    if (!currentStratum && MS.config.strata) currentStratum = MS.config.strata[0];
    if (currentStratum) {
      currentRoot = currentStratum.root;
      stratumIndex = findStratumIndex(currentStratum);
      crossfadeDrone(currentStratum);
    }
    applyState(gameState);
    ambTimer = nextAmbInterval();
    MS.log('info', COMP, 'init', { sampleRate: ctx.sampleRate, volume: volume, state: gameState });
  }

  function update(dt) {
    if (!ready) return;
    if (!(dt > 0)) return;
    if (dt > 0.25) dt = 0.25;

    pollThumper();

    const inRunBed = gameState === 'run' || gameState === 'levelup';

    if (inRunBed) {
      // sparse ambience continues under the card panel - the bed never stops
      ambTimer -= dt;
      if (ambTimer <= 0) {
        playAmbient();
        ambTimer = nextAmbInterval();
      }

      // percussion layer: sparse hits on the internal ~70bpm 8th grid
      if (percOn) {
        const t = now();
        if (percNext < t - 1.0) percNext = t + 0.1; // tab stall: re-sync
        while (percNext < t + 0.12) {
          percHit(percNext, percStep);
          percStep = (percStep + 1) % 8;
          percNext += PERC_STEP;
        }
      }

      // slow bubbles while submerged
      if (underwater) {
        bubbleTimer -= dt;
        if (bubbleTimer <= 0) {
          bubbleBlip();
          bubbleTimer = rand(1.2, 3.4);
        }
      }
    }

    if (gameState === 'run') {
      if (lampActive) {
        lampTimer -= dt;
        if (lampTimer <= 0) {
          lampPulse();
          lampTimer = 2.6;
        }
      }
      // gentle dry heat ticking driven by the LIVE heat meter, so the geiger
      // never falls silent while the danger persists ('heatWarn' only primes
      // the immediate first tick); rate/level scale with the actual fraction
      let liveHeat = 0;
      const ps = MS.player && MS.player.state;
      if (ps && typeof ps.heat === 'number' && isFinite(ps.heat)) liveHeat = ps.heat;
      if (liveHeat > 0.5) {
        heatFrac = clamp01(liveHeat);
        heatTimer -= dt;
        if (heatTimer <= 0) {
          heatTick();
          const urgency = clamp01((heatFrac - 0.4) / 0.6);
          heatTimer = MS.util.lerp(1.15, 0.32, urgency) * rand(0.75, 1.3);
        }
      }
    } else if (gameState === 'camp') {
      boxTimer -= dt;
      if (boxTimer <= 0) {
        musicBoxNote();
        boxTimer = rand(9, 26);
      }
    }
  }

  function setStratum(stratum) {
    if (!stratum || typeof stratum.root !== 'number') {
      MS.log('warn', COMP, 'setStratum: invalid stratum', { stratum: stratum && stratum.key });
      return;
    }
    const changed = !currentStratum || currentStratum.key !== stratum.key;
    currentStratum = stratum;
    currentRoot = stratum.root;
    stratumIndex = findStratumIndex(stratum);
    if (!ready || !changed) return;
    crossfadeDrone(stratum);
    MS.log('debug', COMP, 'stratum crossfade', { key: stratum.key, root: stratum.root });
  }

  function setState(state) {
    if (state === gameState) return;
    const prev = gameState;
    gameState = state;
    if (!ready) return;
    applyState(state);
    if (state === 'camp') boxTimer = rand(6, 14);
    if (state === 'run' && prev !== 'levelup' && prev !== 'paused') ambTimer = rand(4, 9);
    // leaving the run entirely (not just an overlay) clears run-scoped audio
    if ((state === 'camp' || state === 'title') &&
        (prev === 'run' || prev === 'levelup' || prev === 'paused')) {
      resetRunAudio();
    }
    MS.log('debug', COMP, 'state', { from: prev, to: state });
  }

  function setVolume(v) {
    volume = clamp01(typeof v === 'number' ? v : 0.7);
    if (!ready) return;
    ramp(masterGain.gain, volume * 0.85, now(), 0.06); // 0.85 = headroom, see buildGraph
  }

  // ---- events (subscribed at load; every handler guards on ready) -----------------------
  MS.events.on('orePickup', function (d) {
    if (!ready || !d) return;
    // qty 0 (cargo full) still advances the combo - keep the melody singing
    var c = d.combo;
    orePluck(d.oreId, (c && typeof c === 'object') ? c.count : c);
  });

  MS.events.on('comboTier', function (d) {
    if (!ready || !d) return;
    setMusicTier(d.tier);
  });

  MS.events.on('comboBreak', function () {
    if (!ready) return;
    comboThud();
    setMusicTier(0); // the layers fall away; the silence lands
  });

  MS.events.on('dig', function (d) {
    if (!ready) return;
    const t = now();
    if (t - lastDigAt < DIG_MIN_GAP) return;
    lastDigAt = t;
    digTick(d && d.mat);
  });

  MS.events.on('break', function (d) {
    if (!ready) return;
    const t = now();
    if (t - lastBreakAt < 0.055) return;
    lastBreakAt = t;
    breakThump(d && d.mat);
  });

  MS.events.on('levelUp', function () {
    if (!ready) return;
    levelSting();
  });

  MS.events.on('cardPicked', function () {
    if (!ready) return;
    cardResolve();
  });

  MS.events.on('overdriveReady', function () {
    if (!ready) return;
    startShimmer();
  });

  MS.events.on('overdrive', function () {
    if (!ready) return;
    stopShimmer(0.15);
    overdriveBoom();
  });

  MS.events.on('waterEnter', function () {
    if (!ready) return;
    underwater = true;
    bubbleTimer = rand(0.4, 1.0);
    ramp(waterLP.frequency, 600, now(), 0.5);
  });

  MS.events.on('waterExit', function () {
    if (!ready) return;
    underwater = false;
    ramp(waterLP.frequency, LP_OPEN, now(), 0.5);
  });

  MS.events.on('gasEnter', function () {
    if (!ready) return;
    ramp(gasLP.frequency, 4200, now(), 0.4); // slight high-end muffle
  });

  MS.events.on('gasExit', function () {
    if (!ready) return;
    ramp(gasLP.frequency, LP_OPEN, now(), 0.4);
  });

  MS.events.on('heatWarn', function (d) {
    if (!ready) return;
    // update() reads the live meter for the ongoing tick; the warn just makes
    // sure the first tick of a fresh crossing lands immediately
    heatFrac = clamp01(d && typeof d.frac === 'number' ? d.frac : 0.5);
    heatTimer = 0;
  });

  MS.events.on('waterBlocked', function () {
    if (!ready) return;
    const t = now();
    if (t - lastBlockedAt < 1.2) return;
    lastBlockedAt = t;
    blockedKnock();
  });

  MS.events.on('lavaBlocked', function () {
    if (!ready) return;
    const t = now();
    if (t - lastBlockedAt < 1.2) return;
    lastBlockedAt = t;
    blockedKnock();
  });

  MS.events.on('landmarkFound', function (d) {
    if (!ready) return;
    landmarkMotif(d && d.kind);
    MS.log('debug', COMP, 'landmark motif', { kind: d && d.kind });
  });

  MS.events.on('cacheOpen', function () {
    if (!ready) return;
    cacheThunk();
  });

  MS.events.on('build', function () {
    if (!ready) return;
    hammerBell(57 + 12); // warm bell on the camp root
  });

  MS.events.on('gearCrafted', function () {
    if (!ready) return;
    hammerBell(57 + 19); // a fifth higher - something new to carry
  });

  MS.events.on('trade', function () {
    if (!ready) return;
    chime([0, 5], currentRoot + 24, 0.03);
  });

  MS.events.on('podSent', function () {
    if (!ready) return;
    podSound();
  });

  MS.events.on('objectiveDone', function () {
    if (!ready) return;
    chime([0, 4, 7], currentRoot + 24, 0.045);
  });

  MS.events.on('discovery', function () {
    if (!ready) return;
    chime([0, 7, 12], currentRoot + 24, 0.06);
  });

  MS.events.on('assay', function () {
    if (!ready) return;
    assayTick();
  });

  MS.events.on('ping', function () {
    if (!ready) return;
    pingBlip();
  });

  MS.events.on('lampLow', function () {
    if (!ready) return;
    lampActive = true;
    lampTimer = 0; // first pulse immediately
  });

  MS.events.on('runStart', function () {
    lastThumperT = null;
    lastBlockedAt = -10;
    if (!ready) return;
    resetRunAudio();
    ambTimer = rand(4, 9);
  });

  MS.events.on('runEnd', function (d) {
    if (!ready) return;
    const reason = d && d.reason;
    resetRunAudio();
    if (reason === 'heat') {
      recallWhoosh(); // the suit pulling you home
      setTimeout(function () { if (ready) resolveChord(); }, 900);
    } else {
      resolveChord();
    }
  });

  MS.events.on('stratumEnter', function (d) {
    if (!d || !d.stratum) return;
    setStratum(d.stratum); // idempotent; safe alongside a direct main.js call
    if (!ready) return;
    stratumBell(d.stratum.root);
  });

  return { init, update, setStratum, setState, setVolume };
})();
