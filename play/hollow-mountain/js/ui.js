// HOLLOW MOUNTAIN v2 - DOM UI: title, run HUD, level-up picker, camp panel,
// run summary, toasts. Owns #hud, #overlay, #toasts and appends to style.css.
// Reads other modules only through their documented MS.* APIs, always guarded
// at call time. main.js is the only keyboard reader: the card picker's 1-4
// hotkeys are handled there (main caches the levelUp choices and calls
// MS.player.chooseCard); this module handles clicks and shows the key labels.
'use strict';
window.MS = window.MS || {};

MS.ui = (function () {
  var HUD_INTERVAL = 0.1;     // ~10Hz DOM writes
  var HINT_FADE_SEC = 12;
  var TOAST_VISIBLE = 2;      // simultaneous toasts; the rest queue
  var TOAST_STAGGER_MS = 1200;// beat between toasts: discoveries land alone
  var TOAST_QUEUE_MAX = 6;    // backlog cap (oldest queued line drops)
  var TOAST_LIFE_MS = 4600;   // css animation is 4s; remove a beat later
  var OBJ_HUD_LINES = 3;
  var SPARK_COLS = 44;
  var SPARK_CHARS = ' ▁▂▃▄▅▆▇█';
  var ROMAN = ['-', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII'];

  // Flavor lines for gear-locked gates (shown once per run per gate).
  var GATE_LINES = {
    water: 'The water is black and still. A sealed suit would let you in.',
    lava: 'The glass glows underfoot. Heatproof boots would bear the crossing.',
    gas: 'The air here shimmers wrong. A filter mask would let you breathe easy.',
  };

  // ---- element refs (cached at init / panel build) --------------------------
  var hudEl = null, overlayEl = null, toastsEl = null;
  var refs = {};              // hud sub-elements
  var campRefs = { mats: null, stats: null, body: null, tabs: null };
  var inited = false;

  // ---- ui state --------------------------------------------------------------
  var panel = null;           // 'title'|'campwalk'|'camp'|'run'|'levelup'|'pause'|'summary'
  var campTab = 'descend';
  var campPromptEl = null;    // walkable-camp interaction prompt ("[E] FORGE")
  var campPromptText = null;
  var campHintEl = null;      // one-time walk controls hint
  var campHintShown = false;
  var highlightBuilding = null; // building key to spotlight in the BUILD tab
  var hudAccum = 0;
  var runTime = 0;
  var hintFaded = false;
  var comboOreId = 0;
  var splashTimeout = 0;
  var lastVals = {};          // change-detection cache for hud writes

  // per-run tracking
  var bestComboMult = 1;
  var objectivesDoneRun = 0;
  var hintShown = {};         // one-shot toast dedupe per run
  var pendingSummary = null;  // payload of 'runEnd' until acknowledged
  var lastLevelUp = null;     // last 'levelUp' payload (picker rebuild source)
  var pickerBusy = false;     // a choice was clicked; ignore further clicks

  // trade tab selection (persists across rebuilds)
  var tradeSel = { from: null, to: null };

  // ---- small helpers ---------------------------------------------------------
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = text;
    return e;
  }
  function fmt(n) {
    return (typeof n === 'number' && isFinite(n)) ? Math.floor(n).toLocaleString('en-US') : '-';
  }
  function fmtMult(m) {
    return (typeof m === 'number' && isFinite(m)) ? 'x' + m.toFixed(1) : '-';
  }
  function roman(n) {
    return (typeof n === 'number' && n >= 0 && n < ROMAN.length) ? ROMAN[n] : String(n);
  }
  function setText(node, str) {
    if (node && node.textContent !== str) node.textContent = str;
  }
  function playerState() {
    return (MS.player && MS.player.state) ? MS.player.state : null;
  }
  function oreDef(id) {
    var ores = MS.config && MS.config.ores;
    return (ores && ores[id]) || null;
  }
  var oreKeyMap = null;
  function oreByKey(key) {
    if (!oreKeyMap) {
      oreKeyMap = {};
      var ores = (MS.config && MS.config.ores) || [];
      for (var i = 1; i < ores.length; i++) {
        if (ores[i] && ores[i].key) oreKeyMap[ores[i].key] = ores[i];
      }
    }
    return oreKeyMap[key] || null;
  }
  function banked(key) {
    var m = MS.base && MS.base.materials;
    if (!m) return 0;
    var v = (typeof m.get === 'function') ? m.get(key) : m[key];
    return (typeof v === 'number' && isFinite(v)) ? v : 0;
  }
  function buildingLevel(key) {
    var b = MS.base && MS.base.buildings;
    var lv = b ? b[key] : 0;
    return (typeof lv === 'number' && isFinite(lv)) ? lv : 0;
  }
  function ownsGear(key) {
    return !!(MS.base && MS.base.gear && MS.base.gear[key]);
  }
  function kitSafe() {
    try {
      if (MS.base && typeof MS.base.kit === 'function') return MS.base.kit() || null;
    } catch (e) { MS.log('error', 'ui', 'base.kit threw', { err: String(e) }); }
    return null;
  }
  function codexEntry(id) {
    var codex = MS.base && MS.base.codex;
    if (!codex) return null;
    if (typeof codex.get === 'function') return codex.get(id) || codex.get(String(id)) || null;
    return codex[id] || codex[String(id)] || null;
  }
  function canAffordSafe(cost) {
    if (!cost) return false;
    try {
      if (MS.base && typeof MS.base.canAfford === 'function') return !!MS.base.canAfford(cost);
    } catch (e) { MS.log('error', 'ui', 'base.canAfford threw', { err: String(e) }); }
    // fallback: check banked directly
    for (var k in cost) {
      if (Object.prototype.hasOwnProperty.call(cost, k) && banked(k) < cost[k]) return false;
    }
    return true;
  }
  function objectivesSafe() {
    var o = MS.base && MS.base.objectives;
    return Array.isArray(o) ? o : [];
  }
  function recordsSafe() {
    return (MS.base && MS.base.records) || {};
  }
  function findCard(key) {
    var cards = (MS.config && MS.config.cards) || [];
    for (var i = 0; i < cards.length; i++) if (cards[i] && cards[i].key === key) return cards[i];
    return null;
  }
  function findEvolution(key) {
    var evos = (MS.config && MS.config.evolutions) || [];
    for (var i = 0; i < evos.length; i++) if (evos[i] && evos[i].key === key) return evos[i];
    return null;
  }
  function findBuilding(key) {
    var bs = (MS.config && MS.config.buildings) || [];
    for (var i = 0; i < bs.length; i++) if (bs[i] && bs[i].key === key) return bs[i];
    return null;
  }
  function findGear(key) {
    var gs = (MS.config && MS.config.gear) || [];
    for (var i = 0; i < gs.length; i++) if (gs[i] && gs[i].key === key) return gs[i];
    return null;
  }
  function featureDesc(kind) {
    var fs = (MS.config && MS.config.features) || [];
    for (var i = 0; i < fs.length; i++) if (fs[i] && fs[i].kind === kind) return fs[i].desc;
    return null;
  }
  function clearOverlay() {
    if (overlayEl) overlayEl.innerHTML = '';
  }
  // Best combo in the codex/records is the chain COUNT (one unit everywhere);
  // derive the display multiplier from the combo config.
  function comboAsMult(count) {
    if (typeof count !== 'number' || !isFinite(count) || count <= 0) return null;
    var cc = (MS.config && MS.config.combo) || {};
    return Math.min(1 + (cc.perStep || 0.12) * count, cc.maxMult || 8);
  }

  // A chip: colored ore glyph + quantity. mode: 'plain' | 'cost' (affordability)
  function matChip(key, qty, mode) {
    var o = oreByKey(key);
    var cls = 'chip';
    if (mode === 'cost') cls += (banked(key) >= qty ? ' have' : ' lack');
    var c = el('span', cls);
    var g = el('span', 'chip-glyph', o ? o.glyph : '?');
    if (o) g.style.color = o.color;
    c.appendChild(g);
    c.appendChild(el('span', 'chip-qty', fmt(qty)));
    c.title = (o ? o.name : key) + (mode === 'cost' ? ' · banked ' + fmt(banked(key)) : '');
    return c;
  }
  function chipsRow(obj, mode) {
    var row = el('span', 'chips');
    var keys = [];
    for (var k in obj) if (Object.prototype.hasOwnProperty.call(obj, k)) keys.push(k);
    keys.sort(function (a, b) {
      var oa = oreByKey(a), ob = oreByKey(b);
      return (oa ? oa.id : 999) - (ob ? ob.id : 999);
    });
    keys.forEach(function (k) { row.appendChild(matChip(k, obj[k], mode)); });
    return row;
  }
  function rewardText(reward) {
    if (!reward) return '';
    var parts = [];
    for (var k in reward) {
      if (!Object.prototype.hasOwnProperty.call(reward, k)) continue;
      var o = oreByKey(k);
      parts.push('+' + fmt(reward[k]) + ' ' + (o ? o.name : k));
    }
    return parts.join(', ');
  }

  // ---- toasts -----------------------------------------------------------------
  // Queued with a stagger and a low visible cap so simultaneous events
  // (discovery + flavor + gear hint) land as beats, never a log dump.
  var toastQueue = [];
  var toastLastAt = -1e9;
  var toastPump = null;
  function toast(text, kind, color) {
    if (!toastsEl || !text) return;
    if (toastQueue.length >= TOAST_QUEUE_MAX) toastQueue.shift();
    toastQueue.push({ text: text, kind: kind, color: color });
    pumpToasts();
  }
  function showToastNow(q) {
    var t = el('div', 'toast' + (q.kind ? ' toast-' + q.kind : ''), q.text);
    if (q.color) t.style.color = q.color;
    toastsEl.appendChild(t);
    setTimeout(function () {
      if (t.parentNode) t.parentNode.removeChild(t);
      pumpToasts();
    }, TOAST_LIFE_MS);
  }
  function pumpToasts() {
    if (!toastsEl || !toastQueue.length) return;
    var nowMs = Date.now();
    if (toastsEl.children.length < TOAST_VISIBLE && nowMs - toastLastAt >= TOAST_STAGGER_MS) {
      toastLastAt = nowMs;
      showToastNow(toastQueue.shift());
    }
    if (toastQueue.length && !toastPump) {
      var wait = Math.max(80, TOAST_STAGGER_MS - (Date.now() - toastLastAt));
      toastPump = setTimeout(function () {
        toastPump = null;
        pumpToasts();
      }, wait);
    }
  }
  function toastOnce(tag, text, kind) {
    if (hintShown[tag]) return;
    hintShown[tag] = true;
    toast(text, kind || 'flavor');
  }

  // ---- HUD ---------------------------------------------------------------------
  function buildHud() {
    hudEl.innerHTML = '';
    var top = el('div', 'hud-top');

    var depthRow = el('div', 'hud-row');
    depthRow.appendChild(el('span', 'hud-label', 'DEPTH'));
    refs.depth = el('span', 'hud-value', '-');
    depthRow.appendChild(refs.depth);
    top.appendChild(depthRow);

    refs.stratum = el('div', 'hud-stratum', '');
    top.appendChild(refs.stratum);

    var oilRow = el('div', 'hud-row');
    oilRow.appendChild(el('span', 'hud-label', 'OIL'));
    refs.oilBar = el('div', 'bar oil-bar');
    refs.oilFill = el('div', 'bar-fill');
    refs.oilBar.appendChild(refs.oilFill);
    oilRow.appendChild(refs.oilBar);
    top.appendChild(oilRow);

    var cargoRow = el('div', 'hud-row');
    cargoRow.appendChild(el('span', 'hud-label', 'CARGO'));
    refs.cargo = el('span', 'hud-value', '-');
    cargoRow.appendChild(refs.cargo);
    refs.cargoFull = el('span', 'hud-cargo-full hidden', 'FULL');
    cargoRow.appendChild(refs.cargoFull);
    top.appendChild(cargoRow);

    // cargo contents: interactive chips (click drops 1, shift-click drops all;
    // dropped ore rests at your feet and can be walked back over later)
    refs.cargoList = el('div', 'hud-cargo-list');
    refs.cargoList.title = 'click: drop 1 · shift-click: drop all (it stays where it falls)';
    top.appendChild(refs.cargoList);

    refs.heatRow = el('div', 'hud-row hidden');
    refs.heatRow.appendChild(el('span', 'hud-label', 'HEAT'));
    var hb = el('div', 'bar heat-bar');
    refs.heatFill = el('div', 'bar-fill');
    hb.appendChild(refs.heatFill);
    refs.heatRow.appendChild(hb);
    top.appendChild(refs.heatRow);

    refs.podsRow = el('div', 'hud-row hidden');
    refs.podsRow.appendChild(el('span', 'hud-label', 'PODS'));
    refs.pods = el('span', 'hud-value', '-');
    refs.podsRow.appendChild(refs.pods);
    top.appendChild(refs.podsRow);

    hudEl.appendChild(top);

    // combo chip (count, xN.N, 4 music-tier pips)
    refs.combo = el('div', 'hud-combo hidden');
    refs.comboMult = el('div', 'combo-mult', 'x1.0');
    refs.comboCount = el('div', 'combo-count', '');
    refs.comboDrain = el('div', 'combo-drain');
    refs.comboDrainFill = el('div', 'combo-drain-fill');
    refs.comboDrain.appendChild(refs.comboDrainFill);
    refs.comboPips = el('div', 'combo-pips');
    refs.comboPipEls = [];
    for (var i = 0; i < 4; i++) {
      var pip = el('span', '', '●');
      refs.comboPipEls.push(pip);
      refs.comboPips.appendChild(pip);
    }
    refs.combo.appendChild(refs.comboMult);
    refs.combo.appendChild(refs.comboCount);
    refs.combo.appendChild(refs.comboDrain);
    refs.combo.appendChild(refs.comboPips);
    hudEl.appendChild(refs.combo);

    // overdrive-ready indicator
    refs.od = el('div', 'hud-od hidden');
    refs.od.appendChild(el('span', 'od-key', 'F'));
    refs.od.appendChild(el('span', 'od-label', 'OVERDRIVE'));
    hudEl.appendChild(refs.od);

    // objectives mini-list, top right
    refs.obj = el('div', 'hud-obj');
    hudEl.appendChild(refs.obj);

    // XP bar + level, bottom center (VS-style thin bar)
    refs.xpWrap = el('div', 'hud-xp');
    var xb = el('div', 'xp-bar');
    refs.xpFill = el('div', 'xp-fill');
    xb.appendChild(refs.xpFill);
    refs.xpWrap.appendChild(xb);
    refs.xpLevel = el('div', 'xp-level', 'LV -');
    refs.xpWrap.appendChild(refs.xpLevel);
    hudEl.appendChild(refs.xpWrap);

    refs.splash = el('div', 'hud-splash', '');
    hudEl.appendChild(refs.splash);

    refs.ret = el('div', 'hud-return hidden');
    refs.ret.appendChild(el('div', 'hud-label', 'RETURNING'));
    var rb = el('div', 'bar');
    refs.retFill = el('div', 'bar-fill');
    rb.appendChild(refs.retFill);
    refs.ret.appendChild(rb);
    hudEl.appendChild(refs.ret);

    // ability chips: unlocked actives with key + cooldown, bottom right
    refs.abil = el('div', 'hud-abilities');
    hudEl.appendChild(refs.abil);

    refs.hint = el('div', 'hud-hint',
      'a/d move · w/s aim or climb · hold a/d while climbing to mine · space jump · q assay · e ping · f overdrive · t pod · hold r to return');
    hudEl.appendChild(refs.hint);
  }

  // ---- cargo contents chips (interactive: click drops ore at your feet) ------
  function refreshCargoList(st) {
    if (!refs.cargoList) return;
    var sig = '';
    var entries = [];
    if (st && st.cargo && typeof st.cargo.forEach === 'function') {
      st.cargo.forEach(function (qty, oreId) {
        if (qty > 0) { entries.push([oreId, qty]); sig += oreId + ':' + qty + ';'; }
      });
    }
    if (lastVals.cargoSig === sig) return;
    lastVals.cargoSig = sig;
    entries.sort(function (a, b) { return a[0] - b[0]; });
    refs.cargoList.innerHTML = '';
    var ores = (MS.config && MS.config.ores) || [];
    entries.forEach(function (pair) {
      var o = ores[pair[0]];
      if (!o) return;
      var chip = el('button', 'cargo-chip');
      var g = el('span', 'chip-glyph', o.glyph);
      g.style.color = o.color;
      chip.appendChild(g);
      chip.appendChild(el('span', 'chip-qty', fmt(pair[1])));
      chip.title = o.name + ' · click: drop 1 · shift-click: drop all';
      chip.addEventListener('click', function (ev2) {
        var all = !!ev2.shiftKey;
        try {
          if (MS.player && MS.player.dropCargo) MS.player.dropCargo(pair[0], all ? pair[1] : 1);
        } catch (e) { MS.log('error', 'ui', 'dropCargo threw', { oreId: pair[0], err: String(e) }); }
        lastVals.cargoSig = null;
        refreshHud();
      });
      refs.cargoList.appendChild(chip);
    });
  }

  // ---- ability chips (key, name, cooldown fill) --------------------------------
  function refreshAbilities() {
    if (!refs.abil) return;
    var list = [];
    try { if (MS.player && MS.player.abilities) list = MS.player.abilities() || []; }
    catch (e) { list = []; }
    var sig = '';
    for (var i = 0; i < list.length; i++) {
      var a = list[i];
      sig += a.id + ':' + a.name + ':' + (a.ready ? 1 : 0) + ':' + Math.round((a.cd || 0) * 20) + ';';
    }
    if (lastVals.abilSig === sig) return;
    lastVals.abilSig = sig;
    refs.abil.innerHTML = '';
    list.forEach(function (a) {
      var chip = el('div', 'abil-chip' + (a.ready ? ' ready' : '') + (a.id === 'overdrive' && a.ready ? ' pulse' : ''));
      chip.appendChild(el('span', 'abil-key', a.key));
      chip.appendChild(el('span', 'abil-name', a.name));
      if (a.cd > 0) {
        var cdEl = el('div', 'abil-cd');
        cdEl.style.width = ((1 - a.cd) * 100).toFixed(0) + '%';
        chip.appendChild(cdEl);
      }
      refs.abil.appendChild(chip);
    });
  }

  function refreshHud() {
    var st = playerState();
    var cfg = MS.config || {};

    // depth + stratum
    var depthStr = '-';
    var stratStr = '';
    if (st && typeof st.y === 'number' && isFinite(st.y)) {
      var d = Math.max(0, Math.floor(st.y));
      depthStr = fmt(d) + ' m';
      try {
        if (MS.world && typeof MS.world.stratumAt === 'function') {
          var s = MS.world.stratumAt(Math.floor(st.y));
          if (s && s.name) stratStr = s.name.toLowerCase();
        }
      } catch (e) { /* world not ready: leave blank */ }
    }
    if (lastVals.depth !== depthStr) { setText(refs.depth, depthStr); lastVals.depth = depthStr; }
    if (lastVals.strat !== stratStr) { setText(refs.stratum, stratStr); lastVals.strat = stratStr; }

    // oil bar
    var frac = 0, low = false;
    if (st && typeof st.oil === 'number' && typeof st.oilMax === 'number' && st.oilMax > 0) {
      frac = Math.max(0, Math.min(1, st.oil / st.oilMax));
      var lowFrac = (cfg.player && cfg.player.lowOilFrac) || 0.15;
      low = frac > 0 && frac < lowFrac;
    }
    var w = (frac * 100).toFixed(1) + '%';
    if (lastVals.oilW !== w) { refs.oilFill.style.width = w; lastVals.oilW = w; }
    if (lastVals.oilLow !== low) {
      refs.oilBar.classList.toggle('low', low);
      lastVals.oilLow = low;
    }

    // cargo
    var cargoStr = '-';
    var full = false;
    if (st && typeof st.cargoUsed === 'number' && typeof st.cargoMax === 'number') {
      cargoStr = fmt(st.cargoUsed) + ' / ' + fmt(st.cargoMax);
      full = st.cargoUsed >= st.cargoMax && st.cargoMax > 0;
    }
    if (lastVals.cargo !== cargoStr) { setText(refs.cargo, cargoStr); lastVals.cargo = cargoStr; }
    if (lastVals.full !== full) {
      refs.cargoFull.classList.toggle('hidden', !full);
      lastVals.full = full;
    }
    refreshCargoList(st);
    refreshAbilities();

    // heat meter: only visible when > 0; warm -> red as it fills
    var heat = (st && typeof st.heat === 'number' && isFinite(st.heat)) ? Math.max(0, Math.min(1, st.heat)) : 0;
    var heatVisible = heat > 0.005;
    if (lastVals.heatVis !== heatVisible) {
      refs.heatRow.classList.toggle('hidden', !heatVisible);
      lastVals.heatVis = heatVisible;
    }
    if (heatVisible) {
      var hw = (heat * 100).toFixed(1) + '%';
      if (lastVals.heatW !== hw) { refs.heatFill.style.width = hw; lastVals.heatW = hw; }
      var hc = '#c98f4a';
      try {
        if (MS.util && typeof MS.util.mixHex === 'function') hc = MS.util.mixHex('#c98f4a', '#e0453a', heat);
      } catch (e) { /* keep warm fallback */ }
      if (lastVals.heatC !== hc) { refs.heatFill.style.backgroundColor = hc; lastVals.heatC = hc; }
    }

    // pods
    var pods = (st && typeof st.podsLeft === 'number' && isFinite(st.podsLeft)) ? st.podsLeft : 0;
    var podsVisible = pods > 0;
    if (lastVals.podsVis !== podsVisible) {
      refs.podsRow.classList.toggle('hidden', !podsVisible);
      lastVals.podsVis = podsVisible;
    }
    if (podsVisible) {
      var podStr = fmt(pods);
      if (lastVals.pods !== podStr) { setText(refs.pods, podStr); lastVals.pods = podStr; }
    }

    // XP bar + level
    var xfrac = 0, lvStr = 'LV -';
    if (st && typeof st.xp === 'number' && typeof st.xpNext === 'number' && st.xpNext > 0) {
      xfrac = Math.max(0, Math.min(1, st.xp / st.xpNext));
    }
    if (st && typeof st.level === 'number' && isFinite(st.level)) lvStr = 'LV ' + fmt(st.level);
    var xw = (xfrac * 100).toFixed(1) + '%';
    if (lastVals.xpW !== xw) { refs.xpFill.style.width = xw; lastVals.xpW = xw; }
    if (lastVals.lv !== lvStr) { setText(refs.xpLevel, lvStr); lastVals.lv = lvStr; }

    // combo chip
    var c = st && st.combo;
    var active = !!(c && typeof c.count === 'number' && c.count >= 2);
    if (active) {
      var multStr = fmtMult(c.mult);
      if (lastVals.comboMult !== multStr) { setText(refs.comboMult, multStr); lastVals.comboMult = multStr; }
      var cntStr = fmt(c.count) + ' CHAIN';
      if (lastVals.comboCnt !== cntStr) { setText(refs.comboCount, cntStr); lastVals.comboCnt = cntStr; }
      var od = oreDef(comboOreId);
      var color = (od && od.color) || 'var(--warm)';
      if (lastVals.comboColor !== color) {
        refs.comboMult.style.color = color;
        refs.comboDrainFill.style.background = color;
        lastVals.comboColor = color;
      }
      var tier = (typeof c.tier === 'number' && isFinite(c.tier)) ? c.tier : 0;
      if (lastVals.comboTier !== tier) {
        for (var i = 0; i < refs.comboPipEls.length; i++) {
          refs.comboPipEls[i].className = (i < tier) ? 'on' : '';
        }
        lastVals.comboTier = tier;
      }
      var win = (cfg.combo && cfg.combo.window) || 4;
      var tfrac = 0;
      if (typeof c.timer === 'number' && isFinite(c.timer)) {
        tfrac = Math.max(0, Math.min(1, c.timer / win));
      }
      refs.comboDrainFill.style.width = (tfrac * 100).toFixed(1) + '%';
    }
    if (lastVals.comboActive !== active) {
      refs.combo.classList.toggle('hidden', !active);
      lastVals.comboActive = active;
    }

    // overdrive-ready
    var odReady = !!(st && st.overdrive);
    if (lastVals.od !== odReady) {
      refs.od.classList.toggle('hidden', !odReady);
      lastVals.od = odReady;
    }

    refreshObjectivesHud();
  }

  function refreshObjectivesHud() {
    var list = objectivesSafe();
    var sig = '';
    var lines = [];
    for (var i = 0; i < list.length && lines.length < OBJ_HUD_LINES; i++) {
      var o = list[i];
      if (!o || !o.text) continue;
      var done = !!o.done;
      var prog = done ? '✓'
        : (typeof o.progress === 'number' && typeof o.target === 'number')
          ? fmt(Math.min(o.progress, o.target)) + '/' + fmt(o.target) : '';
      lines.push({ text: o.text, prog: prog, done: done });
      sig += o.text + '|' + prog + '|' + done + ';';
    }
    if (lastVals.objSig === sig) return;
    lastVals.objSig = sig;
    refs.obj.innerHTML = '';
    lines.forEach(function (l) {
      var row = el('div', 'obj-line' + (l.done ? ' done' : ''), l.text);
      if (l.prog) row.appendChild(el('span', 'obj-prog', l.prog));
      refs.obj.appendChild(row);
    });
  }

  // main.js maintains MS.game.returnHold (0..1); read it for the hold-R bar.
  function updateReturnBar() {
    var frac = (MS.game && typeof MS.game.returnHold === 'number' && isFinite(MS.game.returnHold))
      ? MS.game.returnHold : 0;
    var held = frac > 0 && panel === 'run';
    if (held) {
      refs.retFill.style.width = (Math.min(1, frac) * 100).toFixed(1) + '%';
    }
    if (lastVals.retShown !== held) {
      refs.ret.classList.toggle('hidden', !held);
      lastVals.retShown = held;
    }
  }

  function splash(text) {
    if (!refs.splash) return;
    refs.splash.textContent = text;
    refs.splash.classList.add('show');
    clearTimeout(splashTimeout);
    splashTimeout = setTimeout(function () {
      if (refs.splash) refs.splash.classList.remove('show');
    }, 2800);
  }

  // ---- level-up picker ---------------------------------------------------------
  function buildPicker(data) {
    clearOverlay();
    pickerBusy = false;
    data = data || {};
    var choices = Array.isArray(data.choices) ? data.choices : [];
    var p = el('div', 'panel levelup-panel');
    var isCache = !!data.cache;
    p.appendChild(el('h2', 'panel-title',
      isCache ? 'SUPPLY CACHE' : 'LEVEL ' + fmt(data.level)));
    p.appendChild(el('div', 'levelup-sub', isCache ? 'take one' : 'choose one'));

    var row = el('div', 'card-row');
    var st = playerState();
    choices.forEach(function (key, i) {
      var card = findCard(key);
      var evo = card ? null : findEvolution(key);
      var def = card || evo;
      var tile = el('div', 'cardtile' + (evo ? ' evolution' : ''));
      tile.appendChild(el('span', 'card-key', String(i + 1)));
      if (evo) tile.appendChild(el('span', 'evo-tag', 'EVOLUTION'));
      tile.appendChild(el('div', 'card-glyph', def ? def.glyph : '?'));
      tile.appendChild(el('div', 'card-name', def ? def.name : key));
      tile.appendChild(el('div', 'card-desc', def ? def.desc : ''));
      if (card && typeof card.stacks === 'number' && card.stacks > 1) {
        var have = (st && st.cards && typeof st.cards[key] === 'number') ? st.cards[key] : 0;
        var stacksEl = el('div', 'card-stacks');
        stacksEl.appendChild(el('span', 'next', roman(Math.min(have + 1, card.stacks))));
        stacksEl.appendChild(el('span', '', ' / ' + roman(card.stacks)));
        tile.appendChild(stacksEl);
      } else if (card) {
        tile.appendChild(el('div', 'card-stacks',
          (st && st.cards && st.cards[key]) ? roman(card.stacks || 1) : 'NEW'));
      }
      tile.addEventListener('click', function () {
        if (pickerBusy) return;
        pickerBusy = true;
        try {
          if (MS.player && typeof MS.player.chooseCard === 'function') {
            MS.player.chooseCard(key);
            MS.log('info', 'ui', 'card clicked', { key: key, evolution: !!evo });
          } else {
            pickerBusy = false;
            MS.log('warn', 'ui', 'MS.player.chooseCard unavailable');
          }
        } catch (e) {
          pickerBusy = false;
          MS.log('error', 'ui', 'chooseCard threw', { key: key, err: String(e) });
        }
      });
      row.appendChild(tile);
    });
    p.appendChild(row);
    overlayEl.appendChild(p);
  }

  // ---- camp panel ----------------------------------------------------------------
  function buildCamp() {
    clearOverlay();
    var p = el('div', 'panel camp-panel');

    var head = el('div', 'panel-head');
    head.appendChild(el('h2', 'panel-title', 'CAMP'));
    campRefs.stats = el('div', 'camp-stats');
    head.appendChild(campRefs.stats);
    campRefs.mats = el('div', 'panel-mats');
    head.appendChild(campRefs.mats);
    p.appendChild(head);

    campRefs.tabs = el('nav', 'tabs');
    var tabs = [
      ['build', 'BUILD'],
      ['gear', 'GEAR'],
      ['descend', 'DESCEND'],
      ['museum', 'MUSEUM'],
      ['trade', 'TRADE'],
      ['objectives', 'OBJECTIVES'],
      ['options', 'OPTIONS'],
    ];
    var tradeVisible = buildingLevel('trade') > 0;
    var museumVisible = buildingLevel('museum') > 0;
    if (!tradeVisible && campTab === 'trade') campTab = 'build';
    if (!museumVisible && campTab === 'museum') campTab = 'build';
    tabs.forEach(function (t) {
      if (t[0] === 'trade' && !tradeVisible) return;
      if (t[0] === 'museum' && !museumVisible) return;
      var b = el('button', 'tab' + (campTab === t[0] ? ' active' : ''), t[1]);
      b.dataset.tab = t[0];
      b.addEventListener('click', function () {
        campTab = t[0];
        renderCampTabs();
        renderCampBody();
        MS.log('debug', 'ui', 'camp tab', { tab: campTab });
      });
      campRefs.tabs.appendChild(b);
    });
    p.appendChild(campRefs.tabs);

    campRefs.body = el('div', 'tab-body');
    p.appendChild(campRefs.body);

    overlayEl.appendChild(p);
    renderCampHeader();
    renderCampBody();
  }

  function renderCampTabs() {
    if (!campRefs.tabs) return;
    var kids = campRefs.tabs.children;
    for (var i = 0; i < kids.length; i++) {
      kids[i].classList.toggle('active', kids[i].dataset.tab === campTab);
    }
  }

  function renderCampHeader() {
    if (!campRefs.stats || !campRefs.mats) return;
    var rec = recordsSafe();
    campRefs.stats.innerHTML = '';
    function stat(label, val) {
      var c = el('span', 'camp-stat');
      c.appendChild(el('span', 'hud-label', label + ' '));
      c.appendChild(el('span', 'camp-stat-val', val));
      campRefs.stats.appendChild(c);
    }
    stat('DEPTH RECORD', fmt(rec.depthRecord) + ' m');
    stat('RUNS', fmt(rec.totalRuns));
    stat('BEST LEVEL', fmt(rec.bestLevel));

    // banked materials: wrapping row of glyph+qty chips
    campRefs.mats.innerHTML = '';
    var mats = MS.base && MS.base.materials;
    var entries = [];
    if (mats && typeof mats.forEach === 'function') {
      mats.forEach(function (qty, key) {
        if (typeof qty === 'number' && qty > 0) entries.push([key, qty]);
      });
    }
    if (entries.length === 0) {
      campRefs.mats.appendChild(el('span', 'empty', 'the store is empty'));
      return;
    }
    entries.sort(function (a, b) {
      var oa = oreByKey(a[0]), ob = oreByKey(b[0]);
      return (oa ? oa.id : 999) - (ob ? ob.id : 999);
    });
    var row = el('span', 'chips');
    entries.forEach(function (pair) { row.appendChild(matChip(pair[0], pair[1], 'plain')); });
    campRefs.mats.appendChild(row);
  }

  function renderCampBody() {
    if (!campRefs.body) return;
    campRefs.body.innerHTML = '';
    switch (campTab) {
      case 'build': renderBuild(campRefs.body); break;
      case 'gear': renderGear(campRefs.body); break;
      case 'descend': renderDescend(campRefs.body); break;
      case 'museum': renderMuseum(campRefs.body); break;
      case 'trade': renderTrade(campRefs.body); break;
      case 'objectives': renderObjectives(campRefs.body); break;
      case 'options': renderOptions(campRefs.body); break;
      default: renderDescend(campRefs.body);
    }
  }

  function rebuildCampIfOpen() {
    if (panel !== 'camp') return;
    renderCampHeader();
    renderCampBody();
  }

  // ---- BUILD tab ----
  function renderBuild(body) {
    var buildings = (MS.config && MS.config.buildings) || [];
    body.appendChild(el('div', 'tab-note', 'The settlement grows from what you carry home.'));
    buildings.forEach(function (bd) {
      var lv = buildingLevel(bd.key);
      var maxed = lv >= bd.max;
      var cost = (!maxed && Array.isArray(bd.cost)) ? bd.cost[lv] : null;

      var row = el('div', 'list-row' + (highlightBuilding === bd.key ? ' highlight' : ''));
      row.dataset.building = bd.key;
      var main = el('div', 'row-main');
      var nameLine = el('div', 'row-name', bd.name);
      var pips = el('span', 'pips');
      for (var i = 0; i < bd.max; i++) {
        pips.appendChild(el('span', i < lv ? 'on' : '', i < lv ? '●' : '○'));
      }
      nameLine.appendChild(pips);
      main.appendChild(nameLine);
      main.appendChild(el('div', 'row-desc', bd.desc || ''));
      if (cost) {
        var costLine = el('div', 'row-cost');
        costLine.appendChild(chipsRow(cost, 'cost'));
        main.appendChild(costLine);
      }
      row.appendChild(main);

      if (maxed) {
        row.appendChild(el('div', 'price max', 'MAX'));
      } else {
        var b = el('button', 'buy-btn', lv === 0 ? 'BUILD' : 'UPGRADE');
        b.disabled = !canAffordSafe(cost);
        b.addEventListener('click', function () {
          var ok = false;
          try {
            ok = !!(MS.base && typeof MS.base.build === 'function' && MS.base.build(bd.key));
          } catch (e) {
            MS.log('error', 'ui', 'base.build threw', { key: bd.key, err: String(e) });
          }
          if (!ok) toast('Not enough materials.', 'warn');
          // success: the 'build' event rebuilds the panel and toasts
        });
        row.appendChild(b);
      }
      body.appendChild(row);
    });
  }

  // ---- GEAR tab ----
  function renderGear(body) {
    var gear = (MS.config && MS.config.gear) || [];
    var labLv = buildingLevel('suitlab');
    body.appendChild(el('div', 'tab-note', 'Keys for the locked places. Crafted once, kept forever.'));
    gear.forEach(function (g) {
      var owned = ownsGear(g.key);
      var row = el('div', 'list-row');
      var main = el('div', 'row-main');
      main.appendChild(el('div', 'row-name', g.name));
      main.appendChild(el('div', 'row-desc', g.desc || ''));

      var reqs = [];
      if (!owned) {
        if (labLv < g.labLevel) reqs.push('Suit Lab ' + g.labLevel);
        if (g.needs && !ownsGear(g.needs)) {
          var need = findGear(g.needs);
          reqs.push(need ? need.name : g.needs);
        }
        if (reqs.length) main.appendChild(el('div', 'row-req', 'requires ' + reqs.join(' · ')));
        var costLine = el('div', 'row-cost');
        costLine.appendChild(chipsRow(g.cost || {}, 'cost'));
        main.appendChild(costLine);
      }
      row.appendChild(main);

      if (owned) {
        row.appendChild(el('div', 'price max', 'OWNED'));
      } else {
        var b = el('button', 'buy-btn', 'CRAFT');
        b.disabled = reqs.length > 0 || !canAffordSafe(g.cost);
        b.addEventListener('click', function () {
          var ok = false;
          try {
            ok = !!(MS.base && typeof MS.base.craftGear === 'function' && MS.base.craftGear(g.key));
          } catch (e) {
            MS.log('error', 'ui', 'base.craftGear threw', { key: g.key, err: String(e) });
          }
          if (!ok) toast('Not enough materials.', 'warn');
          // success: the 'gearCrafted' event rebuilds the panel and toasts
        });
        row.appendChild(b);
      }
      body.appendChild(row);
    });
  }

  // ---- DESCEND tab ----
  function renderDescend(body) {
    body.appendChild(el('div', 'tab-note', 'Choose where the rope begins.'));
    var kit = kitSafe();
    var depths = (kit && Array.isArray(kit.startDepths) && kit.startDepths.length)
      ? kit.startDepths.slice() : [0];
    // dedupe + sort ascending
    var seen = {};
    depths = depths.filter(function (d) {
      if (typeof d !== 'number' || !isFinite(d) || d < 0 || seen[d]) return false;
      seen[d] = true;
      return true;
    }).sort(function (a, b) { return a - b; });
    if (!depths.length) depths = [0];
    var deepest = depths[depths.length - 1];

    // suit rating: starting past it means the heat recall comes fast
    var rated = 600;
    try {
      var hc = MS.config.heat;
      var tier = Math.max(0, Math.min(Math.floor((kit && kit.heatTier) || 0), hc.ratedDepth.length - 1));
      rated = hc.ratedDepth[tier];
    } catch (e) { /* default rating */ }

    depths.forEach(function (depth) {
      var isDeepest = depth === deepest && depth > 0;
      var tooHot = depth > rated;
      var row = el('div', 'list-row' + (isDeepest && !tooHot ? ' best' : ''));
      var main = el('div', 'row-main');
      var nameLine = el('div', 'row-name', depth === 0 ? 'The Camp Shaft' : 'Elevator Berth');
      if (isDeepest && !tooHot) nameLine.appendChild(el('span', 'best-tag', 'DEEPEST'));
      main.appendChild(nameLine);
      main.appendChild(el('div', 'row-desc', fmt(depth) + ' m'));
      if (tooHot) {
        main.appendChild(el('div', 'row-desc heat-warn-line',
          'past your suit’s rating (' + fmt(rated) + ' m) - the heat will drive you up fast'));
      }
      row.appendChild(main);
      var b = el('button', 'buy-btn', 'DESCEND');
      b.addEventListener('click', function () {
        if (MS.game && typeof MS.game.depart === 'function') {
          MS.log('info', 'ui', 'depart requested', { depth: depth });
          try { MS.game.depart(depth); } catch (e) {
            MS.log('error', 'ui', 'game.depart threw', { depth: depth, err: String(e) });
          }
        } else {
          MS.log('warn', 'ui', 'MS.game.depart unavailable');
        }
      });
      row.appendChild(b);
      body.appendChild(row);
    });

    // Provisions: one-run buffs bought with surplus commons (a material sink).
    var provs = (MS.config && MS.config.provisions) || [];
    var avail = provs.filter(function (p) { return buildingLevel(p.building) > 0; });
    if (avail.length) {
      body.appendChild(el('div', 'tab-note', 'Provisions: packed for the next run only.'));
      avail.forEach(function (p) {
        var owned = !!(MS.base && MS.base.provisions && MS.base.provisions[p.key]);
        var row = el('div', 'list-row' + (owned ? ' best' : ''));
        var main = el('div', 'row-main');
        main.appendChild(el('div', 'row-name', p.name));
        main.appendChild(el('div', 'row-desc', p.desc));
        if (!owned) {
          var costLine = el('div', 'row-cost');
          costLine.appendChild(chipsRow(p.cost, 'cost'));
          main.appendChild(costLine);
        }
        row.appendChild(main);
        if (owned) {
          row.appendChild(el('div', 'price max', 'PACKED'));
        } else {
          var pb = el('button', 'buy-btn', 'PACK');
          pb.disabled = !canAffordSafe(p.cost);
          pb.addEventListener('click', function () {
            var ok = false;
            try { ok = !!(MS.base && MS.base.buyProvision && MS.base.buyProvision(p.key)); }
            catch (e) { MS.log('error', 'ui', 'buyProvision threw', { key: p.key, err: String(e) }); }
            if (!ok) toast('Not enough materials.', 'warn');
          });
          row.appendChild(pb);
        }
        body.appendChild(row);
      });
    }
  }

  // ---- MUSEUM tab ----
  function renderMuseum(body) {
    var ores = (MS.config && MS.config.ores) || [];
    var grid = el('div', 'codex-grid');
    for (var id = 1; id < ores.length; id++) {
      var o = ores[id];
      if (!o) continue;
      var entry = codexEntry(id);
      var known = !!(entry && entry.count > 0);
      var cell = el('div', 'codex-cell' + (known ? '' : ' unknown'));
      if (known) {
        var g = el('div', 'codex-glyph', o.glyph);
        g.style.color = o.color;
        cell.appendChild(g);
        cell.appendChild(el('div', 'codex-name', o.name));
        cell.appendChild(el('div', 'codex-sub', fmt(entry.count) + ' mined'));
        var m = comboAsMult(entry.bestCombo);
        cell.appendChild(el('div', 'codex-sub', (m && m > 1) ? 'best ' + fmtMult(m) : 'best -'));
      } else {
        cell.appendChild(el('div', 'codex-glyph', '?'));
        cell.appendChild(el('div', 'codex-name', 'unknown'));
        cell.appendChild(el('div', 'codex-sub', ' '));
        cell.appendChild(el('div', 'codex-sub', ' '));
      }
      grid.appendChild(cell);
    }
    body.appendChild(grid);

    // stratum set bonuses
    var strata = (MS.config && MS.config.strata) || [];
    var bonusPct = Math.round(((MS.config && MS.config.museumSetBonus) || 0.04) * 100);
    var wrap = el('div', 'set-rows');
    wrap.appendChild(el('div', 'tab-note', 'Complete a stratum\'s set to earn +' + bonusPct + '% XP, forever.'));
    if (buildingLevel('museum') <= 0) {
      wrap.appendChild(el('div', 'tab-note', 'The bonuses hang in the Museum: build it to put them into effect.'));
    }
    strata.forEach(function (s) {
      if (!s || !Array.isArray(s.oreIds) || !s.oreIds.length) return;
      var found = 0;
      s.oreIds.forEach(function (oid) {
        var e2 = codexEntry(oid);
        if (e2 && e2.count > 0) found++;
      });
      var complete = found >= s.oreIds.length;
      var row = el('div', 'set-row' + (complete ? ' complete' : ''));
      row.appendChild(el('span', 'set-name', s.name));
      row.appendChild(el('span', 'set-state',
        complete ? '+' + bonusPct + '% XP' : found + ' / ' + s.oreIds.length));
      wrap.appendChild(row);
    });
    body.appendChild(wrap);

    // Ancient Relics: count + the permanent boons they have granted
    var relics = (MS.base && MS.base.relics) || { count: 0 };
    var rwrap = el('div', 'set-rows');
    rwrap.appendChild(el('div', 'tab-note', relics.count > 0
      ? fmt(relics.count) + (relics.count === 1 ? ' Ancient Relic rests here.' : ' Ancient Relics rest here.')
      : 'Ancient Relics are buried deep - a bright glint in the rock. Each grants a boon, forever.'));
    if (relics.count > 0 && MS.base && MS.base.relicBonuses && MS.base.kit) {
      var rb = null;
      try { rb = MS.base.relicBonuses(MS.base.kit().relicAmp || 0); } catch (e) { rb = null; }
      if (rb) {
        var parts = [];
        if (rb.digMul) parts.push('+' + Math.round(rb.digMul * 100) + '% dig');
        if (rb.xpMul) parts.push('+' + Math.round(rb.xpMul * 100) + '% XP');
        if (rb.speedMul) parts.push('+' + Math.round(rb.speedMul * 100) + '% speed');
        if (rb.oilAdd) parts.push('+' + fmt(rb.oilAdd) + 's oil');
        if (rb.cargoAdd) parts.push('+' + fmt(rb.cargoAdd) + ' cargo');
        if (rb.lightAdd) parts.push('+' + (Math.round(rb.lightAdd * 10) / 10) + ' light');
        if (parts.length) {
          var row2 = el('div', 'set-row complete');
          row2.appendChild(el('span', 'set-name', 'Relic boons' + (buildingLevel('shrine') > 0 ? ' (Shrine-blessed)' : '')));
          row2.appendChild(el('span', 'set-state', parts.join(' · ')));
          rwrap.appendChild(row2);
        }
      }
    }
    body.appendChild(rwrap);
  }

  // ---- TRADE tab ----
  function renderTrade(body) {
    var kit = kitSafe();
    var rate = (kit && typeof kit.tradeRate === 'number' && kit.tradeRate > 0) ? kit.tradeRate : 5;
    body.appendChild(el('div', 'tab-note',
      'The post converts ' + fmt(rate) + ' of one mineral into 1 of the same or an adjacent tier.'));

    var ores = (MS.config && MS.config.ores) || [];
    var fromList = [];
    for (var i = 1; i < ores.length; i++) {
      if (ores[i] && banked(ores[i].key) > 0) fromList.push(ores[i]);
    }
    if (tradeSel.from && !fromList.some(function (o) { return o.key === tradeSel.from; })) {
      tradeSel.from = null;
      tradeSel.to = null;
    }

    var cols = el('div', 'trade-cols');
    var fromCol = el('div', 'trade-col');
    fromCol.appendChild(el('div', 'trade-col-title', 'GIVE'));
    var fromPick = el('div', 'ore-pick');
    if (!fromList.length) {
      fromCol.appendChild(el('div', 'row-desc', 'Nothing banked to trade.'));
    }
    fromList.forEach(function (o) {
      var b = el('button', 'ore-btn' + (tradeSel.from === o.key ? ' sel' : ''));
      var g = el('span', 'chip-glyph', o.glyph);
      g.style.color = o.color;
      b.appendChild(g);
      b.appendChild(document.createTextNode(o.name + ' · ' + fmt(banked(o.key))));
      b.addEventListener('click', function () {
        tradeSel.from = o.key;
        tradeSel.to = null;
        renderCampBody();
      });
      fromPick.appendChild(b);
    });
    fromCol.appendChild(fromPick);
    cols.appendChild(fromCol);

    var toCol = el('div', 'trade-col');
    toCol.appendChild(el('div', 'trade-col-title', 'RECEIVE'));
    var toPick = el('div', 'ore-pick');
    var fromOre = tradeSel.from ? oreByKey(tradeSel.from) : null;
    if (!fromOre) {
      toCol.appendChild(el('div', 'row-desc', 'Choose a mineral to give.'));
    } else {
      var toList = [];
      for (var j = 1; j < ores.length; j++) {
        var o2 = ores[j];
        if (!o2 || o2.key === fromOre.key) continue;
        if (o2.tradeable === false) continue; // chase ores are found, never minted
        if (Math.abs((o2.tier || 0) - (fromOre.tier || 0)) > 1) continue; // same or adjacent tier
        var e2 = codexEntry(o2.id);
        if ((e2 && e2.count > 0) || banked(o2.key) > 0) toList.push(o2);
      }
      if (tradeSel.to && !toList.some(function (o) { return o.key === tradeSel.to; })) tradeSel.to = null;
      if (!toList.length) {
        toCol.appendChild(el('div', 'row-desc', 'No known minerals within a tier of that.'));
      }
      toList.forEach(function (o) {
        var b = el('button', 'ore-btn' + (tradeSel.to === o.key ? ' sel' : ''));
        var g = el('span', 'chip-glyph', o.glyph);
        g.style.color = o.color;
        b.appendChild(g);
        b.appendChild(document.createTextNode(o.name));
        b.addEventListener('click', function () {
          tradeSel.to = o.key;
          renderCampBody();
        });
        toPick.appendChild(b);
      });
    }
    toCol.appendChild(toPick);
    cols.appendChild(toCol);
    body.appendChild(cols);

    var fromName = fromOre ? fromOre.name : '?';
    var toOre = tradeSel.to ? oreByKey(tradeSel.to) : null;
    body.appendChild(el('div', 'trade-rate',
      fmt(rate) + ' ' + fromName + '  →  1 ' + (toOre ? toOre.name : '?')));

    var b = el('button', 'buy-btn wide', 'TRADE');
    b.disabled = !(tradeSel.from && tradeSel.to && banked(tradeSel.from) >= rate);
    b.addEventListener('click', function () {
      var ok = false;
      try {
        ok = !!(MS.base && typeof MS.base.trade === 'function' && MS.base.trade(tradeSel.from, tradeSel.to));
      } catch (e) {
        MS.log('error', 'ui', 'base.trade threw', { from: tradeSel.from, to: tradeSel.to, err: String(e) });
      }
      if (!ok) toast('The post refuses that trade.', 'warn');
      // success: the 'trade' event rebuilds the panel and toasts
    });
    body.appendChild(b);
  }

  // ---- OBJECTIVES tab ----
  function renderObjectives(body) {
    var list = objectivesSafe();
    if (!list.length) {
      var surv = buildingLevel('surveyor');
      body.appendChild(el('div', 'tab-note', surv > 0
        ? 'No contracts posted. New ones arrive between runs.'
        : "Build the Surveyor's Office to receive contracts."));
      return;
    }
    body.appendChild(el('div', 'tab-note', 'The Surveyor pays in materials, on completion.'));
    list.forEach(function (o) {
      if (!o) return;
      var row = el('div', 'list-row');
      var main = el('div', 'row-main');
      main.appendChild(el('div', 'row-name', o.text || '-'));
      if (o.reward) {
        var rw = el('div', 'row-reward');
        rw.appendChild(el('span', 'reward-label', 'PAYS'));
        rw.appendChild(chipsRow(o.reward, 'plain'));
        main.appendChild(rw);
      }
      row.appendChild(main);
      var progStr = o.done ? '✓ DONE'
        : (typeof o.progress === 'number' && typeof o.target === 'number')
          ? fmt(Math.min(o.progress, o.target)) + ' / ' + fmt(o.target) : '-';
      row.appendChild(el('div', 'price' + (o.done ? ' max' : ''), progStr));
      body.appendChild(row);
    });
  }

  // ---- OPTIONS tab ----
  function renderOptions(body) {
    // volume
    var volRow = el('div', 'list-row');
    var volMain = el('div', 'row-main');
    volMain.appendChild(el('div', 'row-name', 'Volume'));
    volRow.appendChild(volMain);
    var vol = 0.7;
    if (MS.save && MS.save.settings && typeof MS.save.settings.volume === 'number') {
      vol = MS.save.settings.volume;
    }
    var volVal = el('span', 'price', Math.round(vol * 100) + '');
    var slider = el('input', 'vol-slider');
    slider.type = 'range';
    slider.min = '0';
    slider.max = '100';
    slider.step = '1';
    slider.value = String(Math.round(vol * 100));
    slider.addEventListener('input', function () {
      var v = Number(slider.value) / 100;
      volVal.textContent = slider.value;
      // Route through MS.game (the mute owner) so the slider can never
      // silently un-mute; it stores settings.volume itself.
      try {
        if (MS.game && typeof MS.game.setVolume === 'function') MS.game.setVolume(v);
        else if (MS.audio && typeof MS.audio.setVolume === 'function') MS.audio.setVolume(v);
      } catch (e) { MS.log('error', 'ui', 'setVolume threw', { err: String(e) }); }
      if (MS.save && MS.save.settings) MS.save.settings.volume = v;
    });
    slider.addEventListener('change', function () {
      try {
        if (MS.save && typeof MS.save.store === 'function') MS.save.store();
      } catch (e) { MS.log('error', 'ui', 'save.store threw', { err: String(e) }); }
      MS.log('info', 'ui', 'volume set', { volume: Number(slider.value) / 100 });
    });
    volRow.appendChild(slider);
    volRow.appendChild(volVal);
    body.appendChild(volRow);

    // export log
    var expRow = el('div', 'list-row');
    var expMain = el('div', 'row-main');
    expMain.appendChild(el('div', 'row-name', 'Export Log'));
    expMain.appendChild(el('div', 'row-desc', 'Download the diagnostic log as a text file.'));
    expRow.appendChild(expMain);
    var expBtn = el('button', 'buy-btn', 'EXPORT');
    expBtn.addEventListener('click', function () {
      try {
        var text = (MS.log && typeof MS.log.export === 'function') ? MS.log.export() : '';
        var blob = new Blob([text], { type: 'text/plain' });
        var url = URL.createObjectURL(blob);
        var a = document.createElement('a');
        a.href = url;
        a.download = 'hollow-mountain-log.txt';
        document.body.appendChild(a);
        a.click();
        a.parentNode.removeChild(a);
        setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
        MS.log('info', 'ui', 'log exported');
      } catch (e) {
        MS.log('error', 'ui', 'log export failed', { err: String(e) });
        toast('Export failed.', 'warn');
      }
    });
    expRow.appendChild(expBtn);
    body.appendChild(expRow);

    // reset save (typed confirm)
    var rstRow = el('div', 'list-row');
    var rstMain = el('div', 'row-main');
    rstMain.appendChild(el('div', 'row-name', 'Reset Save'));
    rstMain.appendChild(el('div', 'row-desc',
      'Erases the settlement, the codex, and every record. Type RESET to confirm.'));
    rstRow.appendChild(rstMain);
    var rstInput = el('input', 'text-input');
    rstInput.type = 'text';
    rstInput.placeholder = 'RESET';
    rstInput.setAttribute('maxlength', '8');
    var rstBtn = el('button', 'buy-btn danger', 'ERASE');
    rstBtn.disabled = true;
    rstInput.addEventListener('input', function () {
      rstBtn.disabled = rstInput.value !== 'RESET';
    });
    rstBtn.addEventListener('click', function () {
      if (rstInput.value !== 'RESET') return;
      MS.log('warn', 'ui', 'save reset confirmed');
      try {
        // save.reset() clears saveKey AND logKey, then reloads. No flush here:
        // a flush after reset would resurrect the just-deleted log.
        if (MS.save && typeof MS.save.reset === 'function') MS.save.reset();
      } catch (e) {
        MS.log('error', 'ui', 'save reset failed', { err: String(e) });
        toast('Reset failed.', 'warn');
      }
    });
    rstRow.appendChild(rstInput);
    rstRow.appendChild(rstBtn);
    body.appendChild(rstRow);
  }

  // ---- title / pause ---------------------------------------------------------
  function buildTitle() {
    clearOverlay();
    var t = el('div', 'title-screen');
    t.appendChild(el('h1', 'title-name', 'HOLLOW MOUNTAIN'));
    t.appendChild(el('div', 'title-sub', 'a quiet place, straight down'));
    t.appendChild(el('div', 'title-press', 'press any key'));
    overlayEl.appendChild(t);
  }

  function buildPause() {
    clearOverlay();
    var p = el('div', 'panel pause-panel');
    p.appendChild(el('h2', 'panel-title', 'PAUSED'));
    p.appendChild(el('div', 'pause-sub', 'the mountain waits'));
    var b = el('button', 'buy-btn', 'RESUME');
    b.addEventListener('click', function () {
      try {
        document.dispatchEvent(new KeyboardEvent('keydown',
          { key: 'Escape', code: 'Escape', bubbles: true, cancelable: true }));
      } catch (e) { MS.log('warn', 'ui', 'resume dispatch failed', { err: String(e) }); }
    });
    p.appendChild(b);
    overlayEl.appendChild(p);
  }

  // ---- run summary -------------------------------------------------------------
  function reasonLine(reason) {
    if (reason === 'oil') return 'The lamp went out.';
    if (reason === 'heat') return 'The heat drove you up.';
    return 'You climbed home.';
  }

  function sparkline(samples) {
    if (!Array.isArray(samples) || samples.length < 2) return null;
    var pts = [];
    var maxY = 1, maxT = 0;
    for (var i = 0; i < samples.length; i++) {
      var s = samples[i];
      if (!s || typeof s.t !== 'number' || typeof s.y !== 'number') continue;
      if (!isFinite(s.t) || !isFinite(s.y)) continue;
      var y = Math.max(0, s.y);
      pts.push({ t: s.t, y: y });
      if (y > maxY) maxY = y;
      if (s.t > maxT) maxT = s.t;
    }
    if (pts.length < 2 || maxT <= 0) return null;
    var cols = new Array(SPARK_COLS).fill(-1);
    pts.forEach(function (p) {
      var c = Math.min(SPARK_COLS - 1, Math.max(0, Math.floor((p.t / maxT) * (SPARK_COLS - 1))));
      if (p.y > cols[c]) cols[c] = p.y;
    });
    var out = '';
    var carry = 0;
    for (var c = 0; c < SPARK_COLS; c++) {
      if (cols[c] >= 0) carry = cols[c];
      var norm = carry / maxY;
      var idx = (carry <= 0) ? 0 : Math.max(1, Math.round(norm * (SPARK_CHARS.length - 1)));
      out += SPARK_CHARS[idx];
    }
    return out;
  }

  function buildSummary() {
    clearOverlay();
    var data = pendingSummary || {};
    var p = el('div', 'panel summary-panel');
    p.appendChild(el('h2', 'panel-title', 'RUN SUMMARY'));
    p.appendChild(el('div', 'summary-reason', reasonLine(data.reason)));

    // haul: materials, sorted by ore id
    var rows = el('div', 'summary-haul');
    var entries = [];
    var haul = data.haul;
    if (haul && typeof haul === 'object') {
      for (var k in haul) {
        if (!Object.prototype.hasOwnProperty.call(haul, k)) continue;
        var qty = haul[k];
        if (typeof qty === 'number' && qty > 0) entries.push([k, qty]);
      }
    }
    entries.sort(function (a, b) {
      var oa = oreByKey(a[0]), ob = oreByKey(b[0]);
      return (oa ? oa.id : 999) - (ob ? ob.id : 999);
    });
    if (entries.length === 0) {
      rows.appendChild(el('div', 'summary-empty', 'Nothing in the hold.'));
    } else {
      entries.forEach(function (pair) {
        var o = oreByKey(pair[0]);
        var row = el('div', 'summary-row');
        var g = el('span', 'summary-glyph', o ? o.glyph : '?');
        if (o) g.style.color = o.color;
        row.appendChild(g);
        row.appendChild(el('span', 'summary-name', o ? o.name : pair[0]));
        row.appendChild(el('span', 'summary-qty', 'x ' + fmt(pair[1])));
        rows.appendChild(row);
      });
    }
    p.appendChild(rows);

    // stats: depth vs record, level, best combo, contracts
    var rec = recordsSafe();
    var depth = (typeof data.depth === 'number' && isFinite(data.depth)) ? data.depth : 0;
    var record = (typeof rec.depthRecord === 'number' && isFinite(rec.depthRecord)) ? rec.depthRecord : 0;
    var newRecord = depth > 0 && depth >= record;
    var stats = el('div', 'summary-stats');
    function stat(label, val, cls) {
      var s = el('div', 'summary-stat');
      s.appendChild(el('div', 'hud-label', label));
      s.appendChild(el('div', 'summary-stat-val' + (cls ? ' ' + cls : ''), val));
      stats.appendChild(s);
    }
    stat('DEPTH', fmt(depth) + ' m', newRecord ? 'record' : '');
    stat('RECORD', fmt(record) + ' m');
    stat('LEVEL', fmt(data.level));
    stat('BEST COMBO', bestComboMult > 1 ? fmtMult(bestComboMult) : '-');
    p.appendChild(stats);
    if (newRecord) p.appendChild(el('div', 'summary-note', 'deeper than anyone has ever been'));

    // depth-over-time sparkline
    var spark = sparkline(data.stats && data.stats.depthSamples);
    if (spark) {
      p.appendChild(el('div', 'summary-spark-label', 'DESCENT'));
      p.appendChild(el('div', 'summary-spark', spark));
    }

    if (objectivesDoneRun > 0) {
      p.appendChild(el('div', 'summary-note',
        objectivesDoneRun + (objectivesDoneRun === 1 ? ' contract fulfilled' : ' contracts fulfilled')));
    }

    var b = el('button', 'buy-btn wide', 'CONTINUE');
    b.addEventListener('click', function () {
      pendingSummary = null;
      showCamp();
    });
    p.appendChild(b);
    overlayEl.appendChild(p);
  }

  // ---- public panel API ----------------------------------------------------------
  function showTitle() {
    if (!inited) return;
    panel = 'title';
    hudEl.classList.add('hidden');
    hideCampWalkUi();
    buildTitle();
    MS.log('info', 'ui', 'show title');
  }

  // Walkable camp: no panel by default - the miner walks the settlement and
  // opens a building's panel at its door (main.js drives movement/interact).
  function showCamp() {
    if (!inited) return;
    if (pendingSummary) {
      // an unacknowledged run summary takes precedence over the camp
      panel = 'summary';
      hudEl.classList.add('hidden');
      hideCampWalkUi();
      buildSummary();
      MS.log('info', 'ui', 'show summary (pending)', { reason: pendingSummary.reason });
      return;
    }
    panel = 'campwalk';
    hudEl.classList.add('hidden');
    clearOverlay();
    if (campPromptEl) campPromptEl.classList.remove('hidden');
    if (!campHintShown && campHintEl) {
      campHintShown = true;
      campHintEl.classList.remove('hidden');
      setTimeout(function () { if (campHintEl) campHintEl.classList.add('faded'); }, 9000);
    }
    MS.log('info', 'ui', 'show camp (walk)');
  }

  function hideCampWalkUi() {
    if (campPromptEl) campPromptEl.classList.add('hidden');
    if (campHintEl) campHintEl.classList.add('hidden');
    campPromptText = null;
  }

  function campPanelOpen() {
    return panel !== 'campwalk';
  }

  // Interaction prompt while walking ("[E] FORGE"); null hides it.
  function setCampPrompt(text) {
    if (!campPromptEl || panel !== 'campwalk') return;
    if (text === campPromptText) return;
    campPromptText = text;
    if (!text) {
      campPromptEl.classList.add('empty');
      campPromptEl.textContent = '';
      return;
    }
    campPromptEl.classList.remove('empty');
    campPromptEl.innerHTML = '';
    campPromptEl.appendChild(el('span', 'prompt-key', 'E'));
    campPromptEl.appendChild(el('span', 'prompt-label', ' ' + text));
  }

  // Open the camp panel focused on a tab, optionally spotlighting a building.
  function openCampPanel(tab, highlightKey) {
    if (!inited) return;
    if (pendingSummary) { showCamp(); return; }
    var valid = ['build', 'gear', 'descend', 'museum', 'trade', 'objectives', 'options'];
    campTab = valid.indexOf(tab) !== -1 ? tab : 'build';
    if (campTab === 'trade' && buildingLevel('trade') <= 0) {
      campTab = 'build';
      if (!highlightKey) highlightKey = 'trade';
    }
    if (campTab === 'museum' && buildingLevel('museum') <= 0) {
      campTab = 'build';
      if (!highlightKey) highlightKey = 'museum';
    }
    highlightBuilding = highlightKey || null;
    panel = 'camp';
    hudEl.classList.add('hidden');
    hideCampWalkUi();
    buildCamp();
    if (highlightBuilding && campRefs.body) {
      var hl = campRefs.body.querySelector('.list-row.highlight');
      if (hl && hl.scrollIntoView) hl.scrollIntoView({ block: 'center' });
    }
    MS.log('info', 'ui', 'camp panel opened', { tab: campTab, highlight: highlightBuilding });
  }

  function showRun() {
    if (!inited) return;
    // panel may already be 'run': our own 'cardPicked'/'runStart' handlers run
    // before main's state hook calls showRun - that second call is a resume,
    // never a fresh-descent reset (runStart resets per-run state itself).
    var resuming = (panel === 'levelup' || panel === 'pause' || panel === 'run');
    panel = 'run';
    clearOverlay();
    hideCampWalkUi();
    hudEl.classList.remove('hidden');
    if (!resuming) {
      // a fresh descent: reset the per-run presentation state
      pendingSummary = null;
      runTime = 0;
      hintFaded = false;
      hudAccum = HUD_INTERVAL; // refresh immediately
      lastVals = {};
      refs.hint.classList.remove('faded');
      refs.splash.classList.remove('show');
      refs.combo.classList.add('hidden');
      refs.ret.classList.add('hidden');
      refs.od.classList.add('hidden');
      refs.heatRow.classList.add('hidden');
      refs.podsRow.classList.add('hidden');
      refs.obj.innerHTML = '';
    }
    refreshHud();
    MS.log('info', 'ui', 'show run', { resuming: resuming });
  }

  function showLevelUp(data) {
    if (!inited) return;
    if (data && Array.isArray(data.choices)) lastLevelUp = data;
    if (panel === 'levelup' && overlayEl.firstChild) return; // already open
    panel = 'levelup';
    hudEl.classList.remove('hidden'); // frozen run + HUD stay visible beneath
    if (lastLevelUp) {
      buildPicker(lastLevelUp);
    } else {
      MS.log('warn', 'ui', 'showLevelUp without choices; nothing to draw');
    }
    MS.log('info', 'ui', 'show levelup', {
      level: lastLevelUp && lastLevelUp.level,
      choices: (lastLevelUp && lastLevelUp.choices) || [],
    });
  }

  function showPause() {
    if (!inited) return;
    panel = 'pause';
    // HUD stays visible under the pause veil
    buildPause();
    MS.log('info', 'ui', 'show pause');
  }

  // ---- per-frame update ------------------------------------------------------------
  function update(dt) {
    if (!inited) return;
    if (typeof dt !== 'number' || !isFinite(dt) || dt < 0) dt = 1 / 60;
    if (panel !== 'run') return;

    runTime += dt;
    if (!hintFaded && runTime > HINT_FADE_SEC) {
      hintFaded = true;
      refs.hint.classList.add('faded');
    }

    updateReturnBar(); // cheap, per-frame for smooth hold feedback

    hudAccum += dt;
    if (hudAccum >= HUD_INTERVAL) {
      hudAccum = 0;
      refreshHud();
    }
  }

  // ---- event wiring ------------------------------------------------------------------
  function subscribe() {
    var ev = MS.events;

    ev.on('toast', function (d) {
      toast(d && d.text, (d && d.kind) || 'notice');
    });

    ev.on('discovery', function (d) {
      var o = d ? oreDef(d.oreId) : null;
      if (o) toast('New mineral: ' + o.name, 'discovery', o.color);
    });

    ev.on('stratumEnter', function (d) {
      var s = d && d.stratum;
      if (!s) return;
      if (panel === 'run') splash(s.name || '');
      if (s.line) toast(s.line, 'flavor');
      MS.log('debug', 'ui', 'stratum splash', { key: s.key });
    });

    ev.on('lampLow', function () {
      if (refs.oilBar) refs.oilBar.classList.add('low');
      lastVals.oilLow = true;
      toast('The lamp is guttering.', 'warn');
    });

    ev.on('comboUp', function (d) {
      if (!d) return;
      if (d.oreId) comboOreId = d.oreId;
      if (typeof d.mult === 'number' && isFinite(d.mult) && d.mult > bestComboMult) {
        bestComboMult = d.mult;
      }
    });

    ev.on('overdriveReady', function () {
      if (refs.od) refs.od.classList.remove('hidden');
      lastVals.od = true;
      toastOnce('od', 'Overdrive charged. Press F.', 'notice');
    });

    ev.on('heatWarn', function (d) {
      var f = d && typeof d.frac === 'number' ? d.frac : 0;
      if (f >= 0.8) toastOnce('heat80', 'The suit strains against the heat.', 'warn');
      else toastOnce('heat50', 'The heat presses in.', 'warn');
    });

    ev.on('landmarkFound', function (d) {
      var desc = d ? featureDesc(d.kind) : null;
      if (!desc) return;
      var line = (desc.indexOf('The ') === 0)
        ? 'You have found ' + desc + '.'
        : 'You have found the ' + desc + '.';
      toast(line, 'discovery');
      MS.log('info', 'ui', 'landmark toast', { kind: d.kind });
    });

    ev.on('cacheOpen', function () {
      toast('A supply cache, long buried.', 'notice');
    });

    ev.on('podSent', function (d) {
      var n = 0;
      var mats = d && d.materials;
      if (mats && typeof mats === 'object') {
        for (var k in mats) {
          if (Object.prototype.hasOwnProperty.call(mats, k) && typeof mats[k] === 'number') n += mats[k];
        }
      }
      toast(n > 0 ? 'The pod rattles up the line. ' + fmt(n) + ' banked.' : 'The pod rattles up the line.', 'notice');
    });

    // gear-locked gates: quiet flavor hints, once per run
    ev.on('waterBlocked', function () {
      toastOnce('water', GATE_LINES.water, 'flavor');
    });
    ev.on('lavaBlocked', function () {
      toastOnce('lava', GATE_LINES.lava, 'flavor');
    });
    ev.on('gasEnter', function () {
      if (ownsGear('filter')) return;
      toastOnce('gas', GATE_LINES.gas, 'flavor');
    });

    // level-up flow (main switches game state; UI mirrors it from the events)
    ev.on('levelUp', function (d) {
      if (!d || !Array.isArray(d.choices) || d.choices.length === 0) {
        MS.log('warn', 'ui', 'levelUp event without choices', d || {});
        return;
      }
      lastLevelUp = d;
      panel = 'levelup';
      hudEl.classList.remove('hidden');
      // the stratum splash must not fight the card panel for the same pixels
      if (refs.splash) {
        refs.splash.classList.remove('show');
        clearTimeout(splashTimeout);
      }
      buildPicker(d);
      MS.log('info', 'ui', 'levelup picker open', { level: d.level, choices: d.choices, cache: !!d.cache });
    });

    ev.on('cardPicked', function (d) {
      pickerBusy = false;
      if (panel === 'levelup') {
        clearOverlay();
        panel = 'run';
        lastLevelUp = null;
        MS.log('info', 'ui', 'levelup picker closed', { key: d && d.key });
      }
    });

    ev.on('runStart', function () {
      bestComboMult = 1;
      objectivesDoneRun = 0;
      hintShown = {};
      comboOreId = 0;
      lastLevelUp = null;
      pickerBusy = false;
      toastQueue.length = 0;   // stale camp lines never follow you down
      showRun();
    });

    ev.on('runEnd', function (d) {
      pendingSummary = d || {};
      panel = 'summary';
      hudEl.classList.add('hidden');
      buildSummary();
      MS.log('info', 'ui', 'run summary shown', {
        reason: pendingSummary.reason,
        depth: pendingSummary.depth,
        level: pendingSummary.level,
      });
    });

    ev.on('objectiveDone', function (d) {
      objectivesDoneRun++;
      var rw = d && d.reward ? rewardText(d.reward) : '';
      toast('Contract fulfilled.' + (rw ? ' ' + rw + '.' : ''), 'notice');
      rebuildCampIfOpen();
    });

    // meta events: rebuild the camp panel if it is open, and toast
    ev.on('build', function (d) {
      var bd = d ? findBuilding(d.key) : null;
      if (bd) {
        toast(d.level <= 1 ? bd.name + ' built.' : bd.name + ' raised to level ' + fmt(d.level) + '.', 'notice');
      }
      rebuildCampIfOpen();
    });

    ev.on('gearCrafted', function (d) {
      var g = d ? findGear(d.key) : null;
      if (g) toast(g.name + ' crafted.', 'notice');
      rebuildCampIfOpen();
    });

    ev.on('provisionBought', function (d) {
      var p = d ? ((MS.config.provisions || []).find(function (x) { return x.key === d.key; })) : null;
      if (p) toast(p.name + ' packed for the next run.', 'notice');
      rebuildCampIfOpen();
    });

    ev.on('relicFound', function () {
      rebuildCampIfOpen();   // museum boon line (the boon toast comes from the player)
    });

    ev.on('trade', function (d) {
      if (d) {
        var fo = oreByKey(d.from), to = oreByKey(d.to);
        var gave = (typeof d.rate === 'number' && isFinite(d.rate) && d.rate > 0) ? d.rate : d.qty;
        toast('Traded ' + fmt(gave) + ' ' + (fo ? fo.name : d.from)
          + ' for ' + fmt(d.qty) + ' ' + (to ? to.name : d.to) + '.', 'notice');
      }
      rebuildCampIfOpen();
    });
  }

  // ---- init ------------------------------------------------------------------------
  function init() {
    hudEl = document.getElementById('hud');
    overlayEl = document.getElementById('overlay');
    toastsEl = document.getElementById('toasts');
    if (!hudEl || !overlayEl || !toastsEl) {
      MS.log('error', 'ui', 'missing DOM containers', {
        hud: !!hudEl, overlay: !!overlayEl, toasts: !!toastsEl,
      });
      return;
    }
    buildHud();

    // walkable-camp overlay bits (own fixed elements; hud stays run-only)
    campPromptEl = el('div', 'camp-prompt hidden empty');
    document.body.appendChild(campPromptEl);
    campHintEl = el('div', 'camp-hint hidden', 'a/d walk · space hop · e enter · esc menu');
    document.body.appendChild(campHintEl);

    subscribe();
    inited = true;
    MS.log('info', 'ui', 'init', { containers: ['hud', 'overlay', 'toasts'] });
  }

  return {
    init: init,
    showTitle: showTitle,
    showCamp: showCamp,
    openCampPanel: openCampPanel,
    campPanelOpen: campPanelOpen,
    setCampPrompt: setCampPrompt,
    showRun: showRun,
    showExpedition: showRun,   // v1-name alias
    showLevelUp: showLevelUp,
    showLevelup: showLevelUp,  // state-string-cased alias
    showPause: showPause,
    showPaused: showPause,     // state-string-cased alias
    update: update,
  };
})();
