/*
 * World view: the one game view, at every zoom level. It composes the background (BG_WORLD), the
 * space around the ship (SpaceView) and the ship itself: the detailed diorama (ShipView) at the
 * detail scale u = Iso.P.HW, the lit-box ShipLOD when zoomed out. It owns the background
 * parameters and post-processing settings and routes picking to the ship or to space.
 *
 * The current projection comes from App.proj (Iso.proj(u) for the camera's zoom level); its
 * origin is the ship frame's grid origin, so ship, space and background line up exactly.
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const I = SS.Iso;
  const World = SS.World;
  const { clamp, smoothstep } = SS.util;

  class WorldView {
    constructor(app) {
      this.app = app;
      this.space = new SS.SpaceView(app);
      this.lod = new SS.ShipLOD(app);
      this.params = new Float32Array(120);
      this.lp = new SS.LightPainter();
    }

    get game() {
      return this.app.game;
    }

    get ship() {
      return this.app.shipView;
    }

    get P() {
      return this.app.proj;
    }

    detail() {
      return this.P.u >= I.P.HW;
    }

    reset() {
      this.space.reset();
      this.lod.reset();
    }

    update(dt) {
      this.space.update(dt);
    }

    /* Space is dim violet up close (the ship's light dominates) and neutral on the chart. */
    ambient() {
      const u = this.P.u;
      const k = clamp((Math.log2(I.P.HW) - Math.log2(Math.max(u, 0.25))) / 4, 0, 1);
      const a = this.ship.ambient();
      return [a[0] + (0.95 - a[0]) * k, a[1] + (0.95 - a[1]) * k, a[2] + (1.0 - a[2]) * k];
    }

    post(view) {
      const env = this.ship.env || this.ship.computeEnv();
      this.fillParams(env, view);
      const alert = env.alert;
      return {
        lightSteps: 12,
        ditherW: 0.08,
        emitGain: 0.7,
        useNormals: false,
        bloom: { threshold: 1.15, emitBoost: 0.2, strength: 0.28 + env.flash * env.storm * 0.4 },
        rays: null,
        flare: null,
        grade: {
          exposure: 1.02 + env.flash * env.storm * 0.15,
          contrast: 1.1,
          sat: 0.9,
          lift: alert ? [0.06, 0.0, 0.02] : [0.006, 0.009, 0.013],
          gain: alert ? [1.1, 0.9, 0.95] : [1.04, 1.03, 0.98],
          vignette: 0.5,
          grain: 0,
        },
        params: this.params,
      };
    }

    /* Background uniforms (see BG_WORLD in shaders.js for the layout). */
    fillParams(env, view) {
      const g = this.game;
      const R = D.REGION;
      const pal = R.palette;
      const bd = env.bd;
      const Pm = this.params;
      const P = this.P;
      const pw = this.app.pipeline;
      const set = (i, a, b, c, d) => {
        Pm[i * 4] = a;
        Pm[i * 4 + 1] = b;
        Pm[i * 4 + 2] = c;
        Pm[i * 4 + 3] = d;
      };
      // Sky weight fades as the view pulls back; the region nebula takes over.
      const lu = Math.log2(Math.max(P.u, 0.25));
      const skyW = smoothstep(0.6, 4.2, lu);
      const regW = 1 - smoothstep(1.6, 4.4, lu);
      set(0, pal.deep[0], pal.deep[1], pal.deep[2], 1 - bd.dark * 0.6);
      set(1, pal.mid[0], pal.mid[1], pal.mid[2], 0.95 * (1 - bd.dark * 0.6));
      set(2, pal.hi[0], pal.hi[1], pal.hi[2], env.keyI);
      const bw = pw.bw || 960;
      const bh = pw.bh || 540;
      set(3, env.keyDir[0] * bw * 0.42, env.keyDir[1] * bh * 0.42, 2.4, bd.dark);
      set(4, bd.asteroids, bd.comets, 0, bd.motes);
      const off = g.state.nebula.bgOffset;
      set(5, off[0] % 100000, off[1] % 100000, bd.storm, env.flash * bd.storm);
      set(6, bd.gate, bd.nest, bd.speed, skyW);
      set(7, pal.accent[0], pal.accent[1], pal.accent[2], regW);
      set(8, Math.cos(-env.rho), Math.sin(-env.rho), env.gateDir[0], env.gateDir[1]);
      set(9, Math.cos(env.heading), Math.sin(env.heading), bd.speed * 9, Math.pow(I.P.HW / Math.max(P.u, 0.25), 0.35));
      set(10, P.u, P.hh, P.kz, SS.SpaceView.PLANE_Z);
      const pose = g.nebula.pose();
      set(11, pose.x, pose.y, Math.cos(pose.heading), Math.sin(pose.heading));
      const [scx, scy] = g.world.stormCenter(g.state.time);
      set(12, scx, scy, R.storm.r, 0);
      const hush = D.FIELD.hush;
      const gate = D.FIELD.threshold;
      set(13, hush.x, hush.y, hush.r, gate.r);
      set(14, gate.x, gate.y, 0, 0);
      // Key stars of the chart, projected to buffer pixels.
      const star = (s) => {
        const [gx, gy] = World.toShip(s[0], s[1], pose);
        return [P.ix(gx, gy) - view.ox, P.iy(gx, gy, SS.SpaceView.PLANE_Z) - view.oy];
      };
      const s1 = star(R.stars[0]);
      const s2 = star(R.stars[1]);
      const s3 = star(R.stars[2]);
      set(15, s1[0], s1[1], R.stars[0][2], 2.2 * Math.sqrt(Math.max(P.u, 0.25) / 0.5));
      set(16, s2[0], s2[1], s3[0], s3[1]);
      set(17, R.size[0], R.size[1], R.currentWidth, 0);
      for (let i = 0; i < 6; i++) {
        const c = R.gas[i];
        if (c) set(18 + i, c.x, c.y, c.r, c.s);
        else set(18 + i, 0, 0, 0, 0);
      }
      const fs = g.state.nebula.fields;
      for (let i = 0; i < 4; i++) {
        const c = g.world.currents[i];
        if (c && fs[c.a].discovered && fs[c.b].discovered) set(24 + i, c.ax, c.ay, c.bx, c.by);
        else set(24 + i, 0, 0, 0, 0);
      }
      set(28, R.stars[0][0], R.stars[0][1], R.stars[1][0], R.stars[1][1]);
      set(29, R.stars[2][0], R.stars[2][1], 0, 0);
    }

    draw(L, view, t) {
      const P = this.P;
      this.space.drawUnder(L, view, t, P);
      if (this.detail()) this.ship.draw(L, view, t);
      else this.lod.draw(L, view, t, P, this.lp);
      this.space.drawOver(L, view, t, P);
      this.drawOperations(L, t, P);
    }

    drawOperations(L, t, P) {
      const g = this.game, st = g.state.operations;
      const E = new SS.Painter(L.emit.ctx);
      const age = g.state.time - st.pulseAt;
      const hit = g.state.time - st.lastHit;
      if (P.u >= 2 && (age < 1.6 || (st.shield > 0 && (g.combat.alert || hit < 1)))) {
        const b = g.ship.bounds(), cx = (b.minX + b.maxX + 1) / 2, cy = (b.minY + b.maxY + 1) / 2;
        const radius = Math.max(b.maxX - b.minX, b.maxY - b.minY) * 0.6 + 2 + (age < 1.6 ? age * 7 : 0);
        const alpha = age < 1.6 ? 1 - age / 1.6 : hit < 1 ? 0.85 : 0.2;
        const z = (g.ship.floorTop() + 1) * D.DECK_Z - 12;
        let prev;
        for (let i = 0; i <= 64; i++) {
          const a = i / 64 * Math.PI * 2;
          const x = cx + Math.cos(a) * radius, y = cy + Math.sin(a) * radius;
          const at = [P.ix(x, y), P.iy(x, y, z)];
          if (prev) E.line(prev[0], prev[1], at[0], at[1], `rgba(95,210,255,${alpha})`);
          prev = at;
        }
      }
      const id = g.state.expedition.active;
      if (id) {
        const f = D.FIELD[id], [x, y] = World.toShip(f.x, f.y, g.nebula.pose());
        const radius = Math.max(8, f.r * P.u * ((t * 0.25) % 1));
        E.ring(P.ix(x, y), P.iy(x, y, SS.SpaceView.PLANE_Z), radius, radius * P.hh / P.u, 'rgba(183,153,255,0.55)');
      }
    }

    /* Crew and rooms first when the ship is in detail, then the ship as a whole, then space. */
    pick(wx, wy) {
      if (this.detail()) {
        const hit = this.ship.pick(wx, wy);
        if (hit) return hit;
      } else {
        const b = this.shipBounds(this.P);
        if (wx >= b.x0 && wx <= b.x1 && wy >= b.y0 && wy <= b.y1 && this.P.u > 1) return { kind: 'ship' };
      }
      return this.space.pick(wx, wy);
    }

    /* Projected bounds of the ship's rooms at projection P (view pixels). */
    shipBounds(P) {
      if (P.u >= I.P.HW) return this.ship.worldBounds();
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const r of this.game.ship.rooms) {
        for (const [gx, gy] of [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]]) {
          x0 = Math.min(x0, P.ix(gx, gy));
          x1 = Math.max(x1, P.ix(gx, gy));
          y0 = Math.min(y0, P.iy(gx, gy, (r.d + r.dz) * D.DECK_Z));
          y1 = Math.max(y1, P.iy(gx, gy, r.d * D.DECK_Z - D.SLAB_Z));
        }
      }
      if (x0 === Infinity) return { x0: -10, y0: -10, x1: 10, y1: 10 };
      return { x0: x0 - 4, y0: y0 - 4, x1: x1 + 4, y1: y1 + 4 };
    }

    /* Projected bounds of the whole region (for the REGION zoom preset). */
    regionBounds(P) {
      const pose = this.game.nebula.pose();
      const b = World.BOUNDS;
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const [wx, wy] of [[0, 0], [D.REGION.size[0], 0], [D.REGION.size[0], D.REGION.size[1]], [0, D.REGION.size[1]]]) {
        const [gx, gy] = World.toShip(clamp(wx, b.x0, b.x1), clamp(wy, b.y0, b.y1), pose);
        x0 = Math.min(x0, P.ix(gx, gy));
        x1 = Math.max(x1, P.ix(gx, gy));
        y0 = Math.min(y0, P.iy(gx, gy, SS.SpaceView.PLANE_Z));
        y1 = Math.max(y1, P.iy(gx, gy, SS.SpaceView.PLANE_Z));
      }
      return { x0, y0, x1, y1 };
    }

    labels() {
      const labels = this.space.labels(), g = this.game;
      for (const [id, s] of Object.entries(g.state.expedition.surveys)) {
        if (g.state.expedition.active !== id && !(s.done && !s.choice)) continue;
        const f = D.FIELD[id], [x, y] = World.toShip(f.x, f.y, g.nebula.pose());
        labels.push({ id: 'survey:' + id, x: this.P.ix(x, y), y: this.P.iy(x, y, SS.SpaceView.PLANE_Z) - 38,
          text: s.done ? 'DISCOVERY READY' : `SURVEY ${Math.floor(s.progress / 60 * 100)}%`, sub: s.done ? 'COMMAND · CHOOSE A REWARD' : s.blocked ? 'HOLDING · ' + s.blocked.toUpperCase() : f.name.toUpperCase(), cls: 'survey' });
      }
      return labels;
    }
  }

  SS.WorldView = WorldView;
})();
