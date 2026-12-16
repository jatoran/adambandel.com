// HOLLOW MOUNTAIN v2 - player module: gravity movement + collision, digging,
// XP/levels/cards, combo v2 + overdrive, oil/heat/water/lava/gas gates,
// landmark discovery, caches, pulley pods, and the four auto-tools.
// Contract: docs/design/architecture.md "js/player.js".
'use strict';
window.MS = window.MS || {};

MS.player = (function () {
  // ---- tuning constants (module-local feel values; game data lives in config)
  const HALF = 0.38;            // player AABB half-size in tiles
  const SKIN = 0.001;           // collision skin to avoid corner catching
  const SKY_TOP = -8;           // soft ceiling above the mountain
  const GROUND_FRICTION = 40;   // tiles/s^2 damping when idle on the ground
  const AIR_DRAG = 6;           // tiles/s^2 damping when idle in the air
  const JUMP_CUT_GRAV = 2.2;    // gravity multiplier while rising without jump held
  const GLIDE_FALL = 3;         // tiles/s fall cap while gliding (contract)
  const WALL_SLIDE = 1.4;       // tiles/s slide while gripping
  const WALL_CLIMB = 2.4;       // tiles/s climb with up while gripping
  const WALL_FASTSLIDE = 5.0;   // tiles/s slide with down while gripping
  const WALL_COYOTE = 0.12;     // s of wall-jump grace after leaving a wall
  const GRAPNEL_RANGE = 12;     // tiles (20 with Skyhook)
  const GRAPNEL_RANGE_SKY = 20;
  const GRAPNEL_REEL = 16;      // tiles/s reel speed (contract)
  const DASH_SPEED = 26;        // tiles/s during drill dash
  const BLOCK_EMIT_CD = 1.2;    // s between waterBlocked/lavaBlocked emits
  const LANDMARK_CHECK = 0.25;  // s between landmark proximity scans
  const DEPTH_SAMPLE = 2.0;     // s between runStats depth samples (contract)
  const HEAT_OVER_FULL = 300;   // m past suit rating for the max 3x fill rate
  const SWIM_UP = 5.0;          // tiles/s swim-up target (scaled by suit frac)
  const SWIM_SINK = 1.6;        // tiles/s gentle sink when idle in water
  const SWIM_ACCEL = 22;        // tiles/s^2 water accel

  const ORBIT_RADIUS = 2.2;
  const ORBIT_SPEED = 1.6;      // rad/s
  const ORBIT_FRAC = 0.30;      // of digDps
  const ORBIT_TICK = 1 / 12;    // damage tick interval

  const THUMPER_PERIOD = 6;
  const THUMPER_FRAC = 0.55;
  const HALO_PERIOD = 6;        // Seismic Halo: each orbit bit pulses on this cadence
  const HALO_RADIUS = 2;

  const DRONE_SPEED = 4;        // tiles/s through air (2x with The Swarm)
  const DRONE_FRAC = 0.60;
  const DRONE_SEEK_R = 9;
  const DRONE_RETARGET = 2;     // s, anti-stuck retarget cadence
  const DRONE_TICK = 1 / 12;
  const DRONE_LEASH = 14;       // beyond this, snap back to player
  const DRONE_CHEW_DIST = 1.3;  // distance to ore tile center to start chewing

  const DROP_MAX = 96;          // loose ore drops alive at once (oldest banks itself)
  const DROP_GRAV = 24;         // tiles/s^2 while a drop settles
  const DROP_FALL_MAX = 15;     // drop terminal fall speed
  const DROP_FLY = 14;          // tiles/s toward the miner once attracted
  const DROP_COLLECT_R = 0.55;  // pickup distance

  // ---- config lookups built once (config.js loads before this file)
  const CARD_BY_KEY = {};
  const EVO_BY_KEY = {};
  const FX_CARDS = {};          // fxKey -> [card defs carrying that fx]
  for (const def of MS.config.cards) {
    CARD_BY_KEY[def.key] = def;
    if (def.fx) {
      for (const fk in def.fx) {
        if (!FX_CARDS[fk]) FX_CARDS[fk] = [];
        FX_CARDS[fk].push(def);
      }
    }
  }
  for (const def of MS.config.evolutions) EVO_BY_KEY[def.key] = def;

  // ---- state
  let state = null;             // the contract state object
  let running = false;          // true between beginRun and endRun
  let kitCache = null;          // MS.base.kit() snapshot (invalidated on build/craft)
  let startDepth = 0;           // depart depth; records only count depth below it
  let runBestCombo = 0;
  let odLatch = false;          // overdrive spent: no recharge until the tier falls
  let runHaul = {};             // oreKey -> total qty collected this run (incl. pods)
  let suppressGains = false;    // true while carving the spawn berth

  let pendingPicks = [];        // queue of 'level' | 'cache' card picks
  let awaiting = null;          // {choices:[key], cache:bool} while the picker is open

  let lampLowEmitted = false;
  let vaultHinted = false;
  let frenzyT = 0;              // Ore Fever window remaining (s)
  let lastStratumKey = null;
  const heatWarned = { h5: false, h8: false };

  // movement
  let coyoteT = 0, jumpBufferT = 0, airJumps = 0, prevJump = false;
  let lastIdx = 0;              // horizontal input this frame (grapnel aim)
  let walled = 0, wallCoyoteT = 0, wallCoyoteDir = 0;
  let wallMiningLocked = false; // true while climbing without explicit A/D mining intent
  let grapple = null;           // {hx, hy, lastD, stall}
  let dashSt = null;            // {dx, dy, rem}
  let dashCdT = 0;
  let blockedX = null, blockedY = null;   // {x, y, dir, kind} per frame
  let pendWater = null, pendLava = null;  // blocked-by-gear hits this frame
  let waterBlockT = 0, lavaBlockT = 0;
  let landVy = 0;               // vy at the moment of a downward block (landing weight)

  // environment / discovery
  let featureList = [];
  let featureFound = new Set();
  let sampleT = 0, landmarkT = 0;

  // auto-tools
  let orbitAngle = 0;
  let whirlAngle = 0, whirlTick = 0;
  let orbitTicks = [];
  let thumperT = 0, haloT = 0;
  let lastPulse = null;         // {time, radius}
  let droneList = [];           // {x, y, target, retarget, tickT}
  let dropList = [];            // loose ore drops {x, y, vy, oreId, vein, attract}

  // per-frame cached derived stats
  let cachedDps = 0, cachedTier = 1, cachedSpeed = 6.5;
  let cachedWide = 0, cachedShatter = 0, cachedMagnet = 1.4;
  let suitLvl = 0, hasBoots = false, hasFilter = false;

  // ---- helpers -------------------------------------------------------------

  function num(v, def) { return (typeof v === 'number' && isFinite(v)) ? v : def; }
  function round1(v) { return Math.round(v * 10) / 10; }

  function isSolid(x, y) {
    return (MS.world && MS.world.isSolid) ? MS.world.isSolid(x, y) : false;
  }
  function fluidAt(x, y) {
    return (MS.world && MS.world.fluidAt) ? (MS.world.fluidAt(x, y) | 0) : 0;
  }
  function hasGear(key) {
    return !!(MS.base && MS.base.gear && MS.base.gear[key]);
  }

  function setWallMiningLocked(locked) {
    locked = !!locked;
    if (wallMiningLocked === locked) {
      if (state) state.wallMiningLocked = locked;
      return;
    }
    wallMiningLocked = locked;
    if (state) state.wallMiningLocked = locked;
    MS.log('debug', 'player', locked ? 'wall-climb mining paused' : 'wall-climb mining resumed', {
      side: state ? (state.walled || 0) : 0,
    });
  }

  function kit() {
    if (!kitCache) {
      let k = null;
      try { if (MS.base && MS.base.kit) k = MS.base.kit(); }
      catch (e) { MS.log('error', 'player', 'kit(): MS.base.kit threw, using bare kit', { err: String(e) }); }
      kitCache = Object.assign({
        digMul: 0, pickTier: 0, jumpMul: 0, speedMul: 0, oilAdd: 0, lightAdd: 0,
        startDepths: [0], startLevel: 0, fourthChoice: 0, pods: 0, heatTier: 0,
        tradeRate: 0, resonanceKey: 0, xpMul: 0,
      }, k || {});
    }
    return kitCache;
  }

  function cardStacks(key) { return state ? (state.cards[key] || 0) : 0; }
  function evo(key) { return !!(state && state.evolutions[key]); }

  // sum of fx[fxKey] * stacks across all owned cards carrying that fx
  function fxSum(fxKey) {
    if (!state) return 0;
    const defs = FX_CARDS[fxKey];
    if (!defs) return 0;
    let s = 0;
    for (const def of defs) {
      const n = state.cards[def.key] || 0;
      if (n) s += n * def.fx[fxKey];
    }
    return s;
  }

  function prov() {
    return (state && state.prov) || { oilMul: 0, digMul: 0, xpMul: 0, cargoAdd: 0 };
  }

  function oilMaxNow() {
    return Math.round((MS.config.player.lampOil + num(kit().oilAdd, 0) + fxSum('oilAdd')) * (1 + prov().oilMul));
  }
  function maxAirJumps() { return cardStacks('doublejump') > 0 ? 1 : 0; }

  // ---- contract: derived stats ----------------------------------------------

  function stat(name) {
    const p = MS.config.player, k = kit();
    switch (name) {
      case 'speed':        return p.speed * (1 + num(k.speedMul, 0) + fxSum('speedMul'));
      case 'digDps':       return p.digDps * (1 + num(k.digMul, 0) + fxSum('digMul') + prov().digMul);
      case 'pickTier':     return p.pickTier + Math.floor(num(k.pickTier, 0)) + Math.floor(fxSum('pickTierAdd'));
      case 'lampRadius':   return p.lampRadius + num(k.lightAdd, 0) + fxSum('lightAdd');
      case 'jumpVel':      return MS.config.physics.jumpVel * p.jumpVelMul * (1 + num(k.jumpMul, 0) + fxSum('jumpMul'));
      case 'cargoMax':     return p.cargoMax + num(k.cargoAdd, 0) + fxSum('cargoAdd') + prov().cargoAdd;
      case 'magnetRadius': return p.magnetRadius + fxSum('magnetAdd');
      default:
        MS.log('warn', 'player', 'stat: unknown stat name', { name });
        return 0;
    }
  }

  function refreshFrame() {
    cachedDps = stat('digDps');
    if (frenzyT > 0) cachedDps *= 1 + fxSum('frenzy');   // Ore Fever
    cachedTier = stat('pickTier');
    cachedSpeed = stat('speed');
    cachedWide = Math.min(1, fxSum('wideFrac'));
    cachedShatter = fxSum('shatterChance');
    cachedMagnet = stat('magnetRadius');
    suitLvl = hasGear('sealed2') ? 2 : (hasGear('sealed1') ? 1 : 0);
    hasBoots = hasGear('boots');
    hasFilter = hasGear('filter');
  }

  // ---- XP, levels, card picks -------------------------------------------------

  function xpNeeded(level) {
    const x = MS.config.xp;
    return Math.round(x.base * Math.pow(x.growth, level - 1));
  }

  function gainXp(amount) {
    if (!state || suppressGains || !(amount > 0)) return;
    state.xp += amount;
    let ups = 0;
    const maxL = MS.config.xp.maxLevel;
    while (state.level < maxL && state.xp >= state.xpNext) {
      state.xp -= state.xpNext;
      state.level += 1;
      state.xpNext = xpNeeded(state.level);
      state.runStats.levels.push({ t: round1(state.runStats.t), level: state.level });
      ups += 1;
    }
    MS.events.emit('xp', { amount, total: state.xp, level: state.level, next: state.xpNext });
    if (ups > 0) {
      MS.log('info', 'player', 'level up', { level: state.level, gained: ups, t: round1(state.runStats.t) });
      for (let i = 0; i < ups; i++) pendingPicks.push('level');
      offerNextPick();
    }
  }

  // pop the next banked pick and open the card picker; skips picks that would
  // offer nothing (fully maxed pool). Fires 'levelUp' - main freezes the sim.
  function offerNextPick() {
    if (!state || awaiting) return;
    while (pendingPicks.length > 0) {
      const kind = pendingPicks.shift();
      const choices = drawChoices();
      if (!choices.length) {
        MS.log('info', 'player', 'card pick skipped: no eligible cards', { kind });
        continue;
      }
      awaiting = { choices, cache: kind === 'cache' };
      MS.log('info', 'player', 'card choices offered', { kind, choices: choices.slice() });
      MS.events.emit('levelUp', { level: state.level, choices, cache: awaiting.cache });
      return;
    }
  }

  function starterPool() {
    const out = [];
    for (const def of MS.config.cards) if (def.pool === 'starter') out.push(def.key);
    return out;
  }

  function drawChoices() {
    if (!state) return [];
    const count = 3 + (kit().fourthChoice ? 1 : 0);
    let pool = null;
    try { if (MS.base && MS.base.cardPool) pool = MS.base.cardPool(); }
    catch (e) { MS.log('error', 'player', 'drawChoices: MS.base.cardPool threw', { err: String(e) }); }
    if (!Array.isArray(pool) || !pool.length) pool = starterPool();

    const cands = [];
    for (const key of pool) {
      const def = CARD_BY_KEY[key];
      if (!def) continue;
      const s = state.cards[key] || 0;
      if (s >= def.stacks) continue;
      // augment cards only appear once their base ability is owned
      if (def.requires && (state.cards[def.requires[0]] || 0) < def.requires[1]) continue;
      cands.push({ key, w: 10 + 5 * s });   // owned cards weigh a bit more: builds converge
    }

    const out = [];
    // eligible evolutions (all components maxed, not yet taken) get a priority slot
    const evos = [];
    for (const ev of MS.config.evolutions) {
      if (state.evolutions[ev.key]) continue;
      let ok = true;
      for (const need of ev.needs) {
        if ((state.cards[need[0]] || 0) < need[1]) { ok = false; break; }
      }
      if (ok) evos.push(ev.key);
    }
    if (evos.length) out.push(evos[(Math.random() * evos.length) | 0]);

    while (out.length < count && cands.length > 0) {
      let total = 0;
      for (const c of cands) total += c.w;
      let r = Math.random() * total, idx = cands.length - 1;
      for (let i = 0; i < cands.length; i++) { r -= cands[i].w; if (r <= 0) { idx = i; break; } }
      out.push(cands[idx].key);
      cands.splice(idx, 1);
    }
    return out;
  }

  function chooseCard(key) {
    if (!state) return false;
    if (!awaiting || awaiting.choices.indexOf(key) === -1) {
      MS.log('warn', 'player', 'chooseCard: key not among offered choices', { key, offered: awaiting ? awaiting.choices : null });
      return false;
    }
    let stacks = 1, isEvolution = false;
    const evoDef = EVO_BY_KEY[key];
    if (evoDef) {
      isEvolution = true;
      state.evolutions[key] = true;
      MS.log('info', 'player', 'evolution taken', { key });
    } else {
      const def = CARD_BY_KEY[key];
      if (!def) {
        MS.log('error', 'player', 'chooseCard: unknown card key', { key });
        awaiting = null;
        return false;
      }
      stacks = Math.min(def.stacks, (state.cards[key] || 0) + 1);
      state.cards[key] = stacks;
      if (def.fx && def.fx.oilAdd) {         // 'refilled now'
        state.oilMax = oilMaxNow();
        state.oil = state.oilMax;
        lampLowEmitted = false;
      }
      if (key === 'wallgrip' && stacks === 1) {
        MS.events.emit('toast', { text: "Climber's Grip: faster climbing and less wall slide.", kind: 'hint' });
      }
      MS.log('info', 'player', 'card picked', { key, stacks });
    }
    // re-derive stats that cards change immediately
    state.oilMax = oilMaxNow();
    if (state.oil > state.oilMax) state.oil = state.oilMax;
    state.cargoMax = stat('cargoMax');
    refreshFrame();
    const wasCache = awaiting.cache;
    awaiting = null;
    MS.events.emit('cardPicked', { key, stacks, isEvolution, cache: wasCache });
    offerNextPick();
    return true;
  }

  // ---- combo v2 -----------------------------------------------------------------

  function comboTierFor(count) {
    const tiers = MS.config.combo.musicTiers;
    let t = 0;
    for (let i = 0; i < tiers.length; i++) if (count >= tiers[i]) t = i + 1;
    return t;
  }

  function extendCombo(oreId, vein) {
    const c = state.combo, cc = MS.config.combo;
    if (c.timer > 0) c.count += (vein && vein === c.vein) ? cc.sameVeinBonus : 1;
    else c.count = 1;
    c.vein = vein || 0;
    c.timer = cc.window + fxSum('windowAdd');   // Long Chain
    c.mult = Math.min(1 + cc.perStep * c.count, cc.maxMult);
    if (c.count > runBestCombo) runBestCombo = c.count;
    MS.events.emit('comboUp', { count: c.count, mult: c.mult, oreId });
    const t = comboTierFor(c.count);
    if (t !== c.tier) {
      c.tier = t;
      if (t < cc.overdrive.tier) odLatch = false;   // the charge may build again
      MS.events.emit('comboTier', { tier: t });
    }
    // One charge held at a time: a spent charge cannot re-arm off its own
    // release pickups; the chain must fall below max tier first (odLatch).
    if (c.tier >= cc.overdrive.tier && !state.overdrive && !odLatch) {
      state.overdrive = true;
      MS.log('info', 'player', 'overdrive charged', { count: c.count });
      MS.events.emit('overdriveReady', {});
    }
  }

  function comboExpire() {
    const c = state.combo;
    if (c.count >= 3) MS.events.emit('comboBreak', { count: c.count });
    c.vein = 0; c.count = 0; c.mult = 1; c.timer = 0;
    odLatch = false;
    if (c.tier !== 0) {
      c.tier = 0;
      MS.events.emit('comboTier', { tier: 0 });
    }
  }

  // ---- ore pickup ----------------------------------------------------------------

  // Any-source pickup: extends the chain (unless gassed without a filter),
  // grants ore XP scaled by combo mult and kit.xpMul, adds cargo (lucky can
  // double; qty 0 when full - combo and XP still advance).
  function pickupOre(oreId, vein, x, y, source, qtyBase) {
    const ore = MS.config.ores[oreId];
    if (!ore || !state) return;

    // Ancient Relic: never cargo - a permanent boon banked the moment it is
    // freed from the rock. XP still flows; the chain is left untouched.
    if (ore.relic) {
      let found = null;
      try { if (MS.base && MS.base.relicFound) found = MS.base.relicFound(); }
      catch (e) { MS.log('error', 'player', 'relicFound threw', { err: String(e) }); }
      kitCache = null;   // the boon applies immediately
      state.oilMax = oilMaxNow();
      state.cargoMax = stat('cargoMax');
      gainXp(Math.round(ore.xp * (1 + num(kit().xpMul, 0))));
      MS.events.emit('relicFound', { x, y, count: found ? found.count : 0 });
      MS.events.emit('toast', { text: found ? found.text : 'An ancient relic.', kind: 'notice' });
      return;
    }

    const gasLocked = state.inGas && !hasFilter;
    if (!gasLocked) extendCombo(oreId, vein);
    let xpMul = 1 + num(kit().xpMul, 0) + fxSum('xpMul') + prov().xpMul + (evo('cavesong') ? 0.25 : 0);
    const xpAmt = Math.round(ore.xp * state.combo.mult * xpMul);
    let qty = Math.max(1, Math.floor(num(qtyBase, 1)));
    const lucky = fxSum('luckyChance');
    if (lucky > 0 && Math.random() < lucky) qty *= 2;
    const refine = num(kit().yieldChance, 0);
    if (refine > 0 && Math.random() < refine) qty += 1;   // Refinery
    const oilBack = fxSum('oilOnOre');                    // Oil Press
    if (oilBack > 0) state.oil = Math.min(state.oilMax, state.oil + oilBack);
    if (fxSum('frenzy') > 0) frenzyT = 4;                 // Ore Fever window
    const space = Math.max(0, state.cargoMax - state.cargoUsed);
    const q = Math.min(qty, space);
    if (q > 0) {
      state.cargo.set(oreId, (state.cargo.get(oreId) || 0) + q);
      state.cargoUsed += q;
      runHaul[ore.key] = (runHaul[ore.key] || 0) + q;
    }
    MS.events.emit('orePickup', {
      oreId, qty: q,
      combo: { count: state.combo.count, mult: state.combo.mult },
      xp: xpAmt, x, y,
    });
    gainXp(xpAmt);
  }

  // ---- magnet routing + loose ore drops ---------------------------------------

  // Contract ("Cargo"): ore from breaks within stat('magnetRadius') of the
  // miner is collected even if not adjacent. Breaks beyond the radius become
  // loose drops that fall, rest, and fly to the miner once the magnet radius
  // reaches them - Lodestone widens both the instant ring and the vacuum.
  // Drones mine directly into cargo (their card text); cache grants are direct.
  function routeOre(oreId, vein, x, y, source) {
    if (source === 'drone' || source === 'cache') {
      pickupOre(oreId, vein, x, y, source);
      return;
    }
    const dx = x + 0.5 - state.x, dy = y + 0.5 - state.y;
    if (dx * dx + dy * dy <= cachedMagnet * cachedMagnet) {
      pickupOre(oreId, vein, x, y, source);
      return;
    }
    spawnDrop(oreId, vein, x, y);
  }

  function spawnDrop(oreId, vein, x, y, qty, rearm) {
    if (dropList.length >= DROP_MAX) {
      const old = dropList.shift();   // never silently lose ore: bank the oldest
      pickupOre(old.oreId, old.vein, Math.floor(old.x), Math.floor(old.y), 'magnet', old.qty || 1);
    }
    // manual=true: deliberately dropped cargo - it never magnet-flies; the
    // miner picks it back up by stepping off it once, then walking over it.
    dropList.push({ x: x + 0.5, y: y + 0.5, vy: 0, oreId, vein, qty: Math.max(1, qty | 0 || 1), attract: false, manual: rearm === false, left: false });
    MS.log('debug', 'player', 'ore drop spawned', { oreId, x, y, qty: qty || 1, drops: dropList.length });
  }

  function updateDrops(dt) {
    if (!dropList.length) return;
    const m2 = cachedMagnet * cachedMagnet;
    for (let i = dropList.length - 1; i >= 0; i--) {
      const d = dropList[i];
      const dx = state.x - d.x, dy = state.y - d.y;
      const dist2 = dx * dx + dy * dy;
      if (d.manual) {
        // dropped by hand: no magnet - step off it once, then walk back over it
        if (!d.left) {
          if (dist2 > 0.81) d.left = true;
        } else if (dist2 <= DROP_COLLECT_R * DROP_COLLECT_R) {
          dropList.splice(i, 1);
          pickupOre(d.oreId, d.vein, Math.floor(d.x), Math.floor(d.y), 'magnet', d.qty || 1);
          continue;
        }
      } else if (!d.attract && dist2 <= m2) d.attract = true;
      if (d.attract) {
        if (dist2 <= DROP_COLLECT_R * DROP_COLLECT_R) {
          dropList.splice(i, 1);
          pickupOre(d.oreId, d.vein, Math.floor(d.x), Math.floor(d.y), 'magnet', d.qty || 1);
          continue;
        }
        moveDroneToward(d, state.x, state.y, dt, DROP_FLY);  // air-only greedy flight
      } else {
        // settle: fall until rock catches the drop
        d.vy = Math.min(d.vy + DROP_GRAV * dt, DROP_FALL_MAX);
        const ny = d.y + d.vy * dt;
        if (!isSolid(Math.floor(d.x), Math.floor(ny + 0.3))) d.y = ny;
        else d.vy = 0;
      }
    }
  }

  // ---- tile damage core ------------------------------------------------------------

  // Damage one tile with the shared hardness gate: rock harder than the pick
  // digs at 1/(1+gap) speed (gap 1 -> 50%, gap 2 -> 33%, ... never zero), so
  // pushing one stratum past your tools is slow but honest work, not a wall.
  // source: 'pick'|'wide'|'shatter'|'laser'|'orbit'|'thumper'|'halo'|'drone'|
  // 'dash'. collect=false defers ore pickup to the caller (thumper/halo group
  // by vein first). world.damage emits 'dig' and 'break' - never double-emit.
  function damageTile(tx, ty, dmg, source, collect) {
    if (!running || !MS.world || !MS.world.damage || !(dmg > 0)) return null;
    if (wallMiningLocked) return null;
    const t = MS.world.tileAt(tx, ty);
    if (!t || !t.mat) return null;
    // tileAt may return a reused scratch object: copy what we need now
    const mat = t.mat, vein = t.vein || 0;
    const canVault = !!kit().resonanceKey;
    if (mat === 8 && !canVault) {
      if (source === 'pick' && !vaultHinted) {
        vaultHinted = true;
        MS.log('info', 'player', 'vault door hint shown', { x: tx, y: ty });
        MS.events.emit('toast', { text: 'The door does not mark. It hums, waiting for a resonance.', kind: 'hint' });
      }
      return null;
    }
    const rock = MS.config.rock[mat];
    const gap = rock ? Math.max(0, rock.hardness - cachedTier) : 0;
    const f = gap > 0 ? 1 / (1 + gap) : 1;
    const res = MS.world.damage(tx, ty, dmg * f, { canVault });
    if (!res || !res.broken) return null;
    if (source === 'pick') state.oil = Math.max(0, state.oil - MS.config.player.oilPerDig);
    const brkMat = res.mat || mat;
    const rdef = MS.config.rock[brkMat];
    if (rdef && rdef.xp) gainXp(rdef.xp);
    // Shatter Point: player pick breaks can fracture adjacent rock
    if (source === 'pick' && cachedShatter > 0 && Math.random() < cachedShatter) {
      const sf = (CARD_BY_KEY.shatter && CARD_BY_KEY.shatter.fx.shatterFrac) || 0.40;
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const d of dirs) {
        const nx = tx + d[0], ny = ty + d[1];
        if (!isSolid(nx, ny)) continue;
        const nt = MS.world.tileAt(nx, ny);
        if (nt && nt.mat && nt.maxHp > 0) damageTile(nx, ny, nt.maxHp * sf, 'shatter', true);
      }
    }
    // Echo Strike: a pick break can instantly carry through to the tile behind
    if (source === 'pick' && state.digDir) {
      const ec = fxSum('echoChance');
      if (ec > 0 && Math.random() < ec) {
        const nx = tx + state.digDir.dx, ny = ty + state.digDir.dy;
        if (isSolid(nx, ny)) {
          const nt = MS.world.tileAt(nx, ny);
          const nrock = nt && nt.mat ? MS.config.rock[nt.mat] : null;
          if (nrock && nrock.hardness <= cachedTier && nt.mat !== 8) {
            damageTile(nx, ny, 1e9, 'echo', true);
          }
        }
      }
    }
    const brk = { broken: true, oreId: res.oreId || 0, vein: res.vein || vein, mat: brkMat, x: tx, y: ty };
    if (brk.oreId && collect !== false) routeOre(brk.oreId, brk.vein, tx, ty, source);
    return brk;
  }

  // collect a batch of deferred ore breaks grouped by vein, current chain's
  // vein first, so one pulse spanning two veins does not thrash the bonus
  // (each break still routes through the magnet: distant ones become drops)
  function collectGrouped(breaks, source) {
    if (!breaks.length) return;
    const cv = state.combo.vein;
    breaks.sort((a, b) => {
      const ap = a.vein === cv ? 0 : 1, bp = b.vein === cv ? 0 : 1;
      if (ap !== bp) return ap - bp;
      return a.vein - b.vein;
    });
    for (const b of breaks) routeOre(b.oreId, b.vein, b.x, b.y, source);
  }

  // ---- collision (fluid-aware) --------------------------------------------------

  function overlapsPlayer(tx, ty) {
    return tx < state.x + HALF && tx + 1 > state.x - HALF &&
           ty < state.y + HALF && ty + 1 > state.y - HALF;
  }
  function lavaAdjacent(tx, ty) {
    return fluidAt(tx + 1, ty) === 2 || fluidAt(tx - 1, ty) === 2 ||
           fluidAt(tx, ty + 1) === 2 || fluidAt(tx, ty - 1) === 2;
  }

  // 0 passable | 1 solid rock or lava body | 2 water without a sealed suit |
  // 3 air beside lava without boots. Tiles the player already overlaps never
  // block (flooding onto the player must not entomb them).
  function collideKind(tx, ty) {
    if (!MS.world) return 0;
    if (isSolid(tx, ty)) return 1;
    const f = fluidAt(tx, ty);
    if (f === 2) return 1;                      // lava body: never passable
    if (f === 1 && suitLvl === 0) {
      if (overlapsPlayer(tx, ty)) return 0;
      return 2;
    }
    if (!hasBoots && lavaAdjacent(tx, ty)) {
      if (overlapsPlayer(tx, ty)) return 0;
      return 3;
    }
    return 0;
  }

  function stepAxisX(dx) {
    if (dx === 0) return;
    const nx = state.x + dx;
    const y0 = Math.floor(state.y - HALF + SKIN);
    const y1 = Math.floor(state.y + HALF - SKIN);
    const dir = dx > 0 ? 1 : -1;
    const tx = dir > 0 ? Math.floor(nx + HALF) : Math.floor(nx - HALF);
    let hitY = null, best = Infinity, kind = 0;
    for (let ty = y0; ty <= y1; ty++) {
      const k = collideKind(tx, ty);
      if (k) {
        const dd = Math.abs(ty + 0.5 - state.y);
        if (dd < best) { best = dd; hitY = ty; kind = k; }
      }
    }
    if (hitY !== null) {
      state.x = dir > 0 ? tx - HALF - SKIN : tx + 1 + HALF + SKIN;
      state.vx = 0;
      blockedX = { x: tx, y: hitY, dir, kind };
      if (kind === 2) pendWater = { x: tx, y: hitY };
      else if (kind === 3) pendLava = { x: tx, y: hitY };
    } else {
      state.x = nx;
    }
  }

  function stepAxisY(dy) {
    if (dy === 0) return;
    const ny = state.y + dy;
    const x0 = Math.floor(state.x - HALF + SKIN);
    const x1 = Math.floor(state.x + HALF - SKIN);
    const dir = dy > 0 ? 1 : -1;
    const ty = dir > 0 ? Math.floor(ny + HALF) : Math.floor(ny - HALF);
    let hitX = null, best = Infinity, kind = 0;
    for (let tx = x0; tx <= x1; tx++) {
      const k = collideKind(tx, ty);
      if (k) {
        const dd = Math.abs(tx + 0.5 - state.x);
        if (dd < best) { best = dd; hitX = tx; kind = k; }
      }
    }
    if (hitX !== null) {
      state.y = dir > 0 ? ty - HALF - SKIN : ty + 1 + HALF + SKIN;
      if (dir > 0) landVy = state.vy;   // landing impact for render squash
      state.vy = 0;
      blockedY = { x: hitX, y: ty, dir, kind };
      if (kind === 2) pendWater = { x: hitX, y: ty };
      else if (kind === 3) pendLava = { x: hitX, y: ty };
    } else {
      state.y = ny;
    }
  }

  function moveAndCollide(dt) {
    blockedX = null; blockedY = null;
    pendWater = null; pendLava = null;
    const maxStep = Math.max(Math.abs(state.vx), Math.abs(state.vy)) * dt;
    const n = Math.max(1, Math.ceil(maxStep / 0.3));   // substep so we never tunnel
    const sdt = dt / n;
    for (let i = 0; i < n; i++) {
      stepAxisX(state.vx * sdt);
      stepAxisY(state.vy * sdt);
    }
    const w = MS.config.world.width;
    state.x = MS.util.clamp(state.x, HALF + SKIN, w - HALF - SKIN);
    if (state.y < SKY_TOP) { state.y = SKY_TOP; if (state.vy < 0) state.vy = 0; }
    state.grounded = !!(blockedY && blockedY.dir === 1);
  }

  function approach(v, target, maxDelta) {
    const d = target - v;
    if (d > maxDelta) return v + maxDelta;
    if (d < -maxDelta) return v - maxDelta;
    return target;
  }

  // is the player flush against solid rock on side dx (for wall grip)?
  function touchingWall(dx) {
    const tx = dx > 0 ? Math.floor(state.x + HALF + 0.06) : Math.floor(state.x - HALF - 0.06);
    const y0 = Math.floor(state.y - HALF + SKIN);
    const y1 = Math.floor(state.y + HALF - SKIN);
    for (let ty = y0; ty <= y1; ty++) if (isSolid(tx, ty)) return true;
    return false;
  }

  // ---- grapnel --------------------------------------------------------------------

  function releaseGrapple(why) {
    if (!grapple) return;
    grapple = null;
    if (state) state.grapple = null;
    MS.log('debug', 'player', 'grapnel released', { why });
  }

  function grapnelFn() {
    if (!state || !running) return false;
    if (cardStacks('grapnel') < 1) return false;
    if (grapple) { releaseGrapple('toggle'); return true; }
    if (dashSt) return false;
    const range = (evo('skyhook') ? GRAPNEL_RANGE_SKY : GRAPNEL_RANGE) + fxSum('winchRange');   // Fast Winch
    // aim along facing: vertical intent wins, diagonal allowed
    let ax, ay;
    if (state.facing.dy !== 0) { ax = lastIdx; ay = state.facing.dy; }
    else { ax = state.facing.dx || 1; ay = 0; }
    const len = Math.hypot(ax, ay) || 1;
    ax /= len; ay /= len;
    let hit = null;
    for (let d = 0.6; d <= range; d += 0.25) {
      const tx = Math.floor(state.x + ax * d), ty = Math.floor(state.y + ay * d);
      if (isSolid(tx, ty)) { hit = { hx: state.x + ax * (d - 0.35), hy: state.y + ay * (d - 0.35) }; break; }
    }
    if (!hit) {
      MS.log('debug', 'player', 'grapnel: no bite', { range });
      return false;
    }
    grapple = { hx: hit.hx, hy: hit.hy, lastD: Infinity, stall: 0 };
    state.grapple = { x: hit.hx, y: hit.hy };
    if (evo('skyhook')) airJumps = maxAirJumps();   // Skyhook resets the air jump
    MS.log('debug', 'player', 'grapnel bite', { x: round1(hit.hx), y: round1(hit.hy) });
    return true;
  }

  function updateGrapple(dt) {
    const dx = grapple.hx - state.x, dy = grapple.hy - state.y;
    const d = Math.hypot(dx, dy);
    if (d < 0.7) {
      releaseGrapple('arrived');
      state.vx *= 0.3;
      state.vy = Math.min(state.vy, -2);   // small pop at the anchor
      return;
    }
    const reel = GRAPNEL_REEL * (1 + fxSum('winchSpeed'));   // Fast Winch
    state.vx = (dx / d) * reel;
    state.vy = (dy / d) * reel;
    if (d > grapple.lastD - 0.01) {
      grapple.stall += dt;
      if (grapple.stall > 0.25) { releaseGrapple('stuck'); return; }
    } else {
      grapple.stall = 0;
    }
    grapple.lastD = d;
  }

  // ---- drill dash --------------------------------------------------------------------

  function endDash(hitWall) {
    if (!dashSt) return;
    dashSt = null;
    state.vx *= 0.35;
    state.vy *= 0.25;
    MS.log('debug', 'player', 'dash ended', { hitWall: !!hitWall });
  }

  function tryDashBreak(tx, ty) {
    if (!isSolid(tx, ty)) return;
    const t = MS.world.tileAt(tx, ty);
    if (!t || !t.mat) return;
    if (t.mat === 8 && !kit().resonanceKey) return;          // vault stops the dash
    const rock = MS.config.rock[t.mat];
    if (rock && rock.hardness > cachedTier) return;          // too hard: dash stops on it
    damageTile(tx, ty, 1e9, 'dash', true);                   // instant break, no oil
  }

  function preBreakAhead(dx, dy) {
    if (dx !== 0) {
      const tx = dx > 0 ? Math.floor(state.x + HALF + 0.45) : Math.floor(state.x - HALF - 0.45);
      const y0 = Math.floor(state.y - HALF + SKIN), y1 = Math.floor(state.y + HALF - SKIN);
      for (let ty = y0; ty <= y1; ty++) tryDashBreak(tx, ty);
    } else {
      const ty = dy > 0 ? Math.floor(state.y + HALF + 0.45) : Math.floor(state.y - HALF - 0.45);
      const x0 = Math.floor(state.x - HALF + SKIN), x1 = Math.floor(state.x + HALF - SKIN);
      for (let tx = x0; tx <= x1; tx++) tryDashBreak(tx, ty);
    }
  }

  function dashFn(dir) {
    if (!state || !running) return false;
    const stacks = cardStacks('drillDash');
    if (stacks < 1 || dashCdT > 0 || dashSt || grapple) return false;
    let dx = 0, dy = 0;
    if (typeof dir === 'number') { dx = dir >= 0 ? 1 : -1; }
    else if (typeof dir === 'string') {
      if (dir === 'left') dx = -1; else if (dir === 'right') dx = 1;
      else if (dir === 'up') dy = -1; else if (dir === 'down') dy = 1;
    } else if (dir && typeof dir === 'object') {
      dx = Math.sign(num(dir.dx, num(dir.x, 0)));
      dy = Math.sign(num(dir.dy, num(dir.y, 0)));
    }
    if (dx !== 0 && dy !== 0) dy = 0;                        // cardinal only
    if (dx === 0 && dy === 0) dx = state.facing.dx || 1;
    if (wallMiningLocked) {
      if (dx === 0) return false;                            // vertical-only climbing keeps terrain safe
      setWallMiningLocked(false);                            // horizontal dash is explicit mining intent
    }
    const fx = (CARD_BY_KEY.drillDash && CARD_BY_KEY.drillDash.fx) || { dashTiles: 4, dashCd: 6 };
    const tiles = fx.dashTiles + (stacks - 1);               // +1 tile per extra stack
    dashCdT = Math.max(1, fx.dashCd - (stacks - 1));         // -1s cooldown per extra stack
    dashSt = { dx, dy, rem: tiles };
    state.dashFx = { dx, dy, t: 0 };
    MS.log('debug', 'player', 'dash', { dx, dy, tiles, cd: dashCdT });
    return true;
  }

  function updateDash(dt) {
    dashSt.rem -= DASH_SPEED * dt;
    state.vx = dashSt.dx * DASH_SPEED;
    state.vy = dashSt.dy * DASH_SPEED;
    preBreakAhead(dashSt.dx, dashSt.dy);
    // Shock Dash: fracture the rock walls beside the bored path
    const shock = fxSum('shockDash');
    if (shock > 0) {
      const px = Math.floor(state.x), py = Math.floor(state.y);
      const perp = dashSt.dx !== 0 ? [[0, -1], [0, 1]] : [[-1, 0], [1, 0]];
      for (const p of perp) {
        const tx = px + p[0], ty = py + p[1];
        if (isSolid(tx, ty)) damageTile(tx, ty, cachedDps * shock * dt * 4, 'shock', true);
      }
    }
    if (dashSt.rem <= 0) endDash(false);
  }

  // ---- digging (pick + wide swing + bore laser) -----------------------------------

  // nearest-center solid rock tile flush against the AABB on the given side
  function digProbe(dx, dy) {
    // Long Haft: probe further layers along the dig direction until rock is
    // found (through air - you cannot dig behind other rock).
    const reach = Math.floor(fxSum('reachAdd'));
    for (let r = 0; r <= reach; r++) {
      let best = null, bd = Infinity;
      if (dx !== 0) {
        const tx = (dx > 0 ? Math.floor(state.x + HALF + 0.06) : Math.floor(state.x - HALF - 0.06)) + dx * r;
        if (tx < 0 || tx >= MS.config.world.width) break;
        const y0 = Math.floor(state.y - HALF + SKIN), y1 = Math.floor(state.y + HALF - SKIN);
        for (let ty = y0; ty <= y1; ty++) {
          if (!isSolid(tx, ty)) continue;
          const dd = Math.abs(ty + 0.5 - state.y);
          if (dd < bd) { bd = dd; best = { x: tx, y: ty }; }
        }
      } else {
        // Up-dig reach: the head sits 1-2*HALF (0.24) below the ceiling when
        // standing in a 1-tall tunnel, so the overhead swing probes 0.45 up;
        // down/side stay flush (0.06) since collision leaves only a SKIN gap.
        const ty = (dy > 0 ? Math.floor(state.y + HALF + 0.06) : Math.floor(state.y - HALF - 0.45)) + dy * r;
        const x0 = Math.floor(state.x - HALF + SKIN), x1 = Math.floor(state.x + HALF - SKIN);
        for (let tx = x0; tx <= x1; tx++) {
          if (!isSolid(tx, ty)) continue;
          const dd = Math.abs(tx + 0.5 - state.x);
          if (dd < bd) { bd = dd; best = { x: tx, y: ty }; }
        }
      }
      if (best) return best;
    }
    return null;
  }

  function updateDig(dt, idx, input) {
    if (dashSt || grapple || wallMiningLocked) { state.digDir = null; return; }
    const cands = [];
    if (input.down) { const t = digProbe(0, 1); if (t) cands.push({ t, dx: 0, dy: 1 }); }
    if (idx !== 0) { const t = digProbe(idx, 0); if (t) cands.push({ t, dx: idx, dy: 0 }); }
    if (input.up) { const t = digProbe(0, -1); if (t) cands.push({ t, dx: 0, dy: -1 }); }
    if (!cands.length) { state.digDir = null; return; }
    let pick = cands[0];
    if (cands.length > 1 && state.digDir) {
      for (const c of cands) {
        if (c.dx === state.digDir.dx && c.dy === state.digDir.dy) { pick = c; break; }
      }
    }
    state.digDir = { dx: pick.dx, dy: pick.dy };
    damageTile(pick.t.x, pick.t.y, cachedDps * dt, 'pick', true);

    // Broad Swing: flanking tiles perpendicular to the dig direction
    if (cachedWide > 0) {
      const f1x = pick.dx !== 0 ? pick.t.x : pick.t.x - 1;
      const f1y = pick.dx !== 0 ? pick.t.y - 1 : pick.t.y;
      const f2x = pick.dx !== 0 ? pick.t.x : pick.t.x + 1;
      const f2y = pick.dx !== 0 ? pick.t.y + 1 : pick.t.y;
      if (isSolid(f1x, f1y)) damageTile(f1x, f1y, cachedDps * cachedWide * dt, 'wide', true);
      if (isSolid(f2x, f2y)) damageTile(f2x, f2y, cachedDps * cachedWide * dt, 'wide', true);
    }

    // Bore Laser / Sunlance: beam continues along the dig line, oil-free
    const laserStacks = cardStacks('laser');
    if (laserStacks > 0) {
      const sun = evo('sunlance');
      let reach = 1 + laserStacks;                       // 2..6 tiles
      if (sun) reach += 4;
      const frac = (sun ? 0.80 : 0.40) * (1 + fxSum('laserPower'));   // Focused Beam
      for (let i = 1; i <= reach; i++) {
        const lx = pick.t.x + pick.dx * i, ly = pick.t.y + pick.dy * i;
        if (isSolid(lx, ly)) damageTile(lx, ly, cachedDps * frac * dt, 'laser', true);
      }
    }
  }

  // ---- auto-tools (mechanics kept from v1; oil-free by rule) -----------------------

  function updateOrbit(dt) {
    orbitAngle = (orbitAngle + ORBIT_SPEED * (1 + fxSum('orbitSpeed')) * dt) % (Math.PI * 2);   // Flywheel
    const n = cardStacks('orbit');
    if (n <= 0) return;
    const frac = ORBIT_FRAC * (1 + fxSum('orbitPower'));
    while (orbitTicks.length < n) orbitTicks.push(0);
    for (let i = 0; i < n; i++) {
      orbitTicks[i] += dt;
      if (orbitTicks[i] < ORBIT_TICK) continue;
      const elapsed = orbitTicks[i];
      orbitTicks[i] = 0;
      const a = orbitAngle + (i * Math.PI * 2) / n;
      const tx = Math.floor(state.x + Math.cos(a) * ORBIT_RADIUS);
      const ty = Math.floor(state.y + Math.sin(a) * ORBIT_RADIUS);
      if (isSolid(tx, ty)) damageTile(tx, ty, cachedDps * frac * elapsed, 'orbit', true);
    }
    // Seismic Halo: every bit pulses like a thumper on a shared cadence
    if (evo('seismicHalo')) {
      haloT += dt;
      if (haloT >= HALO_PERIOD) {
        haloT = 0;
        const breaks = [];
        for (let i = 0; i < n; i++) {
          const a = orbitAngle + (i * Math.PI * 2) / n;
          const bx = Math.floor(state.x + Math.cos(a) * ORBIT_RADIUS);
          const by = Math.floor(state.y + Math.sin(a) * ORBIT_RADIUS);
          for (let oy = -HALO_RADIUS; oy <= HALO_RADIUS; oy++) {
            for (let ox = -HALO_RADIUS; ox <= HALO_RADIUS; ox++) {
              if (ox * ox + oy * oy > HALO_RADIUS * HALO_RADIUS + 0.5) continue;
              const tx = bx + ox, ty = by + oy;
              if (!isSolid(tx, ty)) continue;
              const brk = damageTile(tx, ty, cachedDps * THUMPER_FRAC, 'halo', false);
              if (brk && brk.oreId) breaks.push(brk);
            }
          }
        }
        collectGrouped(breaks, 'halo');
        lastPulse = { time: state.runStats.t, radius: HALO_RADIUS };
        MS.log('debug', 'player', 'seismic halo pulse', { bits: n, oreBroken: breaks.length });
      }
    }
  }

  // Pick Cyclone: whirling pickaxes grind every solid tile adjacent to the
  // miner. Damage scales with stacks; Heavy Blades widens and strengthens it.
  function updateWhirl(dt) {
    const n = cardStacks('whirl');
    if (n <= 0) return;
    whirlAngle = (whirlAngle - 3.2 * dt) % (Math.PI * 2);   // spins against the orbit
    whirlTick += dt;
    if (whirlTick < ORBIT_TICK) return;
    const elapsed = whirlTick;
    whirlTick = 0;
    const radius = 1.6 + fxSum('whirlRad');
    const dmg = cachedDps * 0.16 * n * (1 + fxSum('whirlPower')) * elapsed;
    const x0 = Math.floor(state.x - radius), x1 = Math.floor(state.x + radius);
    const y0 = Math.floor(state.y - radius), y1 = Math.floor(state.y + radius);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const ddx = tx + 0.5 - state.x, ddy = ty + 0.5 - state.y;
        if (ddx * ddx + ddy * ddy > radius * radius) continue;
        if (isSolid(tx, ty)) damageTile(tx, ty, dmg, 'whirl', true);
      }
    }
  }

  function updateThumper(dt) {
    const lv = cardStacks('thumper');
    if (lv <= 0) return;
    const period = Math.max(2, THUMPER_PERIOD - fxSum('thumperHaste'));   // Deep Charge
    thumperT = Math.min(thumperT + dt, period);
    if (thumperT < period) return;
    const radius = Math.min(6, 1 + lv);
    const px = Math.floor(state.x), py = Math.floor(state.y);
    const breaks = [];
    let any = false;
    for (let oy = -radius; oy <= radius; oy++) {
      for (let ox = -radius; ox <= radius; ox++) {
        if (ox * ox + oy * oy > radius * radius + 0.5) continue;
        const tx = px + ox, ty = py + oy;
        if (!isSolid(tx, ty)) continue;
        any = true;
        const brk = damageTile(tx, ty, cachedDps * THUMPER_FRAC, 'thumper', false);
        if (brk && brk.oreId) breaks.push(brk);
      }
    }
    if (!any) return;   // hold the charge until there is rock to hit
    thumperT = 0;
    lastPulse = { time: state.runStats.t, radius };
    collectGrouped(breaks, 'thumper');
    MS.log('debug', 'player', 'thumper pulse', { radius, oreBroken: breaks.length });
  }

  function isExposed(x, y) {
    return !isSolid(x + 1, y) || !isSolid(x - 1, y) || !isSolid(x, y + 1) || !isSolid(x, y - 1);
  }

  function validOreTarget(t) {
    if (!t || !MS.world) return false;
    const tile = MS.world.tileAt(t.x, t.y);
    return !!(tile && tile.mat && tile.ore) && isExposed(t.x, t.y);
  }

  function findDroneTarget(d, self) {
    if (!MS.world || !MS.world.oreNear) return null;
    const list = MS.world.oreNear(Math.floor(state.x), Math.floor(state.y), DRONE_SEEK_R) || [];
    const claimed = new Set();
    for (const other of droneList) {
      if (other !== self && other.target) claimed.add(other.target.x + ',' + other.target.y);
    }
    let best = null, bestD = Infinity;
    let bestFree = null, bestFreeD = Infinity;
    for (const o of list) {
      if (!isExposed(o.x, o.y)) continue;
      const ex = o.x + 0.5 - d.x, ey = o.y + 0.5 - d.y;
      const dd = ex * ex + ey * ey;
      if (dd < bestD) { bestD = dd; best = { x: o.x, y: o.y }; }
      if (!claimed.has(o.x + ',' + o.y) && dd < bestFreeD) { bestFreeD = dd; bestFree = { x: o.x, y: o.y }; }
    }
    return bestFree || best;   // prefer an unclaimed tile, share if it is the only one
  }

  function adjacentAirGoal(d, t) {
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let best = null, bestD = Infinity;
    for (const dir of dirs) {
      const nx = t.x + dir[0], ny = t.y + dir[1];
      if (isSolid(nx, ny)) continue;
      const ex = nx + 0.5 - d.x, ey = ny + 0.5 - d.y;
      const dd = ex * ex + ey * ey;
      if (dd < bestD) { bestD = dd; best = { x: nx + 0.5, y: ny + 0.5 }; }
    }
    return best;
  }

  // greedy air-only movement: dominant axis first, other axis as fallback
  function moveDroneToward(d, gx, gy, dt, speed) {
    let rem = speed * dt;
    function tryAxis(isX) {
      if (rem <= 0) return;
      const delta = isX ? gx - d.x : gy - d.y;
      if (Math.abs(delta) < 1e-4) return;
      const step = Math.sign(delta) * Math.min(Math.abs(delta), rem);
      if (isX) {
        const nx = d.x + step;
        if (!isSolid(Math.floor(nx), Math.floor(d.y))) { d.x = nx; rem -= Math.abs(step); }
      } else {
        const ny = d.y + step;
        if (!isSolid(Math.floor(d.x), Math.floor(ny))) { d.y = ny; rem -= Math.abs(step); }
      }
    }
    if (Math.abs(gx - d.x) >= Math.abs(gy - d.y)) { tryAxis(true); tryAxis(false); }
    else { tryAxis(false); tryAxis(true); }
  }

  function updateDrones(dt) {
    const swarm = evo('swarm');
    const n = swarm ? 4 : cardStacks('drone');
    if (n <= 0) { droneList.length = 0; return; }
    const speed = DRONE_SPEED * (swarm ? 2 : 1);
    while (droneList.length < n) {
      droneList.push({ x: state.x, y: state.y, target: null, retarget: 0, tickT: 0 });
    }
    if (droneList.length > n) droneList.length = n;
    for (let i = 0; i < droneList.length; i++) {
      const d = droneList[i];
      d.retarget -= dt;

      // failsafes: never permanently stuck, never entombed, never left behind
      const lx = d.x - state.x, ly = d.y - state.y;
      if (lx * lx + ly * ly > DRONE_LEASH * DRONE_LEASH || isSolid(Math.floor(d.x), Math.floor(d.y))) {
        d.x = state.x; d.y = state.y; d.target = null;
        MS.log('debug', 'player', 'drone recalled to player', { index: i });
      }

      if (d.target && !validOreTarget(d.target)) d.target = null;
      if (!d.target || d.retarget <= 0) {
        d.retarget = DRONE_RETARGET;
        d.target = findDroneTarget(d, d);
      }

      if (d.target) {
        const ex = d.target.x + 0.5 - d.x, ey = d.target.y + 0.5 - d.y;
        if (ex * ex + ey * ey <= DRONE_CHEW_DIST * DRONE_CHEW_DIST) {
          d.tickT += dt;
          if (d.tickT >= DRONE_TICK) {
            const elapsed = d.tickT;
            d.tickT = 0;
            // v2: drone pickups chain the combo like every other source
            const chew = DRONE_FRAC * (1 + fxSum('droneChew'));   // Carbide Teeth
            const brk = damageTile(d.target.x, d.target.y, cachedDps * chew * elapsed, 'drone', true);
            if (brk) { d.target = null; d.retarget = 0; }
          }
        } else {
          const goal = adjacentAirGoal(d, d.target);
          if (goal) moveDroneToward(d, goal.x, goal.y, dt, speed);
          else d.target = null;   // fully sealed ore: not reachable, reseek
        }
      } else {
        // idle: hover loosely at the player's shoulder
        const side = (i % 2 === 0) ? -1 : 1;
        moveDroneToward(d, state.x + side * 1.2, state.y - 0.8, dt, speed);
      }
    }
  }

  // ---- render-facing getters ---------------------------------------------------------

  function orbitBits() {
    const out = [];
    if (!state) return out;
    const n = cardStacks('orbit');
    for (let i = 0; i < n; i++) {
      const a = orbitAngle + (i * Math.PI * 2) / n;
      out.push({
        x: state.x + Math.cos(a) * ORBIT_RADIUS,
        y: state.y + Math.sin(a) * ORBIT_RADIUS,
        angle: a,
      });
    }
    return out;
  }

  function thumperPulse() {
    if (!state || !lastPulse) return null;
    if (cardStacks('thumper') <= 0 && !evo('seismicHalo')) return null;
    return { t: state.runStats.t - lastPulse.time, radius: lastPulse.radius };
  }

  function drones() {
    return droneList.map(d => ({ x: d.x, y: d.y }));
  }

  function drops() {
    return dropList.map(d => ({ x: d.x, y: d.y, oreId: d.oreId, attract: d.attract, qty: d.qty || 1 }));
  }

  // Pick Cyclone render getter: blade positions around the miner.
  function whirlBlades() {
    const out = [];
    if (!state) return out;
    const n = cardStacks('whirl');
    if (n <= 0) return out;
    const blades = Math.min(2 + n, 6);
    const radius = 1.3 + fxSum('whirlRad') * 0.7;
    for (let i = 0; i < blades; i++) {
      const a = whirlAngle + (i * Math.PI * 2) / blades;
      out.push({ x: state.x + Math.cos(a) * radius, y: state.y + Math.sin(a) * radius, angle: a });
    }
    return out;
  }

  // Deliberately drop cargo at the miner's feet (UI cargo list). The drop
  // will not fly back until the miner steps away once - so it can be left
  // behind, or picked back up on purpose.
  function dropCargo(oreId, qty) {
    if (!state || !running) return false;
    const have = state.cargo.get(oreId) || 0;
    if (have <= 0) return false;
    const q = MS.util.clamp(Math.floor(num(qty, 1)), 1, have);
    if (have - q > 0) state.cargo.set(oreId, have - q);
    else state.cargo.delete(oreId);
    state.cargoUsed = Math.max(0, state.cargoUsed - q);
    const o = MS.config.ores[oreId];
    if (o) runHaul[o.key] = Math.max(0, (runHaul[o.key] || 0) - q);
    spawnDrop(oreId, 0, Math.floor(state.x), Math.floor(state.y), q, false);
    MS.log('info', 'player', 'cargo dropped', { oreId, qty: q });
    return true;
  }

  // ---- ability HUD getter --------------------------------------------------------
  // Active abilities with their keys and cooldown state, for the HUD chips.
  // cd: 0..1 remaining-fraction (0 = ready).
  function abilities() {
    const out = [];
    if (!state || !running) return out;
    if (cardStacks('assay') > 0) out.push({ id: 'assay', key: 'Q', name: 'ASSAY', glyph: '?', ready: true, cd: 0 });
    if (cardStacks('ping') > 0) out.push({ id: 'ping', key: 'E', name: 'PING', glyph: '◦', ready: true, cd: 0 });
    const dashS = cardStacks('drillDash');
    if (dashS > 0) {
      const fx = (CARD_BY_KEY.drillDash && CARD_BY_KEY.drillDash.fx) || { dashCd: 6 };
      const cdMax = Math.max(1, fx.dashCd - (dashS - 1));
      out.push({ id: 'dash', key: '⇥⇥', name: 'DASH', glyph: '»', ready: dashCdT <= 0, cd: cdMax > 0 ? MS.util.clamp(dashCdT / cdMax, 0, 1) : 0 });
    }
    if (cardStacks('grapnel') > 0) out.push({ id: 'grapnel', key: 'G', name: 'HOOK', glyph: '⌁', ready: !dashSt, cd: 0 });
    if (state.podsLeft > 0) out.push({ id: 'pod', key: 'T', name: 'POD ×' + state.podsLeft, glyph: '▲', ready: state.cargoUsed > 0, cd: 0 });
    // Overdrive: charging (combo progress toward the top tier) or armed
    const odTierCount = MS.config.combo.musicTiers[MS.config.combo.overdrive.tier - 1] || 28;
    if (state.overdrive) out.push({ id: 'overdrive', key: 'F', name: 'OVERDRIVE', glyph: '◙', ready: true, cd: 0 });
    else if (state.combo.count > 0) out.push({ id: 'overdrive', key: 'F', name: 'OVERDRIVE', glyph: '◙', ready: false, cd: 1 - MS.util.clamp(state.combo.count / odTierCount, 0, 1) });
    return out;
  }

  // ---- overdrive -----------------------------------------------------------------------

  function overdriveFn() {
    if (!state || !running || !state.overdrive) return false;
    if (wallMiningLocked) {
      MS.log('debug', 'player', 'overdrive held by wall-climb mining lock', { side: state.walled || 0 });
      MS.events.emit('toast', { text: 'Hold A or D while climbing to release Overdrive.', kind: 'hint' });
      return false;
    }
    state.overdrive = false;
    odLatch = true;   // no re-arm off this burst's own pickups
    const R = MS.config.combo.overdrive.radius;
    const px = state.x, py = state.y;
    const canVault = !!kit().resonanceKey;
    MS.events.emit('overdrive', { x: px, y: py, radius: R });
    let xpSum = 0, broken = 0;
    const oreBreaks = [];
    const y0 = Math.floor(py - R), y1 = Math.floor(py + R);
    const x0 = Math.floor(px - R), x1 = Math.floor(px + R);
    for (let ty = y0; ty <= y1; ty++) {
      for (let tx = x0; tx <= x1; tx++) {
        const ddx = tx + 0.5 - px, ddy = ty + 0.5 - py;
        if (ddx * ddx + ddy * ddy > R * R) continue;
        if (!isSolid(tx, ty)) continue;
        const t = MS.world.tileAt(tx, ty);
        if (!t || !t.mat) continue;
        const mat = t.mat, vein = t.vein || 0;   // copy before scratch reuse
        if (mat === 8 && !canVault) continue;
        const res = MS.world.damage(tx, ty, 1e9, { canVault });
        if (!res || !res.broken) continue;
        broken += 1;
        const rdef = MS.config.rock[res.mat || mat];
        if (rdef && rdef.xp) xpSum += rdef.xp;
        if (res.oreId) oreBreaks.push({ oreId: res.oreId, vein: res.vein || vein, x: tx, y: ty });
      }
    }
    if (xpSum > 0) gainXp(xpSum);
    collectGrouped(oreBreaks, 'overdrive');
    MS.log('info', 'player', 'overdrive released', { broken, ore: oreBreaks.length, radius: R });
    return true;
  }

  // ---- senses ---------------------------------------------------------------------------

  function doAssay() {
    if (!state || !running) return null;
    const lv = cardStacks('assay');
    if (lv < 1 || !MS.world || !MS.world.assay) return null;
    const result = MS.world.assay(Math.floor(state.x), Math.floor(state.y), lv);
    MS.log('debug', 'player', 'assay', { level: lv, result });
    MS.events.emit('assay', { result });
    return result;
  }

  function doPing() {
    if (!state || !running) return null;
    const lv = cardStacks('ping');
    if (lv < 1 || !MS.world || !MS.world.ping) return null;
    const echoes = MS.world.ping(Math.floor(state.x), Math.floor(state.y), lv);
    MS.log('debug', 'player', 'ping', { level: lv, echoes: echoes ? echoes.length : 0 });
    MS.events.emit('ping', { echoes });
    return echoes;
  }

  // ---- pulley pods -----------------------------------------------------------------------

  function sendPod() {
    if (!state || !running) return false;
    if (state.podsLeft <= 0 || state.cargoUsed <= 0) {
      MS.log('debug', 'player', 'sendPod refused', { podsLeft: state.podsLeft, cargoUsed: state.cargoUsed });
      return false;
    }
    const haul = {};
    for (const [id, q] of state.cargo) {
      const o = MS.config.ores[id];
      if (o && q > 0) haul[o.key] = q;
    }
    try { if (MS.base && MS.base.deposit) MS.base.deposit(haul); }
    catch (e) { MS.log('error', 'player', 'sendPod: deposit threw', { err: String(e) }); return false; }
    state.cargo.clear();
    state.cargoUsed = 0;
    state.podsLeft -= 1;
    MS.log('info', 'player', 'pod sent', { materials: haul, podsLeft: state.podsLeft });
    MS.events.emit('podSent', { materials: haul });
    return true;
  }

  // ---- landmarks + heat ---------------------------------------------------------------------

  function checkLandmarks() {
    if (!featureList.length) return;
    const r = stat('lampRadius') + 2;
    for (const f of featureList) {
      if (!f || featureFound.has(f.kind)) continue;
      // world.features() publishes feature centers: the rect is centered on
      // (x, y), so approach from any side counts
      const hw = (f.w || 1) / 2, hh = (f.h || 1) / 2;
      const nx = MS.util.clamp(state.x, f.x - hw, f.x + hw);
      const ny = MS.util.clamp(state.y, f.y - hh, f.y + hh);
      const dx = nx - state.x, dy = ny - state.y;
      if (dx * dx + dy * dy <= r * r) {
        featureFound.add(f.kind);
        MS.log('info', 'player', 'landmark found', { kind: f.kind, x: f.x, y: f.y });
        MS.events.emit('landmarkFound', { kind: f.kind, x: f.x, y: f.y });
      }
    }
  }

  // fills below the suit's rated depth (up to 3x by how far past rating),
  // drains above it; a full meter is the suit auto-recall
  function updateHeat(dt, depth) {
    const hc = MS.config.heat;
    const tier = MS.util.clamp(Math.floor(num(kit().heatTier, 0)), 0, hc.ratedDepth.length - 1);
    const rated = hc.ratedDepth[tier];
    if (depth > rated) {
      const over = depth - rated;
      const rate = (1 + 2 * Math.min(1, over / HEAT_OVER_FULL)) / hc.fillSec;
      state.heat = Math.min(1, state.heat + rate * dt);
      if (state.heat >= 0.5 && !heatWarned.h5) { heatWarned.h5 = true; MS.events.emit('heatWarn', { frac: state.heat }); }
      if (state.heat >= 0.8 && !heatWarned.h8) { heatWarned.h8 = true; MS.events.emit('heatWarn', { frac: state.heat }); }
      if (state.heat >= 1) {
        MS.log('info', 'player', 'heat full: suit auto-recall', { depth, rated });
        endRun('heat');
        return true;
      }
    } else {
      state.heat = Math.max(0, state.heat - dt / hc.drainSec);
      if (state.heat < 0.5) heatWarned.h5 = false;
      if (state.heat < 0.8) heatWarned.h8 = false;
    }
    return false;
  }

  // ---- run lifecycle -----------------------------------------------------------

  // failsafe only: the world's entry shaft should already be open at the
  // berth. Checks rows depth-1..depth (the miner's body) - NEVER the floor
  // row at depth+1: that is the berth platform the miner stands on.
  function ensureBerth(depth) {
    if (depth <= 0 || !MS.world || !MS.world.damage) return;
    const cx = MS.config.world.campX;
    let blockedTiles = 0;
    for (let oy = -1; oy <= 0; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        if (isSolid(cx + ox, depth + oy)) blockedTiles += 1;
      }
    }
    if (!blockedTiles) return;
    MS.log('warn', 'player', 'berth not open at start depth, carving failsafe pocket', { depth, blockedTiles });
    suppressGains = true;
    try {
      for (let oy = -1; oy <= 0; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          if (isSolid(cx + ox, depth + oy)) MS.world.damage(cx + ox, depth + oy, 1e9, { canVault: true });
        }
      }
    } catch (e) {
      MS.log('error', 'player', 'berth carve failed', { err: String(e) });
    }
    suppressGains = false;
  }

  function beginRun(startDepthArg) {
    const cfg = MS.config;
    kitCache = null;
    const k = kit();
    let depth = Math.max(0, Math.floor(num(startDepthArg, 0)));
    const allowed = Array.isArray(k.startDepths) ? k.startDepths : [0];
    if (depth > 0 && allowed.indexOf(depth) === -1) {
      MS.log('warn', 'player', 'beginRun: start depth not unlocked, starting at surface', { depth, allowed });
      depth = 0;
    }
    if (running) MS.log('warn', 'player', 'beginRun while a run is active: resetting', {});

    const level = Math.min(cfg.xp.maxLevel, 1 + Math.max(0, Math.floor(num(k.startLevel, 0))));
    state = {
      x: cfg.world.campX + 0.5,
      y: depth > 0 ? depth + 0.5 : -1.5,
      vx: 0, vy: 0, grounded: false,
      facing: { dx: 1, dy: 0 }, digDir: null,
      level, xp: 0, xpNext: xpNeeded(level),
      cards: {}, evolutions: {},
      oil: 0, oilMax: 0,
      heat: 0,
      cargo: new Map(), cargoUsed: 0, cargoMax: 0,   // cargo keyed by ore id
      combo: { vein: 0, count: 0, mult: 1, timer: 0, tier: 0 },
      overdrive: false,
      inWater: false, inGas: false,
      podsLeft: Math.max(0, Math.floor(num(k.pods, 0))),
      runStats: {
        t: 0, maxDepth: depth,
        depthSamples: [{ t: 0, y: depth }],
        levels: [{ t: 0, level }],
      },
      // render-facing extras (not contract fields; safe to ignore)
      grapple: null, dashFx: null, gliding: false, walled: 0, wallMiningLocked: false, landImpact: 0, landT: 1,
    };
    // provisions: one-run buffs bought at the shaft, consumed now
    state.prov = { oilMul: 0, digMul: 0, xpMul: 0, cargoAdd: 0 };
    try {
      if (MS.base && MS.base.takeProvisions) state.prov = Object.assign(state.prov, MS.base.takeProvisions());
    } catch (e) { MS.log('error', 'player', 'takeProvisions threw', { err: String(e) }); }
    state.oilMax = oilMaxNow();
    state.oil = state.oilMax;
    state.cargoMax = stat('cargoMax');

    running = true;
    startDepth = depth;
    runBestCombo = 0;
    runHaul = {};
    pendingPicks = [];
    awaiting = null;
    lampLowEmitted = false;
    vaultHinted = false;
    heatWarned.h5 = false; heatWarned.h8 = false;
    lastStratumKey = null;
    sampleT = 0; landmarkT = 0;
    coyoteT = 0; jumpBufferT = 0; airJumps = 0; prevJump = false; lastIdx = 0;
    walled = 0; wallCoyoteT = 0; wallCoyoteDir = 0; wallMiningLocked = false;
    grapple = null; dashSt = null; dashCdT = 0;
    waterBlockT = 0; lavaBlockT = 0; landVy = 0;
    blockedX = null; blockedY = null; pendWater = null; pendLava = null;
    orbitAngle = 0; orbitTicks = []; thumperT = 0; haloT = 0; lastPulse = null;
    droneList = [];
    dropList = [];
    odLatch = false;
    featureList = [];
    featureFound = new Set();
    try { if (MS.world && MS.world.features) featureList = MS.world.features() || []; }
    catch (e) { MS.log('error', 'player', 'beginRun: world.features threw', { err: String(e) }); }

    ensureBerth(depth);
    refreshFrame();
    frenzyT = 0;
    whirlAngle = 0; whirlTick = 0;

    // Quarters start levels come WITH their card picks - banked here, offered
    // on the first update tick (main is still switching states right now).
    for (let i = 1; i < level; i++) pendingPicks.push('level');

    MS.log('info', 'player', 'run start', {
      depth, level, oil: state.oil, cargoMax: state.cargoMax,
      pods: state.podsLeft, heatTier: k.heatTier, seed: (MS.world && MS.world.seed) || 0,
    });
    MS.events.emit('runStart', { depth, seed: (MS.world && MS.world.seed) || 0 });
  }

  function endRun(reason) {
    if (!state || !running) {
      MS.log('warn', 'player', 'endRun ignored: no active run', { reason });
      return;
    }
    running = false;
    const rs = state.runStats;
    const depthNow = Math.floor(state.y);
    if (depthNow > rs.maxDepth) rs.maxDepth = depthNow;
    rs.depthSamples.push({ t: round1(rs.t), y: Math.max(0, depthNow) });
    rs.bestCombo = runBestCombo;

    // loose ore drops ride the rope home too, as far as the hold allows -
    // mined is mined (zen rule); only overflow past the cargo cap is lost
    if (dropList.length) {
      let space = Math.max(0, Math.floor(stat('cargoMax')) - state.cargoUsed);
      let banked = 0, lost = 0;
      for (const d of dropList) {
        const o = MS.config.ores[d.oreId];
        if (!o) continue;
        const q = Math.min(Math.max(1, d.qty | 0 || 1), space);
        if (q > 0) {
          state.cargo.set(d.oreId, (state.cargo.get(d.oreId) || 0) + q);
          state.cargoUsed += q;
          runHaul[o.key] = (runHaul[o.key] || 0) + q;
          space -= q; banked += q;
        }
        lost += Math.max(0, (d.qty | 0 || 1) - q);
      }
      if (banked || lost) MS.log('info', 'player', 'loose ore banked at run end', { banked, lost });
    }

    // deposit the cargo still on the miner (pods already banked their share)
    const remaining = {};
    let anyRemaining = false;
    for (const [id, q] of state.cargo) {
      const o = MS.config.ores[id];
      if (o && q > 0) { remaining[o.key] = q; anyRemaining = true; }
    }
    try { if (anyRemaining && MS.base && MS.base.deposit) MS.base.deposit(remaining); }
    catch (e) { MS.log('error', 'player', 'endRun: deposit threw', { err: String(e) }); }

    // permanent records (elevator berths never set a record by themselves)
    try {
      const rec = MS.base && MS.base.records;
      if (rec) {
        rec.totalRuns = (rec.totalRuns || 0) + 1;
        if (rs.maxDepth > startDepth && rs.maxDepth > (rec.depthRecord || 0)) rec.depthRecord = rs.maxDepth;
        if (state.level > (rec.bestLevel || 0)) rec.bestLevel = state.level;
        if (runBestCombo > (rec.bestCombo || 0)) rec.bestCombo = runBestCombo;
      }
    } catch (e) {
      MS.log('error', 'player', 'endRun: records update threw', { err: String(e) });
    }

    // settle transient environment state so audio/render return to camp cleanly
    if (state.inWater) { state.inWater = false; MS.events.emit('waterExit', {}); }
    if (state.inGas) { state.inGas = false; if (!hasGear('filter')) MS.events.emit('gasExit', {}); }
    if (state.combo.tier > 0) { state.combo.tier = 0; MS.events.emit('comboTier', { tier: 0 }); }
    grapple = null; dashSt = null; setWallMiningLocked(false);
    state.grapple = null; state.dashFx = null;
    pendingPicks = []; awaiting = null;
    if (dropList.length) dropList = []; // already banked (or overflowed) above
    odLatch = false;

    const haul = Object.assign({}, runHaul);   // total banked this run (pods included)
    MS.log('info', 'player', 'run end', {
      reason, depth: rs.maxDepth, level: state.level,
      bestCombo: runBestCombo, haul, durationSec: round1(rs.t),
    });
    MS.events.emit('runEnd', {
      reason, haul, depth: rs.maxDepth, level: state.level, stats: rs,
    });

    // back at camp
    state.cargo.clear(); state.cargoUsed = 0;
    state.combo = { vein: 0, count: 0, mult: 1, timer: 0, tier: 0 };
    state.digDir = null; state.vx = 0; state.vy = 0;
    state.x = MS.config.world.campX + 0.5; state.y = -2;
    state.overdrive = false; state.heat = 0;
  }

  // ---- main per-tick update ---------------------------------------------------------

  function update(dt, input) {
    if (!state || !running || !(dt > 0)) return;
    if (awaiting) return;   // frozen behind the card picker; main should not call
    if (pendingPicks.length) { offerNextPick(); if (awaiting) return; }   // banked picks (Quarters start levels)
    input = input || {};
    dt = Math.min(dt, 0.1);
    const phys = MS.config.physics;
    refreshFrame();

    const rs = state.runStats;
    rs.t += dt;
    sampleT += dt;

    const jumpEdge = !!input.jump && !prevJump;
    prevJump = !!input.jump;
    const idx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    lastIdx = idx;
    if (idx) state.facing.dx = idx;
    state.facing.dy = input.up ? -1 : (input.down ? 1 : 0);

    // environment at the body center
    const cx = Math.floor(state.x), cy = Math.floor(state.y);
    const fl = fluidAt(cx, cy);
    const wasWater = state.inWater, wasGas = state.inGas;
    state.inWater = (fl === 1);
    state.inGas = (fl === 3);
    if (state.inWater !== wasWater) MS.events.emit(state.inWater ? 'waterEnter' : 'waterExit', {});
    if (state.inGas !== wasGas && !hasFilter) MS.events.emit(state.inGas ? 'gasEnter' : 'gasExit', {});

    // timers
    dashCdT = Math.max(0, dashCdT - dt);
    waterBlockT = Math.max(0, waterBlockT - dt);
    lavaBlockT = Math.max(0, lavaBlockT - dt);
    if (jumpEdge) jumpBufferT = phys.jumpBufferSec;
    else jumpBufferT = Math.max(0, jumpBufferT - dt);

    const wasGrounded = state.grounded;
    const swim = state.inWater && suitLvl > 0;
    const swimFrac = swim
      ? phys.swimSpeedFrac[Math.min(suitLvl, phys.swimSpeedFrac.length - 1)]
      : 1;

    state.gliding = false;

    if (dashSt) {
      walled = 0; state.walled = 0; setWallMiningLocked(false);
      updateDash(dt);
    } else if (grapple) {
      walled = 0; state.walled = 0; setWallMiningLocked(false);
      if (jumpEdge) releaseGrapple('jump');
      else updateGrapple(dt);
    }

    if (!dashSt && !grapple) {
      // horizontal
      const targetVx = idx * cachedSpeed * swimFrac;
      let ax;
      if (swim) ax = SWIM_ACCEL;
      else if (state.grounded) ax = idx ? phys.moveAccel : GROUND_FRICTION;
      else ax = idx ? phys.moveAccel * phys.airControl : AIR_DRAG;
      state.vx = approach(state.vx, targetVx, ax * dt);

      // Wall climbing is baseline traversal. Up/down can attach to either
      // adjacent wall without a horizontal input; A/D is explicit permission
      // for the pick and terrain-damaging abilities to operate while attached.
      walled = 0;
      if (!swim && !state.grounded) {
        if (idx !== 0 && touchingWall(idx)) walled = idx;
        else if (input.up || input.down) {
          const preferred = state.walled || state.facing.dx || 1;
          if (touchingWall(preferred)) walled = preferred;
          else if (touchingWall(-preferred)) walled = -preferred;
        }
      }
      if (walled) {
        wallCoyoteT = WALL_COYOTE;
        wallCoyoteDir = walled;
        airJumps = maxAirJumps();
      } else {
        wallCoyoteT = Math.max(0, wallCoyoteT - dt);
      }
      state.walled = walled;
      setWallMiningLocked(walled !== 0 && idx === 0);

      // vertical
      if (swim) {
        airJumps = maxAirJumps();
        let targetVy;
        if (input.jumpHeld || input.up) targetVy = -SWIM_UP * swimFrac;
        else if (input.down) targetVy = SWIM_UP * swimFrac;
        else targetVy = SWIM_SINK;
        state.vy = approach(state.vy, targetVy, SWIM_ACCEL * dt);
      } else if (walled && (input.up || input.down || state.vy >= 0)) {
        const gripLv = cardStacks('wallgrip');
        let targetVy = gripLv >= 3 ? 0 : WALL_SLIDE * (1 - 0.25 * gripLv);
        if (input.up) targetVy = -WALL_CLIMB * (1 + 0.35 * gripLv);
        else if (input.down) targetVy = WALL_FASTSLIDE;
        state.vy = approach(state.vy, targetVy, 60 * dt);
      } else {
        let g = phys.gravity * (1 - Math.min(0.5, fxSum('gravCut')));   // Moon Boots
        if (state.vy < 0 && !input.jumpHeld) g *= JUMP_CUT_GRAV;   // jump cut: release to arc down sooner
        state.vy = Math.min(state.vy + g * dt, phys.terminal);
        const glideCap = GLIDE_FALL / (1 + fxSum('thermal'));      // Thermals
        if (cardStacks('glide') > 0 && input.jumpHeld && !state.grounded && state.vy > glideCap) {
          state.vy = glideCap;
          state.gliding = true;
        }
      }

      // jumps: ground (with coyote + buffer) > water kick > wall jump > air jump
      if (jumpBufferT > 0) {
        const jv = stat('jumpVel');
        if (state.grounded || coyoteT > 0) {
          state.vy = -jv;
          state.grounded = false; coyoteT = 0; jumpBufferT = 0;
        } else if (swim) {
          state.vy = -jv * 0.55 * swimFrac;
          jumpBufferT = 0;
        } else if (walled || wallCoyoteT > 0) {
          const wd = walled || wallCoyoteDir;
          state.vy = -jv * 0.95;
          state.vx = -wd * cachedSpeed * 1.05;
          wallCoyoteT = 0; jumpBufferT = 0;
        } else if (airJumps > 0 && jumpEdge) {
          airJumps -= 1;
          state.vy = -jv * 0.95;
          jumpBufferT = 0;
        }
      }

      // flooded onto without a suit: strong buoyancy pushes the miner out
      if (state.inWater && suitLvl === 0) {
        state.vy = Math.max(-6, state.vy - 40 * dt);
        if (waterBlockT <= 0) {
          waterBlockT = BLOCK_EMIT_CD;
          MS.events.emit('waterBlocked', { x: cx, y: cy });
        }
      }
    }

    // integrate + collide (also refreshes grounded)
    moveAndCollide(dt);

    if (dashSt && ((dashSt.dx && blockedX && blockedX.dir === dashSt.dx) ||
                   (dashSt.dy && blockedY && blockedY.dir === dashSt.dy))) {
      endDash(true);
    }
    if (state.dashFx) {
      state.dashFx.t += dt;
      if (state.dashFx.t > 0.5) state.dashFx = null;
    }

    if (state.grounded) {
      coyoteT = phys.coyoteSec;
      airJumps = maxAirJumps();
      if (!wasGrounded) {
        state.landImpact = landVy;
        state.landT = 0;
        // Stone Stomp: a hard landing fractures the rock beneath
        const stomp = cardStacks('stomp');
        if (stomp > 0 && landVy > 8) {
          const fy = Math.floor(state.y + HALF + 0.1);
          const cxT = Math.floor(state.x);
          const dmg = landVy * 7;
          for (let ox = -stomp; ox <= stomp; ox++) {
            if (isSolid(cxT + ox, fy)) damageTile(cxT + ox, fy, dmg, 'stomp', true);
          }
        }
      }
    } else {
      coyoteT = Math.max(0, coyoteT - dt);
    }
    state.landT += dt;

    // gear-blocked movement, throttled
    if (pendWater && waterBlockT <= 0) {
      waterBlockT = BLOCK_EMIT_CD;
      MS.events.emit('waterBlocked', { x: pendWater.x, y: pendWater.y });
    }
    if (pendLava && lavaBlockT <= 0) {
      lavaBlockT = BLOCK_EMIT_CD;
      MS.events.emit('lavaBlocked', { x: pendLava.x, y: pendLava.y });
    }

    // Digging and every passive terrain-damaging tool pause together during
    // protected wall climbing. Their timers resume instead of being consumed.
    updateDig(dt, idx, input);
    if (!wallMiningLocked) {
      updateWhirl(dt);
      updateOrbit(dt);
      updateThumper(dt);
      updateDrones(dt);
    }
    updateDrops(dt);
    frenzyT = Math.max(0, frenzyT - dt);
    if (!running) return;   // a gainXp path cannot end the run, but stay safe

    // combo window countdown
    const c = state.combo;
    if (c.timer > 0) {
      c.timer -= dt;
      if (c.timer <= 0) comboExpire();
    }

    // depth tracking, stratum crossing, depth-over-time samples
    const depth = Math.floor(state.y);
    if (depth > rs.maxDepth) rs.maxDepth = depth;
    if (sampleT >= DEPTH_SAMPLE) {
      sampleT = 0;
      rs.depthSamples.push({ t: round1(rs.t), y: Math.max(0, depth) });
    }
    if (depth >= 0 && MS.world && MS.world.stratumAt) {
      const s = MS.world.stratumAt(depth);
      if (s && s.key !== lastStratumKey) {
        lastStratumKey = s.key;
        MS.log('info', 'player', 'stratum entered', { key: s.key, depth });
        MS.events.emit('stratumEnter', { stratum: s });
      }
    }

    // landmark discovery (throttled scan)
    landmarkT += dt;
    if (landmarkT >= LANDMARK_CHECK) {
      landmarkT = 0;
      checkLandmarks();
    }

    // oil: constant drain (dig costs were charged at break time)
    state.oil = Math.max(0, state.oil - dt);
    if (!lampLowEmitted && state.oilMax > 0 && state.oil / state.oilMax < MS.config.player.lowOilFrac) {
      lampLowEmitted = true;
      MS.log('info', 'player', 'lamp low', { oil: round1(state.oil), oilMax: state.oilMax });
      MS.events.emit('lampLow', {});
    }
    if (state.oil <= 0) {
      MS.log('info', 'player', 'oil exhausted: rope recall', { depth });
      endRun('oil');
      return;
    }

    // heat (may end the run)
    updateHeat(dt, depth);
  }

  // ---- event subscriptions ---------------------------------------------------------

  // supply cache broken: band-appropriate materials + a free card pick
  MS.events.on('cacheOpen', (d) => {
    if (!state || !running || suppressGains) return;
    try {
      const y = Math.max(0, Math.floor(num(d && d.y, Math.floor(state.y))));
      let oreIds = null;
      if (MS.world && MS.world.stratumAt) {
        const s = MS.world.stratumAt(y);
        oreIds = s && s.oreIds;
      }
      if (!Array.isArray(oreIds)) oreIds = [];
      oreIds = oreIds.filter((id) => id !== 17);   // the Heartshard is never crate loot
      if (!oreIds.length) oreIds = [1];
      const oreId = oreIds[(Math.random() * oreIds.length) | 0];
      MS.log('info', 'player', 'supply cache opened', { x: d && d.x, y: d && d.y, oreId });
      pickupOre(oreId, 0, d && d.x, d && d.y, 'cache', MS.config.caches.rewardOre);
      pendingPicks.push('cache');
      offerNextPick();
    } catch (e) {
      MS.log('error', 'player', 'cacheOpen handler threw', { err: String(e) });
    }
  });

  // the permanent kit only changes at camp; drop the snapshot when it does
  MS.events.on('build', () => { kitCache = null; });
  MS.events.on('gearCrafted', () => { kitCache = null; });

  MS.log('info', 'player', 'module loaded', { cards: MS.config.cards.length, evolutions: MS.config.evolutions.length });

  // ---- camp walker -----------------------------------------------------------------
  // At camp the miner walks the surface between buildings (state 'camp' only;
  // main.js drives this while no camp panel is open). Flat-ground physics on
  // the y=0 rock row - boards cover the shaft mouth, so there is no falling in.
  const camp = {
    x: MS.config.world.campX + 2.5,
    y: -HALF, vx: 0, vy: 0,
    grounded: true, facing: 1, t: 0,
  };

  function campUpdate(dt, input) {
    const P = MS.config.physics;
    const cl = MS.util.clamp;
    const want = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    if (want !== 0) camp.facing = want;
    const top = stat('speed') * 0.9 * want;
    const accel = (want !== 0 ? P.moveAccel : GROUND_FRICTION) * (camp.grounded ? 1 : P.airControl);
    camp.vx += cl(top - camp.vx, -accel * dt, accel * dt);

    if (input.jump && camp.grounded) {
      camp.vy = -stat('jumpVel') * 0.72;   // a hop, not the mine leap
      camp.grounded = false;
    }
    camp.vy = Math.min(camp.vy + P.gravity * dt, P.terminal);
    camp.y += camp.vy * dt;
    const groundY = -HALF;
    if (camp.y >= groundY) { camp.y = groundY; camp.vy = 0; camp.grounded = true; }

    const cx = MS.config.world.campX;
    camp.x = cl(camp.x + camp.vx * dt, cx - 44, cx + 44);
    if (camp.x <= cx - 44 || camp.x >= cx + 44) camp.vx = 0;
    camp.t += dt;
  }

  // ---- public API ------------------------------------------------------------------

  return {
    get state() { return state; },
    camp,
    campUpdate,
    beginRun,
    update,
    endRun,
    drawChoices,
    chooseCard,
    doAssay,
    doPing,
    overdrive: overdriveFn,
    grapnel: grapnelFn,
    dash: dashFn,
    sendPod,
    stat,
    orbitBits,
    thumperPulse,
    drones,
    drops,
    whirlBlades,
    dropCargo,
    abilities,
  };
})();
