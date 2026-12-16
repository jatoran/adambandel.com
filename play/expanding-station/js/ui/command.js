/* Command console: paused decisions, visible requirements and one-time rewards. */
(function () {
  'use strict';
  const SS = window.SS, D = SS.Defs;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const cost = (o) => Object.entries(o || {}).map(([k, v]) => `${v} ${k}`).join(' + ');
  const bar = (value) => `<div class="bar"><i style="width:${Math.max(0, Math.min(100, value * 100))}%"></i></div>`;
  const button = (label, action, id = '', value = '', check = { ok: true }) => `<button class="btn${check.ok ? '' : ' blocked'}" data-cmd="${action}" data-id="${id}" data-value="${value}" ${check.ok ? '' : `disabled title="${esc(check.reason)}"`}>${label}</button>`;
  class Command {
    constructor(hud) {
      this.hud = hud;
      this.tab = 'surveys';
      document.getElementById('btn-command').addEventListener('click', () => this.open());
      document.getElementById('btn-pulse').addEventListener('click', () => {
        const r = this.game.operations.pulse('helm');
        if (!r.ok) hud.toast(r.reason);
      });
      hud.el.modal.addEventListener('click', (e) => this.click(e));
    }
    get game() { return this.hud.game; }
    open(tab) {
      const h = this.hud;
      if (tab) this.tab = tab;
      if (h.modalKind !== 'command') this.resumeSpeed = h.app.speed;
      h.app.setSpeed(0, 'command');
      h.modalKind = 'command'; h.el.modal.hidden = false;
      this.render();
      SS.log.child('hud').info('command-opened', { tab: this.tab });
    }
    close() {
      if (this.resumeSpeed !== undefined) this.hud.app.setSpeed(this.resumeSpeed, 'command-close');
      this.resumeSpeed = undefined;
    }
    update() {
      const g = this.game, op = g.operations, e = g.state.expedition;
      const cap = op.shieldCapacity(), charge = g.state.operations.shield;
      const active = e.active ? e.surveys[e.active] : null;
      let html = cap ? `<div class="kv"><span>SHIELD</span><span>${Math.floor(charge)} / ${Math.floor(cap)}</span></div>${bar(charge / cap)}` : '';
      if (active) html += `<div class="survey-status">SURVEY ${Math.floor(active.progress / 60 * 100)}%${active.blocked ? ' · HOLDING' : ''}</div>`;
      document.getElementById('defense-status').innerHTML = html;
      const pulse = document.getElementById('btn-pulse'), check = op.pulseCheck();
      pulse.hidden = !cap && !g.research.isDone('repulsor');
      pulse.disabled = !check.ok;
      pulse.dataset.tip = check.ok ? 'Scatter and stun all moths for 5 s. Costs 20 shield, 5 gas and 2 lumen. 45 s cooldown.' : check.reason;
      const pending = Object.values(e.surveys).filter((s) => s.done && !s.choice).length;
      document.getElementById('btn-command').textContent = pending ? `COMMAND · ${pending}` : 'COMMAND';
    }
    render() {
      const g = this.game, e = g.expedition, h = this.hud;
      const body = this.tab === 'surveys' ? this.surveys() : this.tab === 'industry' ? this.industry() : this.tab === 'logistics' ? this.logistics() : this.charters();
      const old = h.el.modal.querySelector('.command-body');
      const scroll = old ? old.scrollTop : 0;
      h.el.modal.innerHTML = `<div class="dialog panel command-dialog" role="dialog" aria-modal="true" aria-label="Expedition command">
        <div class="command-heading"><div><div class="panel-title">ESV LANTERN / EXPEDITION CONTROL</div><h2>COMMAND</h2></div><button class="btn" data-act="close">RESUME / ESC</button></div>
        <div class="command-stats"><span><b>${e.completed()}/8</b> discoveries</span><span><b>${Math.floor(e.st.data)}</b> survey data</span><span><b>${Math.floor(g.state.stock.alloy)}</b> alloy</span><span class="paused-note">SIMULATION PAUSED</span></div>
        <nav class="command-tabs" aria-label="Command sections">${[['surveys', 'EXPLORATION'], ['industry', 'SHIP SYSTEMS'], ['logistics', 'SUPPLY LINES'], ['charters', 'CHARTERS']].map(([id, name]) => `<button class="btn${id === this.tab ? ' on' : ''}" data-cmd="tab" data-id="${id}">${name}</button>`).join('')}</nav>
        <div class="command-body">${body}</div></div>`;
      h.el.modal.querySelector('.command-body').scrollTop = scroll;
    }
    surveys() {
      const g = this.game, ex = g.expedition, st = ex.st, gate = ex.gateCheck();
      let html = `<div class="command-brief"><h3>Make the passage your own.</h3><p>Stop inside a field with a powered Sensor Array. A survey takes 60 sensor-seconds; extra arrays and scientists help. Leaving or losing power pauses progress. Each discovery grants 8 data and a permanent benefit or a supply cache.</p></div>`;
      html += `<section class="passage-card"><div><h3>CRIMSON PASSAGE</h3><p>${st.calibrated ? 'Calibration complete. Set course for the Threshold when you are ready.' : `Radiation Shielding · 3 resolved discoveries · 20 alloy · 12 data. ${gate.ok ? 'Ready to calibrate.' : esc(gate.reason) + '.'}`}</p></div>${st.calibrated ? button('SET COURSE', 'course', 'threshold') : button('CALIBRATE', 'calibrate', '', '', gate)}</section>`;
      html += '<div class="command-grid">';
      for (const [id, d] of Object.entries(SS.Expedition.SITES)) {
        const known = g.state.nebula.fields[id].discovered, s = st.surveys[id], c = ex.surveyCheck(id);
        if (!known) { html += '<article class="command-card unknown"><div class="panel-title">UNRESOLVED SIGNAL</div><h3>Beyond sensor range</h3><p>Explore the nebula to locate another field.</p></article>'; continue; }
        const p = g.nebula.courseInfo(D.FIELD[id].x, D.FIELD[id].y);
        html += `<article class="command-card${s && s.choice ? ' completed' : ''}"><div class="panel-title">${esc(D.FIELD[id].name.toUpperCase())} · ${Math.round(p.dist)} CELLS</div><h3>${esc(d.title)}</h3>`;
        if (s && s.done) {
          html += `<p>${esc(d.story)}</p>`;
          if (s.choice) html += `<div class="discovery-result">${s.choice === 'artifact' ? esc(d.artifact) + '<br>' + esc(d.desc) : 'Supplies recovered'}<small>DISCOVERY RESOLVED</small></div>`;
          else {
            const reward = ex.rewardCheck(d.supply);
            html += `<p class="good">+8 data with either choice. This decision is permanent.</p><div class="choice"><b>${esc(d.artifact)}</b><p>${esc(d.desc)}</p>${button('INSTALL BENEFIT', 'resolve', id, 'artifact')}</div><div class="choice"><b>Recover supplies</b><p>${cost(d.supply)}</p>${button('TAKE SUPPLIES', 'resolve', id, 'supplies', reward)}${reward.ok ? '' : `<small>${esc(reward.reason)}</small>`}</div>`;
          }
        } else {
          html += `<p>${s ? `${Math.floor(s.progress / 60 * 100)}% surveyed` : 'A signal worth investigating.'}${st.active === id ? ' · ACTIVE' : ''}</p>${bar(s ? s.progress / 60 : 0)}<div class="row">${button('FLY TO FIELD', 'course', id)}${button(s ? 'RESUME SURVEY' : 'START SURVEY', 'survey', id, '', c)}</div><small>${c.ok ? 'The ship will hold here while the survey runs.' : esc(c.reason)}</small>`;
        }
        html += '</article>';
      }
      return html + '</div>';
    }
    industry() {
      const g = this.game, op = g.operations;
      let html = `<div class="command-brief"><h3>Give each room a purpose.</h3><p>Essential rooms receive power first during shortages. Hydroponics, bunks, lifts, medbays and the bridge always share that tier. Standby stops a room and removes its power draw. Refits add 25% output per level while the room keeps working.</p></div><div class="command-grid"><article class="command-card"><h3>Foundry reserves</h3><p>1 alloy costs 4 ore + 0.5 gas. Foundries only use stock above these reserves. Build a Foundry with A.</p>`;
      for (const k of ['ore', 'gas']) html += `<div class="reserve-row"><b>${k.toUpperCase()} ${op.st[k + 'Reserve']}</b><div class="row">${[20, 60, 100, 160].map((v) => button(`${v}`, 'reserve', k, v)).join('')}</div></div>`;
      html += `</article><article class="command-card"><h3>Survey analysis</h3><p>Spend 4 data for 12 research points on your current project. A powered lab is required. Keep 12 data for passage calibration.</p><p>Current: ${g.research.current() ? esc(D.TECH[g.research.current()].name) : 'No active project'}</p>${button('ANALYZE · 4 DATA', 'analyze')}<h3 class="space-top">Shield network</h3><p>${Math.floor(op.st.shield)} / ${Math.floor(op.shieldCapacity())} charge. Recharges at 1.2/s per emitter after 5 s without a shield hit, using 0.015 lumen per charge.</p><small>${esc(op.pulseCheck().reason || 'Repulsor ready in the helm panel.')}</small></article></div><div class="equipment-list">`;
      for (const r of g.ship.rooms.filter((r) => SS.Operations.UPGRADES[r.type] && r.status === 'built')) {
        const c = op.upgradeCheck(r.id), tier = r.tier || 0;
        html += `<article class="equipment-row"><div><b style="color:${D.TYPE[r.type].color}">${D.TYPE[r.type].name} · Mk ${['I', 'II', 'III'][tier]}</b><small>Deck ${r.d + 1} · Room ${r.id} · ${Math.round(g.economy.roomPower(r) * 100)}% power · +${tier * 25}% ${SS.Operations.UPGRADES[r.type]}</small>${r.type === 'foundry' ? `<small>${op.foundryStatus(r)}</small>` : ''}${r.refit ? `<small>REFIT ${Math.ceil(r.refit.left)} s remaining</small>${bar(1 - r.refit.left / r.refit.total)}` : `<small>${c.ok ? cost(c.cost) + ' · ' + c.time + ' s' : esc(c.reason)}</small>`}</div><div class="equipment-actions"><div class="row">${SS.Operations.PRIORITIES.map((p) => `<button class="btn small${(r.priority || 'normal') === p ? ' on' : ''}" data-cmd="power" data-id="${r.id}" data-value="${p}">${p === 'off' ? 'STANDBY' : p.toUpperCase()}</button>`).join('')}</div><div class="row">${button('REFIT', 'upgrade', r.id, '', c)}${button('LOCATE', 'room', r.id)}</div></div></article>`;
      }
      return html + '</div>';
    }
    logistics() {
      const g = this.game;
      let html = '<div class="command-brief"><h3>Build a network that can keep up.</h3><p>Freighters favor stock close to the ship and resources with free storage. High priority triples a route\'s score; hold stops new dispatches. Specializations cost 12 alloy + 30 ore and are permanent. A Docking Bay is required.</p></div><div class="command-grid">';
      if (!g.state.nebula.outposts.length) html += '<article class="command-card"><h3>No supply lines yet</h3><p>Build an Outpost Pod (P), fly within 60 cells of a lode, and plant it. Each Docking Bay supplies one freighter.</p></article>';
      for (const o of g.state.nebula.outposts) {
        const l = g.outposts.lode(o.lodeId), d = g.nebula.courseInfo(l.x, l.y).dist;
        const freighters = g.state.nebula.freighters.filter((f) => f.outpostId === o.id);
        html += `<article class="command-card"><div class="panel-title">${D.FIELD[l.fid].name.toUpperCase()} · LEVEL ${o.level}</div><h3>${D.RES_INFO[o.res].name} ${o.specialization === 'extractor' ? 'extractor' : o.specialization === 'depot' ? 'depot' : 'outpost'}</h3><p>${Math.floor(o.stock)} / ${g.outposts.cap(o)} stored · +${(g.outposts.rate(o) * 60).toFixed(1)}/min<br>${Math.round(d)} cells from ship · ${freighters.length} assigned freighter${freighters.length === 1 ? '' : 's'}</p>${bar(o.stock / g.outposts.cap(o))}<div class="row">${['normal', 'high', 'hold'].map((p) => `<button class="btn${(o.priority || 'normal') === p ? ' on' : ''}" data-cmd="freight" data-id="${o.id}" data-value="${p}">${p.toUpperCase()}</button>`).join('')}</div>`;
        if (!o.specialization) html += `<p>Choose a permanent specialization:</p><div class="row">${button('EXTRACTOR · +50% YIELD', 'specialize', o.id, 'extractor')}${button('DEPOT · 3x STORAGE', 'specialize', o.id, 'depot')}</div>`;
        html += '</article>';
      }
      html += '</div><div class="equipment-list">';
      for (const f of g.state.nebula.freighters) html += `<div class="equipment-row"><b>FREIGHTER ${f.id}</b><span>${esc(f.state.toUpperCase())} · ${f.amount ? Math.floor(f.amount) + ' ' + f.res : 'empty hold'}</span></div>`;
      return html + '</div>';
    }
    charters() {
      const g = this.game;
      let html = '<div class="command-brief"><h3>An expedition with more than one objective.</h3><p>Charters reward a working ship and offer supply exchanges. Rewards are claimed once. Full holds never destroy a charter reward: make space, then claim it.</p></div><div class="command-grid">';
      for (const d of SS.Expedition.CHARTERS) {
        const done = g.state.expedition.claimed.includes(d.id), c = g.expedition.charterCheck(d.id), p = d.metric ? d.metric(g) : null;
        html += `<article class="command-card${done ? ' completed' : ''}"><div class="panel-title">${done ? 'FULFILLED' : 'EXPEDITION CHARTER'}</div><h3>${esc(d.title)}</h3><p>${esc(d.desc)}</p>${p === null ? '' : `${bar(p / d.target)}<small>${Math.floor(Math.min(p, d.target))} / ${d.target}</small>`}${d.cost ? `<p>Contribution: ${cost(d.cost)}</p>` : ''}<p class="good">Reward: ${cost(d.reward)} + ${d.data} data</p>${done ? '' : button('FULFILL CHARTER', 'claim', d.id, '', c) + (c.ok ? '' : `<small>${esc(c.reason)}</small>`)}</article>`;
      }
      return html + '</div>';
    }
    click(e) {
      const b = e.target.closest('[data-cmd]');
      if (!b || b.disabled) return;
      const a = b.dataset.cmd, id = b.dataset.id, v = b.dataset.value, g = this.game, h = this.hud;
      let r = null;
      if (a === 'tab') { this.tab = id; this.render(); return; }
      if (a === 'reserve') r = g.operations.setReserve(id, Number(v), 'command');
      else if (a === 'power') { r = g.operations.setPriority(Number(id), v, 'command'); }
      else if (a === 'upgrade') r = g.operations.upgrade(Number(id), 'command');
      else if (a === 'analyze') r = g.expedition.analyze('command');
      else if (a === 'calibrate') r = g.expedition.calibrate('command');
      else if (a === 'resolve') r = g.expedition.resolve(id, v, 'command');
      else if (a === 'claim') r = g.expedition.claim(id, 'command');
      else if (a === 'freight') r = g.outposts.setPriority(Number(id), v, 'command');
      else if (a === 'specialize') r = g.outposts.specialize(Number(id), v, 'command');
      else if (a === 'survey') { r = g.expedition.start(id, 'command'); if (r.ok) { h.closeModal(); return; } }
      else if (a === 'course') { r = g.setCourseTo({ kind: 'field', id }, 'command'); if (r.ok) { h.closeModal(); h.pingCourse(); return; } }
      else if (a === 'room') { const room = g.ship.room(Number(id)); if (room) { h.closeModal(); h.app.selection = { kind: 'room', id: room.id }; h.app.setDeck(room.d, 'command'); h.app.zoomPreset('ship', 'command'); } return; }
      if (r && !r.ok) h.toast(r.reason);
      this.render();
    }
  }
  SS.Command = Command;
})();
