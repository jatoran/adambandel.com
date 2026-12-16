/* Field surveys, one-time discovery choices, expedition charters and the Threshold passage. */
(function () {
  'use strict';
  const SS = window.SS, D = SS.Defs;
  const log = SS.log.child('expedition');
  const SITES = {
    anchorage: { title: 'The lost convoy', story: 'An old convoy beacon still holds a complete set of docking vectors.', artifact: 'Convoy navigation', desc: 'Freighters fly 15% faster.', effect: 'freight', value: 1.15, supply: { ore: 80, alloy: 8 } },
    kessler: { title: 'A vein that sings', story: 'Resonant metal vibrates beneath the shoal. The cutters can learn its frequency.', artifact: 'Resonance cutters', desc: 'Mining lasers cut 15% faster.', effect: 'mining', value: 1.15, supply: { alloy: 24 } },
    rime: { title: 'Seeds in the ice', story: 'Dormant microbes preserve nutrients through centuries of deep cold.', artifact: 'Closed water cycle', desc: 'Hydroponics uses 20% less ice per meal.', effect: 'water', value: 0.8, supply: { ice: 100, food: 60 } },
    eddy: { title: 'The living current', story: 'The cloud folds around a repeating pressure wave. Your engineers can tune the drives to it.', artifact: 'Current harmonics', desc: 'Engine fuel use falls 20%.', effect: 'fuel', value: 0.8, supply: { gas: 140, alloy: 6 } },
    halcyon: { title: 'The Halcyon archive', story: 'A black box carries a survey crew\'s unfinished work, and the questions they left behind.', artifact: 'Shared knowledge', desc: 'Labs generate 20% more research.', effect: 'research', value: 1.2, supply: { alloy: 16, lumen: 25 } },
    shimmer: { title: 'Light under pressure', story: 'A crystal lattice bends the surrounding radiation into a soft, protective shell.', artifact: 'Prismatic shielding', desc: 'Shield capacity rises 25%.', effect: 'shield', value: 1.25, supply: { lumen: 60 } },
    hush: { title: 'The silent observatory', story: 'A derelict receiver listens to the nebula without giving away its presence.', artifact: 'Dark spectrum', desc: 'Ship signature falls 15%.', effect: 'signature', value: 0.85, supply: { alloy: 18, gas: 60 } },
    veil: { title: 'The lantern choir', story: 'Moths coordinate by flashes of light. Their rhythm exposes a weakness in the swarm.', artifact: 'Swarm harmonics', desc: 'Turret bolts deal 20% more damage.', effect: 'weapons', value: 1.2, supply: { alloy: 30, lumen: 30 } },
  };
  const CHARTERS = [
    { id: 'prospector', title: 'Independent prospector', desc: 'Cut 150 ore with ship lasers.', target: 150, metric: (g) => g.state.flags['mined:ore'] || 0, reward: { alloy: 8 }, data: 4 },
    { id: 'courier', title: 'A working supply line', desc: 'Receive 160 resources by freighter.', target: 160, metric: (g) => g.state.flags.delivered || 0, reward: { gas: 70, alloy: 8 }, data: 4 },
    { id: 'cartographer', title: 'Chart the unknown', desc: 'Resolve three field discoveries.', target: 3, metric: (g) => g.expedition.completed(), reward: { alloy: 14 }, data: 10 },
    { id: 'defender', title: 'Keep the Lantern lit', desc: 'Survive three swarms.', target: 3, metric: (g) => g.state.flags.swarmsSurvived || 0, reward: { lumen: 25, alloy: 10 }, data: 6 },
    { id: 'relief', title: 'Relief flotilla', desc: 'Send provisions from a working Docking Bay. Supplies leave immediately.', cost: { food: 60, gas: 20 }, reward: { alloy: 18, lumen: 10 }, data: 8 },
    { id: 'engineers', title: 'The builders\' exchange', desc: 'Supply precision material after founding two outposts.', cost: { alloy: 20 }, target: 2, metric: (g) => g.state.nebula.outposts.length, reward: { ore: 160, gas: 90 }, data: 16 },
  ];
  class Expedition {
    constructor(game) { this.game = game; }
    static initialState() { return { surveys: {}, active: null, data: 0, claimed: [], calibrated: false }; }
    get st() { return this.game.state.expedition; }
    completed() { return Object.values(this.st.surveys).filter((s) => !!s.choice).length; }
    effect(key) {
      let v = 1;
      for (const [id, s] of Object.entries(this.st.surveys)) if (s.choice === 'artifact' && SITES[id].effect === key) v *= SITES[id].value;
      return v;
    }
    fail(action, reason, source) { log.warn('order-rejected', { action, reason, source }); return { ok: false, reason }; }
    range(id) {
      const f = D.FIELD[id], p = this.game.state.nebula.ship;
      return !!f && Math.hypot(f.x - p.x, f.y - p.y) <= f.r + 12;
    }
    sensorPower() {
      return this.game.ship.rooms.reduce((n, r) => n + (r.type === 'sensor' ? this.game.economy.roomPower(r) * (1 + this.game.crew.staffEff(r) * 0.5) : 0), 0);
    }
    surveyCheck(id) {
      const g = this.game;
      if (!SITES[id] || !g.state.nebula.fields[id].discovered) return { ok: false, reason: 'field not discovered' };
      if (this.st.surveys[id] && this.st.surveys[id].done) return { ok: false, reason: 'survey complete: choose a discovery reward' };
      if (!this.range(id)) return { ok: false, reason: 'fly inside this field to survey' };
      if (this.sensorPower() < 0.3) return { ok: false, reason: 'needs a powered Sensor Array' };
      if (g.nebula.speed() > 0.5 || g.nebula.course()) return { ok: false, reason: 'all stop to hold a survey position' };
      return { ok: true };
    }
    start(id, source) {
      const c = this.surveyCheck(id);
      if (!c.ok) return this.fail('survey', c.reason, source);
      if (!this.st.surveys[id]) this.st.surveys[id] = { progress: 0, done: false, choice: null };
      this.st.active = id;
      this.game.state.nebula.ship.prospect = false;
      this.game.feed(`Survey team listening at ${D.FIELD[id].name}. Hold position while the sensors work.`, 'story', { field: id });
      log.info('survey-started', { field: id, source }, SS.log.newOp('survey'));
      return { ok: true };
    }
    rewardCheck(reward) {
      const g = this.game, cap = g.economy.caps();
      for (const [k, n] of Object.entries(reward)) if (g.state.stock[k] + n > cap[k] + 1e-6) return { ok: false, reason: `make room for ${n} ${k} in storage` };
      return { ok: true };
    }
    resolve(id, choice, source) {
      const s = this.st.surveys[id], d = SITES[id];
      if (!d || !s || !s.done || s.choice || !['artifact', 'supplies'].includes(choice)) return this.fail('discovery', 'no unresolved discovery for this choice', source);
      if (choice === 'supplies') {
        const c = this.rewardCheck(d.supply);
        if (!c.ok) return this.fail('discovery', c.reason, source);
        for (const [k, n] of Object.entries(d.supply)) this.game.economy.deposit(k, n);
      }
      s.choice = choice;
      this.st.data += 8;
      this.game.feed(`${d.title}: ${choice === 'artifact' ? d.artifact + ' installed. ' + d.desc : 'supplies recovered.'} +8 survey data.`, 'good', { field: id });
      log.info('discovery-resolved', { field: id, choice, data: this.st.data, source });
      return { ok: true };
    }
    charterCheck(id) {
      const c = CHARTERS.find((x) => x.id === id), g = this.game;
      if (!c || this.st.claimed.includes(id)) return { ok: false, reason: 'charter already claimed or unknown' };
      if (c.metric && c.metric(g) < c.target) return { ok: false, reason: 'charter requirements not yet met' };
      if (c.cost && !g.ship.rooms.some((r) => r.type === 'dock' && g.economy.roomPower(r) >= 0.3)) return { ok: false, reason: 'needs a working Docking Bay' };
      if (!g.economy.canAfford(c.cost)) return { ok: false, reason: 'insufficient supplies for this charter' };
      const cap = g.economy.caps();
      for (const [k, n] of Object.entries(c.reward)) if (g.state.stock[k] - ((c.cost || {})[k] || 0) + n > cap[k] + 1e-6) return { ok: false, reason: `make room for ${n} ${k} in storage` };
      return { ok: true, charter: c };
    }
    claim(id, source) {
      const c = this.charterCheck(id);
      if (!c.ok) return this.fail('charter', c.reason, source);
      const d = c.charter;
      this.game.economy.spend(d.cost);
      for (const [k, n] of Object.entries(d.reward)) this.game.economy.deposit(k, n);
      this.st.data += d.data;
      this.st.claimed.push(id);
      this.game.feed(`Charter fulfilled: ${d.title}. Supplies and ${d.data} survey data received.`, 'good');
      log.info('charter-claimed', { id, cost: d.cost || {}, reward: d.reward, data: d.data, source });
      return { ok: true };
    }
    analyze(source) {
      const g = this.game, id = g.research.current();
      if (!id || !g.research.available(id)) return this.fail('analyze', 'select an unfinished research project', source);
      if (this.st.data < 4) return this.fail('analyze', 'needs 4 survey data', source);
      if (!this.st.calibrated && this.st.data < 16) return this.fail('analyze', '12 survey data are reserved for passage calibration', source);
      if (!g.ship.rooms.some((r) => r.type === 'lab' && g.economy.roomPower(r) >= 0.3)) return this.fail('analyze', 'needs a powered Research Lab', source);
      this.st.data -= 4;
      g.research.add(12);
      log.info('data-analyzed', { tech: id, spent: 4, research: 12, source });
      return { ok: true };
    }
    gateCheck() {
      if (this.st.calibrated) return { ok: true };
      if (!this.game.research.isDone('radshield')) return { ok: false, reason: 'research Radiation Shielding' };
      if (this.completed() < 3) return { ok: false, reason: `resolve ${3 - this.completed()} more field discoveries` };
      if (this.st.data < 12) return { ok: false, reason: 'reserve 12 survey data for calibration' };
      if (this.game.state.stock.alloy < 20) return { ok: false, reason: 'needs 20 alloy for calibration' };
      return { ok: true };
    }
    calibrate(source) {
      if (this.st.calibrated) return this.fail('calibrate', 'passage already calibrated', source);
      const c = this.gateCheck();
      if (!c.ok) return this.fail('calibrate', c.reason, source);
      this.st.data -= 12;
      this.game.economy.spend({ alloy: 20 });
      this.st.calibrated = true;
      this.game.feed('Passage calibrated. The surveyed harmonics and alloy shielding can carry the Lantern through the Threshold.', 'story');
      log.info('passage-calibrated', { surveys: this.completed(), source });
      return { ok: true };
    }
    update(dt) {
      const id = this.st.active;
      if (!id) return;
      const c = this.surveyCheck(id);
      const s = this.st.surveys[id];
      const blocked = c.ok ? null : c.reason;
      if (s.blocked !== blocked) { s.blocked = blocked; log.info(blocked ? 'survey-paused' : 'survey-resumed', { field: id, reason: blocked }); }
      if (!c.ok) return;
      s.progress = Math.min(60, s.progress + dt * Math.min(3, this.sensorPower()));
      if (s.progress >= 60) {
        s.done = true;
        this.st.active = null;
        this.game.feed(`Survey complete: ${SITES[id].title}. Open COMMAND to choose what the crew brings home.`, 'story', { field: id });
        log.info('survey-completed', { field: id });
      }
    }
  }
  Expedition.SITES = SITES;
  Expedition.CHARTERS = CHARTERS;
  SS.Expedition = Expedition;
})();
