/*
 * DOM HUD: resources, time and zoom controls, alert banner, objectives, crew roster, the helm
 * (course, speed, throttle, all stop, prospecting, and a scope that mirrors the main view), the
 * inspector (room / crew / field / body: rocks, lodes and their outposts, wrecks), event feed, deck
 * selector, build bar with its side info panel, research and menu dialogs, outcome screen,
 * tooltips and canvas labels.
 * HUD tooltips open beside their element (below it, or above it near the bottom of the screen),
 * never on top of it; build bar details show in the panel to the right of the bar.
 *
 * Every player action goes through App / Game methods (which validate and log); the HUD only
 * renders state. Panels with buttons split into a static part (rebuilt when its structure key
 * changes) and a dynamic part (numbers and bars, rebuilt freely) so clicks are never lost.
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const B = D.BAL;
  const { clamp } = SS.util;
  const log = SS.log.child('hud');

  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const fmt = (v) => (v >= 100 ? Math.floor(v).toString() : v >= 10 ? Math.floor(v).toString() : (Math.floor(v * 10) / 10).toString());
  const pct = (v) => Math.round(clamp(v, 0, 1) * 100) + '%';
  const perMin = (v) => (v >= 0 ? '+' : '') + (v * 60).toFixed(Math.abs(v * 60) < 10 ? 1 : 0) + '/min';

  class HUD {
    constructor(app) {
      this.app = app;
      const $ = (id) => document.getElementById(id);
      this.el = {
        resources: $('resources'),
        alert: $('alert'),
        objectives: $('objectives'),
        crewList: $('crew-list'),
        crewCount: $('crew-count'),
        inspector: $('inspector'),
        feed: $('feed'),
        hint: $('hint'),
        decks: $('decks'),
        build: $('buildbar'),
        buildRow: $('build-row'),
        buildInfo: $('build-info'),
        modal: $('modal'),
        tooltip: $('tooltip'),
        toast: $('toast'),
        fatal: $('fatal'),
        labels: $('labels'),
        region: $('region-line'),
        shipName: $('ship-name'),
        helm: $('helm'),
        helmStatus: $('helm-status'),
        helmInfo: $('helm-info'),
        scope: $('scope'),
      };
      this.insStatic = this.el.inspector.querySelector('.insp-static');
      this.insDyn = this.el.inspector.querySelector('.insp-dyn');
      this.timers = { res: 0, crew: 0, ins: 0, build: 0, obj: 0, helm: 0 };
      this.coursePing = 0;
      this.crewRows = new Map();
      this.modButtons = new Map();
      this.labelEls = new Map();
      this.feedEls = [];
      this.modalKind = null;
      this.toastTimer = 0;
      this.tipOwner = null;
      this.buildHover = null;
      SS.Icons.roomIcon(document.querySelector('.brand-mark'), 'bridge', '#5ef2ff');
      this.buildResources();
      this.buildBuildbar();
      this.bind();
      this.command = new SS.Command(this);
    }

    get game() {
      return this.app.game;
    }

    /* ---------- construction ---------- */

    buildResources() {
      const el = this.el.resources;
      el.innerHTML = '';
      this.resEls = {};
      const add = (id, icon, tip) => {
        const d = document.createElement('div');
        d.className = 'res';
        d.dataset.tip = tip;
        const cv = document.createElement('canvas');
        cv.width = 10;
        cv.height = 10;
        SS.Icons.resIcon(cv, icon);
        d.appendChild(cv);
        const t = document.createElement('div');
        t.innerHTML = '<div class="rv">0</div><div class="rr"></div>';
        d.appendChild(t);
        el.appendChild(d);
        this.resEls[id] = { root: d, v: t.querySelector('.rv'), r: t.querySelector('.rr') };
      };
      for (const r of D.RES) add(r, r, `${D.RES_INFO[r].name}: ${D.RES_INFO[r].desc}`);
      const sep = document.createElement('div');
      sep.className = 'res-sep';
      el.appendChild(sep);
      add('power', 'power', 'Power: generation / demand. During shortages, essential rooms receive power first. Set equipment priorities in COMMAND (Z).');
      add('crew', 'crew', 'Crew aboard / bunks. New crew arrive by shuttle at the Docking Bay while there is a free bunk.');
      add('signal', 'signal', 'Signature: how brightly the ship shines. Moths come faster for bright ships. Dark globules hide you; nests amplify you.');
      const sig = this.resEls.signal;
      sig.bars = document.createElement('div');
      sig.bars.className = 'sigbar';
      sig.bars.innerHTML = '<i></i><i></i><i></i><i></i>';
      sig.r.replaceWith(sig.bars);
    }

    buildBuildbar() {
      const el = this.el.build;
      el.innerHTML = '';
      for (const t of D.ROOM_TYPES) {
        if (!t.buildable) continue;
        const b = document.createElement('button');
        b.className = 'mod';
        b.style.setProperty('--mod-color', t.color);
        const cv = document.createElement('canvas');
        cv.width = 16;
        cv.height = 16;
        SS.Icons.roomIcon(cv, t.id, t.color);
        b.appendChild(cv);
        const name = document.createElement('span');
        name.className = 'name';
        name.textContent = t.name;
        b.appendChild(name);
        const cost = document.createElement('span');
        cost.className = 'cost';
        cost.textContent = Object.entries(t.cost).map(([k, v]) => `${v} ${k}`).join(' + ');
        b.appendChild(cost);
        const key = document.createElement('span');
        key.className = 'key';
        key.textContent = t.key;
        b.appendChild(key);
        b.dataset.type = t.id;
        b.addEventListener('click', () => this.app.togglePlacement(t.id, 'buildbar'));
        el.appendChild(b);
        this.modButtons.set(t.id, b);
      }
      el.addEventListener('mouseover', (e) => {
        const b = e.target.closest('.mod');
        const id = b ? b.dataset.type : null;
        if (id !== this.buildHover) {
          this.buildHover = id;
          this.renderBuildInfo();
        }
      });
      el.addEventListener('mouseleave', () => {
        this.buildHover = null;
        this.renderBuildInfo();
      });
    }

    /* Details for the hovered build button (or the room being placed), in the panel right of the bar. */
    renderBuildInfo() {
      const app = this.app;
      const el = this.el.buildInfo;
      const typeId = this.buildHover || (app.placement && app.placement.typeId) || null;
      if (!typeId || !app.detail) {
        el.hidden = true;
        this.buildInfoHtml = null;
        return;
      }
      const html = this.buildInfoFor(typeId);
      if (html !== this.buildInfoHtml) {
        el.innerHTML = html;
        this.buildInfoHtml = html;
        const cv = el.querySelector('canvas[data-icon]');
        if (cv) SS.Icons.roomIcon(cv, typeId, D.TYPE[typeId].color);
      }
      el.hidden = false;
      // Beside the bar when it fits, otherwise above the bar's right end; never over the buttons.
      const row = this.el.buildRow.getBoundingClientRect();
      el.classList.toggle('above', row.right + 8 + el.offsetWidth > window.innerWidth - 8);
    }

    buildInfoFor(typeId) {
      const g = this.game;
      const app = this.app;
      const t = D.TYPE[typeId];
      const stock = g.state.stock;
      const cost =
        Object.entries(t.cost)
          .map(([k, v]) => {
            const have = stock[k] || 0;
            return `<span class="${have < v ? 'short' : ''}">${v} ${D.RES_INFO[k].name.toLowerCase()}${have < v ? ` (have ${Math.floor(have)})` : ''}</span>`;
          })
          .join(' + ') || 'free';
      const facts = [];
      if (t.gen) facts.push(['Power', `+${t.gen}${t.id === 'reactor' ? ' (burns gas)' : ''}`]);
      if (t.power) facts.push(['Power draw', `${t.power}${t.id === 'turret' ? ` (+${B.turretFirePower} firing)` : ''}`]);
      const work = t.slots.filter((s) => s.kind === 'work');
      if (work.length) facts.push(['Stations', `${work.length} ${D.ROLE[work[0].role].name.toLowerCase()}${work.length > 1 ? 's' : ''}`]);
      if (t.beds) facts.push(['Bunks', t.beds]);
      if (t.storage) facts.push(['Storage', `+${t.storage} of each resource`]);
      if (t.thrust) facts.push(['Thrust', t.thrust]);
      facts.push(['Mass', t.mass]);
      let rule;
      if (t.id === 'lift') rule = 'Joins a corridor. Stack it directly on or under another lift to link two decks.';
      else if (t.circulation) rule = 'Joins corridors, lifts or the bridge. Rooms open onto it through doorways.';
      else rule = 'Must open onto a corridor or lift, or extend a room of the same type (they merge into one hall).';
      const lane = { back: 'Needs 3 empty cells behind it.', front: 'Needs 3 empty cells in front of it.', up: 'Needs open sky above it.' }[t.lanes ? t.lanes[0] : ''] || '';
      const deck = app.viewDeck;
      const n = app.candidateCount(typeId, deck);
      const spots = n ? `<span class="ok">${n} valid spot${n > 1 ? 's' : ''} on deck ${deck + 1}</span>` : `<span class="short">No valid spot on deck ${deck + 1}</span>`;
      return (
        `<div class="bi-head"><canvas width="16" height="16" data-icon="${t.id}"></canvas><div><div class="bi-name" style="color:${t.color}">${esc(t.name.toUpperCase())}</div>` +
        `<div class="bi-sub">${t.w}x${t.h}${t.decks > 1 ? ' · 2 DECKS TALL' : ''} · KEY ${t.key}</div></div></div>` +
        `<div class="bi-cost">${cost}</div><div class="bi-desc">${esc(t.desc)}</div>` +
        facts.map(([k, v]) => kv(k, v)).join('') +
        `<div class="bi-rule">${esc(rule)}${lane ? ' ' + esc(lane) : ''}</div><div class="bi-spots">${spots}</div>`
      );
    }

    bind() {
      const app = this.app;
      document.getElementById('speeds').addEventListener('click', (e) => {
        const b = e.target.closest('[data-speed]');
        if (b) app.setSpeed(parseInt(b.dataset.speed, 10), 'button');
      });
      document.getElementById('zooms').addEventListener('click', (e) => {
        const b = e.target.closest('[data-zoom]');
        if (b) app.zoomPreset(b.dataset.zoom, 'button');
      });
      this.el.helm.addEventListener('click', (e) => this.onHelmClick(e));
      this.el.helm.addEventListener('click', (e) => {
        const b = e.target.closest('[data-order]');
        if (!b) return;
        const r = this.game.harvest.setOrder(b.dataset.order, 'helm');
        if (!r.ok) this.toast(r.reason);
        this.timers.helm = 0;
      });
      this.el.scope.addEventListener('click', () => app.zoomPreset(app.zoomClass === 'chart' ? 'ship' : 'region', 'scope'));
      document.getElementById('btn-research').addEventListener('click', () => this.openResearch());
      document.getElementById('btn-menu').addEventListener('click', () => this.openMenu());
      this.el.decks.addEventListener('click', (e) => {
        const b = e.target.closest('[data-deck]');
        if (b) app.setDeck(parseInt(b.dataset.deck, 10), 'button');
      });
      this.el.crewList.addEventListener('click', (e) => {
        const row = e.target.closest('.crew-row');
        if (row) app.selectCrew(parseInt(row.dataset.id, 10), 'roster', true);
      });
      this.el.inspector.addEventListener('click', (e) => this.onInspectorClick(e));
      this.el.modal.addEventListener('click', (e) => this.onModalClick(e));
      this.el.modal.addEventListener('input', (e) => this.onModalInput(e));
      this.el.feed.addEventListener('click', (e) => {
        const f = e.target.closest('.fi');
        if (!f || !f.dataset.refs) return;
        const refs = JSON.parse(f.dataset.refs);
        if (refs.crew) app.selectCrew(refs.crew, 'feed', true);
        else if (refs.room) app.selectRoom(refs.room, 'feed', true);
        else if (refs.field) app.selectField(refs.field, 'feed');
      });
      document.getElementById('hud').addEventListener('mouseover', (e) => {
        const t = e.target.closest('[data-tip]');
        if (t && t !== this.tipOwner) {
          this.tipOwner = t;
          if (t.dataset.tip) this.showTipNear(t.getBoundingClientRect(), `<div class="tt-desc" style="color:var(--text)">${esc(t.dataset.tip)}</div>`);
          else this.hideTip('dom');
        } else if (!t && this.tipOwner) {
          this.tipOwner = null;
          this.hideTip('dom');
        }
      });
    }

    /* ---------- per-frame update ---------- */

    update(dt) {
      for (const k of Object.keys(this.timers)) this.timers[k] -= dt;
      if (this.timers.res <= 0) {
        this.timers.res = 0.25;
        this.refreshResources();
        this.refreshAlert();
        this.refreshControls();
      }
      if (this.timers.crew <= 0) {
        this.timers.crew = 0.4;
        this.refreshCrew();
      }
      if (this.timers.ins <= 0) {
        this.timers.ins = 0.25;
        this.refreshInspector();
      }
      if (this.timers.build <= 0) {
        this.timers.build = 0.5;
        this.refreshBuildbar();
        this.refreshDecks();
        this.refreshHint();
      }
      if (this.timers.obj <= 0) {
        this.timers.obj = 1;
        this.refreshObjectives();
        this.ageFeed();
        if (this.modalKind === 'research') this.renderResearch();
      }
      if (this.timers.helm <= 0) {
        this.timers.helm = 0.2;
        this.refreshHelm();
        this.command.update();
      }
      this.coursePing = Math.max(0, this.coursePing - dt);
      this.drawScope();
      this.refreshLabels();
    }

    refreshResources() {
      const g = this.game;
      const s = g.state.stock;
      const caps = g.economy.caps();
      const rates = this.rates();
      for (const r of D.RES) {
        const e = this.resEls[r];
        e.v.textContent = fmt(s[r]);
        const rate = rates[r] || 0;
        e.r.textContent = Math.abs(rate) < 0.0005 ? `cap ${caps[r]}` : perMin(rate);
        e.r.className = 'rr' + (rate > 0.0005 ? ' pos' : rate < -0.0005 ? ' neg' : '');
        e.root.classList.toggle('low', s[r] < (r === 'gas' ? D.BAL.gasReserve + 5 : 10));
        e.root.classList.toggle('full', s[r] >= caps[r] - 0.5);
      }
      const p = this.resEls.power;
      p.v.textContent = `${Math.round(g.economy.powerGen)}/${Math.round(g.economy.powerUse)}`;
      p.r.textContent = g.economy.powerRatio < 1 ? `BROWNOUT ${pct(g.economy.powerRatio)}` : 'stable';
      p.r.className = 'rr' + (g.economy.powerRatio < 1 ? ' neg' : '');
      p.root.classList.toggle('low', g.economy.powerRatio < 0.7);
      const c = this.resEls.crew;
      const aboard = g.state.crew.filter((x) => x.status === 'active' || x.status === 'downed').length;
      c.v.textContent = `${aboard}/${g.crew.bedCount()}`;
      const rs = g.recruits.status();
      const eta = g.recruits.eta();
      const inbound = g.recruits.incoming();
      c.r.textContent = inbound ? `${inbound} docking` : eta !== null ? `recruit ${clock(eta)}` : 'aboard / bunks';
      c.r.className = 'rr' + (inbound || eta !== null ? ' pos' : '');
      c.root.dataset.tip = `Crew aboard / bunks. New crew arrive by shuttle at the Docking Bay. ${inbound ? 'A shuttle is docking now.' : rs.ok ? `Next recruit in about ${clock(eta)}.` : `Recruiting paused: ${rs.reason}.`}`;
      c.root.classList.toggle('low', aboard > g.crew.bedCount());
      const sig = this.resEls.signal;
      const tier = SS.Combat.tier(g.combat.signature);
      sig.v.textContent = tier.name;
      sig.v.style.color = tier.color;
      const n = tier.id === 'dim' ? 1 : tier.id === 'glowing' ? 2 : tier.id === 'bright' ? 3 : 4;
      [...sig.bars.children].forEach((b, i) => (b.style.background = i < n ? tier.color : ''));
      const here = g.nebula.whereName();
      const crs = g.nebula.course();
      const where = crs && crs.label ? `en route to ${crs.label}` : here || 'open space';
      const line = `${D.REGION.name.toUpperCase()} · ${where.toUpperCase()}`;
      if (this.el.region.textContent !== line) this.el.region.textContent = line;
    }

    /* Net flow per second: production, mining and scooping (smoothed), engine burn, crew meals, and outpost yields. */
    rates() {
      const g = this.game;
      const r = Object.assign({}, g.economy.rates);
      const crewAboard = g.state.crew.filter((c) => c.status === 'active' || c.status === 'downed').length;
      // Each meal eats 1 food and restores 0.75 satiation.
      r.food = (r.food || 0) - (crewAboard * B.foodDecay) / 0.75;
      for (const [k, v] of Object.entries(g.harvest.rates)) r[k] = (r[k] || 0) + v;
      for (const [k, v] of Object.entries(g.operations.rates)) r[k] = (r[k] || 0) + v;
      r.gas = (r.gas || 0) - (g.nebula.moving() ? g.nebula.burnRate || 0 : 0);
      // Remote outpost stock is not income aboard until a freighter unloads.
      return r;
    }

    refreshControls() {
      const app = this.app;
      for (const b of document.querySelectorAll('#speeds [data-speed]')) b.classList.toggle('on', parseInt(b.dataset.speed, 10) === app.speed);
      const z = app.zoomClass;
      const local = app.level.u === 16;
      for (const b of document.querySelectorAll('#zooms [data-zoom]')) b.classList.toggle('on', b.dataset.zoom === 'ship' ? z === 'ship' : b.dataset.zoom === 'local' ? z === 'near' && local : z === 'chart');
      document.body.dataset.zoom = z;
    }

    refreshAlert() {
      const g = this.game;
      const st = g.state.combat;
      let text = '';
      let cls = '';
      if (st.incoming) text = `MOTH SWARM INBOUND · CONTACT IN ${Math.ceil(st.incoming.t)} S · BATTLE STATIONS`;
      else if (st.creatures.length) text = `SWARM ATTACKING · ${st.creatures.length} ${st.creatures.length === 1 ? 'MOTH' : 'MOTHS'}`;
      else if (g.nebula.inStorm()) {
        text = g.mods.capacitors ? 'ION STORM · CAPACITORS CHARGING' : 'ION STORM · SENSORS AND TURRETS DISRUPTED';
        cls = 'storm';
      }
      const el = this.el.alert;
      el.hidden = !text;
      if (text && el.textContent !== text) el.textContent = text;
      el.className = cls;
    }

    refreshObjectives() {
      const list = this.game.objectives();
      const open = list.filter((o) => !o.done).slice(0, 3);
      const recent = list.filter((o) => o.done).slice(-1);
      const items = recent.concat(open);
      let html = '<div class="panel-title">OBJECTIVES</div>';
      if (!open.length) html += '<div class="obj"><span class="box"></span><span>The Azure Rim is behind you. Keep building, or start a new voyage.</span></div>';
      for (const o of items) {
        const active = o === open[0];
        const progress = o.id === 'mine' && active ? `<div class="bar"><i style="width:${Math.min(100, (this.game.state.flags['mined:ore'] || 0) / 60 * 100)}%"></i></div><div class="oh">${Math.floor(this.game.state.flags['mined:ore'] || 0)} / 60 ore recovered</div>` : '';
        html += `<div class="obj${o.done ? ' done' : ''}" title="${esc(o.hint)}"><span class="box"></span><span>${esc(o.title)}${active ? `<div class="oh">${esc(o.hint)}</div>${progress}` : ''}</span></div>`;
      }
      if (html !== this.lastObj) {
        this.el.objectives.innerHTML = html;
        this.lastObj = html;
      }
    }

    /* ---------- crew roster ---------- */

    refreshCrew() {
      const g = this.game;
      const list = g.state.crew.slice().sort((a, b) => rank(a) - rank(b) || a.id - b.id);
      const sig = list.map((c) => c.id + c.status + c.role).join(',');
      if (sig !== this.crewSig) {
        this.crewSig = sig;
        this.el.crewList.innerHTML = '';
        this.crewRows.clear();
        for (const c of list) {
          const row = document.createElement('div');
          row.className = 'crew-row';
          row.dataset.id = c.id;
          const cv = document.createElement('canvas');
          cv.className = 'portrait';
          cv.width = 20;
          cv.height = 20;
          SS.Sprites.drawPortrait(cv, c);
          row.appendChild(cv);
          const main = document.createElement('div');
          main.className = 'cr-main';
          const role = D.ROLE[c.role];
          main.innerHTML = `<div class="cr-name">${esc(c.name)}<span class="cr-role" style="color:${role.trim}">${role.name.toUpperCase()}</span><span class="cr-new">NEW</span></div><div class="cr-act"></div><div class="cr-bars"><div class="mbar"><i style="background:#ff5a6e"></i></div><div class="mbar"><i style="background:#a6f06a"></i></div><div class="mbar"><i style="background:#8aa0ff"></i></div><div class="mbar"><i style="background:#ffd84a"></i></div></div>`;
          row.appendChild(main);
          this.el.crewList.appendChild(row);
          const bars = main.querySelectorAll('.mbar i');
          this.crewRows.set(c.id, { row, act: main.querySelector('.cr-act'), bars });
          row.dataset.tip = '';
        }
      }
      const sel = this.app.selection;
      for (const c of list) {
        const r = this.crewRows.get(c.id);
        if (!r) continue;
        const act = g.crew.activity(c);
        if (r.act.textContent !== act) r.act.textContent = act;
        r.bars[0].style.width = pct(c.health / c.maxHealth);
        r.bars[1].style.width = pct(c.food);
        r.bars[2].style.width = pct(c.rest);
        r.bars[3].style.width = pct(c.morale);
        r.row.classList.toggle('sel', !!(sel && sel.kind === 'crew' && sel.id === c.id));
        r.row.classList.toggle('downed', c.status === 'downed');
        r.row.classList.toggle('dead', c.status === 'dead');
        r.row.classList.toggle('new', c.status === 'active' && g.crew.isNew(c, 90));
      }
      const aboard = list.filter((c) => c.status === 'active' || c.status === 'downed').length;
      const inbound = g.recruits.incoming();
      this.el.crewCount.textContent = `${aboard} ABOARD${inbound ? ` · ${inbound} DOCKING` : ''}`;
    }

    /* ---------- inspector ---------- */

    refreshInspector() {
      const app = this.app;
      let spec = null;
      const sel = app.selection;
      try {
        if (sel && sel.kind === 'room') spec = this.roomSpec(sel.id);
        else if (sel && sel.kind === 'crew') spec = this.crewSpec(sel.id);
        else if (sel && sel.kind === 'field') spec = this.fieldSpec(sel.id);
        else if (sel && sel.kind === 'body') spec = this.bodySpec(sel.id);
      } catch (err) {
        log.error('inspector-failed', { message: err.message, stack: err.stack });
      }
      this.el.inspector.hidden = !spec;
      if (!spec) {
        this.insKey = null;
        return;
      }
      if (spec.key !== this.insKey) {
        this.insKey = spec.key;
        this.insStatic.innerHTML = spec.stat;
        if (spec.after) spec.after(this.insStatic);
      }
      if (spec.dyn !== this.insDynHtml) {
        this.insDynHtml = spec.dyn;
        this.insDyn.innerHTML = spec.dyn;
      }
    }

    roomSpec(id) {
      const g = this.game;
      const room = g.ship.room(id);
      if (!room) {
        this.app.selection = null;
        return null;
      }
      const type = D.TYPE[room.type];
      const max = g.ship.maxHp(room.type);
      const built = room.status === 'built';
      const reach = g.nav.isReachable(room);
      let status;
      let cls = 'good';
      if (!built) {
        const builders = g.state.crew.filter((c) => c.task && c.task.kind === 'build' && c.task.roomId === room.id);
        status = `UNDER CONSTRUCTION ${pct(room.progress)}${builders.length ? ' · ' + builders.map((c) => c.name.split(' ')[0]).join(', ') : ' · AWAITING BUILDERS'}`;
        cls = 'warn';
      } else if (room.breached) {
        status = 'HULL BREACHED · OFFLINE';
        cls = 'bad';
      } else if (!reach) {
        status = 'UNREACHABLE · NO WALKWAY OR LIFT LEADS HERE';
        cls = 'warn';
      } else if (room.hp < max - 0.5) {
        status = `DAMAGED · HULL ${Math.round(room.hp)}/${max}`;
        cls = 'warn';
      } else if (room.priority === 'off') {
        status = 'STANDBY · POWER OFF'; cls = 'warn';
      } else if (g.economy.roomPower(room) < 1 && type.power > 0) {
        status = `BROWNOUT · ${pct(g.economy.roomPower(room))} POWER`;
        cls = 'warn';
      } else status = 'OPERATIONAL';
      const refund = !built ? (room.progress > 0 ? 75 : 100) : 50;
      const canRemove = g.ship.canRemove(room);
      let actions = '';
      if (built && SS.Operations.UPGRADES[room.type]) actions += '<button class="btn primary" data-act="systems">POWER / REFIT</button>';
      if (room.type !== 'bridge') {
        actions += `<button class="btn danger small" data-act="remove" ${canRemove.ok ? '' : `disabled data-tip="${esc(canRemove.reason)}"`}>${built ? 'DEMOLISH' : 'CANCEL'} (${refund}% REFUND)</button>`;
      }
      let extra = '';
      let extraKey = '';
      if (room.type === 'laser' && built) {
        const f = room.filter || 'any';
        const tips = { any: 'Cut the nearest rock, ice or crystal.', hold: 'Hold fire: cut nothing, sparing the bodies around the ship.' };
        const names = { any: 'ANYTHING', hold: 'HOLD FIRE' };
        extra = '<div class="ins-sec"><div class="panel-title">CUT</div><div class="roles">' + SS.Harvest.FILTERS.map((x) => `<button class="btn${x === f ? ' on' : ''}" data-act="filter" data-filter="${x}" data-tip="${tips[x] || `Cut only bodies that yield ${x}.`}">${names[x] || x.toUpperCase()}</button>`).join('') + '</div></div>';
        extraKey = f;
      }
      if (room.type === 'pod' && built) {
        const list = g.outposts.lodesNear().slice(0, 6);
        extra = '<div class="ins-sec"><div class="panel-title">LAUNCH TO A LODE</div>';
        if (!list.length) extra += '<div class="ins-desc">No lode discovered yet. Lodes sit in resource fields: big veined rocks ringed in green.</div>';
        for (const it of list) {
          const chk = g.outposts.canLaunch(room.id, it.lode.id);
          const f = D.FIELD[it.lode.fid];
          const lvl = it.outpost ? ` · L${it.outpost.level}` : '';
          extra += `<div class="kv"><span class="k" style="color:${D.RES_INFO[it.lode.res].color}">${esc(f.name)} ${D.RES_INFO[it.lode.res].name.toLowerCase()}${lvl}</span><span><button class="btn small" data-act="launch" data-lode="${it.lode.id}" ${chk.ok ? '' : `disabled data-tip="${esc(chk.reason)}"`}>${it.outpost ? 'UPGRADE' : 'LAUNCH'} · ${Math.round(it.dist)}</button></span></div>`;
          extraKey += `${it.lode.id}:${chk.ok}:${Math.round(it.dist / 5)}:${it.outpost ? it.outpost.level : 0};`;
        }
        extra += `<div class="ins-desc">Pods fly ${B.podRange} cells. Launching detaches the pod: the ship loses its mass.</div></div>`;
      }
      const icon = `<canvas width="16" height="16" data-icon="${room.type}"></canvas>`;
      const stat = `<div class="ins-head">${icon}<div><div class="ins-title" style="color:${type.color}">${type.name.toUpperCase()}</div><div class="ins-sub">DECK ${room.d + 1}${room.dz > 1 ? '-' + (room.d + room.dz) : ''} · ${type.w}x${type.h}</div></div></div><div class="ins-desc">${esc(type.desc)}</div>${extra}<div class="row">${actions}</div>`;
      const key = `room:${id}:${room.status}:${canRemove.ok}:${refund}:${extraKey}`;
      let dyn = `<div class="status ${cls}">${status}</div>`;
      if (built) dyn += `<div class="bar"><i style="width:${pct(room.hp / max)};background:${room.hp / max < 0.35 ? 'var(--danger)' : 'var(--good)'}"></i></div>`;
      else dyn += `<div class="bar"><i style="width:${pct(room.progress)}"></i></div>`;
      dyn += '<div class="ins-sec">';
      if (type.power) dyn += kv('Power draw', `${type.power}${room.type === 'turret' ? ` (+${B.turretFirePower} firing)` : ''}`);
      if (type.gen) dyn += kv('Power output', room.type === 'reactor' ? `${(type.gen * g.operations.factor(room) * (1 + 0.25 * g.crew.staffEff(room))).toFixed(1)} (gas)` : `${type.gen}`);
      dyn += kv('Mass', type.mass);
      if (SS.Operations.UPGRADES[room.type]) dyn += kv('Equipment', `Mk ${['I', 'II', 'III'][room.tier || 0]} · +${(room.tier || 0) * 25}%`) + (room.refit ? kv('Refit', `${Math.ceil(room.refit.left)} s left`) : '');
      dyn += this.roomDetails(room);
      dyn += '</div>';
      const staff = g.crew.staffList(room).map((s, i) => Object.assign({ index: i }, s)).filter((s) => s.slot.kind === 'work' || s.slot.kind === 'bed' || s.slot.kind === 'patient');
      if (staff.length && built) {
        dyn += '<div class="ins-sec"><div class="panel-title">STATIONS</div>';
        for (const s of staff) {
          const label = s.slot.kind === 'work' ? D.ROLE[s.slot.role].name : s.slot.kind === 'bed' ? 'Bunk' : 'Patient bed';
          let who = s.crew ? esc(s.crew.name) : '<span class="vac">vacant</span>';
          if (s.slot.kind === 'bed') {
            const owner = g.state.crew.find((c) => c.bed && c.bed.roomId === room.id && c.bed.slot === s.index);
            who = owner ? esc(owner.name) : '<span class="vac">free</span>';
          }
          dyn += `<div class="slot"><span class="k" style="color:var(--text-dim)">${label}</span><span>${who}</span></div>`;
        }
        dyn += '</div>';
      }
      return {
        key,
        stat,
        dyn,
        after: (root) => {
          const cv = root.querySelector('canvas[data-icon]');
          if (cv) SS.Icons.roomIcon(cv, room.type, type.color);
        },
      };
    }

    roomDetails(room) {
      const g = this.game;
      const e = g.crew.staffEff(room);
      const P = g.economy.roomPower(room) * g.operations.factor(room);
      switch (room.type) {
        case 'foundry':
          return kv('Production', g.operations.foundryStatus(room)) + kv('Recipe', '4 ore + 0.5 gas / alloy') + kv('Alloy', perMin(0.1 * (1 + e) * P));
        case 'shield':
          return kv('Ship shield', `${Math.floor(g.state.operations.shield)} / ${Math.floor(g.operations.shieldCapacity())}`) + kv('Recharge', `${(1.2 * P).toFixed(1)}/s`);
        case 'hydro': {
          const food = B.hydroRate * (1 + 1.5 * e) * P * g.mods.hydro;
          return kv('Food', perMin(food)) + kv('Ice used', perMin(-food * B.hydroIcePerFood * g.operations.effect('water')));
        }
        case 'lab': {
          const rp = B.labRate * e * P * g.operations.effect('research');
          const cur = g.research.current();
          return kv('Research', `${(rp * 60).toFixed(1)} RP/min`) + kv('Project', cur ? D.TECH[cur].name : 'none - open Research (J)');
        }
        case 'reactor':
          return kv('Engineer boost', `+${Math.round(25 * e)}%`) + kv('Gas burn', `${(B.reactorGas * 60).toFixed(1)}/min at full load`);
        case 'engine':
          return kv('Thrust', `${D.TYPE.engine.thrust * g.operations.factor(room)}${e ? ` (+${Math.round(30 * e)}% tuned)` : ''}`);
        case 'bridge': {
          const pf = g.nebula.pilotFactor();
          const th = g.nebula.thrust();
          return kv('Piloting', e ? `${Math.round(pf * 100)}% speed` : `unstaffed - ${Math.round(B.unstaffedBridge * 100)}% speed`) + kv('Thrust / mass', `${Math.round(th.total)} / ${g.ship.mass()}`) + kv('Top speed', `${g.nebula.maxSpeed(th).toFixed(1)} cells/s`);
        }
        case 'dock': {
          const f = g.state.nebula.freighters.find((x) => x.dockId === room.id);
          const st = f ? { docked: 'Docked', launch: 'Launching', out: 'Flying to an outpost', load: 'Loading', back: 'Returning with cargo', approach: 'Coming in', unload: 'Unloading' }[f.state] : 'none';
          const rs = g.recruits.status();
          const recruit = g.recruits.incoming() ? 'shuttle docking' : rs.ok ? `next in ${clock(g.recruits.eta())}` : `paused - ${rs.reason}`;
          const sv = g.state.nebula.salvage;
          return kv('Freighter', st) + (f && f.amount ? kv('Cargo', `${Math.round(f.amount)} ${f.res}`) : '') + (sv ? kv('Salvage', sv.phase === 'work' ? `${pct(sv.t / B.salvageTime)}` : sv.phase === 'out' ? 'shuttles flying out' : 'shuttles returning') : '') + kv('Recruits', recruit);
        }
        case 'laser': {
          const rate = g.harvest.rate(room);
          const b = room.target ? g.world.body(room.target) : null;
          const what = room.filter === 'hold' ? 'holding fire' : room.beam === 'full' ? `${b ? D.RES_INFO[b.res].name : 'Hold'} storage full` : b ? `${SS.World.KINDS[b.kind].name} (${Math.ceil(g.harvest.left(b))} ${b.res} left)` : 'nothing in reach';
          return kv('Mode', e ? 'Manned' : 'Automatic') + kv('Cut rate', `${(rate * 60).toFixed(0)}/min`) + kv('Reach', `${g.harvest.reach()} cells`) + kv('Target', what);
        }
        case 'scoop': {
          const [x, y] = g.nebula.shipPos();
          const dens = g.world.gasDensity(x, y);
          const rate = g.harvest.scoopRate();
          return kv('Gas here', dens > 0.02 ? pct(dens) : 'none - fly into a gas cloud') + kv('Scooping', rate > 0 ? perMin(rate) : 'idle');
        }
        case 'pod': {
          const near = g.outposts.lodesNear()[0];
          return kv('Ready', room.status === 'built' ? 'yes' : 'building') + kv('Pod range', `${B.podRange} cells`) + (near ? kv('Nearest lode', `${Math.round(near.dist)} cells`) : '');
        }
        case 'turret': {
          const s = g.combat.turretStats(room);
          return kv('Mode', s.manned ? 'Manned' : 'Automatic') + kv('Fire rate', `${(1 / s.interval).toFixed(1)}/s`) + kv('Accuracy', pct(s.hit)) + kv('Kills', room.kills || 0);
        }
        case 'sensor':
          return kv('Scan range', `${Math.round(g.nebula.sensorRange())} (ship)`) + kv('Swarm warning', `${Math.round(g.combat.warnTime())} s`);
        case 'cargo':
          return kv('Storage', `+${D.TYPE.cargo.storage} each`);
        case 'medbay':
          return kv('Healing', e ? `x${(1 + B.medicHealBonus * e).toFixed(1)} with medic` : 'slow - no medic');
        case 'garden':
          return kv('Morale', '+12% for all crew');
        case 'lift': {
          const s = g.ship.stackedLifts(room.x, room.y, room.d);
          const decks = [s.below, s.above].filter(Boolean).map((r) => `deck ${r.d + 1}`);
          return kv('Links to', decks.length ? decks.join(' and ') : 'no other deck - stack a lift above or below');
        }
        case 'corridor':
          return kv('Walkway', 'rooms open onto it through doorways');
        default:
          return '';
      }
    }

    crewSpec(id) {
      const g = this.game;
      const c = g.crew.byId(id);
      if (!c) {
        this.app.selection = null;
        return null;
      }
      const role = D.ROLE[c.role];
      const key = `crew:${id}:${c.role}:${c.status}`;
      let roles = '';
      if (c.status === 'active' || c.status === 'downed') {
        roles = '<div class="ins-sec"><div class="panel-title">ROLE</div><div class="roles">';
        for (const r of D.ROLES) roles += `<button class="btn${r.id === c.role ? ' on' : ''}" data-act="role" data-role="${r.id}" data-tip="${esc(r.desc)}">${r.name.toUpperCase()}</button>`;
        roles += '</div></div>';
      }
      const traits = c.traits.map((t) => `<span class="chip" data-tip="${esc(D.TRAIT[t].desc)}">${esc(D.TRAIT[t].name)}</span>`).join('');
      const origin = c.origin ? `<div class="ins-origin">${esc(c.origin)}.</div>` : '';
      const stat = `<div class="ins-head"><canvas class="portrait" width="20" height="20" data-portrait></canvas><div><div class="ins-title" style="color:${role.trim}">${esc(c.name.toUpperCase())}</div><div class="ins-sub">${role.name.toUpperCase()} · ABOARD ${Math.floor((g.state.time - c.joinedAt) / 60)} MIN</div><div style="margin-top:5px">${traits}</div></div></div>${origin}<div class="ins-desc">${esc(c.bio)}</div>${roles}`;
      let dyn = `<div class="status ${c.status === 'downed' ? 'bad' : c.status === 'dead' ? 'bad' : 'good'}">${esc(g.crew.activity(c).toUpperCase())}</div>`;
      if (c.status !== 'dead') {
        dyn += '<div class="ins-sec">';
        dyn += barRow('Health', c.health / c.maxHealth, '#ff5a6e', `${Math.round(c.health)}/${c.maxHealth}`);
        dyn += barRow('Fed', c.food, '#a6f06a');
        dyn += barRow('Rested', c.rest, '#8aa0ff');
        dyn += barRow('Morale', c.morale, '#ffd84a');
        dyn += '</div>';
        const parts = c.moraleParts || {};
        const reasons = [];
        const names = { garden: 'Arboretum', sensor: 'Stargazing', hungry: 'Hungry', exhausted: 'Exhausted', noBed: 'No bunk', noMess: 'No mess hall', alert: 'Alert', hurt: 'Injured', grief: 'Grieving', brownout: 'Brownout' };
        for (const [k, v] of Object.entries(parts)) if (k !== 'base' && v) reasons.push(`<span class="chip" style="border-color:${v > 0 ? 'var(--good)' : 'var(--danger)'}">${names[k] || k} ${v > 0 ? '+' : ''}${Math.round(v * 100)}</span>`);
        if (reasons.length) dyn += `<div>${reasons.join('')}</div>`;
      } else dyn += `<div class="ins-desc">Lost to ${esc(c.cause || 'the void')}.</div>`;
      dyn += '<div class="ins-sec"><div class="panel-title">SKILLS</div>';
      for (const s of D.SKILLS) {
        const lv = g.crew.skill(c, s);
        const need = B.xpPerLevel * (c.skills[s] + 1);
        dyn += `<div class="skill"><span style="color:${s === role.skill ? 'var(--text)' : 'var(--text-dim)'}">${D.SKILL_NAME[s]}</span><div class="bar"><i style="width:${pct(lv / 12)};background:${s === role.skill ? role.trim : '#6a6890'}"></i></div><span>${lv}</span></div>`;
        if (c.xp[s] > 0 && c.skills[s] < 10) dyn += `<div class="bar" style="height:1px;margin:0 0 2px 88px"><i style="width:${pct(c.xp[s] / need)};background:#8a86a8"></i></div>`;
      }
      dyn += '</div>';
      dyn += `<div class="ins-sec">${kv('Built', c.stats.built)}${kv('Repaired', c.stats.repaired)}${kv('Rescues', c.stats.rescued)}</div>`;
      return {
        key,
        stat,
        dyn,
        after: (root) => {
          const cv = root.querySelector('[data-portrait]');
          if (cv) SS.Sprites.drawPortrait(cv, c);
        },
      };
    }

    /* Distance, travel time and fuel to a world point, as inspector rows. */
    travelRows(x, y) {
      const g = this.game;
      const ci = g.nebula.courseInfo(x, y);
      const gas = g.state.stock.gas - B.gasReserve;
      const short = ci.fuel > gas;
      return kv('Distance', `${Math.round(ci.dist)} cells`) + kv('Travel time', `about ${Math.round(ci.eta)} s`) + kv('Fuel', `<span class="${short ? 'short' : ''}">${ci.fuel} gas${short ? ' (low - engines cut at the reserve)' : ''}</span>`);
    }

    fieldSpec(id) {
      const g = this.game;
      const f = D.FIELD[id];
      const fs = f ? g.state.nebula.fields[id] : null;
      if (!f || !fs.discovered) return null;
      const here = g.nebula.hereField() === f;
      const lodes = g.world.lodes.filter((L0) => L0.fid === id);
      const wreck = g.world.body(`${id}:W`);
      let actions = here ? '' : '<button class="btn primary" data-act="course-field">SET COURSE</button>';
      if (here && f.bodies) actions += '<button class="btn" data-act="prospect">PROSPECT HERE</button>';
      if (SS.Expedition.SITES[id]) actions += '<button class="btn" data-act="exploration">SURVEY / DISCOVERIES</button>';
      if (wreck && !g.nebula.wreckSalvaged(wreck.id)) actions += `<button class="btn" data-act="select-body" data-body="${wreck.id}">SHOW ${wreck.kind === 'wreck' ? 'THE WRECK' : 'THE POD'}</button>`;
      let lodeHtml = '';
      if (lodes.length) {
        lodeHtml = '<div class="ins-sec"><div class="panel-title">LODES</div>';
        for (const L0 of lodes) {
          const o = g.outposts.outpostAt(L0.id);
          lodeHtml += `<div class="kv"><span class="k" style="color:${D.RES_INFO[L0.res].color}">${D.RES_INFO[L0.res].name} lode</span><span><button class="btn small" data-act="select-body" data-body="${L0.id}">${o ? `OUTPOST L${o.level}` : 'UNCLAIMED'}</button></span></div>`;
        }
        lodeHtml += '</div>';
      }
      const kindName = D.FIELD_KIND[f.kind] || f.kind;
      const stat = `<div class="ins-head"><div><div class="ins-title">${esc(f.name.toUpperCase())}</div><div class="ins-sub">${kindName.toUpperCase()}${here ? ' · THE SHIP IS HERE' : ''}</div></div></div><div class="ins-desc">${esc(f.desc)}</div><div class="row">${actions}</div>${lodeHtml}`;
      const key = `field:${id}:${here}:${lodes.map((L0) => (g.outposts.outpostAt(L0.id) || { level: 0 }).level).join(',')}:${wreck ? g.nebula.wreckSalvaged(wreck.id) : ''}`;
      let dyn = '<div class="ins-sec">';
      if (f.bodies) {
        const K = SS.World.KINDS[f.bodies.kind];
        let left = 0;
        let n = 0;
        for (const b of g.world.bodies) {
          if (b.fid !== id || !SS.World.MINABLE.has(b.kind) || g.harvest.depleted(b)) continue;
          left += g.harvest.left(b);
          n += 1;
        }
        dyn += kv('Bodies', `${n} ${K.name.toLowerCase()}${n === 1 ? '' : 's'}`) + kv('To cut', `${Math.round(left)} ${D.RES_INFO[K.res].name.toLowerCase()}`);
      }
      const gasHere = g.world.gasDensity(f.x, f.y);
      if (gasHere > 0.05) dyn += kv('Gas cloud', `${pct(gasHere)} density at the center`);
      if (f.hide) dyn += kv('Signature', `x${f.hide} inside`);
      if (f.nest) dyn += kv('Moth nest', `signature x${f.nest} nearby`);
      if (f.gate) dyn += kv('Crossing', g.state.expedition.calibrated && g.mods.radshield ? 'open: fly into the glow' : g.expedition.gateCheck().reason || 'calibrate in COMMAND');
      if (!here) dyn += this.travelRows(f.x, f.y);
      dyn += '</div>';
      return { key, stat, dyn };
    }

    bodySpec(id) {
      const g = this.game;
      const b = g.world.body(id);
      if (!b) return null;
      const f = b.fid ? D.FIELD[b.fid] : null;
      if (f && !g.state.nebula.fields[f.id].discovered) return null;
      const K = SS.World.KINDS[b.kind];
      const [sx, sy] = g.nebula.shipPos();
      const dist = Math.hypot(b.x - sx, b.y - sy);
      let actions = '<button class="btn primary" data-act="course-body">FLY CLOSE</button>';
      let stat;
      let key;
      let dyn = '<div class="ins-sec">';
      const title = b.kind === 'lode' ? `${D.RES_INFO[b.res].name.toUpperCase()} LODE` : b.kind === 'wreck' ? (f ? f.name.toUpperCase() : 'DERELICT') : K.name.toUpperCase();
      const sub = f ? f.name.toUpperCase() : 'OPEN SPACE';
      if (b.kind === 'lode') {
        const o = g.outposts.outpostAt(b.id);
        const pod = g.outposts.readyPods().map((r) => ({ r, chk: g.outposts.canLaunch(r.id, b.id) })).find((x) => x.chk.ok) || null;
        const anyPod = g.outposts.readyPods()[0];
        const why = pod ? '' : anyPod ? g.outposts.canLaunch(anyPod.id, b.id).reason : 'needs a built Outpost Pod (P) aboard';
        const label = o ? (o.level >= B.maxOutpostLevel ? 'FULLY UPGRADED' : `UPGRADE TO L${o.level + 1}`) : 'PLANT OUTPOST';
        actions += `<button class="btn" data-act="plant" ${pod ? `data-room="${pod.r.id}"` : `disabled data-tip="${esc(why)}"`}>${label}</button>`;
        let desc = `A dense seam of ${D.RES_INFO[b.res].name.toLowerCase()} too deep for lasers. Plant an Outpost Pod on it: the outpost mines on its own and freighters haul the stock home.`;
        if (o) {
          desc = `Outpost level ${o.level}: mining on its own. Freighters from our docks haul its stock home${g.ship.count('dock', { built: true }) ? '' : ' (build a Docking Bay)'}.`;
          actions += '<button class="btn danger small" data-act="abandon">ABANDON</button>';
        }
        stat = `<div class="ins-head"><div><div class="ins-title" style="color:${D.RES_INFO[b.res].color}">${title}</div><div class="ins-sub">${sub}</div></div></div><div class="ins-desc">${esc(desc)}</div><div class="row">${actions}</div>`;
        key = `lode:${id}:${o ? o.level : 0}:${pod ? pod.r.id : why}`;
        const level = o ? o.level : 1;
        const rate = b.rate * B.outpostLevels[level] * (g.mods.drills ? B.drillsYield : 1);
        dyn += kv(o ? 'Yield' : 'Yield at level 1', perMin(rate) + ' ' + b.res);
        if (o) {
          const cap = g.outposts.cap(o);
          dyn += kv('Stock', `${Math.floor(o.stock)} / ${cap}`) + `<div class="bar"><i style="width:${pct(o.stock / cap)};background:${D.RES_INFO[o.res].color}"></i></div>`;
          const f2 = g.state.nebula.freighters.find((x) => x.outpostId === o.id && x.state !== 'docked');
          dyn += kv('Freighter', f2 ? ({ launch: 'launching', out: 'on its way', load: 'loading', back: 'hauling home', approach: 'docking', unload: 'unloading' }[f2.state] || f2.state) : g.ship.count('dock', { built: true }) ? 'waiting for stock' : 'no docking bay');
        }
        const pods = g.state.nebula.pods.filter((p) => p.lodeId === b.id).length;
        if (pods) dyn += kv('Pods inbound', pods);
        dyn += kv('Pod range', `${B.podRange} cells (${Math.round(dist)} away)`);
      } else if (b.kind === 'wreck' || b.kind === 'capsule') {
        const done = g.nebula.wreckSalvaged(b.id);
        const chk = g.nebula.canSalvage(b.id);
        if (!done) actions += `<button class="btn" data-act="salvage" ${chk.ok ? '' : `disabled data-tip="${esc(chk.reason)}"`}>SALVAGE</button>`;
        const crew = (b.salvage.crew || []).length;
        const desc = done ? 'Salvaged. Nothing left aboard.' : `${f ? f.desc + ' ' : ''}Dock shuttles reach ${B.salvageRange} cells.${crew ? ` ${crew} survivor${crew > 1 ? 's' : ''} aboard.` : ''}`;
        stat = `<div class="ins-head"><div><div class="ins-title">${title}</div><div class="ins-sub">${sub}</div></div></div><div class="ins-desc">${esc(desc)}</div><div class="row">${actions}</div>`;
        key = `wreck:${id}:${done}:${chk.ok}:${chk.reason || ''}`;
        const sv = g.state.nebula.salvage;
        if (sv && sv.wreckId === id) dyn += kv('Salvage', sv.phase === 'work' ? pct(sv.t / B.salvageTime) : sv.phase === 'out' ? 'shuttles flying out' : 'shuttles returning');
        dyn += kv('Distance', `${Math.round(dist)} cells`);
      } else {
        const left = g.harvest.left(b);
        const desc = `${K.name}${f ? ' in ' + f.name : ''}. Mining lasers cut it on their own once it is within reach (${g.harvest.reach()} cells of a laser).`;
        stat = `<div class="ins-head"><div><div class="ins-title" style="color:${D.RES_INFO[b.res].color}">${title}</div><div class="ins-sub">${sub}</div></div></div><div class="ins-desc">${esc(desc)}</div><div class="row">${actions}</div>`;
        key = `rock:${id}`;
        dyn += kv('Yields', `${Math.ceil(left)} ${D.RES_INFO[b.res].name.toLowerCase()}`) + `<div class="bar"><i style="width:${pct(left / Math.max(1, b.amt))};background:${D.RES_INFO[b.res].color}"></i></div>`;
        const cutting = g.ship.rooms.some((r) => r.type === 'laser' && r.target === b.id && r.beam === 'cut');
        dyn += kv('Status', cutting ? 'being cut' : 'untouched');
        dyn += kv('Distance', `${Math.round(dist)} cells`);
      }
      dyn += '</div>';
      return { key, stat, dyn };
    }

    onInspectorClick(e) {
      const b = e.target.closest('[data-act]');
      if (!b || b.disabled || b.tagName === 'SELECT') return;
      const app = this.app;
      const g = this.game;
      const act = b.dataset.act;
      const sel = app.selection;
      let r = null;
      if (act === 'systems') this.command.open('industry');
      else if (act === 'exploration') this.command.open('surveys');
      else if (act === 'remove' && sel && sel.kind === 'room') {
        r = g.removeRoom(sel.id, 'inspector');
        if (r.ok) app.selection = null;
      } else if (act === 'role') r = g.setRole(sel.id, b.dataset.role, 'inspector');
      else if (act === 'filter') r = g.setLaserFilter(sel.id, b.dataset.filter, 'inspector');
      else if (act === 'launch') r = g.launchPod(sel.id, b.dataset.lode, 'inspector');
      else if (act === 'course-field') r = g.setCourseTo({ kind: 'field', id: sel.id }, 'inspector');
      else if (act === 'course-body') r = g.setCourseTo({ kind: 'body', id: sel.id }, 'inspector');
      else if (act === 'plant') {
        r = g.launchPod(parseInt(b.dataset.room, 10), sel.id, 'inspector');
        if (r.ok && app.detail) app.zoomPreset('local', 'plant');
      } else if (act === 'salvage') r = g.salvage(sel.id, 'inspector');
      else if (act === 'abandon') {
        const o = g.outposts.outpostAt(sel.id);
        if (o && window.confirm('Abandon this outpost? Its stock is lost.')) r = g.abandonOutpost(o.id, 'inspector');
      } else if (act === 'prospect') r = g.nebula.setProspect(true, 'inspector');
      else if (act === 'select-body') {
        app.selection = { kind: 'body', id: b.dataset.body };
        const body = g.world.body(b.dataset.body);
        if (body) {
          if (app.zoomClass === 'chart') app.setLevel(app.levelIndex(4), null, 'inspector');
          app.focusWorld(body.x, body.y);
        }
      }
      if (r && !r.ok) this.toast(r.reason);
      if (r && r.ok && (act === 'course-field' || act === 'course-body')) this.pingCourse();
      this.insKey = null;
      this.timers.ins = 0;
    }

    /* ---------- helm ---------- */

    pingCourse() {
      this.coursePing = 0.6;
      this.timers.helm = 0;
    }

    onHelmClick(e) {
      const b = e.target.closest('[data-helm]');
      if (!b) return;
      const g = this.game;
      const act = b.dataset.helm;
      let r = null;
      if (act === 'stop') r = g.allStop('helm');
      else if (act === 'prospect') r = g.nebula.setProspect(!g.state.nebula.ship.prospect, 'helm');
      else r = g.setThrottle(act, 'helm');
      if (r && !r.ok) this.toast(r.reason);
      this.timers.helm = 0;
    }

    refreshHelm() {
      const g = this.game;
      const work = g.state.harvest;
      for (const b of this.el.helm.querySelectorAll('[data-order]')) {
        b.classList.toggle('on', b.dataset.order === 'boost' ? work.boost : work.mode === b.dataset.order);
        b.disabled = b.dataset.order === 'boost' && work.overheated;
      }
      document.getElementById('laser-heat').textContent = `${Math.round(work.heat)}%${work.overheated ? ' COOLING' : ''}`;
      document.getElementById('laser-heat-bar').style.width = work.heat + '%';
      const recovery = Math.max(0, Math.ceil((g.state.combat.recoverUntil || 0) - g.state.time));
      const transit = work.cargo.reduce((n, p) => n + p.amount, 0);
      document.getElementById('work-status').textContent = recovery ? `CLEAR SKIES · ${recovery}s to regroup` : g.combat.alert ? `SWARM · ${g.state.combat.creatures.length} contacts` : transit > 0.1 ? `RECOVERING ${transit.toFixed(1)} · ${work.broken} bodies cleared` : `${work.broken} bodies cleared · Shift+B boost`;
      const neb = g.nebula;
      const sh = g.state.nebula.ship;
      const c = sh.course;
      let status;
      let cls = '';
      if (c && c.prospect) status = 'PROSPECTING · CREEPING TO UNCUT ROCK';
      else if (c) {
        const info = neb.courseInfo(c.x, c.y);
        status = `${c.label ? 'TO ' + c.label.toUpperCase() : 'TO WAYPOINT'} · ${Math.round(info.dist)} CELLS · ${Math.round(info.eta)} S`;
        cls = 'go';
      } else if (sh.v > 0.15) status = 'COASTING TO A STOP';
      else if (sh.prospect) status = 'HOLDING · PROSPECTING WHEN LASERS RUN DRY';
      else status = 'HOLDING POSITION · RIGHT-CLICK SPACE TO FLY';
      const th = neb.thrust();
      if (th.dry && (c || sh.v > 0.15)) {
        status = 'GAS AT RESERVE · BRIDGE THRUSTERS ONLY';
        cls = 'bad';
      }
      const html = `<span class="${cls}">${esc(status)}</span>`;
      if (this.el.helmStatus._html !== html) {
        this.el.helmStatus.innerHTML = html;
        this.el.helmStatus._html = html;
      }
      for (const b of this.el.helm.querySelectorAll('[data-helm]')) {
        const k = b.dataset.helm;
        if (k === 'prospect') b.classList.toggle('on', !!sh.prospect);
        else if (k !== 'stop') b.classList.toggle('on', g.state.nebula.throttle === k);
      }
      const T = neb.throttleDef();
      const burn = neb.moving() ? (neb.burnRate || 0) * 60 : 0;
      const info =
        kv('Speed', `${sh.v.toFixed(1)} / ${neb.maxSpeed(th).toFixed(1)} cells/s`) +
        kv('Gas', burn > 0.05 ? `burning ${burn.toFixed(1)}/min` : `${neb.fuelPerCell(th).toFixed(2)} per cell at ${T.name.toLowerCase()}`) +
        (g.harvest.scooping > 0 ? kv('Scoops', `+${(g.harvest.scooping * 60).toFixed(1)}/min`) : '');
      if (this.el.helmInfo._html !== info) {
        this.el.helmInfo.innerHTML = info;
        this.el.helmInfo._html = info;
      }
      this.el.helm.classList.toggle('ping', this.coursePing > 0);
    }

    /*
     * Scope: a small copy of the main view's projection (the ship in the middle, bow down-right)
     * showing discovered fields, lodes and outposts, freighters, the course and the sensor ring
     * within about 260 cells. Click to toggle the region chart.
     */
    drawScope() {
      const cv = this.el.scope;
      if (!cv || cv.offsetParent === null) return;
      const g = this.game;
      const dpr = this.app.dpr || 1;
      const w = Math.round(cv.clientWidth * dpr);
      const h = Math.round(cv.clientHeight * dpr);
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
      }
      const ctx = cv.getContext('2d');
      ctx.clearRect(0, 0, w, h);
      const P = SS.Iso.proj(0.42 * dpr);
      const pose = g.nebula.pose();
      const b = g.ship.bounds();
      const c0x = P.ix((b.minX + b.maxX + 1) / 2, (b.minY + b.maxY + 1) / 2);
      const c0y = P.iy((b.minX + b.maxX + 1) / 2, (b.minY + b.maxY + 1) / 2, 0);
      const to = (wx, wy) => {
        const [gx, gy] = SS.World.toShip(wx, wy, pose);
        return [w / 2 + P.ix(gx, gy) - c0x, h / 2 + P.iy(gx, gy, 0) - c0y];
      };
      const dot = (x, y, s, col) => {
        ctx.fillStyle = col;
        ctx.fillRect(Math.round(x - s / 2), Math.round(y - s / 2), s, s);
      };
      // A world circle projects to an axis-aligned ellipse whatever the heading.
      const kx = Math.SQRT2 * (P.ix(1, 0) - P.ix(0, 0));
      const ky = Math.SQRT2 * (P.iy(1, 0, 0) - P.iy(0, 0, 0));
      const disc = (wx, wy, r, fill, edge, dash) => {
        const [x, y] = to(wx, wy);
        ctx.beginPath();
        ctx.ellipse(x, y, r * kx, r * ky, 0, 0, Math.PI * 2);
        if (fill) {
          ctx.fillStyle = fill;
          ctx.fill();
        }
        ctx.strokeStyle = edge;
        ctx.lineWidth = dpr;
        ctx.setLineDash(dash ? [2 * dpr, 3 * dpr] : []);
        ctx.stroke();
        ctx.setLineDash([]);
      };
      const fs = g.state.nebula.fields;
      const names = [];
      for (const f of D.REGION.fields) {
        if (!fs[f.id].discovered) continue;
        const col = f.gate ? '255,74,90' : f.kind === 'globule' ? '96,120,230' : f.kind === 'gas' ? '106,154,255' : f.bodies ? rgbOf(D.RES_INFO[SS.World.KINDS[f.bodies.kind].res].color) : '200,210,255';
        disc(f.x, f.y, f.r, `rgba(${col},0.12)`, `rgba(${col},0.7)`, false);
        names.push([f, to(f.x, f.y), col]);
      }
      disc(pose.x, pose.y, g.nebula.sensorRange(), null, 'rgba(94,242,255,0.45)', true);
      ctx.font = `${Math.round(9 * dpr)}px "Cascadia Mono", "JetBrains Mono", Consolas, monospace`;
      ctx.textAlign = 'center';
      for (const [f, [x, y], col] of names) {
        if (x < -40 * dpr || x > w + 40 * dpr || y < 0 || y > h + 10 * dpr) continue;
        ctx.fillStyle = `rgba(${col},0.9)`;
        ctx.fillText(f.name.toUpperCase(), x, y + f.r * ky + 9 * dpr);
      }
      for (const L0 of g.world.lodes) {
        if (!fs[L0.fid].discovered) continue;
        const [x, y] = to(L0.x, L0.y);
        const o = g.outposts.outpostAt(L0.id);
        dot(x, y, (o ? 3 : 2) * dpr, o ? D.RES_INFO[L0.res].color : 'rgba(124,255,155,0.8)');
      }
      for (const f of g.state.nebula.freighters) {
        if (f.state === 'docked' || f.state === 'unload') continue;
        const [x, y] = to(f.x, f.y);
        dot(x, y, dpr, '#ffffff');
      }
      const crs = g.nebula.course();
      if (crs) {
        const [x0, y0] = to(pose.x, pose.y);
        const [x1, y1] = to(crs.x, crs.y);
        ctx.strokeStyle = crs.prospect ? 'rgba(255,179,71,0.7)' : 'rgba(94,242,255,0.8)';
        ctx.lineWidth = dpr;
        ctx.setLineDash([3 * dpr, 3 * dpr]);
        ctx.beginPath();
        ctx.moveTo(x0, y0);
        ctx.lineTo(x1, y1);
        ctx.stroke();
        ctx.setLineDash([]);
        dot(x1, y1, 3 * dpr, '#5ef2ff');
      }
      // The ship: a marker with its bow toward the lower right, as in the main view.
      const [sx, sy] = to(pose.x, pose.y);
      ctx.fillStyle = g.combat.alert ? '#ff5a6e' : '#e8f4ff';
      ctx.beginPath();
      ctx.moveTo(sx + 5 * dpr, sy + 3 * dpr);
      ctx.lineTo(sx - 4 * dpr, sy + 1 * dpr);
      ctx.lineTo(sx + 1 * dpr, sy - 4 * dpr);
      ctx.closePath();
      ctx.fill();
    }

    /* ---------- feed ---------- */

    pushFeed(item) {
      const el = document.createElement('div');
      el.className = `fi ${item.kind}`;
      el.textContent = item.text;
      if (item.refs) {
        el.dataset.refs = JSON.stringify(item.refs);
        el.classList.add('clickable');
      }
      // Ages by app time, so feed lines fade at the same pace under an external (manual) clock.
      el.dataset.born = this.app.time;
      this.el.feed.appendChild(el);
      this.feedEls.push(el);
      while (this.feedEls.length > 7) this.feedEls.shift().remove();
    }

    ageFeed() {
      const now = this.app.time;
      for (const el of this.feedEls) {
        const age = now - parseFloat(el.dataset.born);
        const life = el.classList.contains('danger') || el.classList.contains('death') ? 40 : 24;
        el.classList.toggle('old', age > life);
      }
    }

    /* ---------- build bar and decks ---------- */

    refreshBuildbar() {
      const app = this.app;
      const g = this.game;
      const deck = app.viewDeck;
      for (const [id, b] of this.modButtons) {
        const t = D.TYPE[id];
        const afford = g.economy.canAfford(t.cost);
        const n = app.candidateCount(id, deck);
        b.classList.toggle('on', !!(app.placement && app.placement.typeId === id));
        b.classList.toggle('poor', !afford);
        b.classList.toggle('blocked', !afford || n === 0);
      }
      this.renderBuildInfo();
    }

    refreshDecks() {
      const app = this.app;
      const g = this.game;
      const counts = [0, 0, 0, 0];
      for (const r of g.ship.rooms) counts[r.d] += 1;
      const top = Math.min(D.MAX_DECK, g.ship.floorTop() + 1);
      let html = '';
      for (let d = D.MAX_DECK; d >= 0; d--) {
        const dis = d > top;
        html += `<button class="btn${d === app.viewDeck ? ' on' : ''}" data-deck="${d}" ${dis ? 'disabled' : ''} data-tip="Focus deck ${d + 1}: lower decks fade, upper decks show as outlines (PageUp / PageDown)">DECK ${d + 1}<span class="n">${counts[d] || ''}</span></button>`;
      }
      if (html !== this.lastDecks) {
        this.el.decks.innerHTML = html;
        this.lastDecks = html;
      }
    }

    refreshHint() {
      const app = this.app;
      let html;
      const z = app.zoomClass;
      if (z === 'chart') html = 'The whole Rim. <b>Right-click</b> a place to fly there, click it for details. <b>Tab</b> back to the ship, <b>wheel</b> to zoom.';
      else if (z === 'near') html = '<b>Right-click</b> to fly: rocks, lodes and wrecks get a stand-off course. Lasers cut what comes in reach. <b>Tab</b> region, <b>F</b> ship.';
      else if (app.placement) {
        const t = D.TYPE[app.placement.typeId];
        const h = app.placement.hover;
        if (h && !h.ok) html = `<span class="bad">${esc(t.name)}: ${esc(h.reason)}</span>`;
        else if (!app.placement.cands.length) html = `<span class="bad">${esc(t.name)}: no valid spot on deck ${app.viewDeck + 1}${app.placement.reason ? ' - ' + esc(app.placement.reason) : ''}.</span>`;
        else if (t.id === 'lift' && h && h.ok) {
          const s = h.stack || {};
          const decks = [s.below, s.above].filter(Boolean).map((r) => r.d + 1);
          html = decks.length ? `Lift links to the lift on deck ${decks.join(' and ')}. Click to build.` : 'This lift links no other deck yet: stack another lift directly above or below it (marked squares).';
        } else html = `Placing <b>${esc(t.name)}</b> on deck ${app.viewDeck + 1} - click a highlighted slot. <b>Esc</b> / right-click to cancel.`;
      } else html = 'Pick a room below. <b>Right-click</b> space to fly, <b>wheel</b> out to see around the ship, <b>Tab</b> region, <b>PgUp/PgDn</b> decks, <b>J</b> research.';
      if (html !== this.lastHint) {
        this.el.hint.innerHTML = html;
        this.lastHint = html;
      }
    }

    /* ---------- labels over the canvas ---------- */

    refreshLabels() {
      const app = this.app;
      const want = new Map();
      for (const l of app.worldView.labels()) want.set(l.id, l);
      if (app.detail) {
        const I = SS.Iso;
        const g = this.game;
        const sel = app.selection && app.selection.kind === 'crew' ? app.selection.id : null;
        for (const c of g.state.crew) {
          if ((c.status !== 'active' && c.status !== 'downed') || c.d > app.viewDeck) continue;
          const isNew = c.status === 'active' && g.crew.isNew(c, 25);
          if (c.id !== sel && !isNew) continue;
          const y = I.iy(c.gx, c.gy, 0) - I.deckPx(c.d) - (isNew ? 21 : 16);
          want.set('c:' + c.id, { x: I.ix(c.gx, c.gy), y, text: isNew ? `NEW · ${c.name}` : c.name, sub: isNew ? D.ROLE[c.role].name.toUpperCase() : '', cls: isNew ? 'crew new' : 'crew' });
        }
      }
      for (const [k, el] of this.labelEls) {
        if (!want.has(k)) {
          el.remove();
          this.labelEls.delete(k);
        }
      }
      // Screen positions, nudged upward where labels would overlap (several crew arriving together).
      const placed = [];
      for (const [k, l] of want) {
        const [cx, cy0] = app.worldToCss(l.x, l.y);
        let cy = cy0;
        for (let guard = 0; guard < 8; guard++) {
          const hit = placed.find((p) => Math.abs(p.x - cx) < 110 && Math.abs(p.y - cy) < (l.sub ? 22 : 13));
          if (!hit) break;
          cy = hit.y - (l.sub ? 22 : 13);
        }
        placed.push({ k, l, x: cx, y: cy });
      }
      for (const { k, l, x, y } of placed) {
        let el = this.labelEls.get(k);
        if (!el) {
          el = document.createElement('div');
          this.el.labels.appendChild(el);
          this.labelEls.set(k, el);
        }
        const html = `${esc(l.text)}${l.sub ? `<div class="ls">${esc(l.sub)}</div>` : ''}`;
        if (el._html !== html) {
          el.innerHTML = html;
          el._html = html;
        }
        el.className = `lbl ${l.cls || ''}`;
        el.style.left = Math.round(x) + 'px';
        el.style.top = Math.round(y) + 'px';
      }
    }

    /* ---------- dialogs ---------- */

    openResearch() {
      this.modalKind = 'research';
      this.el.modal.hidden = false;
      this.renderResearch();
      log.info('research-opened');
    }

    renderResearch() {
      const g = this.game;
      const labs = g.ship.count('lab', { working: true });
      let html = `<div class="dialog panel"><h2>RESEARCH</h2><div class="sub">${labs ? `${labs} lab${labs > 1 ? 's' : ''} working. Labs turn lumen into research points (RP).` : 'No working research lab. Build one (L) and staff it with a scientist.'}</div><div class="techs">`;
      for (const t of D.TECHS) {
        const done = g.research.isDone(t.id);
        const avail = g.research.available(t.id);
        const cur = g.research.current() === t.id;
        const p = g.research.progressOf(t.id);
        const cls = done ? 'done' : cur ? 'cur' : avail ? '' : 'locked';
        const req = (t.requires || []).filter((r) => !g.research.isDone(r)).map((r) => D.TECH[r].name);
        html += `<div class="tech ${cls}" data-tech="${t.id}"><div class="tn">${esc(t.name.toUpperCase())}${cur ? ' · ACTIVE' : ''}${done ? ' · DONE' : ''}</div><div class="td">${esc(t.desc)}</div><div class="bar"><i style="width:${pct(p / t.cost)}"></i></div><div class="tc">${Math.floor(p)} / ${t.cost} RP${req.length ? ' · needs ' + esc(req.join(', ')) : ''}</div></div>`;
      }
      html += '</div><div class="btns"><button class="btn" data-act="close">CLOSE (Esc)</button></div></div>';
      if (html !== this.lastModal) {
        this.el.modal.innerHTML = html;
        this.lastModal = html;
      }
    }

    openMenu() {
      const app = this.app;
      this.modalKind = 'menu';
      this.el.modal.hidden = false;
      const P = SS.Iso.P;
      const idx = SS.Iso.PITCH_HH.indexOf(P.HH);
      const saved = app.lastSaveAt ? `Last saved ${Math.round((performance.now() - app.lastSaveAt) / 1000)} s ago.` : 'Not saved yet.';
      this.el.modal.innerHTML = `<div class="dialog panel" style="width:min(640px,92vw)"><h2>MENU</h2><div class="sub">The game autosaves every minute. ${saved}</div>
        <div class="ins-sec"><div class="panel-title">CAMERA PITCH</div><div class="kv"><input type="range" min="0" max="${SS.Iso.PITCH_HH.length - 1}" step="1" value="${idx < 0 ? 4 : idx}" data-act="pitch" style="flex:1;accent-color:var(--accent)"><span data-f="pitch" style="width:60px;text-align:right">${P.pitch}°</span></div><div class="ins-desc">30° is classic isometric; higher looks more top-down.</div></div>
        <div class="ins-sec"><div class="panel-title">CONTROLS</div><div class="help">
          <div><b>Space</b> pause · <b>1 2 3</b> speed</div><div><b>Wheel</b> zoom ship to region · <b>Tab</b> ship / region</div><div><b>Right-click</b> fly there · <b>X</b> all stop</div><div><b>K</b> prospect (creep to uncut rock)</div>
          <div><b>${D.ROOM_TYPES.filter((t) => t.buildable && t.key).map((t) => t.key).join(' ')}</b> rooms</div><div><b>PgUp / PgDn</b> or <b>[ ]</b> change deck</div><div><b>Drag</b> pan · <b>F</b> back to the ship</div><div><b>J</b> research · <b>Esc</b> cancel / close / menu</div><div><b>Click</b> crew, rooms, rocks, lodes and places</div></div></div>
        <div class="btns"><button class="btn primary" data-act="close">RESUME</button><button class="btn" data-act="save">SAVE NOW</button><button class="btn danger" data-act="new">NEW GAME</button><button class="btn" data-act="logs">EXPORT LOGS</button></div></div>`;
      this.lastModal = null;
      log.info('menu-opened');
    }

    showOutcome(kind) {
      const g = this.game;
      this.modalKind = 'outcome';
      this.el.modal.hidden = false;
      const st = g.state;
      const alive = st.crew.filter((c) => c.status !== 'dead').length;
      const lost = st.crew.filter((c) => c.status === 'dead').map((c) => c.name);
      const mins = Math.round(st.time / 60);
      const stats = `<div class="sub">${mins} minutes · ${st.ship.rooms.length} rooms · ${alive} crew alive${lost.length ? ' · lost: ' + esc(lost.join(', ')) : ''} · ${st.combat.kills} moths downed · ${Math.round(st.flags.mined || 0)} units cut by lasers · ${st.flags.outposts || 0} outposts planted</div>`;
      this.el.modal.innerHTML =
        kind === 'victory'
          ? `<div class="dialog panel outcome"><h2>THE CRIMSON REACH</h2><div class="sub">Shields hold. The Lantern crosses the Threshold into red light. This is the end of the first playable slice.</div>${stats}<div class="btns" style="justify-content:center"><button class="btn primary" data-act="close">KEEP BUILDING</button><button class="btn danger" data-act="new">NEW VOYAGE</button></div></div>`
          : `<div class="dialog panel outcome lost"><h2>THE LANTERN GOES DARK</h2><div class="sub">No one is left aboard.</div>${stats}<div class="btns" style="justify-content:center"><button class="btn primary" data-act="new">NEW VOYAGE</button></div></div>`;
      this.lastModal = null;
    }

    closeModal() {
      if (this.el.modal.hidden) return false;
      if (this.modalKind === 'command') this.command.close();
      this.el.modal.hidden = true;
      this.el.modal.innerHTML = '';
      this.lastModal = null;
      this.modalKind = null;
      return true;
    }

    onModalClick(e) {
      const app = this.app;
      if (e.target === this.el.modal && this.modalKind !== 'outcome') {
        this.closeModal();
        return;
      }
      const tech = e.target.closest('[data-tech]');
      if (tech) {
        const r = this.game.selectResearch(tech.dataset.tech, 'dialog');
        if (!r.ok && !this.game.research.isDone(tech.dataset.tech)) this.toast('Not available yet');
        this.lastModal = null;
        this.renderResearch();
        return;
      }
      const b = e.target.closest('[data-act]');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'close') this.closeModal();
      else if (act === 'save') {
        app.save('menu');
        this.toast('Game saved', 'good');
        this.closeModal();
      } else if (act === 'new') {
        if (window.confirm('Start a new voyage? The current game will be overwritten.')) {
          this.closeModal();
          app.newGame('menu');
        }
      } else if (act === 'logs') SS.log.exportFile();
    }

    onModalInput(e) {
      const t = e.target;
      if (t.dataset.act === 'pitch') {
        const hh = SS.Iso.PITCH_HH[parseInt(t.value, 10)];
        this.app.setPitch(hh, 'menu');
        const f = this.el.modal.querySelector('[data-f="pitch"]');
        if (f) f.textContent = SS.Iso.P.pitch + '°';
      }
    }

    /* ---------- tooltip, toast, fatal ---------- */

    showTip(x, y, html, owner) {
      const tt = this.el.tooltip;
      this.tipFrom = owner;
      if (tt._html !== html) {
        tt.innerHTML = html;
        tt._html = html;
      }
      tt.hidden = false;
      const w = tt.offsetWidth;
      const h = tt.offsetHeight;
      tt.style.left = Math.max(4, Math.min(window.innerWidth - w - 8, x + 14)) + 'px';
      tt.style.top = Math.max(4, Math.min(window.innerHeight - h - 8, y + 12)) + 'px';
    }

    /* Tooltip beside a HUD element: below it, or above it when there is no room below; never over it. */
    showTipNear(rect, html) {
      const tt = this.el.tooltip;
      this.tipFrom = 'dom';
      if (tt._html !== html) {
        tt.innerHTML = html;
        tt._html = html;
      }
      tt.hidden = false;
      const w = tt.offsetWidth;
      const h = tt.offsetHeight;
      let top = rect.bottom + 6;
      if (top + h > window.innerHeight - 8) top = rect.top - h - 6;
      tt.style.left = Math.max(4, Math.min(window.innerWidth - w - 8, rect.left)) + 'px';
      tt.style.top = Math.max(4, top) + 'px';
    }

    hideTip(owner) {
      if (owner && this.tipFrom !== owner) return;
      this.el.tooltip.hidden = true;
    }

    worldTip(x, y, hov) {
      if (this.tipOwner) return;
      const g = this.game;
      if (!hov) {
        this.hideTip('world');
        return;
      }
      let html = '';
      if (hov.kind === 'crew') {
        const c = g.crew.byId(hov.id);
        if (!c) return this.hideTip('world');
        html = `<div class="tt-name" style="--tt-color:${D.ROLE[c.role].trim}">${esc(c.name)}</div><div>${D.ROLE[c.role].name} · ${esc(g.crew.activity(c))}</div>`;
      } else if (hov.kind === 'room') {
        const r = g.ship.room(hov.id);
        if (!r) return this.hideTip('world');
        const t = D.TYPE[r.type];
        const st = r.status !== 'built' ? `Under construction ${pct(r.progress)}` : r.breached ? 'Breached' : !g.nav.isReachable(r) ? 'Unreachable' : `Hull ${Math.round(r.hp)}/${g.ship.maxHp(r.type)}`;
        html = `<div class="tt-name" style="--tt-color:${t.color}">${t.name.toUpperCase()}</div><div>${st}</div>`;
      } else if (hov.kind === 'field') {
        const f = D.FIELD[hov.id];
        if (!f) return this.hideTip('world');
        const sub = this.app.worldView.space.fieldSub(f);
        html = `<div class="tt-name">${esc(f.name)}</div><div>${esc(D.FIELD_KIND[f.kind] || f.kind)}${sub ? ' · ' + esc(sub.toLowerCase()) : ''}</div><div class="tt-desc">Click for details · right-click to fly there.</div>`;
      } else if (hov.kind === 'body') {
        const b = g.world.body(hov.id);
        if (!b) return this.hideTip('world');
        const name = SS.Nebula.bodyLabel(b, b.fid ? D.FIELD[b.fid] : null);
        const sub = this.app.worldView.space.bodySub(b);
        const col = b.res ? D.RES_INFO[b.res].color : '#e8f0ff';
        const act = b.kind === 'lode' ? 'Click to plant or upgrade an outpost' : b.kind === 'wreck' || b.kind === 'capsule' ? 'Click to salvage' : 'Lasers cut it within reach';
        html = `<div class="tt-name" style="--tt-color:${col}">${esc(name.charAt(0).toUpperCase() + name.slice(1))}</div>${sub ? `<div>${esc(sub.toLowerCase())}</div>` : ''}<div class="tt-desc">${act} · right-click to fly close.</div>`;
      } else if (hov.kind === 'ship') {
        html = '<div class="tt-name">THE LANTERN</div><div class="tt-desc">Click to zoom in to the ship.</div>';
      }
      this.showTip(x, y, html, 'world');
    }

    toast(msg, kind) {
      const el = this.el.toast;
      el.textContent = msg;
      el.style.borderColor = kind === 'good' ? 'var(--good)' : '';
      el.hidden = false;
      clearTimeout(this.toastTimer);
      this.toastTimer = setTimeout(() => (el.hidden = true), 2600);
    }

    fatal(msg) {
      this.el.fatal.textContent = msg;
      this.el.fatal.hidden = false;
    }

    reset() {
      this.crewSig = null;
      this.insKey = null;
      this.lastObj = null;
      this.el.feed.innerHTML = '';
      this.feedEls = [];
      for (const el of this.labelEls.values()) el.remove();
      this.labelEls.clear();
      this.buildHover = null;
      this.renderBuildInfo();
    }
  }

  function rank(c) {
    return c.status === 'downed' ? 0 : c.status === 'active' ? 1 : 2;
  }

  /* m:ss for countdowns. */
  function clock(sec) {
    const s = Math.max(0, Math.ceil(sec));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  /* "r,g,b" for a #rrggbb color (a neutral blue-white for anything else). */
  function rgbOf(hex) {
    const m = /^#([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return '200,210,255';
    const n = parseInt(m[1], 16);
    return `${n >> 16},${(n >> 8) & 255},${n & 255}`;
  }

  function kv(k, v) {
    return `<div class="kv"><span class="k">${k}</span><span>${v}</span></div>`;
  }

  function barRow(label, v, col, text) {
    return `<div class="kv"><span class="k">${label}</span><span>${text || pct(v)}</span></div><div class="bar"><i style="width:${pct(v)};background:${col}"></i></div>`;
  }

  SS.HUD = HUD;
})();
