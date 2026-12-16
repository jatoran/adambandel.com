// HOLLOW MOUNTAIN v2 - world module: chunked deterministic per-run generation,
// fluids (water/lava/gas), landmark features, supply caches, damage with the
// flood-on-break rule, prospecting queries (assay / ping / oreNear).
//
// v2 structural notes:
//   - A FRESH world per run: init(seed) wipes everything. There is no dug-tile
//     persistence and no serialize() - the underground regenerates every descent.
//   - New materials: mat 7 = supply cache crate (break -> 'cacheOpen'),
//     mat 8 = vault door (takes damage ONLY when damage() gets opts.canVault).
//   - Fluid layer (Uint8 per tile, only ever non-zero on air tiles):
//     0 none, 1 water, 2 lava, 3 gas.
//   - Landmark features (one each per run, deterministic from the run seed):
//     river, crevasse, diamond cavern (ore 18 exists ONLY there), great lake,
//     magma channel with glass bridges, sealed ruin walled in vault doors.
//
// Determinism: everything derives from MS.util.hash2 / mulberry32 / noise2
// seeded from the run seed. The same seed always yields an identical world,
// including regenerated chunks. Math.random is never used. Feature placements
// are computed up front in init() so any chunk knows which features cross it.
//
// Allocation notes:
//   - tileAt() returns a single REUSED scratch object (or one of the frozen
//     AIR / BEDROCK sentinels). Callers must copy fields they want to retain;
//     never hold the returned reference across another tileAt call.
//   - damage() returns a small fresh literal (a few calls per frame at most).
'use strict';
window.MS = window.MS || {};

MS.world = (function () {
  const util = MS.util;
  const cfg = MS.config;

  const W = cfg.world.width;
  const CH = cfg.world.chunkRows;
  const MAX_DEPTH = cfg.world.maxDepth;
  const CAMP_X = cfg.world.campX;
  const RES = cfg.world.resources || {};
  const ROCK = cfg.rock;
  const ORES = cfg.ores;
  const STRATA = cfg.strata;
  const CHUNK_TILES = W * CH;
  const MAX_CI = Math.ceil(MAX_DEPTH / CH) - 1;

  const GEODE_ORE = 13;
  const STARMETAL_ORE = 16;
  const HEARTSHARD_ORE = 17;
  const DIAMOND_ORE = 18;
  const MAT_CACHE = 7;
  const MAT_VAULT = 8;
  const RELIC_ORE = 19;
  const FLUID_WATER = 1;
  const FLUID_LAVA = 2;
  const FLUID_GAS = 3;

  const GAS_MIN_Y = cfg.gas.minY;
  const GAS_CHANCE = cfg.gas.chance;
  const TRACE_OUTER_CHANCE = Number.isFinite(Number(RES.traceOuterChance))
    ? util.clamp(Number(RES.traceOuterChance), 0, 1)
    : 0.38;

  // 8 directions, ordered so +-1 index = 45 degree turn.
  const DIRS8 = [[1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0], [-1, -1], [0, -1], [1, -1]];
  const DIRS4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
  const TRACE_RING2 = [[2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [1, -1], [-1, 1], [-1, -1]];

  // Deterministic search order for settling a cache into nearby rock.
  const CACHE_OFFS = [
    [0, 0], [1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1],
    [2, 0], [-2, 0], [0, 2], [0, -2], [2, 1], [-2, 1], [2, -1], [-2, -1], [3, 0], [-3, 0], [0, 3],
  ];

  // ---- sentinels & scratch -------------------------------------------------

  const AIR = Object.freeze({ mat: 0, ore: 0, hp: 0, maxHp: 0, vein: 0, trace: 0, fluid: 0 });
  // Bedrock reads as deepest rock so the renderer has a sane glyph/palette,
  // but damage() refuses to touch out-of-bounds tiles, so it never breaks.
  const BEDROCK = Object.freeze({ mat: 6, ore: 0, hp: Infinity, maxHp: Infinity, vein: 0, trace: 0, fluid: 0 });
  const scratch = { mat: 0, ore: 0, hp: 0, maxHp: 0, vein: 0, trace: 0, fluid: 0 };

  // ---- module state --------------------------------------------------------

  let seed = 1;
  // Derived salted seeds (recomputed in init).
  let sMatPatch = 0, sMatJit = 0, sCave = 0, sCaveFine = 0, sRich = 0, sTrace = 0;
  let sGas = 0, sRiverPath = 0, sRiverH = 0, sCrevL = 0, sCrevR = 0;
  let sDiaRag = 0, sDiaOre = 0, sCacheN = 0, sCacheX = 0, sCacheY = 0;
  let sRelicN = 0, sRelicX = 0, sRelicY = 0;

  const chunks = new Map();        // chunkIndex -> {mat, ore, hp, vein, trace, fluid}
  let lastCi = -1;                 // 1-entry chunk cache (tile access is spatially coherent)
  let lastChunk = null;

  // Per-stratum caches built at init.
  const matCumCache = new Map();   // stratum.key -> [[matId, cumFraction], ...]
  const oreWeightCache = new Map();// stratum.key -> {ids:[], weights:[], total}

  // Run layout, computed up front in init().
  let placements = [];             // internal feature geometry
  let featurePubs = [];            // public [{kind, x, y, w, h}] ((x, y) = feature center)
  const featureByChunk = new Map();// chunkIndex -> [placement]
  const cacheByChunk = new Map();  // chunkIndex -> [{x, y}]
  const relicByChunk = new Map();  // chunkIndex -> [{x, y}] ancient relic gems
  const guaranteeChunks = new Map();// chunkIndex -> near-shaft bypass vein count
  const guaranteeAnchors = new Map();// start chunk -> landing/berth y for nearby guarantees
  let startDepths = [0];           // Elevator start depths (0 always)
  let shaftBottom = 6;             // last carved shaft row

  // ---- helpers -------------------------------------------------------------

  function stratumAt(y) {
    if (y < STRATA[0].yMin) return STRATA[0];
    for (let i = 0; i < STRATA.length; i++) {
      if (y < STRATA[i].yMax) return STRATA[i];
    }
    return STRATA[STRATA.length - 1];
  }

  function primaryMat(st) { return st.mats[0][0]; }

  function buildStratumCaches() {
    matCumCache.clear();
    oreWeightCache.clear();
    for (const st of STRATA) {
      let total = 0;
      for (const [, w] of st.mats) total += w;
      let acc = 0;
      const cum = [];
      for (const [mid, w] of st.mats) {
        acc += w;
        cum.push([mid, acc / total]);
      }
      matCumCache.set(st.key, cum);

      // Vein ore roulette: exclude geode (it spawns as pockets, not ribbons).
      // Diamond (rarity 0) never appears in any stratum list - caverns only.
      const ids = [], weights = [];
      let wTotal = 0;
      for (const oid of st.oreIds) {
        if (oid === GEODE_ORE) continue;
        const od = ORES[oid];
        if (!od || !(od.rarity > 0)) continue;
        ids.push(oid);
        weights.push(od.rarity);
        wTotal += od.rarity;
      }
      oreWeightCache.set(st.key, { ids, weights, total: wTotal });
    }
  }

  function pickOre(st, rng) {
    const tab = oreWeightCache.get(st.key);
    if (!tab || tab.total <= 0 || tab.ids.length === 0) { rng(); return 0; }
    let roll = rng() * tab.total;
    for (let i = 0; i < tab.ids.length; i++) {
      roll -= tab.weights[i];
      if (roll <= 0) return tab.ids[i];
    }
    return tab.ids[tab.ids.length - 1];
  }

  function setAirI(c, i) {
    c.mat[i] = 0; c.ore[i] = 0; c.vein[i] = 0; c.trace[i] = 0; c.hp[i] = 0; c.fluid[i] = 0;
  }

  function setRockI(c, i, m) {
    c.mat[i] = m; c.hp[i] = ROCK[m].hp; c.ore[i] = 0; c.vein[i] = 0; c.trace[i] = 0; c.fluid[i] = 0;
  }

  // ---- run layout: start depths, feature placements, cache positions -------

  function computeStartDepths() {
    startDepths = [0];
    // The shaft extends only as deep as the UNLOCKED Elevator berths ("each
    // level extends the shaft"); read them from the kit at init time. This is
    // still deterministic within the run - the kit only changes at camp.
    let unlocked = null;
    try {
      if (MS.base && typeof MS.base.kit === 'function') {
        const k = MS.base.kit();
        if (k && Array.isArray(k.startDepths)) unlocked = k.startDepths;
      }
    } catch (e) {
      MS.log('warn', 'world', 'MS.base.kit unavailable; falling back to config elevator depths', { err: String(e) });
    }
    if (unlocked) {
      for (const d of unlocked) {
        if (typeof d === 'number' && isFinite(d) && d > 0) startDepths.push(Math.floor(d));
      }
    } else {
      const elev = (cfg.buildings || []).find(b => b.key === 'elevator');
      if (elev && Array.isArray(elev.fx)) {
        for (const fx of elev.fx) {
          if (fx && typeof fx.startDepth === 'number' && fx.startDepth > 0) startDepths.push(fx.startDepth);
        }
      }
    }
    startDepths.sort((a, b) => a - b);
    const maxStart = startDepths[startDepths.length - 1];
    // Even with no Elevator the entry shaft runs 16 deep: the opening drop of
    // a run is a held breath, not a step off a curb.
    shaftBottom = maxStart > 0 ? Math.min(maxStart + 4, MAX_DEPTH - 2) : 16;

    guaranteeChunks.clear();
    guaranteeAnchors.clear();
    // 2 bypass veins in the chunk holding each start depth (3 for the surface
    // start), 1 in the next two: every start finds early ore without
    // front-loading the whole XP curve.
    for (const d of startDepths) {
      const c0 = Math.min((d / CH) | 0, MAX_CI);
      guaranteeChunks.set(c0, Math.max(guaranteeChunks.get(c0) | 0, d === 0 ? 3 : 2));
      guaranteeAnchors.set(c0, d === 0 ? 16 : d);
      if (c0 + 1 <= MAX_CI) guaranteeChunks.set(c0 + 1, Math.max(guaranteeChunks.get(c0 + 1) | 0, 1));
      if (c0 + 2 <= MAX_CI) guaranteeChunks.set(c0 + 2, Math.max(guaranteeChunks.get(c0 + 2) | 0, 1));
    }
  }

  // Pick an x-range of width fw on one side of the shaft column so no
  // landmark (except the full-width river) intersects the elevator shaft.
  // side: 0 = left of camp, 1 = right of camp.
  function pickSideX(fw, side, frng) {
    const margin = 8, edge = 4;
    const leftLo = edge, leftHi = CAMP_X - margin - fw;
    const rightLo = CAMP_X + margin, rightHi = W - edge - fw;
    let lo, hi;
    if (side === 0 && leftHi >= leftLo) { lo = leftLo; hi = leftHi; }
    else if (rightHi >= rightLo) { lo = rightLo; hi = rightHi; }
    else { lo = leftLo; hi = Math.max(leftLo, leftHi); }
    return lo + Math.floor(frng() * (hi - lo + 1));
  }

  function riverCenterY(p, x) {
    return p.baseY + Math.round((util.noise2(sRiverPath, x, 0, 26) - 0.5) * 2 * p.amp);
  }
  function riverHeightAt(x) {
    return 3 + Math.floor(util.noise2(sRiverH, x, 0, 31) * 3); // 3..5 tall
  }

  function computePlacements() {
    placements = [];
    featurePubs = [];
    featureByChunk.clear();
    let diamondSide = 0;

    const list = cfg.features || [];
    for (let idx = 0; idx < list.length; idx++) {
      const f = list[idx];
      const frng = util.mulberry32((seed ^ (0xFEA70003 + Math.imul(idx + 1, 0x9E3779B1))) >>> 0);
      const bandLo = f.band[0], bandHi = f.band[1];
      const vidBase = (0x40000000 + idx * 16) >>> 0;
      let p = null, pub = null;

      if (f.kind === 'river') {
        const amp = 8;
        const baseY = util.clamp(bandLo + 10 + Math.floor(frng() * Math.max(1, bandHi - bandLo - 26)), bandLo + 10, bandHi - 16);
        p = { kind: 'river', baseY, amp, rect: { x0: 0, x1: W - 1, y0: baseY - amp - 1, y1: baseY + amp + 7 } };
        const ex = 12 + Math.floor(frng() * (W - 24));
        pub = { kind: 'river', x: ex, y: riverCenterY(p, ex), w: W, h: amp * 2 + 5 };
      } else if (f.kind === 'crevasse') {
        const H = 30 + Math.floor(frng() * 16);        // 30..45 tall
        const Wd = 8 + Math.floor(frng() * 7);         // 8..14 wide
        const side = frng() < 0.5 ? 0 : 1;
        const x0 = pickSideX(Wd + 6, side, frng) + 3;
        const topY = util.clamp(bandLo + Math.floor(frng() * Math.max(1, bandHi - bandLo - H)), bandLo, bandHi - H);
        p = { kind: 'crevasse', x0, wd: Wd, topY, botY: topY + H - 1,
              rect: { x0: x0 - 3, x1: x0 + Wd + 3, y0: topY, y1: topY + H - 1 } };
        pub = { kind: 'crevasse', x: x0 + (Wd >> 1), y: topY + (H >> 1), w: Wd, h: H };
      } else if (f.kind === 'diamond') {
        const rx = 15, ry = 9;
        diamondSide = frng() < 0.5 ? 0 : 1;
        const cx = pickSideX(2 * rx + 4, diamondSide, frng) + rx + 2;
        const cy = util.clamp(bandLo + ry + 2 + Math.floor(frng() * Math.max(1, bandHi - bandLo - 2 * ry - 4)), bandLo + ry + 2, bandHi - ry - 2);
        p = { kind: 'diamond', cx, cy, rx, ry, vid: vidBase,
              rect: { x0: cx - rx - 2, x1: cx + rx + 2, y0: cy - ry - 2, y1: cy + ry + 2 } };
        pub = { kind: 'diamond', x: cx, y: cy, w: 2 * rx, h: 2 * ry };
      } else if (f.kind === 'lake') {
        const hw = 12, depth = 12;
        const side = 1 - diamondSide;  // diamond and lake share a band: keep them apart
        const cx = pickSideX(2 * hw + 6, side, frng) + hw + 3;
        const topY = util.clamp(bandLo + 2 + Math.floor(frng() * Math.max(1, bandHi - bandLo - depth - 8)), bandLo + 2, bandHi - depth - 2);
        p = { kind: 'lake', cx, hw, depth, topY, waterY: topY + 2,
              rect: { x0: cx - hw - 2, x1: cx + hw + 2, y0: topY, y1: topY + depth + 6 } };
        pub = { kind: 'lake', x: cx, y: topY + 2 + (depth >> 1), w: 2 * hw, h: depth };
      } else if (f.kind === 'magma') {
        const w = 40;
        const side = frng() < 0.5 ? 0 : 1;
        const x0 = pickSideX(w + 4, side, frng) + 2;
        const cavTop = util.clamp(bandLo + 4 + Math.floor(frng() * Math.max(1, bandHi - bandLo - 18)), bandLo + 4, bandHi - 12);
        // 2-3 glass bridges (thin basalt walkways) across the run, jumpable gaps.
        const nB = 2 + (frng() < 0.5 ? 0 : 1);
        const gap = 3;
        const bw = Math.floor((w - (nB - 1) * gap) / nB);
        const bridges = [];
        for (let b = 0; b < nB; b++) {
          const bx0 = x0 + b * (bw + gap);
          const bx1 = (b === nB - 1) ? x0 + w - 1 : bx0 + bw - 1;
          bridges.push([bx0, bx1]);
        }
        p = { kind: 'magma', x0, w, cavTop, bridges,
              rect: { x0: x0 - 1, x1: x0 + w, y0: cavTop, y1: cavTop + 9 } };
        pub = { kind: 'magma', x: x0 + (w >> 1), y: cavTop + 4, w, h: 8 };
      } else if (f.kind === 'ruin') {
        const w = 16, h = 10;
        const side = frng() < 0.5 ? 0 : 1;
        const x0 = pickSideX(w + 4, side, frng) + 2;
        const topY = util.clamp(bandLo + 4 + Math.floor(frng() * Math.max(1, bandHi - bandLo - h - 8)), bandLo + 4, Math.min(bandHi - h, MAX_DEPTH - h - 2));
        p = { kind: 'ruin', x0, topY, vidA: (vidBase + 1) >>> 0, vidB: (vidBase + 2) >>> 0, vidC: (vidBase + 3) >>> 0,
              rect: { x0, x1: x0 + w - 1, y0: topY, y1: topY + h - 1 } };
        pub = { kind: 'ruin', x: x0 + (w >> 1), y: topY + (h >> 1), w, h };
      } else {
        MS.log('warn', 'world', 'unknown feature kind in config; skipped', { kind: f.kind });
        continue;
      }

      placements.push(p);
      featurePubs.push(pub);
      const ciFrom = Math.max(0, (p.rect.y0 / CH) | 0);
      const ciTo = Math.min(MAX_CI, (p.rect.y1 / CH) | 0);
      for (let ci = ciFrom; ci <= ciTo; ci++) {
        if (!featureByChunk.has(ci)) featureByChunk.set(ci, []);
        featureByChunk.get(ci).push(p);
      }
    }
  }

  function computeCaches() {
    cacheByChunk.clear();
    const every = cfg.caches.everyRows;
    const per = cfg.caches.perBand;
    const nBands = Math.floor(MAX_DEPTH / every);
    let total = 0;
    for (let b = 0; b < nBands; b++) {
      const cnt = per[0] + Math.floor(util.hash2(sCacheN, b, 1) * (per[1] - per[0] + 1));
      for (let k = 0; k < cnt; k++) {
        let x = 4 + Math.floor(util.hash2(sCacheX, b, k) * (W - 8));
        if (Math.abs(x - CAMP_X) <= 3) x += 8; // never inside the shaft/lining
        x = util.clamp(x, 4, W - 5);
        let y = b * every + 3 + Math.floor(util.hash2(sCacheY, b, k) * (every - 6));
        if (y < 3) y = 3;
        if (y >= MAX_DEPTH - 1) continue;
        const ci = (y / CH) | 0;
        if (!cacheByChunk.has(ci)) cacheByChunk.set(ci, []);
        cacheByChunk.get(ci).push({ x, y });
        total++;
      }
    }
    return total;
  }

  // Ancient relic gems: at most one per 300-row band (60% presence), buried
  // in rock far from the shaft - a rare find that pays a permanent meta boon.
  function computeRelics() {
    relicByChunk.clear();
    const every = 300;
    const nBands = Math.floor(MAX_DEPTH / every);
    let total = 0;
    for (let b = 0; b < nBands; b++) {
      if (util.hash2(sRelicN, b, 1) > 0.6) continue;
      let x = 6 + Math.floor(util.hash2(sRelicX, b, 1) * (W - 12));
      if (Math.abs(x - CAMP_X) <= 8) x += 14; // never a doorstep miracle
      x = util.clamp(x, 4, W - 5);
      const y = b * every + 40 + Math.floor(util.hash2(sRelicY, b, 1) * (every - 60));
      if (y >= MAX_DEPTH - 1) continue;
      const ci = (y / CH) | 0;
      if (!relicByChunk.has(ci)) relicByChunk.set(ci, []);
      relicByChunk.get(ci).push({ x, y });
      total++;
    }
    return total;
  }

  // ---- feature carving (chunk-local; deterministic per global coords) ------

  // Two natural stone fords cross the river at deterministic x positions away
  // from the shaft: without a sealed suit the river is a wall everywhere else,
  // and a wall spanning the whole map with a single secret door (the shaft
  // lining) reads as "nothing I can do" - the fords keep descent open while
  // the wet riches on either side still wait for the suit.
  function riverFordAt(x) {
    const f1 = 8 + Math.floor(util.hash2(sRiverPath ^ 0xF0BD, 1, 1) * (W * 0.4 - 12));
    const f2 = Math.floor(W * 0.6) + Math.floor(util.hash2(sRiverPath ^ 0xF0BD, 2, 2) * (W * 0.4 - 12));
    return (x >= f1 && x < f1 + 3) || (x >= f2 && x < f2 + 3);
  }

  function carveRiver(p, c, y0) {
    const yHi = y0 + CH - 1;
    for (let x = 0; x < W; x++) {
      const yc = riverCenterY(p, x);
      const h = riverHeightAt(x);
      const ford = riverFordAt(x);
      for (let gy = yc; gy < yc + h; gy++) {
        if (gy < y0 || gy > yHi || gy < 3) continue;
        const i = (gy - y0) * W + x;
        if (ford) {
          // a worn stone causeway: diggable rock instead of water
          if (c.mat[i] === 0 || c.fluid[i] === FLUID_WATER) setRockI(c, i, primaryMat(stratumAt(gy)));
          continue;
        }
        setAirI(c, i);
        c.fluid[i] = FLUID_WATER;
      }
      // Seal the riverbed so the water course never hangs over open caves.
      for (let gy = yc + h; gy <= yc + h + 1; gy++) {
        if (gy < y0 || gy > yHi) continue;
        const i = (gy - y0) * W + x;
        if (c.mat[i] === 0) setRockI(c, i, primaryMat(stratumAt(gy)));
      }
    }
  }

  function carveCrevasse(p, c, y0) {
    const yLo = Math.max(p.topY, y0), yHi = Math.min(p.botY, y0 + CH - 1);
    for (let gy = yLo; gy <= yHi; gy++) {
      // Ragged edges: each rim wanders independently.
      const oL = Math.round((util.noise2(sCrevL, 11, gy, 7) - 0.5) * 5);
      const oR = Math.round((util.noise2(sCrevR, 29, gy, 7) - 0.5) * 5);
      const L = util.clamp(p.x0 + oL, 1, W - 3);
      const R = util.clamp(p.x0 + p.wd + oR, L + 3, W - 2);
      const base = (gy - y0) * W;
      for (let x = L; x < R; x++) setAirI(c, base + x);
    }
  }

  function carveDiamond(p, c, y0) {
    const yLo = Math.max(p.cy - p.ry - 1, y0, 3), yHi = Math.min(p.cy + p.ry + 1, y0 + CH - 1);
    const xLo = Math.max(p.cx - p.rx - 1, 1), xHi = Math.min(p.cx + p.rx + 1, W - 2);
    for (let gy = yLo; gy <= yHi; gy++) {
      const base = (gy - y0) * W;
      const ndy = (gy - p.cy) / p.ry;
      for (let x = xLo; x <= xHi; x++) {
        const ndx = (x - p.cx) / p.rx;
        const rr = ndx * ndx + ndy * ndy + (util.hash2(sDiaRag, x, gy) - 0.5) * 0.16;
        const i = base + x;
        if (rr <= 0.70) {
          setAirI(c, i); // the vast hollow; it glitters via the renderer
        } else if (rr <= 1.02) {
          // Crystal-lined wall: solid ring studded with diamond (ONLY here).
          if (c.mat[i] === 0) setRockI(c, i, primaryMat(stratumAt(gy)));
          if (c.mat[i] >= 1 && c.mat[i] <= 6 && util.hash2(sDiaOre, x, gy) < 0.32) {
            c.ore[i] = DIAMOND_ORE;
            c.vein[i] = p.vid;
            c.trace[i] = 0;
          }
        }
      }
    }
  }

  function carveLake(p, c, y0) {
    const yHi = y0 + CH - 1;
    for (let x = p.cx - p.hw; x <= p.cx + p.hw; x++) {
      if (x < 1 || x >= W - 1) continue;
      const t = (x - p.cx) / p.hw;
      const d = Math.max(2, Math.round((1 - t * t) * p.depth));
      for (let gy = p.topY; gy < p.topY + d; gy++) {
        if (gy < y0 || gy > yHi || gy < 3) continue;
        const i = (gy - y0) * W + x;
        setAirI(c, i);
        if (gy >= p.waterY) c.fluid[i] = FLUID_WATER;
      }
      // Seal the basin shell beneath the bowl.
      for (let gy = p.topY + d; gy <= p.topY + d + 1; gy++) {
        if (gy < y0 || gy > yHi) continue;
        const i = (gy - y0) * W + x;
        if (c.mat[i] === 0) setRockI(c, i, primaryMat(stratumAt(gy)));
      }
    }
    // Natural caves below the water line (in and just under the basin) flood.
    const fyLo = Math.max(p.waterY, y0), fyHi = Math.min(p.topY + p.depth + 5, yHi);
    const fxLo = Math.max(p.cx - p.hw - 2, 1), fxHi = Math.min(p.cx + p.hw + 2, W - 2);
    for (let gy = fyLo; gy <= fyHi; gy++) {
      const base = (gy - y0) * W;
      for (let x = fxLo; x <= fxHi; x++) {
        const i = base + x;
        if (c.mat[i] === 0 && c.fluid[i] !== FLUID_LAVA) c.fluid[i] = FLUID_WATER;
      }
    }
  }

  function inBridge(p, x) {
    for (const [b0, b1] of p.bridges) {
      if (x >= b0 && x <= b1) return true;
    }
    return false;
  }

  function carveMagma(p, c, y0) {
    const yHi = y0 + CH - 1;
    for (let gy = p.cavTop; gy <= p.cavTop + 7; gy++) {
      if (gy < y0 || gy > yHi) continue;
      const row = gy - p.cavTop;
      const base = (gy - y0) * W;
      for (let x = p.x0; x < p.x0 + p.w; x++) {
        if (x < 1 || x >= W - 1) continue;
        const i = base + x;
        if (row === 5 && inBridge(p, x)) { setRockI(c, i, 5); continue; } // glass bridge (basalt walkway)
        setAirI(c, i);
        if (row >= 6) c.fluid[i] = FLUID_LAVA;
      }
    }
    // Seal beneath the lava so the glow never floats over open caves.
    for (let gy = p.cavTop + 8; gy <= p.cavTop + 9; gy++) {
      if (gy < y0 || gy > yHi) continue;
      const base = (gy - y0) * W;
      for (let x = p.x0; x < p.x0 + p.w; x++) {
        if (x < 1 || x >= W - 1) continue;
        const i = base + x;
        if (c.mat[i] === 0) setRockI(c, i, primaryMat(stratumAt(gy)));
      }
    }
  }

  function ruinBlock(p, c, y0, x, gy, oreId, vid) {
    if (gy < y0 || gy >= y0 + CH) return;
    const i = (gy - y0) * W + x;
    setRockI(c, i, 6);
    c.ore[i] = oreId;
    c.vein[i] = oreId ? vid : 0;
  }

  function carveRuin(p, c, y0) {
    const yLo = Math.max(p.topY, y0), yHi = Math.min(p.topY + 9, y0 + CH - 1);
    const x0 = p.x0;
    for (let gy = yLo; gy <= yHi; gy++) {
      const row = gy - p.topY;
      const base = (gy - y0) * W;
      for (let x = x0; x <= x0 + 15; x++) {
        if (x < 1 || x >= W - 1) continue;
        const i = base + x;
        if (row === 0 || row === 9 || x === x0 || x === x0 + 15) {
          // Vault door perimeter: sealed until the Resonance Key.
          c.mat[i] = MAT_VAULT; c.hp[i] = ROCK[MAT_VAULT].hp;
          c.ore[i] = 0; c.vein[i] = 0; c.trace[i] = 0; c.fluid[i] = 0;
        } else {
          setAirI(c, i);
        }
      }
    }
    // Treasure pedestals on the chamber floor: starmetal flanks, heartshard heart.
    ruinBlock(p, c, y0, x0 + 3, p.topY + 7, STARMETAL_ORE, p.vidA);
    ruinBlock(p, c, y0, x0 + 4, p.topY + 7, STARMETAL_ORE, p.vidA);
    ruinBlock(p, c, y0, x0 + 3, p.topY + 8, STARMETAL_ORE, p.vidA);
    ruinBlock(p, c, y0, x0 + 4, p.topY + 8, STARMETAL_ORE, p.vidA);
    ruinBlock(p, c, y0, x0 + 11, p.topY + 7, STARMETAL_ORE, p.vidC);
    ruinBlock(p, c, y0, x0 + 12, p.topY + 7, STARMETAL_ORE, p.vidC);
    ruinBlock(p, c, y0, x0 + 11, p.topY + 8, STARMETAL_ORE, p.vidC);
    ruinBlock(p, c, y0, x0 + 12, p.topY + 8, STARMETAL_ORE, p.vidC);
    ruinBlock(p, c, y0, x0 + 7, p.topY + 8, 0, 0);
    ruinBlock(p, c, y0, x0 + 8, p.topY + 8, 0, 0);
    ruinBlock(p, c, y0, x0 + 7, p.topY + 7, HEARTSHARD_ORE, p.vidB);
    ruinBlock(p, c, y0, x0 + 8, p.topY + 7, STARMETAL_ORE, p.vidB);
  }

  function carveFeature(p, c, y0) {
    switch (p.kind) {
      case 'river': carveRiver(p, c, y0); break;
      case 'crevasse': carveCrevasse(p, c, y0); break;
      case 'diamond': carveDiamond(p, c, y0); break;
      case 'lake': carveLake(p, c, y0); break;
      case 'magma': carveMagma(p, c, y0); break;
      case 'ruin': carveRuin(p, c, y0); break;
    }
  }

  // ---- entry / elevator shaft ----------------------------------------------

  function carveShaft(c, y0) {
    const yLo = Math.max(0, y0), yHi = Math.min(y0 + CH - 1, shaftBottom);
    for (let gy = yLo; gy <= yHi; gy++) {
      const base = (gy - y0) * W;
      // 3-wide shaft column, always clear (dams the river where it crosses).
      for (let x = CAMP_X - 1; x <= CAMP_X + 1; x++) {
        if (x < 0 || x >= W) continue;
        setAirI(c, base + x);
      }
      // Lining: seal cave/fluid openings so the shaft is climbable wall-to-wall
      // and never dumps fluid into the column; existing rock (and its ore) stays.
      for (let k = -2; k <= 2; k += 4) {
        const lx = CAMP_X + k;
        if (lx < 0 || lx >= W) continue;
        const i = base + lx;
        if (c.mat[i] === 0) setRockI(c, i, primaryMat(stratumAt(gy)));
      }
    }
    // Berth platforms: a diggable floor across the shaft just under each
    // Elevator start depth, so deep starts have somewhere to stand. A surface
    // start always lands on the intro-drop floor at row 16, even when the
    // Elevator has carved the shaft far deeper - picking 0m must mean 0m.
    const berths = startDepths.map(d => (d === 0 ? 16 : d));
    for (const d of berths) {
      const py = d + 1;   // the floor row sits just past the carved shaft
      if (py < y0 || py >= y0 + CH || py > shaftBottom + 1) continue;
      const base = (py - y0) * W;
      const m = primaryMat(stratumAt(py));
      for (let x = CAMP_X - 1; x <= CAMP_X + 1; x++) {
        if (x < 0 || x >= W) continue;
        setRockI(c, base + x, m);
      }
    }
  }

  // ---- generation ----------------------------------------------------------

  function placeOre(c, y0, x, gy, oreId, vid) {
    if (x < 0 || x >= W) return false;
    const ry = gy - y0;
    if (ry < 0 || ry >= CH) return false;
    const i = ry * W + x;
    if (c.mat[i] === 0 || c.mat[i] >= MAT_CACHE || c.ore[i] !== 0) return false;
    c.ore[i] = oreId;
    c.vein[i] = vid;
    return true;
  }

  function isVeinRock(c, y0, x, gy) {
    const ry = gy - y0;
    if (x < 0 || x >= W || ry < 0 || ry >= CH) return false;
    const i = ry * W + x;
    return c.mat[i] > 0 && c.mat[i] < MAT_CACHE && c.ore[i] === 0;
  }

  function settleGuaranteedStart(c, y0, ci, rng) {
    const radius = Array.isArray(RES.shaftRadius) ? RES.shaftRadius : [3, 10];
    const xMin = Math.max(3, Math.floor(radius[0] || 3));
    const xMax = Math.max(xMin, Math.floor(radius[1] || 10));
    const anchor = guaranteeAnchors.get(ci);
    const vertical = Math.max(1, Math.floor(RES.shaftVerticalRadius || 6));
    const yMin = anchor === undefined ? y0 : Math.max(y0, anchor - vertical);
    const yMax = anchor === undefined ? y0 + CH - 1 : Math.min(y0 + CH - 1, anchor + vertical);
    const candidates = [];
    for (let gy = yMin; gy <= yMax; gy++) {
      for (let dist = xMin; dist <= xMax; dist++) {
        const left = CAMP_X - dist;
        const right = CAMP_X + dist;
        if (isVeinRock(c, y0, left, gy)) candidates.push([left, gy]);
        if (isVeinRock(c, y0, right, gy)) candidates.push([right, gy]);
      }
    }
    if (!candidates.length) return null;
    return candidates[Math.floor(rng() * candidates.length)];
  }

  // True when (x, gy) sits within 4 tiles of water or gas IN THIS CHUNK.
  // Used to boost vein richness near water and in gassed pockets.
  function fluidBoostAt(c, y0, x, gy) {
    const ry = gy - y0;
    const yLo = Math.max(0, ry - 4), yHi = Math.min(CH - 1, ry + 4);
    const xLo = Math.max(0, x - 4), xHi = Math.min(W - 1, x + 4);
    for (let ny = yLo; ny <= yHi; ny++) {
      const base = ny * W;
      for (let nx = xLo; nx <= xHi; nx++) {
        const f = c.fluid[base + nx];
        if (f === FLUID_WATER || f === FLUID_GAS) return true;
      }
    }
    return false;
  }

  function generateChunk(ci) {
    const t0 = (typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now();
    const y0 = ci * CH;
    const c = {
      mat: new Uint8Array(CHUNK_TILES),
      ore: new Uint8Array(CHUNK_TILES),
      hp: new Float32Array(CHUNK_TILES),
      vein: new Uint32Array(CHUNK_TILES),
      trace: new Uint8Array(CHUNK_TILES),
      fluid: new Uint8Array(CHUNK_TILES),
    };

    // -- pass 1: material patches + caves + gas pockets --
    for (let ry = 0; ry < CH; ry++) {
      const gy = y0 + ry;
      const st = stratumAt(gy);
      const cum = matCumCache.get(st.key);
      const caveThresh = 1 - st.caveScale * 0.5;
      const rowBase = ry * W;
      for (let x = 0; x < W; x++) {
        const i = rowBase + x;
        // Caves: never in rows 0-2 (surface must hold).
        if (gy > 2) {
          let cn = 0.8 * util.noise2(sCave, x, gy, 14) + 0.2 * util.noise2(sCaveFine, x, gy, 5);
          cn = (cn - 0.5) * 2.0 + 0.5; // stretch: value noise is center-heavy
          if (cn > caveThresh) {
            // Gassed pockets: deterministic per coarse 16x16 cell, only in the
            // interiors of larger caves, from the configured depth down.
            if (gy >= GAS_MIN_Y && cn > caveThresh + 0.05 &&
                util.hash2(sGas, x >> 4, gy >> 4) < GAS_CHANCE) {
              c.fluid[i] = FLUID_GAS;
            }
            continue; // mat stays 0 = air
          }
        }
        // Material: broad noise patches with a light per-tile jitter so
        // boundaries between materials stay organic, not banded.
        let n = 0.82 * util.noise2(sMatPatch, x, gy, 9) + 0.18 * util.hash2(sMatJit, x, gy);
        n = util.clamp((n - 0.5) * 1.9 + 0.5, 0, 0.999);
        let m = cum[cum.length - 1][0];
        for (let k = 0; k < cum.length; k++) {
          if (n < cum[k][1]) { m = cum[k][0]; break; }
        }
        c.mat[i] = m;
        c.hp[i] = ROCK[m].hp;
      }
    }

    // -- pass 2: landmark features intersecting this chunk --
    const feats = featureByChunk.get(ci);
    if (feats) {
      for (const p of feats) carveFeature(p, c, y0);
    }

    // -- pass 3: entry/elevator shaft (3 wide at campX, lined, with berths) --
    if (y0 <= shaftBottom) carveShaft(c, y0);

    // -- pass 4: vein ribbons --
    // Per-chunk RNG stream; identical on every regeneration of this chunk.
    const rng = util.mulberry32((seed ^ Math.imul(ci + 1, 0x9E3779B1)) >>> 0);
    const attemptRange = Array.isArray(RES.veinAttempts) ? RES.veinAttempts : [8, 12];
    const attemptMin = Math.max(1, Math.floor(attemptRange[0] || 8));
    const attemptMax = Math.max(attemptMin, Math.floor(attemptRange[1] || 12));
    const veinCount = attemptMin + Math.floor(rng() * (attemptMax - attemptMin + 1));
    const bypassVeins = guaranteeChunks.get(ci) | 0;
    let veinsPlaced = 0;
    let oreTilesPlaced = 0;
    for (let k = 0; k < veinCount; k++) {
      // Rich pockets / barren stretches: a large-scale richness field gates
      // vein starts. Up to 4 attempts land the vein in a rich zone; if all
      // fail the vein is dropped, leaving that stretch barren.
      // Exceptions:
      //  - shaft guarantee: in the 3 chunks under EVERY Elevator start depth
      //    (0/200/400/650/950/1350), 3/1/1 surface veins and 2/1/1 deeper
      //    veins start within the configured shaft radius and bypass the
      //    richness gate, so any start depth finds early ore without flooding
      //    the opening minute.
      //  - fluid boost: starts within 4 tiles of water or gas pass the gate
      //    and grow longer veins (rich beds near water, rich gassed caves).
      const nearShaft = k < bypassVeins;
      let sx = -1, sy = -1, ok = false;
      const startAttempts = Math.max(1, Math.floor(RES.startAttempts || 8));
      for (let a = 0; a < startAttempts && !ok; a++) {
        if (nearShaft) {
          const radius = Array.isArray(RES.shaftRadius) ? RES.shaftRadius : [3, 10];
          const rMin = Math.max(3, Math.floor(radius[0] || 3));
          const rMax = Math.max(rMin, Math.floor(radius[1] || 10));
          sx = CAMP_X + (rng() < 0.5 ? -1 : 1) * (rMin + Math.floor(rng() * (rMax - rMin + 1)));
          const anchor = guaranteeAnchors.get(ci);
          if (anchor === undefined) sy = y0 + Math.floor(rng() * CH);
          else {
            const vertical = Math.max(1, Math.floor(RES.shaftVerticalRadius || 6));
            sy = util.clamp(anchor - vertical + Math.floor(rng() * (vertical * 2 + 1)), y0, y0 + CH - 1);
          }
          ok = isVeinRock(c, y0, sx, sy);
        } else {
          sx = 2 + Math.floor(rng() * (W - 4));
          sy = y0 + Math.floor(rng() * CH);
          if (!isVeinRock(c, y0, sx, sy)) continue;
          if (util.noise2(sRich, sx, sy, 48) > Number(RES.richnessThreshold || 0.40)) ok = true;
          else if (fluidBoostAt(c, y0, sx, sy)) ok = true;
        }
      }
      if (!ok && nearShaft) {
        const settled = settleGuaranteedStart(c, y0, ci, rng);
        if (settled) { sx = settled[0]; sy = settled[1]; ok = true; }
      }
      if (!ok) continue;

      const st = stratumAt(sy);
      let oreId = pickOre(st, rng);
      // The very first surface-start guarantee vein is always copper: the
      // opening minutes should hand the player a metal, not another coal seam.
      if (nearShaft && ci === 0 && k === 0) oreId = 2;
      if (!oreId) continue;
      const od = ORES[oreId];
      let len = od.veinLen[0] + Math.floor(rng() * (od.veinLen[1] - od.veinLen[0] + 1));
      if (fluidBoostAt(c, y0, sx, sy)) len = Math.min(len + Math.ceil(len * 0.6), 34);
      const vid = (ci * 32 + k + 1) >>> 0; // deterministic global vein id, never 0

      // Random walk: strong bias to continue direction => winding ribbon.
      let dirIdx = Math.floor(rng() * 8);
      let cx = sx, cy = sy;
      let veinTiles = 0;
      for (let s = 0; s < len; s++) {
        if (placeOre(c, y0, cx, cy, oreId, vid)) veinTiles++;
        // Occasional 2-thick bulge; always a 4-neighbor so it stays attached.
        if (rng() < 0.18) {
          const bd = DIRS8[dirIdx];
          let bx, by;
          if (bd[0] !== 0 && bd[1] !== 0) { // diagonal travel
            if (rng() < 0.5) { bx = -bd[0]; by = 0; } else { bx = 0; by = -bd[1]; }
          } else { // orthogonal travel: true perpendicular
            bx = -bd[1]; by = bd[0];
          }
          if (placeOre(c, y0, cx + bx, cy + by, oreId, vid)) veinTiles++;
        }
        const r = rng();
        if (r < 0.55) { /* keep direction */ }
        else if (r < 0.76) dirIdx = (dirIdx + 1) & 7;
        else if (r < 0.97) dirIdx = (dirIdx + 7) & 7;
        else dirIdx = (dirIdx + (rng() < 0.5 ? 2 : 6)) & 7;
        const d = DIRS8[dirIdx];
        // Diagonal steps also fill an orthogonal connector tile so ribbons
        // stay 4-connected (reads as one ribbon, digs as one ribbon).
        if (d[0] !== 0 && d[1] !== 0) {
          if (rng() < 0.5) {
            if (placeOre(c, y0, cx + d[0], cy, oreId, vid)) veinTiles++;
          } else if (placeOre(c, y0, cx, cy + d[1], oreId, vid)) veinTiles++;
        }
        cx += d[0]; cy += d[1];
        // Walks that leave the chunk (or the map edge) simply clip: writes
        // outside are dropped but the walk continues, so a vein re-entering
        // keeps its id and stays one logical vein.
      }
      if (veinTiles > 0) {
        veinsPlaced++;
        oreTilesPlaced += veinTiles;
      }
    }

    // -- pass 5: geode pocket (rare, only in strata that list ore 13) --
    if (rng() < 0.30) {
      const gx = 5 + Math.floor(rng() * (W - 10));
      const gyc = y0 + 4 + Math.floor(rng() * Math.max(1, CH - 8));
      const R = 1.6 + rng() * 1.2;
      const st = stratumAt(gyc);
      if (st.oreIds.indexOf(GEODE_ORE) >= 0) {
        const vid = (ci * 32 + 30) >>> 0;
        const ringMat = st.mats[0][0];
        const span = Math.ceil(R + 1.3);
        for (let dy = -span; dy <= span; dy++) {
          for (let dx = -span; dx <= span; dx++) {
            const gy = gyc + dy, x = gx + dx;
            if (x < 0 || x >= W || gy <= 2) continue;
            if (gy <= shaftBottom && Math.abs(x - CAMP_X) <= 2) continue; // keep the shaft clear
            const ry = gy - y0;
            if (ry < 0 || ry >= CH) continue;
            const i = ry * W + x;
            if (c.mat[i] >= MAT_CACHE) continue; // never disturb caches/vaults
            const d = Math.sqrt(dx * dx + dy * dy);
            if (d <= R) { // hollow heart
              c.mat[i] = 0; c.ore[i] = 0; c.vein[i] = 0; c.hp[i] = 0; c.trace[i] = 0;
            } else if (d <= R + 1.3) { // crystal ring
              if (c.mat[i] === 0) { c.mat[i] = ringMat; c.hp[i] = ROCK[ringMat].hp; c.fluid[i] = 0; }
              c.ore[i] = GEODE_ORE;
              c.vein[i] = vid;
            }
          }
        }
      }
    }

    // -- pass 6: trace flags (strong beside ore, sparse faint hints two tiles out) --
    // Iterate from the sparse ore set instead of rescanning every rock tile's
    // neighborhood. This keeps denser chunks inside the generation budget.
    for (let ry = 0; ry < CH; ry++) {
      const rowBase = ry * W;
      for (let x = 0; x < W; x++) {
        const i = rowBase + x;
        if (c.ore[i] === 0) continue;
        for (const [dx, dy] of DIRS4) {
          const nx = x + dx, ny = ry + dy;
          if (nx < 0 || nx >= W || ny < 0 || ny >= CH) continue;
          const ni = ny * W + nx;
          if (c.mat[ni] > 0 && c.mat[ni] < MAT_CACHE && c.ore[ni] === 0) c.trace[ni] = 1;
        }
        for (const [dx, dy] of TRACE_RING2) {
          const nx = x + dx, ny = ry + dy;
          if (nx < 0 || nx >= W || ny < 0 || ny >= CH) continue;
          const ni = ny * W + nx;
          if (c.trace[ni] === 1 || c.mat[ni] === 0 || c.mat[ni] >= MAT_CACHE || c.ore[ni] !== 0) continue;
          if (util.hash2(sTrace, nx, y0 + ny) < TRACE_OUTER_CHANCE) c.trace[ni] = 3;
        }
      }
    }

    // -- pass 7: supply caches (mat 7) with a glint trace ring (trace=2) --
    const cachePts = cacheByChunk.get(ci);
    if (cachePts) {
      for (const pos of cachePts) placeCache(c, y0, pos.x, pos.y);
    }

    // -- pass 7b: ancient relic gems (ore 19) with a bright glint ring --
    const relicPts = relicByChunk.get(ci);
    if (relicPts) {
      for (const pos of relicPts) placeRelic(c, y0, pos.x, pos.y);
    }

    const dt = ((typeof performance !== 'undefined' && performance.now) ? performance.now() : Date.now()) - t0;
    if (dt > 20) MS.log('warn', 'world', 'slow chunk generation', { ci, veins: veinsPlaced, oreTiles: oreTilesPlaced, ms: Math.round(dt * 10) / 10 });
    else MS.log('debug', 'world', 'chunk generated', { ci, veins: veinsPlaced, oreTiles: oreTilesPlaced, ms: Math.round(dt * 10) / 10 });
    return c;
  }

  // Settle a cache crate into rock at/near (x, y); glint the ring around it.
  function placeCache(c, y0, x, y) {
    let px = -1, py = -1;
    // Prefer plain rock; fall back to ore-bearing rock (clearing the ore).
    for (let pass = 0; pass < 2 && px < 0; pass++) {
      for (const [dx, dy] of CACHE_OFFS) {
        const nx = x + dx, gy = y + dy, ry = gy - y0;
        if (nx < 1 || nx >= W - 1 || ry < 0 || ry >= CH || gy < 3) continue;
        const i = ry * W + nx;
        const m = c.mat[i];
        if (m < 1 || m > 6) continue;
        if (pass === 0 && c.ore[i] !== 0) continue;
        px = nx; py = gy;
        break;
      }
    }
    if (px < 0) {
      MS.log('debug', 'world', 'cache spot not found; skipped', { x, y });
      return;
    }
    const i = (py - y0) * W + px;
    c.mat[i] = MAT_CACHE;
    c.hp[i] = ROCK[MAT_CACHE].hp;
    c.ore[i] = 0; c.vein[i] = 0; c.trace[i] = 0; c.fluid[i] = 0;
    // Glint ring: trace=2 on surrounding rock (renderer may sparkle it).
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = px + dx, ry = py + dy - y0;
        if (nx < 0 || nx >= W || ry < 0 || ry >= CH) continue;
        const ni = ry * W + nx;
        if (c.mat[ni] >= 1 && c.mat[ni] <= 6) c.trace[ni] = 2;
      }
    }
  }

  // Embed a relic gem in rock at/near (x, y); glint the ring around it.
  function placeRelic(c, y0, x, y) {
    let px = -1, py = -1;
    for (let pass = 0; pass < 2 && px < 0; pass++) {
      for (const [dx, dy] of CACHE_OFFS) {
        const nx = x + dx, gy = y + dy, ry = gy - y0;
        if (nx < 1 || nx >= W - 1 || ry < 0 || ry >= CH || gy < 3) continue;
        const i = ry * W + nx;
        const m = c.mat[i];
        if (m < 1 || m > 6) continue;
        if (pass === 0 && c.ore[i] !== 0) continue;
        px = nx; py = gy;
        break;
      }
    }
    if (px < 0) {
      MS.log('debug', 'world', 'relic spot not found; skipped', { x, y });
      return;
    }
    const i = (py - y0) * W + px;
    c.ore[i] = RELIC_ORE;
    c.vein[i] = 0;
    c.trace[i] = 0;
    for (let dy = -1; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        const nx = px + dx, ry = py + dy - y0;
        if (nx < 0 || nx >= W || ry < 0 || ry >= CH) continue;
        const ni = ry * W + nx;
        if (c.mat[ni] >= 1 && c.mat[ni] <= 6) c.trace[ni] = 2;
      }
    }
  }

  function chunkFor(ci) {
    if (ci === lastCi) return lastChunk;
    let c = chunks.get(ci);
    if (!c) {
      c = generateChunk(ci);
      chunks.set(ci, c);
    }
    lastCi = ci;
    lastChunk = c;
    return c;
  }

  // ---- public API ----------------------------------------------------------

  function init(newSeed) {
    let s = Number(newSeed);
    if (!Number.isFinite(s)) {
      s = 1;
      MS.log('warn', 'world', 'non-finite seed passed to init; using 1', { got: String(newSeed) });
    }
    seed = (s >>> 0) || 1;
    api.seed = seed;

    // Salted sub-seeds for independent noise fields.
    sMatPatch = (seed ^ 0x11A7B0D1) >>> 0;
    sMatJit = (seed ^ 0x5EED1234) >>> 0;
    sCave = (seed ^ 0xCAFE) >>> 0;
    sCaveFine = (seed ^ 0xCAF3B00) >>> 0;
    sRich = (seed ^ 0x51C4F1E1) >>> 0;
    sTrace = (seed ^ 0x7ACEFACE) >>> 0;
    sGas = (seed ^ 0x06A5F00D) >>> 0;
    sRiverPath = (seed ^ 0x00217E12) >>> 0;
    sRiverH = (seed ^ 0x00217E13) >>> 0;
    sCrevL = (seed ^ 0x000C2EF1) >>> 0;
    sCrevR = (seed ^ 0x000C2EF2) >>> 0;
    sDiaRag = (seed ^ 0x0000D1A0) >>> 0;
    sDiaOre = (seed ^ 0x0000D1A1) >>> 0;
    sCacheN = (seed ^ 0x00CAC4E1) >>> 0;
    sCacheX = (seed ^ 0x00CAC4E2) >>> 0;
    sCacheY = (seed ^ 0x00CAC4E3) >>> 0;
    sRelicN = (seed ^ 0x02E11C01) >>> 0;
    sRelicX = (seed ^ 0x02E11C02) >>> 0;
    sRelicY = (seed ^ 0x02E11C03) >>> 0;

    chunks.clear();
    lastCi = -1;
    lastChunk = null;
    buildStratumCaches();
    computeStartDepths();
    computePlacements();
    const cacheCount = computeCaches();
    const relicCount = computeRelics();
    MS.log('debug', 'world', 'relics placed', { relicCount });

    MS.log('info', 'world', 'init', {
      seed,
      shaftBottom,
      startDepths: startDepths.slice(),
      caches: cacheCount,
      features: featurePubs.map(f => ({ kind: f.kind, x: f.x, y: f.y })),
    });
  }

  // Returns a REUSED scratch object for in-bounds tiles (or the frozen AIR /
  // BEDROCK sentinels). Copy fields if you need to retain them.
  function tileAt(x, y) {
    x = Math.floor(x); y = Math.floor(y);
    if (y < 0) return AIR;
    if (x < 0 || x >= W || y >= MAX_DEPTH) return BEDROCK;
    const ci = (y / CH) | 0;
    const c = chunkFor(ci);
    const i = (y - ci * CH) * W + x;
    const m = c.mat[i];
    if (m === 0) {
      const f = c.fluid[i];
      if (f === 0) return AIR;
      scratch.mat = 0; scratch.ore = 0; scratch.hp = 0; scratch.maxHp = 0;
      scratch.vein = 0; scratch.trace = 0; scratch.fluid = f;
      return scratch;
    }
    scratch.mat = m;
    scratch.ore = c.ore[i];
    scratch.hp = c.hp[i];
    scratch.maxHp = ROCK[m].hp;
    scratch.vein = c.vein[i];
    scratch.trace = c.trace[i];
    scratch.fluid = 0;
    return scratch;
  }

  function isSolid(x, y) {
    x = Math.floor(x); y = Math.floor(y);
    if (y < 0) return false;
    if (x < 0 || x >= W || y >= MAX_DEPTH) return true; // bedrock
    const ci = (y / CH) | 0;
    const c = chunkFor(ci);
    return c.mat[(y - ci * CH) * W + x] > 0;
  }

  function fluidAt(x, y) {
    x = Math.floor(x); y = Math.floor(y);
    if (y < 0 || x < 0 || x >= W || y >= MAX_DEPTH) return 0;
    const ci = (y / CH) | 0;
    const c = chunkFor(ci);
    const i = (y - ci * CH) * W + x;
    return c.mat[i] === 0 ? c.fluid[i] : 0;
  }

  // Flood-on-break: when 2+ of the 4-neighbors carry the same fluid, the new
  // air tile inherits it (cheap local rule; no full fluid sim).
  function floodFluidFor(x, y) {
    let w = 0, l = 0, g = 0;
    for (const [dx, dy] of DIRS4) {
      const f = fluidAt(x + dx, y + dy);
      if (f === FLUID_WATER) w++;
      else if (f === FLUID_LAVA) l++;
      else if (f === FLUID_GAS) g++;
    }
    if (w >= 2 && w >= l && w >= g) return FLUID_WATER;
    if (l >= 2 && l >= g) return FLUID_LAVA;
    if (g >= 2) return FLUID_GAS;
    return 0;
  }

  function damage(x, y, dmg, opts) {
    x = Math.floor(x); y = Math.floor(y);
    if (y < 0 || x < 0 || x >= W || y >= MAX_DEPTH) return { broken: false, oreId: 0, vein: 0, mat: 0 };
    if (!(dmg > 0)) return { broken: false, oreId: 0, vein: 0, mat: 0 };
    const ci = (y / CH) | 0;
    const c = chunkFor(ci);
    const i = (y - ci * CH) * W + x;
    const m = c.mat[i];
    if (m === 0) return { broken: false, oreId: 0, vein: 0, mat: 0 };
    // Vault doors are inert without the Resonance Key: no damage, no 'dig'.
    if (m === MAT_VAULT && !(opts && opts.canVault)) return { broken: false, oreId: 0, vein: 0, mat: m };

    c.hp[i] -= dmg;
    MS.events.emit('dig', { x, y, mat: m });

    if (c.hp[i] > 0) return { broken: false, oreId: 0, vein: 0, mat: m };

    const oreId = c.ore[i];
    const vein = c.vein[i];
    c.mat[i] = 0; c.ore[i] = 0; c.vein[i] = 0; c.trace[i] = 0; c.hp[i] = 0;
    c.fluid[i] = floodFluidFor(x, y);
    if (oreId !== 0) {
      // Stale traces would lie to the prospector once their ore is gone.
      recheckTraceNeighborsGlobal(x, y);
    }
    MS.events.emit('break', { x, y, mat: m, oreId, vein });
    if (m === MAT_CACHE) MS.events.emit('cacheOpen', { x, y });
    return { broken: true, oreId, vein, mat: m };
  }

  // Trace-bearing rock around a broken ore tile may live in an adjacent
  // generated chunk. Cache/relic glints (2) are independent and stay.
  function recheckTraceNeighborsGlobal(x, y) {
    function generatedOreAt(tx, ty) {
      if (tx < 0 || tx >= W || ty < 0 || ty >= MAX_DEPTH) return false;
      const tci = (ty / CH) | 0;
      const tc = chunks.get(tci);
      if (!tc) return false;
      return tc.ore[(ty - tci * CH) * W + tx] !== 0;
    }
    function desiredTrace(tx, ty) {
      for (const [dx, dy] of DIRS4) if (generatedOreAt(tx + dx, ty + dy)) return 1;
      let outer = false;
      for (let dy = -2; dy <= 2 && !outer; dy++) {
        const dxAbs = 2 - Math.abs(dy);
        if (generatedOreAt(tx - dxAbs, ty + dy) || (dxAbs > 0 && generatedOreAt(tx + dxAbs, ty + dy))) outer = true;
      }
      return outer && util.hash2(sTrace, tx, ty) < TRACE_OUTER_CHANCE ? 3 : 0;
    }
    for (let ddy = -2; ddy <= 2; ddy++) {
      for (let ddx = -2; ddx <= 2; ddx++) {
        const md = Math.abs(ddx) + Math.abs(ddy);
        if (md === 0 || md > 2) continue;
        const nx = x + ddx, ny = y + ddy;
        if (nx < 0 || nx >= W || ny < 0 || ny >= MAX_DEPTH) continue;
        const nci = (ny / CH) | 0;
        const nc = chunks.get(nci);
        if (!nc) continue;
        const ni = (ny - nci * CH) * W + nx;
        if (nc.trace[ni] === 1 || nc.trace[ni] === 3) nc.trace[ni] = desiredTrace(nx, ny);
      }
    }
  }

  function assay(x, y, level) {
    const lv = level >= 2 ? 2 : 1;
    const r = lv === 2 ? 12 : 8;
    x = Math.round(x); y = Math.round(y);
    const r2 = r * r;
    let total = 0, vx = 0, vy = 0;
    let nearest = Infinity, nnx = 0, nny = 0, found = false;

    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 === 0 || d2 > r2) continue;
        const t = tileAt(x + dx, y + dy);
        if (t.mat === 0 || t.ore === 0) continue;
        const od = ORES[t.ore];
        if (!od) continue;
        const d = Math.sqrt(d2);
        // Real gradient: contribution grows with ore value and closeness.
        const w = Math.sqrt(od.xp) * Math.pow(1 - d / (r + 1), 1.6);
        total += w;
        vx += (dx / d) * w;
        vy += (dy / d) * w;
        if (d < nearest) { nearest = d; nnx = dx; nny = dy; found = true; }
      }
    }

    if (!found) return { richness: 0, dir: null, dist: null };

    let dir;
    const mag = Math.sqrt(vx * vx + vy * vy);
    if (mag > 1e-4) {
      dir = { dx: vx / mag, dy: vy / mag };
    } else {
      // Ore evenly all around: point at the nearest tile.
      const nd = Math.sqrt(nnx * nnx + nny * nny);
      dir = { dx: nnx / nd, dy: nny / nd };
    }
    const richness = util.clamp(total / 22, 0, 1);
    const dist = lv === 2 ? Math.round(nearest * 10) / 10 : null;
    return { richness, dir, dist };
  }

  function ping(x, y, level) {
    const lv = level >= 2 ? 2 : 1;
    const r = lv === 2 ? 16 : 10;
    x = Math.round(x); y = Math.round(y);
    const r2 = r * r;

    const veinBest = new Map();   // veinId -> {dx, dy, d2}
    const hollowCells = new Map();// coarse cell -> {dx, dy, d2, n}

    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const d2 = dx * dx + dy * dy;
        if (d2 > r2) continue;
        const tx = x + dx, ty = y + dy;
        if (ty < 0) continue; // sky is not an echo
        const t = tileAt(tx, ty);
        if (t.mat > 0 && t.ore !== 0 && t.vein !== 0) {
          const best = veinBest.get(t.vein);
          if (!best || d2 < best.d2) veinBest.set(t.vein, { dx, dy, d2 });
        } else if (t.mat === 0 && d2 > 9) {
          // Hollow candidate: open tile with a mostly-open 4-neighborhood
          // (filters out the player's own 1-wide tunnels).
          let open = 0;
          if (!isSolid(tx + 1, ty)) open++;
          if (!isSolid(tx - 1, ty)) open++;
          if (!isSolid(tx, ty + 1)) open++;
          if (!isSolid(tx, ty - 1)) open++;
          if (open >= 3) {
            const key = ((tx >> 2) << 16) | (ty >> 2);
            const cell = hollowCells.get(key);
            if (!cell) hollowCells.set(key, { dx, dy, d2, n: 1 });
            else { cell.n++; if (d2 < cell.d2) { cell.dx = dx; cell.dy = dy; cell.d2 = d2; } }
          }
        }
      }
    }

    const veins = Array.from(veinBest.values()).sort((a, b) => a.d2 - b.d2);
    const hollows = [];
    for (const cell of hollowCells.values()) {
      if (cell.n >= 3) hollows.push(cell);
    }
    hollows.sort((a, b) => a.d2 - b.d2);

    // Up to 8 echoes; veins are the signal the player is hunting, so they
    // claim slots first, but a couple of hollows always fit if present.
    const echoes = [];
    const veinCap = Math.min(veins.length, hollows.length > 0 ? 6 : 8);
    for (let i = 0; i < veinCap; i++) {
      echoes.push({ dx: veins[i].dx, dy: veins[i].dy, kind: 'vein' });
    }
    for (let i = 0; i < hollows.length && echoes.length < 8; i++) {
      echoes.push({ dx: hollows[i].dx, dy: hollows[i].dy, kind: 'hollow' });
    }
    return echoes;
  }

  function oreNear(x, y, radius) {
    const out = [];
    x = Math.round(x); y = Math.round(y);
    const r = Math.max(0, Number(radius) || 0);
    const ri = Math.ceil(r);
    const r2 = r * r;
    for (let dy = -ri; dy <= ri; dy++) {
      for (let dx = -ri; dx <= ri; dx++) {
        if (dx * dx + dy * dy > r2) continue;
        const t = tileAt(x + dx, y + dy);
        if (t.mat > 0 && t.ore !== 0) out.push({ x: x + dx, y: y + dy, oreId: t.ore });
      }
    }
    return out;
  }

  // This run's landmark placements: [{kind, x, y, w, h}], (x, y) = the
  // feature's CENTER (river: center of the course at a random x).
  // Returns the same array each call within a run; treat it as read-only.
  function features() {
    return featurePubs;
  }

  const api = {
    init,
    seed: 1,
    tileAt,
    isSolid,
    fluidAt,
    damage,
    stratumAt,
    assay,
    ping,
    oreNear,
    features,
    AIR,
    BEDROCK,
  };
  return api;
})();
