// DOM UI: HUD, hotbar, panels (build / research / inventory / stats / entity /
// help / map), toasts and goal hints.

import { fmt, costEntries } from './util.js';
import {
  ITEMS, BUILDINGS, RECIPES, BUILDING_RECIPES, BUILD_ORDER, TECHS, UPGRADES,
} from './data.js';

export class UI {
  // controls = shared mutable state: {buildTool, buildDir, demolishMode, selected}
  constructor(game, sprites, controls, renderer) {
    this.game = game;
    this.S = sprites;
    this.controls = controls;
    this.renderer = renderer;
    this.buildingUrls = {};
    this.researchTab = 'tech';
    this.openPanels = new Set();
    this.refreshClock = 0;

    this.el = {
      powerFill: document.getElementById('power-fill'),
      powerText: document.getElementById('power-text'),
      computeText: document.getElementById('compute-text'),
      computeRate: document.getElementById('compute-rate'),
      hint: document.getElementById('hint-bar'),
      toasts: document.getElementById('toasts'),
      hotbar: document.getElementById('hotbar'),
      minimap: document.getElementById('minimap'),
    };
    for (const btn of document.querySelectorAll('.hud-buttons button')) {
      btn.onclick = () => this.togglePanel(btn.dataset.panel);
    }
    this.rebuildHotbar();
  }

  setGame(game) {
    this.game = game;
    this.rebuildHotbar();
    this.refreshOpenPanels();
  }

  // ------------------------------------------------------------- Helpers

  buildingUrl(type) {
    if (!this.buildingUrls[type]) {
      const def = BUILDINGS[type];
      const src = def.kind === 'belt' ? this.S.belts[type][1][0] : this.S.buildings[type];
      const c = document.createElement('canvas');
      c.width = 32; c.height = 32;
      const ctx = c.getContext('2d');
      ctx.imageSmoothingEnabled = false;
      const s = Math.min(32 / src.width, 32 / src.height);
      const w = src.width * s, h = src.height * s;
      ctx.drawImage(src, (32 - w) / 2, (32 - h) / 2, w, h);
      this.buildingUrls[type] = c.toDataURL();
    }
    return this.buildingUrls[type];
  }

  itemImg(id, small = false) {
    return `<img class="icon${small ? ' small' : ''}" src="${this.S.itemUrls[id]}" alt="${ITEMS[id].name}" title="${ITEMS[id].name}">`;
  }

  costHtml(cost, computeCost = 0) {
    const game = this.game;
    let html = costEntries(cost).map(([id, n]) => {
      const ok = game.invCount(id) >= n;
      return `<span class="cost-item ${ok ? 'have' : 'lack'}">${this.itemImg(id, true)}${fmt(game.invCount(id))}/${n}</span>`;
    }).join('');
    if (computeCost) {
      const ok = game.compute >= computeCost;
      html += `<span class="cost-item ${ok ? 'have' : 'lack'}">CPU ${fmt(computeCost)}</span>`;
    }
    return html;
  }

  toast(msg) {
    const div = document.createElement('div');
    div.className = 'toast';
    div.textContent = msg;
    this.el.toasts.appendChild(div);
    setTimeout(() => { div.style.opacity = '0'; }, 3600);
    setTimeout(() => div.remove(), 4200);
  }

  // -------------------------------------------------------------- Hotbar

  hotbarTypes() {
    const preferred = ['miner', 'belt', 'smelter', 'coal_gen', 'chest', 'splitter', 'tunnel'];
    const rest = BUILD_ORDER.filter(t => !preferred.includes(t));
    const all = preferred.concat(rest).filter(t => this.game.unlockedBuildings.has(t));
    return all.slice(0, 10);
  }

  rebuildHotbar() {
    const bar = this.el.hotbar;
    bar.innerHTML = '';
    const types = this.hotbarTypes();
    types.forEach((type, i) => {
      const slot = document.createElement('div');
      slot.className = 'hotbar-slot';
      slot.dataset.type = type;
      slot.title = `${BUILDINGS[type].name} — ${BUILDINGS[type].desc}`;
      slot.innerHTML = `<span class="key">${(i + 1) % 10}</span><img src="${this.buildingUrl(type)}" alt="">`;
      slot.onclick = () => this.selectTool(type);
      bar.appendChild(slot);
    });
    const dem = document.createElement('div');
    dem.className = 'hotbar-slot demolish';
    dem.title = 'Demolish (X) — full refund';
    dem.innerHTML = '<span class="key">X</span>✕';
    dem.onclick = () => this.toggleDemolish();
    bar.appendChild(dem);
    this._hotbarTypes = types;
  }

  selectHotbarIndex(i) {
    const types = this._hotbarTypes || [];
    if (types[i]) this.selectTool(types[i]);
  }

  selectTool(type) {
    const c = this.controls;
    c.demolishMode = false;
    c.buildTool = c.buildTool === type ? null : type;
    this.refreshHotbar();
  }

  toggleDemolish() {
    const c = this.controls;
    c.demolishMode = !c.demolishMode;
    if (c.demolishMode) c.buildTool = null;
    this.refreshHotbar();
  }

  refreshHotbar() {
    const c = this.controls;
    for (const slot of this.el.hotbar.children) {
      const type = slot.dataset.type;
      if (type) {
        slot.classList.toggle('active', c.buildTool === type);
        slot.classList.toggle('unaffordable', !this.game.canAfford(BUILDINGS[type].cost));
      } else {
        slot.classList.toggle('active', c.demolishMode);
      }
    }
  }

  // -------------------------------------------------------------- Panels

  panelEl(name) { return document.getElementById('panel-' + name); }

  togglePanel(name, force) {
    const el = this.panelEl(name);
    if (!el) return;
    const show = force !== undefined ? force : el.classList.contains('hidden');
    // Inventory and stats share a corner; close the other.
    if (show && name === 'inventory') this.togglePanel('stats', false);
    if (show && name === 'stats') this.togglePanel('inventory', false);
    el.classList.toggle('hidden', !show);
    if (show) { this.openPanels.add(name); this.refreshPanel(name); }
    else this.openPanels.delete(name);
    if (name === 'entity' && !show) this.controls.selected = null;
  }

  closeAll() {
    for (const name of [...this.openPanels]) this.togglePanel(name, false);
  }

  anyPanelOpen() { return this.openPanels.size > 0; }

  openEntity(ent) {
    this.controls.selected = ent;
    this.togglePanel('entity', true);
  }

  refreshOpenPanels() {
    for (const name of this.openPanels) this.refreshPanel(name);
  }

  refreshPanel(name) {
    switch (name) {
      case 'build': return this.renderBuild();
      case 'research': return this.renderResearch();
      case 'inventory': return this.renderInventory();
      case 'stats': return this.renderStats();
      case 'entity': return this.renderEntity();
      case 'help': return this.renderHelp();
      case 'map': return this.renderer.renderMinimap(this.el.minimap);
    }
  }

  // ------------------------------------------------------------ Build menu

  renderBuild() {
    const body = this.panelEl('build').querySelector('.panel-body');
    const game = this.game;
    const cats = [
      ['extraction', 'Extraction'], ['logistics', 'Logistics'], ['power', 'Power'],
      ['processing', 'Processing'], ['silicon', 'Silicon Line'], ['products', 'Products'],
    ];
    body.innerHTML = '';
    for (const [cat, label] of cats) {
      const types = BUILD_ORDER.filter(t => BUILDINGS[t].cat === cat && game.unlockedBuildings.has(t));
      if (!types.length) continue;
      const catDiv = document.createElement('div');
      catDiv.className = 'build-cat';
      catDiv.textContent = label;
      body.appendChild(catDiv);
      const grid = document.createElement('div');
      grid.className = 'build-grid';
      for (const type of types) {
        const def = BUILDINGS[type];
        const item = document.createElement('div');
        item.className = 'build-item';
        if (!game.canAfford(def.cost)) item.classList.add('unaffordable');
        if (this.controls.buildTool === type) item.classList.add('active');
        item.title = def.desc;
        item.innerHTML = `<img src="${this.buildingUrl(type)}" alt=""><span class="bname">${def.name}</span>
          <span class="bcost">${costEntries(def.cost).map(([id, n]) =>
            `<span class="${game.invCount(id) >= n ? '' : 'lack'}">${this.itemImg(id, true)}${n}</span>`).join('')}</span>`;
        item.onclick = () => { this.selectTool(type); this.renderBuild(); };
        grid.appendChild(item);
      }
      body.appendChild(grid);
    }
  }

  // ------------------------------------------------------------- Research

  renderResearch() {
    const body = this.panelEl('research').querySelector('.panel-body');
    const game = this.game;
    body.innerHTML = '';

    const tabs = document.createElement('div');
    tabs.className = 'tabs';
    for (const [id, label] of [['tech', 'Research'], ['upgrades', 'Compute Upgrades']]) {
      const b = document.createElement('button');
      b.textContent = label;
      if (this.researchTab === id) b.classList.add('active');
      b.onclick = () => { this.researchTab = id; this.renderResearch(); };
      tabs.appendChild(b);
    }
    body.appendChild(tabs);

    if (this.researchTab === 'tech') {
      const states = { available: [], locked: [], done: [] };
      for (const tech of TECHS) states[game.techState(tech)].push(tech);
      for (const tech of states.available.concat(states.locked, states.done)) {
        const state = game.techState(tech);
        const div = document.createElement('div');
        div.className = 'tech' + (state === 'done' ? ' done' : '');
        const unlockNames = (tech.unlocks.buildings || []).map(b => BUILDINGS[b].name)
          .concat((tech.unlocks.recipes || []).map(r => {
            const out = Object.keys(RECIPES[r].out)[0];
            return ITEMS[out] ? ITEMS[out].name : r;
          }));
        let html = `<div class="tname">${tech.name}</div><div class="tdesc">${tech.desc}</div>`;
        if (unlockNames.length) html += `<div class="tdesc">Unlocks: ${unlockNames.join(', ')}</div>`;
        if (state === 'locked') {
          const missing = tech.requires.filter(r => !game.researched.has(r))
            .map(r => game.techById(r).name).join(', ');
          html += `<div class="tdesc">Requires: ${missing}</div>`;
        } else if (state === 'available') {
          html += `<div class="tcost">${this.costHtml(tech.cost.items || {}, tech.cost.compute || 0)}</div>`;
        }
        div.innerHTML = html;
        if (state === 'available') {
          const btn = document.createElement('button');
          btn.textContent = 'Research';
          btn.disabled = !game.canResearch(tech);
          btn.onclick = () => {
            if (game.researchTech(tech.id)) {
              this.rebuildHotbar();
              this.refreshOpenPanels();
            }
          };
          div.appendChild(btn);
        } else if (state === 'done') {
          div.innerHTML += '<div class="tdesc">✔ Researched</div>';
        }
        body.appendChild(div);
      }
    } else {
      const info = document.createElement('div');
      info.className = 'tdesc tech';
      info.innerHTML = `Compute available: <b style="color:var(--accent)">${fmt(game.compute)}</b> (+${fmt(game.computeRate)}/s)<br>
        Repeatable upgrades — costs grow exponentially. Scale those data centers.`;
      body.appendChild(info);
      for (const up of UPGRADES) {
        const lvl = game.upgradeLevel(up.id);
        const maxed = up.max && lvl >= up.max;
        const cost = game.upgradeCostFor(up);
        const div = document.createElement('div');
        div.className = 'tech';
        div.innerHTML = `<div class="tname">${up.name} <span class="lvl">Lv ${lvl}${up.max ? '/' + up.max : ''}</span></div>
          <div class="tdesc">${up.desc}</div>`;
        const btn = document.createElement('button');
        btn.className = 'up-buy';
        btn.textContent = maxed ? 'MAX' : `Buy — ${fmt(cost)} compute`;
        btn.disabled = maxed || game.compute < cost;
        btn.onclick = () => { if (game.buyUpgrade(up.id)) this.renderResearch(); };
        div.appendChild(btn);
        body.appendChild(div);
      }
    }
  }

  // ---------------------------------------------------- Inventory & stats

  renderInventory() {
    const body = this.panelEl('inventory').querySelector('.panel-body');
    const game = this.game;
    const ids = Object.keys(ITEMS).filter(id => game.invCount(id) > 0);
    if (!ids.length) {
      body.innerHTML = '<div class="tdesc">Empty. Hold <span class="kbd">SPACE</span> near ore to hand-mine, or collect from chests and machines.</div>';
      return;
    }
    body.innerHTML = `<div class="inv-grid">${ids.map(id =>
      `<div class="inv-slot" title="${ITEMS[id].name}">${this.itemImg(id)}<span class="cnt">${fmt(game.invCount(id))}</span></div>`
    ).join('')}</div>`;
  }

  renderStats() {
    const body = this.panelEl('stats').querySelector('.panel-body');
    const game = this.game;
    const rows = Object.keys(ITEMS)
      .filter(id => (game.totals[id] || 0) > 0)
      .map(id => `<tr><td>${this.itemImg(id, true)} ${ITEMS[id].name}</td>
        <td class="rate">${fmt(game.productionRate(id) * 60)}/min</td>
        <td class="total">${fmt(game.totals[id])}</td></tr>`);
    body.innerHTML = rows.length
      ? `<table class="stats-table"><tr><td class="label"></td><td class="rate">rate</td><td class="total">total</td></tr>${rows.join('')}</table>`
      : '<div class="tdesc">Nothing produced yet.</div>';
  }

  // ------------------------------------------------------------- Entity

  renderEntity() {
    const ent = this.controls.selected;
    const panel = this.panelEl('entity');
    if (!ent || !this.game.entities.includes(ent)) {
      this.togglePanel('entity', false);
      return;
    }
    const game = this.game;
    const def = BUILDINGS[ent.type];
    panel.querySelector('.panel-title').textContent = def.name;
    const body = panel.querySelector('.panel-body');
    body.innerHTML = '';
    const add = (html) => {
      const d = document.createElement('div');
      d.className = 'entity-row';
      d.innerHTML = html;
      body.appendChild(d);
      return d;
    };

    add(`<div class="tdesc">${def.desc}</div>`);

    if (ent.kind === 'machine') {
      const recipes = (BUILDING_RECIPES[ent.type] || []).filter(r => game.unlockedRecipes.has(r));
      if (recipes.length > 1) {
        const row = add('<div class="label">Recipe</div><div class="recipe-grid"></div>');
        const grid = row.querySelector('.recipe-grid');
        for (const rid of recipes) {
          const out = Object.keys(RECIPES[rid].out)[0];
          const btn = document.createElement('div');
          btn.className = 'recipe-btn' + (ent.recipe === rid ? ' active' : '');
          btn.title = this.recipeTooltip(rid);
          btn.innerHTML = this.itemImg(out);
          btn.onclick = () => { game.selectRecipe(ent, rid); this.renderEntity(); };
          grid.appendChild(btn);
        }
      }
      if (ent.recipe) {
        const r = RECIPES[ent.recipe];
        add(`<div class="label">Recipe: ${this.recipeText(ent.recipe)} (${r.time}s)</div>`);
        // Input buffer with click-to-feed.
        const row = add('<div class="label">Inputs — click to feed from inventory</div><div class="buf"></div>');
        const buf = row.querySelector('.buf');
        for (const id of Object.keys(r.in)) {
          const slot = document.createElement('div');
          slot.className = 'buf-slot clickable';
          slot.title = `Feed ${ITEMS[id].name} (you have ${fmt(game.invCount(id))})`;
          slot.innerHTML = `${this.itemImg(id, true)}<span class="cnt">${ent.inBuf[id] || 0}/8</span>`;
          slot.onclick = () => { game.depositItem(ent, id, 8); this.renderEntity(); };
          buf.appendChild(slot);
        }
        add(`<div class="label">Progress</div><div class="progress-outer"><div class="progress-inner" style="width:${Math.round((ent.crafting ? ent.progress : 0) * 100)}%"></div></div>`);
      } else {
        add('<div class="tdesc" style="color:var(--warn)">No recipe selected.</div>');
      }
    }

    if (ent.kind === 'miner') {
      const ore = game.world.oreTypeAt(ent.x, ent.y);
      add(`<div class="label">Deposit</div>${ore
        ? `${this.itemImg(ore, true)} ${ITEMS[ore].name} — ${fmt(game.world.oreAmountAt(ent.x, ent.y))} left`
        : '<span style="color:var(--bad)">Depleted</span>'}`);
    }

    if (ent.kind === 'generator') {
      if (def.burnTime > 0) {
        const row = add(`<div class="label">Fuel</div><div class="buf"></div>`);
        const slot = document.createElement('div');
        slot.className = 'buf-slot clickable';
        slot.title = `Insert coal (you have ${fmt(game.invCount('coal'))})`;
        slot.innerHTML = `${this.itemImg('coal', true)}<span class="cnt">${ent.fuel}/20</span>`;
        slot.onclick = () => { game.depositItem(ent, 'coal', 20); this.renderEntity(); };
        row.querySelector('.buf').appendChild(slot);
      }
      add(`<div class="label">Output</div>${def.powerGen * game.mult.genOutput} power${def.burnTime ? (ent.burnLeft > 0 ? ' — burning' : ' — idle') : ''}`);
    }

    if (ent.kind === 'chest') {
      const entries = costEntries(ent.inv);
      add(`<div class="label">Contents (${entries.reduce((a, [, n]) => a + n, 0)}/400)</div><div class="buf">${
        entries.length ? entries.map(([id, n]) => `<div class="buf-slot">${this.itemImg(id, true)}<span class="cnt">${fmt(n)}</span></div>`).join('') : '<span class="tdesc">empty</span>'
      }</div>`);
    }

    if (ent.kind === 'datacenter') {
      const slots = game.dcSlots();
      const used = ent.racks.rack + ent.racks.ai_rack;
      add(`<div class="label">Racks</div>${used}/${slots} slots —
        ${ent.racks.rack}× ${this.itemImg('rack', true)} + ${ent.racks.ai_rack}× ${this.itemImg('ai_rack', true)}`);
      add(`<div class="label">Compute</div>+${fmt((ent.racks.rack + ent.racks.ai_rack * 10) * game.mult.computeRate)}/s at full power`);
      const actions = add('<div class="entity-actions"></div>').firstChild;
      for (const id of ['rack', 'ai_rack']) {
        if (game.invCount(id) > 0 && used < slots && game.unlockedRecipes.has(id) || game.invCount(id) > 0) {
          const b = document.createElement('button');
          b.textContent = `Install ${ITEMS[id].name} (${fmt(game.invCount(id))})`;
          b.disabled = used >= slots || game.invCount(id) === 0;
          b.onclick = () => { game.depositItem(ent, id, 1); this.renderEntity(); };
          actions.appendChild(b);
        }
      }
    }

    // Output buffer + actions.
    if (ent.outBuf && costEntries(ent.outBuf).length) {
      add(`<div class="label">Output buffer</div><div class="buf">${
        costEntries(ent.outBuf).map(([id, n]) => `<div class="buf-slot">${this.itemImg(id, true)}<span class="cnt">${n}</span></div>`).join('')
      }</div>`);
    }
    if (def.power) add(`<div class="label">Power use</div>${Math.round(def.power * game.mult.powerUse)} ${game.power.sat < 1 ? `<span style="color:var(--bad)">(grid at ${Math.round(game.power.sat * 100)}%)</span>` : ''}`);

    const actions = document.createElement('div');
    actions.className = 'entity-actions';
    if ((ent.outBuf && costEntries(ent.outBuf).length) || (ent.inv && costEntries(ent.inv).length)) {
      const collect = document.createElement('button');
      collect.textContent = 'Collect';
      collect.onclick = () => { game.collectFrom(ent); this.renderEntity(); };
      actions.appendChild(collect);
    }
    const demolish = document.createElement('button');
    demolish.className = 'danger';
    demolish.textContent = 'Demolish (refund)';
    demolish.onclick = () => {
      game.demolish(ent.x, ent.y);
      this.togglePanel('entity', false);
    };
    actions.appendChild(demolish);
    body.appendChild(actions);
  }

  recipeText(rid) {
    const r = RECIPES[rid];
    const fmtSide = (side) => Object.entries(side).map(([id, n]) => `${n} ${ITEMS[id].name}`).join(' + ');
    return `${fmtSide(r.in)} → ${fmtSide(r.out)}`;
  }

  recipeTooltip(rid) {
    return `${this.recipeText(rid)} (${RECIPES[rid].time}s)`;
  }

  // ---------------------------------------------------------------- Help

  renderHelp() {
    const body = this.panelEl('help').querySelector('.panel-body');
    body.innerHTML = `
      <div class="help-keys">
        <div><span class="kbd">WASD</span> move &nbsp; <span class="kbd">SPACE</span> hand-mine ore (hold)</div>
        <div><span class="kbd">1–0</span> hotbar &nbsp; <span class="kbd">B</span> build menu &nbsp; <span class="kbd">R</span> rotate &nbsp; <span class="kbd">Q</span> copy hovered</div>
        <div><span class="kbd">Click</span> place / open machine &nbsp; <span class="kbd">drag</span> lay belts</div>
        <div><span class="kbd">X</span> demolish mode &nbsp; <span class="kbd">Right-click</span> cancel / quick-demolish</div>
        <div><span class="kbd">T</span> research &nbsp; <span class="kbd">I</span> inventory &nbsp; <span class="kbd">P</span> stats &nbsp; <span class="kbd">M</span> map &nbsp; <span class="kbd">Esc</span> close</div>
        <div><span class="kbd">Mouse wheel</span> zoom</div>
      </div>
      <div class="help-section">
        Build the entire silicon supply chain: mine ore → smelt → grow crystals →
        slice wafers → lithography → dice → package CPUs/GPUs → assemble servers →
        integrate racks → deploy data centers → earn <b style="color:var(--accent)">Compute</b> →
        buy exponential upgrades and scale to AGI.
      </div>
      <div class="help-section">
        Belts feed machines they point into; machines eject from their arrow side.
        Machines need power — keep generators fueled. The game autosaves.
      </div>
      <div class="save-actions">
        <button id="btn-save">Save now</button>
        <button id="btn-export">Copy save</button>
        <button id="btn-reset" class="danger">New game</button>
      </div>
      <div class="help-section">Demo / dev:</div>
      <div class="save-actions">
        <button id="btn-endgame" title="Unlocks all research, grants resources and upgrades, and builds a working endgame megafactory next to spawn.">⚡ Skip to endgame</button>
      </div>`;
    document.getElementById('btn-save').onclick = () => this.onSave && this.onSave();
    document.getElementById('btn-export').onclick = () => this.onExport && this.onExport();
    document.getElementById('btn-reset').onclick = () => this.onReset && this.onReset();
    document.getElementById('btn-endgame').onclick = () => this.onEndgame && this.onEndgame();
  }

  // ------------------------------------------------------------ Hint bar

  currentHint() {
    const game = this.game;
    const has = (type) => game.entities.some(e => e.type === type || (type === 'miner' && e.kind === 'miner'));
    const raw = (game.invCount('iron_ore') || 0);
    if (!has('miner') && raw < 10 && !game.canAfford(BUILDINGS.miner.cost)) {
      return 'Hold SPACE near an ore deposit to hand-mine 10 Iron Ore.';
    }
    if (!has('miner')) return 'Build a Miner (1) on an ore patch — press R to rotate its output.';
    if (!has('smelter')) return 'Build a Smelter (3) and belt ore into it.';
    if (!has('coal_gen')) return 'Build a Coal Generator (4) and feed it coal — machines need power.';
    if (!has('chest')) return 'Build a Chest (5) at the end of a belt, then collect from it.';
    if (game.researched.size === 0) return 'Open Research (T): smelt 20 Iron + 15 Copper for Metallurgy.';
    const next = TECHS.find(t => game.techState(t) === 'available');
    if (next) return `Next research: ${next.name} (T)`;
    return '';
  }

  // ---------------------------------------------------------------- Tick

  tick(dt) {
    const game = this.game;
    // Drain notifications into toasts.
    while (game.notifications.length) this.toast(game.notifications.shift());

    this.refreshClock -= dt;
    if (this.refreshClock <= 0) {
      this.refreshClock = 0.25;
      // HUD
      const p = game.power;
      const pct = p.demand > 0 ? Math.min(1, p.supply / p.demand) : 1;
      this.el.powerFill.style.width = `${Math.round(pct * 100)}%`;
      this.el.powerFill.classList.toggle('brownout', p.sat < 1);
      this.el.powerText.textContent = `${fmt(Math.round(p.demand))} / ${fmt(Math.round(p.supply))}`;
      this.el.computeText.textContent = fmt(game.compute);
      this.el.computeRate.textContent = game.computeRate > 0 ? `+${fmt(game.computeRate)}/s` : '';
      this.el.hint.textContent = this.currentHint();
      this.refreshHotbar();
      // Live-refresh open data panels.
      for (const name of this.openPanels) {
        if (name !== 'build' && name !== 'help') this.refreshPanel(name);
      }
    }
  }
}
