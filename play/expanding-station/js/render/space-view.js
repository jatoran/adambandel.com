/*
 * Space view: everything outside the hull, drawn in the same projection as the ship.
 *
 * World points become ship-frame grid coordinates through the ship's pose (World.toShip) and are
 * projected with Iso.proj(u) for the current zoom level, so the region streams past and turns
 * around the ship exactly like the background shader. Bodies float below the deck plane and draw
 * before the ship; craft and structures above the plane draw before or after it by depth.
 *
 * Level of detail by u (px per cell):
 *   u >= 8   bodies as shaded sprites (cached per kind, size, variant, u and pitch), lodes with
 *            glowing veins, outposts as structures, wrecks, freighters and pods as sprites, laser
 *            beams with sparks and chunks, shatter debris.
 *   u = 4    the same bodies small, craft as small lit hulls.
 *   u <= 2   the chart: field glyphs instead of bodies, field rings, outposts and lodes as icons,
 *            freighter dots and trails, the sensor ring.
 * The course line and destination marker and the selection ring are drawn at every level.
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const I = SS.Iso;
  const World = SS.World;
  const SP = SS.Sprites;
  const { clamp, lerp, rgba, mix, shade, hash, rng, TAU, hex2rgb } = SS.util;
  const log = SS.log.child('render.space');

  // The debris plane the background shader samples; bodies float around it.
  const PLANE_Z = -50;
  const CHART_U = 2;
  const SPRITE_BUDGET_MS = 6;
  const SPRITE_CACHE_MAX = 900;
  const BAYER4 = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);

  const RAMPS = {
    rock: ['#141522', '#2c2e44', '#55586f', '#8d90a8', '#c4c6d8'],
    scrap: ['#15161e', '#30334a', '#5e6278', '#9a9eb4', '#d4d7e4'],
    ice: ['#0f2236', '#28567e', '#5a98c8', '#a6daf4', '#eefbff'],
    lode: ['#120f1a', '#2a2436', '#4e465e', '#837b96', '#b8b0c8'],
  };
  const RAMP_RGB = Object.fromEntries(Object.entries(RAMPS).map(([k, v]) => [k, v.map(hex2rgb)]));
  const RES_GLOW = { ore: '#ffb347', ice: '#8fe6ff', gas: '#ff9a4a', lumen: '#6affd0' };
  const LIGHT = (() => {
    const l = [-0.45, -0.72, 0.56];
    const n = Math.hypot(...l);
    return l.map((v) => v / n);
  })();

  class SpaceView {
    constructor(app) {
      this.app = app;
      this.sprites = new Map();
      this.particles = [];
      this.receipts = [];
      this.trails = new Map();
      this.lp = new SS.LightPainter();
      this.visible = [];
      this.frameInfo = null;
      this.genMs = 0;
      this.genSkipped = 0;
    }

    get game() {
      return this.app.game;
    }

    reset() {
      this.particles.length = 0;
      this.receipts.length = 0;
      this.trails.clear();
      this.visible = [];
    }

    /* ---------- frames ---------- */

    pose() {
      return this.game.nebula.pose();
    }

    /* Projected buffer position of a world point at height z. */
    px(P, pose, wx, wy, z) {
      const [gx, gy] = World.toShip(wx, wy, pose);
      return [P.ix(gx, gy), P.iy(gx, gy, z), gx, gy];
    }

    /* World circle covering the view on the debris plane. */
    viewCircle(P, pose, view) {
      const pts = [
        [view.ox, view.oy],
        [view.ox + view.w, view.oy],
        [view.ox, view.oy + view.h],
        [view.ox + view.w, view.oy + view.h],
      ].map(([x, y]) => {
        const c = P.cellAt(x, y, PLANE_Z);
        return World.toWorld(c.gx, c.gy, pose);
      });
      const cx = pts.reduce((a, p) => a + p[0], 0) / 4;
      const cy = pts.reduce((a, p) => a + p[1], 0) / 4;
      const r = Math.max(...pts.map((p) => Math.hypot(p[0] - cx, p[1] - cy)));
      // Bodies sit above and below the plane, which shifts them on screen by up to ~60 z units.
      return { x: cx, y: cy, r: r + (80 * P.kz) / P.hh + 4 };
    }

    /* ---------- update ---------- */

    update(dt) {
      const g = this.game;
      for (const fx of g.harvest.drainFx()) {
        if (fx.type === 'shatter') this.shatter(fx);
        if (fx.type === 'pickup') {
          const r = this.receipts.find((p) => p.res === fx.res && p.life > 0.7);
          if (r) r.amount += fx.amount;
          else this.receipts.push({ ...fx, life: 1.4 });
        }
      }
      for (const p of this.receipts) p.life -= dt;
      this.receipts = this.receipts.filter((p) => p.life > 0).slice(-8);
      // Sparks at the cut and chunks flying back to the laser, in ship-frame coordinates.
      const t = g.state.time;
      const pose = this.pose();
      for (const room of g.ship.rooms) {
        if (room.type !== 'laser' || room.beam !== 'cut' || !room.target) continue;
        const b = g.world.body(room.target);
        if (!b) continue;
        const [wx, wy] = g.world.pos(b, t);
        const [gx, gy] = World.toShip(wx, wy, pose);
        const h = g.harvest.head(room);
        const tz = b.z + this.bodyR(b) * World.TOP_Z * 0.3;
        if (Math.random() < dt * 22) {
          const a = Math.random() * TAU;
          this.particles.push({ frame: 'ship', x: gx, y: gy, z: tz, vx: Math.cos(a) * 1.2, vy: Math.sin(a) * 1.2, vz: 20 + Math.random() * 30, life: 0.35, max: 0.35, color: Math.random() < 0.5 ? '#fff4d0' : RES_GLOW[b.res] || '#ffb347', size: 1, glow: true });
        }
      }
      const keep = [];
      for (const p of this.particles) {
        p.life -= dt;
        if (p.life <= 0) continue;
        if (!p.chunk) p.vz -= (p.g || 0) * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        keep.push(p);
      }
      this.particles = keep.length > 1500 ? keep.slice(keep.length - 1500) : keep;
    }

    shatter(fx) {
      const n = Math.round(10 + fx.r * 18);
      const col = RES_GLOW[World.KINDS[fx.kind].res] || '#ffffff';
      for (let i = 0; i < n; i++) {
        const a = Math.random() * TAU;
        const s = 0.6 + Math.random() * 2.2;
        this.particles.push({ frame: 'world', x: fx.x, y: fx.y, z: fx.z, vx: Math.cos(a) * s, vy: Math.sin(a) * s, vz: (Math.random() - 0.3) * 40, life: 0.8 + Math.random() * 0.9, max: 1.7, color: i % 3 ? '#8d90a8' : col, size: i % 4 ? 1 : 2, glow: i % 3 === 0, g: 10 });
      }
    }

    /* ---------- bodies ---------- */

    /* Current radius of a body: mined bodies shrink as they are cut. */
    bodyR(b) {
      if (!World.MINABLE.has(b.kind)) return b.r;
      const left = this.game.harvest.left(b);
      return b.r * (0.45 + 0.55 * Math.sqrt(clamp(left / Math.max(1, b.amt), 0, 1)));
    }

    spriteKey(b, r, u) {
      const variant = b.kind === 'lode' ? b.id : b.seed % 5;
      return `${b.kind}:${Math.round(r * 10)}:${variant}:${u}:${I.P.version}:${b.res || ''}`;
    }

    sprite(b, r, u, budget) {
      const key = this.spriteKey(b, r, u);
      let s = this.sprites.get(key);
      if (s) {
        // Refresh LRU order.
        this.sprites.delete(key);
        this.sprites.set(key, s);
        return s;
      }
      if (performance.now() > budget) {
        this.genSkipped += 1;
        return null;
      }
      const t0 = performance.now();
      try {
        s = this.buildSprite(b, r, u);
      } catch (err) {
        log.error('sprite-failed', { kind: b.kind, r, u, message: err.message, stack: err.stack });
        s = null;
      }
      this.genMs += performance.now() - t0;
      if (!s) return null;
      this.sprites.set(key, s);
      if (this.sprites.size > SPRITE_CACHE_MAX) this.sprites.delete(this.sprites.keys().next().value);
      return s;
    }

    buildSprite(b, r, u) {
      const R = Math.max(1.5, r * u * 1.3);
      const pad = b.kind === 'crystal' ? R * 1.8 : b.kind === 'lode' && b.res === 'lumen' ? R * 1.2 : 3;
      const w = Math.ceil(R * 2 + 6);
      const h = Math.ceil(R * 2 + 6 + pad);
      const cx = w / 2;
      const cy = h - R - 3;
      const alb = SS.makeCanvas(w, h);
      const emit = SS.makeCanvas(w, h);
      const A = new SS.Painter(alb.ctx);
      const E = new SS.Painter(emit.ctx);
      const kind = b.kind;
      if (kind === 'crystal') paintCrystals(A, E, cx, cy, R, b.seed);
      else if (kind === 'scrap') paintScrap(A, E, cx, cy, R, b.seed);
      else {
        const ramp = kind === 'ice' || kind === 'comet' ? 'ice' : kind === 'lode' ? 'lode' : 'rock';
        paintLump(alb.ctx, cx, cy, R, b.seed, RAMP_RGB[ramp], w, h);
        if (kind === 'ice' || kind === 'comet') {
          const rr = rng(b.seed + 3);
          for (let i = 0; i < Math.max(1, R / 4); i++) E.px(cx + (rr() - 0.6) * R * 1.1, cy + (rr() - 0.6) * R * 0.9, '#bff4ff');
        }
        if (kind === 'lode') paintVeins(A, E, cx, cy, R, b);
      }
      return { alb: alb.canvas, emit: emit.canvas, mask: SS.makeMask(alb.canvas), w, h, cx, cy, R };
    }

    /* ---------- drawing ---------- */

    /*
     * Prepares a frame: projection, visible bodies sorted back to front, and which craft are in
     * front of the ship. Called once per frame before drawUnder / drawOver.
     */
    prepare(view, P) {
      const g = this.game;
      const pose = this.pose();
      const t = g.state.time;
      const circle = this.viewCircle(P, pose, view);
      const list = [];
      if (P.u > CHART_U) {
        for (const b of g.world.near(circle.x, circle.y, circle.r)) {
          if (b.fid && !g.state.nebula.fields[b.fid].discovered) continue;
          if (g.harvest.depleted(b)) continue;
          const [wx, wy] = g.world.pos(b, t);
          const [sx, sy, gx, gy] = this.px(P, pose, wx, wy, b.z);
          const r = this.bodyR(b);
          const R = r * P.u * 1.3 + 8;
          if (sx + R < view.ox || sx - R > view.ox + view.w || sy + R * 2.6 < view.oy || sy - R > view.oy + view.h) continue;
          list.push({ b, wx, wy, sx, sy, gx, gy, r, depth: gx + gy + b.z / 22 });
        }
        list.sort((a, c) => a.depth - c.depth);
      }
      const ship = g.ship.bounds();
      this.frameInfo = { P, pose, t, circle, front: ship.maxX + ship.maxY + 2, view };
      this.visible = list;
      // Sprite cache diagnostics every 30 s of app time.
      if (this.app.time - (this.lastStats || 0) > 30) {
        this.lastStats = this.app.time;
        log.info('sprite-stats', { cached: this.sprites.size, genMs: Math.round(this.genMs), deferred: this.genSkipped, visible: list.length, u: P.u });
        this.genMs = 0;
        this.genSkipped = 0;
      }
    }

    drawUnder(L, view, t, P) {
      const g = this.game;
      this.prepare(view, P);
      const F = this.frameInfo;
      const A = new SS.Painter(L.alb.ctx);
      const E = new SS.Painter(L.emit.ctx);
      const Lc = L.light.ctx;
      const chart = P.u <= CHART_U;
      if (chart || P.u <= 4) this.drawFieldRings(E, P, F.pose, t, chart);
      if (chart) {
        this.drawCurrentsChart(E, P, F.pose, t);
        this.drawSensorRing(E, P, F.pose, t);
      }
      this.drawCourse(E, P, F.pose, t, 'under');
      if (chart) {
        for (const f of D.REGION.fields) if (g.state.nebula.fields[f.id].discovered) this.drawGlyph(A, E, P, F.pose, f, t);
      } else {
        const budget = performance.now() + SPRITE_BUDGET_MS;
        for (const v of this.visible) this.drawBody(A, E, Lc, L, v, P, t, budget);
      }
      this.drawOutposts(A, E, Lc, P, F.pose, t, false);
      this.drawCraft(A, E, Lc, P, F.pose, t, false);
    }

    drawOver(L, view, t, P) {
      const A = new SS.Painter(L.alb.ctx);
      const E = new SS.Painter(L.emit.ctx);
      const Lc = L.light.ctx;
      const F = this.frameInfo;
      if (!F) return;
      this.drawOutposts(A, E, Lc, P, F.pose, t, true);
      this.drawCraft(A, E, Lc, P, F.pose, t, true);
      if (P.u > CHART_U) this.drawBeams(E, Lc, P, F.pose, t);
      this.drawParticles(A, E, P, F.pose);
      if (P.u > CHART_U) this.drawCargo(A, E, P, F.pose);
      this.drawCourse(E, P, F.pose, t, 'over');
      this.drawSelection(E, P, F.pose, t);
    }

    drawBody(A, E, Lc, L, v, P, t, budget) {
      const { b } = v;
      if (b.kind === 'wreck') return this.drawWreck(A, E, Lc, v, P, t);
      if (b.kind === 'capsule') return this.drawCapsule(A, E, Lc, v, P, t);
      const s = this.sprite(b, v.r, P.u, budget);
      const x = Math.round(v.sx);
      const y = Math.round(v.sy);
      if (!s) {
        // Placeholder while the sprite is generated on a later frame.
        const R = Math.max(1, v.r * P.u * 1.3);
        A.ellipse(x, y, R, R * 0.9, '#2c2e44');
        E.ellipse(x, y, R, R * 0.9, '#000');
        return;
      }
      L.alb.ctx.drawImage(s.alb, x - s.cx, y - s.cy);
      L.emit.ctx.drawImage(s.mask, x - s.cx, y - s.cy);
      const Ectx = L.emit.ctx;
      Ectx.globalCompositeOperation = 'lighter';
      if (b.kind === 'crystal' || b.kind === 'lode') Ectx.globalAlpha = 0.75 + 0.25 * Math.sin(t * 1.7 + (b.seed % 50));
      Ectx.drawImage(s.emit, x - s.cx, y - s.cy);
      Ectx.globalAlpha = 1;
      Ectx.globalCompositeOperation = 'source-over';
      if (P.u >= 8) this.lp.add(Lc, x - s.R * 0.3, y - s.R * 0.4, s.R * 1.7, [1.05, 1.1, 1.35], 0.55);
      if (b.kind === 'comet') this.drawCometTail(E, v, P, t);
      if (b.kind === 'lode') this.drawLodeMark(E, v, P, t);
      if (World.MINABLE.has(b.kind) && this.game.ship.rooms.some((r) => r.beam === 'cut' && r.target === b.id)) {
        const progress = 1 - this.game.harvest.left(b) / b.amt;
        const w = Math.max(12, v.r * P.u * 1.5), yy = y + s.R + 5;
        A.rect(x - w / 2 - 1, yy - 1, w + 2, 4, '#172129');
        E.rect(x - w / 2, yy, w * progress, 2, RES_GLOW[b.res]);
        if (progress > 0.3) {
          E.line(x - s.R * 0.4, y - s.R * 0.6, x + 1, y, rgba(RES_GLOW[b.res], progress * 0.8));
          E.line(x + 1, y, x - s.R * 0.2, y + s.R * 0.5, rgba(RES_GLOW[b.res], progress * 0.8));
        }
      }
    }

    /* Ion tail pointing away from the region's key star, drawn fresh each frame. */
    drawCometTail(E, v, P, t) {
      const star = D.REGION.stars[0];
      const F = this.frameInfo;
      const dx = v.wx - star[0];
      const dy = v.wy - star[1];
      const l = Math.hypot(dx, dy) || 1;
      const len = v.r * 9;
      const [ex, ey] = this.px(P, F.pose, v.wx + (dx / l) * len, v.wy + (dy / l) * len, v.b.z);
      const n = Math.max(6, Math.round(Math.hypot(ex - v.sx, ey - v.sy) / 1.5));
      for (let i = 1; i <= n; i++) {
        const k = i / n;
        const wob = Math.sin(k * 8 + t * 2) * k * 2;
        const a = (1 - k) * (0.55 + 0.2 * Math.sin(t * 3 + i));
        E.px(lerp(v.sx, ex, k) + wob, lerp(v.sy, ey, k), rgba('#9fe8ff', a));
        if (i % 2 === 0) E.px(lerp(v.sx, ex, k * 0.9), lerp(v.sy, ey, k * 0.9) + 1, rgba('#4aa8ff', a * 0.6));
      }
    }

    /* Unclaimed lodes wear a slow green ring so outpost sites read at a glance. */
    drawLodeMark(E, v, P, t) {
      const g = this.game;
      const o = g.outposts.outpostAt(v.b.id);
      if (o || g.state.nebula.pods.some((p) => p.lodeId === v.b.id)) return;
      const F = this.frameInfo;
      const top = World.topZ(v.b);
      const rr = v.r + 0.9 + 0.15 * Math.sin(t * 2);
      const segs = Math.max(24, Math.round(rr * P.u * 0.8));
      for (let i = 0; i < segs; i++) {
        if ((i + Math.floor(t * 4)) % 3 === 0) continue;
        const a = (i / segs) * TAU;
        const [x, y] = this.px(P, F.pose, v.wx + Math.cos(a) * rr, v.wy + Math.sin(a) * rr, top - 10);
        E.px(x, y, rgba('#7cff9b', 0.55));
      }
    }

    /* ---------- outposts ---------- */

    drawOutposts(A, E, Lc, P, pose, t, front) {
      const g = this.game;
      const F = this.frameInfo;
      const st = g.state.nebula;
      for (const o of st.outposts) {
        const L0 = g.outposts.lode(o.lodeId);
        if (!L0) continue;
        const [sx, sy, gx, gy] = this.px(P, pose, L0.x, L0.y, World.topZ(L0));
        if ((gx + gy > F.front) !== front) continue;
        if (!this.onScreen(sx, sy, 120)) continue;
        if (P.u <= CHART_U) this.drawOutpostIcon(A, E, sx, sy, o, t);
        else this.drawOutpost(A, E, Lc, P, pose, L0, o, t, 1);
      }
      for (const p of st.pods) {
        if (p.phase !== 'deploy') continue;
        const L0 = g.outposts.lode(p.lodeId);
        if (!L0 || P.u <= CHART_U) continue;
        const [, , gx, gy] = this.px(P, pose, L0.x, L0.y, 0);
        if ((gx + gy > F.front) !== front) continue;
        const o = g.outposts.outpostAt(p.lodeId);
        const level = (o ? o.level : 0) + 1;
        const k = clamp(p.t / p.T, 0, 1);
        this.drawOutpost(A, E, Lc, P, pose, L0, { level, res: L0.res, stock: o ? o.stock : 0, id: -p.id, building: k }, t, k);
      }
    }

    onScreen(x, y, pad) {
      const v = this.frameInfo.view;
      return x > v.ox - pad && x < v.ox + v.w + pad && y > v.oy - pad && y < v.oy + v.h + pad;
    }

    /*
     * An outpost on its lode: a platform ringed with lights, a drill (or siphon or harvester) tower,
     * silos whose glow shows the stock, and more modules per level. k < 1 while a pod unfolds.
     */
    drawOutpost(A, E, Lc, P, pose, L0, o, t, k) {
      const top = World.topZ(L0);
      const glow = RES_GLOW[o.res] || '#ffffff';
      const at = (ox, oy) => {
        const [gx, gy] = World.toShip(L0.x + ox, L0.y + oy, pose);
        return [gx, gy];
      };
      const u = P.u;
      const grow = clamp(k, 0, 1);
      // Platform.
      const [pgx, pgy] = at(0, 0);
      pcyl(A, P, pgx, pgy, top - 4, 1.7, 6 * grow, '#5a5e7a', '#33364c', '#7a7e9c');
      if (u >= 8) {
        const segs = 18;
        for (let i = 0; i < segs; i++) {
          const a = (i / segs) * TAU + t * 0.2;
          const [lx, ly] = World.toShip(L0.x + Math.cos(a) * 1.65, L0.y + Math.sin(a) * 1.65, pose);
          if (Math.sin(t * 4 + i * 1.3) > -0.3) E.px(P.ix(lx, ly), P.iy(lx, ly, top + 2 * grow), glow);
        }
      }
      if (grow < 0.35) {
        // Unfolding: a scaffold of light rising from the pod.
        const h = 60 * (grow / 0.35);
        for (let z = 0; z < h; z += Math.max(2, 6 / Math.max(1, u / 8))) E.px(P.ix(pgx, pgy) + Math.sin(z + t * 9) * 3, P.iy(pgx, pgy, top + z), rgba('#9afcff', 0.7));
        return;
      }
      const lvl = o.level;
      const stockK = o.stock !== undefined ? clamp(o.stock / (D.BAL.outpostCap * Math.max(1, lvl)), 0, 1) : 0;
      // Main tower: drill for ore, melter for ice, siphon for gas, harvester for lumen.
      const [dx, dy] = at(-0.5, -0.4);
      const bob = Math.sin(t * (o.res === 'gas' ? 1.5 : 3)) * 3;
      pcyl(A, P, dx, dy, top + 4, 0.32, 44, '#8a8eb0', '#4a4e6a', '#b0b4d0');
      pcyl(A, P, dx, dy, top + 48 + bob, 0.42, 7, '#c8752d', '#7a4418', '#e89a50');
      const tx = P.ix(dx, dy);
      const ty = P.iy(dx, dy, top + 30);
      E.rect(tx - 1, ty - P.zpx(20), 2, Math.max(1, P.zpx(22)), rgba(glow, 0.55 + 0.45 * Math.sin(t * 5)));
      Lc && this.lp.add(Lc, tx, ty, Math.max(10, u * 1.6), lightOf(glow), 0.55);
      // Silos with stock glow.
      const silos = lvl >= 2 ? [[0.75, 0.2], [0.35, 0.85]] : [[0.75, 0.2]];
      for (const [ox, oy] of silos) {
        const [sx, sy] = at(ox, oy);
        pcyl(A, P, sx, sy, top + 4, 0.42, 26, '#9aa0bc', '#5a6080', '#c8ccdc');
        const fillH = Math.max(1, P.zpx(22 * stockK));
        E.rect(P.ix(sx, sy) - Math.max(1, Math.round(u * 0.25)), P.iy(sx, sy, top + 5) - fillH, Math.max(1, Math.round(u * 0.5)), fillH, rgba(glow, 0.55));
      }
      // Beacon mast from level 2, landing pad lights at level 3.
      if (lvl >= 2) {
        const [mx, my] = at(-0.9, 0.7);
        pcyl(A, P, mx, my, top + 4, 0.08, 52, '#8a8eb0', '#4a4e6a', null);
        if (Math.sin(t * 2.5 + o.id) > 0.2) E.px(P.ix(mx, my), P.iy(mx, my, top + 57), '#7cff9b');
      }
      if (lvl >= 3) {
        const [qx, qy] = at(0.1, -1.05);
        pcyl(A, P, qx, qy, top + 4, 0.6, 2, '#3a3e54', '#262838', '#4a4e68');
        for (let i = 0; i < 4; i++) {
          const a = (i / 4) * TAU + 0.4;
          const [lx, ly] = World.toShip(L0.x + 0.1 + Math.cos(a) * 0.55, L0.y - 1.05 + Math.sin(a) * 0.55, pose);
          E.px(P.ix(lx, ly), P.iy(lx, ly, top + 7), Math.sin(t * 6 + i) > 0 ? '#ffd84a' : '#5a4a10');
        }
      }
    }

    drawOutpostIcon(A, E, sx, sy, o, t) {
      const col = RES_GLOW[o.res] || '#ffffff';
      const x = Math.round(sx);
      const y = Math.round(sy) - 4;
      A.rect(x - 3, y - 2, 7, 4, '#4a4e70');
      A.rect(x - 3, y - 2, 7, 1, '#8a8eb8');
      A.rect(x - 1, y - 5, 1, 3, '#8a8eb8');
      E.px(x - 1, y - 6, Math.sin(t * 3 + o.id) > 0 ? col : '#2a2a3a');
      for (let i = 0; i < o.level; i++) E.px(x - 2 + i * 2, y + 3, col);
      const k = clamp(o.stock / (D.BAL.outpostCap * o.level), 0, 1);
      E.rect(x - 3, y + 5, Math.max(1, Math.round(7 * k)), 1, shade(col, 0.8));
    }

    /* ---------- wrecks ---------- */

    /* The Halcyon: a broken survey hull in two sections, windows half dark, a beacon still pulsing. */
    drawWreck(A, E, Lc, v, P, t) {
      const g = this.game;
      const F = this.frameInfo;
      const b = v.b;
      const z0 = b.z;
      const ang = (b.seed % 628) / 100;
      const ca = Math.cos(ang);
      const sa = Math.sin(ang);
      const shape = (pts, dx, dy, rot) => pts.map(([x, y]) => {
        const c = Math.cos(rot);
        const s = Math.sin(rot);
        const lx = x * c - y * s + dx;
        const ly = x * s + y * c + dy;
        return World.toShip(b.x + lx * ca - ly * sa, b.y + lx * sa + ly * ca, F.pose);
      });
      const aft = shape([[-4.2, -1.2], [-0.6, -1.3], [-0.4, 1.3], [-4.2, 1.1]], 0, 0, 0);
      const bow = shape([[0.3, -1.2], [3.2, -0.9], [4.4, 0], [3.2, 0.9], [0.3, 1.2]], 0.3, 0.4, 0.22);
      for (const [pts, h] of [[aft, 30], [bow, 26]]) prism(A, E, P, pts, z0, z0 + h, { top: '#4a4c62', left: '#33344a', right: '#24253a', edge: '#6a6c86' }, (a, c, z) => {
        // Windows along visible sides: a few still lit.
        const n = 5;
        for (let i = 1; i < n; i++) {
          const k = i / n;
          const gx = lerp(a[0], c[0], k);
          const gy = lerp(a[1], c[1], k);
          const lit = hash(b.seed, i, Math.round(a[0] * 10)) > 0.6;
          E.px(P.ix(gx, gy), P.iy(gx, gy, z + h * 0.55), lit ? '#ffcf7a' : '#151522');
        }
      });
      const salvaged = g.nebula.wreckSalvaged(b.id);
      const [bx, by] = shape([[4.1, 0]], 0.3, 0.4, 0.22)[0];
      if (!salvaged && Math.sin(t * 3) > 0) {
        E.rect(P.ix(bx, by) - 1, P.iy(bx, by, z0 + 30) - 1, 2, 2, '#ff4a3a');
        Lc && this.lp.add(Lc, P.ix(bx, by), P.iy(bx, by, z0 + 30), Math.max(8, P.u * 1.5), [1.8, 0.4, 0.3], 0.5);
      }
    }

    drawCapsule(A, E, Lc, v, P, t) {
      const g = this.game;
      const x = Math.round(v.sx);
      const y = Math.round(v.sy);
      const s = Math.max(1, P.u / 10);
      A.ellipse(x, y - 2 * s, 5 * s, 3 * s, '#c8ccdc');
      A.ellipse(x - s, y - 3 * s, 3 * s, 1.5 * s, '#ffffff');
      E.ellipse(x, y - 2 * s, 5 * s, 3 * s, '#000');
      E.ellipse(x + 2 * s, y - 2 * s, 1.5 * s, 1.2 * s, '#2a8aa8');
      if (!g.nebula.wreckSalvaged(v.b.id) && Math.sin(t * 2.4) > 0.2) {
        E.px(x, y - 6 * s, '#ffd84a');
        Lc && this.lp.add(Lc, x, y - 6 * s, Math.max(8, P.u), [1.6, 1.4, 0.5], 0.5);
      }
    }

    /* ---------- craft ---------- */

    drawCraft(A, E, Lc, P, pose, t, front) {
      const g = this.game;
      const F = this.frameInfo;
      const st = g.state.nebula;
      const plume = SS.ShipView.plume;
      const atDock = (f) => f.state === 'docked' || f.state === 'unload' || ((f.state === 'launch' || f.state === 'approach') && P.u >= 32);
      for (const f of st.freighters) {
        if (atDock(f)) continue;
        const z = f.state === 'load' ? 40 + Math.sin(t * 2 + f.id) * 3 : 34;
        const [sx, sy, gx, gy] = this.px(P, pose, f.x, f.y, z);
        if ((gx + gy > F.front) !== front) continue;
        const col = f.res ? D.RES_INFO[f.res].color : '#e8f0ff';
        const tgt = this.freighterTarget(f);
        const [tx, ty] = tgt ? this.px(P, pose, tgt[0], tgt[1], z) : [sx + 1, sy];
        if (P.u <= 4) {
          this.trail(E, P, pose, f, col, z);
          SP.drawCraft(A, E, sx, sy, tx - sx, ty - sy, col, t, P.u <= CHART_U ? 1 : 1.5);
          if (P.u > CHART_U) Lc && this.lp.add(Lc, sx, sy, 10, [1.2, 1.2, 1.3], 0.35);
          continue;
        }
        if (!this.onScreen(sx, sy, 60)) continue;
        const facing = tx < sx ? -1 : 1;
        if (P.u >= 32) SP.drawShuttle(A, E, sx, sy, f.state === 'load' ? 0 : 1, t, plume, 'freighter', facing);
        else SP.drawCraft(A, E, sx, sy, tx - sx, ty - sy, col, t, 2);
        Lc && this.lp.add(Lc, sx - facing * 14, sy, P.u >= 32 ? 40 : 14, [0.5, 0.8, 1.7], 0.6);
        if (f.amount > 0 && P.u >= 32) E.rect(sx - 3, sy + 2, 4, 3, col);
      }
      for (const p of st.pods) {
        if (p.phase === 'deploy') continue;
        const [sx, sy, gx, gy] = this.px(P, pose, p.x, p.y, p.z);
        if ((gx + gy > F.front) !== front) continue;
        if (P.u >= 8) {
          SP.drawPodCraft(A, E, sx, sy, t, plume, true);
          Lc && this.lp.add(Lc, sx, sy + 6, Math.max(12, P.u), [0.6, 1.6, 0.9], 0.6);
        } else SP.drawCraft(A, E, sx, sy, 1, 1, '#7cff9b', t, 1);
      }
      const sv = st.salvage;
      if (sv) {
        const [sx, sy, gx, gy] = this.px(P, pose, sv.x, sv.y, sv.phase === 'work' ? 26 + Math.sin(t * 2) * 2 : 32);
        if ((gx + gy > F.front) === front) {
          const tgt = sv.phase === 'back' ? g.nebula.shipPos() : (() => {
            const b = g.world.body(sv.wreckId);
            return b ? [b.x, b.y] : [sv.x + 1, sv.y];
          })();
          const [tx] = this.px(P, pose, tgt[0], tgt[1], 30);
          if (P.u >= 32) SP.drawShuttle(A, E, sx, sy, sv.phase === 'work' ? 0 : 1, t, plume, 'passenger', tx < sx ? -1 : 1);
          else SP.drawCraft(A, E, sx, sy, tx - sx, 1, '#3fc0a0', t, P.u >= 8 ? 2 : 1);
          if (sv.phase === 'work' && P.u >= 8 && Math.sin(t * 9) > 0) E.px(sx, sy + 8, '#9afcff');
        }
      }
    }

    freighterTarget(f) {
      const g = this.game;
      if (f.state === 'out' || f.state === 'load') {
        const o = g.outposts.byId(f.outpostId);
        const L0 = o ? g.outposts.lode(o.lodeId) : null;
        return L0 ? [L0.x, L0.y] : null;
      }
      return g.nebula.shipPos();
    }

    trail(E, P, pose, f, col, z) {
      const tr = this.trails.get(f.id) || [];
      const last = tr[tr.length - 1];
      if (!last || Math.hypot(last[0] - f.x, last[1] - f.y) > 2) tr.push([f.x, f.y]);
      if (tr.length > 14) tr.shift();
      this.trails.set(f.id, tr);
      tr.forEach(([x, y], i) => {
        const [sx, sy] = this.px(P, pose, x, y, z);
        E.px(sx, sy, rgba(col, (i / tr.length) * 0.5));
      });
    }

    /* ---------- beams and particles ---------- */

    drawBeams(E, Lc, P, pose, t) {
      const g = this.game;
      const tt = g.state.time;
      for (const room of g.ship.rooms) {
        if (room.type !== 'laser' || !['cut', 'defend'].includes(room.beam)) continue;
        const hostile = room.beam === 'defend' ? g.state.combat.creatures.find((c) => c.id === room.hostile) : null;
        const b = hostile || g.world.body(room.target);
        if (!b) continue;
        const [gx, gy] = hostile ? [b.x, b.y] : World.toShip(...g.world.pos(b, tt), pose);
        const h = g.harvest.head(room);
        const tz = hostile ? b.z : b.z + this.bodyR(b) * World.TOP_Z * 0.3;
        const x0 = P.ix(h.x, h.y);
        const y0 = P.iy(h.x, h.y, h.z);
        const x1 = P.ix(gx, gy);
        const y1 = P.iy(gx, gy, tz);
        const col = hostile ? '#ff8263' : RES_GLOW[b.res] || '#ffb347';
        const flick = 0.75 + 0.25 * Math.sin(t * 40 + room.id);
        if (P.u >= 32) {
          E.line(x0 + 1, y0, x1 + 1, y1, rgba(col, 0.35 * flick));
          E.line(x0 - 1, y0, x1 - 1, y1, rgba(col, 0.35 * flick));
          E.line(x0, y0 + 1, x1, y1 + 1, rgba(col, 0.25 * flick));
          E.line(x0, y0, x1, y1, rgba('#fff4d0', 0.95 * flick));
          // Pulses running down the beam.
          for (let i = 0; i < 3; i++) {
            const k = (t * 2.2 + i / 3) % 1;
            E.rect(lerp(x0, x1, k) - 1, lerp(y0, y1, k) - 1, 3, 3, rgba('#ffffff', 0.8));
          }
          E.ellipse(x1, y1, 5 + Math.sin(t * 30) * 1.5, 3.5, rgba('#fff4d0', 0.9));
          E.ellipse(x1, y1, 9, 6, rgba(col, 0.35));
          this.lp.add(Lc, x1, y1, 46, lightOf(col), 0.9);
          this.lp.add(Lc, x0, y0, 22, lightOf(col), 0.5);
        } else {
          E.line(x0, y0, x1, y1, rgba(col, 0.75 * flick));
          E.px(x1, y1, '#ffffff');
        }
      }
    }

    drawParticles(A, E, P, pose) {
      for (const p of this.particles) {
        let gx = p.x;
        let gy = p.y;
        if (p.frame === 'world') [gx, gy] = World.toShip(p.x, p.y, pose);
        const sx = P.ix(gx, gy);
        const sy = P.iy(gx, gy, p.z);
        const a = clamp((p.life / p.max) * 1.4, 0, 1);
        const size = P.u >= 32 ? p.size : 1;
        if (p.glow || p.chunk) E.rect(sx, sy, size, size, rgba(p.color, a));
        else A.rect(sx, sy, size, size, rgba(p.color, a));
      }
    }

    drawCargo(A, E, P, pose) {
      for (const p of this.game.state.harvest.cargo) {
        const k = Math.min(1, p.age / p.duration), ease = k * k;
        const [gx, gy] = World.toShip(p.x, p.y, pose);
        const x = P.ix(gx * (1 - ease), gy * (1 - ease));
        const y = P.iy(gx * (1 - ease), gy * (1 - ease), lerp(p.z, 36, ease) + Math.sin(k * Math.PI) * 35);
        const c = RES_GLOW[p.res], size = P.u >= 32 ? 3 : 2;
        A.rect(x - size, y - size, size * 2 + 1, size * 2 + 1, '#26353c');
        E.rect(x - size + 1, y - size + 1, size * 2 - 1, size * 2 - 1, c);
        E.line(x - size * 3, y + size * 2, x - size, y + size, rgba(c, 0.3));
      }
      if (P.u < 8) return;
      const ctx = A.ctx;
      if (!ctx) return;
      ctx.save(); ctx.font = 'bold 9px Consolas, monospace'; ctx.textAlign = 'center';
      this.receipts.forEach((p, i) => {
        const x = P.ix(0, 0), y = P.iy(0, 0, 95) - (1.4 - p.life) * 14 - i * 10;
        ctx.globalAlpha = Math.min(1, p.life * 2);
        const text = `+${p.amount.toFixed(1)} ${p.res.toUpperCase()}`;
        ctx.fillStyle = '#101c24'; ctx.fillRect(x - 35, y - 9, 70, 12);
        ctx.fillStyle = RES_GLOW[p.res]; ctx.fillText(text, x, y);
      });
      ctx.restore();
    }

    /* ---------- chart elements ---------- */

    drawFieldRings(E, P, pose, t, chart) {
      const g = this.game;
      for (const f of D.REGION.fields) {
        if (!g.state.nebula.fields[f.id].discovered) continue;
        const col = f.gate ? '#ff4a5a' : f.kind === 'globule' ? '#4a6ad8' : '#5ef2ff';
        const segs = Math.max(32, Math.round(f.r * P.u * 0.6));
        for (let i = 0; i < segs; i++) {
          if (i % 3) continue;
          const a = (i / segs) * TAU + t * 0.01;
          const [x, y] = this.px(P, pose, f.x + Math.cos(a) * f.r, f.y + Math.sin(a) * f.r, PLANE_Z);
          E.px(x, y, rgba(col, chart ? 0.22 : 0.14));
        }
      }
    }

    drawCurrentsChart(E, P, pose, t) {
      const g = this.game;
      for (const c of g.world.currents) {
        if (!g.state.nebula.fields[c.a].discovered || !g.state.nebula.fields[c.b].discovered) continue;
        const n = Math.floor(c.len / 6);
        for (let i = 0; i < n; i++) {
          const k = (i / n + t * 0.05) % 1;
          const wob = Math.sin(k * 12 + t) * 2;
          const x = c.ax + (c.bx - c.ax) * k - c.uy * wob;
          const y = c.ay + (c.by - c.ay) * k + c.ux * wob;
          const [sx, sy] = this.px(P, pose, x, y, PLANE_Z);
          E.px(sx, sy, rgba('#6affd0', 0.25 + 0.25 * Math.sin(i * 0.9 - t * 3)));
        }
      }
    }

    drawSensorRing(E, P, pose, t) {
      const g = this.game;
      const [x0, y0] = g.nebula.shipPos();
      const range = g.nebula.sensorRange();
      const segs = Math.floor(TAU * range * P.u * 0.7);
      for (let i = 0; i < segs; i++) {
        if (i % 10 >= 5) continue;
        const a = (i / segs) * TAU + t * 0.02;
        const [x, y] = this.px(P, pose, x0 + Math.cos(a) * range, y0 + Math.sin(a) * range, PLANE_Z);
        E.px(x, y, rgba('#5ef2ff', 0.6));
      }
    }

    /* Field glyphs for the chart (zoomed far out), in the style of the old region map. */
    drawGlyph(A, E, P, pose, f, t) {
      const g = this.game;
      const [sx, sy] = this.px(P, pose, f.x, f.y, PLANE_Z);
      const x = Math.round(sx);
      const y = Math.round(sy);
      const r = rng(Math.floor(hash(f.x, f.y) * 1e9));
      const dim = g.state.nebula.fields[f.id].visited ? 1 : 0.65;
      switch (f.kind) {
        case 'debris':
          for (let i = 0; i < 7; i++) {
            const px = x + r.int(-7, 7);
            const py = y + r.int(-5, 5);
            A.rect(px, py, r.int(2, 3), 1, '#8a8ea8');
            A.px(px, py + 1, '#4a4e68');
            if (Math.sin(t * 2 + i * 2) > 0.85) E.px(px, py, '#ffffff');
          }
          break;
        case 'asteroids':
          for (const [ox, oy, rr] of [[-4, -1, 4], [4, 2, 3], [1, -5, 2.2], [-2, 5, 1.6]]) {
            A.ellipse(x + ox, y + oy, rr, rr * 0.85, '#4a4a60');
            A.ellipse(x + ox - 0.6, y + oy - 0.6, rr - 1, rr * 0.85 - 1, '#8a8aa4');
            A.px(x + ox - 1, y + oy - 1, '#c8c8e0');
          }
          break;
        case 'comets':
          for (const [ox, oy] of [[-3, -2], [4, 3]]) {
            for (let i = 0; i < 9; i++) E.px(x + ox + i, y + oy + Math.round(i * 0.35), rgba('#9fe8ff', (1 - i / 9) * 0.7 * dim));
            E.rect(x + ox - 1, y + oy - 1, 2, 2, '#e8fbff');
          }
          break;
        case 'gas':
          for (let i = 0; i < 40; i++) {
            const a = i * 0.35 + t * 0.3;
            const rr = i * 0.25;
            E.px(x + Math.cos(a) * rr, y + Math.sin(a) * rr * 0.8, rgba(mix('#4a8aff', '#ff9a4a', i / 40), 0.55 * dim));
          }
          break;
        case 'wreck': {
          A.poly([x - 8, y, x - 3, y - 3, x + 6, y - 1, x + 8, y + 2, x + 1, y + 3, x - 6, y + 2], '#6a6e88');
          A.line(x - 3, y - 3, x + 6, y - 1, '#a8acc8');
          const w = g.world.body(`${f.id}:W`);
          if (w && !g.nebula.wreckSalvaged(w.id) && Math.sin(t * 3) > 0) E.px(x - 2, y - 4, '#ff4a3a');
          break;
        }
        case 'lumen':
          for (const [ox, oy, h] of [[-3, 2, 6], [0, 0, 9], [3, 2, 5], [5, 4, 3]]) {
            E.poly([x + ox, y + oy - h, x + ox + 1.5, y + oy, x + ox - 1.5, y + oy], shade('#6affd0', 0.6 * dim + 0.2 * Math.sin(t * 2 + ox)));
            E.px(x + ox, y + oy - h + 1, '#e8fff8');
          }
          if (f.nest) {
            for (let i = 0; i < 5; i++) {
              const a = t * 1.3 + i * 1.25;
              E.px(x + Math.cos(a) * 12, y - 4 + Math.sin(a * 1.7) * 5, '#bff8ff');
            }
          }
          break;
        case 'globule': {
          A.ellipse(x, y, 7, 6, '#06060c');
          for (let i = 0; i < 24; i++) {
            const a = (i / 24) * TAU;
            E.px(x + Math.cos(a) * 7.5, y + Math.sin(a) * 6.5, rgba('#4a6ad8', 0.35));
          }
          const w = g.world.body(`${f.id}:W`);
          if (w && !g.nebula.wreckSalvaged(w.id) && Math.sin(t * 2.4) > 0.3) E.px(x + 1, y - 1, '#ffd84a');
          break;
        }
        case 'gate': {
          const open = g.mods.radshield;
          for (let i = 0; i < 40; i++) {
            const a = (i / 40) * TAU;
            const rr = 8 + Math.sin(a * 3 + t * 2) * 0.6;
            E.px(x + Math.cos(a) * rr * 0.55, y + Math.sin(a) * rr, open ? '#ff6a7a' : rgba('#ff4a5a', 0.55));
          }
          E.rect(x - 1, y - 1, 2, 2, open ? '#ffe0e0' : '#ff8a8a');
          break;
        }
        default:
          E.rect(x - 1, y - 1, 3, 3, '#ffffff');
      }
      // Lodes as small resource diamonds around the glyph.
      for (const L0 of g.world.lodes) {
        if (L0.fid !== f.id || g.outposts.outpostAt(L0.id)) continue;
        const [lx, ly] = this.px(P, pose, L0.x, L0.y, PLANE_Z);
        const c = RES_GLOW[L0.res];
        E.poly([lx, ly - 2, lx + 2, ly, lx, ly + 2, lx - 2, ly], rgba(c, 0.5 + 0.3 * Math.sin(t * 2)));
      }
    }

    /* ---------- course and selection ---------- */

    drawCourse(E, P, pose, t, pass) {
      const g = this.game;
      const c = g.nebula.course();
      if (!c) return;
      const [sx, sy] = g.nebula.shipPos();
      const dist = Math.hypot(c.x - sx, c.y - sy);
      if (pass === 'under') {
        const step = Math.max(0.6, 3 / P.u);
        const n = Math.floor(dist / step);
        for (let i = 2; i < n; i++) {
          if ((i + Math.floor(t * 8)) % 4 > 1) continue;
          const k = i / n;
          const [x, y] = this.px(P, pose, lerp(sx, c.x, k), lerp(sy, c.y, k), -12);
          E.px(x, y, rgba(c.prospect ? '#ffb347' : '#5ef2ff', 0.6));
        }
        return;
      }
      // Destination marker: a pulsing ring on the plane with a stem.
      const col = c.prospect ? '#ffb347' : '#5ef2ff';
      const rr = (P.u >= 8 ? 1.2 : 6 / P.u) * (1 + 0.15 * Math.sin(t * 4));
      const segs = 28;
      for (let i = 0; i < segs; i++) {
        if (i % 2) continue;
        const a = (i / segs) * TAU + t;
        const [x, y] = this.px(P, pose, c.x + Math.cos(a) * rr, c.y + Math.sin(a) * rr, -12);
        E.px(x, y, rgba(col, 0.85));
      }
      const [mx, my] = this.px(P, pose, c.x, c.y, -12);
      E.rect(mx, my - 6, 1, 6, rgba(col, 0.7));
      E.px(mx, my - 7, '#ffffff');
    }

    drawSelection(E, P, pose, t) {
      const app = this.app;
      for (const [sel, strong] of [[app.selection, true], [app.hover, false]]) {
        if (!sel || (sel.kind !== 'body' && sel.kind !== 'field')) continue;
        let wx;
        let wy;
        let r;
        let z = PLANE_Z;
        if (sel.kind === 'field') {
          const f = D.FIELD[sel.id];
          if (!f) continue;
          wx = f.x;
          wy = f.y;
          r = P.u <= CHART_U ? 12 / P.u : f.r;
        } else {
          const b = this.game.world.body(sel.id);
          if (!b) continue;
          [wx, wy] = this.game.world.pos(b, this.game.state.time);
          r = this.bodyR(b) + 0.6;
          z = b.z;
          if (P.u <= CHART_U) r = Math.max(r, 5 / P.u);
        }
        const segs = 40;
        for (let i = 0; i < segs; i++) {
          if (i % 2) continue;
          const a = (i / segs) * TAU + t * 0.6;
          const [x, y] = this.px(P, pose, wx + Math.cos(a) * r, wy + Math.sin(a) * r, z);
          E.px(x, y, strong ? rgba('#ffffff', 0.75 + 0.25 * Math.sin(t * 4)) : rgba('#9afcff', 0.6));
        }
      }
    }

    /* ---------- picking ---------- */

    /* Picks a world object under a view-space point: bodies (zoomed in) or fields and lodes (chart). */
    pick(wx, wy) {
      const g = this.game;
      const F = this.frameInfo;
      if (!F) return null;
      const P = F.P;
      if (P.u <= CHART_U) {
        let best = null;
        let bestD = 14;
        for (const L0 of g.world.lodes) {
          if (!g.state.nebula.fields[L0.fid].discovered) continue;
          const [x, y] = this.px(P, F.pose, L0.x, L0.y, PLANE_Z);
          const d = Math.hypot(x - wx, y - wy);
          if (d < 6 && d < bestD) {
            bestD = d;
            best = { kind: 'body', id: L0.id };
          }
        }
        if (best) return best;
        for (const f of D.REGION.fields) {
          if (!g.state.nebula.fields[f.id].discovered) continue;
          const [x, y] = this.px(P, F.pose, f.x, f.y, PLANE_Z);
          const d = Math.hypot(x - wx, y - wy);
          if (d < bestD) {
            bestD = d;
            best = { kind: 'field', id: f.id };
          }
        }
        return best;
      }
      // Front-most body whose sprite disc contains the point (lodes include their outposts).
      for (let i = this.visible.length - 1; i >= 0; i--) {
        const v = this.visible[i];
        const R = Math.max(4, v.r * P.u * 1.3);
        const yLift = v.b.kind === 'lode' && g.outposts.outpostAt(v.b.id) ? P.zpx(40) : 0;
        if (Math.hypot(v.sx - wx, (v.sy - wy) * 1.1) < R + 2 || (yLift && Math.abs(v.sx - wx) < R && wy < v.sy && wy > v.sy - R - yLift)) return { kind: 'body', id: v.b.id };
      }
      return null;
    }

    /* DOM labels: fields when zoomed out, the selected object and the destination always. */
    labels() {
      const g = this.game;
      const F = this.frameInfo;
      const out = [];
      if (!F) return out;
      const P = F.P;
      const sel = this.app.selection;
      if (P.u <= 4) {
        for (const f of D.REGION.fields) {
          const fs = g.state.nebula.fields[f.id];
          if (!fs.discovered) continue;
          const [x, y] = this.px(P, F.pose, f.x, f.y, PLANE_Z);
          out.push({ id: 'f:' + f.id, x, y: y + (P.u <= CHART_U ? 13 : f.r * P.hh * 0.6 + 6), text: f.name, sub: this.fieldSub(f), cls: f.gate ? 'gate' : '' });
        }
        // Outpost tags under their lodes (the selected lode gets the fuller label below instead).
        for (const o of g.state.nebula.outposts) {
          const L0 = g.outposts.lode(o.lodeId);
          if (!L0 || P.u <= CHART_U || (sel && sel.kind === 'body' && sel.id === L0.id)) continue;
          const [x, y] = this.px(P, F.pose, L0.x, L0.y, L0.z);
          out.push({ id: 'o:' + o.id, x, y: y + this.bodyR(L0) * P.u * 1.3 + 4, text: `${D.RES_INFO[o.res].name.toUpperCase()} OUTPOST L${o.level}`, sub: `${Math.floor(o.stock)} STOCK`, cls: 'outpost small' });
        }
      }
      if (sel && sel.kind === 'body' && P.u > CHART_U) {
        const b = g.world.body(sel.id);
        if (b) {
          const [wx, wy] = g.world.pos(b, g.state.time);
          const [x, y] = this.px(P, F.pose, wx, wy, b.z);
          out.push({ id: 'b:' + b.id, x, y: y + this.bodyR(b) * P.u * 1.3 + 4, text: SS.Nebula.bodyLabel(b, null).toUpperCase(), sub: this.bodySub(b), cls: 'body' });
        }
      }
      const c = g.nebula.course();
      if (c && !c.prospect) {
        const [x, y] = this.px(P, F.pose, c.x, c.y, -12);
        const info = g.nebula.courseInfo(c.x, c.y);
        out.push({ id: 'course', x, y: y - (P.u >= 8 ? 26 : 22), text: c.label ? c.label.toUpperCase() : 'WAYPOINT', sub: `${Math.round(info.dist)} CELLS · ${Math.round(info.eta)} S`, cls: 'course' });
      }
      return out;
    }

    fieldSub(f) {
      const g = this.game;
      if (f.gate) return g.mods.radshield ? 'OPEN' : 'SEALED';
      const lodes = g.world.lodes.filter((L0) => L0.fid === f.id);
      const outs = lodes.filter((L0) => g.outposts.outpostAt(L0.id)).length;
      const res = f.bodies ? D.RES_INFO[World.KINDS[f.bodies.kind].res].name.toUpperCase() : '';
      const w = g.world.body(`${f.id}:W`);
      if (w && !g.nebula.wreckSalvaged(w.id)) return 'SALVAGE';
      if (f.kind === 'gas') return `GAS CLOUD${lodes.length ? ` · ${outs}/${lodes.length} OUTPOSTS` : ''}`;
      return `${res}${lodes.length ? ` · ${outs}/${lodes.length} OUTPOSTS` : ''}`;
    }

    bodySub(b) {
      const g = this.game;
      if (b.kind === 'lode') {
        const o = g.outposts.outpostAt(b.id);
        return o ? `OUTPOST LEVEL ${o.level}` : `${D.RES_INFO[b.res].name.toUpperCase()} LODE · UNCLAIMED`;
      }
      if (b.kind === 'wreck' || b.kind === 'capsule') return g.nebula.wreckSalvaged(b.id) ? 'SALVAGED' : 'SALVAGE';
      if (b.res) return `${Math.ceil(g.harvest.left(b))} ${D.RES_INFO[b.res].name.toUpperCase()}`;
      return '';
    }
  }

  /* ---------- painters ---------- */

  function lightOf(hex) {
    const [r, g, b] = hex2rgb(hex);
    return [0.4 + (r / 255) * 1.4, 0.4 + (g / 255) * 1.4, 0.4 + (b / 255) * 1.4];
  }

  /* Lumpy shaded body into the albedo canvas (per-pixel, ordered-dither quantized). */
  function paintLump(ctx, cx, cy, R, seed, ramp, w, h) {
    const img = ctx.createImageData(w, h);
    const d = img.data;
    const s1 = (seed % 997) * 0.13;
    const s2 = (seed % 331) * 0.29;
    const levels = ramp.length - 1;
    const cs = 6 / Math.max(6, R);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const dx = (x + 0.5 - cx) / R;
        const dy = (y + 0.5 - cy) / (R * 0.9);
        const r0 = Math.hypot(dx, dy);
        if (r0 > 1.3) continue;
        const ang = Math.atan2(dy, dx);
        const wob = 1 + 0.22 * (World.vnoise(ang * 1.6 + 5, s1, 3) - 0.5) + 0.12 * (World.vnoise(ang * 4.2, s2, 7) - 0.5);
        const rr = r0 / wob;
        if (rr > 1) continue;
        const nx = dx / wob;
        const ny = dy / wob;
        const nz = Math.sqrt(Math.max(0, 1 - rr * rr));
        const lam = Math.max(0, nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]);
        const cr = World.vnoise(x * cs + s1, y * cs + s2, 11);
        const v = lam * (0.72 + 0.4 * cr) + 0.05;
        let idx = Math.floor(clamp(v, 0, 0.999) * levels + BAYER4[(x & 3) + (y & 3) * 4] - 0.5 + 0.5);
        if (rr > 0.86 && nx + ny < -0.4) idx += 1;
        idx = clamp(idx, 0, levels);
        const c = ramp[idx];
        const o = (y * w + x) * 4;
        d[o] = c[0];
        d[o + 1] = c[1];
        d[o + 2] = c[2];
        d[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }

  /* Torn hull plates: flat-shaded angular shards with rivets and rust. */
  function paintScrap(A, E, cx, cy, R, seed) {
    const r = rng(seed);
    const n = 2 + Math.floor(r() * 3);
    const shades = ['#3a3d52', '#5e6278', '#8a8ea6', '#b4b8cc'];
    for (let i = 0; i < n; i++) {
      const ox = (r() - 0.5) * R * 0.8;
      const oy = (r() - 0.5) * R * 0.5;
      const a0 = r() * TAU;
      const pts = [];
      const k = 4 + Math.floor(r() * 2);
      for (let j = 0; j < k; j++) {
        const a = a0 + (j / k) * TAU + (r() - 0.5) * 0.5;
        const rr = R * (0.45 + r() * 0.5);
        pts.push(cx + ox + Math.cos(a) * rr, cy + oy + Math.sin(a) * rr * 0.6);
      }
      const base = shades[Math.floor(r() * 3)];
      A.poly(pts, base);
      for (let j = 0; j < k; j++) {
        const x0 = pts[j * 2];
        const y0 = pts[j * 2 + 1];
        const x1 = pts[((j + 1) % k) * 2];
        const y1 = pts[((j + 1) % k) * 2 + 1];
        A.line(x0, y0, x1, y1, y1 < y0 ? shades[3] : '#1e2030');
      }
      if (r() < 0.6) A.rect(cx + ox - R * 0.15, cy + oy - R * 0.05, Math.max(1, R * 0.3), Math.max(1, R * 0.1), '#7a4a2e');
      for (let j = 0; j < Math.max(1, R / 6); j++) A.px(cx + ox + (r() - 0.5) * R * 0.6, cy + oy + (r() - 0.5) * R * 0.3, '#d8dce8');
    }
    if (r() < 0.3) E.px(cx + (r() - 0.5) * R * 0.5, cy - R * 0.1, '#ff6a4a');
  }

  /* Lumen crystal cluster: leaning spires that glow from within. */
  function paintCrystals(A, E, cx, cy, R, seed) {
    const r = rng(seed);
    A.ellipse(cx, cy, R * 0.75, R * 0.38, '#1a2228');
    A.ellipse(cx - R * 0.15, cy - R * 0.08, R * 0.45, R * 0.2, '#2a3a40');
    const n = 3 + Math.floor(r() * 4);
    const spires = [];
    for (let i = 0; i < n; i++) spires.push({ ox: (r() - 0.5) * R * 1.1, oy: (r() - 0.5) * R * 0.45, h: R * (0.7 + r() * 1.2), w: R * (0.13 + r() * 0.12), lean: (r() - 0.5) * 0.5 });
    spires.sort((a, b) => a.oy - b.oy);
    for (const s of spires) {
      const bx = cx + s.ox;
      const by = cy + s.oy;
      const tx = bx + s.lean * s.h;
      const ty = by - s.h;
      const L0 = [tx, ty, bx - s.w, by - s.w * 0.4, bx, by + s.w * 0.5];
      const R0 = [tx, ty, bx, by + s.w * 0.5, bx + s.w, by - s.w * 0.4];
      A.poly(L0, '#2a8a78');
      A.poly(R0, '#5adcc0');
      E.poly(L0, '#0e4a40');
      E.poly(R0, '#1e8a72');
      E.line(tx, ty, bx, by + s.w * 0.5, '#9affe6');
      E.px(tx, ty, '#e8fff8');
    }
  }

  /* Lode veins: glowing seams of the lode's resource across the rock; lumen lodes grow crystals. */
  function paintVeins(A, E, cx, cy, R, b) {
    const r = rng(b.seed + 17);
    const col = RES_GLOW[b.res] || '#ffffff';
    const dark = shade(col, 0.5);
    for (let v = 0; v < 4; v++) {
      let x = cx + (r() - 0.5) * R;
      let y = cy + (r() - 0.5) * R * 0.7;
      let a = r() * TAU;
      for (let s = 0; s < R * 1.2; s++) {
        const dx = (x - cx) / R;
        const dy = (y - cy) / (R * 0.9);
        if (dx * dx + dy * dy > 0.8) break;
        E.px(x, y, s % 5 === 0 ? col : dark);
        a += (r() - 0.5) * 0.9;
        x += Math.cos(a);
        y += Math.sin(a) * 0.6;
      }
    }
    if (b.res === 'lumen') paintCrystals(A, E, cx, cy - R * 0.45, R * 0.55, b.seed + 5);
    if (b.res === 'ice') for (let i = 0; i < R; i++) E.px(cx + (r() - 0.5) * R * 1.4, cy + (r() - 0.6) * R, '#dff8ff');
    if (b.res === 'gas') {
      E.ellipse(cx, cy - R * 0.2, R * 0.38, R * 0.26, '#5a2a08');
      E.ellipse(cx, cy - R * 0.2, R * 0.2, R * 0.13, '#ff9a4a');
    }
  }

  /* Vertical cylinder at any view scale (see Iso.isoCyl). */
  function pcyl(A, P, gx, gy, z, r, h, side, sideDark, top) {
    const cx = P.ix(gx, gy);
    const base = P.iy(gx, gy, z);
    const rx = Math.max(0.6, r * P.u * 1.414);
    const ry = Math.max(0.4, r * P.hh * 1.414);
    const hp = Math.round(P.zpx(h));
    A.ellipse(cx, base, rx, ry, sideDark);
    for (let x = Math.ceil(cx - rx); x < cx + rx; x++) {
      const t = (x + 0.5 - cx) / rx;
      A.rect(x, base - hp, 1, hp, t < -0.2 ? side : t < 0.45 ? mix(side, sideDark, 0.45) : sideDark);
    }
    if (top) A.ellipse(cx, base - hp, rx, ry, top);
  }

  /*
   * Convex prism from ship-frame corners: the side faces turned toward the viewer (+x +y) and the
   * top. deco(a, b, z) may decorate each visible side.
   */
  function prism(A, E, P, pts, z0, z1, col, deco) {
    let area = 0;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      area += a[0] * b[1] - b[0] * a[1];
    }
    const s = area < 0 ? -1 : 1;
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      const nx = (b[1] - a[1]) * s;
      const ny = -(b[0] - a[0]) * s;
      if (nx + ny <= 0) continue;
      const face = [P.ix(a[0], a[1]), P.iy(a[0], a[1], z0), P.ix(b[0], b[1]), P.iy(b[0], b[1], z0), P.ix(b[0], b[1]), P.iy(b[0], b[1], z1), P.ix(a[0], a[1]), P.iy(a[0], a[1], z1)];
      A.poly(face, nx > ny ? col.right : col.left);
      E.poly(face, '#000');
      if (deco) deco(a, b, z0);
    }
    const top = [];
    for (const p of pts) top.push(P.ix(p[0], p[1]), P.iy(p[0], p[1], z1));
    A.poly(top, col.top);
    E.poly(top, '#000');
    for (let i = 0; i < pts.length; i++) {
      const a = pts[i];
      const b = pts[(i + 1) % pts.length];
      A.line(P.ix(a[0], a[1]), P.iy(a[0], a[1], z1), P.ix(b[0], b[1]), P.iy(b[0], b[1], z1), col.edge);
    }
  }

  SpaceView.PLANE_Z = PLANE_Z;
  SpaceView.CHART_U = CHART_U;
  SpaceView.RES_GLOW = RES_GLOW;
  SpaceView.pcyl = pcyl;
  SS.SpaceView = SpaceView;
})();
