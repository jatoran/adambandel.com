// HOLLOW MOUNTAIN v2 - boot, state machine, fixed-timestep loop, input.
// Owner: core builder. Contract: docs/design/architecture.md ("js/save.js + js/main.js").
// This is the ONLY module that reads the keyboard.
// States: 'title' | 'camp' | 'run' | 'levelup' | 'paused'.
// 'levelup' freezes the simulation (no player update); render + audio continue.
'use strict';
window.MS = window.MS || {};

MS.game = (function () {
  const STEP = 1 / 60;            // fixed update timestep (60Hz)
  const MAX_FRAME_DT = 0.1;       // clamp long frames (tab-away, debugger)
  const RETURN_HOLD_SEC = 1.0;    // R hold-to-return duration
  const DOUBLE_TAP_SEC = 0.3;     // dash double-tap window

  // ---- state -----------------------------------------------------------------
  const game = {
    state: 'title',       // 'title'|'camp'|'run'|'levelup'|'paused'
    returnHold: 0,        // 0..1, R-hold progress for the HUD
    start: start,
    depart: depart,
    setVolume: setVolume, // volume owner (respects mute); UI routes through this
  };

  let started = false;
  let audioReady = false;
  let muted = false;
  let accumulator = 0;
  let lastFrameMs = 0;
  let autosaveTimer = 0;
  let pausedFrom = 'run';       // state to resume into when unpausing
  let pendingChoices = null;    // card keys offered by the current 'levelUp'

  // Held movement keys + edge-triggered action queue (consumed by one tick).
  const held = { up: false, down: false, left: false, right: false, jump: false, r: false };
  const queued = { jump: false, assay: false, ping: false, overdrive: false, grapnel: false, pod: false, dash: null, interact: false, interactDown: false };
  const lastTap = { left: -Infinity, right: -Infinity, down: -Infinity };
  let rHoldTime = 0;
  let rConsumed = false;        // require re-press after a completed hold

  // ---- helpers ------------------------------------------------------------------
  function ui() { return MS.ui || null; }
  function audio() { return MS.audio || null; }

  function setState(next, ctx) {
    const prev = game.state;
    if (prev === next) return;
    game.state = next;
    MS.log('info', 'game', `state ${prev} -> ${next}`, ctx || {});

    // Keep the UI informed of every transition (all hooks optional).
    const u = ui();
    if (u) {
      try {
        if (typeof u.setState === 'function') u.setState(next);
        else if (next === 'title' && u.showTitle) u.showTitle();
        else if (next === 'camp' && u.showCamp) u.showCamp();
        else if (next === 'run' && (u.showRun || u.showExpedition)) (u.showRun || u.showExpedition)();
        else if (next === 'levelup' && (u.showLevelup || u.showLevelUp)) (u.showLevelup || u.showLevelUp)();
        else if (next === 'paused' && u.showPause) u.showPause();
      } catch (e) {
        MS.log('error', 'game', 'ui state hook threw', { next, err: String(e) });
      }
    }

    // Audio follows every state ('levelup'/'paused' duck the bed themselves).
    const a = audio();
    if (a && a.setState) {
      try { a.setState(next); } catch (e) {
        MS.log('error', 'game', 'audio.setState threw', { next, err: String(e) });
      }
    }

    // Leaving the run world (for any reason but pause/levelup) clears input.
    if (prev === 'run' && next !== 'paused' && next !== 'levelup') resetRunInput();
    if (next === 'levelup' || next === 'paused') clearQueuedActions();
  }

  function clearQueuedActions() {
    queued.jump = queued.assay = queued.ping = queued.overdrive = queued.grapnel = queued.pod = false;
    queued.interact = queued.interactDown = false;
    queued.dash = null;
  }

  function resetRunInput() {
    clearQueuedActions();
    rHoldTime = 0;
    rConsumed = false;
    game.returnHold = 0;
    lastTap.left = lastTap.right = lastTap.down = -Infinity;
  }

  function clearHeldKeys() {
    held.up = held.down = held.left = held.right = held.jump = held.r = false;
    rHoldTime = 0;
    game.returnHold = 0;
  }

  // ---- run seed --------------------------------------------------------------------
  // Entropy is captured once at first boot and persisted; each depart hashes
  // entropy with a persisted run counter, so every run gets a fresh,
  // reproducible-from-save seed. Math.random seeds the entropy only.
  function ensureEntropy() {
    const s = MS.save.settings;
    if (!(typeof s.entropy === 'number' && isFinite(s.entropy) && s.entropy > 0)) {
      s.entropy = (Math.floor(Math.random() * 0xFFFFFFFF) >>> 0) || 1;
      MS.log('info', 'game', 'entropy captured at first boot', { entropy: s.entropy });
      MS.save.store();
    }
  }

  function nextRunSeed() {
    const s = MS.save.settings;
    ensureEntropy();
    const counter = Math.max(0, Math.floor(s.runCounter) || 0);
    s.runCounter = counter + 1;
    let seed = (MS.util.hash2(s.entropy >>> 0, counter, 0x9e3779b9 | 0) * 4294967296) >>> 0;
    if (seed === 0) seed = 1;
    return seed;
  }

  // ---- public: depart -----------------------------------------------------------------
  function depart(startDepth) {
    if (game.state !== 'camp') {
      MS.log('warn', 'game', 'depart ignored: not at camp', { state: game.state });
      return;
    }
    let depth = (typeof startDepth === 'number' && isFinite(startDepth) && startDepth > 0)
      ? Math.floor(startDepth) : 0;
    try {
      const depths = MS.base.kit().startDepths;
      if (depths.indexOf(depth) === -1) {
        MS.log('warn', 'game', 'depart depth not unlocked, using deepest available', { asked: depth, depths });
        depth = depths[depths.length - 1] <= depth ? depths[depths.length - 1] : 0;
      }
    } catch (e) {
      MS.log('error', 'game', 'kit() failed during depart, using surface', { err: String(e) });
      depth = 0;
    }

    const seed = nextRunSeed();
    MS.log('info', 'game', 'depart', { startDepth: depth, seed, run: MS.save.settings.runCounter });
    try {
      MS.world.init(seed);
    } catch (e) {
      MS.log('error', 'game', 'world.init failed, staying at camp', { seed, err: String(e) });
      return;
    }
    try {
      MS.player.beginRun(depth);
    } catch (e) {
      MS.log('error', 'game', 'player.beginRun failed, staying at camp', { err: String(e) });
      return;
    }
    resetRunInput();
    setState('run', { startDepth: depth, seed });
    autosave('depart'); // persists the advanced run counter
  }

  // ---- audio bootstrap (first user gesture, once) ----------------------------------------
  function initAudioOnce() {
    if (audioReady) return;
    const a = audio();
    if (!a || !a.init) return;
    try {
      a.init();
      audioReady = true;
      a.setVolume(muted ? 0 : MS.save.settings.volume);
      a.setState(game.state);
      MS.log('info', 'game', 'audio initialized on first gesture',
        { volume: MS.save.settings.volume, muted });
    } catch (e) {
      MS.log('error', 'game', 'audio init failed', { err: String(e) });
    }
  }

  function toggleMute() {
    muted = !muted;
    const a = audio();
    if (audioReady && a && a.setVolume) {
      a.setVolume(muted ? 0 : MS.save.settings.volume);
    }
    MS.log('info', 'game', muted ? 'muted' : 'unmuted', { volume: MS.save.settings.volume });
    MS.events.emit('toast', { text: muted ? 'sound off' : 'sound on', kind: 'info' });
  }

  // Single owner for volume: stores the setting and respects the mute flag,
  // so the options slider can never silently un-mute (UI calls this).
  function setVolume(v) {
    const vol = MS.util.clamp((typeof v === 'number' && isFinite(v)) ? v : 0.7, 0, 1);
    MS.save.settings.volume = vol;
    const a = audio();
    if (audioReady && a && a.setVolume) {
      a.setVolume(muted ? 0 : vol);
    }
    MS.log('debug', 'game', 'volume set', { volume: vol, muted });
  }

  // ---- autosave -----------------------------------------------------------------------------
  function autosave(reason) {
    const ok = MS.save.store();
    MS.log.flush();
    MS.log('debug', 'game', 'autosave', { reason, ok });
  }

  // ---- input ----------------------------------------------------------------------------------
  function isTypingTarget(el) {
    if (!el || !el.tagName) return false;
    const t = el.tagName;
    return t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT' || el.isContentEditable === true;
  }

  // Double-tap detection for dash. dir: {dx, dy}.
  function noteTap(name, dx, dy) {
    const now = performance.now() / 1000;
    if (now - lastTap[name] <= DOUBLE_TAP_SEC) {
      lastTap[name] = -Infinity;
      if (game.state === 'run') queued.dash = { dx, dy };
    } else {
      lastTap[name] = now;
    }
  }

  function pickCard(index) {
    if (game.state !== 'levelup') return;
    if (!pendingChoices || index >= pendingChoices.length) return;
    const key = pendingChoices[index];
    MS.log('info', 'game', 'card chosen via keyboard', { index, key });
    try {
      MS.player.chooseCard(key);
    } catch (e) {
      MS.log('error', 'game', 'player.chooseCard threw', { key, err: String(e) });
    }
  }

  function onKeyDown(e) {
    initAudioOnce();

    // Title: any key wakes the camp.
    if (game.state === 'title') {
      e.preventDefault();
      setState('camp', { via: 'keydown' });
      return;
    }

    // Let form controls (volume slider, reset confirm) keep their keys, except Escape.
    if (isTypingTarget(e.target) && e.key !== 'Escape') return;

    // Card picker digits (1-4).
    if (game.state === 'levelup') {
      switch (e.code) {
        case 'Digit1': case 'Numpad1': e.preventDefault(); pickCard(0); return;
        case 'Digit2': case 'Numpad2': e.preventDefault(); pickCard(1); return;
        case 'Digit3': case 'Numpad3': e.preventDefault(); pickCard(2); return;
        case 'Digit4': case 'Numpad4': e.preventDefault(); pickCard(3); return;
        default: break;
      }
    }

    switch (e.code) {
      case 'ArrowUp': case 'KeyW': held.up = true; e.preventDefault(); break;
      case 'ArrowDown': case 'KeyS':
        held.down = true; e.preventDefault();
        if (!e.repeat) {
          noteTap('down', 0, 1);
          if (game.state === 'camp') queued.interactDown = true; // S at the shaft mouth = descend
        }
        break;
      case 'ArrowLeft': case 'KeyA':
        held.left = true; e.preventDefault();
        if (!e.repeat) noteTap('left', -1, 0);
        break;
      case 'ArrowRight': case 'KeyD':
        held.right = true; e.preventDefault();
        if (!e.repeat) noteTap('right', 1, 0);
        break;
      case 'Space':
        e.preventDefault();
        if (!e.repeat) { held.jump = true; if (game.state === 'run' || game.state === 'camp') queued.jump = true; }
        break;

      case 'KeyQ': if (!e.repeat && game.state === 'run') queued.assay = true; break;
      case 'KeyE':
        if (!e.repeat) {
          if (game.state === 'run') queued.ping = true;
          else if (game.state === 'camp') queued.interact = true;
        }
        break;
      case 'Enter': case 'NumpadEnter':
        if (!e.repeat && game.state === 'camp') queued.interact = true;
        break;
      case 'KeyF': if (!e.repeat && game.state === 'run') queued.overdrive = true; break;
      case 'KeyG': if (!e.repeat && game.state === 'run') queued.grapnel = true; break;
      case 'KeyT': if (!e.repeat && game.state === 'run') queued.pod = true; break;

      case 'KeyR':
        if (!e.repeat) { held.r = true; rConsumed = false; }
        break;
      case 'KeyM':
        if (!e.repeat) toggleMute();
        break;
      case 'Escape':
        e.preventDefault();
        handleEscape();
        break;
      default: break;
    }
  }

  function onKeyUp(e) {
    switch (e.code) {
      case 'ArrowUp': case 'KeyW': held.up = false; break;
      case 'ArrowDown': case 'KeyS': held.down = false; break;
      case 'ArrowLeft': case 'KeyA': held.left = false; break;
      case 'ArrowRight': case 'KeyD': held.right = false; break;
      case 'Space': held.jump = false; break;
      case 'KeyR':
        held.r = false;
        rHoldTime = 0;
        rConsumed = false;
        game.returnHold = 0;
        break;
      default: break;
    }
  }

  function handleEscape() {
    if (game.state === 'run') {
      pause('escape');
    } else if (game.state === 'paused') {
      resume('escape');
    } else if (game.state === 'camp') {
      // Panel open -> close back to walking; walking -> open the menu (options).
      const u = ui();
      if (!u) return;
      try {
        const open = (typeof u.campPanelOpen === 'function') ? u.campPanelOpen() : true;
        if (open && u.showCamp) u.showCamp();
        else if (!open && u.openCampPanel) u.openCampPanel('options');
      } catch (e) {
        MS.log('error', 'game', 'camp escape handling threw', { err: String(e) });
      }
    }
    // 'levelup': the card choice cannot be escaped - a quiet decision.
  }

  function onPointerDown() {
    initAudioOnce();
    if (game.state === 'title') setState('camp', { via: 'click' });
  }

  function pause(via) {
    if (game.state !== 'run') return;
    pausedFrom = 'run';
    clearHeldKeys();
    clearQueuedActions();
    setState('paused', { via });
  }

  function resume(via) {
    if (game.state !== 'paused') return;
    clearHeldKeys();
    setState(pausedFrom, { via });
  }

  function onBlur() {
    clearHeldKeys();
    clearQueuedActions();
    if (game.state === 'run') {
      MS.log('info', 'game', 'window blur -> auto-pause');
      pause('blur');
    }
    // 'levelup' is already frozen; the card panel simply waits.
  }

  // ---- walkable camp -------------------------------------------------------------------------
  // The camp surface is walkable: buildings are used at their doors. Sites are
  // derived from config once; the shaft (campX) is the descend point, so the
  // Elevator's own site (also campX) is folded into it - its upgrades live in
  // the BUILD tab, reachable from any open panel.
  let campSites = null;
  const CAMP_TAB_FOR = { surveyor: 'objectives', museum: 'museum', trade: 'trade' };

  function campInteractables() {
    if (campSites) return campSites;
    const cx = MS.config.world.campX;
    campSites = [{ x: cx, r: 2.0, key: null, name: 'DESCEND', tab: 'descend' }];
    for (const bd of MS.config.buildings) {
      if (bd.key === 'elevator') continue; // shares the shaft site
      campSites.push({ x: cx + bd.site, r: 2.2, key: bd.key, name: bd.name, tab: CAMP_TAB_FOR[bd.key] || 'build' });
    }
    return campSites;
  }

  function nearestCampSite() {
    const p = MS.player && MS.player.camp;
    if (!p) return null;
    let best = null, bestD = Infinity;
    for (const s of campInteractables()) {
      const d = Math.abs(p.x - s.x);
      if (d <= s.r && d < bestD) { bestD = d; best = s; }
    }
    if (!best) return null;
    let tab = best.tab, label = best.name.toUpperCase(), highlight = best.key;
    if (best.key) {
      let lv = 0;
      try { lv = (MS.base.buildings && MS.base.buildings[best.key]) | 0; } catch (e) { /* unbuilt */ }
      if (lv <= 0) { tab = 'build'; label = 'BUILD ' + label; }
    }
    return { tab, label, highlight };
  }

  function campTick(dt) {
    const u = ui();
    const open = !u || typeof u.campPanelOpen !== 'function' || u.campPanelOpen();
    if (open) { queued.interact = queued.interactDown = false; queued.jump = false; return; }

    if (MS.player && typeof MS.player.campUpdate === 'function') {
      const input = { left: held.left, right: held.right, jump: queued.jump };
      queued.jump = false;
      try { MS.player.campUpdate(dt, input); } catch (e) {
        MS.log('error', 'game', 'player.campUpdate threw', { err: String(e) });
      }
    }

    const near = nearestCampSite();
    if (u && u.setCampPrompt) {
      try { u.setCampPrompt(near ? near.label : null); } catch (e) { /* prompt is cosmetic */ }
    }
    const wants = queued.interact || (queued.interactDown && near && near.tab === 'descend');
    queued.interact = queued.interactDown = false;
    if (wants && near && u && u.openCampPanel) {
      try { u.openCampPanel(near.tab, near.highlight); } catch (e) {
        MS.log('error', 'game', 'ui.openCampPanel threw', { err: String(e) });
      }
    }
  }

  // ---- fixed-timestep update ---------------------------------------------------------------
  function playerCall(name, arg) {
    const p = MS.player;
    if (!p || typeof p[name] !== 'function') return;
    try { p[name](arg); } catch (e) {
      MS.log('error', 'game', `player.${name} threw`, { err: String(e) });
    }
  }

  function update(dt) {
    if (game.state === 'run') {
      const input = {
        left: held.left, right: held.right, up: held.up, down: held.down,
        jump: queued.jump,       // edge: pressed since the last tick
        jumpHeld: held.jump,     // held: sustains jump height / glide
      };
      queued.jump = false;

      try {
        MS.player.update(dt, input);
      } catch (e) {
        MS.log('error', 'game', 'player.update threw', { err: String(e) });
      }

      // Resolve actions after movement input so wall-climb mining permission
      // reflects A/D held during this same fixed tick.
      if (game.state === 'run') {
        if (queued.assay) { queued.assay = false; playerCall('doAssay'); }
        if (queued.ping) { queued.ping = false; playerCall('doPing'); }
        if (queued.overdrive) { queued.overdrive = false; playerCall('overdrive'); }
        if (queued.grapnel) { queued.grapnel = false; playerCall('grapnel'); }
        if (queued.pod) { queued.pod = false; playerCall('sendPod'); }
        if (queued.dash) { const d = queued.dash; queued.dash = null; playerCall('dash', d); }
      }

      // R hold-to-return. player.update may have ended the run (oil/heat) or
      // leveled up (state 'levelup'), so re-check state before counting.
      if (game.state === 'run') {
        if (held.r && !rConsumed) {
          rHoldTime += dt;
          game.returnHold = MS.util.clamp(rHoldTime / RETURN_HOLD_SEC, 0, 1);
          if (rHoldTime >= RETURN_HOLD_SEC) {
            rConsumed = true;
            rHoldTime = 0;
            game.returnHold = 0;
            MS.log('info', 'game', 'return hold complete -> endRun(manual)');
            playerCall('endRun', 'manual');
          }
        } else {
          game.returnHold = 0;
        }
      }
    } else if (game.state === 'camp') {
      campTick(dt);
    }
    // 'levelup' and 'paused' freeze the simulation entirely.

    // Audio scheduler tick (safe no-op before init per audio contract).
    const a = audio();
    if (audioReady && a && a.update) {
      try { a.update(dt); } catch (e) {
        MS.log('error', 'game', 'audio.update threw', { err: String(e) });
      }
    }

    // HUD refresh.
    const u = ui();
    if (u && u.update) {
      try { u.update(dt); } catch (e) {
        MS.log('error', 'game', 'ui.update threw', { err: String(e) });
      }
    }

    // Autosave cadence while playing (base state + settings only; no world).
    if (game.state === 'camp' || game.state === 'run') {
      autosaveTimer += dt;
      if (autosaveTimer >= MS.config.autosaveSec) {
        autosaveTimer = 0;
        autosave('cadence');
      }
    }
  }

  // ---- render loop ------------------------------------------------------------------------------
  function frame(nowMs) {
    requestAnimationFrame(frame);
    if (lastFrameMs === 0) lastFrameMs = nowMs;
    let frameDt = (nowMs - lastFrameMs) / 1000;
    lastFrameMs = nowMs;
    if (frameDt < 0) frameDt = 0;
    if (frameDt > MAX_FRAME_DT) frameDt = MAX_FRAME_DT;

    accumulator += frameDt;
    let steps = 0;
    while (accumulator >= STEP && steps < 8) {
      update(STEP);
      accumulator -= STEP;
      steps++;
    }
    // If something stalled hard, drop the backlog rather than spiral.
    if (accumulator > STEP * 4) accumulator = 0;

    if (MS.render && MS.render.draw) {
      try {
        MS.render.draw(frameDt, game.state);
      } catch (e) {
        MS.log('error', 'game', 'render.draw threw', { err: String(e) });
      }
    }
  }

  // ---- events --------------------------------------------------------------------------------------
  function bindEvents() {
    MS.events.on('levelUp', (data) => {
      pendingChoices = (data && Array.isArray(data.choices)) ? data.choices : [];
      MS.log('info', 'game', 'levelUp -> card picker', {
        level: data && data.level, choices: pendingChoices, cache: !!(data && data.cache),
      });
      if (game.state === 'run') {
        setState('levelup', { level: data && data.level });
      }
      // Already 'levelup' (banked level-ups arriving back-to-back): the UI
      // re-renders from this event; state stays.
    });

    MS.events.on('cardPicked', (data) => {
      MS.log('info', 'game', 'cardPicked', data || {});
      pendingChoices = null;
      if (game.state === 'levelup') {
        setState('run', { via: 'cardPicked' });
      }
    });

    MS.events.on('runStart', (data) => {
      MS.log('info', 'game', 'runStart', data || {});
    });

    MS.events.on('runEnd', (data) => {
      MS.log('info', 'game', 'runEnd', {
        reason: data && data.reason, depth: data && data.depth, level: data && data.level,
      });
      pendingChoices = null;
      // Summary panel is the UI's job (it subscribes to this event too);
      // here we land the state machine back at camp and persist.
      setState('camp', { reason: data && data.reason });
      autosave('runEnd');
    });

    MS.events.on('build', (data) => {
      MS.log('info', 'game', 'build', data || {});
      autosave('build');
    });

    MS.events.on('gearCrafted', (data) => {
      MS.log('info', 'game', 'gearCrafted', data || {});
      autosave('gearCrafted');
    });
  }

  function bindInput() {
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('blur', onBlur);
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) onBlur();
    });
  }

  // ---- boot --------------------------------------------------------------------------------------------
  function start() {
    if (started) {
      MS.log('warn', 'game', 'start called twice, ignoring');
      return;
    }
    started = true;
    MS.log('info', 'game', 'boot', { version: MS.config.version });

    // 1) Load save (also primes MS.save.settings) and capture first-boot entropy.
    let save = null;
    try {
      save = MS.save.load();
    } catch (e) {
      MS.log('error', 'game', 'save.load threw, starting fresh', { err: String(e) });
      save = null;
    }

    // 2) World: nothing to init at boot - the underground exists only during a
    //    run; MS.game.depart() creates it from a fresh per-run seed.

    // 3) Base (persistent meta) between the world and player modules.
    try {
      MS.base.init(save ? save.base : null);
    } catch (e) {
      MS.log('error', 'game', 'base.init failed', { err: String(e) });
    }

    ensureEntropy(); // after base.init so the first store() serializes real state

    // 4) Player (per-run module; boot init is optional in its contract).
    if (MS.player && typeof MS.player.init === 'function') {
      try {
        MS.player.init(null);
      } catch (e) {
        MS.log('error', 'game', 'player.init failed', { err: String(e) });
      }
    }

    // 5) Renderer.
    const canvas = document.getElementById('game');
    try {
      MS.render.init(canvas);
    } catch (e) {
      MS.log('error', 'game', 'render.init failed', { err: String(e) });
    }

    // 6) Audio is deferred to the first user gesture (initAudioOnce).

    // 7) UI.
    try {
      MS.ui.init();
    } catch (e) {
      MS.log('error', 'game', 'ui.init failed', { err: String(e) });
    }

    bindEvents();
    bindInput();

    // Land on title. game.state already is 'title'; inform UI explicitly.
    const u = ui();
    if (u) {
      try {
        if (typeof u.setState === 'function') u.setState('title');
        else if (u.showTitle) u.showTitle();
      } catch (e) {
        MS.log('error', 'game', 'ui title hook threw at boot', { err: String(e) });
      }
    }
    MS.log('info', 'game', 'boot complete', {
      hadSave: !!save, state: game.state, runCounter: MS.save.settings.runCounter,
    });

    requestAnimationFrame(frame);
  }

  return game;
})();

// Boot on DOMContentLoaded (main.js loads at end of body, so the DOM may
// already be parsed by the time we run).
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => MS.game.start());
} else {
  MS.game.start();
}
