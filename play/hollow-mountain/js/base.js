// HOLLOW MOUNTAIN v2 - persistent base/meta state.
// Owner: core builder. Contract: docs/design/architecture.md ("js/base.js").
// Banked materials, building levels, gear, museum/codex, objectives, records.
// All costs/effects are data in MS.config; this module interprets them.
'use strict';
window.MS = window.MS || {};

MS.base = (function () {
  // ---- state ---------------------------------------------------------------
  const materials = new Map();      // oreKey -> qty banked
  const buildings = {};             // buildingKey -> level (0 if unbuilt)
  const gear = {};                  // gearKey -> true
  const codex = {};                 // oreId -> {count, bestCombo}; entry exists = discovered
  const records = { depthRecord: 0, totalRuns: 0, bestLevel: 1, bestCombo: 0 };
  let objectives = [];              // [{kind, text, target, progress, done, reward, ...match fields}]
  const relics = { count: 0 };      // Ancient Relics found (boons cycle config.relicBoons)
  let provisions = {};              // provisionKey -> true (bought, unconsumed; one-run buffs)

  // Best combo chain COUNT seen per ore BEFORE that ore has ever been banked;
  // merged into the codex entry the moment deposit() discovers the ore.
  const pendingBestCombo = {};      // oreId -> chain count

  let wired = false;                // event subscriptions installed once

  // ---- small helpers ---------------------------------------------------------
  function oreByKey(key) {
    const ores = MS.config.ores;
    for (let i = 1; i < ores.length; i++) if (ores[i] && ores[i].key === key) return ores[i];
    return null;
  }
  function oreById(id) {
    const o = MS.config.ores[id];
    return o || null;
  }
  function buildingByKey(key) {
    return MS.config.buildings.find(b => b.key === key) || null;
  }
  function gearByKey(key) {
    return MS.config.gear.find(g => g.key === key) || null;
  }
  function stratumForDepth(y) {
    const strata = MS.config.strata;
    for (const s of strata) if (y >= s.yMin && y < s.yMax) return s;
    return strata[strata.length - 1];
  }
  function level(key) { return buildings[key] | 0; }

  // ---- init -------------------------------------------------------------------
  function init(saveData) {
    // Defaults: every building at 0.
    for (const b of MS.config.buildings) buildings[b.key] = 0;

    if (saveData && typeof saveData === 'object') {
      restore(saveData);
    }

    if (!wired) {
      wired = true;
      MS.events.on('orePickup', onOrePickup);
      MS.events.on('landmarkFound', onLandmarkFound);
      MS.events.on('comboUp', onComboUp);
      MS.events.on('runEnd', onRunEnd);
    }

    refreshObjectives();
    MS.log('info', 'base', 'init', {
      fromSave: !!saveData,
      buildings: Object.assign({}, buildings),
      gear: Object.keys(gear),
      materialKinds: materials.size,
      codexEntries: Object.keys(codex).length,
      objectives: objectives.length,
      records: Object.assign({}, records),
    });
  }

  function restore(d) {
    try {
      // Materials: known ore keys, non-negative integers.
      if (d.materials && typeof d.materials === 'object') {
        for (const k of Object.keys(d.materials)) {
          const q = Math.floor(Number(d.materials[k]));
          if (oreByKey(k) && isFinite(q) && q > 0) materials.set(k, q);
        }
      }
      // Buildings: clamp to [0, max].
      if (d.buildings && typeof d.buildings === 'object') {
        for (const k of Object.keys(d.buildings)) {
          const b = buildingByKey(k);
          if (!b) continue;
          const lv = Math.floor(Number(d.buildings[k]));
          if (isFinite(lv)) buildings[k] = MS.util.clamp(lv, 0, b.max);
        }
      }
      // Gear: known keys only.
      if (d.gear && typeof d.gear === 'object') {
        for (const k of Object.keys(d.gear)) {
          if (gearByKey(k) && d.gear[k]) gear[k] = true;
        }
      }
      // Codex: known ore ids, sane numbers.
      if (d.codex && typeof d.codex === 'object') {
        for (const k of Object.keys(d.codex)) {
          const id = Math.floor(Number(k));
          const e = d.codex[k];
          if (!oreById(id) || !e || typeof e !== 'object') continue;
          const count = Math.floor(Number(e.count));
          const best = Number(e.bestCombo);
          if (isFinite(count) && count > 0) {
            codex[id] = { count, bestCombo: isFinite(best) && best > 0 ? best : 0 };
          }
        }
      }
      // Relics + provisions.
      if (d.relics && isFinite(Number(d.relics.count))) {
        relics.count = Math.max(0, Math.floor(Number(d.relics.count)));
      }
      if (d.provisions && typeof d.provisions === 'object') {
        for (const k of Object.keys(d.provisions)) {
          if (d.provisions[k] && (MS.config.provisions || []).some(p => p.key === k)) provisions[k] = true;
        }
      }
      // Records.
      if (d.records && typeof d.records === 'object') {
        for (const k of ['depthRecord', 'totalRuns', 'bestLevel', 'bestCombo']) {
          const v = Number(d.records[k]);
          if (isFinite(v) && v >= 0) records[k] = v;
        }
      }
      // Objectives: keep well-formed, unfinished ones.
      if (Array.isArray(d.objectives)) {
        objectives = d.objectives.filter(o =>
          o && typeof o === 'object' && !o.done &&
          typeof o.kind === 'string' && typeof o.text === 'string' &&
          isFinite(Number(o.target)) && o.reward && typeof o.reward === 'object'
        ).map(o => Object.assign({}, o, {
          target: Number(o.target),
          progress: isFinite(Number(o.progress)) ? Number(o.progress) : 0,
          done: false,
        })).slice(0, MS.config.objectives.active + 2);   // +2: possible Archive slots
      }
    } catch (e) {
      MS.log('error', 'base', 'restore failed, keeping partial state', { err: String(e) });
    }
  }

  // ---- economy -------------------------------------------------------------------
  function canAfford(cost) {
    if (!cost || typeof cost !== 'object') return false;
    for (const k of Object.keys(cost)) {
      if ((materials.get(k) || 0) < cost[k]) return false;
    }
    return true;
  }

  function spend(cost) {
    for (const k of Object.keys(cost)) {
      const left = (materials.get(k) || 0) - cost[k];
      if (left > 0) materials.set(k, left);
      else materials.delete(k);
    }
  }

  function gain(bundle) {
    for (const k of Object.keys(bundle)) {
      const q = Math.floor(bundle[k]);
      if (q > 0) materials.set(k, (materials.get(k) || 0) + q);
    }
  }

  function build(key) {
    const b = buildingByKey(key);
    if (!b) {
      MS.log('warn', 'base', 'build: unknown building', { key });
      return false;
    }
    const cur = level(key);
    if (cur >= b.max) {
      MS.log('warn', 'base', 'build: already at max', { key, level: cur });
      return false;
    }
    const cost = b.cost[cur];
    if (!canAfford(cost)) {
      MS.log('debug', 'base', 'build: cannot afford', { key, level: cur + 1, cost });
      return false;
    }
    spend(cost);
    buildings[key] = cur + 1;
    MS.log('info', 'base', 'built', { key, level: cur + 1, cost });
    MS.events.emit('build', { key, level: cur + 1 });
    if (key === 'surveyor' || key === 'archive') refreshObjectives();
    return true;
  }

  function craftGear(key) {
    const g = gearByKey(key);
    if (!g) {
      MS.log('warn', 'base', 'craftGear: unknown gear', { key });
      return false;
    }
    if (gear[key]) {
      MS.log('warn', 'base', 'craftGear: already owned', { key });
      return false;
    }
    if (level('suitlab') < g.labLevel) {
      MS.log('debug', 'base', 'craftGear: lab level too low', { key, need: g.labLevel, have: level('suitlab') });
      return false;
    }
    if (g.needs && !gear[g.needs]) {
      MS.log('debug', 'base', 'craftGear: missing prerequisite', { key, needs: g.needs });
      return false;
    }
    if (!canAfford(g.cost)) {
      MS.log('debug', 'base', 'craftGear: cannot afford', { key, cost: g.cost });
      return false;
    }
    spend(g.cost);
    gear[key] = true;
    MS.log('info', 'base', 'gear crafted', { key });
    MS.events.emit('gearCrafted', { key });
    return true;
  }

  // Convert tradeRate units of one ore into 1 unit of an adjacent-tier ore.
  function trade(fromKey, toKey) {
    const rate = kit().tradeRate;
    if (rate <= 0) {
      MS.log('debug', 'base', 'trade: no trading post', {});
      return false;
    }
    const from = oreByKey(fromKey), to = oreByKey(toKey);
    if (!from || !to || fromKey === toKey) {
      MS.log('warn', 'base', 'trade: bad ore keys', { fromKey, toKey });
      return false;
    }
    if (to.tradeable === false || from.tradeable === false) {
      // chase ores (heartshard, diamond, relics) are found, never minted or spent
      MS.log('debug', 'base', 'trade: ore is not tradeable', { fromKey, toKey });
      return false;
    }
    if (Math.abs(from.tier - to.tier) > 1) {
      // same-tier swaps are allowed (a sink for lopsided surpluses)
      MS.log('debug', 'base', 'trade: tiers too far apart', { from: from.tier, to: to.tier });
      return false;
    }
    if ((materials.get(fromKey) || 0) < rate) {
      MS.log('debug', 'base', 'trade: insufficient materials', { fromKey, need: rate });
      return false;
    }
    spend({ [fromKey]: rate });
    gain({ [toKey]: 1 });
    MS.log('info', 'base', 'trade', { from: fromKey, to: toKey, rate });
    MS.events.emit('trade', { from: fromKey, to: toKey, qty: 1, rate });
    return true;
  }

  // ---- kit: aggregated permanent effects from all buildings -------------------------
  // Values are additive deltas over MS.config.player baselines (the player module
  // applies them). fx entries for levels 1..owned are accumulated; tradeRate takes
  // the newest (best) level's rate rather than a sum.
  function kit() {
    const k = {
      digMul: 0, pickTier: 0, jumpMul: 0, speedMul: 0,
      oilAdd: 0, lightAdd: 0, cargoAdd: 0,
      startDepths: [0], startLevel: 0, fourthChoice: false,
      pods: 0, heatTier: 0, tradeRate: 0,
      resonanceKey: false,
      yieldChance: 0, objSlots: 0, relicAmp: 0,
      // set bonuses hang in the Museum: the building must exist to grant them
      xpMul: (level('museum') > 0 ? museumSets() : 0) * MS.config.museumSetBonus,
    };
    for (const b of MS.config.buildings) {
      const lv = level(b.key);
      for (let i = 0; i < lv; i++) {
        const fx = b.fx[i] || {};
        if (fx.digMul) k.digMul += fx.digMul;
        if (fx.pickTier) k.pickTier += fx.pickTier;
        if (fx.jumpMul) k.jumpMul += fx.jumpMul;
        if (fx.speedMul) k.speedMul += fx.speedMul;
        if (fx.oilAdd) k.oilAdd += fx.oilAdd;
        if (fx.lightAdd) k.lightAdd += fx.lightAdd;
        if (fx.startDepth) k.startDepths.push(fx.startDepth);
        if (fx.startLevel) k.startLevel += fx.startLevel;
        if (fx.fourthChoice) k.fourthChoice = true;
        if (fx.pods) k.pods += fx.pods;
        if (fx.heatTier) k.heatTier += fx.heatTier;
        if (fx.tradeRate) k.tradeRate = fx.tradeRate; // newest level wins (rates improve)
        if (fx.resonanceKey) k.resonanceKey = true;
        if (fx.yieldChance) k.yieldChance += fx.yieldChance;
        if (fx.objSlots) k.objSlots += fx.objSlots;
        if (fx.relicAmp) k.relicAmp += fx.relicAmp;
      }
    }
    // Ancient Relic boons, amplified by the Gem Shrine.
    const rb = relicBonuses(k.relicAmp);
    k.digMul += rb.digMul; k.xpMul += rb.xpMul; k.oilAdd += rb.oilAdd;
    k.cargoAdd += rb.cargoAdd; k.lightAdd += rb.lightAdd; k.speedMul += rb.speedMul;
    return k;
  }

  // ---- Ancient Relics: permanent boons, cycling config.relicBoons ------------------
  function relicBonuses(amp) {
    const out = { digMul: 0, xpMul: 0, oilAdd: 0, cargoAdd: 0, lightAdd: 0, speedMul: 0 };
    const boons = MS.config.relicBoons || [];
    if (!boons.length || relics.count <= 0) return out;
    const mul = 1 + Math.max(0, amp || 0);
    for (let i = 0; i < relics.count; i++) {
      const fx = boons[i % boons.length].fx;
      for (const key of Object.keys(fx)) {
        if (out[key] !== undefined) out[key] += fx[key] * mul;
      }
    }
    // additive counts stay whole numbers after amplification
    out.oilAdd = Math.round(out.oilAdd);
    out.cargoAdd = Math.floor(out.cargoAdd);
    return out;
  }

  // A relic was mined: advance the cycle and return the boon's toast text.
  function relicFound() {
    const boons = MS.config.relicBoons || [];
    const boon = boons.length ? boons[relics.count % boons.length] : null;
    relics.count += 1;
    MS.log('info', 'base', 'relic found', { count: relics.count, boon: boon ? boon.fx : null });
    return { count: relics.count, text: boon ? boon.text : 'The relic hums with something old.' };
  }

  // ---- Provisions: one-run buffs bought at the shaft (surplus sinks) ----------------
  function buyProvision(key) {
    const def = (MS.config.provisions || []).find(p => p.key === key);
    if (!def) {
      MS.log('warn', 'base', 'buyProvision: unknown key', { key });
      return false;
    }
    if (provisions[key]) return false;
    if (def.building && level(def.building) <= 0) {
      MS.log('debug', 'base', 'buyProvision: building not built', { key, building: def.building });
      return false;
    }
    if (!canAfford(def.cost)) return false;
    spend(def.cost);
    provisions[key] = true;
    MS.log('info', 'base', 'provision bought', { key, cost: def.cost });
    MS.events.emit('provisionBought', { key });
    return true;
  }

  // Consume all bought provisions (called by the player at run start); returns
  // their summed fx: {oilMul, digMul, xpMul, cargoAdd}.
  function takeProvisions() {
    const out = { oilMul: 0, digMul: 0, xpMul: 0, cargoAdd: 0 };
    const defs = MS.config.provisions || [];
    let any = false;
    for (const def of defs) {
      if (!provisions[def.key]) continue;
      any = true;
      for (const key of Object.keys(def.fx)) {
        if (out[key] !== undefined) out[key] += def.fx[key];
      }
    }
    if (any) {
      MS.log('info', 'base', 'provisions consumed', { taken: Object.keys(provisions), fx: out });
      provisions = {};
    }
    return out;
  }

  // ---- card pool: starter cards + cards whose building gate is met -------------------
  function cardPool() {
    const pool = [];
    for (const c of MS.config.cards) {
      if (c.pool === 'starter') pool.push(c.key);
      else if (Array.isArray(c.pool) && level(c.pool[0]) >= c.pool[1]) pool.push(c.key);
    }
    return pool;
  }

  // ---- deposit: bank a haul (run end + mid-run pods) ---------------------------------
  function deposit(haul) {
    if (!haul || typeof haul !== 'object') return;
    const banked = {};
    for (const key of Object.keys(haul)) {
      const qty = Math.floor(Number(haul[key]));
      const ore = oreByKey(key);
      if (!ore || !isFinite(qty) || qty <= 0) continue;
      materials.set(key, (materials.get(key) || 0) + qty);
      banked[key] = qty;
      let entry = codex[ore.id];
      const isNew = !entry;
      if (isNew) {
        entry = codex[ore.id] = { count: 0, bestCombo: 0 };
        if (pendingBestCombo[ore.id]) {
          entry.bestCombo = pendingBestCombo[ore.id];
          delete pendingBestCombo[ore.id];
        }
      }
      entry.count += qty;
      if (isNew) {
        MS.log('info', 'base', 'ore discovered', { oreId: ore.id, key });
        MS.events.emit('discovery', { oreId: ore.id });
      }
    }
    if (Object.keys(banked).length) {
      MS.log('info', 'base', 'deposit banked', { banked, museumSets: museumSets() });
    }
  }

  // ---- museum ---------------------------------------------------------------------------
  function museumSets() {
    let sets = 0;
    for (const s of MS.config.strata) {
      let complete = true;
      for (const id of s.oreIds) {
        if (!codex[id] || codex[id].count <= 0) { complete = false; break; }
      }
      if (complete) sets++;
    }
    return sets;
  }

  // ---- objectives -----------------------------------------------------------------------
  // Generated from config.objectives.templates, scaled by Surveyor level.
  // Progress via events; rewards (band-appropriate bundles) pay immediately.
  function refreshObjectives() {
    const lvl = level('surveyor');
    objectives = objectives.filter(o => !o.done);
    if (lvl <= 0) {
      objectives = [];
      return;
    }
    let slots = MS.config.objectives.active;
    try { slots += Math.max(0, Math.floor(kit().objSlots || 0)); } catch (e) { /* kit unavailable at early init */ }
    let guard = 24;
    while (objectives.length < slots && guard-- > 0) {
      const o = generateObjective(lvl);
      if (!o) break;
      // Avoid an exact duplicate board (same kind + same target/matcher).
      const dupe = objectives.some(x => x.kind === o.kind &&
        x.target === o.target && x.oreKey === o.oreKey && x.feature === o.feature);
      if (dupe) continue;
      objectives.push(o);
      MS.log('info', 'base', 'objective posted', { kind: o.kind, text: o.text, reward: o.reward });
    }
  }

  function generateObjective(lvl) {
    const templates = MS.config.objectives.templates;
    const tpl = templates[Math.floor(Math.random() * templates.length)];
    const maxDepth = MS.config.world.maxDepth;
    const reach = Math.max(records.depthRecord, 100); // plausible working depth

    if (tpl.kind === 'reachDepth') {
      let n = records.depthRecord + 60 + 60 * lvl + Math.random() * 140;
      n = Math.min(maxDepth - 50, Math.round(n / 50) * 50);
      if (n <= records.depthRecord) n = Math.min(maxDepth - 50, records.depthRecord + 50);
      return {
        kind: 'reachDepth',
        text: tpl.text.replace('{n}', String(n)),
        target: n, progress: 0, done: false,
        reward: rewardBundle(n, lvl),
      };
    }

    if (tpl.kind === 'collectOre') {
      // Pick an ore from a stratum within plausible reach (bias deep).
      const reachable = MS.config.strata.filter(s => s.yMin <= reach + 80);
      const s = reachable[Math.max(0, reachable.length - 1 - Math.floor(Math.random() * Math.min(2, reachable.length)))];
      const ids = s.oreIds.filter(id => id !== 17); // never demand heartshard
      const ore = oreById(ids[Math.floor(Math.random() * ids.length)]);
      if (!ore) return null;
      let n = 4 + 3 * lvl + Math.floor(Math.random() * 4);
      if (ore.rarity <= 2) n = Math.max(2, Math.round(n / 2)); // rare ores ask less
      return {
        kind: 'collectOre',
        text: tpl.text.replace('{n}', String(n)).replace('{ore}', ore.name),
        oreId: ore.id, oreKey: ore.key,
        target: n, progress: 0, done: false,
        reward: rewardBundle((s.yMin + s.yMax) / 2, lvl),
      };
    }

    if (tpl.kind === 'enterFeature') {
      const near = MS.config.features.filter(f => f.band[0] <= reach + 300);
      const f = near.length ? near[Math.floor(Math.random() * near.length)] : MS.config.features[0];
      return {
        kind: 'enterFeature',
        text: tpl.text.replace('{feature}', f.desc),
        feature: f.kind,
        target: 1, progress: 0, done: false,
        reward: rewardBundle(f.band[0], lvl),
      };
    }

    if (tpl.kind === 'combo') {
      const n = 2 + lvl + Math.floor(Math.random() * 2); // x3 .. x7
      return {
        kind: 'combo',
        text: tpl.text.replace('{n}', String(n)),
        target: n, progress: 0, done: false,
        reward: rewardBundle(reach, lvl),
      };
    }

    MS.log('warn', 'base', 'unknown objective template kind', { kind: tpl.kind });
    return null;
  }

  // Band-appropriate material bundle scaled by Surveyor level.
  function rewardBundle(depthHint, lvl) {
    const s = stratumForDepth(MS.util.clamp(depthHint, 0, MS.config.world.maxDepth - 1));
    const ids = s.oreIds.filter(id => id !== 17);
    const reward = {};
    const primary = oreById(ids[Math.floor(Math.random() * ids.length)]);
    if (primary) reward[primary.key] = 4 + 2 * lvl + Math.floor(Math.random() * 3);
    if (ids.length > 1 && Math.random() < 0.5) {
      let other = oreById(ids[Math.floor(Math.random() * ids.length)]);
      if (other && primary && other.id !== primary.id) {
        reward[other.key] = 2 + lvl;
      }
    }
    if (!Object.keys(reward).length) reward.coal = 4 + 2 * lvl; // never an empty promise
    return reward;
  }

  function completeObjective(o) {
    if (o.done) return;
    o.done = true;
    o.progress = o.target;
    gain(o.reward);
    MS.log('info', 'base', 'objective complete', { kind: o.kind, text: o.text, reward: o.reward });
    MS.events.emit('objectiveDone', { kind: o.kind, reward: o.reward });
  }

  // ---- event-driven progress ----------------------------------------------------------
  function onOrePickup(d) {
    if (!d) return;
    // Codex best-combo memory (merged on discovery if the ore is not yet banked).
    // Stored as the chain COUNT - the same unit as records.bestCombo; the UI
    // derives the display multiplier from config.combo.
    if (d.combo && isFinite(d.combo.count)) {
      const e = codex[d.oreId];
      if (e) { if (d.combo.count > e.bestCombo) e.bestCombo = d.combo.count; }
      else if (!(pendingBestCombo[d.oreId] >= d.combo.count)) pendingBestCombo[d.oreId] = d.combo.count;
    }
    if (!d.qty) return; // cargo full: nothing collected
    for (const o of objectives) {
      if (o.done || o.kind !== 'collectOre' || o.oreId !== d.oreId) continue;
      o.progress += d.qty;
      if (o.progress >= o.target) completeObjective(o);
    }
  }

  function onLandmarkFound(d) {
    if (!d) return;
    for (const o of objectives) {
      if (o.done || o.kind !== 'enterFeature' || o.feature !== d.kind) continue;
      completeObjective(o);
    }
  }

  function onComboUp(d) {
    if (!d || !isFinite(d.mult)) return;
    for (const o of objectives) {
      if (o.done || o.kind !== 'combo') continue;
      if (d.mult > o.progress) o.progress = Math.min(d.mult, o.target);
      if (d.mult >= o.target) completeObjective(o);
    }
  }

  function onRunEnd(d) {
    if (d && isFinite(d.depth)) {
      for (const o of objectives) {
        if (o.done || o.kind !== 'reachDepth') continue;
        if (d.depth > o.progress) o.progress = Math.min(d.depth, o.target);
        if (d.depth >= o.target) completeObjective(o);
      }
    }
    // Fresh board for the next camp visit (removes completed ones).
    refreshObjectives();
  }

  // ---- serialize -------------------------------------------------------------------------
  function serialize() {
    const mats = {};
    for (const [k, v] of materials) mats[k] = v;
    const cdx = {};
    for (const id of Object.keys(codex)) {
      cdx[id] = { count: codex[id].count, bestCombo: codex[id].bestCombo };
    }
    return {
      materials: mats,
      buildings: Object.assign({}, buildings),
      gear: Object.assign({}, gear),
      codex: cdx,
      records: Object.assign({}, records),
      relics: { count: relics.count },
      provisions: Object.assign({}, provisions),
      objectives: objectives.map(o => Object.assign({}, o, { reward: Object.assign({}, o.reward) })),
    };
  }

  // ---- public API --------------------------------------------------------------------------
  return {
    init,
    materials,
    buildings,
    gear,
    canAfford,
    build,
    craftGear,
    trade,
    kit,
    cardPool,
    deposit,
    codex,
    museumSets,
    records,
    relics,
    relicFound,
    relicBonuses,
    buyProvision,
    takeProvisions,
    get provisions() { return provisions; },
    get objectives() { return objectives; },
    refreshObjectives,
    serialize,
  };
})();
