/*
 * Combat: signature, threat build-up, swarm waves, moth behavior, turrets and bolts.
 *
 * Positions use ship grid space: x, y in cells and z in vertical world units (deck d's floor is
 * d * DECK_Z). Moths only target rooms with an exposed roof; they cruise above the ship and dive
 * vertically onto the roof, so the renderer can draw high moths last and diving / latched moths
 * with their target room.
 *
 * State (`state.combat`): { threat, waveIndex, incoming: null|{ t, total, budget, dir }, active,
 * creatures: [], bolts: [], nextId, kills }. Visual-only events go to `fx` (not saved).
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const B = D.BAL;
  const { clamp } = SS.util;
  const log = SS.log.child('combat');

  class Combat {
    constructor(game) {
      this.game = game;
      this.signature = 0;
      this.fx = [];
    }

    get st() {
      return this.game.state.combat;
    }

    static initialState() {
      return { threat: 0, waveIndex: 0, incoming: null, active: false, creatures: [], bolts: [], nextId: 1, kills: 0 };
    }

    get alert() {
      return !!this.st.incoming || this.st.creatures.length > 0;
    }

    roofZ(room) {
      return (room.d + room.dz) * D.DECK_Z - D.SLAB_Z;
    }

    shipTopZ() {
      let top = 0;
      for (const r of this.game.ship.rooms) top = Math.max(top, this.roofZ(r));
      return top;
    }

    /* ---------- signature and threat ---------- */

    computeSignature() {
      const g = this.game;
      let s = 6;
      let engines = 0;
      for (const r of g.ship.rooms) {
        if (r.status !== 'built' || r.breached || r.priority === 'off') continue;
        const type = D.TYPE[r.type];
        s += type.power * 0.8 * g.economy.roomPower(r);
        if (r.type === 'reactor') s += 4;
        if (r.type === 'engine') engines++;
        if (r.type === 'turret' && r.firing > 0) s += 1;
      }
      if (g.nebula.moving()) s += engines * 6 * g.nebula.throttleDef().sig;
      s += g.harvest.firing * B.laserSig * (g.harvest.orders.boost ? 1.7 : 1);
      s += g.ship.mass() * 0.08;
      return s * g.nebula.signatureMult() * g.operations.effect('signature');
    }

    static tier(sig) {
      if (sig < 22) return { id: 'dim', name: 'Dim', color: '#6a8aff' };
      if (sig < 38) return { id: 'glowing', name: 'Glowing', color: '#5ef2ff' };
      if (sig < 58) return { id: 'bright', name: 'Bright', color: '#ffd84a' };
      return { id: 'blazing', name: 'Blazing', color: '#ff5a5a' };
    }

    threshold() {
      return B.waveThreshold * (1 + 0.15 * this.st.waveIndex);
    }

    warnTime() {
      const g = this.game;
      let sensors = 0;
      for (const r of g.ship.rooms) {
        if (r.type !== 'sensor' || r.status !== 'built' || r.breached) continue;
        sensors += (1 + 0.3 * Math.min(1, g.crew.staffEff(r))) * g.economy.roomPower(r);
      }
      let t = B.warnBase + B.warnPerSensor * sensors + (g.mods.scanners ? 8 : 0);
      if (g.nebula.inStorm() && !g.mods.capacitors) t *= 0.5;
      return t;
    }

    announce(source) {
      const g = this.game;
      const st = this.st;
      const nest = g.nebula.nestLevel();
      const budget = (4 + 2 * st.waveIndex + this.signature / 12) * (1 + 0.5 * nest);
      const t = this.warnTime();
      st.incoming = { t, total: t, budget, dir: g.rand.next() * Math.PI * 2 };
      st.threat = 0;
      g.feed(`Sensors: a moth swarm is closing in. Contact in ${Math.round(t)} s. Battle stations!`, 'danger');
      log.info('wave-announced', { wave: st.waveIndex + 1, budget: Math.round(budget * 10) / 10, warn: Math.round(t), signature: Math.round(this.signature), source });
    }

    spawnWave() {
      const g = this.game;
      const st = this.st;
      const inc = st.incoming;
      st.incoming = null;
      st.active = true;
      st.waveAge = 0;
      st.waveIndex += 1;
      st.killsAtWave = st.kills;
      st.escapedAtWave = st.escaped || 0;
      const b = g.ship.bounds();
      const cx = (b.minX + b.maxX + 1) / 2;
      const cy = (b.minY + b.maxY + 1) / 2;
      const R = Math.max(b.maxX - b.minX, b.maxY - b.minY) / 2 + 9;
      const top = this.shipTopZ();
      let budget = inc.budget;
      const kinds = [];
      if (st.waveIndex >= 3) {
        const n = Math.floor((budget * 0.3) / D.CREATURES.lantern.cost);
        for (let i = 0; i < n; i++) kinds.push('lantern');
        budget -= n * D.CREATURES.lantern.cost;
      }
      for (let i = 0; i < Math.max(3, Math.round(budget)); i++) kinds.push('moth');
      for (const kind of kinds) {
        const def = D.CREATURES[kind];
        const a = inc.dir + (g.rand.next() - 0.5) * 1.3;
        const r = R + g.rand.next() * 4;
        st.creatures.push({
          id: st.nextId++,
          kind,
          hp: def.hp,
          x: cx + Math.cos(a) * r,
          y: cy + Math.sin(a) * r,
          z: top + 40 + g.rand.next() * 50,
          vx: 0,
          vy: 0,
          vz: 0,
          state: 'approach',
          target: null,
          ax: 0,
          ay: 0,
          az: 0,
          ate: 0,
          phase: g.rand.next() * 10,
          t: g.rand.next() * 1.5,
        });
      }
      g.feed(`Contact! ${kinds.length} moths are swarming the ship.`, 'danger');
      log.info('wave-spawned', { wave: st.waveIndex, creatures: kinds.length, lanterns: kinds.filter((k) => k === 'lantern').length });
    }

    /* ---------- update ---------- */

    update(dt) {
      const g = this.game;
      const st = this.st;
      this.signature = this.computeSignature();
      if (st.incoming) {
        st.incoming.t -= dt;
        if (st.incoming.t <= 0) this.spawnWave();
      } else if (!st.creatures.length && g.state.time > B.graceTime && g.state.time >= (st.recoverUntil || 0)) {
        st.threat += this.signature * B.threatPerSig * dt;
        if (st.threat >= this.threshold()) this.announce('threat');
      }
      this.updateCreatures(dt);
      this.updateTurrets(dt);
      this.updateBolts(dt);
      if (st.active && !st.creatures.length && !st.incoming) {
        st.active = false;
        st.recoverUntil = g.state.time + 60;
        g.state.flags.swarmsSurvived = (g.state.flags.swarmsSurvived || 0) + 1;
        const killed = st.kills - (st.killsAtWave || 0);
        const fled = (st.escaped || 0) - (st.escapedAtWave || 0);
        if (!killed) g.feed('The swarm fed on our hull and drifted away. Build turrets before the next one.', 'warn');
        else if (fled) g.feed(`Swarm broken: ${killed} downed, ${fled} fed and fled. All clear.`, 'good');
        else g.feed(`Swarm repelled: all ${killed} downed. All clear.`, 'good');
        g.feed('Clear skies for 60 seconds. Recover salvage, repair and choose the next field.', 'good');
        g.emit({ type: 'sound', sound: 'clear' });
        log.info('wave-cleared', { wave: st.waveIndex, killed, fled, recoverUntil: st.recoverUntil });
      }
    }

    pickTarget(c) {
      const g = this.game;
      let best = null;
      let bestScore = -Infinity;
      for (const r of g.ship.rooms) {
        if (r.status !== 'built' || r.breached || !g.ship.roofExposed(r)) continue;
        const type = D.TYPE[r.type];
        const light = 1 + type.power + (type.gen ? 3 : 0) + (r.type === 'hydro' ? 3 : 0) + (r.type === 'garden' ? 2 : 0);
        const d = Math.hypot(r.x + r.w / 2 - c.x, r.y + r.h / 2 - c.y);
        const score = light * (0.55 + g.rand.next()) - d * 0.12;
        if (score > bestScore) {
          bestScore = score;
          best = r;
        }
      }
      if (!best) return false;
      const cells = [];
      for (let j = 0; j < best.h; j++) for (let i = 0; i < best.w; i++) if (!g.ship.roomAt(best.x + i, best.y + j, best.d + best.dz)) cells.push([best.x + i, best.y + j]);
      const [ex, ey] = cells[Math.floor(g.rand.next() * cells.length)];
      c.target = best.id;
      c.ax = ex + 0.2 + g.rand.next() * 0.6;
      c.ay = ey + 0.2 + g.rand.next() * 0.6;
      c.az = this.roofZ(best) + 2 + (c.kind === 'lantern' ? 4 : 0);
      c.state = 'approach';
      return true;
    }

    updateCreatures(dt) {
      const g = this.game;
      const st = this.st;
      const top = this.shipTopZ();
      if (st.active) {
        st.waveAge = (st.waveAge || 0) + dt;
        if (st.waveAge > B.waveTimeout) for (const c of st.creatures) c.state = 'leave';
      }
      const b = g.ship.bounds();
      const scx = (b.minX + b.maxX + 1) / 2;
      const scy = (b.minY + b.maxY + 1) / 2;
      const gone = [];
      for (const c of st.creatures) {
        const def = D.CREATURES[c.kind];
        c.phase += dt;
        if (c.state === 'leave') {
          // Sated: spiral up and away, then vanish into the nebula.
          let ox = c.x - scx;
          let oy = c.y - scy;
          const ol = Math.hypot(ox, oy) || 1;
          ox /= ol;
          oy /= ol;
          c.vx += (ox * def.speed - c.vx) * Math.min(1, dt * 2);
          c.vy += (oy * def.speed - c.vy) * Math.min(1, dt * 2);
          c.vz += (def.speed * D.DECK_Z * 0.6 - c.vz) * Math.min(1, dt * 2);
          c.x += c.vx * dt;
          c.y += c.vy * dt;
          c.z += c.vz * dt;
          if (ol > 18 || c.z > top + 220) gone.push(c);
          continue;
        }
        if (c.stunnedUntil > g.state.time) continue;
        let room = c.target ? g.ship.room(c.target) : null;
        if (!room || room.breached || room.status !== 'built' || !g.ship.roofExposed(room)) {
          if (c.state === 'latched') c.state = 'approach';
          room = null;
          if (!this.pickTarget(c)) {
            c.state = 'circle';
          } else room = g.ship.room(c.target);
        }
        if (c.state === 'latched' && room) {
          room.hp -= g.operations.absorb(def.dps * dt);
          c.ate += def.dps * dt;
          if (c.ate >= def.appetite) {
            c.state = 'leave';
            c.target = null;
          }
          c.x = c.ax + Math.sin(c.phase * 7) * 0.02;
          c.y = c.ay + Math.cos(c.phase * 5) * 0.02;
          c.z = c.az + Math.abs(Math.sin(c.phase * 9)) * 1.5;
          if (room.hp <= 0) {
            room.hp = 0;
            g.ship.setBreached(room, true);
            this.fx.push({ type: 'breach', room: room.id });
            g.feed(`Hull breach in ${D.TYPE[room.type].name}! Engineers to repair.`, 'danger', { room: room.id });
          }
          continue;
        }
        let tx;
        let ty;
        let tz;
        if (c.state === 'circle' || !room) {
          const b = g.ship.bounds();
          const cx = (b.minX + b.maxX + 1) / 2;
          const cy = (b.minY + b.maxY + 1) / 2;
          tx = cx + Math.cos(c.phase * 0.4 + c.id) * 6;
          ty = cy + Math.sin(c.phase * 0.4 + c.id) * 6;
          tz = top + 40;
        } else {
          const above = Math.hypot(c.ax - c.x, c.ay - c.y);
          tx = c.ax;
          ty = c.ay;
          // Cruise above the ship until over the target, then dive vertically.
          tz = above > 0.45 ? Math.max(top + 24, c.az) : c.az;
          if (above > 0.45 && c.z < top + 16) {
            tx = c.x;
            ty = c.y;
          }
        }
        const dx = tx - c.x;
        const dy = ty - c.y;
        const dzc = (tz - c.z) / D.DECK_Z;
        const dist = Math.hypot(dx, dy, dzc);
        const sp = def.speed;
        const wob = Math.sin(c.phase * 6 + c.id) * 0.35;
        let vx = 0;
        let vy = 0;
        let vz = 0;
        if (dist > 1e-4) {
          vx = (dx / dist) * sp - (dy / Math.max(dist, 1e-3)) * wob * 0.6;
          vy = (dy / dist) * sp + (dx / Math.max(dist, 1e-3)) * wob * 0.6;
          vz = (dzc / dist) * sp * D.DECK_Z;
        }
        const k = Math.min(1, dt * 4);
        c.vx += (vx - c.vx) * k;
        c.vy += (vy - c.vy) * k;
        c.vz += (vz - c.vz) * k;
        c.x += c.vx * dt;
        c.y += c.vy * dt;
        c.z += c.vz * dt;
        if (room && c.state === 'approach' && Math.hypot(c.ax - c.x, c.ay - c.y) < 0.12 && Math.abs(c.az - c.z) < 3) {
          c.state = 'latched';
          c.x = c.ax;
          c.y = c.ay;
          c.z = c.az;
        }
      }
      if (gone.length) {
        st.creatures = st.creatures.filter((c) => !gone.includes(c));
        st.escaped = (st.escaped || 0) + gone.length;
      }
    }

    turretHead(room) {
      return { x: room.x + 0.5, y: room.y + 0.5, z: this.roofZ(room) + 9 };
    }

    turretStats(room) {
      const g = this.game;
      const e = g.crew.staffEff(room);
      let s;
      if (e > 0) s = { interval: B.turretManned.interval / (0.6 + 0.4 * Math.min(e, 1.3)), hit: Math.min(0.95, B.turretManned.hit * (0.85 + 0.15 * e)), manned: true };
      else if (g.mods.targeting) s = Object.assign({ manned: false }, B.turretTargeting);
      else s = Object.assign({ manned: false }, B.turretAuto);
      if (g.nebula.inStorm() && !g.mods.capacitors) s.hit *= 0.5;
      s.interval /= g.operations.factor(room);
      return s;
    }

    updateTurrets(dt) {
      const g = this.game;
      const st = this.st;
      for (const r of g.ship.rooms) {
        if (r.type !== 'turret') continue;
        r.firing = Math.max(0, (r.firing || 0) - dt);
        r.cool = Math.max(0, (r.cool || 0) - dt);
        if (r.status !== 'built' || r.breached || g.economy.roomPower(r) < 0.3) continue;
        const h = this.turretHead(r);
        let best = null;
        let bestD = B.turretRange;
        for (const c of st.creatures) {
          const d = Math.hypot(c.x - h.x, c.y - h.y, (c.z - h.z) / D.DECK_Z);
          if (d < bestD) {
            bestD = d;
            best = c;
          }
        }
        if (!best) continue;
        const want = Math.atan2(best.y - h.y, best.x - h.x);
        let da = want - (r.aim || 0);
        while (da > Math.PI) da -= Math.PI * 2;
        while (da < -Math.PI) da += Math.PI * 2;
        r.aim = (r.aim || 0) + clamp(da, -dt * 7, dt * 7);
        if (r.cool > 0 || Math.abs(da) > 0.5) continue;
        const s = this.turretStats(r);
        r.cool = s.interval;
        r.firing = 0.4;
        const T = bestD / B.boltSpeed;
        st.bolts.push({ id: st.nextId++, room: r.id, x0: h.x, y0: h.y, z0: h.z, target: best.id, tx: best.x, ty: best.y, tz: best.z, t: 0, T, hit: g.rand.next() < s.hit });
        this.fx.push({ type: 'muzzle', room: r.id });
      }
    }

    updateBolts(dt) {
      const g = this.game;
      const st = this.st;
      const keep = [];
      for (const b of st.bolts) {
        b.t += dt;
        const c = st.creatures.find((x) => x.id === b.target);
        if (c) {
          b.tx = c.x;
          b.ty = c.y;
          b.tz = c.z;
        }
        if (b.t < b.T) {
          keep.push(b);
          continue;
        }
        if (c && b.hit) {
          this.damageCreature(c, B.turretDamage * g.operations.effect('weapons'), b.room, 'turret');
        } else {
          this.fx.push({ type: 'miss', x: b.tx + (g.rand.next() - 0.5) * 0.5, y: b.ty + (g.rand.next() - 0.5) * 0.5, z: b.tz });
        }
      }
      st.bolts = keep;
    }

    damageCreature(c, amount, roomId, source) {
      if (!this.st.creatures.includes(c) || amount <= 0) return;
      c.hp -= amount;
      if (source === 'turret') this.fx.push({ type: 'hit', x: c.x, y: c.y, z: c.z });
      if (c.hp > 0) return;
      const g = this.game, st = this.st;
      st.creatures = st.creatures.filter((x) => x !== c);
      st.kills++;
      const room = g.ship.room(roomId);
      if (room) room.kills = (room.kills || 0) + 1;
      this.fx.push({ type: 'death', x: c.x, y: c.y, z: c.z, kind: c.kind });
      const [x, y] = SS.World.toWorld(c.x, c.y, g.nebula.pose());
      g.harvest.cargo('ore', c.kind === 'lantern' ? 8 : 4, x, y, c.z, 'salvage');
      g.harvest.cargo('lumen', c.kind === 'lantern' ? 2 : 0.5, x, y, c.z, 'salvage');
      g.emit({ type: 'sound', sound: 'kill' });
      log.debug('creature-downed', { creature: c.id, kind: c.kind, room: roomId, source });
    }

    drainFx() {
      const out = this.fx;
      this.fx = [];
      return out;
    }
  }

  SS.Combat = Combat;
})();
