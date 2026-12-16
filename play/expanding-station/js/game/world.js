/*
 * World: the deterministic content of the region in world units (1 unit = 1 ship cell).
 *
 * Fields (Defs.REGION.fields) hold bodies generated from the voyage seed: scrap, rocks, ice
 * chunks, comets, crystals, lodes (outpost anchors) and wrecks. Stray rocks drift between fields
 * on a hashed grid. Bodies float below the ship's deck plane (z < 0), so the ship always draws over
 * them and never collides with them.
 *
 * The World holds no game state: depletion lives in `state.nebula.mined` (see Harvest). Body
 * positions, gas density, currents and phenomena are pure functions of position and time, so the
 * simulation and the renderer always agree.
 *
 * Ship frame: the ship's grid coordinates (x toward the bow, y to starboard, cells). The ship's
 * world position is grid point (PIVOT, PIVOT); toShip / toWorld convert with the ship's heading
 * (map angle of the bow; world y points down, so starboard is the bow rotated by +90 degrees).
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const { clamp, smoothstep, hash } = SS.util;
  const log = SS.log.child('world');

  const GRID = 16;
  const STRAY_CELL = 24;
  const PIVOT = 0.5;
  const BOUNDS = { x0: -40, y0: -40, x1: 800, y1: 510 };
  const TAU = Math.PI * 2;
  // World z units per cell of body radius: bodies are drawn as round lumps, so their height matches their width.
  const TOP_Z = 38;

  /*
   * Body kinds. yield: resource units per cell^2 of radius (amount = yield * r^2 + 4).
   * zMin / zMax: depth range below the deck plane (world z units, a deck is 40).
   */
  const KINDS = {
    scrap: { name: 'Scrap', res: 'ore', yield: 25, zMin: -22, zMax: -84 },
    rock: { name: 'Asteroid', res: 'ore', yield: 30, zMin: -24, zMax: -96 },
    ice: { name: 'Ice chunk', res: 'ice', yield: 24, zMin: -22, zMax: -80 },
    comet: { name: 'Comet', res: 'ice', yield: 60, zMin: -40, zMax: -70 },
    crystal: { name: 'Lumen crystal', res: 'lumen', yield: 9, zMin: -22, zMax: -76 },
    lode: { name: 'Lode', res: null, yield: 0, zMin: -70, zMax: -70 },
    wreck: { name: 'Derelict', res: null, yield: 0, zMin: -40, zMax: -40 },
    capsule: { name: 'Escape pod', res: null, yield: 0, zMin: -34, zMax: -34 },
  };
  const MINABLE = new Set(['scrap', 'rock', 'ice', 'comet', 'crystal']);

  function strHash(s) {
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return h >>> 0;
  }

  /* Value noise on the integer lattice (deterministic, no state). */
  function vnoise(x, y, seed) {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy, seed);
    const b = hash(ix + 1, iy, seed);
    const c = hash(ix, iy + 1, seed);
    const d = hash(ix + 1, iy + 1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  }

  class World {
    constructor(seed) {
      this.seed = seed >>> 0;
      this.bodies = [];
      this.byId = new Map();
      this.grid = new Map();
      this.lodes = [];
      this.wrecks = [];
      const t0 = Date.now();
      this.generate();
      this.currents = D.REGION.currents.map(([a, b]) => {
        const A = D.FIELD[a];
        const B = D.FIELD[b];
        const len = Math.hypot(B.x - A.x, B.y - A.y);
        return { a, b, ax: A.x, ay: A.y, bx: B.x, by: B.y, ux: (B.x - A.x) / len, uy: (B.y - A.y) / len, len };
      });
      log.info('generated', { seed: this.seed, bodies: this.bodies.length, lodes: this.lodes.length, wrecks: this.wrecks.length, ms: Date.now() - t0 });
    }

    /* One World per seed, shared by the simulation and the renderer. */
    static forSeed(seed) {
      const key = seed >>> 0;
      let w = World.cache.get(key);
      if (!w) {
        w = new World(key);
        World.cache.set(key, w);
        if (World.cache.size > 4) World.cache.delete(World.cache.keys().next().value);
      }
      return w;
    }

    /* ---------- generation ---------- */

    add(b) {
      this.bodies.push(b);
      this.byId.set(b.id, b);
      const k = this.cellKey(Math.floor(b.x / GRID), Math.floor(b.y / GRID));
      let list = this.grid.get(k);
      if (!list) {
        list = [];
        this.grid.set(k, list);
      }
      list.push(b);
      if (b.kind === 'lode') this.lodes.push(b);
      if (b.kind === 'wreck' || b.kind === 'capsule') this.wrecks.push(b);
    }

    cellKey(cx, cy) {
      return cx * 4096 + cy;
    }

    /* True when no body near (x, y) is closer than its radius plus r plus pad (anchors get a wider berth). */
    clear(x, y, r, pad) {
      for (const o of this.near(x, y, r + 6)) {
        const gap = o.kind === 'lode' || o.kind === 'wreck' || o.kind === 'capsule' ? 3 : pad;
        if (Math.hypot(o.x - x, o.y - y) < o.r + r + gap) return false;
      }
      return true;
    }

    generate() {
      for (const f of D.REGION.fields) {
        const R = SS.util.rng((this.seed ^ strHash(f.id)) >>> 0);
        (f.lodes || []).forEach((L, i) => {
          this.add(this.makeBody(`${f.id}:L${i}`, f.id, 'lode', f.x + L.at[0], f.y + L.at[1], 2.6, R, { res: L.res, rate: L.rate }));
        });
        if (f.wreck) {
          const w = f.wreck;
          this.add(this.makeBody(`${f.id}:W`, f.id, w.kind, f.x, f.y, w.r, R, { salvage: w.salvage, name: w.name }));
        }
        const spec = f.bodies;
        if (!spec) continue;
        for (let i = 0; i < (spec.comets || 0); i++) {
          for (let tries = 0; tries < 30; tries++) {
            const a = R() * TAU;
            const d = f.r * (0.25 + 0.6 * R());
            const r = 1.4 + R() * 0.6;
            const x = f.x + Math.cos(a) * d;
            const y = f.y + Math.sin(a) * d;
            if (!this.clear(x, y, r, 2)) continue;
            this.add(this.makeBody(`${f.id}:C${i}`, f.id, 'comet', x, y, r, R));
            break;
          }
        }
        let placed = 0;
        for (let tries = 0; placed < spec.count && tries < spec.count * 12; tries++) {
          const a = R() * TAU;
          const d = f.r * Math.pow(R(), 0.75);
          const r = spec.rMin + (spec.rMax - spec.rMin) * Math.pow(R(), 2.2);
          const x = f.x + Math.cos(a) * d;
          const y = f.y + Math.sin(a) * d;
          if (!this.clear(x, y, r, 0.35)) continue;
          this.add(this.makeBody(`${f.id}:${placed}`, f.id, spec.kind, x, y, r, R));
          placed += 1;
        }
      }
      // Strays between the fields: sparse small rocks and scrap on a hashed grid.
      for (let cx = Math.floor(BOUNDS.x0 / STRAY_CELL); cx <= Math.floor(BOUNDS.x1 / STRAY_CELL); cx++) {
        for (let cy = Math.floor(BOUNDS.y0 / STRAY_CELL); cy <= Math.floor(BOUNDS.y1 / STRAY_CELL); cy++) {
          const mx = (cx + 0.5) * STRAY_CELL;
          const my = (cy + 0.5) * STRAY_CELL;
          const inField = D.REGION.fields.some((f) => Math.hypot(f.x - mx, f.y - my) < f.r);
          const p = inField ? 0.12 : 0.5;
          const h = hash(this.seed, cx, cy, 77);
          const n = h < p * 0.3 ? 2 : h < p ? 1 : 0;
          for (let k = 0; k < n; k++) {
            const R = SS.util.rng(Math.floor(hash(this.seed, cx, cy, k + 1) * 4294967296));
            const x = (cx + R()) * STRAY_CELL;
            const y = (cy + R()) * STRAY_CELL;
            const r = 0.3 + Math.pow(R(), 1.6) * 0.6;
            if (!this.clear(x, y, r, 0.5)) continue;
            this.add(this.makeBody(`s:${cx}:${cy}:${k}`, null, R() < 0.6 ? 'rock' : 'scrap', x, y, r, R));
          }
        }
      }
    }

    makeBody(id, fid, kind, x, y, r, R, extra) {
      const K = KINDS[kind];
      const still = kind === 'lode' || kind === 'wreck' || kind === 'capsule';
      const b = {
        id,
        fid,
        kind,
        res: K.res,
        x,
        y,
        z: K.zMin + (K.zMax - K.zMin) * R(),
        r,
        amt: MINABLE.has(kind) ? Math.round(K.yield * r * r + 4) : 0,
        seed: Math.floor(R() * 2147483647),
        a: still ? 0 : 0.15 + R() * 0.45,
        w: still ? 0 : (0.01 + R() * 0.03) * (R() < 0.5 ? -1 : 1),
        ph: R() * TAU,
      };
      if (extra) Object.assign(b, extra);
      return b;
    }

    /* ---------- queries ---------- */

    field(id) {
      return D.FIELD[id] || null;
    }

    /* The field whose radius contains (x, y), innermost relative to its size; null in open space. */
    fieldAt(x, y) {
      let best = null;
      let bestK = 1;
      for (const f of D.REGION.fields) {
        const k = Math.hypot(f.x - x, f.y - y) / f.r;
        if (k <= bestK) {
          bestK = k;
          best = f;
        }
      }
      return best;
    }

    body(id) {
      return this.byId.get(id) || null;
    }

    /* Bodies whose base position lies within radius R of (x, y) plus their own radius. */
    near(x, y, R, out) {
      const res = out || [];
      const pad = R + 4;
      const c0 = Math.floor((x - pad) / GRID);
      const c1 = Math.floor((x + pad) / GRID);
      const r0 = Math.floor((y - pad) / GRID);
      const r1 = Math.floor((y + pad) / GRID);
      for (let cx = c0; cx <= c1; cx++) {
        for (let cy = r0; cy <= r1; cy++) {
          const list = this.grid.get(this.cellKey(cx, cy));
          if (!list) continue;
          for (const b of list) if (Math.hypot(b.x - x, b.y - y) <= R + b.r + 1) res.push(b);
        }
      }
      return res;
    }

    /* Drifting position of a body at time t (anchors and wrecks hold still). */
    pos(b, t) {
      if (!b.a) return [b.x, b.y];
      const k = b.w * t + b.ph;
      return [b.x + Math.cos(k) * b.a, b.y + Math.sin(k) * b.a];
    }

    /* Scoopable gas density (0..~1) at (x, y). */
    gasDensity(x, y) {
      let s = 0;
      const G = D.REGION.gas;
      for (let i = 0; i < G.length; i++) {
        const c = G[i];
        const d = Math.hypot(c.x - x, c.y - y) / c.r;
        if (d >= 1) continue;
        const n = vnoise(x * 0.07 + i * 13.1, y * 0.07 - i * 7.7, this.seed ^ 0x5a5a);
        s += c.s * (1 - smoothstep(0.3, 1, d)) * (0.7 + 0.3 * n);
      }
      return clamp(s, 0, 1.2);
    }

    /* Strongest gas current at (x, y): { k (0..1), ux, uy (axis), id } or null. */
    currentAt(x, y) {
      const w = D.REGION.currentWidth;
      let best = null;
      for (const c of this.currents) {
        const t = (x - c.ax) * c.ux + (y - c.ay) * c.uy;
        if (t < 0 || t > c.len) continue;
        const px = c.ax + c.ux * t;
        const py = c.ay + c.uy * t;
        const k = 1 - smoothstep(w * 0.45, w, Math.hypot(x - px, y - py));
        if (k > 0 && (!best || k > best.k)) best = { k, ux: c.ux, uy: c.uy, id: `${c.a}-${c.b}` };
      }
      return best;
    }

    /* Speed multiplier from a current for motion along direction (dx, dy) (unit vector). */
    currentBoost(x, y, dx, dy) {
      const c = this.currentAt(x, y);
      if (!c) return 1;
      const along = Math.abs(c.ux * dx + c.uy * dy);
      return 1 + (D.BAL.currentBoost - 1) * c.k * smoothstep(0.55, 0.9, along);
    }

    stormCenter(t) {
      const S = D.REGION.storm;
      const a = (t / S.period + S.phase) * TAU;
      return [S.cx + Math.cos(a) * S.rx, S.cy + Math.sin(a * 1.3) * S.ry];
    }

    stormLevel(x, y, t) {
      const [cx, cy] = this.stormCenter(t);
      const r = D.REGION.storm.r;
      return 1 - smoothstep(r * 0.75, r * 1.5, Math.hypot(x - cx, y - cy));
    }

    hushLevel(x, y) {
      const f = D.FIELD.hush;
      return 1 - smoothstep(f.r * 0.5, f.r * 1.25, Math.hypot(f.x - x, f.y - y));
    }

    nestLevel(x, y) {
      const f = D.FIELD.veil;
      return 1 - smoothstep(50, 190, Math.hypot(f.x - x, f.y - y));
    }

    gateLevel(x, y) {
      const f = D.FIELD.threshold;
      return 1 - smoothstep(60, 300, Math.hypot(f.x - x, f.y - y));
    }

    /* Distant-scenery weights for the ship-view sky: the nearest fields' backdrops, open space between. */
    backdrop(x, y) {
      const open = { asteroids: 0, comets: 0, swirl: 0, motes: 0.05, dark: 0, star: 0.55 };
      const keys = Object.keys(open);
      const acc = Object.fromEntries(keys.map((k) => [k, 0]));
      let wsum = 0;
      for (const f of D.REGION.fields) {
        if (!f.backdrop) continue;
        const w = 1 - smoothstep(f.r * 0.6, f.r * 1.8, Math.hypot(f.x - x, f.y - y));
        if (w <= 0) continue;
        wsum += w;
        for (const k of keys) acc[k] += (f.backdrop[k] || 0) * w;
      }
      const w0 = Math.max(0, 1 - wsum);
      const out = {};
      for (const k of keys) out[k] = (acc[k] + open[k] * w0) / (wsum + w0);
      return out;
    }

    /* World z of a body's top surface (outposts stand on lodes there). */
    static topZ(b) {
      return b.z + b.r * TOP_Z;
    }

    /* ---------- frames ---------- */

    static inBounds(x, y) {
      return x >= BOUNDS.x0 && x <= BOUNDS.x1 && y >= BOUNDS.y0 && y <= BOUNDS.y1;
    }

    static clampToBounds(x, y) {
      return [clamp(x, BOUNDS.x0, BOUNDS.x1), clamp(y, BOUNDS.y0, BOUNDS.y1)];
    }

    /* World point -> ship grid coordinates for a pose { x, y, heading }. */
    static toShip(wx, wy, pose) {
      const c = Math.cos(pose.heading);
      const s = Math.sin(pose.heading);
      const dx = wx - pose.x;
      const dy = wy - pose.y;
      return [dx * c + dy * s + PIVOT, -dx * s + dy * c + PIVOT];
    }

    /* Ship grid coordinates -> world point. */
    static toWorld(gx, gy, pose) {
      const c = Math.cos(pose.heading);
      const s = Math.sin(pose.heading);
      const a = gx - PIVOT;
      const b = gy - PIVOT;
      return [pose.x + a * c - b * s, pose.y + a * s + b * c];
    }
  }

  World.cache = new Map();
  World.KINDS = KINDS;
  World.MINABLE = MINABLE;
  World.BOUNDS = BOUNDS;
  World.PIVOT = PIVOT;
  World.TOP_Z = TOP_Z;
  World.vnoise = vnoise;
  SS.World = World;
})();
