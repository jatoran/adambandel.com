/*
 * Outposts: Outpost Pod rooms are built aboard like any room, then launched at a lode: the room
 * detaches (its mass leaves with it), flies out, lands and unfolds into an outpost that mines on
 * its own. A second pod on the same lode raises the outpost's level. Freighters from the docking
 * bays haul outpost stock home to the moving ship.
 *
 * State (in `state.nebula`):
 *   pods:       [{ id, lodeId, phase: lift | fly | deploy, x, y, z, sx, sy, sz, t, T }]
 *   outposts:   [{ id, lodeId, res, level, stock, builtAt }]
 *   freighters: [{ id, dockId, state, x, y, outpostId, res, amount, t, since }]
 *     states: docked -> launch (dock animation) -> out -> load -> back (to the dock's lane mouth)
 *             -> approach (dock animation) -> unload -> docked
 *
 * Invariants: one freighter per built dock; an outpost's level plus pods flying to it never exceeds
 * BAL.maxOutpostLevel; launching removes the pod room through Ship.remove, so a pod that holds
 * other rooms to the bridge cannot launch.
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const B = D.BAL;
  const World = SS.World;
  const { moveToward } = SS.Nebula;
  const log = SS.log.child('outposts');

  class Outposts {
    constructor(game) {
      this.game = game;
    }

    get st() {
      return this.game.state.nebula;
    }

    /* ---------- lookups ---------- */

    outpostAt(lodeId) {
      return this.st.outposts.find((o) => o.lodeId === lodeId) || null;
    }

    byId(id) {
      return this.st.outposts.find((o) => o.id === id) || null;
    }

    podsTo(lodeId) {
      return this.st.pods.filter((p) => p.lodeId === lodeId).length;
    }

    lode(id) {
      const b = this.game.world.body(id);
      return b && b.kind === 'lode' ? b : null;
    }

    rate(o) {
      const L = this.lode(o.lodeId);
      if (!L) return 0;
      return L.rate * B.outpostLevels[o.level] * (this.game.mods.drills ? B.drillsYield : 1) * (o.specialization === 'extractor' ? 1.5 : 1);
    }

    cap(o) {
      return B.outpostCap * o.level * (o.specialization === 'depot' ? 3 : 1);
    }

    specialize(id, kind, source) {
      const g = this.game, o = this.byId(id);
      let reason = !o ? 'unknown outpost' : o.specialization ? 'specialization is permanent' : !['extractor', 'depot'].includes(kind) ? 'unknown specialization' : null;
      const cost = { alloy: 12, ore: 30 };
      if (!reason && !g.economy.canAfford(cost)) reason = 'needs 12 alloy and 30 ore';
      if (!reason && !g.ship.rooms.some((r) => r.type === 'dock' && g.economy.roomPower(r) >= 0.3)) reason = 'needs a working Docking Bay';
      if (reason) { log.warn('specialization-rejected', { id, kind, reason, source }); return { ok: false, reason }; }
      g.economy.spend(cost);
      o.specialization = kind;
      g.feed(`Outpost configured as ${kind === 'extractor' ? 'a deep extractor (+50% yield)' : 'a supply depot (triple storage)'}.`, 'good');
      log.info('outpost-specialized', { id, kind, cost, source });
      return { ok: true };
    }

    setPriority(id, priority, source) {
      const o = this.byId(id);
      if (!o || !['normal', 'high', 'hold'].includes(priority)) { log.warn('priority-rejected', { id, priority, source }); return { ok: false, reason: 'unknown outpost or priority' }; }
      o.priority = priority;
      log.info('freight-priority-set', { id, priority, source });
      return { ok: true };
    }

    /* Ready pod rooms aboard (built, intact). */
    readyPods() {
      return this.game.ship.rooms.filter((r) => r.type === 'pod' && r.status === 'built' && !r.breached);
    }

    /* Discovered lodes, nearest first, with distance and whether a pod can reach them now. */
    lodesNear() {
      const g = this.game;
      const [sx, sy] = g.nebula.shipPos();
      const out = [];
      for (const L of g.world.lodes) {
        if (!g.state.nebula.fields[L.fid].discovered) continue;
        const d = Math.hypot(L.x - sx, L.y - sy);
        out.push({ lode: L, dist: d, inRange: d <= B.podRange, outpost: this.outpostAt(L.id) });
      }
      return out.sort((a, b) => a.dist - b.dist);
    }

    /* ---------- launching ---------- */

    canLaunch(roomId, lodeId) {
      const g = this.game;
      const room = g.ship.room(roomId);
      if (!room || room.type !== 'pod') return { ok: false, reason: 'not an outpost pod' };
      if (room.status !== 'built') return { ok: false, reason: 'the pod is still being built' };
      if (room.breached) return { ok: false, reason: 'the pod is breached - repair it first' };
      const L = this.lode(lodeId);
      if (!L) return { ok: false, reason: 'pods land only on lodes' };
      if (!g.state.nebula.fields[L.fid].discovered) return { ok: false, reason: 'not yet discovered' };
      const [sx, sy] = g.nebula.shipPos();
      const d = Math.hypot(L.x - sx, L.y - sy);
      if (d > B.podRange) return { ok: false, reason: `out of pod range: fly within ${B.podRange} cells (${Math.round(d)} now)` };
      const o = this.outpostAt(lodeId);
      const level = (o ? o.level : 0) + this.podsTo(lodeId);
      if (level >= B.maxOutpostLevel) return { ok: false, reason: 'this outpost is fully upgraded' };
      const rm = g.ship.canRemove(room);
      if (!rm.ok) return { ok: false, reason: 'the pod holds other rooms to the ship' };
      return { ok: true, dist: d, upgrade: level > 0 };
    }

    launch(roomId, lodeId, source) {
      const op = SS.log.newOp('pod');
      const chk = this.canLaunch(roomId, lodeId);
      if (!chk.ok) {
        log.warn('launch-rejected', { room: roomId, lode: lodeId, reason: chk.reason, source }, op);
        return chk;
      }
      const g = this.game;
      const room = g.ship.room(roomId);
      const L = this.lode(lodeId);
      const pose = g.nebula.pose();
      const [wx, wy] = World.toWorld(room.x + 0.5, room.y + 0.5, pose);
      const sz = (room.d + room.dz) * D.DECK_Z - D.SLAB_Z;
      const r = g.ship.remove(room, op);
      if (!r.ok) return r;
      g.crew.rebuildClaims();
      g.emit({ type: 'ship' });
      const pod = { id: this.st.nextId++, lodeId, phase: 'lift', x: wx, y: wy, z: sz, sx: wx, sy: wy, sz, t: 0, T: B.podLift };
      this.st.pods.push(pod);
      const f = D.FIELD[L.fid];
      const what = chk.upgrade ? 'to upgrade the outpost on' : 'bound for';
      g.feed(`Outpost pod away, ${what} the ${D.RES_INFO[L.res].name.toLowerCase()} lode in ${f.name}.`, 'nav', { field: f.id });
      log.info('pod-launched', { pod: pod.id, room: roomId, lode: lodeId, dist: Math.round(chk.dist), upgrade: chk.upgrade, source }, op);
      return { ok: true, pod };
    }

    updatePods(dt) {
      const keep = [];
      for (const p of this.st.pods) {
        const L = this.lode(p.lodeId);
        if (!L) continue;
        p.t += dt;
        if (p.phase === 'lift') {
          // Straight up off the roof, clear of the hull.
          const k = Math.min(1, p.t / p.T);
          p.z = p.sz + 50 * k * k;
          if (k >= 1) {
            p.phase = 'fly';
            p.t = 0;
            p.sz = p.z;
            p.T = Math.max(1, Math.hypot(L.x - p.sx, L.y - p.sy) / B.podSpeed);
          }
        } else if (p.phase === 'fly') {
          const k = Math.min(1, p.t / p.T);
          const e = k * k * (3 - 2 * k);
          p.x = p.sx + (L.x - p.sx) * e;
          p.y = p.sy + (L.y - p.sy) * e;
          // Arc high, then settle onto the lode's top.
          p.z = p.sz + (World.topZ(L) - p.sz) * e + Math.sin(k * Math.PI) * 60;
          if (k >= 1) {
            p.phase = 'deploy';
            p.t = 0;
            p.T = B.deployTime;
          }
        } else if (p.t >= p.T) {
          this.landPod(L);
          continue;
        }
        keep.push(p);
      }
      this.st.pods = keep;
    }

    landPod(L) {
      const g = this.game;
      const f = D.FIELD[L.fid];
      let o = this.outpostAt(L.id);
      if (o) {
        o.level = Math.min(B.maxOutpostLevel, o.level + 1);
        g.feed(`The outpost on the ${D.RES_INFO[L.res].name.toLowerCase()} lode in ${f.name} grew to level ${o.level}.`, 'good', { field: f.id });
        log.info('outpost-upgraded', { id: o.id, lode: L.id, level: o.level });
      } else {
        o = { id: this.st.nextId++, lodeId: L.id, res: L.res, level: 1, stock: 0, builtAt: g.state.time };
        this.st.outposts.push(o);
        g.state.flags.outposts = (g.state.flags.outposts || 0) + 1;
        const haul = g.ship.count('dock', { built: true }) ? 'Freighters will haul its stock home.' : 'Build a Docking Bay so a freighter can haul its stock home.';
        g.feed(`Outpost unfolded on the ${D.RES_INFO[L.res].name.toLowerCase()} lode in ${f.name}. ${haul}`, 'good', { field: f.id });
        log.info('outpost-founded', { id: o.id, lode: L.id, res: L.res });
      }
    }

    abandon(id, source) {
      const o = this.byId(id);
      if (!o) return { ok: false, reason: 'unknown outpost' };
      if (this.st.freighters.some((f) => f.outpostId === id && (f.state === 'out' || f.state === 'load'))) return { ok: false, reason: 'a freighter is on its way there' };
      this.st.outposts = this.st.outposts.filter((x) => x !== o);
      const L = this.lode(o.lodeId);
      this.game.feed(`Outpost on the ${L ? D.FIELD[L.fid].name : 'lost'} lode abandoned.`, 'warn');
      log.info('outpost-abandoned', { id, source });
      return { ok: true };
    }

    updateOutposts(dt) {
      for (const o of this.st.outposts) o.stock = Math.min(this.cap(o), o.stock + this.rate(o) * dt);
    }

    /* ---------- freighters ---------- */

    syncFreighters() {
      const g = this.game;
      const docks = g.ship.rooms.filter((r) => r.type === 'dock' && r.status === 'built');
      const ids = new Set(docks.map((r) => r.id));
      for (const f of this.st.freighters.slice()) {
        if (ids.has(f.dockId)) continue;
        // Dock gone: a freighter re-homes to a free dock, or is lost with its cargo.
        const other = docks.find((r) => !this.st.freighters.some((x) => x.dockId === r.id));
        if (other) f.dockId = other.id;
        else {
          this.st.freighters = this.st.freighters.filter((x) => x !== f);
          log.warn('freighter-lost', { id: f.id, cargo: Math.round(f.amount || 0) });
        }
      }
      const [sx, sy] = g.nebula.shipPos();
      for (const r of docks) {
        if (this.st.freighters.some((f) => f.dockId === r.id)) continue;
        this.st.freighters.push({ id: this.st.nextId++, dockId: r.id, state: 'docked', x: sx, y: sy, outpostId: null, res: null, amount: 0, t: 2, since: 0 });
        log.info('freighter-commissioned', { dock: r.id });
      }
    }

    /* World position of a dock's lane mouth, where freighters leave and join the dock animation. */
    laneMouth(dock) {
      return World.toWorld(dock.x + 1.25 + B.laneMouth, dock.y + 0.5, this.game.nebula.pose());
    }

    speedOf(f, dx, dy) {
      const g = this.game;
      return B.freighterSpeed * (g.mods.tethers ? 1.2 : 1) * g.world.currentBoost(f.x, f.y, dx, dy) * g.operations.effect('freight');
    }

    pickOutpost(f) {
      const [sx, sy] = this.game.nebula.shipPos();
      let best = null;
      let bestScore = 0;
      const cap = this.game.economy.caps(), stock = this.game.state.stock;
      for (const o of this.st.outposts) {
        if (o.stock < 10 || o.priority === 'hold') continue;
        const inTransit = this.st.freighters.reduce((n, other) => n + (other.res === o.res ? other.amount : 0), 0);
        const space = Math.max(0, cap[o.res] - stock[o.res] - inTransit);
        if (space < 10) continue;
        const L = this.lode(o.lodeId);
        if (!L) continue;
        const d = Math.hypot(L.x - sx, L.y - sy);
        const taken = this.st.freighters.some((x) => x !== f && x.outpostId === o.id && x.state !== 'docked');
        const score = (Math.min(o.stock, space) - (taken ? 40 : 0)) / (d + 60) * (o.priority === 'high' ? 3 : 1);
        if (score > bestScore) {
          bestScore = score;
          best = o;
        }
      }
      return best;
    }

    fly(f, x, y, dt) {
      const dx = x - f.x;
      const dy = y - f.y;
      const d = Math.hypot(dx, dy) || 1;
      return moveToward(f, x, y, this.speedOf(f, dx / d, dy / d) * dt);
    }

    updateFreighters(dt) {
      const g = this.game;
      const cap = B.freighterCap * (g.mods.tethers ? 1.5 : 1);
      for (const f of this.st.freighters) {
        f.since += dt;
        const dock = g.ship.room(f.dockId);
        const o = f.outpostId ? this.byId(f.outpostId) : null;
        const L = o ? this.lode(o.lodeId) : null;
        switch (f.state) {
          case 'docked': {
            [f.x, f.y] = g.nebula.shipPos();
            f.t -= dt;
            if (f.t > 0 || !dock || g.economy.roomPower(dock) < 0.3) break;
            const target = this.pickOutpost(f);
            if (target) {
              f.outpostId = target.id;
              f.state = 'launch';
              f.since = 0;
              log.debug('freighter-launch', { id: f.id, outpost: target.id });
            }
            break;
          }
          case 'launch':
            [f.x, f.y] = dock ? this.laneMouth(dock) : g.nebula.shipPos();
            if (f.since >= B.freighterLaunch) {
              f.state = 'out';
              f.since = 0;
            }
            break;
          case 'out':
            if (!L) {
              f.state = 'back';
              f.since = 0;
              break;
            }
            if (this.fly(f, L.x, L.y, dt)) {
              f.state = 'load';
              f.t = B.freighterLoadTime;
              f.since = 0;
            }
            break;
          case 'load':
            f.t -= dt;
            if (f.t > 0) break;
            if (o) {
              f.res = o.res;
              f.amount = Math.min(o.stock, cap);
              o.stock -= f.amount;
            }
            f.state = 'back';
            f.since = 0;
            break;
          case 'back': {
            const [mx, my] = dock ? this.laneMouth(dock) : g.nebula.shipPos();
            if (this.fly(f, mx, my, dt)) {
              f.state = 'approach';
              f.since = 0;
            }
            break;
          }
          case 'approach':
            [f.x, f.y] = dock ? this.laneMouth(dock) : g.nebula.shipPos();
            if (f.since >= B.freighterApproach) {
              f.state = 'unload';
              f.t = B.freighterLoadTime;
              f.since = 0;
            }
            break;
          case 'unload': {
            [f.x, f.y] = g.nebula.shipPos();
            f.t -= dt;
            if (f.t > 0) break;
            if (f.amount > 0 && f.res) {
              const lost = g.economy.deposit(f.res, f.amount);
              g.state.flags.delivered = (g.state.flags.delivered || 0) + (f.amount - lost);
              if (lost > 1) g.economy.warn('hold-full-' + f.res, `Storage full: ${Math.round(lost)} ${f.res} lost. Build cargo holds.`);
              log.debug('freighter-unload', { id: f.id, res: f.res, amount: Math.round(f.amount), lost: Math.round(lost) });
            }
            f.amount = 0;
            f.res = null;
            f.state = 'docked';
            f.outpostId = null;
            f.t = 2;
            f.since = 0;
            break;
          }
          default:
            f.state = 'docked';
        }
      }
    }

    /* Dock-pad animation state for a freighter: { mode: pad | launch | away | approach, k }. */
    padState(f) {
      if (!f) return { mode: 'away', k: 0 };
      if (f.state === 'docked' || f.state === 'unload') return { mode: 'pad', k: 0 };
      if (f.state === 'launch') return { mode: 'launch', k: Math.min(1, f.since / B.freighterLaunch) };
      if (f.state === 'approach') return { mode: 'approach', k: Math.min(1, f.since / B.freighterApproach) };
      return { mode: 'away', k: 0 };
    }

    update(dt) {
      this.syncFreighters();
      this.updatePods(dt);
      this.updateOutposts(dt);
      this.updateFreighters(dt);
    }
  }

  SS.Outposts = Outposts;
})();
