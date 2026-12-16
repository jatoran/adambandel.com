// HOLLOW MOUNTAIN v2 - renderer (MS.render).
// Owns the canvas: DPR-crisp glyph grid, smooth camera, warm lamp light with
// organic flicker, explored-memory darkness, particles, sense overlays,
// auto-tool visuals, fluids (water / lava / gas), landmark treatments
// (diamond cavern glitter, vault runes, cache glint, crevasse fog),
// gravity-era player (squash, glide, dash, grapnel), overdrive bursts,
// and the surface settlement - the save file made visible at dusk.
// The darkness is the canvas; the lamp is the subject.
'use strict';
window.MS = window.MS || {};

MS.render = (function () {
  const cfg = MS.config;
  const { clamp, lerp, hash2, noise2, hexRgb } = MS.util;

  // ------------------------------------------------------------ core state
  let canvas = null, ctx = null;
  let dpr = 1, vw = 0, vh = 0;         // viewport in CSS px
  const cell = cfg.tile.size;          // px per tile
  let tileFont = '', textFont = '', smallFont = '';

  let camX = cfg.world.campX + 0.5, camY = -4;
  let camSnap = true;                  // snap camera to player next frame
  let shakeMag = 0;
  let tNow = 0;
  let lastState = null;
  let pausedDimmed = false;
  let lastErrT = -10;

  // glyph per material (index by mat id; 7 = cache crate, 8 = vault door)
  const MAT_GLYPH = [' ', '░', '░', '▒', '▒', '▓', '█', '▣', '▓'];
  const CRACK_GLYPHS = ['∙', 'x', '✶']; // light -> heavy damage
  const RUNES = ['Ξ', 'Ψ', 'Λ', 'Δ', 'Φ', 'Ж'];

  // ------------------------------------------------------------ explored memory
  const EX = { w: 0, h: 0, bits: null };
  function exMark(x, y) {
    if (x < 0 || y < 0 || x >= EX.w || y >= EX.h) return;
    const i = y * EX.w + x;
    EX.bits[i >> 3] |= (1 << (i & 7));
  }
  function exHas(x, y) {
    if (x < 0 || y < 0 || x >= EX.w || y >= EX.h) return false;
    const i = y * EX.w + x;
    return (EX.bits[i >> 3] & (1 << (i & 7))) !== 0;
  }
  function exReset() { if (EX.bits) EX.bits.fill(0); }

  // ------------------------------------------------------------ palette blending
  // Current blended palette as float RGB triplets; lerps over ~2s on crossings.
  const stratPal = new Map();          // stratum key -> parsed {bg,fog,accent,rock[3]}
  function parsePal(p) {
    return { bg: hexRgb(p.bg), fog: hexRgb(p.fog), accent: hexRgb(p.accent), rock: p.rock.map(hexRgb) };
  }
  const palCur = { bg: [0, 0, 0], fog: [0, 0, 0], accent: [0, 0, 0], rock: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] };
  const palFrom = { bg: [0, 0, 0], fog: [0, 0, 0], accent: [0, 0, 0], rock: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] };
  let palTo = null, palT = 1, palKey = null;

  function copyPal(dst, src) {
    for (let k = 0; k < 3; k++) {
      dst.bg[k] = src.bg[k]; dst.fog[k] = src.fog[k]; dst.accent[k] = src.accent[k];
      dst.rock[0][k] = src.rock[0][k]; dst.rock[1][k] = src.rock[1][k]; dst.rock[2][k] = src.rock[2][k];
    }
  }
  function getPal(stratum) {
    let p = stratPal.get(stratum.key);
    if (!p) { p = parsePal(stratum.palette); stratPal.set(stratum.key, p); }
    return p;
  }
  function updatePalette(dt, stratum) {
    const p = getPal(stratum);
    if (stratum.key !== palKey) {
      if (palKey === null) { copyPal(palCur, p); palT = 1; }
      else {
        copyPal(palFrom, palCur);
        palT = 0;
        MS.log('debug', 'render', 'palette shift', { to: stratum.key });
      }
      palKey = stratum.key;
      palTo = p;
    }
    if (palT < 1 && palTo) {
      palT = Math.min(1, palT + dt / 2);
      const k = palT * palT * (3 - 2 * palT);
      for (let c = 0; c < 3; c++) {
        palCur.bg[c] = lerp(palFrom.bg[c], palTo.bg[c], k);
        palCur.fog[c] = lerp(palFrom.fog[c], palTo.fog[c], k);
        palCur.accent[c] = lerp(palFrom.accent[c], palTo.accent[c], k);
        for (let r = 0; r < 3; r++) palCur.rock[r][c] = lerp(palFrom.rock[r][c], palTo.rock[r][c], k);
      }
    }
  }
  function rgbStr(a, m) {
    m = m === undefined ? 1 : m;
    return 'rgb(' + Math.round(clamp(a[0] * m, 0, 255)) + ',' + Math.round(clamp(a[1] * m, 0, 255)) + ',' + Math.round(clamp(a[2] * m, 0, 255)) + ')';
  }

  // ------------------------------------------------------------ per-frame rock LUT + buckets
  // Quantized (rockColorIndex x lightLevel) -> fillStyle string, rebuilt each
  // frame from the blended palette so fillStyle churn stays tiny and batched.
  const LQ = 14;
  const lutCols = new Array(3 * LQ);   // glyph colors
  const lutFill = new Array(3 * LQ);   // cell-rect rock-mass colors (~38% of glyph)
  const memCols = new Array(3);
  let memFill = '#000';                // single calibrated memory rect shade
  const buckets = [];                  // [glyph, sx, sy, ...] per LUT slot
  for (let i = 0; i < 3 * LQ; i++) buckets.push([]);
  const memBuckets = [[], [], []];
  const WARM_TINT = [255, 196, 118];
  const COLD_TINT = [148, 172, 228];
  const WATER_TINT = [96, 190, 178];   // submerged blue-green cast
  const FILL_MUL = 0.38;               // rock-mass rect brightness vs glyph

  function updateLut(coldMix, waterMix) {
    waterMix = waterMix || 0;
    const t0 = WARM_TINT, t1 = COLD_TINT;
    let tr = lerp(t0[0], t1[0], coldMix), tg = lerp(t0[1], t1[1], coldMix), tb = lerp(t0[2], t1[2], coldMix);
    if (waterMix > 0) {
      tr = lerp(tr, WATER_TINT[0], waterMix);
      tg = lerp(tg, WATER_TINT[1], waterMix);
      tb = lerp(tb, WATER_TINT[2], waterMix);
    }
    for (let ci = 0; ci < 3; ci++) {
      const base = palCur.rock[ci];
      for (let q = 0; q < LQ; q++) {
        const b = q / (LQ - 1);
        const lum = 0.22 + 0.78 * b;
        const w = (0.20 + 0.14 * waterMix) * b;
        const r = clamp(base[0] * lum + tr * w, 0, 255);
        const g = clamp(base[1] * lum + tg * w, 0, 255);
        const bl = clamp(base[2] * lum + tb * w, 0, 255);
        lutCols[ci * LQ + q] = 'rgb(' + Math.round(r) + ',' + Math.round(g) + ',' + Math.round(bl) + ')';
        lutFill[ci * LQ + q] = 'rgb(' + Math.round(r * FILL_MUL) + ',' + Math.round(g * FILL_MUL) + ',' + Math.round(bl * FILL_MUL) + ')';
      }
      memCols[ci] = rgbStr(base, 0.30);   // memory glyph texture
    }
    // Explored memory mass: one uniform faint shade so every stratum's memory
    // reads the same regardless of glyph coverage (░ vs █).
    const mb = palCur.rock[1], mf = palCur.fog;
    memFill = 'rgb(' +
      Math.round(clamp(mb[0] * 0.16 + mf[0] * 0.6, 0, 255)) + ',' +
      Math.round(clamp(mb[1] * 0.16 + mf[1] * 0.6, 0, 255)) + ',' +
      Math.round(clamp(mb[2] * 0.16 + mf[2] * 0.6, 0, 255)) + ')';
  }

  // reusable per-frame scratch lists (cleared, never reallocated)
  const crackList = [];   // [glyph, sx, sy, alpha, ...]
  const traceList = [];   // [sx, sy, alpha, size, color, ...]
  const oreDraw = [];     // [glyph, color, sx, sy, light, ...]
  const memOre = [];      // [glyph, color, sx, sy, ...]
  const waterList = [];   // [sx, sy, light, x, y, surface, ...]
  const memWater = [];    // [sx, sy, x, y, ...]
  const lavaList = [];    // [sx, sy, x, y, ...]
  const gasList = [];     // [sx, sy, light, x, y, ...]
  const cacheList = [];   // [sx, sy, light, x, y, ...]
  const vaultList = [];   // [sx, sy, light, x, y, ...]
  const glitterList = []; // [sx, sy, alpha, ...] diamond-cavern twinkles
  const exposedVeins = new Set();  // vein ids with an exposed tile this frame

  // ------------------------------------------------------------ sprites (glow, vignette, grain)
  let glowWarm = null, glowCold = null, glowEmber = null;
  let vigCanvas = null, gasVigCanvas = null, grainCanvas = null;

  function makeGlow(r, g, b) {
    const c = document.createElement('canvas');
    c.width = 256; c.height = 256;
    const g2 = c.getContext('2d');
    const grad = g2.createRadialGradient(128, 128, 0, 128, 128, 128);
    grad.addColorStop(0, 'rgba(' + r + ',' + g + ',' + b + ',0.85)');
    grad.addColorStop(0.35, 'rgba(' + r + ',' + g + ',' + b + ',0.32)');
    grad.addColorStop(0.7, 'rgba(' + r + ',' + g + ',' + b + ',0.08)');
    grad.addColorStop(1, 'rgba(' + r + ',' + g + ',' + b + ',0)');
    g2.fillStyle = grad;
    g2.fillRect(0, 0, 256, 256);
    return c;
  }
  function makeGrain() {
    const c = document.createElement('canvas');
    c.width = 320; c.height = 320;
    const g2 = c.getContext('2d');
    const img = g2.createImageData(320, 320);
    const d = img.data;
    for (let i = 0; i < d.length; i += 4) {
      const v = (Math.random() * 255) | 0;
      d[i] = v; d[i + 1] = v; d[i + 2] = v; d[i + 3] = 13;
    }
    g2.putImageData(img, 0, 0);
    return c;
  }
  function makeVignette() {
    const c = document.createElement('canvas');
    c.width = Math.max(2, vw); c.height = Math.max(2, vh);
    const g2 = c.getContext('2d');
    const cx = vw / 2, cy = vh / 2;
    const rOut = Math.hypot(cx, cy) * 1.06;
    const grad = g2.createRadialGradient(cx, cy, Math.min(vw, vh) * 0.26, cx, cy, rOut);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.55, 'rgba(0,0,0,0.22)');
    grad.addColorStop(1, 'rgba(0,0,0,0.94)');
    g2.fillStyle = grad;
    g2.fillRect(0, 0, vw, vh);
    return c;
  }
  // Soft colored vignette (the "blur" of unfiltered gas): pale-green fringe
  // that eats the edges of vision without a costly canvas filter.
  function makeGasVignette() {
    const c = document.createElement('canvas');
    c.width = Math.max(2, vw); c.height = Math.max(2, vh);
    const g2 = c.getContext('2d');
    const cx = vw / 2, cy = vh / 2;
    const rOut = Math.hypot(cx, cy) * 1.02;
    const grad = g2.createRadialGradient(cx, cy, Math.min(vw, vh) * 0.16, cx, cy, rOut);
    grad.addColorStop(0, 'rgba(150,214,164,0)');
    grad.addColorStop(0.45, 'rgba(150,214,164,0.10)');
    grad.addColorStop(0.75, 'rgba(140,205,150,0.30)');
    grad.addColorStop(1, 'rgba(120,190,130,0.55)');
    g2.fillStyle = grad;
    g2.fillRect(0, 0, vw, vh);
    return c;
  }

  function drawGlow(sprite, sx, sy, radiusPx, alpha) {
    if (alpha <= 0.002) return;
    ctx.globalAlpha = alpha;
    ctx.drawImage(sprite, sx - radiusPx, sy - radiusPx, radiusPx * 2, radiusPx * 2);
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------ particles (pooled)
  // kinds: 0 dust, 1 sparkle, 2 floatText, 3 drip, 4 ember (drifts up),
  //        5 smoke, 6 splash
  const P_MAX = 520;
  const parts = [];
  const pool = [];
  function pAlloc() { return pool.pop() || { kind: 0, x: 0, y: 0, vx: 0, vy: 0, life: 0, maxLife: 1, color: '#fff', text: '', size: 2, ph: 0 }; }
  function spawn(kind, x, y, vx, vy, life, color, text, size) {
    if (parts.length >= P_MAX) return null;
    const p = pAlloc();
    p.kind = kind; p.x = x; p.y = y; p.vx = vx; p.vy = vy;
    p.life = life; p.maxLife = life; p.color = color; p.text = text || '';
    p.size = size || 2; p.ph = Math.random() * 6.283;
    parts.push(p);
    return p;
  }
  function clearParticles() {
    while (parts.length) pool.push(parts.pop());
  }
  function updateParticles(dt) {
    const W = MS.world;
    for (let i = parts.length - 1; i >= 0; i--) {
      const p = parts[i];
      p.life -= dt;
      let dead = p.life <= 0;
      switch (p.kind) {
        case 0: // dust: puff out, settle
          p.vx *= (1 - 3.4 * dt); p.vy = p.vy * (1 - 2.0 * dt) + 2.4 * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          break;
        case 1: // sparkle: rise + wobble
          p.x += (p.vx + Math.sin(tNow * 3.1 + p.ph) * 0.35) * dt;
          p.y += p.vy * dt;
          break;
        case 2: // float text: drift up, ease out
          p.y += p.vy * dt; p.vy *= (1 - 1.6 * dt);
          break;
        case 3: // drip: fall until solid
          p.vy += 22 * dt;
          p.y += p.vy * dt;
          if (W && W.isSolid && W.isSolid(Math.floor(p.x), Math.floor(p.y + 0.2))) {
            for (let s = 0; s < 3; s++) {
              spawn(6, p.x, Math.floor(p.y) + 0.1, (Math.random() - 0.5) * 2.2, -Math.random() * 1.6, 0.3, p.color, '', 1);
            }
            dead = true;
          }
          break;
        case 4: // ember / bubble: drift up, wander
          p.x += (p.vx + Math.sin(tNow * 1.7 + p.ph) * 0.5) * dt;
          p.y += p.vy * dt;
          break;
        case 5: // smoke: rise slow, drift
          p.x += (p.vx + Math.sin(tNow * 0.6 + p.ph) * 0.18) * dt;
          p.y += p.vy * dt;
          break;
        case 6: // splash speck
          p.vy += 14 * dt;
          p.x += p.vx * dt; p.y += p.vy * dt;
          break;
      }
      if (dead) {
        const last = parts.pop();
        if (i < parts.length) parts[i] = last; // swap-remove: keep the array dense
        pool.push(p);
      }
    }
  }
  function drawParticles(originX, originY) {
    let anyText = false;
    for (let i = 0; i < parts.length; i++) {
      const p = parts[i];
      if (p.kind === 2) { anyText = true; continue; }
      const sx = p.x * cell + originX, sy = p.y * cell + originY;
      if (sx < -20 || sy < -20 || sx > vw + 20 || sy > vh + 20) continue;
      const f = p.life / p.maxLife;
      let a = f;
      if (p.kind === 1) a = Math.sin(Math.min(1, f) * Math.PI) * 0.9; // sparkle: in/out
      if (p.kind === 5) a = f * 0.16;
      if (p.kind === 4) a = f * 0.8;
      ctx.globalAlpha = clamp(a, 0, 1);
      ctx.fillStyle = p.color;
      const s = p.size;
      ctx.fillRect(sx - s / 2, sy - s / 2, s, s);
      if (p.kind === 1 && f > 0.3) { // sparkle cross glint
        ctx.globalAlpha = clamp(a * 0.5, 0, 1);
        ctx.fillRect(sx - s * 1.5, sy - 0.5, s * 3, 1);
        ctx.fillRect(sx - 0.5, sy - s * 1.5, 1, s * 3);
      }
    }
    if (anyText) {
      ctx.font = textFont;
      ctx.shadowColor = 'rgba(0,0,0,0.9)';
      ctx.shadowBlur = 4;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (p.kind !== 2) continue;
        const sx = p.x * cell + originX, sy = p.y * cell + originY;
        if (sx < -20 || sy < -20 || sx > vw + 20 || sy > vh + 20) continue; // offscreen cull
        const f = p.life / p.maxLife;
        ctx.globalAlpha = clamp(f < 0.35 ? f / 0.35 : 1, 0, 1);
        ctx.fillStyle = p.color;
        ctx.fillText(p.text, sx, sy);
      }
      ctx.shadowBlur = 0;
      ctx.font = tileFont;
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------ sense overlays
  const assayFx = { t: 999, richness: 0, dir: null, dist: null };
  const pingFx = { t: 999, px: 0, py: 0, echoes: null, maxR: 10 };
  const oreSense = { t: -1, list: null, r: 0 };
  let ambTimer = 2;
  let digDustGate = 0;

  // ------------------------------------------------------------ landmark feature cache
  // Fetched once per run from MS.world.features(); diamond and magma rects
  // bend the darkness rule, the crevasse rect gets its fog fade.
  let featsLoaded = false;
  let diaR = null, magR = null, crevR = null;
  function ensureFeatures() {
    if (featsLoaded) return;
    const W = MS.world;
    if (!W || typeof W.features !== 'function') return;
    featsLoaded = true;
    diaR = null; magR = null; crevR = null;
    try {
      const fs = W.features() || [];
      for (let i = 0; i < fs.length; i++) {
        const f = fs[i];
        if (!f) continue;
        // world publishes feature CENTERS: convert to a top-left rect
        const w = (f.w | 0) || 30, h = (f.h | 0) || 18;
        const r = { x: (f.x | 0) - (w >> 1), y: (f.y | 0) - (h >> 1), w, h };
        if (f.kind === 'diamond') diaR = r;
        else if (f.kind === 'magma') { magR = { x: r.x - 4, y: r.y - 4, w: r.w + 8, h: r.h + 8 }; }
        else if (f.kind === 'crevasse') crevR = r;
      }
      MS.log('info', 'render', 'features cached', {
        diamond: !!diaR, magma: !!magR, crevasse: !!crevR,
      });
    } catch (e) {
      MS.log('error', 'render', 'features() failed', { err: String(e) });
    }
  }

  // ------------------------------------------------------------ overdrive fx
  const ovFx = [];  // {t, x, y, r} active bursts (tiny, bounded)
  let floatFlip = false;  // alternate float-text side so rapid pickups fan out

  // ------------------------------------------------------------ player motion fx
  let prevGrounded = true, prevVy = 0, prevPX = null, prevPY = null;
  let squashT = 0;

  // ============================================================ THE CAMP
  // Per-building, per-level ASCII sprites. The settlement at dusk is the
  // meta-progression made visible: each upgrade changes the skyline.
  // Sprite sentinels: '.'/' ' empty; '{' warm window; '}' dim window;
  // '`' lantern; '*' beacon lamp; '^' chimney smoke point (invisible);
  // anything else is silhouette.
  const STAKE_ART = ['▫', '│'];
  const TENT_ART = ['.⌂.', '`..'];   // the miner's own tent: one warm light
  const TENT_DX = 31;                // east of Quarters, edge of camp

  const BUILDING_ART = {
    forge: [
      ['.^.', '.╻.', '▄▄▄', '█{█'],
      ['..^..', '..╻..', '.▄▄▄.', '██{██'],
      ['..^..', '..╻..', '.▄▄▄.', '▄███▄', '█{█{█'],
      ['..^....', '..╻....', '.▄▄▄▄▄.', '▄█████▄', '██{█{██'],
      ['.^...^.', '.╻...╻.', '.▄▄▄▄▄.', '▄█████▄', '██{█{██', '█{███{█'],
    ],
    workshop: [
      ['▄▄▄', '█{⊚'],
      ['..⊚..', '▄▄▄▄▄', '██{██'],
      ['..⊚..', '.▄▄▄.', '▄███▄', '█{█{█'],
      ['..⊚..', '.▄█▄.', '.█{█.', '▄███▄', '█{█}█'],
      ['..⊚..', '.▄█▄.', '.█{█.', '▄███▄', '██{██', '█{█{█'],
    ],
    suitlab: [
      ['▄▄▄', '█{◍'],
      ['.▄▄▄.', '▄█{█▄'],
      ['..◍..', '.▄▄▄.', '▄█{█▄'],
      ['..◍..', '.▄█▄.', '.█{█.', '▄███▄', '█{█}█'],
      ['.◍.◍.', '.▄█▄.', '.█{█.', '▄███▄', '█{█{█'],
    ],
    rigyard: [
      ['..∧..', '.╱.╲.', '╱█{█╲'],
      ['..∧..', '.╱.╲.', '╱...╲', '█▄{▄█'],
      ['...∧...', '..╱.╲..', '.╱...╲.', '╱..{..╲', '█▄▄{▄▄█'],
      ['...∧...', '..╱`╲..', '.╱...╲.', '╱..{..╲', '▄█▄▄▄█▄', '██{█{██'],
    ],
    surveyor: [
      ['.╱.', '▄▄▄', '█{█'],
      ['.╱.', '▄█▄', '█{█', '█}█'],
      ['..╱..', '.▄█▄.', '.█{█.', '▄█}█▄', '██{██'],
      ['..╱`.', '.▄█▄.', '.█{█.', '.█}█.', '▄███▄', '█{█{█'],
    ],
    // index 0 = unbuilt headframe (the shaft always exists); 1..5 = levels
    elevator: [
      ['╔═╦═╗', '║.┊.║', '║.┊.║'],
      ['..◎..', '╔═╬═╗', '║.┊.║', '║.┊.║'],
      ['..◎..', '╔═╬═╗', '║.┊.║', '╠═╬═╣', '║.┊.║'],
      ['..◎..', '╔═╬═╗', '║.┊.║', '╠═╬═╣', '║.┊.║', '║.┊.║'],
      ['..◎..', '╔═╬═╗', '║.┊.║', '╠═╬═╣', '║.┊.║', '╠═╬═╣', '`.┊.`'],
      ['.◎.◎.', '╔═╬═╗', '║.┊.║', '╠═╬═╣', '║.┊.║', '╠═╬═╣', '`.┊.`', '║.┊.║'],
    ],
    lamphouse: [
      ['.*.', '▄█▄', '█{█'],
      ['.*.', '.█.', '▄█▄', '█{█'],
      ['.*.', '.█.', '.█.', '▄█▄', '█{█'],
      ['`*`', '.█.', '.█.', '.█.', '▄█▄', '█{█'],
    ],
    trade: [
      ['▂▄▄▄▂', '.█{█.'],
      ['.▄▄▄.', '▄███▄', '█{█}█'],
      ['..▄▄▄..', '.█████.', '▪█{█{█▪'],
    ],
    museum: [
      ['▄▄▄▄▄', '║.{.║'],
      ['..▲..', '▄▄▄▄▄', '║.{.║', '║{.{║'],
      ['..▲..', '.███.', '▄▄▄▄▄', '║{.{║', '║.{.║'],
    ],
    quarters: [
      ['.^.', '.╻.', '▄▄▄', '█{█'],
      ['..^..', '..╻..', '.▄▄▄.', '██{██'],
      ['..^..^.', '..╻..╻.', '.▄▄▄▄▄.', '▄██{██▄', '█{█}█{█'],
    ],
    pulley: [
      ['.◎.', '.║.', '.║.'],
      ['.◎.', '╔╩╗', '║{║'],
    ],
    refinery: [
      ['.^.^.', '.╻.╻.', '▄▄▄▄▄', '█{█}█'],
      ['.^.^.', '.╻.╻.', '.███.', '▄███▄', '█{█{█'],
      ['^.^.^', '╻.╻.╻', '.███.', '▄███▄', '██{██', '█{█{█'],
    ],
    archive: [
      ['▄▄▄', '║{║'],
      ['.▄▄▄.', '.║{║.', '▄▄▄▄▄', '║{.{║'],
    ],
    shrine: [
      ['.✧.', '▗█▖'],
      ['.✧.', '.█.', '▗█▖', '▟█▙'],
      ['✧.✧', '.█.', '▗█▖', '▟█▙', '█{█'],
    ],
  };

  // parse rows -> {pts: [dx, dy, kind, glyph, ...], smoke: [dx, dy, ...],
  // top: [dx, dy, ...] (mass cells with open sky above - the dusk rim)}
  // kinds: 0 silhouette, 1 warm window, 2 dim window, 3 lantern, 4 beacon
  function parseSprite(rows) {
    const out = { pts: [], smoke: [], top: [] };
    const n = rows.length;
    function massAt(r, c) {
      if (r < 0 || r >= n) return false;
      const ch = rows[r][c];
      return !(ch === undefined || ch === ' ' || ch === '.' || ch === '^');
    }
    for (let i = 0; i < n; i++) {
      const row = rows[i];
      const w = row.length, cx = (w - 1) / 2;
      for (let c = 0; c < w; c++) {
        const ch = row[c];
        if (ch === ' ' || ch === '.') continue;
        const dx = c - cx, dy = i - n;   // bottom row lands at dy = -1
        if (ch === '^') { out.smoke.push(dx, dy); continue; }
        let kind = 0, g = ch;
        if (ch === '{') { kind = 1; g = '▪'; }
        else if (ch === '}') { kind = 2; g = '·'; }
        else if (ch === '`') { kind = 3; g = '°'; }
        else if (ch === '*') { kind = 4; g = '☀'; }
        out.pts.push(dx, dy, kind, g);
        if (!massAt(i - 1, c)) out.top.push(dx, dy);
      }
    }
    return out;
  }

  let CAMP_SPRITES = null;   // {key -> [parsed per level]}, built once at init
  let STAKE_S = null, TENT_S = null;
  function buildCampSprites() {
    CAMP_SPRITES = {};
    for (const key in BUILDING_ART) {
      const levels = BUILDING_ART[key];
      const arr = new Array(levels.length);
      for (let i = 0; i < levels.length; i++) arr[i] = parseSprite(levels[i]);
      CAMP_SPRITES[key] = arr;
    }
    STAKE_S = parseSprite(STAKE_ART);
    TENT_S = parseSprite(TENT_ART);
  }

  // active chimney positions this frame (reused; tile coords)
  const smokePts = [];
  let campSmokeT = 1.5;

  // opts: {accent: window color, glow: glow sprite for windows,
  //        silCol / silAlpha: silhouette override (empty-site stakes)}
  function drawSprite(spr, bx, originX, originY, dusk, flick, opts) {
    const pts = spr.pts;
    const accent = (opts && opts.accent) || '#ffce7c';
    const winGlow = (opts && opts.glow) || glowWarm;
    // pass 1: silhouette mass - a body of night-blue, not pure black,
    // so the skyline separates from the sky
    ctx.fillStyle = (opts && opts.silCol) || (dusk ? '#1d2230' : '#232838');
    ctx.globalAlpha = (opts && opts.silAlpha) || 0.96;
    for (let i = 0; i < pts.length; i += 4) {
      if (pts[i + 2] !== 0) continue;
      const sx = (bx + pts[i] + 0.5) * cell + originX;
      const sy = (pts[i + 1] + 0.5) * cell + originY;
      if (sx < -cell || sx > vw + cell || sy < -cell || sy > vh + cell) continue;
      ctx.fillText(pts[i + 3], sx, sy);
    }
    // pass 1b: dusk backlight rim along the roofline
    if (spr.top && spr.top.length && !(opts && opts.silCol)) {
      ctx.fillStyle = '#3a4258';
      ctx.globalAlpha = 0.55;
      for (let i = 0; i < spr.top.length; i += 2) {
        const sx = (bx + spr.top[i] + 0.5) * cell + originX;
        const sy = (spr.top[i + 1] + 0.5) * cell + originY;
        if (sx < -cell || sx > vw + cell || sy < -cell || sy > vh + cell) continue;
        ctx.fillRect(sx - cell * 0.38, sy - cell * 0.42, cell * 0.76, 1.5);
      }
    }
    // pass 2: lights
    for (let i = 0; i < pts.length; i += 4) {
      const kind = pts[i + 2];
      if (kind === 0) continue;
      const sx = (bx + pts[i] + 0.5) * cell + originX;
      const sy = (pts[i + 1] + 0.5) * cell + originY;
      if (sx < -cell * 4 || sx > vw + cell * 4 || sy < -cell * 4 || sy > vh + cell * 4) continue;
      if (kind === 1) {          // window in the building's own light
        drawGlow(winGlow, sx, sy, cell * 1.9, 0.18 * flick);
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.82 * flick;
        ctx.fillText('▪', sx, sy);
      } else if (kind === 2) {   // dim window
        ctx.fillStyle = accent === '#ffce7c' ? '#d9a85f' : accent;
        ctx.globalAlpha = 0.42 * flick;
        ctx.fillText('·', sx, sy);
      } else if (kind === 3) {   // lantern
        drawGlow(glowWarm, sx, sy, cell * 1.5, 0.22 * flick);
        ctx.fillStyle = '#ffce7c';
        ctx.globalAlpha = 0.70 * flick;
        ctx.fillText('°', sx, sy);
      } else {                   // beacon (lamphouse crown)
        drawGlow(glowWarm, sx, sy, cell * 3.2, 0.30 * flick);
        ctx.fillStyle = '#ffd98a';
        ctx.globalAlpha = 0.90 * flick;
        ctx.fillText('☀', sx, sy);
      }
    }
    ctx.globalAlpha = 1;
  }

  // Per-building window-light accents: the skyline stops being uniform amber
  // and each building becomes findable at a glance.
  const BUILDING_ACCENT = {
    museum: { accent: '#cfe0ff', cool: true },   // display cases, cool white
    suitlab: { accent: '#9fd8d0', cool: true },  // pale teal lab light
    forge: { accent: '#e06840', cool: false },   // ember red-orange
    shrine: { accent: '#ffd9f0', cool: true },   // relic-gem pink
    refinery: { accent: '#e0b060', cool: false },// furnace amber
  };

  // The settlement: every building from MS.base.buildings at campX + site,
  // sprite chosen by level. Collects live chimneys into smokePts.
  function drawCampSettlement(originX, originY, dusk) {
    const campX = cfg.world.campX;
    smokePts.length = 0;
    const B = (MS.base && MS.base.buildings) || null;
    const blds = cfg.buildings;
    for (let i = 0; i < blds.length; i++) {
      const b = blds[i];
      const lvl = B ? (B[b.key] | 0) : 0;
      const bx = campX + b.site;
      let spr = null;
      const arts = CAMP_SPRITES[b.key];
      if (b.key === 'elevator') {
        spr = arts[clamp(lvl, 0, arts.length - 1)];
      } else if (lvl > 0 && arts) {
        spr = arts[clamp(lvl, 1, arts.length) - 1];
      } else {
        spr = STAKE_S;
      }
      // per-building flicker phase so windows don't blink in unison
      const ph = i * 1.37;
      const flick = 0.82 + 0.12 * Math.sin(tNow * 2.3 + ph) + 0.06 * Math.sin(tNow * 5.7 + ph * 2.1);
      if (spr === STAKE_S) {
        // empty site: a visible surveyor's stake - a promise of a building
        drawSprite(spr, bx, originX, originY, dusk, flick * 0.5,
          { silCol: '#8a93b0', silAlpha: 0.45 });
      } else {
        const acc = BUILDING_ACCENT[b.key];
        drawSprite(spr, bx, originX, originY, dusk, flick,
          acc ? { accent: acc.accent, glow: acc.cool ? glowCold : glowWarm } : null);
      }
      if (lvl > 0 && spr.smoke.length) {
        for (let s = 0; s < spr.smoke.length; s += 2) {
          smokePts.push(bx + spr.smoke[s], spr.smoke[s + 1]);
        }
      }
    }
    // the miner's tent: home is one warm light at the edge of everything
    const tFlick = 0.82 + 0.14 * Math.sin(tNow * 2.1 + 0.7);
    drawSprite(TENT_S, campX + TENT_DX, originX, originY, dusk, tFlick);
    // night one: a small campfire beside the shaft mouth, so even the virgin
    // camp has its one lonely light for the settlement to grow against
    {
      const fsx = (campX - 2.4) * cell + originX;
      const fsy = (-1 + 0.66) * cell + originY;
      if (fsx > -cell * 3 && fsx < vw + cell * 3 && fsy > -cell * 3 && fsy < vh + cell * 3) {
        const ff = 0.72 + 0.18 * Math.sin(tNow * 5.1) + 0.10 * Math.sin(tNow * 11.7 + 1.3);
        drawGlow(glowWarm, fsx, fsy - 2, 13 + 3 * ff, 0.30 * ff);
        ctx.fillStyle = '#e8a050';
        ctx.globalAlpha = 0.9 * ff;
        ctx.fillRect(fsx - 3, fsy - 1, 2, 2);
        ctx.fillRect(fsx + 1, fsy - 1, 2, 2);
        ctx.fillStyle = '#ffce7c';
        ctx.globalAlpha = clamp(0.5 + 0.5 * Math.sin(tNow * 7.3), 0.25, 1) * ff;
        ctx.fillRect(fsx - 1, fsy - 4 - Math.sin(tNow * 9.1) * 1.2, 2, 3);
        ctx.globalAlpha = 1;
      }
    }
    // ground scatter: pebbles and old timbers along the surface
    ctx.fillStyle = dusk ? '#1a1712' : '#211d18';
    ctx.globalAlpha = 0.8;
    for (let dx = -34; dx <= 34; dx++) {
      const h = hash2(0xca3f, dx, 0);
      if (h > 0.10) continue;
      const sx = (campX + dx + 0.5) * cell + originX;
      const sy = (-1 + 0.72) * cell + originY;
      if (sx < -cell || sx > vw + cell || sy < -cell || sy > vh + cell) continue;
      ctx.fillText(h < 0.04 ? '▫' : '▪', sx, sy);
    }
    ctx.globalAlpha = 1;
    // cable descending the shaft
    ctx.fillStyle = '#2a2d3a';
    ctx.globalAlpha = 0.5;
    for (let y = 0; y <= 5; y++) {
      const sx = (campX + 0.5) * cell + originX;
      const syy = (y + 0.5) * cell + originY;
      if (syy < -cell || syy > vh + cell) continue;
      ctx.fillText('┊', sx, syy);
    }
    ctx.globalAlpha = 1;
  }

  function updateCampSmoke(dt) {
    campSmokeT -= dt;
    if (campSmokeT > 0 || !smokePts.length) return;
    campSmokeT = 0.8 + Math.random() * 1.3;
    const pick = ((Math.random() * (smokePts.length / 2)) | 0) * 2;
    spawn(5, smokePts[pick] + 0.35 + Math.random() * 0.3, smokePts[pick + 1] - 0.2,
      -0.10 - Math.random() * 0.08, -0.38 - Math.random() * 0.22, 5, '#5a5560', '', 2);
  }

  // ------------------------------------------------------------ event wiring
  const LANDMARK_COL = {
    river: '#4f8fd9', crevasse: '#8fa0b8', diamond: '#bfefff',
    lake: '#3f8fe8', magma: '#ff8a4d', ruin: '#9d8fe0',
  };
  function wireEvents() {
    const E = MS.events;
    E.on('assay', (d) => {
      const r = d && d.result;
      assayFx.t = 0;
      assayFx.richness = r ? r.richness : 0;
      assayFx.dir = r ? r.dir : null;
      assayFx.dist = r && r.dist != null ? r.dist : null;
    });
    E.on('ping', (d) => {
      const P = MS.player;
      pingFx.t = 0;
      pingFx.echoes = (d && d.echoes) || [];
      pingFx.px = P && P.state ? P.state.x : camX;
      pingFx.py = P && P.state ? P.state.y : camY;
      let mr = 8;
      for (let i = 0; i < pingFx.echoes.length; i++) {
        const e = pingFx.echoes[i];
        mr = Math.max(mr, Math.hypot(e.dx, e.dy) + 2.5);
      }
      pingFx.maxR = mr;
    });
    E.on('break', (d) => {
      if (!d) return;
      if (d.oreId === 13) shake(3); // geode pop: a small tremor
      const base = palCur.rock[1];
      const col = rgbStr(base, 1.7);
      const n = 7;
      for (let i = 0; i < n; i++) {
        const a = Math.random() * 6.283, sp = 1.5 + Math.random() * 3.5;
        spawn(0, d.x + 0.5, d.y + 0.5, Math.cos(a) * sp, Math.sin(a) * sp - 1, 0.4 + Math.random() * 0.45, col, '', 2);
      }
      if (d.oreId > 0 && cfg.ores[d.oreId]) {
        const oc = cfg.ores[d.oreId].color;
        for (let i = 0; i < 5; i++) {
          spawn(1, d.x + 0.2 + Math.random() * 0.6, d.y + 0.2 + Math.random() * 0.6,
            (Math.random() - 0.5) * 0.8, -0.6 - Math.random() * 0.8, 0.9 + Math.random() * 0.7, oc, '', 2);
        }
      }
    });
    E.on('dig', (d) => {
      if (!d) return;
      digDustGate -= 1;
      if (digDustGate > 0) return;
      digDustGate = 4; // rate-limit dig dust
      const col = rgbStr(palCur.rock[0], 1.5);
      spawn(0, d.x + 0.2 + Math.random() * 0.6, d.y + 0.2 + Math.random() * 0.6,
        (Math.random() - 0.5) * 1.6, -0.8 - Math.random(), 0.35, col, '', 1);
    });
    E.on('orePickup', (d) => {
      if (!d || !d.qty || !cfg.ores[d.oreId]) return;
      const ore = cfg.ores[d.oreId];
      const m = typeof d.combo === 'number' ? d.combo : (d.combo && d.combo.mult) || 1;
      let txt = '+' + d.qty + ' ' + ore.name;
      if (m > 1.05) txt += ' x' + m.toFixed(1);
      // rapid pickups: fade older nearby floats fast and keep 14px of air
      // between lines, so only the newest line is ever fully opaque
      const nx = d.x + 0.5, ny = d.y - 0.1;
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i];
        if (p.kind !== 2) continue;
        if (Math.abs(p.x - nx) < 2.4 && Math.abs(p.y - ny) < 1.4) {
          if (p.life > 0.7) p.life = 0.7;
          if (p.y > ny - 0.7) p.y = ny - 0.7;
        }
      }
      floatFlip = !floatFlip;
      spawn(2, nx + (floatFlip ? 0.3 : -0.3), ny, 0, -1.4, 1.2, ore.color, txt, 2);
    });
    E.on('comboUp', (d) => {
      if (!d || d.count < 3 || (d.count & 1)) return;
      const ore = cfg.ores[d.oreId];
      const col = ore ? ore.color : rgbStr(palCur.accent, 1.3);
      const P = MS.player;
      const px = P && P.state ? P.state.x : camX, py = P && P.state ? P.state.y : camY;
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * 6.283;
        spawn(1, px + Math.cos(a) * 0.9, py + Math.sin(a) * 0.9,
          Math.cos(a) * 1.2, Math.sin(a) * 1.2 - 0.4, 0.8, col, '', 2);
      }
    });
    E.on('overdrive', (d) => {
      if (!d) return;
      const x = d.x != null ? d.x : camX, y = d.y != null ? d.y : camY;
      const r = d.radius || cfg.combo.overdrive.radius;
      if (ovFx.length < 4) ovFx.push({ t: 0, x, y, r });
      shake(7);
      for (let i = 0; i < 36; i++) {
        const a = Math.random() * 6.283, sp = 3 + Math.random() * 7;
        spawn(0, x, y, Math.cos(a) * sp, Math.sin(a) * sp, 0.5 + Math.random() * 0.6, rgbStr(palCur.rock[2], 1.8), '', 2);
      }
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * 6.283, sp = 2 + Math.random() * 4;
        spawn(1, x, y, Math.cos(a) * sp, Math.sin(a) * sp - 1, 0.9 + Math.random() * 0.6, '#ffe9b0', '', 2);
      }
      MS.log('info', 'render', 'overdrive fx', { x, y, r });
    });
    E.on('overdriveReady', () => {
      const P = MS.player;
      const px = P && P.state ? P.state.x : camX, py = P && P.state ? P.state.y : camY;
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * 6.283;
        spawn(1, px + Math.cos(a) * 1.1, py + Math.sin(a) * 1.1, Math.cos(a) * 0.6, Math.sin(a) * 0.6 - 0.5, 1.1, '#e8c355', '', 2);
      }
    });
    E.on('landmarkFound', (d) => {
      if (!d) return;
      const col = LANDMARK_COL[d.kind] || '#cfc8b8';
      for (let i = 0; i < 12; i++) {
        const a = Math.random() * 6.283;
        spawn(1, d.x + 0.5 + Math.cos(a) * 1.6, d.y + 0.5 + Math.sin(a) * 1.6,
          Math.cos(a) * 0.8, Math.sin(a) * 0.8 - 0.6, 1.4 + Math.random(), col, '', 2);
      }
    });
    E.on('cacheOpen', (d) => {
      if (!d) return;
      for (let i = 0; i < 14; i++) {
        const a = Math.random() * 6.283, sp = 1 + Math.random() * 3;
        spawn(1, d.x + 0.5, d.y + 0.5, Math.cos(a) * sp, Math.sin(a) * sp - 1.2, 0.9 + Math.random() * 0.8, '#e8c355', '', 2);
      }
    });
    E.on('podSent', () => {
      const P = MS.player;
      if (!P || !P.state) return;
      spawn(2, P.state.x, P.state.y - 0.6, 0, -3.2, 2.4, '#c9a06a', '▩', 2);
      for (let i = 0; i < 6; i++) {
        spawn(1, P.state.x + (Math.random() - 0.5), P.state.y - Math.random(), 0, -2 - Math.random(), 1, '#c9a06a', '', 1);
      }
    });
    E.on('build', (d) => {
      if (!d) return;
      const b = cfg.buildings.find ? cfg.buildings.find(x => x.key === d.key) : null;
      const bx = cfg.world.campX + (b ? b.site : 0);
      for (let i = 0; i < 16; i++) {
        spawn(0, bx + (Math.random() - 0.5) * 3, -0.5 - Math.random() * 2,
          (Math.random() - 0.5) * 2, -0.5 - Math.random(), 0.8 + Math.random() * 0.5, '#8a7a5a', '', 2);
      }
      for (let i = 0; i < 8; i++) {
        spawn(1, bx + (Math.random() - 0.5) * 2.5, -1 - Math.random() * 2, 0, -0.8, 1.2, '#ffce7c', '', 2);
      }
      shake(1.5);
      MS.log('info', 'render', 'build fx', d);
    });
    E.on('runStart', (d) => {
      camSnap = true;
      assayFx.t = 999; pingFx.t = 999;
      oreSense.t = -1; oreSense.list = null;
      clearParticles();
      ovFx.length = 0;
      exReset();                       // fresh world every run: forget the last one
      featsLoaded = false;             // re-fetch this run's landmark placements
      prevGrounded = true; prevVy = 0; prevPX = null; prevPY = null;
      squashT = 0;
      MS.log('info', 'render', 'run start: memory + features reset', d || {});
    });
  }

  // ------------------------------------------------------------ init / resize
  function resize() {
    dpr = window.devicePixelRatio || 1;
    vw = canvas.clientWidth || window.innerWidth;
    vh = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.max(2, Math.round(vw * dpr));
    canvas.height = Math.max(2, Math.round(vh * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    tileFont = Math.round(cell * 1.0) + "px 'Cascadia Mono', 'Consolas', monospace";
    textFont = Math.round(cell * 0.62) + "px 'Cascadia Mono', 'Consolas', monospace";
    smallFont = Math.round(cell * 0.55) + "px 'Cascadia Mono', 'Consolas', monospace";
    ctx.font = tileFont;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    vigCanvas = makeVignette();
    gasVigCanvas = makeGasVignette();
    pausedDimmed = false;   // resize clears the backing store: repaint the veil
    MS.log('debug', 'render', 'resize', { vw, vh, dpr });
  }

  function init(cv) {
    canvas = cv;
    ctx = canvas.getContext('2d', { alpha: false });
    EX.w = cfg.world.width;
    EX.h = cfg.world.maxDepth;
    EX.bits = new Uint8Array(Math.ceil(EX.w * EX.h / 8));
    glowWarm = makeGlow(255, 178, 102);
    glowCold = makeGlow(150, 175, 235);
    glowEmber = makeGlow(255, 122, 50);
    grainCanvas = makeGrain();
    buildCampSprites();
    resize();
    window.addEventListener('resize', resize);
    wireEvents();
    // seed palette from surface stratum so first frame is never black-on-black
    updatePalette(0, cfg.strata[0]);
    updateLut(0, 0);
    MS.log('info', 'render', 'init', { vw, vh, dpr, cell, exploredBytes: EX.bits.length });
  }

  // ------------------------------------------------------------ sky + camp
  // Sky gradient cache: rebuilt only when the horizon moves >= 1px or the
  // dusk flag / viewport changes (the one recurring allocation removed from
  // the hot path).
  let skyGrad = null, skyGradKey = '';
  function drawSky(originX, originY, x0, x1, dusk) {
    const horizon = Math.min(vh, originY); // screen y of world y=0
    if (horizon <= 0) return;
    const hq = Math.round(horizon);
    const key = (dusk ? 'd' : 'n') + hq + ':' + vh;
    if (key !== skyGradKey) {
      skyGradKey = key;
      const g = ctx.createLinearGradient(0, Math.max(0, hq - vh * 1.2), 0, hq);
      if (dusk) {
        g.addColorStop(0, '#030309');
        g.addColorStop(0.55, '#0c0913');
        g.addColorStop(0.85, '#1f1420');
        g.addColorStop(1, '#33201f');
      } else {
        g.addColorStop(0, '#020204');
        g.addColorStop(0.7, '#05050a');
        g.addColorStop(1, '#0c0c14');
      }
      skyGrad = g;
    }
    ctx.fillStyle = skyGrad;
    ctx.fillRect(0, 0, vw, horizon);

    // sparse static stars, dimmer near the horizon
    const sseed = (((MS.world && MS.world.seed) || 1337) ^ 0x57a7) | 0;
    const yTop = Math.floor(-originY / cell) - 1;
    ctx.fillStyle = '#c9cfe4';
    for (let y = yTop; y <= -2; y++) {
      const sy = (y + 0.5) * cell + originY;
      if (sy < -cell) continue;
      for (let x = x0; x <= x1; x++) {
        const h = hash2(sseed, x, y);
        if (h >= 0.028) continue;
        let a = (0.16 + 0.42 * hash2(sseed ^ 0x9e37, x, y)) * clamp(-y / 9, 0.25, 1);
        if (dusk) a *= 0.75 + 0.25 * Math.sin(tNow * (0.25 + h * 24) + h * 97);
        ctx.globalAlpha = a;
        ctx.fillText(h < 0.004 ? '✧' : '·', (x + 0.5) * cell + originX, sy);
      }
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------ surface scene (title + camp)
  // Self-contained: never touches MS.world (the underground exists only
  // during a run). Dusk sky, procedural ground band, the settlement.
  function drawSurface(dt, walk) {
    // title: slow drifting camera; camp: follow the walking miner
    const av = walk && MS.player ? MS.player.camp : null;
    let tx, ty;
    if (av) {
      tx = clamp(av.x, cfg.world.campX - 40, cfg.world.campX + 40);
      ty = -3.2 + Math.sin(tNow * 0.031) * 0.3;
    } else {
      tx = cfg.world.campX + 0.5 + Math.sin(tNow * 0.045) * 1.4;
      ty = -3.6 + Math.sin(tNow * 0.031) * 0.6;
    }
    if (camSnap) { camX = tx; camY = ty; camSnap = false; }
    else {
      const k = 1 - Math.exp(-dt * 3.2);
      camX += (tx - camX) * k;
      camY += (ty - camY) * k;
    }
    shakeMag *= Math.exp(-dt * 6.5);
    if (shakeMag < 0.05) shakeMag = 0;
    const originX = vw / 2 - camX * cell + shakeMag * Math.sin(tNow * 47.3);
    const originY = vh / 2 - camY * cell + shakeMag * Math.cos(tNow * 39.1);

    updatePalette(dt, cfg.strata[0]);
    ctx.fillStyle = rgbStr(palCur.fog);
    ctx.fillRect(0, 0, vw, vh);

    const x0 = Math.floor(camX - vw / 2 / cell) - 2;
    const x1 = Math.ceil(camX + vw / 2 / cell) + 2;
    const y1 = Math.ceil(camY + vh / 2 / cell) + 2;

    drawSky(originX, originY, x0, x1, true);

    // ground band: dusk-lit rock fading fast to black; the shaft opening stays dark
    const campX = cfg.world.campX;
    const gseed = 0x5011;
    for (let y = 0; y <= Math.min(y1, 10); y++) {
      const l = 0.20 * Math.exp(-y * 0.55);
      if (l <= 0.02) break;
      const lum = 0.22 + 0.78 * l;
      const rowFill = [];
      const rowGlyph = [];
      for (let ci = 0; ci < 3; ci++) {
        const base = palCur.rock[ci];
        rowGlyph.push('rgb(' + Math.round(base[0] * lum) + ',' + Math.round(base[1] * lum) + ',' + Math.round(base[2] * lum) + ')');
        rowFill.push('rgb(' + Math.round(base[0] * lum * FILL_MUL) + ',' + Math.round(base[1] * lum * FILL_MUL) + ',' + Math.round(base[2] * lum * FILL_MUL) + ')');
      }
      const syy = (y + 0.5) * cell + originY;
      if (syy < -cell || syy > vh + cell) continue;
      for (let x = x0; x <= x1; x++) {
        if (Math.abs(x - campX) <= 1) continue;   // the shaft: a mouth of dark
        const ci = (hash2(gseed, x, y) * 3) | 0;
        const sx = (x + 0.5) * cell + originX;
        ctx.fillStyle = rowFill[ci];
        ctx.fillRect(sx - cell / 2, syy - cell / 2, cell, cell);
        ctx.fillStyle = rowGlyph[ci];
        ctx.fillText(hash2(gseed ^ 0x33, x, y) < 0.8 ? '░' : '▒', sx, syy);
      }
    }

    drawCampSettlement(originX, originY, true);
    if (av) drawCampAvatar(av, originX, originY);
    updateCampSmoke(dt);
    updateParticles(dt);
    drawParticles(originX, originY);

    // post: heavy dusk vignette + grain
    ctx.globalAlpha = 0.62;
    ctx.drawImage(vigCanvas, 0, 0, vw, vh);
    ctx.globalAlpha = 1;
    drawGrain();
  }

  // The miner walking the settlement at dusk: a small lantern halo warms the
  // ground around them, the one moving light among the fixed windows.
  function drawCampAvatar(av, originX, originY) {
    const sx = av.x * cell + originX;
    const moving = Math.abs(av.vx) > 0.8;
    const bob = (moving && av.grounded) ? Math.abs(Math.sin(av.t * 9)) * 1.6 : 0;
    const syy = av.y * cell + originY - bob;

    // lantern halo over the dusk ground
    const haloR = cell * 3.6;
    const g = ctx.createRadialGradient(sx, syy, cell * 0.3, sx, syy, haloR);
    const flick = 0.09 + 0.02 * Math.sin(tNow * 5.1) * Math.sin(tNow * 1.7);
    g.addColorStop(0, 'rgba(232,195,85,' + flick.toFixed(3) + ')');
    g.addColorStop(1, 'rgba(232,195,85,0)');
    ctx.fillStyle = g;
    ctx.fillRect(sx - haloR, syy - haloR, haloR * 2, haloR * 2);

    ctx.shadowColor = '#e8c355';
    ctx.shadowBlur = 8;
    ctx.fillStyle = '#f5ead2';
    ctx.fillText('@', sx, syy);
    ctx.shadowBlur = 0;
  }

  function drawGrain() {
    const slot = Math.floor(tNow * 8);
    const ox = -((hash2(0xf11e, slot, 0) * 320) | 0);
    const oy = -((hash2(0xf11e, 0, slot) * 320) | 0);
    ctx.globalAlpha = 0.5; // grain alpha is baked low; net ~0.025
    for (let y = oy; y < vh; y += 320) {
      for (let x = ox; x < vw; x += 320) {
        ctx.drawImage(grainCanvas, x, y);
      }
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------ ambience particles
  function updateAmbience(dt, stratum, px, py, lampR, st) {
    // submerged: slow bubbles from the diver
    if (st && st.inWater && Math.random() < dt * 2.2) {
      spawn(4, px + (Math.random() - 0.5) * 0.5, py - 0.2, 0, -1.2 - Math.random() * 0.8, 1.6, '#9fd0e8', '', 1);
    }
    ambTimer -= dt;
    if (ambTimer > 0) return;
    const key = stratum.key;
    const W = MS.world;
    if (key === 'silence') {
      ambTimer = 14 + Math.random() * 22;
      if (Math.random() < 0.35 && W) {
        spawn(1, px + (Math.random() - 0.5) * lampR, py + (Math.random() - 0.5) * lampR, 0, -0.1, 3.5, '#8f8fd9', '', 1);
      }
      return;
    }
    ambTimer = 2.2 + Math.random() * 4.5;
    if (!W || !W.isSolid) return;
    if (key === 'hollows' || key === 'crystal') {
      // drip: find an air tile with rock above, near the lamp
      for (let tries = 0; tries < 6; tries++) {
        const x = Math.floor(px + (Math.random() - 0.5) * lampR * 2);
        const y = Math.floor(py + (Math.random() - 0.5) * lampR * 1.6);
        if (y < 1) continue;
        if (!W.isSolid(x, y) && W.isSolid(x, y - 1)) {
          const col = key === 'crystal' ? '#9d8fe0' : '#7fa8b8';
          spawn(3, x + 0.3 + Math.random() * 0.4, y + 0.1, 0, 0.5, 3, col, '', 2);
          break;
        }
      }
    } else if (key === 'magma') {
      for (let tries = 0; tries < 5; tries++) {
        const x = Math.floor(px + (Math.random() - 0.5) * lampR * 2);
        const y = Math.floor(py + Math.random() * lampR);
        if (!W.isSolid(x, y)) {
          spawn(4, x + 0.5, y + 0.5, (Math.random() - 0.5) * 0.4, -0.9 - Math.random() * 0.7, 2.4, Math.random() < 0.5 ? '#ff8a4d' : '#ffb073', '', 2);
          break;
        }
      }
    } else {
      // faint drifting dust mote
      spawn(5, px + (Math.random() - 0.5) * lampR * 1.6, py + (Math.random() - 0.5) * lampR, 0.1, -0.15, 4, '#8a8578', '', 1);
    }
  }

  // ------------------------------------------------------------ the run scene
  function drawRunScene(dt, gameState) {
    const W = MS.world, P = MS.player;
    const hasGame = !!(W && W.tileAt && P && P.state);
    const seed = (W && W.seed) || 1337;
    const st = hasGame ? P.state : null;

    ensureFeatures();

    // --- camera ---
    let tx = camX, ty = camY;
    if (hasGame) { tx = st.x; ty = st.y; }
    if (camSnap) { camX = tx; camY = ty; camSnap = false; }
    else {
      const k = 1 - Math.exp(-dt * 5.2);
      camX += (tx - camX) * k;
      camY += (ty - camY) * k;
    }
    // shake
    shakeMag *= Math.exp(-dt * 6.5);
    if (shakeMag < 0.05) shakeMag = 0;
    const shX = shakeMag * Math.sin(tNow * 47.3);
    const shY = shakeMag * Math.cos(tNow * 39.1);
    const originX = vw / 2 - camX * cell + shX;
    const originY = vh / 2 - camY * cell + shY;

    // --- stratum / palette ---
    const syDepth = Math.max(0, Math.floor(hasGame ? st.y : 0));
    let stratum = cfg.strata[0];
    if (W && W.stratumAt) stratum = W.stratumAt(syDepth) || cfg.strata[0];
    updatePalette(dt, stratum);
    let depthIdx = 0;
    for (let i = 0; i < cfg.strata.length; i++) if (cfg.strata[i].key === stratum.key) { depthIdx = i; break; }

    // --- lamp flicker + submersion ---
    let flickI = 1, coldMix = 0, waterMix = 0, lampR = cfg.player.lampRadius;
    const submerged = hasGame && !!st.inWater;
    const inGasRaw = hasGame && !!st.inGas;
    const hasFilter = !!(MS.base && MS.base.gear && MS.base.gear.filter);
    const gassed = inGasRaw && !hasFilter;
    if (hasGame) {
      const oilFrac = st.oilMax > 0 ? st.oil / st.oilMax : 1;
      lampR = (typeof P.stat === 'function' ? P.stat('lampRadius') : cfg.player.lampRadius) || cfg.player.lampRadius;
      if (oilFrac < cfg.player.lowOilFrac) {
        const nf = noise2(4242, tNow * 8.5, 0, 1);
        flickI = 0.60 + 0.30 * nf + 0.08 * Math.sin(tNow * 16.7);
        coldMix = clamp(0.45 + 0.25 * Math.sin(tNow * 10.3) + 0.2 * nf, 0, 0.85);
        lampR *= 0.82 + 0.14 * nf;
      } else {
        flickI = 0.94 + 0.035 * Math.sin(tNow * 1.7) + 0.025 * Math.sin(tNow * 2.9 + 1.7) + 0.05 * noise2(9182, tNow * 1.25, 0, 1);
      }
      if (submerged) {              // underwater: dimmer, colder, blue-green
        waterMix = 0.55;
        lampR *= 0.72;
        flickI *= 0.85;
      }
    }
    updateLut(coldMix, waterMix);

    // --- background: true dark = fog ---
    ctx.fillStyle = rgbStr(palCur.fog);
    ctx.fillRect(0, 0, vw, vh);

    // --- visible tile range (+2 margin) ---
    const x0 = Math.floor(camX - vw / 2 / cell) - 2;
    const x1 = Math.ceil(camX + vw / 2 / cell) + 2;
    const y0 = Math.floor(camY - vh / 2 / cell) - 2;
    const y1 = Math.ceil(camY + vh / 2 / cell) + 2;

    // --- sky ---
    if (y0 < 0) drawSky(originX, originY, x0, x1, false);

    // --- tile pass ---
    for (let i = 0; i < buckets.length; i++) buckets[i].length = 0;
    memBuckets[0].length = 0; memBuckets[1].length = 0; memBuckets[2].length = 0;
    crackList.length = 0; traceList.length = 0; oreDraw.length = 0; memOre.length = 0;
    waterList.length = 0; memWater.length = 0; lavaList.length = 0; gasList.length = 0;
    cacheList.length = 0; vaultList.length = 0; glitterList.length = 0;
    exposedVeins.clear();

    const px = hasGame ? st.x : 0, py = hasGame ? st.y : 0;
    const jseed = seed ^ 0x51ab, cseed = seed ^ 0x9e37;
    const canTile = !!(W && W.tileAt);
    const combo = hasGame && st.combo ? st.combo : null;
    const comboTier = combo ? (combo.tier | 0) : 0;

    // heat shimmer: subtle vertical glyph wobble past half meter
    const heat = hasGame ? (st.heat || 0) : 0;
    const heatAmp = heat > 0.5 ? (heat - 0.5) * 2 * 2.2 : 0;  // px, max ~2.2
    const heatPh = tNow * 7;

    // want-veinsight setup
    const wantVeins = hasGame && st.cards && (st.cards.veinsight | 0) > 0;

    // diamond cavern / magma view-intersection (they bend the darkness rule)
    const diaOn = diaR && diaR.x - 1 <= x1 && diaR.x + diaR.w + 1 >= x0 && diaR.y - 1 <= y1 && diaR.y + diaR.h + 1 >= y0;
    const magOn = magR && magR.x <= x1 && magR.x + magR.w >= x0 && magR.y <= y1 && magR.y + magR.h >= y0;
    const lampR2 = lampR * lampR;

    if (canTile) {
      for (let y = Math.max(0, y0); y <= y1; y++) {
        const syPix = (y + 0.5) * cell + originY;
        const rowDia = diaOn && y >= diaR.y - 1 && y <= diaR.y + diaR.h;
        const rowMag = magOn && y >= magR.y && y <= magR.y + magR.h;
        for (let x = x0; x <= x1; x++) {
          const inDia = rowDia && x >= diaR.x - 1 && x <= diaR.x + diaR.w;
          const inMag = rowMag && x >= magR.x && x <= magR.x + magR.w;
          // light
          let l = 0;
          let d2 = 1e9;
          if (hasGame) {
            const ddx = x + 0.5 - px, ddy = y + 0.5 - py;
            d2 = ddx * ddx + ddy * ddy;
            const n = Math.sqrt(d2) / lampR;
            if (n < 1) l = Math.pow(1 - n, 1.15) * flickI;
          }
          // near-surface skylight
          if (y < 6) l += Math.max(0, (5 - y)) * 0.03;
          // the diamond cavern: light lives here without you - the self-light
          // fades elliptically so it dies into the rock, never at a rect edge
          let diaTw = 0;
          if (inDia) {
            const h1 = hash2(seed ^ 0xd1a, x, y);
            diaTw = 0.5 + 0.5 * Math.sin(tNow * (0.7 + h1 * 1.8) + h1 * 6.283);
            const ex2 = (x - (diaR.x + diaR.w / 2)) / (diaR.w / 2 + 2);
            const ey2 = (y - (diaR.y + diaR.h / 2)) / (diaR.h / 2 + 2);
            const fall = clamp(1.6 - (ex2 * ex2 + ey2 * ey2), 0, 1);
            l = Math.max(l, (0.30 + 0.18 * diaTw) * fall);
          }
          l = clamp(l, 0, 1);

          const inWorld = x >= 0 && x < EX.w;
          const seen = inWorld && exHas(x, y);
          if (l <= 0.02 && !seen && !inMag) continue;   // true dark: fog only

          const t = W.tileAt(x, y);
          if (!t) continue;
          // copy fields immediately: tileAt may hand back a reused scratch object
          const mat = t.mat | 0, oreId = t.ore | 0, fluid = t.fluid | 0, vein = t.vein | 0;
          const hp = t.hp, maxHp = t.maxHp, trc = t.trace | 0;

          // heat shimmer wobble (applies to everything pushed this tile)
          let syw = syPix;
          if (heatAmp > 0) syw = syPix + Math.sin(heatPh + x * 0.8 + y * 0.45) * heatAmp;
          const sxPix = (x + 0.5) * cell + originX;

          if (l > 0.02) {
            if (hasGame && l > 0.14 && inWorld && y < EX.h) exMark(x, y);
            if (mat <= 0) {
              // fluids live on air tiles
              if (fluid === 1) {
                const surf = W.fluidAt ? (W.fluidAt(x, y - 1) !== 1 && !W.isSolid(x, y - 1) ? 1 : 0) : 0;
                waterList.push(sxPix, syw, l, x, y, surf);
              } else if (fluid === 2) {
                lavaList.push(sxPix, syw, x, y);
              } else if (fluid === 3) {
                gasList.push(sxPix, syw, l, x, y);
              }
              continue;               // lit air: lamp haze handles the rest
            }

            // cache crates and vault doors get their own treatments
            if (mat === 7) {
              cacheList.push(sxPix, syw, l, x, y);
              if (hp < maxHp) {
                const frac = 1 - hp / maxHp;
                crackList.push(CRACK_GLYPHS[frac > 0.66 ? 2 : frac > 0.33 ? 1 : 0], sxPix, syw, clamp(0.22 + 0.5 * l, 0, 0.8));
              }
              continue;
            }
            if (mat === 8) {
              vaultList.push(sxPix, syw, l, x, y);
              if (hp < maxHp) {
                const frac = 1 - hp / maxHp;
                crackList.push(CRACK_GLYPHS[frac > 0.66 ? 2 : frac > 0.33 ? 1 : 0], sxPix, syw, clamp(0.22 + 0.5 * l, 0, 0.8));
              }
              continue;
            }

            // exposed ore: full glyph + glow, handled after buckets
            if (oreId > 0 && cfg.ores[oreId]) {
              const exposed = !W.isSolid(x, y - 1) || !W.isSolid(x, y + 1) || !W.isSolid(x - 1, y) || !W.isSolid(x + 1, y);
              if (exposed) {
                const ore = cfg.ores[oreId];
                if (wantVeins && vein) exposedVeins.add(vein);
                oreDraw.push(ore.glyph, ore.color, sxPix, syw, l);
                if (l > 0.2 && d2 < lampR2 && Math.random() < 0.006 + l * 0.008 && parts.length < P_MAX - 40) {
                  spawn(1, x + 0.2 + Math.random() * 0.6, y + 0.1 + Math.random() * 0.5,
                    (Math.random() - 0.5) * 0.4, -0.35 - Math.random() * 0.4, 1.3 + Math.random(), ore.color, '', 2);
                }
                continue;
              }
            }

            // diamond cavern walls: crystal-studded, glittering without the
            // lamp - roughly every third wall tile carries a live facet
            if (inDia && diaTw > 0) {
              const hg = hash2(seed ^ 0x9c3, x, y);
              if (hg < 0.32) glitterList.push(sxPix, syw, clamp(diaTw * (0.18 + hg), 0, 0.55));
            }

            const jit = 0.86 + 0.24 * hash2(jseed, x, y);
            let q = Math.round(l * jit * (LQ - 1));
            if (q < 1) {
              if (seen) { // too dim to light: memory
                const ci0 = (hash2(cseed, x, y) * 3) | 0;
                memBuckets[ci0].push(MAT_GLYPH[Math.min(mat, 8)], sxPix, syw);
              }
              continue;
            }
            if (q >= LQ) q = LQ - 1;
            const ci = (hash2(cseed, x, y) * 3) | 0;
            buckets[ci * LQ + q].push(MAT_GLYPH[Math.min(mat, 6)], sxPix, syw);

            // cracks on damaged rock
            if (hp < maxHp) {
              const frac = 1 - hp / maxHp;
              const cg = CRACK_GLYPHS[frac > 0.66 ? 2 : frac > 0.33 ? 1 : 0];
              crackList.push(cg, sxPix, syw, clamp(0.22 + 0.5 * l, 0, 0.8));
            }
            // Mineral traces are the baseline prospecting language: strong
            // beside ore, fainter at distance two, bright/cold around caches.
            if (trc && l > 0.24) {
              const fx = (x + 0.28 + 0.44 * hash2(jseed ^ 0x77, x, y)) * cell + originX;
              const fy = (y + 0.28 + 0.44 * hash2(cseed ^ 0x77, x, y)) * cell + originY;
              const pulse = 0.82 + 0.18 * Math.sin(tNow * 1.35 + hash2(seed, x, y) * 6.28);
              const outer = trc === 3;
              const glint = trc === 2;
              const alphaBase = glint ? 0.64 : (outer ? 0.30 : 0.50);
              const alphaLight = glint ? 0.34 : (outer ? 0.24 : 0.32);
              traceList.push(
                fx, fy,
                clamp((alphaBase + alphaLight * (l - 0.24)) * pulse, 0, glint ? 0.92 : (outer ? 0.52 : 0.82)),
                glint ? 4.5 : (outer ? 2.5 : 4),
                glint ? '#e8efff' : (outer ? '#bd8e52' : '#edb96b')
              );
            }
          } else if (mat > 0 && seen) {
            // explored memory at ~8% brightness
            const ci = (hash2(cseed, x, y) * 3) | 0;
            memBuckets[ci].push(MAT_GLYPH[Math.min(mat, 8)], sxPix, syw);
            if (oreId > 0 && cfg.ores[oreId]) {
              const exposed = !W.isSolid(x, y - 1) || !W.isSolid(x, y + 1) || !W.isSolid(x - 1, y) || !W.isSolid(x + 1, y);
              if (exposed) memOre.push(cfg.ores[oreId].glyph, cfg.ores[oreId].color, sxPix, syw);
            }
          } else if (mat <= 0) {
            // dark air: lava glows on its own; remembered water is a faint sheen
            if (fluid === 2) lavaList.push(sxPix, syw, x, y);
            else if (fluid === 1 && seen) memWater.push(sxPix, syw, x, y);
          }
        }
      }
    }

    // Rock mass: every solid tile first gets a full-cell rect so rock reads
    // as continuous matter, then the glyph adds density texture on top.
    const hc = cell / 2;
    // memory first (dimmest): uniform mass shade + faint glyph texture
    ctx.fillStyle = memFill;
    for (let ci = 0; ci < 3; ci++) {
      const b = memBuckets[ci];
      for (let i = 0; i < b.length; i += 3) ctx.fillRect(b[i + 1] - hc, b[i + 2] - hc, cell, cell);
    }
    for (let ci = 0; ci < 3; ci++) {
      const b = memBuckets[ci];
      if (!b.length) continue;
      ctx.fillStyle = memCols[ci];
      for (let i = 0; i < b.length; i += 3) ctx.fillText(b[i], b[i + 1], b[i + 2]);
    }
    if (memWater.length) {
      ctx.fillStyle = '#2a4a7a';
      ctx.globalAlpha = 0.10;
      for (let i = 0; i < memWater.length; i += 4) ctx.fillText('≈', memWater[i], memWater[i + 1]);
      ctx.globalAlpha = 1;
    }
    if (memOre.length) {
      ctx.globalAlpha = 0.14;
      for (let i = 0; i < memOre.length; i += 4) {
        ctx.fillStyle = memOre[i + 1];
        ctx.fillText(memOre[i], memOre[i + 2], memOre[i + 3]);
      }
      ctx.globalAlpha = 1;
    }
    // lit rock: mass rects by brightness bucket, then glyphs
    for (let k = 0; k < buckets.length; k++) {
      const b = buckets[k];
      if (!b.length) continue;
      ctx.fillStyle = lutFill[k];
      for (let i = 0; i < b.length; i += 3) ctx.fillRect(b[i + 1] - hc, b[i + 2] - hc, cell, cell);
    }
    for (let k = 0; k < buckets.length; k++) {
      const b = buckets[k];
      if (!b.length) continue;
      ctx.fillStyle = lutCols[k];
      for (let i = 0; i < b.length; i += 3) ctx.fillText(b[i], b[i + 1], b[i + 2]);
    }

    // --- cache crates: warm wood, faint glint ---
    if (cacheList.length) {
      for (let i = 0; i < cacheList.length; i += 5) {
        const sx = cacheList[i], sy = cacheList[i + 1], l = cacheList[i + 2];
        const cx = cacheList[i + 3], cy = cacheList[i + 4];
        ctx.fillStyle = '#241a10';
        ctx.fillRect(sx - hc, sy - hc, cell, cell);
        ctx.fillStyle = '#c9a06a';
        ctx.globalAlpha = clamp(0.30 + 0.70 * l, 0, 1);
        ctx.fillText('▣', sx, sy);
        const gp = Math.sin(tNow * 2 + hash2(seed, cx, cy) * 6.283);
        if (gp > 0.86 && l > 0.1) {
          ctx.fillStyle = '#ffe9b0';
          ctx.globalAlpha = clamp((gp - 0.86) * 5 * l, 0, 0.7);
          ctx.fillRect(sx - 4, sy - 5.5, 8, 1.4);
          ctx.fillRect(sx - 0.7, sy - 9, 1.4, 8);
        }
      }
      ctx.globalAlpha = 1;
    }
    // --- vault doors: old iron, faint living runes ---
    if (vaultList.length) {
      ctx.fillStyle = '#17141d';
      for (let i = 0; i < vaultList.length; i += 5) {
        ctx.fillRect(vaultList[i] - hc, vaultList[i + 1] - hc, cell, cell);
      }
      ctx.fillStyle = '#6a5f78';
      for (let i = 0; i < vaultList.length; i += 5) {
        ctx.globalAlpha = clamp(0.35 + 0.65 * vaultList[i + 2], 0, 1);
        ctx.fillText('▓', vaultList[i], vaultList[i + 1]);
      }
      ctx.font = smallFont;
      ctx.fillStyle = '#9d8fe0';
      for (let i = 0; i < vaultList.length; i += 5) {
        const l = vaultList[i + 2];
        const h = hash2(seed ^ 0xa7e, vaultList[i + 3], vaultList[i + 4]);
        ctx.globalAlpha = clamp(0.14 + 0.14 * Math.sin(tNow * 1.3 + h * 6.283) + 0.35 * l, 0, 0.75);
        ctx.fillText(RUNES[(h * RUNES.length) | 0], vaultList[i], vaultList[i + 1]);
      }
      ctx.font = tileFont;
      ctx.globalAlpha = 1;
    }

    // --- crevasse: the darkness below the ledge should feel vast ---
    if (crevR) {
      const csx = crevR.x * cell + originX, csy = crevR.y * cell + originY;
      const cw = crevR.w * cell, ch2 = crevR.h * cell;
      if (csx < vw && csx + cw > 0 && csy < vh && csy + ch2 > 0) {
        const f = palCur.fog;
        const fr = Math.round(f[0] * 0.7), fg = Math.round(f[1] * 0.7), fb = Math.round(f[2] * 0.9);
        const grad = ctx.createLinearGradient(0, csy, 0, csy + ch2);
        grad.addColorStop(0, 'rgba(' + fr + ',' + fg + ',' + fb + ',0)');
        grad.addColorStop(0.35, 'rgba(' + fr + ',' + fg + ',' + fb + ',0.28)');
        grad.addColorStop(1, 'rgba(' + fr + ',' + fg + ',' + fb + ',0.82)');
        ctx.fillStyle = grad;
        ctx.fillRect(csx - cell, csy, cw + cell * 2, ch2 + cell);
      }
    }

    // --- fluids ---
    drawFluids(seed);

    // --- diamond cavern: a self-lit geode volume ---
    if (diaOn) {
      // cool ambient light over the whole chamber (air and wall alike), so the
      // room reads as one lit volume even with the lamp far from the walls;
      // radial falloff so the light dies into the rock, never a hard box edge
      const dcx = (diaR.x + diaR.w / 2) * cell + originX;
      const dcy = (diaR.y + diaR.h / 2) * cell + originY;
      const dRad = Math.max(diaR.w, diaR.h) * cell * 0.78;
      const dg = ctx.createRadialGradient(dcx, dcy, dRad * 0.1, dcx, dcy, dRad);
      dg.addColorStop(0, 'rgba(139,196,222,0.15)');
      dg.addColorStop(0.6, 'rgba(150,180,220,0.09)');
      dg.addColorStop(1, 'rgba(160,168,216,0)');
      ctx.fillStyle = dg;
      ctx.fillRect(dcx - dRad, dcy - dRad, dRad * 2, dRad * 2);
      drawGlow(glowCold, dcx, dcy, dRad, 0.12 + 0.03 * Math.sin(tNow * 0.6));
      if (glitterList.length) {
        ctx.fillStyle = '#dff5ff';
        for (let i = 0; i < glitterList.length; i += 3) {
          const a = glitterList[i + 2];
          if (a < 0.05) continue;
          ctx.globalAlpha = a;
          const gx = glitterList[i], gy = glitterList[i + 1];
          ctx.fillRect(gx - 1, gy - 1, 2, 2);
          if (a > 0.28) {
            ctx.globalAlpha = a * 0.5;
            ctx.fillRect(gx - 4, gy - 0.5, 8, 1);
            ctx.fillRect(gx - 0.5, gy - 4, 1, 8);
          }
        }
        ctx.globalAlpha = 1;
      }
      // slow drifting airborne motes: the geode's own dust of light
      if (Math.random() < dt * 6 && parts.length < P_MAX - 80) {
        spawn(1, diaR.x + Math.random() * diaR.w, diaR.y + Math.random() * diaR.h,
          (Math.random() - 0.5) * 0.2, -0.1 - Math.random() * 0.2, 2.5 + Math.random() * 2.5,
          Math.random() < 0.5 ? '#bfefff' : '#a8e8f5', '', Math.random() < 0.6 ? 1 : 2);
      }
    }

    // --- lamp glow haze over the open air ---
    if (hasGame) {
      const psx = px * cell + originX, psy = py * cell + originY;
      const rr = lampR * cell * 1.35;
      drawGlow(glowWarm, psx, psy, rr, 0.18 * flickI * (1 - coldMix) * (1 - waterMix * 0.5));
      if (coldMix > 0) drawGlow(glowCold, psx, psy, rr, 0.18 * flickI * coldMix);
      if (waterMix > 0) drawGlow(glowCold, psx, psy, rr, 0.10 * flickI * waterMix);
    }

    // --- crack overlays ---
    if (crackList.length) {
      ctx.fillStyle = rgbStr(palCur.rock[2], 1.9);
      for (let i = 0; i < crackList.length; i += 4) {
        ctx.globalAlpha = crackList[i + 3];
        ctx.fillText(crackList[i], crackList[i + 1], crackList[i + 2]);
      }
      ctx.globalAlpha = 1;
    }
    // --- trace flecks ---
    if (traceList.length) {
      for (let i = 0; i < traceList.length; i += 5) {
        ctx.globalAlpha = traceList[i + 2];
        ctx.fillStyle = traceList[i + 4];
        const size = traceList[i + 3];
        ctx.fillRect(traceList[i] - size * 0.5, traceList[i + 1] - size * 0.5, size, size);
      }
      ctx.globalAlpha = 1;
    }

    // --- exposed ore: glow pass (shadowBlur allowed here) ---
    if (oreDraw.length) {
      // combo tier 3+: the mountain sings - ore breathes at 2Hz with the music
      const shimmer = comboTier >= 3 ? 1 + 0.15 * Math.sin(tNow * 12.566) : 1;
      ctx.shadowBlur = cell * 0.55;
      for (let i = 0; i < oreDraw.length; i += 5) {
        const l = oreDraw[i + 4];
        // exposed ore always outranks ore-sense ghosts (alpha floor 0.45 > ghost cap 0.12)
        ctx.globalAlpha = clamp((0.45 + 0.55 * l) * shimmer, 0, 1);
        ctx.fillStyle = oreDraw[i + 1];
        ctx.shadowColor = oreDraw[i + 1];
        ctx.fillText(oreDraw[i], oreDraw[i + 2], oreDraw[i + 3]);
      }
      ctx.shadowBlur = 0;
      ctx.globalAlpha = 1;
    }

    // --- loose ore drops: fallen ore waiting for the magnet ---
    if (hasGame && typeof P.drops === 'function') drawDrops(P, originX, originY);

    // --- ore-sense ghosts through rock + vein sight ---
    drawOreGhosts(hasGame, W, st, px, py, seed, originX, originY);

    // --- camp settlement, whenever the surface is on screen ---
    if (y0 < 1) drawCampSettlement(originX, originY, false);

    // --- auto-tools ---
    if (hasGame) drawTools(P, W, originX, originY);

    // --- overdrive bursts ---
    drawOverdrive(dt, originX, originY);

    // --- player ---
    if (hasGame) drawPlayer(P, st, originX, originY, flickI, coldMix, dt, gameState);

    // --- particles ---
    updateParticles(dt);
    if (hasGame && gameState === 'run') updateAmbience(dt, stratum, px, py, lampR, st);
    drawParticles(originX, originY);

    // --- sense overlays ---
    if (hasGame) drawSenses(dt, P, originX, originY);
    else { assayFx.t += dt; pingFx.t += dt; }

    // --- submerged tint: the world through water ---
    if (submerged) {
      ctx.fillStyle = 'rgba(18,66,74,0.30)';
      ctx.fillRect(0, 0, vw, vh);
    }
    // --- unfiltered gas: soft green blur-vignette + haze ---
    if (gassed) {
      ctx.fillStyle = 'rgba(150,210,160,0.05)';
      ctx.fillRect(0, 0, vw, vh);
      ctx.globalAlpha = clamp(0.55 + 0.12 * Math.sin(tNow * 0.9), 0, 1);
      ctx.drawImage(gasVigCanvas, 0, 0, vw, vh);
      ctx.globalAlpha = 1;
    }

    // --- post: vignette (heavier with depth), whisper of grain ---
    const depthFrac = cfg.strata.length > 1 ? depthIdx / (cfg.strata.length - 1) : 0;
    ctx.globalAlpha = clamp(0.55 + 0.4 * depthFrac, 0, 1);
    ctx.drawImage(vigCanvas, 0, 0, vw, vh);
    ctx.globalAlpha = 1;
    drawGrain();
  }

  // ------------------------------------------------------------ fluids
  function drawFluids(seed) {
    const hc = cell / 2;
    // water: deep blue body, animated ≈/~, shimmer at the surface line
    if (waterList.length) {
      ctx.fillStyle = '#14294f';
      for (let i = 0; i < waterList.length; i += 6) {
        ctx.globalAlpha = clamp(0.30 + 0.45 * waterList[i + 2], 0, 0.8);
        ctx.fillRect(waterList[i] - hc, waterList[i + 1] - hc, cell, cell);
      }
      ctx.fillStyle = '#4f8fd9';
      for (let i = 0; i < waterList.length; i += 6) {
        const sx = waterList[i], sy = waterList[i + 1], l = waterList[i + 2];
        const x = waterList[i + 3], y = waterList[i + 4], surf = waterList[i + 5];
        const ph = hash2(seed ^ 0x3a7, x, y) * 6.283;
        const w = Math.sin(tNow * 1.8 + ph + x * 0.9);
        let a = 0.22 + 0.55 * l;
        if (surf) {
          a *= 0.85 + 0.35 * Math.sin(tNow * 2.4 + x * 1.1);
          if (l > 0.25 && Math.random() < 0.004 && parts.length < P_MAX - 60) {
            spawn(1, x + Math.random(), y + 0.15, (Math.random() - 0.5) * 0.3, -0.1, 0.9, '#9fd0e8', '', 1);
          }
        }
        ctx.globalAlpha = clamp(a, 0, 0.9);
        ctx.fillText(w > 0 ? '≈' : '~', sx, sy + (surf ? Math.sin(tNow * 2.2 + x * 1.3) * 1.5 : 0));
      }
      ctx.globalAlpha = 1;
    }
    // lava: it makes its own light - ember body, pulsing glyphs, rising motes
    if (lavaList.length) {
      ctx.fillStyle = '#3a120a';
      ctx.globalAlpha = 0.92;
      for (let i = 0; i < lavaList.length; i += 4) {
        ctx.fillRect(lavaList[i] - hc, lavaList[i + 1] - hc, cell, cell);
      }
      for (let i = 0; i < lavaList.length; i += 4) {
        const sx = lavaList[i], sy = lavaList[i + 1];
        const x = lavaList[i + 2], y = lavaList[i + 3];
        const h = hash2(seed ^ 0x1a7a, x, y);
        const pulse = 0.55 + 0.35 * Math.sin(tNow * 2.2 + h * 6.283);
        // self-glow: every third tile carries a soft ember bloom
        if (((x + y) % 3) === 0) drawGlow(glowEmber, sx, sy, cell * 2.6, 0.10 + 0.04 * pulse);
        ctx.fillStyle = h < 0.5 ? '#ff8a4d' : '#ffb073';
        ctx.globalAlpha = clamp(pulse, 0, 1);
        // per-column static jitter + a slow 0.5Hz bob so the surface never
        // reads as a machined rectangle; glyph varies per column too
        const cj = (hash2(seed ^ 0x77aa, x, 0) - 0.5) * 4;
        ctx.fillText(hash2(seed ^ 0x2b1, x, 0) < 0.6 ? '≈' : '~',
          sx, sy + cj + Math.sin(tNow * 3.1 + x * 0.55) * 1.4);
        if (Math.random() < 0.006 && parts.length < P_MAX - 60) {
          spawn(4, x + Math.random(), y + 0.2, (Math.random() - 0.5) * 0.4,
            -0.8 - Math.random() * 0.8, 2 + Math.random(), Math.random() < 0.5 ? '#ff8a4d' : '#ffd9a0', '', 2);
        }
      }
      ctx.globalAlpha = 1;
    }
    // gas: pale-green motes drifting in the pocket
    if (gasList.length) {
      ctx.fillStyle = '#9fd9a8';
      for (let i = 0; i < gasList.length; i += 5) {
        const sx = gasList[i], sy = gasList[i + 1], l = gasList[i + 2];
        const x = gasList[i + 3], y = gasList[i + 4];
        const ph = hash2(seed ^ 0x6a5, x, y) * 6.283;
        const ox = Math.sin(tNow * 0.6 + ph) * 0.30 * cell;
        const oy = Math.cos(tNow * 0.45 + ph * 1.7) * 0.22 * cell;
        ctx.globalAlpha = clamp((0.20 + 0.45 * l) * (0.6 + 0.4 * Math.sin(tNow * 1.1 + ph)), 0, 0.7);
        ctx.fillText('∴', sx + ox, sy + oy);
      }
      ctx.globalAlpha = 1;
    }
  }

  // ------------------------------------------------------------ loose ore drops
  // Small self-lit motes of the ore's own color: resting drops bob gently,
  // attracted ones streak toward the lamp.
  function drawDrops(P, originX, originY) {
    let ds = null;
    try { ds = P.drops(); } catch (e) { return; }
    if (!ds || !ds.length) return;
    ctx.font = smallFont;
    ctx.shadowBlur = cell * 0.4;
    for (let i = 0; i < ds.length; i++) {
      const d = ds[i];
      const o = cfg.ores[d.oreId];
      if (!o) continue;
      const sx = d.x * cell + originX;
      const sy = d.y * cell + originY + (d.attract ? 0 : Math.sin(tNow * 2.6 + i * 1.7) * 1.5);
      if (sx < -20 || sy < -20 || sx > vw + 20 || sy > vh + 20) continue;
      ctx.globalAlpha = d.attract ? 1 : 0.85;
      ctx.fillStyle = o.color;
      ctx.shadowColor = o.color;
      ctx.fillText(o.glyph, sx, sy);
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
    ctx.font = tileFont;
  }

  // ------------------------------------------------------------ ore-sense + vein sight ghosts
  function drawOreGhosts(hasGame, W, st, px, py, seed, originX, originY) {
    if (!hasGame || !W.oreNear || !st.cards) return;
    const senseLvl = st.cards.oresense | 0;
    const cavesong = !!(st.evolutions && st.evolutions.cavesong);
    const veinsight = (st.cards.veinsight | 0) > 0;
    const senseR = cavesong ? 12 : [0, 3, 5, 7][Math.min(3, senseLvl)];
    const queryR = Math.max(senseR, veinsight ? 12 : 0);
    if (queryR <= 0) return;
    if (tNow - oreSense.t > 0.22 || oreSense.r !== queryR) {
      const raw = W.oreNear(Math.round(px), Math.round(py), queryR) || [];
      // decorate with vein ids (tileAt scratch: copy immediately)
      for (let i = 0; i < raw.length; i++) {
        const o = raw[i];
        const t = W.tileAt(o.x, o.y);
        o.vein = t ? (t.vein | 0) : 0;
      }
      oreSense.list = raw;
      oreSense.t = tNow; oreSense.r = queryR;
    }
    const list = oreSense.list;
    if (!list || !list.length) return;
    const sr2 = (senseR + 0.5) * (senseR + 0.5);
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (!cfg.ores[o.oreId]) continue;
      if (!W.isSolid(o.x, o.y)) continue; // dug already
      const exposed = !W.isSolid(o.x, o.y - 1) || !W.isSolid(o.x, o.y + 1) || !W.isSolid(o.x - 1, o.y) || !W.isSolid(o.x + 1, o.y);
      if (exposed) continue;              // bright pass already shows it
      const dx = o.x + 0.5 - px, dy = o.y + 0.5 - py;
      const inSense = senseR > 0 && dx * dx + dy * dy <= sr2;
      const inVein = veinsight && o.vein && exposedVeins.has(o.vein);
      if (!inSense && !inVein) continue;
      let a;
      if (inVein) {
        // vein sight: the whole ribbon hums a little brighter than a ghost
        a = clamp(0.10 + 0.06 * Math.sin(tNow * 2.1 + hash2(seed, o.x, o.y) * 6.28), 0.05, 0.16);
      } else {
        a = clamp(0.07 + 0.04 * Math.sin(tNow * 2.1 + hash2(seed, o.x, o.y) * 6.28), 0.03, 0.12);
      }
      ctx.globalAlpha = a;
      ctx.fillStyle = cfg.ores[o.oreId].color;
      ctx.fillText(cfg.ores[o.oreId].glyph, (o.x + 0.5) * cell + originX, (o.y + 0.5) * cell + originY);
    }
    ctx.globalAlpha = 1;
  }

  // ------------------------------------------------------------ auto-tools
  const droneTrails = [];
  let lastPulseT = null; // thumper falling-edge detector for the shake impulse
  function drawTools(P, W, originX, originY) {
    const st = P.state;
    const cards = st.cards || {};
    const evos = st.evolutions || {};
    // orbit bits
    if (typeof P.orbitBits === 'function') {
      const bits = P.orbitBits();
      if (bits && bits.length) {
        ctx.fillStyle = '#d4dbe6';
        for (let i = 0; i < bits.length; i++) {
          const b = bits[i];
          const sx = b.x * cell + originX, sy = b.y * cell + originY;
          ctx.globalAlpha = 0.9;
          ctx.fillText('⊚', sx, sy);
          // faint motion trail
          const rx = b.x - st.x, ry = b.y - st.y;
          const ca = Math.cos(-0.38), sa = Math.sin(-0.38);
          const txp = st.x + rx * ca - ry * sa, typ = st.y + rx * sa + ry * ca;
          ctx.globalAlpha = 0.22;
          ctx.fillText('·', txp * cell + originX, typ * cell + originY);
        }
        ctx.globalAlpha = 1;
      }
    }
    // pick cyclone blades: whirling pickaxes, warm-tinted, opposite spin
    if (typeof P.whirlBlades === 'function') {
      const blades = P.whirlBlades();
      if (blades && blades.length) {
        ctx.fillStyle = '#e8cc9a';
        for (let i = 0; i < blades.length; i++) {
          const b = blades[i];
          const sx = b.x * cell + originX, sy = b.y * cell + originY;
          ctx.globalAlpha = 0.85;
          ctx.save();
          ctx.translate(sx, sy);
          ctx.rotate(b.angle + Math.PI / 2);
          ctx.fillText('⛏', 0, 0);
          ctx.restore();
          // trailing gleam behind the spin (blades run counter to the orbit)
          const rx = b.x - st.x, ry = b.y - st.y;
          const ca = Math.cos(0.45), sa = Math.sin(0.45);
          const txp = st.x + rx * ca - ry * sa, typ = st.y + rx * sa + ry * ca;
          ctx.globalAlpha = 0.2;
          ctx.fillText('·', txp * cell + originX, typ * cell + originY);
        }
        ctx.globalAlpha = 1;
      }
    }
    // thumper shock ring
    if (typeof P.thumperPulse === 'function') {
      const pulse = P.thumperPulse();
      if (pulse && pulse.t < 0.15 && (lastPulseT === null || pulse.t < lastPulseT)) {
        shake(2.2); // fresh pulse this frame
      }
      lastPulseT = pulse ? pulse.t : null;
      if (pulse && pulse.t >= 0 && pulse.t < 0.7) {
        const f = pulse.t / 0.7;
        const ease = 1 - (1 - f) * (1 - f);
        const r = (0.4 + pulse.radius * ease) * cell;
        const sx = st.x * cell + originX, sy = st.y * cell + originY;
        ctx.strokeStyle = rgbStr(palCur.accent, 1.6);
        ctx.lineWidth = 2.5;
        ctx.globalAlpha = 0.55 * (1 - f);
        ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.2832); ctx.stroke();
        ctx.lineWidth = 6;
        ctx.globalAlpha = 0.14 * (1 - f);
        ctx.beginPath(); ctx.arc(sx, sy, r * 0.82, 0, 6.2832); ctx.stroke();
        ctx.globalAlpha = 1;
      }
    }
    // bore laser: bright core + faint sheath along digDir while digging
    const laserLvl = cards.laser | 0;
    if ((laserLvl > 0 || evos.sunlance) && st.digDir && st.digDir.dx !== undefined) {
      const len = evos.sunlance ? 9 : 1.5 + (laserLvl === 1 ? 2 : 4);
      const sx = st.x * cell + originX, sy = st.y * cell + originY;
      const ex = (st.x + st.digDir.dx * len) * cell + originX;
      const ey = (st.y + st.digDir.dy * len) * cell + originY;
      const pulse = 0.8 + 0.2 * Math.sin(tNow * 21);
      ctx.lineCap = 'round';
      ctx.strokeStyle = evos.sunlance ? '#ffd98a' : rgbStr(palCur.accent, 1.5);
      ctx.lineWidth = evos.sunlance ? 9 : 7;
      ctx.globalAlpha = 0.13 * pulse;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.strokeStyle = '#fff2da';
      ctx.lineWidth = 2;
      ctx.globalAlpha = 0.75 * pulse;
      ctx.beginPath(); ctx.moveTo(sx, sy); ctx.lineTo(ex, ey); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    // worm drones: 3 '~' segments trailing along their path
    if (typeof P.drones === 'function') {
      const ds = P.drones();
      if (ds && ds.length) {
        for (let i = 0; i < ds.length; i++) {
          const d = ds[i];
          let tr = droneTrails[i];
          if (!tr) { tr = droneTrails[i] = []; }
          const last = tr.length ? tr[tr.length - 1] : null;
          if (!last || Math.hypot(d.x - last.x, d.y - last.y) > 0.42) {
            tr.push({ x: d.x, y: d.y });
            if (tr.length > 6) tr.shift();
          }
          ctx.fillStyle = '#c2a67e';
          ctx.globalAlpha = 0.95;
          ctx.fillText('~', d.x * cell + originX, d.y * cell + originY);
          const s1 = tr.length >= 2 ? tr[tr.length - 2] : null;
          const s2 = tr.length >= 4 ? tr[tr.length - 4] : null;
          if (s1) { ctx.globalAlpha = 0.55; ctx.fillText('~', s1.x * cell + originX, s1.y * cell + originY); }
          if (s2) { ctx.globalAlpha = 0.28; ctx.fillText('~', s2.x * cell + originX, s2.y * cell + originY); }
        }
        ctx.globalAlpha = 1;
      } else if (droneTrails.length) droneTrails.length = 0;
    }
  }

  // ------------------------------------------------------------ overdrive bursts
  function drawOverdrive(dt, originX, originY) {
    for (let i = ovFx.length - 1; i >= 0; i--) {
      const ov = ovFx[i];
      ov.t += dt;
      if (ov.t > 0.9) { ovFx.splice(i, 1); continue; }
      const f = ov.t / 0.9;
      const ease = 1 - (1 - f) * (1 - f) * (1 - f);
      const sx = ov.x * cell + originX, sy = ov.y * cell + originY;
      // the flash
      drawGlow(glowWarm, sx, sy, ov.r * cell * 1.8, 0.55 * (1 - f));
      // the ring
      const r = (0.5 + ov.r * ease) * cell;
      ctx.strokeStyle = '#ffe9b0';
      ctx.lineWidth = 3;
      ctx.globalAlpha = 0.7 * (1 - f);
      ctx.beginPath(); ctx.arc(sx, sy, r, 0, 6.2832); ctx.stroke();
      ctx.lineWidth = 7;
      ctx.globalAlpha = 0.16 * (1 - f);
      ctx.beginPath(); ctx.arc(sx, sy, r * 0.72, 0, 6.2832); ctx.stroke();
      ctx.globalAlpha = 1;
    }
  }

  // ------------------------------------------------------------ the miner
  // Landing squash + dust, jump stretch, glide pose, dash trail, grapnel
  // line + hook, overdrive-charged shimmer. One small warm figure.
  function grapnelInfo(st) {
    const g = st.grapple || st.grapnel || st.hook || null;
    if (!g || typeof g !== 'object') return null;
    // player.js exposes st.grapple as a bare {x, y} while reeling (presence =
    // active); other shapes may carry explicit flags - accept both.
    const hasFlags = ('active' in g) || ('hooked' in g) || ('firing' in g) ||
      ('flying' in g) || ('reeling' in g) || ('state' in g);
    const active = !hasFlags || g.active || g.hooked || g.firing || g.flying || g.reeling ||
      g.state === 'fly' || g.state === 'reel' || g.state === 'hooked';
    if (!active) return null;
    const gx = g.x != null ? g.x : (g.hx != null ? g.hx : g.tx);
    const gy = g.y != null ? g.y : (g.hy != null ? g.hy : g.ty);
    if (gx == null || gy == null || !isFinite(gx) || !isFinite(gy)) return null;
    return { gx, gy, bit: !hasFlags || !!(g.hooked || g.state === 'hooked' || g.state === 'reel' || g.reeling) };
  }

  function drawPlayer(P, st, originX, originY, flickI, coldMix, dt, gameState) {
    const frozen = gameState !== 'run';

    // motion bookkeeping (only while the sim moves)
    if (!frozen) {
      // dash trail: a large single-frame displacement leaves a streak
      if (prevPX !== null) {
        const ddx = st.x - prevPX, ddy = st.y - prevPY;
        const dist = Math.hypot(ddx, ddy);
        if (dist > 1.2 && dist < 30) {
          const steps = Math.min(14, Math.ceil(dist * 2));
          for (let i = 0; i < steps; i++) {
            const f = i / steps;
            spawn(1, prevPX + ddx * f, prevPY + ddy * f,
              (Math.random() - 0.5) * 0.6, (Math.random() - 0.5) * 0.6, 0.35 + f * 0.25, '#ffe9b0', '', 2);
          }
          spawn(0, st.x, st.y, -ddx * 0.4, -ddy * 0.4, 0.4, rgbStr(palCur.rock[2], 1.6), '', 2);
        }
      }
      // landing: squash + a puff of dust
      if (st.grounded && !prevGrounded && prevVy > 5) {
        squashT = 0.16;
        const n = Math.min(10, 3 + ((prevVy / 3) | 0));
        for (let i = 0; i < n; i++) {
          spawn(0, st.x + (Math.random() - 0.5) * 0.8, st.y + 0.45,
            (Math.random() - 0.5) * 3.2, -0.4 - Math.random() * 0.8, 0.35 + Math.random() * 0.3, rgbStr(palCur.rock[1], 1.6), '', 2);
        }
        if (prevVy > 14) shake(1.5);
      }
      prevGrounded = st.grounded;
      prevVy = st.vy;
      prevPX = st.x; prevPY = st.y;
      if (squashT > 0) squashT = Math.max(0, squashT - dt);
    }

    const moving = Math.abs(st.vx) + Math.abs(st.vy) > 0.15;
    const bob = st.grounded
      ? (moving ? Math.sin(tNow * 9) * cell * 0.07 : Math.sin(tNow * 1.6) * cell * 0.025)
      : 0;
    const sx = st.x * cell + originX, syy = st.y * cell + originY + bob;

    // grapnel: taut line to the bite point, hook glyph at the end
    const gi = grapnelInfo(st);
    if (gi) {
      const gx = gi.gx * cell + originX, gy = gi.gy * cell + originY;
      ctx.strokeStyle = '#b8a888';
      ctx.lineWidth = 1.2;
      ctx.globalAlpha = 0.7;
      ctx.beginPath(); ctx.moveTo(sx, syy); ctx.lineTo(gx, gy); ctx.stroke();
      ctx.fillStyle = gi.bit ? '#e8d9b0' : '#b8a888';
      ctx.globalAlpha = 0.95;
      ctx.font = smallFont;
      ctx.fillText('✕', gx, gy);
      ctx.font = tileFont;
      ctx.globalAlpha = 1;
    }

    // overdrive charged: a patient gold shimmer around the figure
    if (st.overdrive) {
      const pr = cell * (1.15 + 0.08 * Math.sin(tNow * 6.283));
      ctx.strokeStyle = '#e8c355';
      ctx.lineWidth = 1.5;
      ctx.globalAlpha = 0.20 + 0.12 * Math.sin(tNow * 12.566);
      ctx.beginPath(); ctx.arc(sx, syy, pr, 0, 6.2832); ctx.stroke();
      ctx.globalAlpha = 1;
    }

    drawGlow(glowWarm, sx, syy, cell * 1.5, 0.20 * flickI);

    // glide pose: canvas wings spread over the head
    const gliding = st.gliding === true ||
      (!st.grounded && st.cards && (st.cards.glide | 0) > 0 && st.vy > 0.8 && st.vy < 4.5);
    if (gliding) {
      ctx.fillStyle = '#d9c9a0';
      ctx.globalAlpha = 0.85;
      ctx.fillText('⌒', sx, syy - cell * 0.72);
      ctx.globalAlpha = 1;
    }

    // the figure, squashed by landings and stretched by leaps
    let sqX = 1, sqY = 1;
    if (squashT > 0) {
      const s = Math.sin((squashT / 0.16) * Math.PI) * 0.25;
      sqX = 1 + s; sqY = 1 - s;
    } else if (!st.grounded && st.vy < -6) {
      sqX = 0.90; sqY = 1.12;
    }
    ctx.shadowColor = coldMix > 0.3 ? '#9db4e8' : '#ffb86b';
    ctx.shadowBlur = cell * 0.6;
    ctx.fillStyle = '#f5ead2';
    if (sqX !== 1 || sqY !== 1) {
      ctx.save();
      ctx.translate(sx, syy);
      ctx.scale(sqX, sqY);
      ctx.fillText('@', 0, 0);
      ctx.restore();
    } else {
      ctx.fillText('@', sx, syy);
    }
    ctx.shadowBlur = 0;
  }

  // ------------------------------------------------------------ assay / ping overlays
  function drawSenses(dt, P, originX, originY) {
    const st = P.state;
    // assay: compass arc + richness text, fades over 3s
    assayFx.t += dt;
    if (assayFx.t < 3) {
      const f = 1 - assayFx.t / 3;
      const a = f < 0.85 ? f / 0.85 : 1;
      const sx = st.x * cell + originX, sy = st.y * cell + originY;
      const accent = rgbStr(palCur.accent, 1.5);
      if (assayFx.dir) {
        const ang = Math.atan2(assayFx.dir.dy, assayFx.dir.dx);
        ctx.strokeStyle = accent;
        ctx.lineWidth = 2;
        ctx.globalAlpha = 0.7 * a;
        ctx.beginPath();
        ctx.arc(sx, sy, cell * 2.4, ang - 0.5, ang + 0.5);
        ctx.stroke();
        // pointer dot at arc apex
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.9 * a;
        const dx2 = sx + Math.cos(ang) * cell * 2.75, dy2 = sy + Math.sin(ang) * cell * 2.75;
        ctx.fillRect(dx2 - 1.5, dy2 - 1.5, 3, 3);
      }
      ctx.font = smallFont;
      ctx.globalAlpha = 0.9 * a;
      ctx.fillStyle = '#e0d8c0';
      let txt;
      if (assayFx.dir || assayFx.richness > 0.02) {
        const grade = assayFx.richness > 0.66 ? 'rich' : assayFx.richness > 0.33 ? 'fair' : 'faint';
        txt = 'assay ' + Math.round(assayFx.richness * 100) + '% · ' + grade;
        if (assayFx.dist != null) txt += ' · ~' + Math.round(assayFx.dist) + 'm';
      } else txt = 'assay · nothing near';
      ctx.fillText(txt, sx, sy - cell * 3.4);
      ctx.font = tileFont;
      ctx.globalAlpha = 1;
    }
    // ping: expanding ring + echo glyphs, fades over 4s
    pingFx.t += dt;
    if (pingFx.t < 4 && pingFx.echoes) {
      const sx = pingFx.px * cell + originX, sy = pingFx.py * cell + originY;
      const ringR = Math.min(pingFx.t * 7.5, pingFx.maxR);
      const ringA = clamp(0.5 * (1 - pingFx.t / 1.6), 0, 0.5);
      if (ringA > 0.01) {
        ctx.strokeStyle = rgbStr(palCur.accent, 1.4);
        ctx.lineWidth = 1.5;
        ctx.globalAlpha = ringA;
        ctx.beginPath(); ctx.arc(sx, sy, ringR * cell, 0, 6.2832); ctx.stroke();
      }
      const fade = 1 - pingFx.t / 4;
      for (let i = 0; i < pingFx.echoes.length; i++) {
        const e = pingFx.echoes[i];
        const d = Math.hypot(e.dx, e.dy);
        if (d > ringR) continue; // revealed as the ring passes
        const reveal = clamp((ringR - d) * 1.5, 0, 1);
        const isVein = e.kind === 'vein';
        ctx.globalAlpha = clamp(reveal * fade * (isVein ? 0.9 : 0.6), 0, 1);
        ctx.fillStyle = isVein ? '#e8c355' : '#8fa0b8';
        ctx.fillText(isVein ? '✧' : '◦',
          (pingFx.px + e.dx) * cell + originX, (pingFx.py + e.dy) * cell + originY);
      }
      ctx.globalAlpha = 1;
    }
  }

  // ------------------------------------------------------------ public API
  // States: 'title' | 'camp' -> the settlement at dusk (self-contained,
  // no world access); 'run' -> the underground; 'levelup' -> the frozen
  // run, drifting slowly, dimmed ~50% beneath the card panel;
  // 'paused' -> hold the last frame dimmed.
  function draw(dt, gameState) {
    if (!ctx || vw < 4 || vh < 4) return;
    dt = clamp(dt || 0, 0, 0.1);
    try {
      if (gameState !== lastState) {
        MS.log('info', 'render', 'state', { from: lastState, to: gameState });
        if (gameState !== 'paused') pausedDimmed = false;
        if (gameState === 'title' || gameState === 'camp') {
          if (lastState !== 'title' && lastState !== 'camp') camSnap = true;
        }
        lastState = gameState;
      }
      if (gameState === 'paused') {
        if (!pausedDimmed) {
          // repaint the frozen scene first: a resize while paused clears the
          // canvas backing store, and a bare veil over that is pure black
          drawRunScene(0, gameState);
          ctx.fillStyle = 'rgba(3,3,6,0.55)';
          ctx.fillRect(0, 0, vw, vh);
          pausedDimmed = true;
        }
        return; // hold the dimmed frame
      }
      if (gameState === 'title' || gameState === 'camp') {
        tNow += dt;
        drawSurface(dt, gameState === 'camp');
        return;
      }
      if (gameState === 'levelup') {
        // the world holds its breath: particles drift at quarter speed
        const slow = dt * 0.25;
        tNow += slow;
        drawRunScene(slow, gameState);
        ctx.fillStyle = 'rgba(4,4,8,0.5)';
        ctx.fillRect(0, 0, vw, vh);
        return;
      }
      // 'run'
      tNow += dt;
      drawRunScene(dt, gameState);
    } catch (e) {
      if (tNow - lastErrT > 2) {
        lastErrT = tNow;
        MS.log('error', 'render', 'draw failed', { state: gameState, err: String(e && e.stack || e) });
      }
    }
  }

  function shake(mag) {
    shakeMag = Math.min(12, shakeMag + (mag || 0));
  }

  return { init, draw, shake };
})();
