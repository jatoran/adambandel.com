/*
 * Economy: power grid, room production and storage caps (mining is in Harvest).
 *
 * Power is a flow, not a stock: generation (bridge cells, reactors burning gas, ion storms with
 * capacitors) is compared with demand (every working room, turrets while firing). When demand
 * exceeds generation, essential loads receive power first, then normal loads share the remainder.
 * Production rooms scale with crew working their slots (see CrewSys.staffEff).
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const B = D.BAL;
  const log = SS.log.child('economy');

  class Economy {
    constructor(game) {
      this.game = game;
      this.powerGen = 0;
      this.powerUse = 0;
      this.powerRatio = 1;
      this.rates = {};
      this.lastWarn = {};
      this.power = new Map();
    }

    caps() {
      const cargo = this.game.ship.count('cargo', { working: true });
      const cap = B.baseStorage + cargo * D.TYPE.cargo.storage;
      return Object.fromEntries(D.RES.map((k) => [k, cap]));
    }

    roomPower(room) {
      if (!room || room.status !== 'built' || room.breached || room.priority === 'off') return 0;
      return this.power.has(room.id) ? this.power.get(room.id) : this.powerRatio;
    }

    /* Recompute allocation without advancing production; dt=0 is safe for paused orders. */
    updatePower(dt = 0, rates = {}) {
      const g = this.game, ship = g.ship, crew = g.crew, stock = g.state.stock, mods = g.mods;
      // Power.
      let gen = 0;
      let use = 0;
      let reactorGen = 0;
      let nReactors = 0;
      const demands = [[], []];
      this.power.clear();
      for (const r of ship.rooms) {
        if (r.status !== 'built' || r.breached || r.priority === 'off') continue;
        const type = D.TYPE[r.type];
        const draw = type.power + (r.type === 'turret' && r.firing > 0 ? B.turretFirePower : 0);
        use += draw;
        // Life support and circulation always share the essential tier.
        const essential = r.priority === 'essential' || ['bridge', 'quarters', 'lift', 'medbay', 'hydro'].includes(r.type);
        demands[essential ? 0 : 1].push({ room: r, draw });
        if (r.type === 'reactor') { reactorGen += type.gen * (1 + 0.25 * crew.staffEff(r)) * g.operations.factor(r); nReactors++; }
        else gen += type.gen;
      }
      const storm = g.nebula.stormLevel();
      if (storm > 0.5 && mods.capacitors) gen += B.stormPower;
      // Reactors only burn as much gas as the load needs.
      const need = Math.max(0, use - gen);
      const reactorShare = reactorGen > 0 ? Math.min(1, need / reactorGen) : 0;
      const gasNeed = nReactors * B.reactorGas * Math.max(0.15, reactorShare) * dt;
      if (reactorGen > 0) {
        if (stock.gas > 0 && stock.gas >= gasNeed) {
          stock.gas -= gasNeed;
          rates.gas = (rates.gas || 0) - gasNeed / Math.max(dt, 1e-6);
          gen += reactorGen;
        } else {
          this.warn('no-gas', 'Reactors are out of gas. Power is failing.');
        }
      }
      this.powerGen = gen;
      this.powerUse = use;
      const ratio = use > 0 ? Math.min(1, gen / use) : 1;
      if ((ratio < 1) !== (this.powerRatio < 1)) log.info(ratio < 1 ? 'brownout-start' : 'brownout-end', { gen: Math.round(gen), use: Math.round(use), gas: Math.round(stock.gas) });
      this.powerRatio = ratio;
      let remaining = gen;
      for (const group of demands) {
        const wanted = group.reduce((n, d) => n + d.draw, 0);
        const fraction = wanted > 0 ? Math.min(1, remaining / wanted) : 1;
        for (const d of group) this.power.set(d.room.id, d.draw > 0 ? fraction : 1);
        remaining = Math.max(0, remaining - wanted * fraction);
      }
      if (this.powerRatio < 0.7) this.warn('brownout', 'Brownout: power demand exceeds generation. Rooms are slowing down.');

    }

    update(dt) {
      const g = this.game;
      const ship = g.ship;
      const crew = g.crew;
      const stock = g.state.stock;
      const mods = g.mods;
      const rates = { ore: 0, ice: 0, gas: 0, lumen: 0, food: 0, alloy: 0, rp: 0 };

      this.updatePower(dt, rates);

      // Production.
      for (const r of ship.rooms) {
        if (r.status !== 'built' || r.breached) continue;
        const P = this.roomPower(r) * g.operations.factor(r);
        switch (r.type) {
          case 'hydro': {
            const e = crew.staffEff(r);
            let food = B.hydroRate * (1 + 1.5 * e) * P * mods.hydro * dt;
            const icePerFood = B.hydroIcePerFood * g.operations.effect('water');
            const ice = food * icePerFood;
            if (stock.ice < ice) {
              food = (stock.ice / icePerFood) * 0.999;
              if (food <= 0) this.warn('no-ice', 'Hydroponics has no ice to grow food.');
            }
            food = Math.min(food, Math.max(0, this.caps().food - stock.food));
            stock.ice -= food * icePerFood;
            stock.food += food;
            rates.food += food / dt;
            rates.ice -= (food * icePerFood) / dt;
            break;
          }
          case 'lab': {
            const e = crew.staffEff(r);
            if (e <= 0 || !g.research.current()) break;
            let rp = B.labRate * e * P * g.operations.effect('research') * dt;
            const lumen = rp * B.lumenPerRp;
            if (stock.lumen < lumen) {
              rp = (stock.lumen / B.lumenPerRp) * 0.999;
              if (rp <= 0) this.warn('no-lumen', 'Research stalled: no lumen.');
            }
            stock.lumen -= rp * B.lumenPerRp;
            rates.lumen -= (rp * B.lumenPerRp) / dt;
            rates.rp += rp / dt;
            g.research.add(rp);
            break;
          }
          default:
            break;
        }
      }

      // Caps.
      const caps = this.caps();
      for (const k of D.RES) {
        if (stock[k] > caps[k]) stock[k] = caps[k];
        if (stock[k] < 0) stock[k] = 0;
      }
      this.rates = rates;
    }

    /* Adds cargo respecting caps; returns the amount that did not fit. */
    deposit(res, amount) {
      const stock = this.game.state.stock;
      const cap = this.caps()[res];
      const fit = Math.max(0, Math.min(amount, cap - stock[res]));
      stock[res] += fit;
      return amount - fit;
    }

    canAfford(cost) {
      const stock = this.game.state.stock;
      for (const [k, v] of Object.entries(cost || {})) if ((stock[k] || 0) < v) return false;
      return true;
    }

    spend(cost) {
      const stock = this.game.state.stock;
      for (const [k, v] of Object.entries(cost || {})) stock[k] -= v;
    }

    refund(cost, k) {
      const stock = this.game.state.stock;
      for (const [r, v] of Object.entries(cost || {})) stock[r] += v * k;
    }

    /* Rate-limited player-facing warning (once per 45 s per kind). */
    warn(kind, msg) {
      const t = this.game.state.time;
      if (this.lastWarn[kind] !== undefined && t - this.lastWarn[kind] < 45) return;
      this.lastWarn[kind] = t;
      this.game.feed(msg, 'warn');
    }
  }

  SS.Economy = Economy;
})();
