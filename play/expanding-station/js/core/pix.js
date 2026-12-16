/*
 * Crisp pixel-art raster helpers for Canvas2D.
 * Canvas path filling anti-aliases edges, which smears pixel art, so every primitive here
 * rasterizes itself into whole-pixel fillRect spans (pixel-center sampling).
 */
(function () {
  'use strict';

  const SS = (window.SS = window.SS || {});
  const { clamp, lightCss } = SS.util;

  class Painter {
    constructor(ctx) {
      this.ctx = ctx;
      this.ox = 0;
      this.oy = 0;
    }

    at(ox, oy) {
      this.ox = Math.round(ox);
      this.oy = Math.round(oy);
      return this;
    }

    rect(x, y, w, h, c) {
      x = Math.round(x);
      y = Math.round(y);
      w = Math.round(w);
      h = Math.round(h);
      if (w <= 0 || h <= 0) return;
      this.ctx.fillStyle = c;
      this.ctx.fillRect(this.ox + x, this.oy + y, w, h);
    }

    px(x, y, c) {
      this.ctx.fillStyle = c;
      this.ctx.fillRect(this.ox + Math.round(x), this.oy + Math.round(y), 1, 1);
    }

    hl(x, y, len, c) {
      this.rect(x, y, len, 1, c);
    }

    vl(x, y, len, c) {
      this.rect(x, y, 1, len, c);
    }

    frame(x, y, w, h, c) {
      this.rect(x, y, w, 1, c);
      this.rect(x, y + h - 1, w, 1, c);
      this.rect(x, y + 1, 1, h - 2, c);
      this.rect(x + w - 1, y + 1, 1, h - 2, c);
    }

    line(x0, y0, x1, y1, c) {
      x0 = Math.round(x0);
      y0 = Math.round(y0);
      x1 = Math.round(x1);
      y1 = Math.round(y1);
      const ctx = this.ctx;
      ctx.fillStyle = c;
      const dx = Math.abs(x1 - x0);
      const dy = -Math.abs(y1 - y0);
      const sx = x0 < x1 ? 1 : -1;
      const sy = y0 < y1 ? 1 : -1;
      let err = dx + dy;
      for (let guard = 0; guard < 4096; guard++) {
        ctx.fillRect(this.ox + x0, this.oy + y0, 1, 1);
        if (x0 === x1 && y0 === y1) break;
        const e2 = 2 * err;
        if (e2 >= dy) {
          err += dy;
          x0 += sx;
        }
        if (e2 <= dx) {
          err += dx;
          y0 += sy;
        }
      }
    }

    /* Filled circle; (cx, cy) is the geometric center (use n + 0.5 to center on a pixel). */
    circle(cx, cy, r, c) {
      this.ellipse(cx, cy, r, r, c);
    }

    ellipse(cx, cy, rx, ry, c) {
      if (rx <= 0 || ry <= 0) return;
      const ctx = this.ctx;
      ctx.fillStyle = c;
      const y0 = Math.floor(cy - ry);
      const y1 = Math.ceil(cy + ry);
      for (let y = y0; y < y1; y++) {
        const dy = (y + 0.5 - cy) / ry;
        if (dy * dy > 1) continue;
        const dx = rx * Math.sqrt(1 - dy * dy);
        const a = Math.ceil(cx - dx - 0.5);
        const b = Math.floor(cx + dx - 0.5);
        if (b >= a) ctx.fillRect(this.ox + a, this.oy + y, b - a + 1, 1);
      }
    }

    /* Annulus between radii r0 < r1. */
    ring(cx, cy, r0, r1, c) {
      const ctx = this.ctx;
      ctx.fillStyle = c;
      const y0 = Math.floor(cy - r1);
      const y1 = Math.ceil(cy + r1);
      for (let y = y0; y < y1; y++) {
        const dy = y + 0.5 - cy;
        if (dy * dy > r1 * r1) continue;
        const outer = Math.sqrt(r1 * r1 - dy * dy);
        const inner = dy * dy < r0 * r0 ? Math.sqrt(r0 * r0 - dy * dy) : -1;
        if (inner < 0) {
          const a = Math.ceil(cx - outer - 0.5);
          const b = Math.floor(cx + outer - 0.5);
          if (b >= a) ctx.fillRect(this.ox + a, this.oy + y, b - a + 1, 1);
        } else {
          const a = Math.ceil(cx - outer - 0.5);
          const b = Math.floor(cx - inner - 0.5);
          if (b >= a) ctx.fillRect(this.ox + a, this.oy + y, b - a + 1, 1);
          const c2 = Math.ceil(cx + inner - 0.5);
          const d = Math.floor(cx + outer - 0.5);
          if (d >= c2) ctx.fillRect(this.ox + c2, this.oy + y, d - c2 + 1, 1);
        }
      }
    }

    /* Scanline polygon fill. pts = [x0, y0, x1, y1, ...] (any simple polygon). */
    poly(pts, c) {
      const n = pts.length / 2;
      if (n < 3) return;
      let minY = Infinity;
      let maxY = -Infinity;
      for (let i = 0; i < n; i++) {
        const y = pts[i * 2 + 1];
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
      const ctx = this.ctx;
      ctx.fillStyle = c;
      const xs = [];
      for (let y = Math.floor(minY); y < Math.ceil(maxY); y++) {
        const sy = y + 0.5;
        xs.length = 0;
        for (let i = 0; i < n; i++) {
          const ax = pts[i * 2];
          const ay = pts[i * 2 + 1];
          const j = (i + 1) % n;
          const bx = pts[j * 2];
          const by = pts[j * 2 + 1];
          if ((ay <= sy && by > sy) || (by <= sy && ay > sy)) {
            xs.push(ax + ((sy - ay) * (bx - ax)) / (by - ay));
          }
        }
        xs.sort((p, q) => p - q);
        for (let k = 0; k + 1 < xs.length; k += 2) {
          const a = Math.ceil(xs[k] - 0.5);
          const b = Math.ceil(xs[k + 1] - 0.5);
          if (b > a) ctx.fillRect(this.ox + a, this.oy + y, b - a, 1);
        }
      }
    }

    /* Checkerboard dither of color c over a rect; parity selects the checker phase. */
    dither(x, y, w, h, c, parity = 0) {
      const ctx = this.ctx;
      ctx.fillStyle = c;
      x = Math.round(x);
      y = Math.round(y);
      for (let j = 0; j < h; j++) {
        for (let i = (j + parity + x + y) & 1; i < w; i += 2) {
          ctx.fillRect(this.ox + x + i, this.oy + y + j, 1, 1);
        }
      }
    }

    /* Sparse dither: every 4th pixel in a Bayer-ish pattern, for subtle texture. */
    sparse(x, y, w, h, c, phase = 0) {
      const ctx = this.ctx;
      ctx.fillStyle = c;
      x = Math.round(x);
      y = Math.round(y);
      for (let j = 0; j < h; j++) {
        const row = (y + j + phase) & 1;
        for (let i = ((x + j + phase) & 1) * 2 + row; i < w; i += 4) {
          if (((x + i + y + j + phase) & 3) === 0) ctx.fillRect(this.ox + x + i, this.oy + y + j, 1, 1);
        }
      }
    }

    /* Draws a canvas sprite with integer placement. */
    blit(img, x, y) {
      this.ctx.drawImage(img, this.ox + Math.round(x), this.oy + Math.round(y));
    }
  }

  /*
   * Light painter: additive radial lights into the light buffer.
   * Colors are in light units (1.0 = neutral); gradients are cached per context and color.
   */
  class LightPainter {
    constructor() {
      this.cache = new WeakMap();
    }

    gradient(ctx, r, g, b, profile) {
      let m = this.cache.get(ctx);
      if (!m) {
        m = new Map();
        this.cache.set(ctx, m);
      }
      const qr = Math.round(r * 40);
      const qg = Math.round(g * 40);
      const qb = Math.round(b * 40);
      const key = `${qr},${qg},${qb},${profile}`;
      let grad = m.get(key);
      if (!grad) {
        grad = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        const stops = LightPainter.PROFILES[profile] || LightPainter.PROFILES.soft;
        for (const [o, k] of stops) grad.addColorStop(o, lightCss((qr / 40) * k, (qg / 40) * k, (qb / 40) * k));
        m.set(key, grad);
      }
      return grad;
    }

    /* Radial light at (x, y) with radius r; sy squashes vertically (0.5 for isometric floor pools). */
    add(ctx, x, y, r, col, k = 1, sy = 1, profile = 'soft') {
      if (k <= 0.002 || r <= 0) return;
      const g = this.gradient(ctx, col[0], col[1], col[2], profile);
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp(k, 0, 1);
      ctx.translate(x, y);
      ctx.scale(r, r * sy);
      ctx.fillStyle = g;
      ctx.fillRect(-1, -1, 2, 2);
      if (k > 1) {
        ctx.globalAlpha = clamp(k - 1, 0, 1);
        ctx.fillRect(-1, -1, 2, 2);
      }
      ctx.restore();
    }

    /* Wedge-shaped light (spotlight / lamp cone) from (x, y) along angle a with half-angle spread. */
    cone(ctx, x, y, a, spread, len, col, k = 1) {
      if (k <= 0.002) return;
      const g = this.gradient(ctx, col[0], col[1], col[2], 'cone');
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp(k, 0, 1);
      ctx.translate(x, y);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.arc(0, 0, len, a - spread, a + spread);
      ctx.closePath();
      ctx.clip();
      ctx.scale(len, len);
      ctx.fillStyle = g;
      ctx.fillRect(-1, -1, 2, 2);
      ctx.restore();
    }

    /* Flat light fill (ambient) using source-over so it replaces what is underneath. */
    fill(ctx, x, y, w, h, col) {
      ctx.fillStyle = lightCss(col[0], col[1], col[2]);
      ctx.fillRect(x, y, w, h);
    }
  }

  LightPainter.PROFILES = {
    soft: [
      [0, 1],
      [0.18, 0.82],
      [0.42, 0.46],
      [0.7, 0.16],
      [1, 0],
    ],
    tight: [
      [0, 1],
      [0.25, 0.55],
      [0.5, 0.18],
      [1, 0],
    ],
    wide: [
      [0, 1],
      [0.35, 0.75],
      [0.7, 0.32],
      [1, 0],
    ],
    cone: [
      [0, 1],
      [0.3, 0.7],
      [0.65, 0.28],
      [1, 0],
    ],
  };

  /* Offscreen canvas factory. */
  function makeCanvas(w, h, opaque) {
    const c = document.createElement('canvas');
    c.width = Math.max(1, Math.ceil(w));
    c.height = Math.max(1, Math.ceil(h));
    const ctx = c.getContext('2d', { alpha: !opaque });
    ctx.imageSmoothingEnabled = false;
    return { canvas: c, ctx };
  }

  /* Black silhouette of a sprite: drawn into the emissive layer to occlude glow behind it. */
  function makeMask(canvas) {
    const m = makeCanvas(canvas.width, canvas.height);
    m.ctx.drawImage(canvas, 0, 0);
    m.ctx.globalCompositeOperation = 'source-in';
    m.ctx.fillStyle = '#000';
    m.ctx.fillRect(0, 0, canvas.width, canvas.height);
    return m.canvas;
  }

  SS.Painter = Painter;
  SS.LightPainter = LightPainter;
  SS.makeCanvas = makeCanvas;
  SS.makeMask = makeMask;
})();
