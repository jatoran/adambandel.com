/*
 * App: owns the Game, the one world view (ship, space and background at every zoom level), the
 * camera and its zoom ladder, input, the fixed-step simulation loop at the chosen speed, autosave,
 * settings and the frame loop.
 *
 * Camera: a point in the ship frame (grid cells on the deck plane) kept at the screen center, plus
 * a zoom level. Levels run from the ship's detail scale (u = Iso.P.HW, integer pixel scales, the
 * diorama you build in) out through lit-box levels (u = 8, 4) to the chart of the whole region
 * (u <= 2). Zoom presets: SHIP (fit the ship), LOCAL (the ship among the bodies around it) and
 * REGION (the whole Rim); Tab toggles SHIP and REGION. The camera follows the ship until the
 * player pans.
 *
 * URL params (testing and sharing): new=1 (ignore the save), nosave=1, seed=N, pitch=HH (16-23),
 * view=map (start zoomed out to the region), deck=N, speed=0|1|2|4, ff=SECONDS (fast-forward at
 * start), dev=1 (exposes SS.dev), clock=manual (no frame loop: an external driver calls step(dt)
 * once per frame), trailer=1 (loads the trailer director from trailer/, which drives a manual
 * clock; never reads or writes the save).
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const I = SS.Iso;
  const World = SS.World;
  const { clamp } = SS.util;
  const log = SS.log.child('app');

  const SAVE_KEY = 'expanding-station.save.v1';
  const SETTINGS_KEY = 'expanding-station.settings.v1';
  const AUTOSAVE_MS = 60000;
  const MAX_STEP = 0.05;
  const SPEEDS = [0, 1, 2, 4];
  const FAR_U = [16, 8, 4, 2, 1, 0.5, 0.25];

  class App {
    constructor() {
      this.params = new URLSearchParams(location.search);
      this.canvas = document.getElementById('view');
      this.time = 0;
      this.viewDeck = 0;
      this.speed = 1;
      this.lastSpeed = 1;
      this.selection = null;
      this.hover = null;
      this.placement = null;
      this.mouse = { x: 0, y: 0, wx: 0, wy: 0, inside: false };
      this.drag = null;
      this.levels = [{ u: 32, scale: 3 }];
      this.cam = { gx: 0, gy: 0, tgx: 0, tgy: 0, lvl: 0, auto: true, follow: true };
      this.proj = I.proj(32);
      this.fade = 1;
      this.frameStats = { n: 0, sum: 0, worst: 0, samples: [], lastReport: performance.now() };
      this.errors = new Map();
      this.errorCount = 0;
      this.candCache = new Map();
      this.trailerMode = this.params.get('trailer') === '1';
      this.manualClock = this.trailerMode || this.params.get('clock') === 'manual';
      this.noSave = this.trailerMode || this.params.get('nosave') === '1';
      this.lastSaveAt = 0;
      this.pipeline = new SS.Pipeline(this.canvas);
      this.loadSettings();
    }

    get level() {
      return this.levels[this.cam.lvl] || this.levels[0];
    }

    /* 'ship' at the detail scale, 'near' at the lit-box levels, 'chart' when zoomed far out. */
    get zoomClass() {
      const u = this.level.u;
      return u >= I.P.HW ? 'ship' : u > SS.SpaceView.CHART_U ? 'near' : 'chart';
    }

    get detail() {
      return this.level.u >= I.P.HW;
    }

    /* ---------- startup and persistence ---------- */

    start() {
      try {
        this.pipeline.init();
      } catch (err) {
        log.error('pipeline-init-failed', { message: err.message, stack: err.stack });
        this.hud && this.hud.fatal('Graphics initialization failed: ' + err.message + '. Try a current Chrome, Edge or Firefox.');
        return;
      }
      this.shipView = new SS.ShipView(this);
      this.worldView = new SS.WorldView(this);
      this.game = this.loadOrCreate();
      this.hud = new SS.HUD(this);
      if (!this.trailerMode) this.audio = new SS.AudioFeedback();
      this.attachGame();
      if (this.pipeline.mode !== 'webgl2') this.hud.toast('WebGL2 unavailable - running a simplified renderer');

      const sp = this.params.get('speed');
      if (sp !== null && SPEEDS.includes(parseInt(sp, 10))) this.speed = parseInt(sp, 10);
      const ff = clamp(parseFloat(this.params.get('ff') || '0') || 0, 0, 7200);
      if (ff > 0) this.fastForward(ff);
      this.viewDeck = this.defaultDeck();
      const deck = this.params.get('deck');
      if (deck !== null) this.viewDeck = clamp(parseInt(deck, 10) || 0, 0, D.MAX_DECK);
      if (this.params.get('dev') === '1') this.installDev();

      this.bindInput();
      this.onResize();
      if (this.params.get('view') === 'map') this.zoomPreset('region', 'init', true);
      else this.fitView('init', true);
      log.info('app-start', { pipeline: this.pipeline.mode, seed: this.game.state.seed, time: Math.round(this.game.state.time), pitch: I.P.pitch });

      const loading = document.getElementById('loading');
      if (loading) {
        loading.classList.add('done');
        setTimeout(() => loading.remove(), 700);
      }
      if (!this.noSave) {
        setInterval(() => this.save('autosave'), AUTOSAVE_MS);
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'hidden') this.save('hidden');
        });
        window.addEventListener('pagehide', () => this.save('pagehide'));
      }
      if (this.trailerMode) this.loadTrailer();

      if (this.manualClock) {
        log.info('manual-clock', { trailer: this.trailerMode });
        return;
      }
      this.last = performance.now();
      const loop = (now) => {
        this.frame(now);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }

    /* Loads the trailer director (trailer/*.js, in order) and hands it the app. */
    loadTrailer() {
      const files = ['trailer/font.js', 'trailer/score.js', 'trailer/ships.js', 'trailer/director.js'];
      const css = document.createElement('link');
      css.rel = 'stylesheet';
      css.href = 'trailer/trailer.css';
      document.head.appendChild(css);
      const next = (i) => {
        if (i >= files.length) {
          try {
            SS.Trailer.attach(this);
          } catch (err) {
            log.error('trailer-attach-failed', { message: err.message, stack: err.stack });
            this.hud.fatal('Trailer failed to start: ' + err.message);
          }
          return;
        }
        const s = document.createElement('script');
        s.src = files[i];
        s.onload = () => next(i + 1);
        s.onerror = () => {
          log.error('trailer-load-failed', { file: files[i] });
          this.hud.fatal('Trailer script failed to load: ' + files[i]);
        };
        document.body.appendChild(s);
      };
      log.info('trailer-loading', { files });
      next(0);
    }

    loadOrCreate() {
      const seedParam = parseInt(this.params.get('seed') || '0', 10);
      if (this.params.get('new') !== '1' && !this.trailerMode) {
        let raw = null;
        try {
          raw = localStorage.getItem(SAVE_KEY);
        } catch (err) {
          log.warn('save-read-failed', { message: err.message });
        }
        if (raw) {
          try {
            const g = SS.Game.load(raw);
            this.lastSaveAt = performance.now();
            return g;
          } catch (err) {
            // Saves from older rule sets are archived under their version; unreadable saves as .corrupt.
            const incompatible = err.code === 'incompatible';
            const backupKey = incompatible ? `${SAVE_KEY}.archived-v${err.saveVersion}` : `${SAVE_KEY}.corrupt`;
            if (incompatible) log.warn('save-incompatible', { message: err.message, version: err.saveVersion, backup: backupKey, bytes: raw.length });
            else log.error('save-corrupt', { message: err.message, bytes: raw.length });
            try {
              localStorage.setItem(backupKey, raw);
            } catch (e2) {
              log.warn('save-backup-failed', { message: e2.message, backup: backupKey });
            }
            const msg = incompatible
              ? 'Your previous voyage was charted under older rules (before the open nebula) and was archived. Starting a new voyage.'
              : 'Save could not be loaded; a backup was kept. Starting a new voyage.';
            setTimeout(() => this.hud && this.hud.toast(msg), 500);
          }
        }
      }
      const seed = seedParam || (Date.now() % 2147483647);
      return SS.Game.create(seed);
    }

    attachGame() {
      const g = this.game;
      g.on((evt) => {
        if (evt.type === 'feed') this.hud.pushFeed(evt.item);
        else if (evt.type === 'sound') this.audio && this.audio.play(evt.sound);
        else if (evt.type === 'outcome') {
          this.hud.showOutcome(evt.outcome);
          if (evt.outcome === 'lost') this.setSpeed(0, 'outcome');
          this.save('outcome');
        } else if (evt.type === 'ship') {
          this.candCache.clear();
          if (this.placement) this.computePlacement(this.placement.typeId);
        }
      });
      for (const item of g.state.feed.slice(-6)) this.hud.pushFeed(item);
      this.selection = null;
      this.placement = null;
      this.candCache.clear();
      // Room ids, freighter ids and particles belong to the previous game.
      this.shipView.reset();
      this.worldView.reset();
    }

    /* Replaces the running game (new voyage, or a trailer scene). */
    setGame(g, source) {
      this.game = g;
      this.hud.reset();
      this.attachGame();
      log.info('game-attached', { source, seed: g.state.seed, rooms: g.ship.rooms.length, crew: g.state.crew.length });
    }

    save(reason) {
      if (this.noSave || !this.game) return false;
      const t0 = performance.now();
      try {
        const json = this.game.serialize();
        localStorage.setItem(SAVE_KEY, json);
        this.lastSaveAt = performance.now();
        log.info('saved', { reason, bytes: json.length, ms: Math.round(performance.now() - t0), time: Math.round(this.game.state.time) });
        return true;
      } catch (err) {
        log.error('save-failed', { reason, message: err.message });
        if (reason !== 'autosave') this.hud.toast('Saving failed: ' + err.message);
        return false;
      }
    }

    newGame(source) {
      const seed = Date.now() % 2147483647;
      log.info('new-game', { source, seed });
      this.setGame(SS.Game.create(seed), source);
      this.viewDeck = 0;
      this.setSpeed(1, 'new-game');
      this.fitView('new-game', true);
      this.save('new-game');
    }

    loadSettings() {
      try {
        const s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}');
        const hh = parseInt(this.params.get('pitch') || s.pitchHH || '20', 10);
        I.setPitchHH(I.PITCH_HH.includes(hh) ? hh : 20);
      } catch (err) {
        log.warn('settings-read-failed', { message: err.message });
        I.setPitchHH(20);
      }
    }

    setPitch(hh, source) {
      I.setPitchHH(hh);
      try {
        localStorage.setItem(SETTINGS_KEY, JSON.stringify({ pitchHH: I.P.HH }));
      } catch (err) {
        log.warn('settings-write-failed', { message: err.message });
      }
      this.candCache.clear();
      this.proj = I.proj(this.level.u);
      this.fitView('pitch', true);
      log.info('pitch-changed', { hh: I.P.HH, deg: I.P.pitch, source });
    }

    fastForward(seconds) {
      const t0 = performance.now();
      const g = this.game;
      let left = seconds;
      while (left > 0) {
        const dt = Math.min(0.1, left);
        g.tick(dt);
        left -= dt;
        if (g.state.outcome === 'lost') break;
        this.shipView.particles.list.length = 0;
        g.combat.drainFx();
        g.harvest.drainFx();
      }
      log.info('fast-forward', { seconds, ms: Math.round(performance.now() - t0) });
    }

    defaultDeck() {
      return Math.min(D.MAX_DECK, this.game.ship.floorTop());
    }

    /* ---------- view state ---------- */

    setSpeed(s, source) {
      if (!SPEEDS.includes(s)) return;
      if (s > 0) this.lastSpeed = s;
      if (s === this.speed) return;
      this.speed = s;
      log.info('speed', { speed: s, source });
    }

    setDeck(d, source) {
      const top = Math.min(D.MAX_DECK, this.game.ship.floorTop() + 1);
      const nd = clamp(d, 0, top);
      if (nd === this.viewDeck) return;
      this.viewDeck = nd;
      if (this.placement) this.computePlacement(this.placement.typeId);
      log.info('deck', { deck: nd, source });
    }

    selectCrew(id, source, focus) {
      const c = this.game.crew.byId(id);
      if (!c) return;
      this.selection = { kind: 'crew', id };
      if (focus && (c.status === 'active' || c.status === 'downed')) {
        if (!this.detail) this.fitView(source);
        if (c.d > this.viewDeck) this.viewDeck = c.d;
        this.focusShip(c.gx, c.gy);
      }
      log.info('select', { kind: 'crew', id, source });
    }

    selectRoom(id, source, focus) {
      const r = this.game.ship.room(id);
      if (!r) return;
      this.selection = { kind: 'room', id };
      if (focus) {
        if (!this.detail) this.fitView(source);
        if (r.d > this.viewDeck) this.viewDeck = r.d;
        this.focusShip(r.x + r.w / 2, r.y + r.h / 2);
      }
      log.info('select', { kind: 'room', id, source });
    }

    /* Selects a field and frames it among the bodies around it. */
    selectField(id, source) {
      const f = D.FIELD[id];
      if (!f) return;
      this.selection = { kind: 'field', id };
      if (this.detail) this.setLevel(this.levelIndex(4), null, source);
      this.focusWorld(f.x, f.y);
      log.info('select', { kind: 'field', id, source });
    }

    /* Camera target at a ship-frame point; the camera stops following the ship's center. */
    focusShip(gx, gy) {
      this.cam.tgx = gx;
      this.cam.tgy = gy;
      this.cam.auto = false;
    }

    /* Camera target at a world point; the free camera stays on it while the ship moves (see updateCamera). */
    focusWorld(wx, wy) {
      const [gx, gy] = World.toShip(wx, wy, this.game.nebula.pose());
      this.focusShip(gx, gy);
      this.cam.follow = false;
    }

    /* ---------- placement ---------- */

    candidateCount(typeId, deck) {
      const key = `${typeId}:${deck}:${this.game.ship.version}`;
      let n = this.candCache.get(key);
      if (n === undefined) {
        n = this.game.ship.candidates(typeId, deck).length;
        this.candCache.set(key, n);
      }
      return n;
    }

    togglePlacement(typeId, source) {
      if (this.placement && this.placement.typeId === typeId) {
        this.cancelPlacement(source);
        return;
      }
      const t = D.TYPE[typeId];
      if (!this.game.economy.canAfford(t.cost)) {
        this.hud.toast(`${t.name}: not enough ${this.game.missing(t.cost)}`);
        return;
      }
      if (!this.detail) this.fitView(source);
      this.computePlacement(typeId);
      document.body.classList.add('placing');
      log.info('placement-start', { type: typeId, deck: this.viewDeck, candidates: this.placement.cands.length, source });
    }

    computePlacement(typeId) {
      const ship = this.game.ship;
      const deck = this.viewDeck;
      const cands = ship.candidates(typeId, deck);
      this.placement = { typeId, deck, cands, frontier: ship.frontierCells(typeId, deck), hover: null, reason: cands.length ? '' : 'try another deck' };
      this.updateHover();
    }

    cancelPlacement(source) {
      if (!this.placement) return false;
      log.info('placement-cancel', { type: this.placement.typeId, source });
      this.placement = null;
      document.body.classList.remove('placing');
      return true;
    }

    placeHovered() {
      const pl = this.placement;
      if (!pl || !pl.hover) return;
      if (!pl.hover.ok) {
        this.hud.toast(pl.hover.reason);
        return;
      }
      const r = this.game.build(pl.typeId, pl.hover.x, pl.hover.y, pl.deck, 'player');
      if (!r.ok) {
        this.hud.toast(r.reason);
        return;
      }
      if (!this.game.economy.canAfford(D.TYPE[pl.typeId].cost)) this.cancelPlacement('spent');
      else this.computePlacement(pl.typeId);
    }

    /* ---------- camera ---------- */

    safeArea() {
      const dpr = this.dpr;
      const W = this.pipeline.screenW;
      const H = this.pipeline.screenH;
      // The trailer hides the HUD: frame on the whole screen.
      if (this.trailerMode) return { x: 0, y: 0, w: W, h: H };
      const right = document.getElementById('right');
      const rw = right ? right.getBoundingClientRect().width : 0;
      const leftPanel = document.getElementById('left');
      const left = (leftPanel ? leftPanel.getBoundingClientRect().right + 12 : 16) * dpr;
      const rightPad = (rw ? rw + 24 : 16) * dpr;
      const topbar = document.getElementById('topbar');
      const top = (topbar ? topbar.getBoundingClientRect().bottom + 12 : 64) * dpr;
      const bottom = (this.zoomClass === 'ship' ? 140 : 16) * dpr;
      return { x: left, y: top, w: Math.max(100, W - left - rightPad), h: Math.max(100, H - top - bottom) };
    }

    /* Zoom ladder for the current screen: integer detail scales, then the zoomed-out levels. */
    computeLevels() {
      const W = this.pipeline.screenW || window.innerWidth;
      const min = Math.max(1, Math.floor(W / 1100));
      const max = Math.max(min + 1, Math.min(4, Math.floor(W / 400)));
      const far = Math.max(1, Math.round(W / 960));
      const levels = [];
      for (let s = max + 2; s >= Math.max(1, min - 1); s--) levels.push({ u: I.P.HW, scale: s });
      for (const u of FAR_U) levels.push({ u, scale: far });
      const keep = this.levels && this.levels[this.cam.lvl];
      this.levels = levels;
      if (keep) {
        const i = levels.findIndex((l) => l.u === keep.u && l.scale === keep.scale);
        this.cam.lvl = i >= 0 ? i : clamp(this.cam.lvl, 0, levels.length - 1);
      }
    }

    levelIndex(u) {
      const i = this.levels.findIndex((l) => l.u === u);
      return i >= 0 ? i : this.levels.length - 1;
    }

    /* Switches zoom level, keeping the ship-frame point under the anchor (screen px) in place. */
    setLevel(i, anchor, source) {
      const ni = clamp(i, 0, this.levels.length - 1);
      if (ni === this.cam.lvl) return false;
      const W = this.pipeline.screenW;
      const H = this.pipeline.screenH;
      const ax = anchor ? anchor[0] : W / 2;
      const ay = anchor ? anchor[1] : H / 2;
      const P0 = this.proj;
      const s0 = this.level.scale;
      const c0 = this.camPx();
      const under = P0.cellAt(c0[0] + (ax - W / 2) / s0, c0[1] + (ay - H / 2) / s0, 0);
      const from = this.level;
      this.cam.lvl = ni;
      this.proj = I.proj(this.level.u);
      const P1 = this.proj;
      const s1 = this.level.scale;
      const ux = P1.ix(under.gx, under.gy) - (ax - W / 2) / s1;
      const uy = P1.iy(under.gx, under.gy, 0) - (ay - H / 2) / s1;
      const c = P1.cellAt(ux, uy, 0);
      this.cam.gx = this.cam.tgx = c.gx;
      this.cam.gy = this.cam.tgy = c.gy;
      this.pipeline.resize(W, H, s1);
      if (from.u !== this.level.u) {
        // Leaving the detail scale cancels placement; the build bar returns when zooming back in.
        if (!this.detail) this.cancelPlacement('zoom');
        this.hover = null;
      }
      log.info('zoom', { lvl: ni, u: this.level.u, scale: s1, source });
      return true;
    }

    /*
     * Wheel zoom. Zooming never stops the camera following the ship (only panning does): while it
     * follows, the zoomed-out levels zoom about the ship; the detail levels zoom toward the cursor.
     */
    zoomBy(dir, anchor, source) {
      const next = clamp(this.cam.lvl - dir, 0, this.levels.length - 1);
      const far = this.levels[next].u < I.P.HW;
      if (this.setLevel(next, this.cam.follow && far ? null : anchor, source)) this.cam.auto = false;
    }

    /* Camera center in projection pixels. */
    camPx() {
      return [this.proj.ix(this.cam.gx, this.cam.gy), this.proj.iy(this.cam.gx, this.cam.gy, 0)];
    }

    /* Best detail level and center that frame the ship inside the HUD-free area. */
    computeFit() {
      const P = I.proj(I.P.HW);
      const b = this.worldView.shipBounds(P);
      const pad = 8;
      const bw = b.x1 - b.x0 + pad * 2;
      const bh = b.y1 - b.y0 + pad * 2;
      const W = this.pipeline.screenW;
      const H = this.pipeline.screenH;
      const area = this.safeArea();
      const detailLevels = this.levels.map((l, i) => ({ l, i })).filter((x) => x.l.u === I.P.HW);
      // Default fit stays within the classic range (scale <= 4); wheel zoom reaches further in.
      let pick = detailLevels.find((x) => x.l.scale <= 4 && bw * x.l.scale <= area.w && bh * x.l.scale <= area.h) || detailLevels[detailLevels.length - 1];
      let a = area;
      if (pick.l.scale < 2) {
        const two = detailLevels.find((x) => x.l.scale === 2);
        if (two && (b.x1 - b.x0) * 2 <= W && (b.y1 - b.y0) * 2 <= H) {
          pick = two;
          a = { x: 0, y: 0, w: W, h: H };
        }
      }
      const s = pick.l.scale;
      const offX = (a.x + a.w / 2 - W / 2) / s;
      const offY = (a.y + a.h / 2 - H / 2) / s;
      const c = P.cellAt((b.x0 + b.x1) / 2 - offX, (b.y0 + b.y1) / 2 - offY, 0);
      return { lvl: pick.i, gx: c.gx, gy: c.gy };
    }

    /* Fits the ship (the SHIP preset); the camera then follows it. */
    fitView(source, snap) {
      const f = this.computeFit();
      if (f.lvl !== this.cam.lvl) {
        this.cam.lvl = f.lvl;
        this.proj = I.proj(this.level.u);
        this.pipeline.resize(this.pipeline.screenW, this.pipeline.screenH, this.level.scale);
      }
      this.cam.auto = true;
      this.cam.follow = true;
      this.cam.tgx = f.gx;
      this.cam.tgy = f.gy;
      if (snap) {
        this.cam.gx = f.gx;
        this.cam.gy = f.gy;
      }
      if (source !== 'auto') log.info('fit-view', { source, lvl: this.cam.lvl, scale: this.level.scale });
    }

    /* Zoom presets: 'ship' (fit), 'local' (the ship among nearby bodies), 'region' (the whole Rim). */
    zoomPreset(name, source, snap) {
      if (name === 'ship') return this.fitView(source, snap);
      const W = this.pipeline.screenW;
      const H = this.pipeline.screenH;
      let lvl = this.levelIndex(16);
      if (name === 'region') {
        const area = this.safeArea();
        lvl = this.levels.length - 1;
        for (let i = 0; i < this.levels.length; i++) {
          const l = this.levels[i];
          if (l.u >= 1) continue;
          const b = this.worldView.regionBounds(I.proj(l.u));
          if ((b.x1 - b.x0) * l.scale <= area.w && (b.y1 - b.y0) * l.scale <= area.h) {
            lvl = i;
            break;
          }
        }
      }
      this.cam.lvl = lvl;
      this.proj = I.proj(this.level.u);
      this.pipeline.resize(W, H, this.level.scale);
      this.cancelPlacement('zoom');
      this.cam.auto = false;
      if (name === 'region') {
        this.cam.follow = false;
        const b = this.worldView.regionBounds(this.proj);
        const area = this.safeArea();
        const s = this.level.scale;
        const c = this.proj.cellAt((b.x0 + b.x1) / 2 - (area.x + area.w / 2 - W / 2) / s, (b.y0 + b.y1) / 2 - (area.y + area.h / 2 - H / 2) / s, 0);
        this.cam.tgx = c.gx;
        this.cam.tgy = c.gy;
      } else {
        this.cam.follow = true;
        const b = this.game.ship.bounds();
        this.cam.tgx = (b.minX + b.maxX + 1) / 2;
        this.cam.tgy = (b.minY + b.maxY + 1) / 2;
      }
      if (snap) {
        this.cam.gx = this.cam.tgx;
        this.cam.gy = this.cam.tgy;
      }
      log.info('zoom-preset', { name, lvl, u: this.level.u, source });
    }

    /*
     * The camera lives in the ship frame. At the detail levels it stays with the ship; zoomed out,
     * a free (non-following) camera is carried from the last pose to the current one so it stays
     * over the same patch of space while the ship moves and turns.
     */
    updateCamera(dt) {
      const cam = this.cam;
      const pose = this.game.nebula.pose();
      const last = cam.pose;
      if (last && !cam.follow && !cam.auto && !this.detail && (last.x !== pose.x || last.y !== pose.y || last.heading !== pose.heading)) {
        const carry = (gx, gy) => {
          const [wx, wy] = World.toWorld(gx, gy, last);
          return World.toShip(wx, wy, pose);
        };
        [cam.gx, cam.gy] = carry(cam.gx, cam.gy);
        [cam.tgx, cam.tgy] = carry(cam.tgx, cam.tgy);
      }
      cam.pose = pose;
      if (cam.auto && this.detail) {
        const f = this.computeFit();
        if (f.lvl !== cam.lvl) {
          cam.lvl = f.lvl;
          this.proj = I.proj(this.level.u);
          log.info('auto-rescale', { lvl: cam.lvl, scale: this.level.scale });
        }
        cam.tgx = f.gx;
        cam.tgy = f.gy;
      } else if (cam.follow && !this.detail) {
        const b = this.game.ship.bounds();
        cam.tgx = (b.minX + b.maxX + 1) / 2;
        cam.tgy = (b.minY + b.maxY + 1) / 2;
      }
      if (this.pipeline.scale !== this.level.scale) this.pipeline.resize(this.pipeline.screenW, this.pipeline.screenH, this.level.scale);
      const k = 1 - Math.exp(-dt * 3.2);
      cam.gx += (cam.tgx - cam.gx) * k;
      cam.gy += (cam.tgy - cam.gy) * k;
    }

    screenToWorld(sx, sy) {
      const W = this.pipeline.screenW;
      const H = this.pipeline.screenH;
      const s = this.level.scale;
      const [cx, cy] = this.camPx();
      return [cx + (sx - W / 2) / s, cy + (sy - H / 2) / s];
    }

    worldToCss(wx, wy) {
      const W = this.pipeline.screenW;
      const H = this.pipeline.screenH;
      const s = this.level.scale;
      const [cx, cy] = this.camPx();
      return [((wx - cx) * s + W / 2) / this.dpr, ((wy - cy) * s + H / 2) / this.dpr];
    }

    /* World point (region coordinates) on the debris plane under a view-pixel point. */
    viewToWorld(wx, wy) {
      const c = this.proj.cellAt(wx, wy, SS.SpaceView.PLANE_Z);
      return World.toWorld(c.gx, c.gy, this.game.nebula.pose());
    }

    /* ---------- input ---------- */

    onResize() {
      this.dpr = Math.min(window.devicePixelRatio || 1, 2);
      const W = Math.round(window.innerWidth * this.dpr);
      const H = Math.round(window.innerHeight * this.dpr);
      this.pipeline.screenW = W;
      this.pipeline.screenH = H;
      this.computeLevels();
      this.proj = I.proj(this.level.u);
      this.pipeline.resize(W, H, this.level.scale);
      if (this.cam.auto) this.fitView('resize', true);
    }

    bindInput() {
      window.addEventListener('resize', () => this.onResize());
      const cv = this.canvas;
      cv.addEventListener('contextmenu', (e) => e.preventDefault());
      cv.addEventListener('mousemove', (e) => {
        this.mouse.x = e.clientX;
        this.mouse.y = e.clientY;
        this.mouse.inside = true;
        if (this.drag) {
          const s = this.level.scale;
          const dx = ((e.clientX - this.drag.x) * this.dpr) / s;
          const dy = ((e.clientY - this.drag.y) * this.dpr) / s;
          if (Math.abs(e.clientX - this.drag.sx) + Math.abs(e.clientY - this.drag.sy) > 4) this.drag.moved = true;
          if (this.drag.moved) {
            const [cx, cy] = this.camPx();
            const c = this.proj.cellAt(cx - dx, cy - dy, 0);
            this.cam.gx = this.cam.tgx = c.gx;
            this.cam.gy = this.cam.tgy = c.gy;
            this.cam.auto = false;
            this.cam.follow = false;
            document.body.classList.add('panning');
          }
          this.drag.x = e.clientX;
          this.drag.y = e.clientY;
        }
        this.updateHover();
      });
      cv.addEventListener('mouseleave', () => {
        this.mouse.inside = false;
        this.hover = null;
        this.hud.worldTip(0, 0, null);
      });
      cv.addEventListener('mousedown', (e) => {
        if (e.button === 2) {
          this.onRightClick();
          return;
        }
        this.drag = { x: e.clientX, y: e.clientY, sx: e.clientX, sy: e.clientY, moved: false, button: e.button };
      });
      window.addEventListener('mouseup', (e) => {
        const d = this.drag;
        this.drag = null;
        document.body.classList.remove('panning');
        if (d && !d.moved && d.button === 0 && e.target === cv) this.onClick();
      });
      cv.addEventListener(
        'wheel',
        (e) => {
          e.preventDefault();
          this.zoomBy(e.deltaY < 0 ? 1 : -1, [e.clientX * this.dpr, e.clientY * this.dpr], 'wheel');
        },
        { passive: false }
      );
      window.addEventListener('keydown', (e) => this.onKey(e));
    }

    onClick() {
      if (this.placement && this.detail) {
        this.placeHovered();
        return;
      }
      const hit = this.worldView.pick(this.mouse.wx, this.mouse.wy);
      if (hit && hit.kind === 'ship') {
        this.fitView('click-ship');
        return;
      }
      this.selection = hit;
      if (hit) log.info('select', { kind: hit.kind, id: hit.id, source: 'click' });
    }

    /*
     * Right-click: cancels placement; otherwise flies there. A field or body under the cursor
     * becomes a named course (bodies get a stand-off point lasers can reach); open space becomes a
     * waypoint. Right-clicking the ship itself does nothing.
     */
    onRightClick() {
      if (this.cancelPlacement('right-click')) return;
      const hit = this.worldView.pick(this.mouse.wx, this.mouse.wy);
      let r;
      if (hit && (hit.kind === 'field' || hit.kind === 'body')) r = this.game.setCourseTo(hit, 'right-click');
      else if (hit) return;
      else {
        const [x, y] = this.viewToWorld(this.mouse.wx, this.mouse.wy);
        r = this.game.setCourse(x, y, {}, 'right-click');
      }
      if (r && !r.ok) this.hud.toast(r.reason);
      else this.hud.pingCourse();
    }

    onKey(e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT')) return;
      const k = e.key;
      if (k === 'Escape') {
        if (this.hud.closeModal()) return;
        if (this.cancelPlacement('escape')) return;
        if (this.selection) {
          this.selection = null;
          return;
        }
        this.hud.openMenu();
        return;
      }
      if (!this.hud.el.modal.hidden) return;
      if (k === ' ') {
        e.preventDefault();
        this.setSpeed(this.speed === 0 ? this.lastSpeed || 1 : 0, 'key');
        return;
      }
      if (k === 'Tab') {
        e.preventDefault();
        this.zoomPreset(this.detail ? 'region' : 'ship', 'key');
        return;
      }
      if (k === '1' || k === '2' || k === '3') return this.setSpeed([1, 2, 4][parseInt(k, 10) - 1], 'key');
      if (k === 'PageUp' || k === ']') {
        e.preventDefault();
        return this.setDeck(this.viewDeck + 1, 'key');
      }
      if (k === 'PageDown' || k === '[') {
        e.preventDefault();
        return this.setDeck(this.viewDeck - 1, 'key');
      }
      const lower = k.toLowerCase();
      if (lower === 'f') return this.fitView('key');
      if (lower === 'j') return this.hud.openResearch();
      if (lower === 'z') return this.hud.command.open();
      if (lower === 'b' && e.shiftKey) {
        const r = this.game.harvest.setOrder('boost', 'key');
        if (!r.ok) this.hud.toast(r.reason);
        return;
      }
      if (lower === 'x') {
        this.game.allStop('key');
        return;
      }
      if (lower === 'k') {
        const r = this.game.nebula.setProspect(!this.game.state.nebula.ship.prospect, 'key');
        if (!r.ok) this.hud.toast(r.reason);
        return;
      }
      if (k === '+' || k === '=') return this.zoomBy(1, null, 'key');
      if (k === '-' || k === '_') return this.zoomBy(-1, null, 'key');
      for (const t of D.ROOM_TYPES) {
        if (t.buildable && t.key && t.key.toLowerCase() === lower) {
          this.togglePlacement(t.id, 'key');
          return;
        }
      }
    }

    updateHover() {
      const [wx, wy] = this.screenToWorld(this.mouse.x * this.dpr, this.mouse.y * this.dpr);
      this.mouse.wx = wx;
      this.mouse.wy = wy;
      const pl = this.placement;
      if (pl && this.detail) {
        pl.hover = null;
        if (!this.mouse.inside) return;
        const type = D.TYPE[pl.typeId];
        const cell = this.shipView.cellAt(wx, wy, pl.deck);
        const gx = Math.floor(cell.gx);
        const gy = Math.floor(cell.gy);
        let best = null;
        let bestD = Infinity;
        for (const c of pl.cands) {
          if (gx < c.x || gx >= c.x + type.w || gy < c.y || gy >= c.y + type.h) continue;
          const d = Math.hypot(c.x + type.w / 2 - cell.gx, c.y + type.h / 2 - cell.gy);
          if (d < bestD) {
            bestD = d;
            best = c;
          }
        }
        if (best) pl.hover = Object.assign({ ok: true }, best);
        else {
          const x = gx - Math.floor((type.w - 1) / 2);
          const y = gy - Math.floor((type.h - 1) / 2);
          const chk = this.game.ship.check(pl.typeId, x, y, pl.deck);
          pl.hover = { x, y, ok: false, reason: chk.ok ? 'not a valid spot' : chk.reason };
        }
      }
    }

    /* ---------- frame ---------- */

    frame(now) {
      const rawDt = (now - this.last) / 1000;
      this.last = now;
      this.advance(clamp(rawDt, 0, 0.1));
      this.trackPerf(rawDt * 1000);
    }

    /*
     * One frame under an external clock (clock=manual): advances everything by exactly dt seconds.
     * render: false skips only the drawing and compositing (fast-forwarding a recording to a
     * mid-shot start), leaving every simulation, view and random-number update identical.
     */
    step(dt, opts = {}) {
      this.advance(clamp(dt, 0, 0.1), opts.render !== false);
    }

    /* Simulates (dt times the speed, in fixed sub-steps), updates the views, camera and HUD, and renders. */
    advance(dt, render = true) {
      try {
        this.time += dt;
        const g = this.game;
        let sim = Math.min(dt, 0.05) * this.speed;
        let steps = 0;
        while (sim > 1e-6 && steps < 10) {
          const s = Math.min(MAX_STEP, sim);
          g.tick(s);
          sim -= s;
          steps++;
        }
        this.fade = Math.min(1, this.fade + dt * 4);
        const V = this.worldView;
        this.shipView.sync();
        this.shipView.update(this.speed > 0 ? dt : 0);
        V.update(this.speed > 0 ? dt : 0);
        this.updateCamera(dt);
        this.updateHover();
        if (this.mouse.inside && !this.drag && !(this.placement && this.detail)) {
          const hit = V.pick(this.mouse.wx, this.mouse.wy);
          this.hover = hit;
          document.body.classList.toggle('hovering', !!hit);
          this.hud.worldTip(this.mouse.x, this.mouse.y, hit);
        } else {
          this.hud.worldTip(0, 0, null);
        }

        if (render) {
          const P = this.pipeline;
          const s = this.level.scale;
          const [ccx, ccy] = this.camPx();
          const ox = ccx - P.screenW / (2 * s);
          const oy = ccy - P.screenH / (2 * s);
          const view = { ox: Math.floor(ox), oy: Math.floor(oy), fx: ox - Math.floor(ox), fy: oy - Math.floor(oy), cx: ccx, cy: ccy, w: P.bw, h: P.bh };
          const post = V.post(view, this.time);
          post.grade.exposure *= 0.15 + 0.85 * this.fade;
          P.beginFrame(view, V.ambient(this.time), post.useNormals);
          V.draw(P.layers, view, this.time);
          if (this.placement && this.detail) this.shipView.drawPlacement(P.layers, view, this.time, this.placement);
          P.render('world', post, this.time);
        }
        this.hud.update(dt);
      } catch (err) {
        this.reportError(err);
      }
    }

    reportError(err) {
      this.errorCount += 1;
      const key = err.message;
      const n = (this.errors.get(key) || 0) + 1;
      this.errors.set(key, n);
      if (n === 1 || n % 300 === 0) log.error('frame-error', { message: err.message, stack: err.stack, occurrences: n, zoom: this.zoomClass });
      if (this.errorCount === 120) {
        this.save('error');
        this.hud.fatal('The game keeps failing: ' + err.message + '. Your progress was saved. Use EXPORT LOGS from the menu for details.');
        SS.log.flush();
      }
    }

    trackPerf(ms) {
      const f = this.frameStats;
      f.n += 1;
      f.sum += ms;
      f.worst = Math.max(f.worst, ms);
      f.samples.push(ms);
      const now = performance.now();
      if (now - f.lastReport > 30000) {
        f.samples.sort((a, b) => a - b);
        const p95 = f.samples[Math.floor(f.samples.length * 0.95)] || 0;
        const g = this.game;
        log.info('perf', {
          fps: Math.round((f.n / (now - f.lastReport)) * 1000),
          avgMs: Math.round((f.sum / f.n) * 10) / 10,
          p95Ms: Math.round(p95 * 10) / 10,
          worstMs: Math.round(f.worst),
          zoom: this.zoomClass,
          u: this.level.u,
          rooms: g.ship.rooms.length,
          crew: g.state.crew.length,
          moths: g.state.combat.creatures.length,
          speed: this.speed,
          buffer: [this.pipeline.bw, this.pipeline.bh],
          scale: this.level.scale,
        });
        f.n = 0;
        f.sum = 0;
        f.worst = 0;
        f.samples = [];
        f.lastReport = now;
      }
    }

    /* ---------- developer hooks (?dev=1) ---------- */

    installDev() {
      const app = this;
      SS.dev = {
        give(res, n) {
          const s = app.game.state.stock;
          if (res === 'all') for (const k of D.RES) s[k] += n;
          else s[res] = (s[res] || 0) + n;
          log.info('dev-give', { res, n });
        },
        wave() {
          app.game.combat.announce('dev');
        },
        ff(sec) {
          app.fastForward(sec);
        },
        reveal() {
          for (const s of Object.values(app.game.state.nebula.fields)) s.discovered = true;
        },
        tech(id) {
          app.game.research.complete(id);
        },
        place(type, x, y, d) {
          const r = app.game.ship.place(type, x, y, d, { instant: true, source: 'dev' });
          app.game.crew.assignBeds();
          return r.ok ? r.room.id : r.reason;
        },
        recruit() {
          app.game.recruits.st.timer = 1e9;
          return app.game.recruits.status();
        },
        /* Launches the first ready pod at a lode id ("kessler:L0"). */
        deploy(lodeId) {
          const pod = app.game.outposts.readyPods()[0];
          return pod ? app.game.launchPod(pod.id, lodeId, 'dev') : { ok: false, reason: 'no ready pod' };
        },
        /* Course to a field id, or to world coordinates. */
        course(a, b) {
          return typeof a === 'string' ? app.game.setCourseTo({ kind: 'field', id: a }, 'dev') : app.game.setCourse(a, b, {}, 'dev');
        },
        teleport(x, y, heading) {
          const sh = app.game.state.nebula.ship;
          sh.x = x;
          sh.y = y;
          if (heading !== undefined) sh.heading = heading;
          sh.course = null;
          sh.v = 0;
          return [sh.x, sh.y];
        },
        zoom(name) {
          app.zoomPreset(name, 'dev', true);
        },
        level(i) {
          app.setLevel(i, null, 'dev');
          app.cam.auto = false;
        },
        save() {
          return app.save('dev');
        },
      };
      log.info('dev-enabled');
    }
  }

  window.addEventListener('DOMContentLoaded', () => {
    try {
      const app = new App();
      SS.app = app;
      // Let the loading overlay paint before the synchronous shader compile blocks the thread.
      requestAnimationFrame(() =>
        setTimeout(() => {
          try {
            app.start();
          } catch (err) {
            log.error('startup-failed', { message: err.message, stack: err.stack });
            const el = document.getElementById('fatal');
            el.textContent = 'Startup failed: ' + err.message;
            el.hidden = false;
          }
        }, 30)
      );
    } catch (err) {
      log.error('startup-failed', { message: err.message, stack: err.stack });
      const el = document.getElementById('fatal');
      el.textContent = 'Startup failed: ' + err.message;
      el.hidden = false;
    }
  });
})();
