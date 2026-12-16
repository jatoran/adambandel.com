/*
 * Isometric projection and primitives shared by the ship renderer and sprites.
 *
 * World pixels: ix(gx, gy) = (gx - gy) * HW;  iy(gx, gy, z) = (gx + gy) * HH - z * KZ.
 * The camera pitch is adjustable: HH = round(HW * sin(pitch)) and KZ = cos(pitch) / cos(30 deg),
 * so 30 deg reproduces classic 2:1 pixel isometric and larger values look more top-down.
 * Vertical sizes (z) are world units shared with the simulation (Defs.DECK_Z etc.).
 * Room sprites are painted on deck 0 and shifted up by deckPx(d) when drawn.
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;

  const P = { HW: 32, HH: 20, KZ: 0.9, pitch: 38.7, version: 0 };
  const PITCH_HH = [16, 17, 18, 19, 20, 21, 22, 23];

  function setPitchHH(hh) {
    const HH = Math.max(14, Math.min(24, Math.round(hh)));
    const s = HH / P.HW;
    const pitch = Math.asin(Math.min(0.99, s));
    P.HH = HH;
    P.KZ = Math.cos(pitch) / Math.cos(Math.PI / 6);
    P.pitch = Math.round((pitch * 180) / Math.PI * 10) / 10;
    P.version += 1;
    return P.pitch;
  }

  const ix = (gx, gy) => (gx - gy) * P.HW;
  const iy = (gx, gy, z) => (gx + gy) * P.HH - z * P.KZ;
  const deckPx = (d) => Math.round(d * D.DECK_Z * P.KZ);
  const zpx = (z) => Math.round(z * P.KZ);

  /* Inverse projection onto the horizontal plane at height z. */
  function cellAt(wx, wy, z) {
    const a = wx / P.HW;
    const b = (wy + z * P.KZ) / P.HH;
    return { gx: (a + b) / 2, gy: (b - a) / 2 };
  }

  function quad(A, pts, col) {
    const flat = [];
    for (const [gx, gy, z] of pts) flat.push(ix(gx, gy), iy(gx, gy, z));
    A.poly(flat, col);
  }

  function isoLine(A, a, b, col) {
    A.line(ix(a[0], a[1]), iy(a[0], a[1], a[2]), ix(b[0], b[1]), iy(b[0], b[1], b[2]), col);
  }

  /* Box with back-top corner (gx, gy) in cell units, height dz (world z), base z. */
  function isoBox(A, gx, gy, z, dx, dy, dz, top, left, right, edge) {
    quad(A, [[gx, gy + dy, z], [gx + dx, gy + dy, z], [gx + dx, gy + dy, z + dz], [gx, gy + dy, z + dz]], left);
    quad(A, [[gx + dx, gy, z], [gx + dx, gy + dy, z], [gx + dx, gy + dy, z + dz], [gx + dx, gy, z + dz]], right);
    quad(A, [[gx, gy, z + dz], [gx + dx, gy, z + dz], [gx + dx, gy + dy, z + dz], [gx, gy + dy, z + dz]], top);
    if (edge) {
      isoLine(A, [gx, gy + dy, z + dz], [gx + dx, gy + dy, z + dz], edge);
      isoLine(A, [gx + dx, gy, z + dz], [gx + dx, gy + dy, z + dz], edge);
    }
  }

  /* Vertical cylinder centered at (gx, gy), radius r (cells), height dz (world z). */
  function isoCyl(A, gx, gy, z, r, dz, side, sideDark, top) {
    const { mix } = SS.util;
    const cx = ix(gx, gy);
    const base = iy(gx, gy, z);
    const rx = r * P.HW * 1.414;
    const ry = r * P.HH * 1.414;
    const h = zpx(dz);
    A.ellipse(cx, base, rx, ry, sideDark);
    for (let x = Math.ceil(cx - rx); x < cx + rx; x++) {
      const t = (x + 0.5 - cx) / rx;
      A.rect(x, base - h, 1, h, t < -0.2 ? side : t < 0.45 ? mix(side, sideDark, 0.45) : sideDark);
    }
    if (top) A.ellipse(cx, base - h, rx, ry, top);
  }

  /*
   * Projection at any view scale u (iso half-width in px per cell). u = P.HW is the ship's detail
   * scale (identical to ix / iy); smaller u draws the same ship frame smaller for the zoomed-out
   * levels, keeping the pitch.
   */
  function proj(u) {
    const k = u / P.HW;
    const hh = P.HH * k;
    const kz = P.KZ * k;
    return {
      u,
      k,
      hh,
      kz,
      ix: (gx, gy) => (gx - gy) * u,
      iy: (gx, gy, z) => (gx + gy) * hh - z * kz,
      zpx: (z) => z * kz,
      cellAt(wx, wy, z) {
        const a = wx / u;
        const b = (wy + z * kz) / hh;
        return { gx: (a + b) / 2, gy: (b - a) / 2 };
      },
    };
  }

  /* Outline of a room footprint box (used for ghosts, selection, placement). */
  function boxEdges(E, x, y, w, h, z0, z1, col, base) {
    const zb = base || 0;
    for (const z of [z0, z1]) {
      isoLine(E, [x, y, z + zb], [x + w, y, z + zb], col);
      isoLine(E, [x + w, y, z + zb], [x + w, y + h, z + zb], col);
      isoLine(E, [x + w, y + h, z + zb], [x, y + h, z + zb], col);
      isoLine(E, [x, y + h, z + zb], [x, y, z + zb], col);
    }
    for (const [gx, gy] of [[x, y], [x + w, y], [x + w, y + h], [x, y + h]]) isoLine(E, [gx, gy, z0 + zb], [gx, gy, z1 + zb], col);
  }

  SS.Iso = { P, PITCH_HH, setPitchHH, ix, iy, deckPx, zpx, cellAt, proj, quad, isoLine, isoBox, isoCyl, boxEdges };
})();
