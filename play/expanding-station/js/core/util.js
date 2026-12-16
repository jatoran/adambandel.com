/* Math, deterministic RNG and color helpers shared by every style. */
(function () {
  'use strict';

  const SS = (window.SS = window.SS || {});

  const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smoothstep = (e0, e1, x) => {
    const t = clamp((x - e0) / (e1 - e0), 0, 1);
    return t * t * (3 - 2 * t);
  };
  const fract = (x) => x - Math.floor(x);

  const ease = {
    outCubic: (t) => 1 - Math.pow(1 - t, 3),
    inCubic: (t) => t * t * t,
    inOutCubic: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    outBack: (t) => {
      const c1 = 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    },
    outBounce: (t) => {
      const n1 = 7.5625;
      const d1 = 2.75;
      if (t < 1 / d1) return n1 * t * t;
      if (t < 2 / d1) return n1 * (t -= 1.5 / d1) * t + 0.75;
      if (t < 2.5 / d1) return n1 * (t -= 2.25 / d1) * t + 0.9375;
      return n1 * (t -= 2.625 / d1) * t + 0.984375;
    },
  };

  /* Integer hash (deterministic per-position randomness without state). */
  function hash(...ints) {
    let h = 0x811c9dc5;
    for (let i = 0; i < ints.length; i++) {
      h ^= ints[i] | 0;
      h = Math.imul(h, 0x01000193);
      h ^= h >>> 15;
      h = Math.imul(h, 0x2c1b3c6d);
      h ^= h >>> 12;
    }
    return (h >>> 0) / 4294967296;
  }

  /* mulberry32 PRNG with convenience helpers. */
  function rng(seed) {
    let s = seed >>> 0;
    const next = function () {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    next.range = (a, b) => a + (b - a) * next();
    next.int = (a, b) => a + Math.floor(next() * (b - a + 1));
    next.pick = (arr) => arr[Math.floor(next() * arr.length)];
    next.chance = (p) => next() < p;
    return next;
  }

  /*
   * Serializable PRNG for simulation state: the whole generator is one uint32 (`s`), so saving
   * `rand.s` and restoring it reproduces the sequence exactly.
   */
  class Rand {
    constructor(seed) {
      this.s = seed >>> 0;
    }

    next() {
      this.s = (this.s + 0x6d2b79f5) >>> 0;
      let t = this.s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    }

    range(a, b) {
      return a + (b - a) * this.next();
    }

    int(a, b) {
      return a + Math.floor(this.next() * (b - a + 1));
    }

    pick(arr) {
      return arr[Math.floor(this.next() * arr.length)];
    }

    chance(p) {
      return this.next() < p;
    }
  }

  /* ---- colors ---- */

  const hexCache = new Map();
  function hex2rgb(hex) {
    let v = hexCache.get(hex);
    if (v) return v;
    let h = hex.replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    v = [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    hexCache.set(hex, v);
    return v;
  }

  function rgb2hex(r, g, b) {
    const c = (x) => clamp(Math.round(x), 0, 255).toString(16).padStart(2, '0');
    return '#' + c(r) + c(g) + c(b);
  }

  function mix(a, b, t) {
    const A = hex2rgb(a);
    const B = hex2rgb(b);
    return rgb2hex(lerp(A[0], B[0], t), lerp(A[1], B[1], t), lerp(A[2], B[2], t));
  }

  function shade(hex, f) {
    const A = hex2rgb(hex);
    return rgb2hex(A[0] * f, A[1] * f, A[2] * f);
  }

  /* Hue-shifted shading: darker shades drift toward cool purple, lighter toward warm, as pixel artists do. */
  function ramp(hex, k) {
    if (k === 0) return hex;
    if (k < 0) return mix(shade(hex, 1 + k * 0.42), '#1a1030', -k * 0.18);
    return mix(hex, '#fff4dc', k * 0.32);
  }

  function rgba(hex, a) {
    const A = hex2rgb(hex);
    return `rgba(${A[0]},${A[1]},${A[2]},${a})`;
  }

  /* Normal-map color. Screen space: +x right, +y down, +z toward viewer. */
  const normalCache = new Map();
  function nrm(x, y, z) {
    const len = Math.hypot(x, y, z) || 1;
    const r = Math.round((x / len) * 127.5 + 127.5);
    const g = Math.round((y / len) * 127.5 + 127.5);
    const b = Math.round((z / len) * 127.5 + 127.5);
    const key = (r << 16) | (g << 8) | b;
    let s = normalCache.get(key);
    if (!s) {
      s = `rgb(${r},${g},${b})`;
      normalCache.set(key, s);
    }
    return s;
  }
  const NORMAL_NONE = 'rgb(128,128,128)';

  /* Light color in "light units": 1.0 = neutral (albedo unchanged); the light buffer stores units / 2. */
  function lightCss(r, g, b) {
    return `rgb(${clamp(Math.round(r * 127.5), 0, 255)},${clamp(Math.round(g * 127.5), 0, 255)},${clamp(Math.round(b * 127.5), 0, 255)})`;
  }

  SS.util = {
    clamp,
    lerp,
    smoothstep,
    fract,
    ease,
    hash,
    rng,
    Rand,
    hex2rgb,
    rgb2hex,
    mix,
    shade,
    ramp,
    rgba,
    nrm,
    NORMAL_NONE,
    lightCss,
    TAU: Math.PI * 2,
  };
})();
