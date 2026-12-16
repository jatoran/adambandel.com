/*
 * Research: one active technology at a time; labs add research points (RP) to it.
 * State (`state.research`): { done: [ids], current: id|null, progress: { [id]: rp } }.
 * Completed technologies feed `game.mods`, the single source of tech-derived modifiers.
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const log = SS.log.child('research');

  class Research {
    constructor(game) {
      this.game = game;
    }

    get st() {
      return this.game.state.research;
    }

    static initialState() {
      return { done: [], current: null, progress: {} };
    }

    isDone(id) {
      return this.st.done.includes(id);
    }

    available(id) {
      const t = D.TECH[id];
      if (!t || this.isDone(id)) return false;
      return (t.requires || []).every((r) => this.isDone(r));
    }

    current() {
      return this.st.current;
    }

    progressOf(id) {
      return this.st.progress[id] || 0;
    }

    select(id, source) {
      if (id !== null && !this.available(id)) return { ok: false, reason: 'not available' };
      this.st.current = id;
      log.info('research-selected', { id, source });
      return { ok: true };
    }

    add(rp) {
      const id = this.st.current;
      if (!id) return;
      this.st.progress[id] = (this.st.progress[id] || 0) + rp;
      const t = D.TECH[id];
      if (this.st.progress[id] >= t.cost) this.complete(id);
    }

    complete(id) {
      const g = this.game;
      if (this.isDone(id)) return;
      this.st.done.push(id);
      this.st.progress[id] = D.TECH[id].cost;
      this.st.current = null;
      const hpBefore = g.mods.hull;
      g.recomputeMods();
      if (g.mods.hull !== hpBefore) {
        for (const r of g.ship.rooms) r.hp *= g.mods.hull / hpBefore;
      }
      g.feed(`Research complete: ${D.TECH[id].name}. ${D.TECH[id].desc}`, 'good');
      log.info('research-complete', { id });
      // Auto-continue with the cheapest available technology so labs never idle silently.
      const next = D.TECHS.filter((t) => this.available(t.id)).sort((a, b) => a.cost - b.cost)[0];
      if (next) this.st.current = next.id;
    }

    static mods(done) {
      const has = (id) => done.includes(id);
      return {
        scanners: has('scanners'),
        hydro: has('spectra') ? 1.35 : 1,
        lenses: has('lenses'),
        tethers: has('tethers'),
        targeting: has('targeting'),
        hull: has('hull') ? 1.5 : 1,
        drills: has('drills'),
        capacitors: has('capacitors'),
        radshield: has('radshield'),
      };
    }
  }

  SS.Research = Research;
})();
