/*
 * Harvest: mining lasers cut nearby bodies, gas scoops skim gas clouds, and mined bodies regrow
 * out of sight.
 *
 * State: `state.nebula.mined` = { [bodyId]: { left, t } } holds only bodies that were touched
 * (left = resource units remaining, t = last change). A depleted body regrows (its entry is
 * dropped) after BAL.regrowTime once the ship is more than BAL.regrowDistance away, so the field
 * never visibly refills around the ship. Laser rooms keep { target, aim, beam, filter } in their
 * room record (target: body id; aim: ship-frame angle for the renderer; beam: 'cut' | 'full' | null).
 *
 * Lasers fire on their own at the nearest minable body within reach that is not under the hull
 * and matches the room's filter; a gunner at the console multiplies the rate. Cut material is
 * reserved against hold capacity and returns as saved cargo packets. Full holds never waste ore.
 * Visual-only events go to `fx` (not saved): { type: 'shatter', id, kind, x, y, z, r }.
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const B = D.BAL;
  const World = SS.World;
  const log = SS.log.child('harvest');

  // Resource units per laser unit of work, by body kind (lumen crystal is slow and precious).
  const CUT = { scrap: 1, rock: 1, ice: 0.9, comet: 0.9, crystal: 0.25 };
  // 'hold' cuts nothing (spares a field, keeps the beams quiet).
  const FILTERS = ['any', 'ore', 'ice', 'lumen', 'hold'];

  class Harvest {
    constructor(game) {
      this.game = game;
      this.fx = [];
      this.rates = { ore: 0, ice: 0, gas: 0, lumen: 0 };
      this.flow = { ore: 0, ice: 0, gas: 0, lumen: 0 };
      this.flowT = 0;
      this.retarget = 0;
      this.regrowTimer = 5;
      this.hullKey = -1;
      this.hull = new Set();
      this.firing = 0;
      this.scooping = 0;
      this.cands = [];
    }

    get st() {
      return this.game.state.nebula;
    }

    get orders() { return this.game.state.harvest; }

    static initialState() {
      return { mode: 'auto', boost: false, heat: 0, overheated: false, cargo: [], nextId: 1, broken: 0, recovered: 0 };
    }

    setOrder(order, source) {
      const s = this.orders;
      if (order === 'boost') {
        if (s.overheated) return { ok: false, reason: 'Lasers cooling. Boost unlocks below 25% heat.' };
        s.boost = !s.boost;
      } else if (['auto', 'harvest', 'guard'].includes(order)) s.mode = order;
      else return { ok: false, reason: 'Unknown laser order' };
      log.info('laser-order', { mode: s.mode, boost: s.boost, heat: s.heat, source });
      return { ok: true };
    }

    reserved(res) { return this.orders.cargo.reduce((n, p) => n + (p.res === res ? p.amount : 0), 0); }

    free(res) { return Math.max(0, (this.capacity || this.game.economy.caps())[res] - this.game.state.stock[res] - this.reserved(res)); }

    // Bounded queue, including blocked salvage. Packets retain their resource if capacity falls.
    cargo(res, amount, x, y, z, source = 'mining') {
      if (amount <= 0) return;
      const s = this.orders;
      const last = s.cargo.find((p) => p.res === res && p.source === source && p.age < 0.35);
      if (last) { last.amount += amount; return; }
      if (s.cargo.filter((p) => p.res === res && p.source === source).length >= 16) {
        const p = s.cargo.find((p) => p.res === res && p.source === source);
        if (p) { p.amount += amount; return; }
      }
      s.cargo.push({ id: s.nextId++, res, amount, x, y, z, age: 0, duration: 1.1, source });
    }

    updateCargo(dt) {
      const g = this.game, s = this.orders;
      for (const p of s.cargo) {
        p.age += dt;
        if (p.age < p.duration) continue;
        const lost = g.economy.deposit(p.res, p.amount), got = p.amount - lost;
        p.amount = lost;
        if (got <= 1e-9) continue;
        this.flow[p.res] += got;
        if (p.source === 'mining') {
          g.state.flags.mined = (g.state.flags.mined || 0) + got;
          g.state.flags['mined:' + p.res] = (g.state.flags['mined:' + p.res] || 0) + got;
        } else s.recovered += got;
        const [x, y] = g.nebula.shipPos();
        this.fx.push({ type: 'pickup', res: p.res, amount: got, x, y, z: 36 });
        g.emit({ type: 'sound', sound: 'pickup', value: got });
      }
      s.cargo = s.cargo.filter((p) => p.amount > 1e-9);
    }

    updateHeat(dt) {
      const s = this.orders;
      s.heat = Math.max(0, Math.min(100, s.heat + (s.boost && this.firing ? 16 : -10) * dt));
      if (s.heat >= 100 && !s.overheated) {
        s.overheated = true; s.boost = false;
        this.game.feed('Laser boost overheated. Normal output continues while the coils cool.', 'warn');
        log.info('laser-overheat', { heat: s.heat });
      }
      if (s.overheated && s.heat <= 25) { s.overheated = false; log.info('laser-cooled', { heat: s.heat }); }
    }

    defend(room, h, dt) {
      const g = this.game, s = this.orders;
      room.hostile = null;
      if (s.mode === 'harvest') return false;
      let target = null, range = s.mode === 'guard' ? this.reach() : 6;
      for (const c of g.state.combat.creatures) {
        if (c.state === 'leave') continue;
        const d = Math.hypot(c.x - h.x, c.y - h.y, (c.z - h.z) / D.DECK_Z);
        if (d < range) { target = c; range = d; }
      }
      if (!target) return false;
      room.hostile = target.id; room.beam = 'defend';
      room.aim = Math.atan2(target.y - h.y, target.x - h.x);
      this.firing++;
      g.combat.damageCreature(target, 1.8 * this.rate(room) / B.laserRate * dt, room.id, 'laser');
      return true;
    }

    /* ---------- bodies ---------- */

    left(b) {
      const m = this.st.mined[b.id];
      return m ? m.left : b.amt;
    }

    depleted(b) {
      const m = this.st.mined[b.id];
      return !!m && m.left <= 0;
    }

    /* Columns of the ship's footprint (any deck), as x * 64 + y keys; bodies under them are out of a laser's line. */
    hullCells() {
      const ship = this.game.ship;
      if (this.hullKey === ship.version) return this.hull;
      this.hull.clear();
      for (const r of ship.rooms) for (let i = 0; i < r.w; i++) for (let j = 0; j < r.h; j++) this.hull.add((r.x + i + 32) * 64 + (r.y + j + 32));
      this.hullKey = ship.version;
      return this.hull;
    }

    underHull(gx, gy) {
      return this.hullCells().has((Math.floor(gx) + 32) * 64 + (Math.floor(gy) + 32));
    }

    /* ---------- lasers ---------- */

    reach() {
      return B.laserRange + (this.game.mods.lenses ? B.lensesRange : 0);
    }

    head(room) {
      return { x: room.x + 0.5, y: room.y + 0.5, z: (room.d + room.dz) * D.DECK_Z - D.SLAB_Z + 9 };
    }

    /* Laser work per second (before the body's cut factor). */
    rate(room) {
      const g = this.game;
      const e = g.crew.staffEff(room);
      return B.laserRate * (1 + B.laserManned * e) * (g.mods.lenses ? B.lensesRate : 1) * g.economy.roomPower(room) * g.operations.factor(room) * g.operations.effect('mining') * (this.orders.boost ? 2 : 1);
    }

    /* Distance from a laser head to a ship-frame body position, in cells (a deck counts as a cell). */
    static dist(h, c) {
      return Math.hypot(c.gx - h.x, c.gy - h.y, (c.z - h.z) / D.DECK_Z);
    }

    accepts(room, b) {
      const f = room.filter || 'any';
      return f !== 'hold' && (f === 'any' || b.res === f);
    }

    /* Minable bodies around the ship with their current ship-frame positions. */
    candidates() {
      const g = this.game;
      const neb = g.nebula;
      const pose = neb.pose();
      const t = g.state.time;
      const out = this.cands;
      out.length = 0;
      const list = g.world.near(pose.x, pose.y, 14 + this.reach());
      for (const b of list) {
        if (!World.MINABLE.has(b.kind) || this.depleted(b)) continue;
        const [wx, wy] = g.world.pos(b, t);
        const [gx, gy] = World.toShip(wx, wy, pose);
        if (this.underHull(gx, gy)) continue;
        out.push({ b, gx, gy, z: b.z });
      }
      return out;
    }

    updateLasers(dt) {
      const g = this.game;
      const lasers = g.ship.rooms.filter((r) => r.type === 'laser');
      this.firing = 0;
      if (!lasers.length) return;
      this.retarget -= dt;
      const pick = this.retarget <= 0;
      if (pick) this.retarget = B.laserRetarget;
      const cands = this.candidates();
      const reach = this.reach();
      const caps = g.economy.caps();
      this.capacity = caps;
      const stock = g.state.stock;
      for (const room of lasers) {
        if (room.status !== 'built' || room.breached || g.economy.roomPower(room) < 0.3) {
          room.beam = null;
          continue;
        }
        const h = this.head(room);
        if (this.defend(room, h, dt)) continue;
        if (this.orders.mode === 'guard' || room.filter === 'hold') { room.beam = null; continue; }
        let cur = room.target ? cands.find((c) => c.b.id === room.target) : null;
        if (cur && (Harvest.dist(h, cur) > reach || !this.accepts(room, cur.b) || this.free(cur.b.res) < 0.001)) cur = null;
        if (!cur && (pick || room.target)) {
          // Nearest acceptable body; ones another laser is cutting count as farther, so beams fan out.
          let best = null;
          let bestD = Infinity;
          for (const c of cands) {
            if (!this.accepts(room, c.b) || this.free(c.b.res) < 0.001) continue;
            const d = Harvest.dist(h, c);
            if (d > reach) continue;
            const taken = lasers.some((o) => o !== room && o.target === c.b.id);
            const score = d + (taken ? 2.5 : 0);
            if (score < bestD) {
              bestD = score;
              best = c;
            }
          }
          cur = best;
          room.target = best ? best.b.id : null;
        }
        if (!cur) {
          room.beam = null;
          continue;
        }
        room.aim = Math.atan2(cur.gy - h.y, cur.gx - h.x);
        const b = cur.b;
        if (stock[b.res] >= caps[b.res] - 0.01) {
          room.beam = 'full';
          continue;
        }
        room.beam = 'cut';
        this.firing += 1;
        const left = this.left(b);
        const take = Math.min(left, this.free(b.res), this.rate(room) * CUT[b.kind] * dt);
        const [wx, wy] = g.world.pos(b, g.state.time);
        this.cargo(b.res, take, wx, wy, b.z);
        const nl = left - take;
        const m = this.st.mined[b.id];
        if (m) {
          m.left = Math.max(0, nl);
          m.t = g.state.time;
        } else this.st.mined[b.id] = { left: Math.max(0, nl), t: g.state.time };
        if (nl <= 1e-6) {
          this.orders.broken++;
          g.emit({ type: 'sound', sound: 'shatter' });
          room.target = null;
          const [wx, wy] = g.world.pos(b, g.state.time);
          this.fx.push({ type: 'shatter', id: b.id, kind: b.kind, x: wx, y: wy, z: b.z, r: b.r });
          log.debug('body-mined-out', { id: b.id, kind: b.kind, res: b.res, amt: b.amt, laser: room.id });
        }
      }
      this.capacity = null;
    }

    setFilter(roomId, filter, source) {
      const room = this.game.ship.room(roomId);
      if (!room || room.type !== 'laser') return { ok: false, reason: 'not a mining laser' };
      if (!FILTERS.includes(filter)) return { ok: false, reason: 'unknown filter' };
      room.filter = filter;
      room.target = null;
      log.info('laser-filter', { room: roomId, filter, source });
      return { ok: true };
    }

    /* ---------- scoops ---------- */

    scoopRate() {
      const g = this.game;
      const [x, y] = g.nebula.shipPos();
      const dens = g.world.gasDensity(x, y);
      if (dens < 0.02) return 0;
      const motion = 1 + B.scoopMotion * Math.min(1, g.nebula.speed() / 4);
      let n = 0;
      for (const r of g.ship.rooms) if (r.type === 'scoop' && r.status === 'built' && !r.breached) n += g.economy.roomPower(r) * g.operations.factor(r);
      return dens * B.scoopRate * motion * n;
    }

    updateScoops(dt) {
      const g = this.game;
      const rate = this.scoopRate();
      this.scooping = rate;
      if (rate <= 0) return;
      const got = rate * dt - g.economy.deposit('gas', rate * dt);
      this.flow.gas += got;
      g.state.flags.scooped = (g.state.flags.scooped || 0) + got;
    }

    /* ---------- regrowth ---------- */

    updateRegrow(dt) {
      this.regrowTimer -= dt;
      if (this.regrowTimer > 0) return;
      this.regrowTimer = 5;
      const g = this.game;
      const [sx, sy] = g.nebula.shipPos();
      const now = g.state.time;
      let n = 0;
      for (const [id, m] of Object.entries(this.st.mined)) {
        if (now - m.t < B.regrowTime) continue;
        const b = g.world.body(id);
        if (b && Math.hypot(b.x - sx, b.y - sy) < B.regrowDistance) continue;
        delete this.st.mined[id];
        n += 1;
      }
      if (n) log.info('bodies-regrown', { n });
    }

    update(dt) {
      this.updateRegrow(dt);
      this.updateCargo(dt);
      this.updateLasers(dt);
      this.updateHeat(dt);
      this.updateScoops(dt);
      // Smoothed per-second flow for the HUD (window of about 4 s).
      this.flowT += dt;
      if (this.flowT >= 1) {
        for (const k of Object.keys(this.rates)) {
          this.rates[k] += (this.flow[k] / this.flowT - this.rates[k]) * 0.35;
          this.flow[k] = 0;
        }
        this.flowT = 0;
      }
    }

    drainFx() {
      const out = this.fx;
      this.fx = [];
      return out;
    }
  }

  Harvest.CUT = CUT;
  Harvest.FILTERS = FILTERS;
  SS.Harvest = Harvest;
})();
