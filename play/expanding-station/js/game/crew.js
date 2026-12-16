/*
 * Crew simulation: named crew with roles, skills, traits and needs, choosing tasks by priority.
 *
 * Crew state lives in `state.crew` (plain JSON). Crew never leave the ship. Each member has at most
 * one task: { kind, roomId?, slot?, goal (tile key), phase: 'walk' | 'act', t, patientId? }
 * Task kinds: work, build, repair, eat, sleep, heal, rescue, shelter, socialize, wander.
 * Work-slot claims are exclusive and derived from tasks (`claims`), so they rebuild after load.
 *
 * Priority (highest first): flee breach > heal > battle stations (during alerts) > rescue >
 * eat > sleep > role work (construction and repair first for engineers) > general duty > leisure.
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const B = D.BAL;
  const SUB = D.SUB;
  const { clamp } = SS.util;
  const log = SS.log.child('crew');

  const SKIN = ['#f3cba8', '#dda47c', '#b97b54', '#8d5737', '#5f3a25'];
  const HAIR = ['#2a1d18', '#5a3a22', '#d1a456', '#dcd4c4', '#b03c2a', '#1c1c2c', '#e6a6d6', '#4a6ad8', '#7a4a8a'];

  const PRIORITY = { flee: 100, starve: 92, heal: 90, rescueMedic: 85, battle: 80, rescue: 75, eat: 60, sleep: 55, work: 40, build: 45, repair: 47, general: 30, leisure: 10 };
  // Rooms each role works, in order of preference (gunners cut ore at the lasers until a swarm comes).
  const ROLE_ROOMS = {
    pilot: ['bridge'],
    engineer: ['reactor', 'foundry', 'engine', 'shield'],
    botanist: ['hydro', 'garden'],
    scientist: ['lab', 'sensor'],
    medic: ['medbay'],
    gunner: ['laser', 'turret'],
  };
  const GENERAL_ORDER = ['hydro', 'reactor', 'laser', 'lab', 'bridge', 'sensor', 'foundry', 'engine', 'shield', 'garden'];

  class CrewSys {
    constructor(game) {
      this.game = game;
      this.claims = new Map();
      this.beds = new Map();
      this.rebuildClaims();
    }

    get list() {
      return this.game.state.crew;
    }

    get nav() {
      return this.game.nav;
    }

    byId(id) {
      return this.list.find((c) => c.id === id) || null;
    }

    active() {
      return this.list.filter((c) => c.status === 'active' || c.status === 'downed');
    }

    aboard() {
      return this.list.filter((c) => c.status === 'active' || c.status === 'downed');
    }

    living() {
      return this.list.filter((c) => c.status !== 'dead');
    }

    /* ---------- creation ---------- */

    create(role, opts = {}) {
      const g = this.game;
      const R = g.rand;
      const used = new Set(this.list.map((c) => c.name));
      let name = '';
      for (let i = 0; i < 40 && (!name || used.has(name)); i++) name = `${R.pick(D.FIRST_NAMES)} ${R.pick(D.LAST_NAMES)}`;
      const skills = {};
      for (const s of D.SKILLS) skills[s] = R.int(0, 2);
      skills[D.ROLE[role].skill] = R.int(4, 6);
      const second = R.pick(D.SKILLS.filter((s) => s !== D.ROLE[role].skill));
      skills[second] = Math.max(skills[second], R.int(2, 4));
      const traits = [];
      const nTraits = R.chance(0.6) ? 2 : 1;
      while (traits.length < nTraits) {
        const t = R.pick(D.TRAITS).id;
        if (!traits.includes(t)) traits.push(t);
      }
      const fx = traitFx(traits);
      const c = {
        id: g.state.nextCrewId++,
        name,
        role,
        skills,
        xp: Object.fromEntries(D.SKILLS.map((s) => [s, 0])),
        traits,
        look: { skin: R.pick(SKIN), hair: R.pick(HAIR), hairStyle: R.int(0, 4) },
        bio: `${R.pick(D.BIO_ORIGINS)}. ${R.pick(D.BIO_QUIRKS)}`,
        maxHealth: Math.round(100 * (fx.maxHealth || 1)),
        health: 0,
        food: R.range(0.55, 0.95),
        rest: R.range(0.45, 0.95),
        morale: 0.65,
        status: 'active',
        d: 0,
        tx: 0,
        ty: 0,
        gx: 0,
        gy: 0,
        path: [],
        task: null,
        think: R.range(0, 1),
        facing: 1,
        anim: R.range(0, 5),
        bleed: 0,
        lift: null,
        breakdown: 0,
        breakdownCooldown: 0,
        mealSpot: 'mess',
        mealAt: -999,
        joinedAt: g.state.time,
        source: opts.source || 'unknown',
        origin: opts.origin || null,
        cause: null,
        stats: { worked: 0, built: 0, repaired: 0, rescued: 0 },
      };
      c.health = c.maxHealth;
      this.list.push(c);
      const spawn = opts.at !== undefined && opts.at !== null ? this.nav.node(opts.at) : null;
      this.placeAt(c, spawn || this.spawnNode(opts.near));
      log.info('crew-joined', { id: c.id, name: c.name, role, traits, source: c.source, origin: c.origin });
      return c;
    }

    /* True for crew who joined during the voyage within the last `window` seconds (HUD and renderer highlight them). */
    isNew(c, window = 45) {
      return c.source !== 'starter' && this.game.state.time - c.joinedAt < window;
    }

    spawnNode(nearType) {
      const ship = this.game.ship;
      const room = ship.rooms.find((r) => r.type === (nearType || 'bridge') && r.status === 'built') || ship.rooms.find((r) => r.type === 'bridge');
      const tiles = room ? this.nav.roomTiles(room) : [];
      if (tiles.length) return this.nav.node(tiles[Math.floor(this.game.rand.next() * tiles.length)]);
      const any = [...this.nav.nodes.values()];
      return any.length ? any[0] : null;
    }

    placeAt(c, n) {
      if (!n) return;
      c.d = n.d;
      c.tx = n.tx;
      c.ty = n.ty;
      c.gx = n.gx;
      c.gy = n.gy;
      c.path = [];
      c.lift = null;
    }

    nodeKeyOf(c) {
      return SS.Nav.nodeKey(c.d, c.tx, c.ty);
    }

    roomOf(c) {
      const n = this.nav.node(this.nodeKeyOf(c));
      return n ? n.room : null;
    }

    /* ---------- derived stats ---------- */

    skill(c, s) {
      const fx = traitFx(c.traits);
      return clamp(c.skills[s] + ((fx.skill && fx.skill[s]) || 0), 0, 12);
    }

    /* Work efficiency for a skill: skill, morale, traits and injuries. ~0.85 for an average specialist. */
    eff(c, s) {
      const fx = traitFx(c.traits);
      const injured = c.health < c.maxHealth * 0.5 ? 0.75 : 1;
      return (0.5 + this.skill(c, s) * 0.07) * (0.6 + 0.4 * c.morale) * (fx.work || 1) * injured;
    }

    activity(c) {
      if (c.status === 'dead') return 'Deceased';
      if (c.status === 'downed') return `Down! ${Math.ceil(c.bleed)}s to bleed out`;
      if (c.breakdown > 0) return 'Having a breakdown';
      const t = c.task;
      if (!t) return 'Idle';
      const room = t.roomId ? this.game.ship.room(t.roomId) : null;
      const rn = room ? D.TYPE[room.type].name : '';
      const walking = t.phase === 'walk';
      switch (t.kind) {
        case 'work':
          return walking ? `Heading to ${rn}` : workVerb(room ? room.type : '', c);
        case 'build':
          return walking ? `Off to build ${rn}` : `Building ${rn}`;
        case 'repair':
          return walking ? `Off to repair ${rn}` : `Repairing ${rn}`;
        case 'eat':
          return walking ? 'Going to eat' : 'Eating';
        case 'sleep':
          return walking ? 'Heading to bed' : 'Sleeping';
        case 'heal':
          return walking ? 'Going to the medbay' : 'Recovering';
        case 'rescue': {
          const p = this.byId(t.patientId);
          return walking ? `Rushing to ${p ? p.name.split(' ')[0] : 'a crewmate'}` : `Stabilizing ${p ? p.name.split(' ')[0] : 'a crewmate'}`;
        }
        case 'shelter':
          return 'Sheltering';
        case 'socialize':
          return walking ? 'Taking a break' : 'Unwinding';
        default:
          return 'Wandering';
      }
    }

    /* ---------- claims and beds ---------- */

    slotKey(roomId, slot) {
      return roomId * 100 + slot;
    }

    rebuildClaims() {
      this.claims.clear();
      for (const c of this.list) {
        const t = c.task;
        if (t && t.roomId !== undefined && t.slot !== undefined && t.slot !== null) this.claims.set(this.slotKey(t.roomId, t.slot), c.id);
      }
    }

    claimed(roomId, slot) {
      return this.claims.has(this.slotKey(roomId, slot));
    }

    /* Assigns every crew member aboard a bed slot; extra crew sleep on the floor. */
    assignBeds() {
      const ship = this.game.ship;
      const slots = [];
      for (const r of ship.rooms) {
        if (r.type !== 'quarters' || r.status !== 'built') continue;
        for (let i = 0; i < D.TYPE.quarters.slots.length; i++) slots.push({ roomId: r.id, slot: i });
      }
      const taken = new Set();
      const crew = this.list.filter((c) => c.status === 'active' || c.status === 'downed');
      for (const c of crew) {
        if (c.bed && slots.some((s) => s.roomId === c.bed.roomId && s.slot === c.bed.slot)) taken.add(c.bed.roomId * 100 + c.bed.slot);
        else c.bed = null;
      }
      for (const c of crew) {
        if (c.bed) continue;
        const free = slots.find((s) => !taken.has(s.roomId * 100 + s.slot));
        if (!free) continue;
        c.bed = { roomId: free.roomId, slot: free.slot };
        taken.add(free.roomId * 100 + free.slot);
      }
      for (const c of this.list) if (c.status === 'dead') c.bed = null;
    }

    bedCount() {
      return this.game.ship.count('quarters', { built: true }) * 2;
    }

    /* ---------- main update ---------- */

    onShipChanged() {
      for (const c of this.list) {
        if (c.status !== 'active' && c.status !== 'downed') continue;
        if (!this.nav.node(this.nodeKeyOf(c))) {
          this.placeAt(c, this.nav.nearest(c.gx, c.gy, c.d));
          this.clearTask(c, 'ship-changed');
        } else if (c.task && c.task.phase === 'walk') {
          c.path = [];
          c.repath = true;
        }
      }
      this.assignBeds();
    }

    update(dt) {
      const g = this.game;
      const alert = g.combat.alert;
      for (const c of this.list) {
        if (c.status === 'dead') continue;
        c.anim += dt;
        if (c.status === 'downed') {
          this.updateDowned(c, dt);
          continue;
        }
        this.updateNeeds(c, dt, alert);
        if (c.status !== 'active') continue;
        if (c.lift) {
          c.lift.t -= dt;
          if (c.lift.t <= 0) {
            const n = this.nav.node(c.lift.to);
            c.lift = null;
            if (n) this.placeAt(c, n);
          }
          continue;
        }
        if (c.breakdown > 0) {
          c.breakdown -= dt;
          if (c.breakdown <= 0) g.feed(`${c.name} pulled themselves together.`, 'crew', { crew: c.id });
        }
        c.think -= dt;
        if (c.think <= 0 || !c.task) {
          c.think = 1.2 + g.rand.next() * 1.2;
          this.decide(c, alert);
        }
        this.perform(c, dt, alert);
      }
    }

    updateNeeds(c, dt, alert) {
      const g = this.game;
      const fx = traitFx(c.traits);
      c.food = clamp(c.food - B.foodDecay * (fx.foodDecay || 1) * dt, 0, 1);
      const sleeping = c.task && c.task.kind === 'sleep' && c.task.phase === 'act';
      if (!sleeping) c.rest = clamp(c.rest - B.restDecay * (fx.restDecay || 1) * dt, 0, 1);
      if (c.food <= 0) this.damage(c, B.starveDamage * dt, 'starvation');
      else if (c.health < c.maxHealth && c.food > 0.2) c.health = Math.min(c.maxHealth, c.health + (sleeping ? 0.12 : 0.025) * dt);
      const room = c.lift ? null : this.roomOf(c);
      if (room && room.breached && c.status === 'active') {
        const suited = c.task && c.task.kind === 'repair' && c.task.roomId === room.id;
        this.damage(c, B.breachDamage * (suited ? 0.35 : 1) * dt, 'decompression');
      }
      c.moraleTimer = (c.moraleTimer || 0) - dt;
      if (c.moraleTimer <= 0) {
        c.moraleTimer = 2;
        c.moraleTarget = this.moraleTarget(c, alert);
      }
      const target = c.moraleTarget !== undefined ? c.moraleTarget : 0.65;
      c.morale = clamp(c.morale + (target - c.morale) * Math.min(1, dt * 0.02), 0, 1);
      c.breakdownCooldown = Math.max(0, c.breakdownCooldown - dt);
      if (c.morale < 0.12 && c.breakdown <= 0 && c.breakdownCooldown <= 0 && !alert) {
        c.breakdown = 40;
        c.breakdownCooldown = 240;
        this.clearTask(c, 'breakdown');
        g.feed(`${c.name} is having a breakdown and stopped working.`, 'warn', { crew: c.id });
        log.warn('crew-breakdown', { id: c.id, morale: c.morale });
      }
    }

    moraleTarget(c, alert) {
      const g = this.game;
      const fx = traitFx(c.traits);
      const ship = g.ship;
      let m = 0.6 + (fx.morale || 0);
      const parts = { base: 0.6 + (fx.morale || 0) };
      const add = (k, v) => {
        m += v;
        parts[k] = v;
      };
      if (ship.count('garden', { working: true })) add('garden', 0.12);
      if (c.traits.includes('stargazer') && ship.count('sensor', { working: true })) add('sensor', 0.06);
      if (c.food < 0.15) add('hungry', -0.18);
      if (c.rest < 0.1) add('exhausted', -0.12);
      if (!c.bed) add('noBed', -0.12);
      if (c.mealSpot === 'floor' && g.state.time - c.mealAt < 300) add('noMess', -0.08);
      if (alert) add('alert', -0.05 * (fx.alertMorale || 1));
      if (c.health < c.maxHealth * 0.5) add('hurt', -0.1);
      if (g.state.grief > 0) add('grief', -Math.min(0.3, g.state.grief));
      if (g.economy.powerRatio < 0.7) add('brownout', -0.06);
      c.moraleParts = parts;
      return clamp(m, fx.moraleFloor || 0, 1);
    }

    damage(c, amount, cause) {
      if (c.status !== 'active' || amount <= 0) return;
      c.health -= amount;
      if (c.health <= 0) {
        c.health = 0;
        c.status = 'downed';
        c.bleed = B.bleedTime;
        c.cause = cause;
        this.clearTask(c, 'downed');
        this.game.feed(`${c.name} is down (${cause})! A medic must reach them within ${B.bleedTime} s.`, 'danger', { crew: c.id });
        log.warn('crew-downed', { id: c.id, name: c.name, cause });
      }
    }

    updateDowned(c, dt) {
      c.bleed -= dt;
      if (c.bleed <= 0) this.kill(c);
    }

    kill(c) {
      const g = this.game;
      c.status = 'dead';
      c.diedAt = g.state.time;
      c.bed = null;
      this.clearTask(c, 'death');
      g.state.grief = Math.min(0.35, (g.state.grief || 0) + 0.22);
      g.feed(`${c.name} has died (${c.cause || 'unknown causes'}). The crew mourns.`, 'death', { crew: c.id });
      log.warn('crew-died', { id: c.id, name: c.name, cause: c.cause });
      for (const o of this.list) {
        if (o.task && o.task.kind === 'rescue' && o.task.patientId === c.id) this.clearTask(o, 'patient-died');
      }
    }

    clearTask(c, why) {
      if (c.task && c.task.slot !== undefined && c.task.slot !== null) {
        const k = this.slotKey(c.task.roomId, c.task.slot);
        if (this.claims.get(k) === c.id) this.claims.delete(k);
      }
      c.task = null;
      c.path = [];
      c.think = 0;
      if (why === 'downed' || why === 'death') c.lift = null;
    }

    setTask(c, task) {
      this.clearTask(c);
      task.phase = 'walk';
      task.t = 0;
      c.task = task;
      if (task.slot !== undefined && task.slot !== null) this.claims.set(this.slotKey(task.roomId, task.slot), c.id);
      c.path = [];
      c.repath = true;
    }

    /* ---------- decisions ---------- */

    decide(c, alert) {
      const cur = c.task;
      const curPri = cur ? cur.pri || 0 : -1;
      const want = this.choose(c, alert, curPri);
      if (!want) {
        if (cur && !this.taskValid(c, cur)) this.clearTask(c, 'invalid');
        if (!c.task) this.setTask(c, { kind: 'wander', pri: 0, goal: this.wanderGoal(c) });
        return;
      }
      if (cur && cur.kind === want.kind && cur.roomId === want.roomId && cur.slot === want.slot && cur.patientId === want.patientId) return;
      this.setTask(c, want);
    }

    /* Returns the best task strictly above the current priority, or null to keep the current one. */
    choose(c, alert, curPriIn) {
      let curPri = curPriIn;
      const g = this.game;
      const nav = this.nav;
      const here = this.roomOf(c);
      const cur = c.task;
      // Battle stations stand down when the alert ends: the task keeps running at its peacetime priority.
      if (!alert && cur && cur.battle) {
        cur.battle = false;
        cur.pri = cur.kind === 'shelter' ? 0 : cur.kind === 'repair' ? PRIORITY.repair : PRIORITY.work;
        curPri = cur.pri;
      }
      const keep = cur && this.taskValid(c, cur) ? curPri : -1;
      const better = (pri) => pri > keep;

      if (here && here.breached && !(cur && cur.kind === 'repair' && cur.roomId === here.id) && better(PRIORITY.flee)) {
        const t = this.shelterTask(c, PRIORITY.flee, true);
        if (t) return t;
      }
      if (c.breakdown > 0) return keep >= 0 ? null : { kind: 'wander', pri: 1, goal: this.wanderGoal(c) };

      // Starving outranks healing and battle stations: a meal takes seconds, starvation kills.
      if (c.food < 0.12 && g.state.stock.food >= 1 && better(PRIORITY.starve)) {
        const t = this.slotTask(c, ['mess', 'garden'], 'seat', PRIORITY.starve, 'eat');
        return t || { kind: 'eat', pri: PRIORITY.starve, goal: this.nearbyGoal(c) };
      }

      if (c.health < B.healAt && better(PRIORITY.heal)) {
        const t = this.slotTask(c, ['medbay'], 'patient', PRIORITY.heal, 'heal');
        if (t) return t;
      }
      if (cur && cur.kind === 'heal' && c.health < c.maxHealth * 0.95 && this.taskValid(c, cur)) return null;

      // Rescue: medics outrank battle stations; anyone else steps in when no medic is free or time runs short.
      const downed = this.list.filter((o) => o.status === 'downed' && !this.list.some((r) => r !== c && r.task && r.task.kind === 'rescue' && r.task.patientId === o.id));
      let rescue = null;
      if (downed.length) {
        const medics = this.list.filter((o) => o.status === 'active' && o.role === 'medic' && o !== c);
        const urgent = downed.some((p) => p.bleed < B.bleedTime - 20);
        if (c.role === 'medic' || !medics.length || urgent) {
          const p = downed.slice().sort((a, b) => a.bleed - b.bleed)[0];
          const goal = SS.Nav.nodeKey(p.d, p.tx, p.ty);
          if (nav.node(goal)) rescue = { kind: 'rescue', pri: c.role === 'medic' ? PRIORITY.rescueMedic : PRIORITY.rescue, patientId: p.id, goal };
        }
      }
      if (rescue && rescue.pri > PRIORITY.battle && better(rescue.pri)) return rescue;

      if (alert && better(PRIORITY.battle)) {
        const t = this.battleTask(c);
        if (t) {
          t.battle = true;
          return t;
        }
      }

      if (rescue && better(rescue.pri)) return rescue;

      if (c.food < (alert ? 0.05 : B.hungerAt) && better(PRIORITY.eat) && g.state.stock.food >= 1) {
        const t = this.slotTask(c, ['mess', 'garden'], 'seat', PRIORITY.eat, 'eat');
        if (t) return t;
        return { kind: 'eat', pri: PRIORITY.eat, goal: this.nearbyGoal(c) };
      }
      if (cur && cur.kind === 'eat' && this.taskValid(c, cur)) return null;

      if (!alert && c.rest < B.tiredAt && better(PRIORITY.sleep)) {
        const t = this.sleepTask(c);
        if (t) return t;
      }
      if (cur && cur.kind === 'sleep' && !alert && c.rest < 0.98 && this.taskValid(c, cur)) return null;

      // Role work.
      const job = this.roleTask(c);
      if (job && better(job.pri)) return job;
      if (job && cur && cur.kind === job.kind && cur.roomId === job.roomId) return null;
      if (cur && (cur.kind === 'work' || cur.kind === 'build' || cur.kind === 'repair') && this.taskValid(c, cur)) return null;

      // General duty: help build, then fill an empty essential station.
      if (better(PRIORITY.general)) {
        const t = this.buildTask(c, PRIORITY.general, 0.6) || this.generalTask(c);
        if (t) return t;
      }
      if (cur && cur.kind !== 'wander' && this.taskValid(c, cur)) return null;

      if (better(PRIORITY.leisure) && (c.morale < 0.75 || g.rand.chance(0.35))) {
        const t = this.slotTask(c, ['garden', 'mess'], 'seat', PRIORITY.leisure, 'socialize');
        if (t) return t;
      }
      if (!cur || cur.kind === 'wander' && cur.phase === 'act' && cur.t > 3) return { kind: 'wander', pri: 0, goal: this.wanderGoal(c) };
      return null;
    }

    taskValid(c, t) {
      const ship = this.game.ship;
      if (t.roomId !== undefined) {
        const r = ship.room(t.roomId);
        if (!r) return false;
        if (t.kind === 'build') return r.status === 'blueprint';
        if (t.kind === 'repair') return r.status === 'built' && r.hp < ship.maxHp(r.type) - 0.5;
        if (r.status !== 'built') return false;
        if (t.kind === 'work' && (r.breached || r.priority === 'off')) return false;
      }
      if (t.kind === 'rescue') {
        const p = this.byId(t.patientId);
        return !!p && p.status === 'downed';
      }
      if (t.goal !== undefined && t.goal !== null && !this.nav.node(t.goal)) return false;
      return true;
    }

    slotTask(c, types, kind, pri, taskKind, role) {
      const ship = this.game.ship;
      const nav = this.nav;
      let best = null;
      let bestD = Infinity;
      for (const r of ship.rooms) {
        if (!types.includes(r.type) || r.status !== 'built' || r.breached || (kind === 'work' && r.priority === 'off') || !nav.isReachable(r)) continue;
        if (!this.reachableFrom(c, r)) continue;
        const slots = D.TYPE[r.type].slots;
        for (let i = 0; i < slots.length; i++) {
          const s = slots[i];
          if (s.kind !== kind || (role && s.role !== role)) continue;
          const owner = this.claims.get(this.slotKey(r.id, i));
          if (owner !== undefined && owner !== c.id) continue;
          const goal = nav.slotTile(r, s);
          if (goal === null) continue;
          const n = nav.node(goal);
          const dist = Math.abs(n.gx - c.gx) + Math.abs(n.gy - c.gy) + Math.abs(n.d - c.d) * 3 + (types.indexOf(r.type) * 2);
          if (dist < bestD) {
            bestD = dist;
            best = { kind: taskKind, pri, roomId: r.id, slot: i, goal };
          }
        }
      }
      return best;
    }

    reachableFrom(c, room) {
      const set = this.nav.reachableNodes;
      const here = this.nodeKeyOf(c);
      if (!set || !set.has(here)) {
        // Crew stranded outside the bridge's network can only use their own component; let path search decide.
        return true;
      }
      return this.nav.isReachable(room);
    }

    sleepTask(c) {
      const ship = this.game.ship;
      if (c.bed) {
        const r = ship.room(c.bed.roomId);
        if (r && r.status === 'built' && !r.breached) {
          const goal = this.nav.slotTile(r, D.TYPE.quarters.slots[c.bed.slot]);
          if (goal !== null && this.reachableFrom(c, r)) return { kind: 'sleep', pri: PRIORITY.sleep, roomId: r.id, slot: c.bed.slot, goal, bed: true };
        }
      }
      return { kind: 'sleep', pri: PRIORITY.sleep, goal: this.nearbyGoal(c), floor: true };
    }

    shelterTask(c, pri, fleeing) {
      const ship = this.game.ship;
      const nav = this.nav;
      let best = null;
      let bestD = Infinity;
      for (const r of ship.rooms) {
        if (r.status !== 'built' || r.breached || !nav.isReachable(r)) continue;
        const exposed = ship.roofExposed(r);
        const tiles = nav.roomTiles(r);
        if (!tiles.length) continue;
        const n = nav.node(tiles[0]);
        const dist = Math.abs(n.gx - c.gx) + Math.abs(n.gy - c.gy) + Math.abs(n.d - c.d) * 3 + (exposed ? 12 : 0);
        if (dist < bestD) {
          bestD = dist;
          best = { kind: 'shelter', pri, roomId: r.id, goal: tiles[Math.floor(this.game.rand.next() * tiles.length)], fleeing };
        }
      }
      return best;
    }

    battleTask(c) {
      const B2 = PRIORITY.battle;
      if (c.role === 'gunner') {
        const t = this.slotTask(c, ['turret'], 'work', B2, 'work', 'gunner');
        if (t) return t;
      }
      if (c.role === 'engineer') {
        const t = this.repairTask(c, B2) || this.slotTask(c, ['reactor'], 'work', B2, 'work', 'engineer');
        if (t) return t;
      }
      if (c.role === 'medic') {
        const t = this.slotTask(c, ['medbay'], 'work', B2, 'work', 'medic');
        if (t) return t;
      }
      if (c.role === 'pilot') {
        const t = this.slotTask(c, ['bridge'], 'work', B2, 'work', 'pilot');
        if (t) return t;
      }
      // Everyone else mans an empty turret console if one exists, otherwise shelters.
      const gun = this.slotTask(c, ['turret'], 'work', B2 - 1, 'work');
      if (gun && c.role !== 'scientist' && c.role !== 'botanist') return gun;
      const here = this.roomOf(c);
      if (here && !this.game.ship.roofExposed(here) && !here.breached) {
        if (c.task && c.task.kind === 'shelter') return null;
        return { kind: 'shelter', pri: B2 - 2, roomId: here.id, goal: this.nodeKeyOf(c) };
      }
      return this.shelterTask(c, B2 - 2, false);
    }

    roleTask(c) {
      if (c.role === 'engineer') {
        const t = this.buildTask(c, PRIORITY.build, 1) || this.repairTask(c, PRIORITY.repair);
        if (t) return t;
      }
      if (c.role === 'medic') {
        const patients = this.list.filter((o) => o.task && o.task.kind === 'heal' && o.task.phase === 'act');
        if (patients.length) {
          const t = this.slotTask(c, ['medbay'], 'work', PRIORITY.work + 2, 'work', 'medic');
          if (t) return t;
        }
      }
      const types = ROLE_ROOMS[c.role] || [];
      const t = this.slotTask(c, types, 'work', PRIORITY.work, 'work', c.role);
      if (t) return t;
      if (c.role === 'gunner' || c.role === 'medic') {
        const b = this.buildTask(c, PRIORITY.general + 1, 0.6);
        if (b) return b;
      }
      return null;
    }

    buildTask(c, pri, cap) {
      const ship = this.game.ship;
      const nav = this.nav;
      let best = null;
      let bestD = Infinity;
      for (const r of ship.rooms) {
        if (r.status !== 'blueprint') continue;
        const builders = this.list.filter((o) => o !== c && o.task && o.task.kind === 'build' && o.task.roomId === r.id).length;
        if (builders >= (cap >= 1 ? 3 : 2)) continue;
        const tiles = nav.workTiles(r).filter((k) => {
          const n = nav.node(k);
          return n && nav.isReachable(n.room);
        });
        if (!tiles.length) continue;
        const n = nav.node(tiles[0]);
        const dist = Math.abs(n.gx - c.gx) + Math.abs(n.gy - c.gy) + Math.abs(n.d - c.d) * 3 + (r.placedAt || 0) * 0.002;
        if (dist < bestD) {
          bestD = dist;
          best = { kind: 'build', pri, roomId: r.id, goals: tiles, goal: tiles[Math.floor(this.game.rand.next() * tiles.length)] };
        }
      }
      return best;
    }

    repairTask(c, pri) {
      const ship = this.game.ship;
      const nav = this.nav;
      let best = null;
      let bestScore = -Infinity;
      for (const r of ship.rooms) {
        if (r.status !== 'built' || !nav.isReachable(r)) continue;
        const max = ship.maxHp(r.type);
        if (r.hp >= max - 0.5) continue;
        if (this.game.state.stock.ore < 1) continue;
        const others = this.list.filter((o) => o !== c && o.task && o.task.kind === 'repair' && o.task.roomId === r.id).length;
        if (others >= 2) continue;
        const tiles = nav.roomTiles(r);
        if (!tiles.length) continue;
        const n = nav.node(tiles[0]);
        const score = (1 - r.hp / max) * 20 + (r.breached ? 10 : 0) - (Math.abs(n.gx - c.gx) + Math.abs(n.gy - c.gy) + Math.abs(n.d - c.d) * 3) * 0.4 - others * 3;
        if (score > bestScore) {
          bestScore = score;
          best = { kind: 'repair', pri, roomId: r.id, goal: tiles[Math.floor(this.game.rand.next() * tiles.length)] };
        }
      }
      return best;
    }

    generalTask(c) {
      const ship = this.game.ship;
      for (const type of GENERAL_ORDER) {
        const staffed = ship.rooms.some((r) => r.type === type && r.status === 'built' && D.TYPE[type].slots.some((s, i) => s.kind === 'work' && this.claimed(r.id, i)));
        if (staffed && type !== 'hydro') continue;
        const t = this.slotTask(c, [type], 'work', PRIORITY.general, 'work');
        if (t) return t;
      }
      return null;
    }

    nearbyGoal(c) {
      const here = this.nodeKeyOf(c);
      return this.nav.node(here) ? here : this.wanderGoal(c);
    }

    wanderGoal(c) {
      const nav = this.nav;
      const here = this.roomOf(c);
      const ship = this.game.ship;
      let room = here;
      if (!room || this.game.rand.chance(0.45)) {
        const options = ship.rooms.filter((r) => r.status === 'built' && !r.breached && nav.isReachable(r) && Math.abs(r.d - c.d) <= 1);
        if (options.length) room = this.game.rand.pick(options);
      }
      const tiles = room ? nav.roomTiles(room) : [];
      if (!tiles.length) return this.nodeKeyOf(c);
      return tiles[Math.floor(this.game.rand.next() * tiles.length)];
    }

    /* ---------- execution ---------- */

    perform(c, dt, alert) {
      const t = c.task;
      if (!t) return;
      if (!this.taskValid(c, t)) {
        this.clearTask(c, 'invalid');
        return;
      }
      if (t.phase === 'walk') {
        if (c.repath || !c.path.length) {
          c.repath = false;
          const here = this.nodeKeyOf(c);
          if (here === t.goal || (t.goals && t.goals.includes(here))) {
            t.phase = 'act';
            t.t = 0;
          } else {
            const p = this.nav.path(here, t.goals || [t.goal], { avoidRoom: t.roomId });
            if (!p) {
              t.fails = (t.fails || 0) + 1;
              this.clearTask(c, 'no-path');
              c.think = 1 + this.game.rand.next();
              return;
            }
            c.path = p;
            if (!p.length) {
              t.phase = 'act';
              t.t = 0;
            }
          }
        }
        if (t.phase === 'walk') {
          this.step(c, dt, alert);
          if (!c.path.length && !c.lift) {
            const here = this.nodeKeyOf(c);
            if (t.kind === 'rescue') {
              const p = this.byId(t.patientId);
              if (p && here !== SS.Nav.nodeKey(p.d, p.tx, p.ty)) {
                t.goal = SS.Nav.nodeKey(p.d, p.tx, p.ty);
                c.repath = true;
                return;
              }
            }
            t.phase = 'act';
            t.t = 0;
            if (t.goals) t.goal = here;
          }
        }
        return;
      }
      t.t += dt;
      this.act(c, t, dt);
    }

    step(c, dt, alert) {
      const injured = c.health < c.maxHealth * 0.35;
      const speed = injured ? B.injuredWalkSpeed : alert ? B.alertWalkSpeed : B.walkSpeed;
      let budget = speed * dt;
      while (budget > 0 && c.path.length) {
        const n = this.nav.node(c.path[0]);
        if (!n) {
          c.path = [];
          c.repath = true;
          return;
        }
        if (n.d !== c.d) {
          // Lift ride between decks.
          c.lift = { from: this.nodeKeyOf(c), to: n.key, t: 1.1, dir: n.d > c.d ? 1 : -1 };
          c.path.shift();
          return;
        }
        const dx = n.gx - c.gx;
        const dy = n.gy - c.gy;
        const dist = Math.hypot(dx, dy);
        if (Math.abs(dx - dy) > 0.001) c.facing = dx - dy > 0 ? 1 : -1;
        if (dist <= budget) {
          c.gx = n.gx;
          c.gy = n.gy;
          c.tx = n.tx;
          c.ty = n.ty;
          c.path.shift();
          budget -= dist;
        } else {
          c.gx += (dx / dist) * budget;
          c.gy += (dy / dist) * budget;
          budget = 0;
          // Tile ownership follows the nearer tile so occlusion and breach damage stay correct.
          if (Math.abs(n.gx - c.gx) < 0.5 / SUB && Math.abs(n.gy - c.gy) < 0.5 / SUB) {
            c.tx = n.tx;
            c.ty = n.ty;
          }
        }
      }
    }

    act(c, t, dt) {
      const g = this.game;
      const ship = g.ship;
      const room = t.roomId !== undefined ? ship.room(t.roomId) : null;
      if (t.slot !== undefined && t.slot !== null && room) {
        const s = D.TYPE[room.type].slots[t.slot];
        if (s && s.face) c.facing = s.face;
      }
      switch (t.kind) {
        case 'work': {
          const type = D.TYPE[room.type];
          const slot = type.slots[t.slot];
          const skill = slot && slot.role ? D.ROLE[slot.role].skill : D.ROLE[c.role].skill;
          this.gainXp(c, skill, dt);
          c.stats.worked += dt;
          break;
        }
        case 'build': {
          if (!room) break;
          const e = this.eff(c, 'engineering') * (c.role === 'engineer' ? 1 : 0.6);
          room.progress = Math.min(1, room.progress + (dt * B.buildRate * e) / D.TYPE[room.type].work);
          this.gainXp(c, 'engineering', dt);
          if (room.progress >= 1) {
            g.completeRoom(room, c);
            c.stats.built += 1;
            this.clearTask(c, 'built');
          }
          break;
        }
        case 'repair': {
          if (!room) break;
          const max = ship.maxHp(room.type);
          const e = this.eff(c, 'engineering') * (c.role === 'engineer' ? 1 : 0.6);
          const want = Math.min(max - room.hp, B.repairRate * e * dt);
          const ore = want * B.repairOrePerHp;
          if (g.state.stock.ore < ore) {
            this.clearTask(c, 'no-ore');
            break;
          }
          g.state.stock.ore -= ore;
          room.hp += want;
          this.gainXp(c, 'engineering', dt);
          if (room.breached && room.hp >= max * B.breachRecover) {
            ship.setBreached(room, false);
            g.feed(`${c.name} sealed the breach in ${D.TYPE[room.type].name}.`, 'good', { crew: c.id, room: room.id });
          }
          if (room.hp >= max - 0.5) {
            room.hp = max;
            c.stats.repaired += 1;
            this.clearTask(c, 'repaired');
          }
          break;
        }
        case 'eat': {
          if (t.t >= B.eatTime) {
            if (g.state.stock.food >= 1) {
              g.state.stock.food -= 1;
              c.food = Math.min(1, c.food + 0.75);
              c.mealSpot = room && room.type === 'mess' ? 'mess' : room && room.type === 'garden' ? 'mess' : 'floor';
              c.mealAt = g.state.time;
            }
            this.clearTask(c, 'ate');
          }
          break;
        }
        case 'sleep': {
          const fx = traitFx(c.traits);
          const rate = B.sleepRate * (fx.sleepRate || 1) * (t.floor ? 0.7 : 1);
          c.rest = Math.min(1, c.rest + rate * dt);
          if (c.rest >= 0.98) this.clearTask(c, 'rested');
          break;
        }
        case 'heal': {
          const medic = this.staffEff(room, 'medicine');
          c.health = Math.min(c.maxHealth, c.health + B.healRate * (1 + B.medicHealBonus * medic) * g.economy.roomPower(room) * dt);
          if (c.health >= c.maxHealth * 0.95) {
            g.feed(`${c.name} was discharged from the medbay.`, 'good', { crew: c.id });
            this.clearTask(c, 'healed');
          }
          break;
        }
        case 'rescue': {
          const p = this.byId(t.patientId);
          if (!p || p.status !== 'downed') {
            this.clearTask(c, 'patient-gone');
            break;
          }
          if (t.t >= B.rescueTime / (0.5 + this.eff(c, 'medicine') * 0.6)) {
            p.status = 'active';
            p.health = Math.max(p.health, 22);
            p.bleed = 0;
            p.think = 0;
            c.stats.rescued += 1;
            this.gainXp(c, 'medicine', 8);
            g.feed(`${c.name} stabilized ${p.name}.`, 'good', { crew: c.id });
            log.info('crew-rescued', { id: p.id, by: c.id });
            this.clearTask(c, 'rescued');
          }
          break;
        }
        case 'socialize': {
          c.morale = Math.min(1, c.morale + dt * 0.004);
          if (t.t > 14) this.clearTask(c, 'done');
          break;
        }
        case 'shelter':
          if (t.fleeing && t.t > 4) this.clearTask(c, 'safe');
          else if (!t.battle && t.t > 2) this.clearTask(c, 'all-clear');
          break;
        case 'wander':
        default:
          if (t.t > 2 + (c.id % 5)) this.clearTask(c, 'done');
          break;
      }
    }

    gainXp(c, skill, dt) {
      c.xp[skill] = (c.xp[skill] || 0) + dt;
      const need = B.xpPerLevel * (c.skills[skill] + 1);
      if (c.xp[skill] >= need && c.skills[skill] < 10) {
        c.xp[skill] = 0;
        c.skills[skill] += 1;
        this.game.feed(`${c.name} improved ${D.SKILL_NAME[skill]} to ${c.skills[skill]}.`, 'crew', { crew: c.id });
        log.info('skill-up', { id: c.id, skill, level: c.skills[skill] });
      }
    }

    /* Summed efficiency of crew actively working a room's work slots (role skill of each slot). */
    staffEff(room, skillOverride) {
      if (!room) return 0;
      let sum = 0;
      const slots = D.TYPE[room.type].slots;
      for (let i = 0; i < slots.length; i++) {
        if (slots[i].kind !== 'work') continue;
        const id = this.claims.get(this.slotKey(room.id, i));
        if (id === undefined) continue;
        const c = this.byId(id);
        if (!c || c.status !== 'active' || !c.task || c.task.phase !== 'act' || c.task.kind !== 'work') continue;
        sum += this.eff(c, skillOverride || D.ROLE[slots[i].role].skill);
      }
      return sum;
    }

    staffList(room) {
      const out = [];
      const slots = D.TYPE[room.type].slots;
      for (let i = 0; i < slots.length; i++) {
        const id = this.claims.get(this.slotKey(room.id, i));
        out.push({ slot: slots[i], crew: id !== undefined ? this.byId(id) : null });
      }
      return out;
    }
  }

  const fxCache = new Map();
  function traitFx(traits) {
    const k = traits.join(',');
    let fx = fxCache.get(k);
    if (fx) return fx;
    fx = { skill: {} };
    for (const id of traits) {
      const t = D.TRAIT[id];
      if (!t) continue;
      for (const [name, v] of Object.entries(t.fx)) {
        if (name === 'skill') for (const [s, n] of Object.entries(v)) fx.skill[s] = (fx.skill[s] || 0) + n;
        else if (name === 'morale') fx.morale = (fx.morale || 0) + v;
        else fx[name] = (fx[name] || 1) * v;
      }
    }
    fxCache.set(k, fx);
    return fx;
  }

  function workVerb(type, c) {
    switch (type) {
      case 'bridge':
        return 'Flying the ship';
      case 'hydro':
        return 'Tending the crops';
      case 'garden':
        return 'Gardening';
      case 'reactor':
        return 'Tuning the reactor';
      case 'engine':
        return 'Servicing the engine';
      case 'laser':
        return 'Running the mining laser';
      case 'lab':
        return 'Researching';
      case 'sensor':
        return 'Scanning';
      case 'medbay':
        return 'On medical duty';
      case 'turret':
        return 'Manning the turret';
      default:
        return c.role === 'gunner' ? 'On watch' : 'Working';
    }
  }

  CrewSys.traitFx = traitFx;
  SS.CrewSys = CrewSys;
})();
