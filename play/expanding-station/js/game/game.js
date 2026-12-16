/*
 * Game: owns the serializable state, the region's World and every simulation subsystem, runs the
 * tick, validates and logs player actions, tracks objectives and the outcome, and saves / loads.
 *
 * All persistent data lives in `state` (plain JSON). Subsystems hold only derived caches, so
 * `Game.load(Game.serialize())` reproduces a running game exactly (including the RNG).
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const log = SS.log.child('game');

  // Version 5 persists laser orders, heat and recoverable cargo. Versions 3 and 4 migrate.
  const SAVE_VERSION = 5;

  const OBJECTIVES = [
    { id: 'laser', title: 'Build a Mining Laser', hint: 'Rooms open onto corridors. Place a Mining Laser (B) beside the corridor: it cuts the drifting scrap around the ship for ore.', check: (g) => g.ship.count('laser', { built: true }) > 0 },
    { id: 'mine', title: 'Mine 60 ore', hint: 'Lasers fire on their own at rocks within reach. Right-click open space to fly closer to the scrap; a gunner at the console cuts faster.', check: (g) => (g.state.flags['mined:ore'] || 0) >= 60 },
    { id: 'dock', title: 'Build a Docking Bay', hint: 'New crew come aboard at the Docking Bay (D), and its freighter hauls outpost stock home.', check: (g) => g.ship.count('dock', { built: true }) > 0 },
    { id: 'recruit', title: 'Welcome a new crew member', hint: 'Recruits dock when there is a free bunk. Extend a corridor (O) and build Quarters (Q).', check: (g) => g.state.crew.some((c) => c.source === 'recruit' || String(c.source).startsWith('salvage')) },
    { id: 'pod', title: 'Build an Outpost Pod', hint: 'Pods (P) are outposts packed for flight. Build one on a roof with open sky.', check: (g) => g.ship.count('pod', { built: true }) > 0 || (g.state.flags.outposts || 0) > 0 },
    { id: 'outpost', title: 'Plant an outpost', hint: 'Lodes are the big veined rocks with a green ring. Fly within pod range, click the lode and PLANT OUTPOST. It mines on its own.', check: (g) => (g.state.flags.outposts || 0) > 0 },
    { id: 'scoop', title: 'Skim gas at the Cobalt Eddy', hint: 'Every cell flown burns gas. Build a Gas Scoop (V) and fly into a gas cloud to fill the tanks.', check: (g) => (g.state.flags.scooped || 0) >= 30 },
    { id: 'turret', title: 'Build a turret', hint: 'Something out here is drawn to our light. Turrets need open sky above.', check: (g) => g.ship.count('turret', { built: true }) > 0 },
    { id: 'swarm', title: 'Survive a moth swarm', hint: 'Gunners man turrets, engineers patch breaches, medics pull the wounded out.', check: (g) => (g.state.flags.swarmsSurvived || 0) > 0 },
    { id: 'foundry', title: 'Refine alloy in a Foundry', hint: 'Build a Foundry (A). It uses surplus ore and gas above the reserves in COMMAND (Z). Refine 8 alloy.', check: (g) => (g.state.flags.refined || 0) >= 8 },
    { id: 'lab', title: 'Build a research lab', hint: 'Labs turn lumen into research. Lasers cut lumen crystal in the Shimmer Reef and the Glimmer Veil.', check: (g) => g.ship.count('lab', { built: true }) > 0 },
    { id: 'survey', title: 'Resolve a field discovery', hint: 'Build a Sensor Array (S), stop inside a field and start its survey in COMMAND (Z). Choose a permanent benefit or supplies.', check: (g) => g.expedition.completed() > 0 },
    { id: 'refit', title: 'Refit a room', hint: 'Select a working Mining Laser, reactor or other equipment and order a Mk II refit using alloy.', check: (g) => (g.state.flags.refits || 0) > 0 },
    { id: 'scanners', title: 'Research Deep Scanners', hint: 'Open Research (J) and pick a technology.', check: (g) => g.research.isDone('scanners') },
    { id: 'halcyon', title: 'Salvage the Wreck of the Halcyon', hint: 'Two survivors are in cryo. Fly within 25 cells of the wreck, click it and send the shuttles.', check: (g) => !!g.state.flags['salvaged:halcyon'] },
    { id: 'deck', title: 'Open a second deck', hint: 'Build a Lift (U) on a corridor, switch decks (PageUp), stack a second lift on top, then run corridors from it.', check: (g) => g.ship.rooms.some((r) => r.d >= 1 && r.type !== 'lift' && r.status === 'built' && g.nav.isReachable(r)) },
    { id: 'radshield', title: 'Research Radiation Shielding', hint: 'Needs Deep Scanners and Reinforced Hull first.', check: (g) => g.research.isDone('radshield') },
    { id: 'calibrate', title: 'Calibrate the passage', hint: 'Resolve three discoveries, research Radiation Shielding, and reserve 20 alloy and 12 survey data. Calibrate in COMMAND.', check: (g) => g.state.expedition.calibrated },
    { id: 'threshold', title: 'Cross the Crimson Threshold', hint: 'With the passage calibrated, fly into the red glow at the eastern edge of the Rim.', check: (g) => g.state.outcome === 'victory' },
  ];

  class Game {
    constructor(state) {
      this.state = state;
      this.rand = new SS.util.Rand(state.rand);
      this.listeners = new Set();
      this.mods = SS.Research.mods(state.research.done);
      this.world = SS.World.forSeed(state.seed);
      this.ship = new SS.Ship(this, state.ship);
      this.nav = new SS.Nav(this.ship);
      this.nav.sync();
      this.economy = new SS.Economy(this);
      this.operations = new SS.Operations(this);
      this.expedition = new SS.Expedition(this);
      this.crew = new SS.CrewSys(this);
      this.nebula = new SS.Nebula(this);
      this.harvest = new SS.Harvest(this);
      this.outposts = new SS.Outposts(this);
      this.combat = new SS.Combat(this);
      this.research = new SS.Research(this);
      this.recruits = new SS.Recruits(this);
      this.crew.assignBeds();
      this.objTimer = 0;
    }

    static create(seed) {
      const op = SS.log.newOp('new-game');
      const state = {
        version: SAVE_VERSION,
        seed,
        rand: seed >>> 0,
        time: 0,
        nextCrewId: 1,
        stock: Object.assign({ alloy: 0 }, D.STARTER.stock),
        ship: { name: 'ESV Lantern', nextId: 1, rooms: [] },
        crew: [],
        nebula: SS.Nebula.initialState(),
        combat: SS.Combat.initialState(),
        research: SS.Research.initialState(),
        recruits: SS.Recruits.initialState(),
        operations: SS.Operations.initialState(),
        expedition: SS.Expedition.initialState(),
        harvest: SS.Harvest.initialState(),
        flags: {},
        objectives: { done: [] },
        feed: [],
        grief: 0,
        outcome: null,
        createdAt: new Date().toISOString(),
      };
      const g = new Game(state);
      for (const [type, x, y, d = 0] of D.STARTER.rooms) {
        const r = g.ship.place(type, x, y, d, { instant: true, source: 'starter', op });
        if (!r.ok) log.error('starter-room-failed', { type, x, y, reason: r.reason }, op);
      }
      g.nav.sync();
      for (const role of D.STARTER.crew) g.crew.create(role, { source: 'starter', origin: 'Original crew of the ESV Lantern' });
      g.crew.assignBeds();
      g.state.research.current = 'scanners';
      g.feed('The ESV Lantern drifts among the scrap of Drift Anchorage, at the edge of the Azure Rim. Somewhere east lies the Crimson Threshold.', 'story');
      g.feed('Rooms open onto corridors. Pick a room from the build bar and place it beside a corridor; engineers build it.', 'hint');
      g.feed('Right-click open space to fly there. Scroll out to see the whole nebula.', 'hint');
      g.feed('COMMAND (Z) tracks surveys, charters and supply lines. A Foundry (A) turns surplus ore and gas into alloy for ship refits.', 'hint');
      log.info('game-created', { seed, rooms: g.ship.rooms.length, crew: g.state.crew.length }, op);
      return g;
    }

    /* ---------- events ---------- */

    on(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    }

    emit(evt) {
      for (const fn of this.listeners) {
        try {
          fn(evt);
        } catch (err) {
          log.error('listener-failed', { evt: evt.type, message: err.message, stack: err.stack });
        }
      }
    }

    feed(text, kind = 'info', refs) {
      const item = { t: Math.round(this.state.time * 10) / 10, text, kind };
      if (refs) item.refs = refs;
      const f = this.state.feed;
      f.push(item);
      if (f.length > 80) f.splice(0, f.length - 80);
      log.info('feed', { kind, text });
      this.emit({ type: 'feed', item });
    }

    recomputeMods() {
      this.mods = SS.Research.mods(this.state.research.done);
    }

    /* ---------- simulation ---------- */

    tick(dt) {
      const st = this.state;
      if (st.outcome === 'lost') return;
      st.time += dt;
      if (this.nav.sync()) {
        this.crew.onShipChanged();
        this.emit({ type: 'ship' });
      }
      this.economy.update(dt);
      this.operations.update(dt);
      this.nebula.update(dt);
      this.harvest.update(dt);
      this.outposts.update(dt);
      this.expedition.update(dt);
      this.crew.update(dt);
      this.combat.update(dt);
      this.recruits.update(dt);
      st.grief = Math.max(0, (st.grief || 0) - dt * 0.0015);
      this.objTimer -= dt;
      if (this.objTimer <= 0) {
        this.objTimer = 1;
        this.checkObjectives();
        this.checkOutcome();
      }
      st.rand = this.rand.s;
    }

    checkObjectives() {
      const done = this.state.objectives.done;
      for (const o of OBJECTIVES) {
        if (done.includes(o.id)) continue;
        let ok = false;
        try {
          ok = o.check(this);
        } catch (err) {
          log.error('objective-check-failed', { id: o.id, message: err.message });
        }
        if (!ok) continue;
        done.push(o.id);
        this.feed(`Objective complete: ${o.title}.`, 'objective');
        log.info('objective-complete', { id: o.id, time: Math.round(this.state.time) });
        this.emit({ type: 'objective', id: o.id });
      }
    }

    objectives() {
      const done = this.state.objectives.done;
      return OBJECTIVES.map((o) => ({ id: o.id, title: o.title, hint: o.hint, done: done.includes(o.id) }));
    }

    checkOutcome() {
      const st = this.state;
      if (st.outcome) return;
      const aboard = st.crew.filter((c) => c.status === 'active' || c.status === 'downed').length;
      if (aboard + this.recruits.incoming() === 0) {
        st.outcome = 'lost';
        this.feed('The Lantern goes dark. No one is left aboard.', 'death');
        log.warn('game-lost', { time: Math.round(st.time) });
        this.emit({ type: 'outcome', outcome: 'lost' });
      }
    }

    onGateCrossed() {
      if (this.state.outcome) return;
      this.state.outcome = 'victory';
      this.checkObjectives();
      this.feed('Shields hold. The Lantern crosses into the red light of the Crimson Reach.', 'story');
      log.info('game-victory', { time: Math.round(this.state.time) });
      this.emit({ type: 'outcome', outcome: 'victory' });
    }

    completeRoom(room, builder) {
      this.ship.complete(room);
      const name = D.TYPE[room.type].name;
      this.feed(`${builder ? builder.name + ' finished building' : 'Finished building'} ${name}.`, 'build', { room: room.id });
      if (room.type === 'quarters') this.crew.assignBeds();
    }

    /* ---------- player actions (validated, logged) ---------- */

    build(typeId, x, y, d, source) {
      const op = SS.log.newOp('build');
      const type = D.TYPE[typeId];
      if (!type || !type.buildable) return { ok: false, reason: 'not buildable' };
      if (!this.economy.canAfford(type.cost)) return { ok: false, reason: 'not enough ' + this.missing(type.cost) };
      const r = this.ship.place(typeId, x, y, d, { source, op });
      if (!r.ok) return r;
      this.economy.spend(type.cost);
      log.info('build-ordered', { id: r.room.id, type: typeId, x, y, d, cost: type.cost, source }, op);
      this.emit({ type: 'ship' });
      return r;
    }

    missing(cost) {
      const stock = this.state.stock;
      return Object.entries(cost || {})
        .filter(([k, v]) => (stock[k] || 0) < v)
        .map(([k]) => D.RES_INFO[k].name.toLowerCase())
        .join(', ');
    }

    /* Cancels a blueprint (full refund before work starts, 75% after) or demolishes a room (50%). */
    removeRoom(roomId, source) {
      const op = SS.log.newOp('remove');
      const room = this.ship.room(roomId);
      if (!room) return { ok: false, reason: 'unknown room' };
      const type = D.TYPE[room.type];
      const r = this.ship.remove(room, op);
      if (!r.ok) return r;
      const k = room.status === 'blueprint' ? (room.progress > 0 ? 0.75 : 1) : 0.5;
      this.economy.refund(type.cost, k);
      this.feed(`${room.status === 'blueprint' ? 'Cancelled' : 'Demolished'} ${type.name} (${Math.round(k * 100)}% refunded).`, 'build');
      log.info('room-removed-by-player', { id: roomId, type: room.type, refund: k, source }, op);
      this.crew.rebuildClaims();
      this.emit({ type: 'ship' });
      return { ok: true };
    }

    setRole(crewId, role, source) {
      const c = this.crew.byId(crewId);
      if (!c || !D.ROLE[role]) return { ok: false, reason: 'unknown crew or role' };
      if (c.role === role) return { ok: true };
      const from = c.role;
      c.role = role;
      if (c.status === 'active') this.crew.clearTask(c, 'role-change');
      this.feed(`${c.name} reassigned from ${D.ROLE[from].name} to ${D.ROLE[role].name}.`, 'crew', { crew: c.id });
      log.info('role-changed', { id: c.id, from, to: role, source });
      return { ok: true };
    }

    /* Flies to a world point. opts: { label, fieldId, bodyId } name the destination in the feed. */
    setCourse(x, y, opts, source) {
      return this.nebula.setCourse(x, y, opts || {}, source);
    }

    /* Flies to a named target: { kind: 'field' | 'body', id }. */
    setCourseTo(target, source) {
      return this.nebula.setCourseTo(target, source);
    }

    allStop(source) {
      return this.nebula.stop(source);
    }

    setThrottle(mode, source) {
      return this.nebula.setThrottle(mode, source);
    }

    launchPod(roomId, lodeId, source) {
      return this.outposts.launch(roomId, lodeId, source);
    }

    abandonOutpost(outpostId, source) {
      return this.outposts.abandon(outpostId, source);
    }

    salvage(wreckId, source) {
      return this.nebula.startSalvage(wreckId, source);
    }

    setLaserFilter(roomId, filter, source) {
      return this.harvest.setFilter(roomId, filter, source);
    }

    selectResearch(techId, source) {
      return this.research.select(techId, source);
    }

    /* ---------- persistence ---------- */

    serialize() {
      this.state.rand = this.rand.s;
      this.state.savedAt = new Date().toISOString();
      return JSON.stringify(this.state);
    }

    static load(json) {
      const state = JSON.parse(json);
      if (!state || typeof state !== 'object') throw new Error('save is not an object');
      if (state.version === 3) {
        state.operations = SS.Operations.initialState();
        state.expedition = SS.Expedition.initialState();
        state.expedition.calibrated = state.outcome === 'victory';
        if (state.stock) state.stock.alloy = 0;
        state.version = 4;
        log.info('save-migrated', { from: 3, to: 4 });
      }
      if (state.version === 4) {
        state.harvest = SS.Harvest.initialState();
        state.version = 5;
        log.info('save-migrated', { from: 4, to: 5 });
      }
      if (typeof state.version === 'number' && state.version < SAVE_VERSION) {
        const err = new Error(`save version ${state.version} predates the current ship rules (version ${SAVE_VERSION})`);
        err.code = 'incompatible';
        err.saveVersion = state.version;
        throw err;
      }
      if (state.version !== SAVE_VERSION) throw new Error(`unsupported save version ${state.version}`);
      for (const k of ['ship', 'crew', 'nebula', 'combat', 'research', 'recruits', 'stock', 'flags', 'objectives', 'feed', 'operations', 'expedition']) {
        if (state[k] === undefined) throw new Error(`save is missing "${k}"`);
      }
      for (const k of ['ship', 'fields', 'mined', 'outposts', 'pods', 'freighters', 'salvaged']) {
        if (state.nebula[k] === undefined) throw new Error(`save is missing "nebula.${k}"`);
      }
      const finite = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0;
      if (D.RES.some((k) => !finite(state.stock[k]))) throw new Error('invalid resource stock');
      const h = state.harvest;
      if (!h || !['auto', 'harvest', 'guard'].includes(h.mode) || !finite(h.heat) || h.heat > 100 || typeof h.boost !== 'boolean' || typeof h.overheated !== 'boolean' || (h.overheated && h.boost) || !Array.isArray(h.cargo) || h.cargo.length > 96 || !Number.isInteger(h.nextId) || h.nextId < 1 || !finite(h.broken) || !finite(h.recovered)) throw new Error('invalid laser orders');
      const cargoIds = new Set();
      for (const p of h.cargo) {
        if (!p || !Number.isInteger(p.id) || p.id < 1 || p.id >= h.nextId || cargoIds.has(p.id) || !['ore', 'ice', 'lumen'].includes(p.res) || !['mining', 'salvage'].includes(p.source) || !finite(p.amount) || !finite(p.age) || !finite(p.duration) || p.duration <= 0 || ![p.x, p.y, p.z].every(Number.isFinite)) throw new Error('invalid recovery cargo');
        cargoIds.add(p.id);
      }
      const o = state.operations, e = state.expedition;
      if (!o || !finite(o.shield) || !finite(o.pulseReadyAt) || !Number.isFinite(o.pulseAt) || !Number.isFinite(o.lastHit) || ![o.oreReserve, o.gasReserve].every((v) => Number.isInteger(v) && v >= 20 && v <= 200)) throw new Error('invalid ship operations');
      if (!e || !finite(e.data) || typeof e.calibrated !== 'boolean' || !e.surveys || !Array.isArray(e.claimed) || new Set(e.claimed).size !== e.claimed.length || e.claimed.some((id) => !SS.Expedition.CHARTERS.some((c) => c.id === id))) throw new Error('invalid expedition state');
      for (const [id, s] of Object.entries(e.surveys)) if (!SS.Expedition.SITES[id] || !s || !finite(s.progress) || s.progress > 60 || typeof s.done !== 'boolean' || ![null, 'artifact', 'supplies'].includes(s.choice) || (s.choice && !s.done) || (s.done && s.progress !== 60)) throw new Error('invalid field survey');
      if (e.active !== null && (!e.surveys[e.active] || e.surveys[e.active].done)) throw new Error('invalid active survey');
      for (const r of state.ship.rooms) {
        if (r.tier !== undefined && ![0, 1, 2].includes(r.tier)) throw new Error('invalid refit tier');
        if (r.priority !== undefined && !SS.Operations.PRIORITIES.includes(r.priority)) throw new Error('invalid power priority');
        if (r.refit && (!SS.Operations.UPGRADES[r.type] || r.refit.tier !== (r.tier || 0) + 1 || r.refit.tier > 2 || !finite(r.refit.left) || !finite(r.refit.total) || r.refit.left > r.refit.total)) throw new Error('invalid refit progress');
      }
      for (const p of state.nebula.outposts) if ((p.specialization !== undefined && !['extractor', 'depot'].includes(p.specialization)) || (p.priority !== undefined && !['normal', 'high', 'hold'].includes(p.priority))) throw new Error('invalid outpost orders');
      const g = new Game(state);
      log.info('game-loaded', { time: Math.round(state.time), rooms: state.ship.rooms.length, crew: state.crew.length });
      return g;
    }
  }

  Game.OBJECTIVES = OBJECTIVES;
  Game.SAVE_VERSION = SAVE_VERSION;
  SS.Game = Game;
})();
