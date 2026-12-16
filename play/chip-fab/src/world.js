// Procedural world generation and tile queries. (No DOM.)

import { WORLD_W, WORLD_H, SPAWN_X, SPAWN_Y } from './config.js';
import { makeRng, randInt, clamp } from './util.js';
import { ORES } from './data.js';

// Terrain codes
export const T_GRASS = 0;
export const T_GRASS2 = 1;
export const T_DIRT = 2;
export const T_ROCK = 3; // impassable, unbuildable

// Ore codes: 0 = none, 1..4 = index into ORES + 1
export const ORE_NONE = 0;

export class World {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.w = WORLD_W;
    this.h = WORLD_H;
    this.terrain = new Uint8Array(this.w * this.h);
    this.ore = new Uint8Array(this.w * this.h);       // ore type code
    this.oreAmount = new Float64Array(this.w * this.h);
    this.generate();
  }

  idx(x, y) { return y * this.w + x; }
  inBounds(x, y) { return x >= 0 && y >= 0 && x < this.w && y < this.h; }

  terrainAt(x, y) {
    if (!this.inBounds(x, y)) return T_ROCK;
    return this.terrain[this.idx(x, y)];
  }

  oreTypeAt(x, y) { // returns item id string or null
    if (!this.inBounds(x, y)) return null;
    const code = this.ore[this.idx(x, y)];
    return code === ORE_NONE || this.oreAmount[this.idx(x, y)] <= 0 ? null : ORES[code - 1];
  }

  oreAmountAt(x, y) {
    if (!this.inBounds(x, y)) return 0;
    return this.oreAmount[this.idx(x, y)];
  }

  // Remove n ore from a tile; returns how much was actually taken.
  mineOre(x, y, n = 1) {
    if (!this.inBounds(x, y)) return 0;
    const i = this.idx(x, y);
    if (this.ore[i] === ORE_NONE) return 0;
    const take = Math.min(n, this.oreAmount[i]);
    this.oreAmount[i] -= take;
    if (this.oreAmount[i] <= 0) {
      this.oreAmount[i] = 0;
      this.ore[i] = ORE_NONE;
    }
    return take;
  }

  isWalkable(x, y) {
    return this.inBounds(x, y) && this.terrain[this.idx(x, y)] !== T_ROCK;
  }

  isBuildable(x, y) {
    return this.inBounds(x, y) && this.terrain[this.idx(x, y)] !== T_ROCK;
  }

  // Test helper / sandbox: force an ore tile.
  setOre(x, y, type, amount) {
    const i = this.idx(x, y);
    const code = ORES.indexOf(type) + 1;
    this.ore[i] = code;
    this.oreAmount[i] = amount;
    if (this.terrain[i] === T_ROCK) this.terrain[i] = T_DIRT;
  }

  // ------------------------------------------------------------ Generation

  generate() {
    const rng = makeRng(this.seed);

    // Value-noise grid for terrain variety.
    const gw = 33, gh = 33;
    const grid = new Float64Array(gw * gh);
    for (let i = 0; i < grid.length; i++) grid[i] = rng();
    const noise = (x, y) => {
      const fx = (x / this.w) * (gw - 1), fy = (y / this.h) * (gh - 1);
      const x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = fx - x0, ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const a = grid[y0 * gw + x0], b = grid[y0 * gw + x0 + 1];
      const c = grid[(y0 + 1) * gw + x0], d = grid[(y0 + 1) * gw + x0 + 1];
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    };

    // Second octave for detail.
    const grid2 = new Float64Array(gw * gh);
    for (let i = 0; i < grid2.length; i++) grid2[i] = rng();
    const noise2 = (x, y) => {
      const fx = ((x * 3.7) % this.w / this.w) * (gw - 1);
      const fy = ((y * 3.7) % this.h / this.h) * (gh - 1);
      const x0 = clamp(Math.floor(fx), 0, gw - 2), y0 = clamp(Math.floor(fy), 0, gh - 2);
      const tx = fx - x0, ty = fy - y0;
      const a = grid2[y0 * gw + x0], b = grid2[y0 * gw + x0 + 1];
      const c = grid2[(y0 + 1) * gw + x0], d = grid2[(y0 + 1) * gw + x0 + 1];
      return a + (b - a) * tx + (c - a) * ty + (a - b - c + d) * tx * ty;
    };

    for (let y = 0; y < this.h; y++) {
      for (let x = 0; x < this.w; x++) {
        const n = noise(x, y) * 0.7 + noise2(x, y) * 0.3;
        let t;
        if (n > 0.78) t = T_ROCK;
        else if (n > 0.62) t = T_DIRT;
        else if (n > 0.42) t = T_GRASS2;
        else t = T_GRASS;
        this.terrain[this.idx(x, y)] = t;
      }
    }

    // Keep the spawn area clear of rock.
    for (let y = SPAWN_Y - 18; y <= SPAWN_Y + 18; y++) {
      for (let x = SPAWN_X - 18; x <= SPAWN_X + 18; x++) {
        if (!this.inBounds(x, y)) continue;
        const i = this.idx(x, y);
        if (this.terrain[i] === T_ROCK) this.terrain[i] = T_DIRT;
      }
    }

    // Ore patches. Guaranteed starter patch per ore near spawn, then
    // scattered patches that get richer with distance.
    const starterAngles = [0.4, 2.0, 3.6, 5.2];
    ORES.forEach((_ore, oi) => {
      const ang = starterAngles[oi] + rng() * 0.6;
      const d = 9 + rng() * 4;
      this.placePatch(
        Math.round(SPAWN_X + Math.cos(ang) * d),
        Math.round(SPAWN_Y + Math.sin(ang) * d),
        oi + 1, 4 + randInt(rng, 0, 1), 900, rng,
      );
    });

    const patchCounts = { iron_ore: 34, copper_ore: 28, coal: 28, quartz: 24 };
    ORES.forEach((ore, oi) => {
      const count = patchCounts[ore];
      for (let p = 0; p < count; p++) {
        const x = randInt(rng, 8, this.w - 8);
        const y = randInt(rng, 8, this.h - 8);
        const distFromSpawn = Math.hypot(x - SPAWN_X, y - SPAWN_Y);
        if (distFromSpawn < 18) continue; // starter patches handle this zone
        const radius = randInt(rng, 3, 7);
        const richness = 800 + distFromSpawn * 14 + rng() * 400;
        this.placePatch(x, y, oi + 1, radius, richness, rng);
      }
    });
  }

  placePatch(cx, cy, oreCode, radius, richness, rng) {
    for (let y = cy - radius; y <= cy + radius; y++) {
      for (let x = cx - radius; x <= cx + radius; x++) {
        if (!this.inBounds(x, y)) continue;
        const d = Math.hypot(x - cx, y - cy);
        if (d > radius - rng() * 1.6) continue;
        const i = this.idx(x, y);
        this.terrain[i] = T_DIRT;
        this.ore[i] = oreCode;
        const falloff = 1 - (d / (radius + 1)) * 0.5;
        this.oreAmount[i] = Math.round(richness * falloff * (0.8 + rng() * 0.4));
      }
    }
  }
}
