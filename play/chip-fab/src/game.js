// Central game state: entities, placement, inventory, research, upgrades,
// compute, stats, serialization. Simulation tick logic lives in systems.js.
// This module is DOM-free so it can run headless in tests.

import { WORLD_W, CHEST_CAP, SAVE_KEY } from './config.js';
import { DX, DY, costEntries } from './util.js';
import {
  BUILDINGS, RECIPES, BUILDING_RECIPES, TECHS, UPGRADES, upgradeCost,
  START_BUILDINGS, START_RECIPES, ORES,
} from './data.js';
import { World } from './world.js';
import { tickPower, tickMachines, tickTransport } from './systems.js';

export const MILESTONE_ITEMS = {
  iron: 'First iron smelted. Industry begins.',
  silicon: 'First silicon refined — the foundation of everything.',
  steel: 'Steel production online.',
  crystal: 'First monocrystalline boule pulled.',
  wafer: 'First wafer sliced. The fab takes shape.',
  pwafer: 'First wafer patterned by lithography!',
  die: 'First silicon dies cut. Time to package chips.',
  cpu: 'First CPU manufactured!',
  gpu: 'First GPU manufactured!',
  server: 'First server assembled.',
  rack: 'First rack integrated. Build a data center!',
  ai_rack: 'AI rack online — compute goes vertical.',
};

export class Game {
  constructor(seed = (Math.random() * 0xffffffff) >>> 0) {
    this.world = new World(seed);
    this.worldMods = new Map();          // tile idx -> [oreCode, amount] (sparse save)
    this.terrainMods = new Map();        // tile idx -> terrain code (sparse save)
    this.oreDirty = [];                  // tile idxs whose look changed (renderer drains)
    this.entities = [];
    this.grid = new Map();               // tileKey -> entity (every footprint tile)

    this.inventory = {};
    this.compute = 0;
    this.totalCompute = 0;
    this.computeRate = 0;
    this.time = 0;

    this.researched = new Set();
    this.unlockedBuildings = new Set(START_BUILDINGS);
    this.unlockedRecipes = new Set(START_RECIPES);
    this.upgrades = {};                  // id -> level
    this.flags = new Set();              // one-shot milestones
    this.notifications = [];             // UI drains these
    this.power = { supply: 0, demand: 0, sat: 1 };

    this.mult = {};
    this.recomputeMults();

    // Production stats: per-item rolling 60s window in 1s buckets.
    this.statBuckets = {};               // item -> Float64Array(60)
    this.statIndex = 0;
    this.statClock = 0;
    this.totals = {};                    // item -> lifetime production
  }

  // ----------------------------------------------------------- Inventory

  addToInventory(id, n = 1) {
    this.inventory[id] = (this.inventory[id] || 0) + n;
  }

  invCount(id) { return this.inventory[id] || 0; }

  canAfford(cost, computeCost = 0) {
    if (computeCost > this.compute) return false;
    return costEntries(cost).every(([id, n]) => this.invCount(id) >= n);
  }

  payCost(cost, computeCost = 0) {
    if (!this.canAfford(cost, computeCost)) return false;
    for (const [id, n] of costEntries(cost)) {
      this.inventory[id] -= n;
      if (this.inventory[id] <= 0) delete this.inventory[id];
    }
    this.compute -= computeCost;
    return true;
  }

  refundCost(cost) {
    for (const [id, n] of costEntries(cost)) this.addToInventory(id, n);
  }

  // ------------------------------------------------------------- Entities

  tileKey(x, y) { return y * WORLD_W + x; }
  entityAt(x, y) { return this.grid.get(this.tileKey(x, y)) || null; }

  footprintFree(x, y, w, h, ignore = null) {
    for (let ty = y; ty < y + h; ty++) {
      for (let tx = x; tx < x + w; tx++) {
        if (!this.world.isBuildable(tx, ty)) return false;
        const e = this.entityAt(tx, ty);
        if (e && e !== ignore) return false;
      }
    }
    return true;
  }

  canPlace(type, x, y) {
    const def = BUILDINGS[type];
    if (!def || !this.unlockedBuildings.has(type)) return false;
    // Belts may overwrite an existing belt (re-direction QoL).
    const existing = this.entityAt(x, y);
    const beltSwap = def.kind === 'belt' && existing && existing.kind === 'belt';
    if (!this.footprintFree(x, y, def.w, def.h, beltSwap ? existing : null)) return false;
    if (def.kind === 'miner' && !this.world.oreTypeAt(x, y)) return false;
    return true;
  }

  // Returns the entity or null. Pays the cost.
  place(type, x, y, dir = 1) {
    if (!this.canPlace(type, x, y)) return null;
    const def = BUILDINGS[type];
    const existing = this.entityAt(x, y);
    if (existing && existing.kind === 'belt' && def.kind === 'belt') {
      this.demolish(existing.x, existing.y); // refunds the old belt
    }
    if (!this.payCost(def.cost)) return null;
    return this.placeRaw(type, x, y, dir);
  }

  placeRaw(type, x, y, dir) {
    const def = BUILDINGS[type];
    const ent = {
      type, kind: def.kind, x, y, dir, w: def.w, h: def.h,
    };
    switch (def.kind) {
      case 'miner':
        ent.progress = 0; ent.outBuf = {};
        break;
      case 'machine': {
        ent.recipe = (BUILDING_RECIPES[type] || []).find(r => this.unlockedRecipes.has(r)) || null;
        ent.inBuf = {}; ent.outBuf = {}; ent.progress = 0; ent.crafting = false;
        break;
      }
      case 'generator':
        ent.fuel = 0; ent.burnLeft = 0;
        break;
      case 'chest':
        ent.inv = {};
        break;
      case 'belt':
        ent.item = null;
        break;
      case 'splitter':
        ent.item = null; ent.outIndex = 0;
        break;
      case 'tunnel':
        ent.role = null; ent.linkPos = null; ent.queue = []; ent.item = null; ent.span = 0;
        break;
      case 'datacenter':
        ent.racks = { rack: 0, ai_rack: 0 };
        break;
    }
    this.entities.push(ent);
    for (let ty = y; ty < y + def.h; ty++) {
      for (let tx = x; tx < x + def.w; tx++) {
        this.grid.set(this.tileKey(tx, ty), ent);
      }
    }
    if (def.kind === 'tunnel') this.tryLinkTunnel(ent);
    return ent;
  }

  // Pair a freshly placed tunnel with an unlinked one behind it facing the same way.
  tryLinkTunnel(ent) {
    const maxSpan = 6;
    for (let d = 1; d <= maxSpan + 1; d++) {
      const tx = ent.x - DX[ent.dir] * d, ty = ent.y - DY[ent.dir] * d;
      const other = this.entityAt(tx, ty);
      if (other && other.kind === 'tunnel' && other.dir === ent.dir && !other.linkPos) {
        other.role = 'in';
        other.linkPos = { x: ent.x, y: ent.y };
        other.span = d;
        ent.role = 'out';
        ent.linkPos = { x: other.x, y: other.y };
        ent.span = d;
        return;
      }
    }
  }

  demolish(x, y) {
    const ent = this.entityAt(x, y);
    if (!ent) return false;
    const def = BUILDINGS[ent.type];
    // Full refund of build cost plus any contents.
    this.refundCost(def.cost);
    const dumpInv = (buf) => { for (const [id, n] of costEntries(buf)) this.addToInventory(id, n); };
    if (ent.inBuf) dumpInv(ent.inBuf);
    if (ent.outBuf) dumpInv(ent.outBuf);
    if (ent.inv) dumpInv(ent.inv);
    if (ent.fuel) this.addToInventory('coal', ent.fuel);
    if (ent.item) this.addToInventory(ent.item.id, 1);
    if (ent.queue) for (const it of ent.queue) this.addToInventory(it.id, 1);
    if (ent.racks) {
      for (const [id, n] of costEntries(ent.racks)) this.addToInventory(id, n);
    }
    // Unlink tunnel partner.
    if (ent.kind === 'tunnel' && ent.linkPos) {
      const other = this.entityAt(ent.linkPos.x, ent.linkPos.y);
      if (other && other.kind === 'tunnel') {
        other.linkPos = null; other.role = null; other.span = 0;
        if (other.queue) { for (const it of other.queue) this.addToInventory(it.id, 1); other.queue = []; }
      }
    }
    for (let ty = ent.y; ty < ent.y + ent.h; ty++) {
      for (let tx = ent.x; tx < ent.x + ent.w; tx++) {
        this.grid.delete(this.tileKey(tx, ty));
      }
    }
    const i = this.entities.indexOf(ent);
    if (i >= 0) this.entities.splice(i, 1);
    return true;
  }

  rotate(ent) {
    ent.dir = (ent.dir + 1) % 4;
    if (ent.kind === 'tunnel') {
      // Rotating breaks any link; try to re-pair.
      if (ent.linkPos) {
        const other = this.entityAt(ent.linkPos.x, ent.linkPos.y);
        if (other) { other.linkPos = null; other.role = null; }
        ent.linkPos = null; ent.role = null;
      }
      this.tryLinkTunnel(ent);
    }
  }

  // -------------------------------------------------- Machine interaction

  selectRecipe(ent, recipeId) {
    if (ent.kind !== 'machine') return;
    if (recipeId && (!this.unlockedRecipes.has(recipeId) || RECIPES[recipeId].building !== ent.type)) return;
    if (ent.recipe === recipeId) return;
    // Return buffered inputs so nothing gets stuck.
    for (const [id, n] of costEntries(ent.inBuf)) this.addToInventory(id, n);
    ent.inBuf = {};
    ent.recipe = recipeId;
    ent.crafting = false;
    ent.progress = 0;
  }

  // Collect a machine's output buffer (or a chest's contents) into the player inventory.
  collectFrom(ent) {
    let took = 0;
    const drain = (buf) => {
      for (const [id, n] of costEntries(buf)) {
        this.addToInventory(id, n);
        took += n;
        delete buf[id];
      }
    };
    if (ent.outBuf) drain(ent.outBuf);
    if (ent.inv) drain(ent.inv);
    return took;
  }

  // Hand-feed one item from player inventory into a machine/generator/chest.
  depositItem(ent, id, n = 1) {
    n = Math.min(n, this.invCount(id));
    if (n <= 0) return 0;
    let put = 0;
    if (ent.kind === 'generator' && id === 'coal' && BUILDINGS[ent.type].burnTime > 0) {
      put = Math.min(n, 20 - ent.fuel);
      ent.fuel += put;
    } else if (ent.kind === 'machine' && ent.recipe && RECIPES[ent.recipe].in[id]) {
      const cap = 8;
      put = Math.min(n, cap - (ent.inBuf[id] || 0));
      if (put > 0) ent.inBuf[id] = (ent.inBuf[id] || 0) + put;
    } else if (ent.kind === 'chest') {
      const total = Object.values(ent.inv).reduce((a, b) => a + b, 0);
      put = Math.min(n, CHEST_CAP - total);
      if (put > 0) ent.inv[id] = (ent.inv[id] || 0) + put;
    } else if (ent.kind === 'datacenter' && (id === 'rack' || id === 'ai_rack')) {
      const slots = this.dcSlots();
      const used = ent.racks.rack + ent.racks.ai_rack;
      put = Math.min(n, slots - used);
      if (put > 0) ent.racks[id] += put;
    }
    if (put > 0) {
      this.inventory[id] -= put;
      if (this.inventory[id] <= 0) delete this.inventory[id];
    }
    return put;
  }

  dcSlots() {
    return BUILDINGS.data_center.baseSlots + (this.upgrades.dc_capacity || 0) * 4;
  }

  // -------------------------------------------------- Research & upgrades

  techById(id) { return TECHS.find(t => t.id === id); }

  techState(tech) {
    if (this.researched.has(tech.id)) return 'done';
    if (!tech.requires.every(r => this.researched.has(r))) return 'locked';
    return 'available';
  }

  canResearch(tech) {
    return this.techState(tech) === 'available' &&
      this.canAfford(tech.cost.items || {}, tech.cost.compute || 0);
  }

  researchTech(id) {
    const tech = this.techById(id);
    if (!tech || !this.canResearch(tech)) return false;
    this.payCost(tech.cost.items || {}, tech.cost.compute || 0);
    this.researched.add(id);
    this.applyTechUnlocks(tech);
    this.notify(`Research complete: ${tech.name}`);
    return true;
  }

  applyTechUnlocks(tech) {
    for (const b of tech.unlocks.buildings || []) this.unlockedBuildings.add(b);
    for (const r of tech.unlocks.recipes || []) {
      this.unlockedRecipes.add(r);
      // Machines idling with no recipe pick up newly unlocked ones.
      const building = RECIPES[r].building;
      for (const ent of this.entities) {
        if (ent.type === building && ent.recipe == null) ent.recipe = r;
      }
    }
  }

  upgradeLevel(id) { return this.upgrades[id] || 0; }

  upgradeCostFor(up) { return upgradeCost(up, this.upgradeLevel(up.id)); }

  buyUpgrade(id) {
    const up = UPGRADES.find(u => u.id === id);
    if (!up) return false;
    const level = this.upgradeLevel(id);
    if (up.max && level >= up.max) return false;
    const cost = upgradeCost(up, level);
    if (this.compute < cost) return false;
    this.compute -= cost;
    this.upgrades[id] = level + 1;
    this.recomputeMults();
    this.notify(`${up.name} → level ${level + 1}`);
    return true;
  }

  recomputeMults() {
    const m = { machineSpeed: 1, minerSpeed: 1, computeRate: 1, powerUse: 1, genOutput: 1 };
    for (const up of UPGRADES) {
      const lvl = this.upgradeLevel(up.id);
      if (!lvl) continue;
      for (const [k, v] of Object.entries(up.effect)) {
        if (k === 'dcSlots') continue; // handled additively in dcSlots()
        m[k] *= Math.pow(v, lvl);
      }
    }
    this.mult = m;
  }

  // --------------------------------------------------------------- Stats

  recordProduction(id, n) {
    if (!this.statBuckets[id]) this.statBuckets[id] = new Float64Array(60);
    this.statBuckets[id][this.statIndex] += n;
    this.totals[id] = (this.totals[id] || 0) + n;
    const msg = MILESTONE_ITEMS[id];
    if (msg && !this.flags.has('first_' + id)) {
      this.flags.add('first_' + id);
      this.notify(msg);
    }
  }

  productionRate(id) {
    const b = this.statBuckets[id];
    if (!b) return 0;
    let sum = 0;
    for (let i = 0; i < 60; i++) sum += b[i];
    return sum / 60;
  }

  notify(msg) {
    this.notifications.push(msg);
    if (this.notifications.length > 20) this.notifications.shift();
  }

  // ---------------------------------------------------------------- Tick

  tick(dt) {
    this.time += dt;
    // Advance stat buckets once per second of game time.
    this.statClock += dt;
    while (this.statClock >= 1) {
      this.statClock -= 1;
      this.statIndex = (this.statIndex + 1) % 60;
      for (const b of Object.values(this.statBuckets)) b[this.statIndex] = 0;
    }

    tickPower(this, dt);
    tickMachines(this, dt);
    tickTransport(this, dt);

    if (this.totalCompute >= 1e6 && !this.flags.has('agi')) {
      this.flags.add('agi');
      this.notify('1M total compute — your data centers have trained an AGI. Keep scaling!');
    }
  }

  mineWorldOre(x, y, n = 1) {
    const taken = this.world.mineOre(x, y, n);
    if (taken > 0) {
      const idx = this.world.idx(x, y);
      this.worldMods.set(idx, [this.world.ore[idx], this.world.oreAmountAt(x, y)]);
      // Only a fully depleted tile changes appearance.
      if (this.world.oreAmountAt(x, y) <= 0) this.oreDirty.push(idx);
    }
    return taken;
  }

  // Place ore that survives save/load (world gen is seeded; this is a diff).
  placeOre(x, y, type, amount) {
    this.world.setOre(x, y, type, amount);
    const idx = this.world.idx(x, y);
    this.worldMods.set(idx, [ORES.indexOf(type) + 1, amount]);
    this.oreDirty.push(idx);
  }

  clearOre(x, y) {
    const idx = this.world.idx(x, y);
    if (this.world.ore[idx] === 0) return;
    this.world.ore[idx] = 0;
    this.world.oreAmount[idx] = 0;
    this.worldMods.set(idx, [0, 0]);
    this.oreDirty.push(idx);
  }

  setTerrain(x, y, t) {
    const idx = this.world.idx(x, y);
    if (this.world.terrain[idx] === t) return;
    this.world.terrain[idx] = t;
    this.terrainMods.set(idx, t);
    this.oreDirty.push(idx);
  }

  // ------------------------------------------------------------ Save/load

  serialize(player) {
    return {
      v: 1,
      seed: this.world.seed,
      savedAt: Date.now(),
      time: this.time,
      compute: this.compute,
      totalCompute: this.totalCompute,
      inventory: this.inventory,
      researched: [...this.researched],
      upgrades: this.upgrades,
      flags: [...this.flags],
      totals: this.totals,
      worldMods: [...this.worldMods.entries()],
      terrainMods: [...this.terrainMods.entries()],
      player: player ? { x: player.x, y: player.y, dir: player.dir } : null,
      entities: this.entities.map(e => {
        const s = { t: e.type, x: e.x, y: e.y, d: e.dir };
        if (e.recipe !== undefined) s.r = e.recipe;
        if (e.inBuf) s.ib = e.inBuf;
        if (e.outBuf) s.ob = e.outBuf;
        if (e.progress) s.p = e.progress;
        if (e.crafting) s.c = 1;
        if (e.fuel) s.f = e.fuel;
        if (e.burnLeft) s.bl = e.burnLeft;
        if (e.inv) s.inv = e.inv;
        if (e.item) s.it = e.item;
        if (e.queue && e.queue.length) s.q = e.queue;
        if (e.outIndex) s.oi = e.outIndex;
        if (e.racks) s.rk = e.racks;
        return s;
      }),
    };
  }

  static deserialize(data) {
    const game = new Game(data.seed);
    game.time = data.time || 0;
    game.compute = data.compute || 0;
    game.totalCompute = data.totalCompute || 0;
    game.inventory = data.inventory || {};
    game.upgrades = data.upgrades || {};
    game.flags = new Set(data.flags || []);
    game.totals = data.totals || {};
    for (const id of data.researched || []) {
      game.researched.add(id);
      const tech = game.techById(id);
      if (tech) game.applyTechUnlocks(tech);
    }
    game.recomputeMults();
    for (const [idx, t] of data.terrainMods || []) {
      game.terrainMods.set(idx, t);
      game.world.terrain[idx] = t;
    }
    for (const [idx, mod] of data.worldMods || []) {
      // Older saves stored a bare amount; current format is [oreCode, amount].
      const [code, amount] = Array.isArray(mod) ? mod : [game.world.ore[idx], mod];
      game.worldMods.set(idx, [code, amount]);
      game.world.ore[idx] = amount > 0 ? code : 0;
      game.world.oreAmount[idx] = Math.max(0, amount);
    }
    for (const s of data.entities || []) {
      if (!BUILDINGS[s.t]) continue;
      const ent = game.placeRaw(s.t, s.x, s.y, s.d);
      if (s.r !== undefined) ent.recipe = s.r;
      if (s.ib) ent.inBuf = s.ib;
      if (s.ob) ent.outBuf = s.ob;
      if (s.p) ent.progress = s.p;
      if (s.c) ent.crafting = true;
      if (s.f) ent.fuel = s.f;
      if (s.bl) ent.burnLeft = s.bl;
      if (s.inv) ent.inv = s.inv;
      if (s.it) ent.item = s.it;
      if (s.q) ent.queue = s.q;
      if (s.oi) ent.outIndex = s.oi;
      if (s.rk) ent.racks = s.rk;
    }
    return game;
  }
}

export { SAVE_KEY };
