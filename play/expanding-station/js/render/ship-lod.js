/*
 * Ship LOD: the ship at the zoomed-out levels (u below the detail scale Iso.P.HW). Rooms become lit
 * boxes in the ship view's painter's order (room colors, neon roof edges, window dots, roof
 * hardware), cached as one sprite per ship version, scale and pitch; engines glow and stream a
 * plume while the ship moves. At u <= 1 the ship is a marker: a bright diamond with a pulsing ring
 * and a chevron along the bow, which always points down-right on screen.
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const I = SS.Iso;
  const { rgba, mix, shade, TAU } = SS.util;
  const log = SS.log.child('render.lod');

  const DZ = D.DECK_Z;
  const SLAB = D.SLAB_Z;
  const HULL = { left: '#52616a', right: '#35444e', edge: '#929f9e' };
  const ROOF_GEAR = new Set(['turret', 'laser', 'sensor', 'scoop', 'pod']);

  class ShipLOD {
    constructor(app) {
      this.app = app;
      this.cache = null;
    }

    get game() {
      return this.app.game;
    }

    reset() {
      this.cache = null;
    }

    sprite(P) {
      const g = this.game;
      const key = `${g.ship.version}:${P.u}:${I.P.version}`;
      if (this.cache && this.cache.key === key) return this.cache;
      const t0 = performance.now();
      this.cache = this.build(P, key);
      log.debug('lod-built', { u: P.u, rooms: g.ship.rooms.length, ms: Math.round(performance.now() - t0) });
      return this.cache;
    }

    build(P, key) {
      const rooms = this.app.shipView.order.length ? this.app.shipView.order : this.game.ship.rooms;
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const r of rooms) {
        for (const [gx, gy] of [[r.x, r.y], [r.x + r.w, r.y], [r.x + r.w, r.y + r.h], [r.x, r.y + r.h]]) {
          x0 = Math.min(x0, P.ix(gx, gy));
          x1 = Math.max(x1, P.ix(gx, gy));
          y0 = Math.min(y0, P.iy(gx, gy, (r.d + r.dz) * DZ));
          y1 = Math.max(y1, P.iy(gx, gy, r.d * DZ - SLAB));
        }
      }
      if (x0 === Infinity) return { key, alb: null };
      x0 = Math.floor(x0) - 3;
      y0 = Math.floor(y0) - 4;
      const w = Math.ceil(x1) - x0 + 4;
      const h = Math.ceil(y1) - y0 + 4;
      const alb = SS.makeCanvas(w, h);
      const emit = SS.makeCanvas(w, h);
      const A = new SS.Painter(alb.ctx).at(-x0, -y0);
      const E = new SS.Painter(emit.ctx).at(-x0, -y0);
      const NP = SS.ShipView.NP;
      const q = (pts, col, Pt) => {
        const flat = [];
        for (const [gx, gy, z] of pts) flat.push(P.ix(gx, gy), P.iy(gx, gy, z));
        Pt.poly(flat, col);
      };
      const line = (a, b, col) => E.line(P.ix(a[0], a[1]), P.iy(a[0], a[1], a[2]), P.ix(b[0], b[1]), P.iy(b[0], b[1], b[2]), col);
      for (const r of rooms) {
        const pal = NP[r.type] || NP.corridor;
        const z0 = r.d * DZ - SLAB;
        const z1 = (r.d + r.dz) * DZ - SLAB;
        const { x, y } = r;
        const xw = x + r.w;
        const yh = y + r.h;
        if (r.status !== 'built') {
          for (const [a, b] of [[[x, y, z1], [xw, y, z1]], [[xw, y, z1], [xw, yh, z1]], [[xw, yh, z1], [x, yh, z1]], [[x, yh, z1], [x, y, z1]], [[xw, yh, z0], [xw, yh, z1]]]) line(a, b, rgba('#7af6ff', 0.45));
          continue;
        }
        q([[x, yh, z0], [xw, yh, z0], [xw, yh, z1], [x, yh, z1]], r.breached ? '#3a1820' : HULL.left, A);
        q([[xw, y, z0], [xw, yh, z0], [xw, yh, z1], [xw, y, z1]], r.breached ? '#2a1018' : HULL.right, A);
        q([[x, y, z1], [xw, y, z1], [xw, yh, z1], [x, yh, z1]], mix(pal.floor, '#b5bebd', 0.35), A);
        const neon = r.breached ? '#ff4a4a' : shade(pal.accent, 0.22);
        line([x, yh, z1], [xw, yh, z1], neon);
        line([xw, y, z1], [xw, yh, z1], neon);
        // Lit windows: one per cell per deck on the two visible faces.
        if (P.u >= 4 && !r.breached) {
          const glow = mix(pal.accent, '#ffe6b0', 0.45);
          for (let k = 0; k < r.dz; k++) {
            const zw = r.d * DZ + k * DZ + 14;
            for (let i = 0; i < r.w; i++) E.px(P.ix(x + i + 0.5, yh), P.iy(x + i + 0.5, yh, zw), glow);
            for (let j = 0; j < r.h; j++) E.px(P.ix(xw, y + j + 0.5), P.iy(xw, y + j + 0.5, zw), shade(glow, 0.8));
          }
        }
        if (ROOF_GEAR.has(r.type)) {
          const cx = P.ix(x + 0.5, y + 0.5);
          const cy = P.iy(x + 0.5, y + 0.5, z1);
          const s = P.u >= 8 ? 2 : 1;
          A.rect(cx - s, cy - s * 2, s * 2, s * 2, '#9a96b8');
          E.px(cx, cy - s * 2, D.TYPE[r.type].color);
        }
      }
      const mask = SS.makeMask(alb.canvas);
      return { key, alb: alb.canvas, emit: emit.canvas, mask, x0, y0 };
    }

    draw(L, view, t, P, lp) {
      const g = this.game;
      const A = new SS.Painter(L.alb.ctx);
      const E = new SS.Painter(L.emit.ctx);
      const Lc = L.light.ctx;
      const moving = g.nebula.moving();
      const b = g.ship.bounds();
      const cgx = (b.minX + b.maxX + 1) / 2;
      const cgy = (b.minY + b.maxY + 1) / 2;
      if (P.u <= 1) {
        this.drawMarker(A, E, Lc, P, t, cgx, cgy, moving, lp);
        return;
      }
      // Engine plumes behind the hull.
      for (const r of g.ship.rooms) {
        if (r.type !== 'engine' || r.status !== 'built' || r.breached) continue;
        const len = moving ? 2.2 : 0.5;
        const z = r.d * DZ + 12;
        const steps = Math.max(4, Math.round(len * P.u * 0.8));
        for (let s = steps; s >= 0; s--) {
          const f = s / steps;
          const gx = r.x - 0.2 - f * len;
          const gy = r.y + 0.5;
          const rad = Math.max(1, (moving ? 1.6 : 1) * (1 - f * 0.6) * P.u * 0.18);
          E.ellipse(P.ix(gx, gy), P.iy(gx, gy, z), rad, rad * 0.8, SS.ShipView.plume((1 - f) * (moving ? 0.9 : 0.5)));
        }
      }
      const s = this.sprite(P);
      if (!s.alb) return;
      L.alb.ctx.drawImage(s.alb, s.x0, s.y0);
      L.emit.ctx.drawImage(s.mask, s.x0, s.y0);
      L.emit.ctx.globalCompositeOperation = 'lighter';
      L.emit.ctx.drawImage(s.emit, s.x0, s.y0);
      L.emit.ctx.globalCompositeOperation = 'source-over';
      // The hull reads against the dark: a broad warm light over it, red under alert.
      const alert = g.combat.alert;
      const cx = P.ix(cgx, cgy);
      const cy = P.iy(cgx, cgy, (b.maxD + 1) * DZ * 0.5);
      lp.add(Lc, cx, cy, Math.max(30, (b.maxX - b.minX + 3) * P.u * 1.1), alert ? [1.25, 0.78, 0.62] : [1.1, 1.1, 1.06], 0.9, 0.7);
      // Moths swarming the ship show as sparks around it.
      for (const m of g.state.combat.creatures) E.px(P.ix(m.x, m.y), P.iy(m.x, m.y, m.z), Math.sin(t * 20 + m.id) > 0 ? '#9ff6ff' : '#e8ffff');
      E.at(0, 0);
      A.at(0, 0);
    }

    /* The ship as a marker on the chart. */
    drawMarker(A, E, Lc, P, t, cgx, cgy, moving, lp) {
      const g = this.game;
      const x = Math.round(P.ix(cgx, cgy));
      const y = Math.round(P.iy(cgx, cgy, 20));
      const alert = g.combat.alert;
      const col = alert ? '#ff5a6e' : '#5ef2ff';
      A.poly([x, y - 4, x + 4, y, x, y + 4, x - 4, y], '#d8dcf0');
      E.poly([x, y - 4, x + 4, y, x, y + 4, x - 4, y], '#000');
      E.poly([x, y - 2, x + 2, y, x, y + 2, x - 2, y], col);
      // Chevron along the bow (down-right on screen) and an engine trail behind.
      const bx = P.ix(1, 0) - P.ix(0, 0);
      const by = P.iy(1, 0, 0) - P.iy(0, 0, 0);
      const bl = Math.hypot(bx, by) || 1;
      const ux = bx / bl;
      const uy = by / bl;
      for (let i = 0; i < 3; i++) E.px(x + ux * (6 + i), y + uy * (6 + i), rgba(col, 0.9 - i * 0.2));
      if (moving) for (let i = 1; i < 7; i++) E.px(x - ux * (4 + i * 1.5), y - uy * (4 + i * 1.5), rgba('#5ef2ff', (1 - i / 7) * 0.7));
      const ring = 7 + (Math.sin(t * 2) + 1) * 1.5;
      for (let i = 0; i < 24; i++) {
        if (i % 2) continue;
        const a = (i / 24) * TAU + t;
        E.px(x + Math.cos(a) * ring, y + Math.sin(a) * ring * 0.7, rgba(col, 0.5));
      }
      lp.add(Lc, x, y, 16, [1.2, 1.2, 1.4], 0.6);
    }
  }

  SS.ShipLOD = ShipLOD;
})();
