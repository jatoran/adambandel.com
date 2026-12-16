/*
 * Nebula: the ship in the open region. The helm flies the ship continuously through one world
 * (world units are ship cells), sensors discover fields, the phenomena around the ship (ion storm,
 * the Hush, the moth nest, the Crimson Threshold) act on it, and dock shuttles salvage wrecks.
 * Mining (Harvest) and outposts (Outposts) are separate subsystems that share `state.nebula`.
 *
 * State (`state.nebula`):
 *   ship:      { x, y, heading, v, prospect, course: null | { x, y, fieldId, bodyId, label, prospect } }
 *   throttle:  'slow' | 'cruise' | 'burn'
 *   fields:    { [id]: { discovered, visited } }
 *   mined:     { [bodyId]: { left, t } }                      (Harvest)
 *   outposts, pods, freighters                                (Outposts)
 *   salvage:   null | { wreckId, phase: out | work | back, x, y, t, aborted }
 *   salvaged:  { [wreckId]: true }
 *   nextId, bgOffset: [x, y]
 *
 * Helm: the bow turns toward the course at BAL.turnRate, speed eases toward the throttle's speed
 * (slower while the bow swings, braking near the destination), gas currents push the ship along
 * them, and engines burn gas per cell flown. With empty tanks only the bridge thrusters push, so
 * the ship is never stranded. The ship cannot leave the region bounds, and without Radiation
 * Shielding it halts at the edge of the Crimson Threshold.
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const B = D.BAL;
  const { clamp } = SS.util;
  const World = SS.World;
  const log = SS.log.child('nebula');

  const wrapAngle = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  class Nebula {
    constructor(game) {
      this.game = game;
      this.discoverTimer = 0;
      this.fieldTimer = 0;
      this.thrustCache = null;
    }

    get st() {
      return this.game.state.nebula;
    }

    get world() {
      return this.game.world;
    }

    static initialState() {
      const start = D.REGION.fields.find((f) => f.start);
      const fields = {};
      for (const f of D.REGION.fields) fields[f.id] = { discovered: !!f.start, visited: !!f.start };
      return {
        ship: { x: start.x, y: start.y, heading: 0, v: 0, prospect: false, course: null },
        throttle: 'cruise',
        fields,
        mined: {},
        outposts: [],
        pods: [],
        freighters: [],
        salvage: null,
        salvaged: {},
        nextId: 1,
        bgOffset: [0, 0],
      };
    }

    /* ---------- pose and state queries ---------- */

    pose() {
      const sh = this.st.ship;
      return { x: sh.x, y: sh.y, heading: sh.heading };
    }

    shipPos() {
      return [this.st.ship.x, this.st.ship.y];
    }

    heading() {
      return this.st.ship.heading;
    }

    speed() {
      return this.st.ship.v;
    }

    moving() {
      return this.st.ship.v > 0.15;
    }

    course() {
      return this.st.ship.course;
    }

    /* The field the ship is inside, or null in open space. */
    hereField() {
      return this.world.fieldAt(this.st.ship.x, this.st.ship.y);
    }

    whereName() {
      const f = this.hereField();
      return f ? f.name : null;
    }

    fieldState(id) {
      return this.st.fields[id];
    }

    /* ---------- helm ---------- */

    throttleDef() {
      return B.throttle[this.st.throttle] || B.throttle.cruise;
    }

    /* Thrust from the bridge thrusters (no fuel) and from engines (only above the reactors' gas reserve). */
    thrust() {
      const g = this.game;
      let bridge = 0;
      let engines = 0;
      for (const r of g.ship.rooms) {
        if (r.status !== 'built' || r.breached) continue;
        const type = D.TYPE[r.type];
        if (!type.thrust) continue;
        if (r.type === 'engine' && r.priority !== 'off') engines += type.thrust * (1 + 0.3 * g.crew.staffEff(r)) * (g.economy.roomPower(r) * 0.5 + 0.5) * g.operations.factor(r);
        else bridge += type.thrust;
      }
      const gas = g.state.stock.gas > B.gasReserve;
      return { total: bridge + (gas ? engines : 0), engines: gas ? engines : 0, dry: !gas && engines > 0 };
    }

    pilotFactor() {
      const g = this.game;
      const bridge = g.ship.rooms.find((r) => r.type === 'bridge');
      const e = bridge ? g.crew.staffEff(bridge) : 0;
      return e > 0 ? 0.8 + 0.25 * Math.min(e, 1.4) : B.unstaffedBridge;
    }

    /* Top speed in cells per second at the current throttle (before currents). */
    maxSpeed(th) {
      const g = this.game;
      const t = th || this.thrust();
      const mass = Math.max(1, g.ship.mass());
      const ratio = clamp(t.total / (mass * 0.2), 0.25, 2.2);
      return B.shipBaseSpeed * ratio * this.pilotFactor() * this.throttleDef().speed;
    }

    /* Gas burned per cell flown at the current throttle (0 without working engines). */
    fuelPerCell(th) {
      const t = th || this.thrust();
      if (t.engines <= 0) return 0;
      const share = t.engines / Math.max(1e-6, t.total);
      return B.fuelPerCell * this.game.ship.mass() * this.throttleDef().fuel * share * this.game.operations.effect('fuel');
    }

    courseInfo(x, y) {
      const sh = this.st.ship;
      const dist = Math.hypot(x - sh.x, y - sh.y);
      const th = this.thrust();
      const v = Math.max(0.1, this.maxSpeed(th));
      return { dist, eta: dist / v + B.accelTime * 0.5, fuel: Math.ceil(dist * this.fuelPerCell(th)), speed: v };
    }

    /* Validated course to a world point. opts: { fieldId, bodyId, label }. */
    setCourse(x, y, opts = {}, source) {
      const op = SS.log.newOp('course');
      const g = this.game;
      if (!Number.isFinite(x) || !Number.isFinite(y)) return { ok: false, reason: 'no destination' };
      if (g.state.outcome === 'lost') return { ok: false, reason: 'no one is at the helm' };
      const [cx, cy] = World.clampToBounds(x, y);
      const sh = this.st.ship;
      const dist = Math.hypot(cx - sh.x, cy - sh.y);
      if (dist < B.arriveDist && !sh.course) return { ok: false, reason: 'already here' };
      sh.course = { x: cx, y: cy, fieldId: opts.fieldId || null, bodyId: opts.bodyId || null, label: opts.label || null };
      const info = this.courseInfo(cx, cy);
      if (opts.label) g.feed(`Course set for ${opts.label}: ${Math.round(info.dist)} cells, about ${Math.round(info.eta)} s.`, 'nav', opts.fieldId ? { field: opts.fieldId } : undefined);
      log.info('course-set', { x: Math.round(cx), y: Math.round(cy), field: opts.fieldId || null, body: opts.bodyId || null, dist: Math.round(info.dist), eta: Math.round(info.eta), fuel: info.fuel, throttle: this.st.throttle, source }, op);
      return { ok: true, info };
    }

    /* Course to a named target: a field's center, or a stand-off point beside a body (lasers reach it). */
    setCourseTo(target, source) {
      const w = this.world;
      if (!target) return { ok: false, reason: 'no destination' };
      if (target.kind === 'field') {
        const f = D.FIELD[target.id];
        if (!f) return { ok: false, reason: 'unknown place' };
        if (!this.st.fields[f.id].discovered) return { ok: false, reason: 'not yet discovered' };
        return this.setCourse(f.x, f.y, { fieldId: f.id, label: f.name }, source);
      }
      if (target.kind === 'body') {
        const b = w.body(target.id);
        if (!b) return { ok: false, reason: 'unknown body' };
        const [bx, by] = w.pos(b, this.game.state.time);
        const sh = this.st.ship;
        const d = Math.hypot(bx - sh.x, by - sh.y);
        const stand = b.r + (b.kind === 'lode' || b.kind === 'wreck' ? 6 : 4.5);
        const k = d > stand ? (d - stand) / d : 0;
        const f = b.fid ? D.FIELD[b.fid] : null;
        const label = Nebula.bodyLabel(b, f);
        return this.setCourse(sh.x + (bx - sh.x) * k, sh.y + (by - sh.y) * k, { bodyId: b.id, fieldId: b.fid, label }, source);
      }
      return { ok: false, reason: 'unknown destination' };
    }

    static bodyLabel(b, f) {
      const K = World.KINDS[b.kind];
      if (b.kind === 'lode') return `the ${D.RES_INFO[b.res].name.toLowerCase()} lode${f ? ' in ' + f.name : ''}`;
      if (b.kind === 'wreck' || b.kind === 'capsule') return f ? (b.kind === 'wreck' ? f.name : `the ${b.name} in ${f.name}`) : K.name;
      return `${K.name.toLowerCase()}${f ? ' in ' + f.name : ''}`;
    }

    stop(source) {
      const sh = this.st.ship;
      if (!sh.course) return { ok: true };
      sh.course = null;
      log.info('all-stop', { x: Math.round(sh.x), y: Math.round(sh.y), v: Math.round(sh.v * 10) / 10, source });
      return { ok: true };
    }

    setThrottle(mode, source) {
      if (!B.throttle[mode]) return { ok: false, reason: 'unknown throttle' };
      if (this.st.throttle === mode) return { ok: true };
      this.st.throttle = mode;
      log.info('throttle', { mode, source });
      return { ok: true };
    }

    /*
     * Prospecting: while the ship holds position and every mining laser has run out of targets, the
     * helm creeps to the richest uncut cluster nearby, so lasers stay fed without micromanagement.
     */
    setProspect(on, source) {
      const sh = this.st.ship;
      if (!!sh.prospect === !!on) return { ok: true };
      if (on && !this.game.ship.count('laser', { built: true })) return { ok: false, reason: 'needs a mining laser' };
      sh.prospect = !!on;
      this.prospectIdle = 0;
      log.info('prospect', { on: !!on, source });
      return { ok: true };
    }

    updateProspect(dt) {
      const g = this.game;
      const sh = this.st.ship;
      if (!sh.prospect || sh.course || sh.v > 0.1) {
        this.prospectIdle = 0;
        return;
      }
      // Lasers set to hold fire take no part: with all of them holding, there is nothing to prospect for.
      const lasers = g.ship.rooms.filter((r) => r.type === 'laser' && r.status === 'built' && !r.breached && r.filter !== 'hold');
      if (!lasers.length || g.harvest.orders.mode === 'guard' || g.combat.alert || lasers.some((r) => r.beam === 'cut')) {
        this.prospectIdle = 0;
        return;
      }
      this.prospectIdle = (this.prospectIdle || 0) + dt;
      if (this.prospectIdle < 3) return;
      this.prospectIdle = 0;
      const t = g.state.time;
      const accepts = (b) => g.harvest.free(b.res) > 0.01 && lasers.some((r) => g.harvest.accepts(r, b));
      const list = this.world.near(sh.x, sh.y, B.prospectRange).filter((b) => World.MINABLE.has(b.kind) && !g.harvest.depleted(b) && accepts(b));
      let best = null;
      let bestScore = Infinity;
      for (const b of list) {
        const d = Math.hypot(b.x - sh.x, b.y - sh.y);
        if (d < 4) continue;
        let mass = 0;
        for (const o of list) if (o !== b && Math.hypot(o.x - b.x, o.y - b.y) < 7) mass += g.harvest.left(o);
        const score = d - Math.min(12, Math.sqrt(mass + g.harvest.left(b)));
        if (score < bestScore) {
          bestScore = score;
          best = b;
        }
      }
      if (!best) {
        sh.prospect = false;
        g.feed('Prospecting: nothing left to cut nearby. Set a course for a richer field.', 'nav');
        log.info('prospect-exhausted', { x: Math.round(sh.x), y: Math.round(sh.y) });
        return;
      }
      const [bx, by] = this.world.pos(best, t);
      const d = Math.hypot(bx - sh.x, by - sh.y);
      const k = Math.max(0, (d - best.r - 5) / d);
      sh.course = { x: sh.x + (bx - sh.x) * k, y: sh.y + (by - sh.y) * k, fieldId: best.fid, bodyId: best.id, label: null, prospect: true };
      log.debug('prospect-hop', { body: best.id, dist: Math.round(d) });
    }

    updateHelm(dt) {
      const g = this.game;
      const sh = this.st.ship;
      const th = this.thrust();
      const vmax = this.maxSpeed(th);
      const accel = Math.max(0.6, vmax / B.accelTime);
      let target = 0;
      const c = sh.course;
      if (c) {
        const dx = c.x - sh.x;
        const dy = c.y - sh.y;
        const dist = Math.hypot(dx, dy);
        if (dist < 0.25 || (dist < B.arriveDist && sh.v < 0.8)) {
          this.arrive(c);
        } else {
          const diff = wrapAngle(Math.atan2(dy, dx) - sh.heading);
          sh.heading = wrapAngle(sh.heading + clamp(diff, -B.turnRate * dt, B.turnRate * dt));
          const align = clamp((Math.cos(diff) - 0.2) / 0.8, 0.15, 1);
          const brake = Math.sqrt(2 * accel * Math.max(0, dist - 0.3));
          target = Math.min(vmax * align, brake);
        }
      }
      if (sh.v < target) sh.v = Math.min(target, sh.v + accel * dt);
      else sh.v = Math.max(target, sh.v - accel * 1.4 * dt);
      if (sh.v <= 1e-4) {
        sh.v = 0;
        return;
      }
      const hx = Math.cos(sh.heading);
      const hy = Math.sin(sh.heading);
      const boost = this.world.currentBoost(sh.x, sh.y, hx, hy);
      let step = sh.v * boost * dt;
      // Gas burns for the distance the engines push; a current's extra push is free.
      const fuel = sh.v * dt * this.fuelPerCell(th);
      if (fuel > 0) {
        const stock = g.state.stock;
        stock.gas = Math.max(B.gasReserve, stock.gas - fuel);
        this.burnRate = fuel / dt;
        if (stock.gas <= B.gasReserve + 1e-6) {
          g.economy.warn('tanks-dry', `Gas down to the reactors' reserve: engines cut, limping on bridge thrusters. Scoop a gas cloud or let outposts resupply.`);
          log.info('engines-cut', { gas: Math.round(stock.gas), x: Math.round(sh.x), y: Math.round(sh.y) });
        }
      } else this.burnRate = 0;
      let nx = sh.x + hx * step;
      let ny = sh.y + hy * step;
      // The Crimson Threshold: unshielded hulls halt at its edge.
      const gate = D.FIELD.threshold;
      const gd = Math.hypot(nx - gate.x, ny - gate.y);
      if ((!g.mods.radshield || !g.state.expedition.calibrated) && gd < gate.r) {
        const k = gate.r / Math.max(1e-6, gd);
        nx = gate.x + (nx - gate.x) * k;
        ny = gate.y + (ny - gate.y) * k;
        sh.v = 0;
        if (sh.course) {
          sh.course = null;
          g.feed(`Threshold passage blocked: ${g.expedition.gateCheck().reason || 'calibrate the passage in COMMAND'}.`, 'warn', { field: 'threshold' });
          log.info('gate-blocked', { x: Math.round(nx), y: Math.round(ny) });
        }
      } else if (g.mods.radshield && g.state.expedition.calibrated && gd < gate.r * 0.5) {
        g.onGateCrossed();
      }
      if (!World.inBounds(nx, ny)) {
        [nx, ny] = World.clampToBounds(nx, ny);
        sh.v = 0;
        if (sh.course) {
          sh.course = null;
          g.feed('The nebula thins to nothing here. The helm holds position.', 'nav');
        }
      }
      step = Math.hypot(nx - sh.x, ny - sh.y);
      sh.x = nx;
      sh.y = ny;
      this.st.bgOffset[0] = (this.st.bgOffset[0] + hx * step * 3.2) % 100000;
      this.st.bgOffset[1] = (this.st.bgOffset[1] + hy * step * 3.2) % 100000;
    }

    arrive(c) {
      const g = this.game;
      const sh = this.st.ship;
      sh.course = null;
      if (c.label) g.feed(`Arrived at ${c.label}.`, 'nav', c.fieldId ? { field: c.fieldId } : undefined);
      log.info('arrived', { x: Math.round(sh.x), y: Math.round(sh.y), field: c.fieldId, body: c.bodyId });
    }

    /* Entering a field for the first time reads its description into the feed. */
    updateFields(dt) {
      this.fieldTimer -= dt;
      if (this.fieldTimer > 0) return;
      this.fieldTimer = 0.5;
      const f = this.hereField();
      const id = f ? f.id : null;
      if (id === this.lastField) return;
      this.lastField = id;
      if (!f) return;
      const fs = this.st.fields[f.id];
      fs.discovered = true;
      if (!fs.visited) {
        fs.visited = true;
        this.game.feed(`Entering ${f.name}. ${f.desc}`, 'nav', { field: f.id });
        log.info('field-entered', { field: f.id, first: true });
      }
    }

    /* ---------- phenomena at the ship ---------- */

    stormLevel() {
      return this.world.stormLevel(this.st.ship.x, this.st.ship.y, this.game.state.time);
    }

    inStorm() {
      return this.stormLevel() > 0.5;
    }

    hushLevel() {
      return this.world.hushLevel(this.st.ship.x, this.st.ship.y);
    }

    nestLevel() {
      return this.world.nestLevel(this.st.ship.x, this.st.ship.y);
    }

    gateLevel() {
      return this.world.gateLevel(this.st.ship.x, this.st.ship.y);
    }

    /* Signature multiplier from the ship's surroundings. */
    signatureMult() {
      const hide = 1 - this.hushLevel() * (1 - D.FIELD.hush.hide);
      const nest = 1 + this.nestLevel() * (D.FIELD.veil.nest - 1);
      return hide * nest;
    }

    /* Ship-view sky scenery around the ship, plus phenomena and speed. */
    backdrop() {
      const sh = this.st.ship;
      const w = this.world.backdrop(sh.x, sh.y);
      w.dark = Math.max(w.dark || 0, this.hushLevel() * 0.85);
      w.storm = this.stormLevel();
      w.nest = this.nestLevel();
      w.gate = this.gateLevel();
      w.speed = clamp(sh.v / 10, 0, 1.5);
      return w;
    }

    /* ---------- discovery ---------- */

    sensorRange() {
      const g = this.game;
      let arrays = 0;
      for (const r of g.ship.rooms) {
        if (r.type !== 'sensor' || r.status !== 'built' || r.breached) continue;
        arrays += (1 + 0.5 * Math.min(1, g.crew.staffEff(r))) * g.economy.roomPower(r);
      }
      const hush = 1 - this.hushLevel() * 0.5;
      return (B.sensorRange + B.sensorPerArray * arrays) * (g.mods.scanners ? 1.5 : 1) * hush;
    }

    updateDiscovery(dt) {
      this.discoverTimer -= dt;
      if (this.discoverTimer > 0) return;
      this.discoverTimer = 0.5;
      const range = this.sensorRange();
      const sh = this.st.ship;
      for (const f of D.REGION.fields) {
        const fs = this.st.fields[f.id];
        if (fs.discovered) continue;
        if (Math.hypot(f.x - sh.x, f.y - sh.y) - f.r <= range) {
          fs.discovered = true;
          this.game.feed(`Sensors: discovered ${f.name}.`, 'nav', { field: f.id });
          log.info('discovered', { field: f.id, range: Math.round(range) });
        }
      }
    }

    /* ---------- salvage ---------- */

    wreckSalvaged(id) {
      return !!this.st.salvaged[id];
    }

    canSalvage(wreckId) {
      const g = this.game;
      const b = this.world.body(wreckId);
      if (!b || !b.salvage) return { ok: false, reason: 'nothing to salvage' };
      if (this.st.salvaged[wreckId]) return { ok: false, reason: 'already salvaged' };
      if (this.st.salvage) return { ok: false, reason: 'salvage already in progress' };
      if (!g.ship.count('dock', { working: true })) return { ok: false, reason: 'needs a working docking bay for the shuttles' };
      const sh = this.st.ship;
      const d = Math.hypot(b.x - sh.x, b.y - sh.y);
      if (d > B.salvageRange) return { ok: false, reason: `too far: shuttles reach ${B.salvageRange} cells (${Math.round(d)} now)` };
      return { ok: true };
    }

    startSalvage(wreckId, source) {
      const chk = this.canSalvage(wreckId);
      if (!chk.ok) {
        log.warn('salvage-rejected', { wreck: wreckId, reason: chk.reason, source });
        return chk;
      }
      const b = this.world.body(wreckId);
      const sh = this.st.ship;
      this.st.salvage = { wreckId, phase: 'out', x: sh.x, y: sh.y, t: 0, aborted: false };
      this.game.feed(`Shuttles away: salvaging ${Nebula.bodyLabel(b, b.fid ? D.FIELD[b.fid] : null)}.`, 'nav', b.fid ? { field: b.fid } : undefined);
      log.info('salvage-start', { wreck: wreckId, source });
      return { ok: true };
    }

    updateSalvage(dt) {
      const sv = this.st.salvage;
      if (!sv) return;
      const g = this.game;
      const b = this.world.body(sv.wreckId);
      const sh = this.st.ship;
      if (!b) {
        this.st.salvage = null;
        return;
      }
      const v = B.shuttleSpeed * dt;
      if (sv.phase === 'out') {
        if (moveToward(sv, b.x, b.y, v)) {
          sv.phase = 'work';
          sv.t = 0;
        }
      } else if (sv.phase === 'work') {
        if (Math.hypot(b.x - sh.x, b.y - sh.y) > B.salvageAbort) {
          sv.phase = 'back';
          sv.aborted = true;
          g.feed('Salvage aborted: the ship left the shuttles behind.', 'warn');
          log.info('salvage-aborted', { wreck: sv.wreckId });
          return;
        }
        sv.t += dt;
        if (sv.t >= B.salvageTime) this.completeSalvage(b);
      } else if (moveToward(sv, sh.x, sh.y, v)) {
        this.st.salvage = null;
      }
    }

    completeSalvage(b) {
      const g = this.game;
      const sv = this.st.salvage;
      sv.phase = 'back';
      this.st.salvaged[b.id] = true;
      const got = [];
      for (const res of D.RES) {
        const n = b.salvage[res];
        if (!n) continue;
        const lost = g.economy.deposit(res, n);
        got.push(`${Math.round(n - lost)} ${res}`);
      }
      const f = b.fid ? D.FIELD[b.fid] : null;
      const name = Nebula.bodyLabel(b, f);
      const survivors = (b.salvage.crew || []).map((spec) => ({ role: spec.role, source: 'salvage:' + (b.fid || b.id), origin: b.salvage.origin || `Rescued from ${name}` }));
      g.feed(`Salvage of ${name} complete: ${got.join(', ') || 'no cargo'}.`, 'good', f ? { field: f.id } : undefined);
      if (survivors.length) g.recruits.dispatch('survivor', survivors, name);
      if (f) g.state.flags['salvaged:' + f.id] = true;
      log.info('salvage-done', { wreck: b.id, survivors: survivors.length });
    }

    /* ---------- update ---------- */

    update(dt) {
      this.updateProspect(dt);
      this.updateHelm(dt);
      this.updateFields(dt);
      this.updateDiscovery(dt);
      this.updateSalvage(dt);
    }
  }

  /* Moves a point record { x, y } toward (x, y) by at most step; true on arrival. */
  function moveToward(p, x, y, step) {
    const dx = x - p.x;
    const dy = y - p.y;
    const d = Math.hypot(dx, dy);
    if (d <= step) {
      p.x = x;
      p.y = y;
      return true;
    }
    p.x += (dx / d) * step;
    p.y += (dy / d) * step;
    return false;
  }

  Nebula.moveToward = moveToward;
  Nebula.wrapAngle = wrapAngle;
  SS.Nebula = Nebula;
})();
