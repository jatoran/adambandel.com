// HOLLOW MOUNTAIN - shared utilities: RNG, noise, events, structured logging.
'use strict';
window.MS = window.MS || {};

MS.util = (function () {
  function mulberry32(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  // Deterministic 2D hash -> [0,1). Stable across sessions for a given seed.
  function hash2(seed, x, y) {
    let h = seed ^ Math.imul(x, 374761393) ^ Math.imul(y, 668265263);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  // Smooth value noise in [0,1). scale = feature size in tiles.
  function noise2(seed, x, y, scale) {
    const fx = x / scale, fy = y / scale;
    const x0 = Math.floor(fx), y0 = Math.floor(fy);
    const tx = fx - x0, ty = fy - y0;
    const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
    const a = hash2(seed, x0, y0), b = hash2(seed, x0 + 1, y0);
    const c = hash2(seed, x0, y0 + 1), d = hash2(seed, x0 + 1, y0 + 1);
    return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
  }

  const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);
  const lerp = (a, b, t) => a + (b - a) * t;

  // Parse '#rrggbb' -> [r,g,b]; mix two hex colors.
  function hexRgb(hex) {
    return [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
  }
  function mixHex(h1, h2, t) {
    const a = hexRgb(h1), b = hexRgb(h2);
    const r = Math.round(lerp(a[0], b[0], t)), g = Math.round(lerp(a[1], b[1], t)), bl = Math.round(lerp(a[2], b[2], t));
    return `rgb(${r},${g},${bl})`;
  }

  return { mulberry32, hash2, noise2, clamp, lerp, hexRgb, mixHex };
})();

// Tiny pub/sub bus. Event names used across the game (payloads in parens):
//   'dig'            ({x, y, mat})              a tile takes damage this frame
//   'break'          ({x, y, mat, oreId, vein}) tile destroyed
//   'orePickup'      ({oreId, qty, combo:{count,mult}, xp, x, y}) ore collected (qty 0 if cargo full)
//   'xp'             ({amount, total, level, next}) XP gained (next = xp needed for next level)
//   'levelUp'        ({level, choices})         choices: array of card/evolution keys; world freezes
//   'cardPicked'     ({key, stacks, isEvolution})
//   'comboUp'        ({count, mult, oreId})     chain extended
//   'comboBreak'     ({count})                  chain lost
//   'comboTier'      ({tier})                   music tier changed (0..4)
//   'overdriveReady' ({})                       Overdrive charged
//   'overdrive'      ({x, y, radius})           Overdrive released
//   'stratumEnter'   ({stratum})                player crossed into a stratum
//   'lampLow'        ({})                       oil dropped below threshold
//   'runStart'       ({depth, seed})
//   'runEnd'         ({reason, haul, depth, level, stats}) reason: 'manual'|'oil'|'heat'; haul: {oreKey: qty}
//   'heatWarn'       ({frac})                   heat meter fraction while filling
//   'waterEnter'/'waterExit'   ({})             player submerged state (audio lowpass, render tint)
//   'gasEnter'/'gasExit'       ({})             player inside gas (blur + no combo without filter)
//   'waterBlocked'/'lavaBlocked' ({x, y})       movement refused by missing gear
//   'landmarkFound'  ({kind, x, y})             first sighting of a feature this run
//   'cacheOpen'      ({x, y})                   supply cache broken: free card pick + materials
//   'podSent'        ({materials})              Pulley Line pod banked cargo mid-run
//   'build'          ({key, level})             building built/upgraded
//   'gearCrafted'    ({key})
//   'trade'          ({from, to, qty, rate})       qty received (always 1); rate = units of `from` given
//   'objectiveDone'  ({kind, reward})
//   'discovery'      ({oreId})                  first time an ore is ever collected
//   'assay'          ({result})                 assay performed
//   'ping'           ({echoes})                 seismic ping performed
//   'toast'          ({text, kind})             UI flavor/notice line
MS.events = (function () {
  const map = new Map();
  return {
    on(name, fn) {
      if (!map.has(name)) map.set(name, []);
      map.get(name).push(fn);
    },
    emit(name, data) {
      const fns = map.get(name);
      if (!fns) return;
      for (const fn of fns) {
        try { fn(data); } catch (e) { MS.log('error', 'events', `handler for ${name} threw`, { err: String(e) }); }
      }
    },
  };
})();

// Structured logger. Ring buffer in memory; tail persisted to localStorage
// (size-bounded rollover per config); exportable from the options menu.
// Usage: MS.log('info'|'warn'|'error'|'debug', component, message, data?)
MS.log = (function () {
  const ring = [];
  let seq = 0;
  function log(level, component, msg, data) {
    const entry = { t: new Date().toISOString(), seq: seq++, level, component, msg };
    if (data !== undefined) entry.data = data;
    ring.push(entry);
    const cap = (MS.config && MS.config.logRing) || 2000;
    if (ring.length > cap) ring.splice(0, ring.length - cap);
    if (level === 'error' || level === 'warn') {
      // eslint-disable-next-line no-console
      console[level === 'error' ? 'error' : 'warn'](`[${component}] ${msg}`, data || '');
    }
  }
  log.flush = function () {
    try {
      const keep = (MS.config && MS.config.logPersist) || 400;
      localStorage.setItem(MS.config.logKey, JSON.stringify(ring.slice(-keep)));
    } catch (e) { /* storage full: drop persisted logs, keep playing */ }
  };
  log.export = function () {
    return ring.map(e => JSON.stringify(e)).join('\n');
  };
  log.ring = ring;
  window.addEventListener('error', (ev) => {
    log('error', 'window', ev.message, { src: ev.filename, line: ev.lineno });
    log.flush();
  });
  return log;
})();
