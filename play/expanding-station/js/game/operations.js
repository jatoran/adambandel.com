/* Ship industry, refits, power orders and shield defenses. Persistent state is plain JSON. */
(function () {
  'use strict';
  const SS = window.SS;
  const D = SS.Defs;
  const log = SS.log.child('operations');
  const UPGRADES = {
    laser: 'cut rate', scoop: 'gas collection', hydro: 'food production', lab: 'research speed',
    reactor: 'power output', engine: 'thrust', turret: 'rate of fire', foundry: 'alloy production', shield: 'shield capacity and recharge',
  };
  const PRIORITIES = ['essential', 'normal', 'off'];
  class Operations {
    constructor(game) { this.game = game; this.rates = {}; }
    static initialState() { return { oreReserve: 60, gasReserve: 30, shield: 0, pulseReadyAt: 0, pulseAt: -100, lastHit: -100 }; }
    get st() { return this.game.state.operations; }
    factor(room) { return 1 + (room && room.tier || 0) * 0.25; }
    effect(key) { return this.game.expedition ? this.game.expedition.effect(key) : 1; }
    reject(action, reason, data, source) {
      log.warn('order-rejected', { action, reason, ...data, source });
      return { ok: false, reason };
    }
    setReserve(resource, value, source) {
      if (!['ore', 'gas'].includes(resource) || !Number.isInteger(value) || value < 20 || value > 200) return this.reject('reserve', 'reserve must be 20 to 200', { resource, value }, source);
      this.st[resource + 'Reserve'] = value;
      log.info('reserve-set', { resource, value, source });
      return { ok: true };
    }
    setPriority(id, priority, source) {
      const r = this.game.ship.room(id);
      if (!r || !UPGRADES[r.type] || !PRIORITIES.includes(priority)) return this.reject('priority', 'unknown equipment or priority', { id, priority }, source);
      r.priority = priority;
      this.game.economy.updatePower();
      log.info('power-priority-set', { room: id, priority, source });
      return { ok: true };
    }
    upgradeCheck(id) {
      const g = this.game, r = g.ship.room(id);
      if (!r || !UPGRADES[r.type]) return { ok: false, reason: 'this room cannot be refitted' };
      if (r.status !== 'built' || r.breached) return { ok: false, reason: 'needs an intact, built room' };
      if (r.refit) return { ok: false, reason: 'refit already underway' };
      const tier = (r.tier || 0) + 1;
      if (tier > 2) return { ok: false, reason: 'maximum refit level' };
      if (tier === 2 && !g.research.isDone('precision')) return { ok: false, reason: 'research Precision Engineering for Mk III' };
      const cost = { alloy: tier * 8, ore: tier * 12 };
      if (!g.economy.canAfford(cost)) return { ok: false, reason: `needs ${cost.alloy} alloy and ${cost.ore} ore`, cost };
      return { ok: true, tier, cost, time: 25 * tier };
    }
    upgrade(id, source) {
      const c = this.upgradeCheck(id);
      if (!c.ok) return this.reject('refit', c.reason, { room: id }, source);
      this.game.economy.spend(c.cost);
      this.game.ship.room(id).refit = { left: c.time, total: c.time, tier: c.tier };
      log.info('refit-started', { room: id, tier: c.tier, cost: c.cost, source }, SS.log.newOp('refit'));
      return { ok: true };
    }
    foundryStatus(r) {
      const g = this.game;
      if (g.economy.roomPower(r) < 0.3) return 'OFFLINE / LOW POWER';
      if (g.state.stock.alloy >= g.economy.caps().alloy - 0.01) return 'ALLOY STORAGE FULL';
      if (g.state.stock.ore <= this.st.oreReserve + 0.01) return 'HOLDING ORE RESERVE';
      if (g.state.stock.gas <= this.st.gasReserve + 0.01) return 'HOLDING GAS RESERVE';
      return 'REFINING';
    }
    shieldCapacity() {
      const g = this.game;
      return g.ship.rooms.reduce((n, r) => n + (r.type === 'shield' && g.economy.roomPower(r) >= 0.3 ? 60 * this.factor(r) : 0), 0) * this.effect('shield');
    }
    pulseCheck() {
      const g = this.game;
      if (!g.research.isDone('repulsor')) return { ok: false, reason: 'research Repulsor Harmonics' };
      if (!this.shieldCapacity()) return { ok: false, reason: 'needs a powered Shield Emitter' };
      if (this.st.pulseReadyAt > g.state.time) return { ok: false, reason: `recharging: ${Math.ceil(this.st.pulseReadyAt - g.state.time)} s` };
      if (this.st.shield < 20) return { ok: false, reason: 'needs 20 shield charge' };
      if (!g.state.combat.creatures.some((c) => c.state !== 'leave')) return { ok: false, reason: 'no swarm in range' };
      if (!g.economy.canAfford({ gas: 5, lumen: 2 })) return { ok: false, reason: 'needs 5 gas and 2 lumen' };
      return { ok: true };
    }
    pulse(source) {
      const g = this.game, c = this.pulseCheck();
      if (!c.ok) return this.reject('pulse', c.reason, {}, source);
      g.economy.spend({ gas: 5, lumen: 2 });
      this.st.shield -= 20;
      this.st.pulseAt = g.state.time;
      this.st.pulseReadyAt = g.state.time + 45;
      const b = g.ship.bounds(), x = (b.minX + b.maxX + 1) / 2, y = (b.minY + b.maxY + 1) / 2;
      let count = 0;
      for (const m of g.state.combat.creatures) {
        if (m.state === 'leave') continue;
        const a = Math.atan2(m.y - y, m.x - x);
        m.x += Math.cos(a) * 5; m.y += Math.sin(a) * 5; m.z += 60;
        m.state = 'approach'; m.target = null; m.stunnedUntil = g.state.time + 5;
        count++;
      }
      g.feed(`Repulsor pulse scattered ${count} moths. Five seconds to recover.`, 'good');
      log.info('repulsor-fired', { count, source }, SS.log.newOp('pulse'));
      return { ok: true };
    }
    absorb(damage) {
      if (this.st.shield <= 0) return damage;
      const taken = Math.min(damage, this.st.shield);
      this.st.shield -= taken;
      this.st.lastHit = this.game.state.time;
      this.game.state.flags.absorbed = (this.game.state.flags.absorbed || 0) + taken;
      if (this.st.shield <= 0) {
        this.game.feed('Shield depleted. Turrets and hull are taking the pressure.', 'danger');
        log.info('shield-depleted', { absorbed: this.game.state.flags.absorbed });
      }
      return damage - taken;
    }
    update(dt) {
      const g = this.game, s = g.state.stock, cap = g.economy.caps();
      this.rates = { ore: 0, gas: 0, alloy: 0, lumen: 0 };
      let recharge = 0;
      for (const r of g.ship.rooms) {
        const p = g.economy.roomPower(r);
        if (p < 0.3) continue;
        if (r.refit) {
          r.refit.left -= dt * p * (1 + 0.3 * g.crew.staffEff(r));
          if (r.refit.left <= 0) {
            r.tier = r.refit.tier;
            r.refit = null;
            g.feed(`${D.TYPE[r.type].name} refitted to Mk ${r.tier === 1 ? 'II' : 'III'}: +${r.tier * 25}% ${UPGRADES[r.type]}.`, 'good', { room: r.id });
            g.state.flags.refits = (g.state.flags.refits || 0) + 1;
            log.info('refit-completed', { room: r.id, type: r.type, tier: r.tier });
          }
        }
        if (r.type === 'foundry') {
          const amount = Math.max(0, Math.min(0.10 * (1 + g.crew.staffEff(r)) * this.factor(r) * p * dt,
            (s.ore - this.st.oreReserve) / 4, (s.gas - this.st.gasReserve) / 0.5, cap.alloy - s.alloy));
          s.ore -= amount * 4; s.gas -= amount * 0.5; s.alloy += amount;
          this.rates.ore -= amount * 4 / dt; this.rates.gas -= amount * 0.5 / dt; this.rates.alloy += amount / dt;
          g.state.flags.refined = (g.state.flags.refined || 0) + amount;
          const status = this.foundryStatus(r);
          if (r.productionStatus !== status) { r.productionStatus = status; log.info('foundry-state', { room: r.id, status }); }
        }
        if (r.type === 'shield') recharge += 1.2 * this.factor(r) * p;
      }
      this.st.shield = Math.min(this.st.shield, this.shieldCapacity());
      if (g.state.time - this.st.lastHit >= 5) {
        const amount = Math.max(0, Math.min(recharge * dt, this.shieldCapacity() - this.st.shield, s.lumen / 0.015));
        this.st.shield += amount; s.lumen -= amount * 0.015; this.rates.lumen -= amount * 0.015 / dt;
      }
    }
  }
  Operations.UPGRADES = UPGRADES;
  Operations.PRIORITIES = PRIORITIES;
  SS.Operations = Operations;
})();
