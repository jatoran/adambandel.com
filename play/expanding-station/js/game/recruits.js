/*
 * Recruits: how new crew come aboard. Every new crew member arrives on a passenger shuttle that
 * docks at a Docking Bay, so arrivals are visible on the ship and explained in the feed.
 *  - Recruits: while the ship has a free bunk, a working dock, food, decent morale and no swarm,
 *    a timer runs; when it fills, a recruit shuttle is dispatched. The interval grows with crew
 *    size, and the recruit's role fills the ship's biggest staffing gap.
 *  - Survivors: salvage shuttles bring revived survivors home through the same docking flow.
 *
 * State (`state.recruits`): { timer, count, nextId, shuttles: [{ id, kind: recruit|survivor,
 * dockId, phase: approach|docked|depart, t, passengers: [{ role, source, origin }], from, landed }] }.
 * Invariants: passengers become crew exactly once (`landed`), on the dock's front pad tile; a
 * shuttle whose dock is lost re-targets another working dock, or lands its passengers at the
 * bridge through an emergency airlock when no dock is left.
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const B = D.BAL;
  const SUB = D.SUB;
  const log = SS.log.child('recruits');

  const CRAFT = ['prospector skiff', 'ice hauler', 'survey tender', 'courier', 'salvage barge', 'pilgrim ferry'];
  const article = (word) => (/^[aeiou]/i.test(word) ? 'an' : 'a');

  class Recruits {
    constructor(game) {
      this.game = game;
    }

    get st() {
      return this.game.state.recruits;
    }

    static initialState() {
      return { timer: 0, count: 0, nextId: 1, shuttles: [] };
    }

    aboard() {
      return this.game.state.crew.filter((c) => c.status === 'active' || c.status === 'downed').length;
    }

    /* Passengers on shuttles that have not landed yet (they already hold a bunk). */
    incoming() {
      let n = 0;
      for (const sh of this.st.shuttles) if (!sh.landed) n += sh.passengers.length;
      return n;
    }

    freeBunks() {
      return this.game.crew.bedCount() - this.aboard() - this.incoming();
    }

    interval() {
      return this.st.count === 0 ? B.recruitFirst : B.recruitBase + B.recruitPerCrew * this.aboard();
    }

    docks() {
      const g = this.game;
      return g.ship.rooms.filter((r) => r.type === 'dock' && r.status === 'built' && !r.breached && g.nav.isReachable(r));
    }

    /* Whether a recruit can be on the way right now, and if not, why (shown in the HUD). */
    status() {
      const g = this.game;
      const aboard = this.aboard();
      if (aboard + this.incoming() >= B.maxCrew) return { ok: false, reason: 'the crew is at full complement' };
      if (!this.docks().length) return { ok: false, reason: 'needs a working docking bay' };
      if (this.freeBunks() < 1) return { ok: false, reason: 'no free bunk - build Quarters' };
      if (this.st.shuttles.some((s) => s.kind === 'recruit' && !s.landed)) return { ok: false, reason: 'a recruit is already on the way' };
      if (g.state.stock.food < 5) return { ok: false, reason: 'not enough food' };
      if (g.combat.alert) return { ok: false, reason: 'no one docks during a swarm' };
      const crew = g.state.crew.filter((c) => c.status === 'active');
      const morale = crew.length ? crew.reduce((a, c) => a + c.morale, 0) / crew.length : 1;
      if (morale < B.recruitMorale) return { ok: false, reason: 'crew morale is too low' };
      return { ok: true };
    }

    /* Seconds until the next recruit shuttle, or null while recruiting is blocked. */
    eta() {
      return this.status().ok ? Math.max(0, this.interval() - this.st.timer) : null;
    }

    update(dt) {
      const g = this.game;
      this.updateShuttles(dt);
      const s = this.status();
      if (!s.ok) {
        if (s.reason.startsWith('no free bunk') && this.docks().length && !g.state.flags['hint:bunks']) {
          g.state.flags['hint:bunks'] = true;
          g.feed('Recruits are waiting for a free bunk. Build Quarters (Q) to grow the crew.', 'hint');
        }
        return;
      }
      this.st.timer += dt;
      if (this.st.timer < this.interval()) return;
      this.st.timer = 0;
      const role = this.pickRole();
      const craft = g.rand.pick(CRAFT);
      const here = g.nebula.whereName();
      const where = here ? `near ${here}` : 'in open space';
      this.dispatch('recruit', [{ role, source: 'recruit', origin: `Signed on from a passing ${craft} ${where}` }], `${article(craft)} ${craft}`);
    }

    /* Sends a passenger shuttle toward a working dock. */
    dispatch(kind, passengers, from) {
      const g = this.game;
      const dock = this.pickDock();
      const sh = { id: this.st.nextId++, kind, dockId: dock ? dock.id : null, phase: 'approach', t: 0, passengers, from, landed: false };
      this.st.shuttles.push(sh);
      if (kind === 'recruit') {
        this.st.count += 1;
        const role = D.ROLE[passengers[0].role].name.toLowerCase();
        g.feed(`Comms: ${from} is hailing us - ${article(role)} ${role} wants to sign on. Docking shortly.`, 'crew');
      } else {
        g.feed(`Salvage shuttles are bringing ${passengers.length} survivor${passengers.length > 1 ? 's' : ''} home from ${from}.`, 'crew');
      }
      log.info('shuttle-dispatched', { id: sh.id, kind, dock: sh.dockId, passengers: passengers.map((p) => p.role), from });
      return sh;
    }

    pickDock() {
      const docks = this.docks();
      if (!docks.length) return null;
      // Prefer a dock without a visitor already on its pad.
      return docks.find((r) => !this.st.shuttles.some((s) => s.dockId === r.id)) || docks[0];
    }

    updateShuttles(dt) {
      const g = this.game;
      const keep = [];
      for (const sh of this.st.shuttles) {
        sh.t += dt;
        if (sh.dockId !== null && !sh.landed) {
          const dock = g.ship.room(sh.dockId);
          if (!dock || dock.status !== 'built' || dock.breached) {
            const alt = this.pickDock();
            log.warn('shuttle-diverted', { id: sh.id, from: sh.dockId, to: alt ? alt.id : null });
            sh.dockId = alt ? alt.id : null;
            sh.phase = 'approach';
            sh.t = 0;
          }
        }
        if (sh.dockId === null && !sh.landed) {
          this.land(sh, null);
          continue;
        }
        if (sh.phase === 'approach' && sh.t >= B.shuttleApproach) {
          sh.phase = 'docked';
          sh.t = 0;
        } else if (sh.phase === 'docked') {
          if (!sh.landed && sh.t >= 1) this.land(sh, g.ship.room(sh.dockId));
          if (sh.t >= B.shuttleDocked) {
            sh.phase = 'depart';
            sh.t = 0;
          }
        } else if (sh.phase === 'depart' && sh.t >= B.shuttleDepart) continue;
        keep.push(sh);
      }
      this.st.shuttles = keep;
    }

    /* Creates the passengers as crew on the dock's front pad tile (or at the bridge without a dock). */
    land(sh, dock) {
      const g = this.game;
      const at = dock ? this.landTile(dock) : null;
      const ids = [];
      for (const p of sh.passengers) {
        const c = g.crew.create(p.role, { at, near: 'bridge', source: p.source, origin: p.origin });
        ids.push(c.id);
        const where = dock ? 'at the Docking Bay' : 'through an emergency airlock';
        g.feed(`${c.name} (${D.ROLE[c.role].name}) came aboard ${where}. ${p.origin}.`, 'crew', { crew: c.id });
      }
      sh.landed = true;
      g.crew.assignBeds();
      log.info('shuttle-landed', { id: sh.id, kind: sh.kind, dock: dock ? dock.id : null, crew: ids });
      g.emit({ type: 'crew-joined', ids });
    }

    landTile(dock) {
      const nav = this.game.nav;
      for (const ty of [1, 2]) {
        const k = SS.Nav.nodeKey(dock.d, dock.x * SUB + dock.w * SUB - 1, dock.y * SUB + ty);
        if (nav.node(k)) return k;
      }
      const tiles = nav.roomTiles(dock);
      return tiles.length ? tiles[tiles.length - 1] : null;
    }

    /*
     * Role that fills the biggest staffing gap. A role with rooms waiting and nobody to run them
     * counts double; ties go to the role that keeps production running (scientists, botanists,
     * medics first). With every station covered, the role is a weighted random pick.
     */
    pickRole() {
      const g = this.game;
      const ship = g.ship;
      const crew = g.state.crew.filter((c) => c.status === 'active' || c.status === 'downed');
      const have = (role) => crew.filter((c) => c.role === role).length;
      const n = (type) => ship.count(type);
      const want = {
        pilot: 1,
        engineer: 2 + Math.floor(ship.rooms.length / 14),
        botanist: n('hydro') + n('garden') * 0.5,
        scientist: n('lab') + n('sensor') * 0.5,
        medic: n('medbay') ? 1 + Math.floor(crew.length / 10) : crew.length >= 6 ? 1 : 0,
        gunner: n('turret'),
      };
      const order = ['scientist', 'botanist', 'medic', 'engineer', 'gunner', 'pilot'];
      let best = null;
      let bestGap = 0;
      for (const id of order) {
        const n = have(id);
        const gap = want[id] - n + (n === 0 && want[id] >= 1 ? 1 : 0);
        if (gap > bestGap + 1e-6) {
          bestGap = gap;
          best = id;
        }
      }
      if (best) return best;
      return g.rand.pick(['engineer', 'engineer', 'gunner', 'botanist', 'scientist', 'medic', 'pilot']);
    }

    /* Visible shuttle at a dock for the renderer: { phase, k } or null. */
    shuttleAt(dockId) {
      const sh = this.st.shuttles.find((s) => s.dockId === dockId);
      if (!sh) return null;
      const T = sh.phase === 'approach' ? B.shuttleApproach : sh.phase === 'docked' ? B.shuttleDocked : B.shuttleDepart;
      return { phase: sh.phase, k: Math.min(1, sh.t / T), kind: sh.kind, t: sh.t };
    }
  }

  SS.Recruits = Recruits;
})();
