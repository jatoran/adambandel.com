/*
 * Room furniture ("props"): static painters (cached into sprites), their lights, and per-frame
 * animated overlays. Painters receive (A, E, gx, gy, pal, rng, dx, dy) where A/E paint albedo and
 * emissive at deck 0 in absolute grid coordinates, dx/dy is the prop footprint in cells, and z is
 * in world units (heights scale with the camera pitch through Iso.iy / Iso.zpx).
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const I = SS.Iso;
  const { ix, iy, zpx, quad, isoLine, isoBox, isoCyl } = I;
  const { mix, shade, rgba, hash, TAU } = SS.util;

  const PROPS = {
    forge(A, E, gx, gy) {
      isoBox(A, gx, gy, 0, 0.5, 0.5, 5, '#697087', '#42485e', '#252c40');
      isoBox(A, gx + 0.08, gy + 0.08, 5, 0.34, 0.34, 14, '#99725b', '#624839', '#382b30', '#dfa878');
      quad(E, [[gx + 0.10, gy + 0.42, 8], [gx + 0.4, gy + 0.42, 8], [gx + 0.4, gy + 0.42, 15], [gx + 0.1, gy + 0.42, 15]], '#ff873c');
      isoBox(A, gx + 0.16, gy + 0.14, 19, 0.16, 0.18, 5, '#c5b1a0', '#76655b', '#49404a');
    },
    shieldCore(A, E, gx, gy) {
      isoCyl(A, gx + 0.25, gy + 0.25, 0, 0.24, 5, '#657e9f', '#354c6d', '#183351');
      isoCyl(A, gx + 0.25, gy + 0.25, 5, 0.12, 20, '#80c6e7', '#3b689f', '#244477');
      for (const z of [8, 14, 20]) E.ring(ix(gx + 0.25, gy + 0.25), iy(gx + 0.25, gy + 0.25, z), 9, 4, '#72e8ff');
    },
    console(A, E, gx, gy, pal) {
      isoBox(A, gx + 0.03, gy + 0.03, 0, 0.19, 0.19, 9, '#3a3466', '#2a2450', '#1c1838', '#5a5290');
      quad(E, [[gx + 0.03, gy + 0.22, 6], [gx + 0.22, gy + 0.22, 6], [gx + 0.22, gy + 0.22, 9], [gx + 0.03, gy + 0.22, 9]], shade(pal.accent, 0.55));
      quad(E, [[gx + 0.05, gy + 0.05, 9], [gx + 0.2, gy + 0.05, 9], [gx + 0.2, gy + 0.2, 9], [gx + 0.05, gy + 0.2, 9]], shade(pal.accent, 0.25));
    },
    bed(A, E, gx, gy, pal, r) {
      const blanket = r.pick(['#3f62b8', '#b8433f', '#3f9a6a', '#8a4fb8', '#c8883a']);
      isoBox(A, gx + 0.02, gy + 0.02, 0, 0.21, 0.21, 4, '#d8d4e8', '#8a86a8', '#5a5680');
      quad(A, [[gx + 0.02, gy + 0.09, 4.5], [gx + 0.23, gy + 0.09, 4.5], [gx + 0.23, gy + 0.23, 4.5], [gx + 0.02, gy + 0.23, 4.5]], blanket);
      quad(A, [[gx + 0.02, gy + 0.23, 2], [gx + 0.23, gy + 0.23, 2], [gx + 0.23, gy + 0.23, 4.5], [gx + 0.02, gy + 0.23, 4.5]], shade(blanket, 0.7));
      isoBox(A, gx + 0.02, gy + 0.02, 0, 0.21, 0.02, 9, '#5a5680', '#3e3a60', '#2c2848');
    },
    locker(A, E, gx, gy, pal) {
      isoBox(A, gx + 0.04, gy + 0.04, 0, 0.17, 0.17, 18, '#4a4478', '#353060', '#252046', '#6a62a0');
      quad(E, [[gx + 0.21, gy + 0.08, 14], [gx + 0.21, gy + 0.11, 14], [gx + 0.21, gy + 0.11, 15], [gx + 0.21, gy + 0.08, 15]], pal.accent);
    },
    desk(A, E, gx, gy) {
      isoBox(A, gx + 0.02, gy + 0.02, 0, 0.21, 0.21, 7, '#6a4a3a', '#4a3226', '#33221a');
      isoBox(A, gx + 0.05, gy + 0.05, 7, 0.06, 0.08, 5, '#2a2a40', '#1e1e30', '#141424');
      quad(E, [[gx + 0.11, gy + 0.05, 8], [gx + 0.11, gy + 0.13, 8], [gx + 0.11, gy + 0.13, 11], [gx + 0.11, gy + 0.05, 11]], '#2a7aa0');
      isoCyl(A, gx + 0.18, gy + 0.18, 7, 0.02, 5, '#8a8aa8', '#5a5a78', '#ffd08a');
      E.px(ix(gx + 0.18, gy + 0.18), iy(gx + 0.18, gy + 0.18, 13), '#ffd08a');
    },
    plant(A, E, gx, gy, pal, r) {
      isoCyl(A, gx + 0.12, gy + 0.12, 0, 0.06, 5, '#9a5a3a', '#6a3a26', '#3a2418');
      const cx = ix(gx + 0.12, gy + 0.12);
      const cy = iy(gx + 0.12, gy + 0.12, 10);
      A.ellipse(cx, cy, 5, 4, '#1e6a2e');
      A.ellipse(cx - 1, cy - 1, 3.5, 2.5, '#3aa040');
      A.px(cx - 2, cy - 2, '#8ae070');
      if (r() < 0.5) A.px(cx + 2, cy, '#ff7ab0');
    },
    crates(A, E, gx, gy, pal, r) {
      const cols = ['#c8752d', '#2f7a78', '#6b7a35', '#5b6070', '#a8433a'];
      let z = 0;
      const n = r.int(1, 3);
      for (let i = 0; i < n; i++) {
        const s = i === 0 ? 0.2 : 0.14 + r() * 0.04;
        const o = (0.21 - s) / 2 + 0.02;
        const col = r.pick(cols);
        const h = r.int(6, 8);
        isoBox(A, gx + o, gy + o, z, s, s, h, mix(col, '#ffffff', 0.2), col, shade(col, 0.6), mix(col, '#ffffff', 0.45));
        z += h;
      }
    },
    rack(A, E, gx, gy, pal) {
      isoBox(A, gx + 0.03, gy + 0.03, 0, 0.19, 0.19, 1, '#3a3a50', '#2a2a40', '#1e1e30');
      for (const z of [0, 8]) {
        isoBox(A, gx + 0.03, gy + 0.03, z, 0.19, 0.19, 2, '#4a3a2a', '#3a2c20', '#2a1e16');
        for (let i = 0; i < 4; i++) {
          const px = ix(gx + 0.06 + i * 0.045, gy + 0.12);
          const py = iy(gx + 0.06 + i * 0.045, gy + 0.12, z + 3);
          A.rect(px - 1, py - 2, 3, 2, i % 2 ? '#3aa040' : '#2a8a3a');
          A.px(px, py - 3, '#8ae070');
        }
        isoLine(E, [gx + 0.04, gy + 0.21, z + 6.5], [gx + 0.21, gy + 0.21, z + 6.5], rgba(pal.accent, 0.8));
      }
      A.vl(ix(gx + 0.03, gy + 0.22), iy(gx + 0.03, gy + 0.22, 15), zpx(15), '#5a5a78');
      A.vl(ix(gx + 0.22, gy + 0.22), iy(gx + 0.22, gy + 0.22, 15), zpx(15), '#3a3a58');
    },
    planterBed(A, E, gx, gy, pal, r, dx, dy) {
      isoBox(A, gx + 0.03, gy + 0.03, 0, dx - 0.06, dy - 0.06, 5, '#3a2416', '#4a4a64', '#33334a', '#6a6a8a');
      for (let j = 0; j < dy * 6; j++) {
        for (let i = 0; i < dx * 10; i++) {
          const gxp = gx + 0.1 + i / 10;
          const gyp = gy + 0.1 + j / 6;
          if (gxp > gx + dx - 0.08 || gyp > gy + dy - 0.08) continue;
          const px = ix(gxp, gyp);
          const py = iy(gxp, gyp, 5);
          A.ellipse(px, py - 2, 2.5, 2, '#1e6a2e');
          A.ellipse(px - 0.5, py - 2.5, 1.5, 1.2, '#3aa040');
          A.px(px - 1, py - 3, r() < 0.2 ? '#ff6a4a' : '#8ae070');
        }
      }
      isoLine(E, [gx + 0.05, gy + dy / 2, 16], [gx + dx - 0.05, gy + dy / 2, 16], rgba(pal.accent, 0.9));
    },
    tank(A, E, gx, gy, pal) {
      isoCyl(A, gx + 0.12, gy + 0.12, 0, 0.09, 16, '#7a7aa0', '#46466a', '#9a9ac0');
      E.px(ix(gx + 0.12, gy + 0.12) - 2, iy(gx + 0.12, gy + 0.12, 10), pal.accent);
    },
    specimen(A, E, gx, gy) {
      isoCyl(A, gx + 0.12, gy + 0.12, 0, 0.08, 3, '#5a5a78', '#3a3a58', '#6a6a8a');
      isoCyl(A, gx + 0.12, gy + 0.12, 3, 0.065, 16, rgba('#7affb0', 0.35), rgba('#4ac080', 0.35), rgba('#aaffd0', 0.4));
      const cx = ix(gx + 0.12, gy + 0.12);
      const cy = iy(gx + 0.12, gy + 0.12, 3);
      E.rect(cx - 3, cy - zpx(15), 6, zpx(14), '#1a6a3a');
      A.rect(cx - 1, cy - zpx(11), 2, zpx(5), '#1a3a2a');
      isoCyl(A, gx + 0.12, gy + 0.12, 19, 0.08, 3, '#5a5a78', '#3a3a58', '#7a7a9a');
    },
    pod(A, E, gx, gy) {
      isoBox(A, gx + 0.03, gy + 0.03, 0, 0.19, 0.19, 3, '#d8dce8', '#9aa0b8', '#6a7090');
      const cx = ix(gx + 0.12, gy + 0.12);
      const cy = iy(gx + 0.12, gy + 0.12, 3);
      A.ellipse(cx, cy - zpx(7), 5, zpx(8), rgba('#9af0ff', 0.4));
      E.ellipse(cx, cy - zpx(7), 4, zpx(7), '#1a6a7a');
      A.rect(cx - 1, cy - zpx(11), 2, zpx(7), '#1a3a4a');
      A.ellipse(cx, cy - zpx(15), 5, 2, '#d8dce8');
    },
    cross(A, E, gx, gy) {
      isoBox(A, gx + 0.04, gy + 0.04, 0, 0.17, 0.17, 12, '#e8ecf4', '#b0b8c8', '#7a8298');
      const cx = ix(gx + 0.215, gy + 0.125);
      const cy = iy(gx + 0.215, gy + 0.125, 8);
      E.rect(cx - 1, cy - 3, 2, 6, '#ff3a5a');
      E.rect(cx - 3, cy - 1, 6, 2, '#ff3a5a');
    },
    holo(A, E, gx, gy) {
      isoCyl(A, gx, gy, 0, 0.16, 6, '#4a4478', '#2a2450', '#5a5290');
      E.ellipse(ix(gx, gy), iy(gx, gy, 6), 6, 3, '#1a6a7a');
    },
    bench(A, E, gx, gy) {
      isoBox(A, gx + 0.02, gy + 0.08, 0, 0.21, 0.08, 4, '#8a5a3a', '#6a4228', '#4a2e1c');
    },
    tree(A, E, gx, gy, pal, r) {
      const k = I.P.KZ;
      const cx = ix(gx, gy);
      const cy = iy(gx, gy, 0);
      A.ellipse(cx, cy, 12, 6 * (I.P.HH / 16), '#1a2e14');
      A.rect(cx - 2, cy - Math.round(26 * k), 4, Math.round(26 * k), '#6a4428');
      A.vl(cx - 2, cy - Math.round(26 * k), Math.round(26 * k), '#8a5a34');
      const blobs = [[0, -38, 16, 12], [-10, -30, 11, 9], [10, -31, 11, 9], [-3, -48, 11, 8], [6, -44, 10, 8]];
      for (const [dx, dy, rx, ry] of blobs) A.ellipse(cx + dx, cy + dy * k, rx, ry, '#1f5a26');
      for (const [dx, dy, rx, ry] of blobs) A.ellipse(cx + dx - 1, cy + dy * k - 2, rx - 3, ry - 3, '#3a8a32');
      for (const [dx, dy, rx, ry] of blobs) A.ellipse(cx + dx - 3, cy + dy * k - 4, rx - 7, ry - 6, '#7ac84a');
      for (let i = 0; i < 7; i++) A.px(cx + r.int(-13, 13), cy - r.int(30, 50) * k, i % 2 ? '#ff9ac0' : '#ffe07a');
    },
    pond(A, E, gx, gy, pal, r, dx, dy) {
      quad(A, [[gx, gy, 0.5], [gx + dx, gy, 0.5], [gx + dx, gy + dy, 0.5], [gx, gy + dy, 0.5]], '#1a4a6a');
      quad(E, [[gx + 0.03, gy + 0.03, 0.5], [gx + dx - 0.03, gy + 0.03, 0.5], [gx + dx - 0.03, gy + dy - 0.03, 0.5], [gx + 0.03, gy + dy - 0.03, 0.5]], '#0e3048');
    },
    lamp(A, E, gx, gy, pal) {
      const cx = ix(gx + 0.12, gy + 0.12);
      const cy = iy(gx + 0.12, gy + 0.12, 0);
      A.vl(cx, cy - zpx(18), zpx(18), '#5a5a78');
      A.rect(cx - 1, cy - zpx(20), 3, 2, '#3a3a58');
      E.rect(cx - 1, cy - zpx(19), 3, 1, pal.accent);
    },
    pad(A, E, gx, gy, pal, r, dx, dy) {
      quad(A, [[gx, gy, 0.5], [gx + dx, gy, 0.5], [gx + dx, gy + dy, 0.5], [gx, gy + dy, 0.5]], '#2a3040');
      isoLine(A, [gx + 0.05, gy + dy / 2, 1], [gx + dx - 0.05, gy + dy / 2, 1], '#e2ac38');
      for (const [a, b] of [[0, 0], [dx, 0], [dx, dy], [0, dy]]) E.px(ix(gx + a, gy + b), iy(gx + a, gy + b, 1), pal.accent);
    },
    engineCore(A, E, gx, gy) {
      isoBox(A, gx + 0.05, gy + 0.05, 0, 0.4, 0.4, 3, '#3a3a58', '#2a2a40', '#1e1e30');
      isoCyl(A, gx + 0.25, gy + 0.25, 3, 0.17, 20, '#6a6a90', '#3a3a5a', '#8a8ab0');
      for (const z of [8, 15]) {
        const cx = ix(gx + 0.25, gy + 0.25);
        const cy = iy(gx + 0.25, gy + 0.25, z);
        A.ellipse(cx, cy, 11, 5.5 * (I.P.HH / 16), '#2a2a44');
        E.ellipse(cx, cy + 1, 9, 3.5 * (I.P.HH / 16), '#2a5aaa');
      }
    },
    reactorCore(A, E, gx, gy) {
      const H = 58;
      isoCyl(A, gx + 0.25, gy + 0.25, 0, 0.22, 6, '#5a3a3a', '#3a2222', '#6a4444');
      isoCyl(A, gx + 0.25, gy + 0.25, 6, 0.13, H - 6, rgba('#ffb070', 0.3), rgba('#c06030', 0.3), null);
      const cx = ix(gx + 0.25, gy + 0.25);
      const cy = iy(gx + 0.25, gy + 0.25, 6);
      E.rect(cx - 5, cy - zpx(H - 6), 10, zpx(H - 6), '#5a2208');
      for (const z of [16, 30, 44]) {
        const yy = iy(gx + 0.25, gy + 0.25, z);
        A.ellipse(cx, yy, 9, 4.5 * (I.P.HH / 16), '#5a5a78');
        A.ellipse(cx, yy - 1, 8, 3.5 * (I.P.HH / 16), '#8a8aa8');
      }
      isoCyl(A, gx + 0.25, gy + 0.25, H, 0.18, 5, '#5a3a3a', '#3a2222', '#7a5050');
    },
    dispenser(A, E, gx, gy, pal) {
      isoBox(A, gx + 0.03, gy + 0.02, 0, 0.44, 0.12, 20, '#5a5488', '#433d70', '#2e2950', '#7a72b0');
      quad(E, [[gx + 0.08, gy + 0.14, 10], [gx + 0.4, gy + 0.14, 10], [gx + 0.4, gy + 0.14, 17], [gx + 0.08, gy + 0.14, 17]], '#3a2a10');
      quad(E, [[gx + 0.1, gy + 0.14, 13], [gx + 0.22, gy + 0.14, 13], [gx + 0.22, gy + 0.14, 16], [gx + 0.1, gy + 0.14, 16]], pal.accent);
      quad(E, [[gx + 0.26, gy + 0.14, 13], [gx + 0.38, gy + 0.14, 13], [gx + 0.38, gy + 0.14, 16], [gx + 0.26, gy + 0.14, 16]], '#ff7a5a');
      isoBox(A, gx + 0.08, gy + 0.14, 6, 0.32, 0.04, 1.5, '#9a96c0', '#6a668a', '#4a4668');
    },
    table(A, E, gx, gy, pal, r, dx, dy) {
      isoBox(A, gx + 0.06, gy + 0.06, 0, dx - 0.12, dy - 0.12, 7, '#7a5a44', '#5a4030', '#402c20', '#9a7a5a');
      for (let i = 0; i < 4; i++) {
        const px = gx + 0.14 + (i % 2) * (dx - 0.28);
        const py = gy + 0.14 + Math.floor(i / 2) * (dy - 0.28);
        A.ellipse(ix(px, py), iy(px, py, 7.5), 2.5, 1.5, '#e8e4f0');
        A.px(ix(px, py), iy(px, py, 8), r.pick(['#ff9a5a', '#9aef6a', '#ffd84a']));
      }
      const cx = gx + dx / 2;
      const cy = gy + dy / 2;
      isoCyl(A, cx, cy, 7, 0.03, 4, '#6a6a8a', '#4a4a6a', null);
      E.ellipse(ix(cx, cy), iy(cx, cy, 12), 2.5, 1.5, '#ffcf7a');
    },
    liftTube(A, E, gx, gy, pal, r, dx, dy) {
      const cx = gx + dx / 2;
      const cy = gy + dy / 2;
      const rx = dx * 0.48 * I.P.HW * 1.414;
      const ry = dx * 0.48 * I.P.HH * 1.414;
      A.ellipse(ix(cx, cy), iy(cx, cy, 0.5), rx, ry, '#2a2848');
      A.ellipse(ix(cx, cy), iy(cx, cy, 1), rx - 3, ry - 2, '#3e3a6a');
      for (let a = 0; a < 48; a++) {
        const th = (a / 48) * TAU;
        E.px(ix(cx, cy) + Math.cos(th) * (rx - 1), iy(cx, cy, 1) + Math.sin(th) * (ry - 1), shade(pal.accent, 0.8));
      }
      for (const [ox, oy] of [[-1, 0], [0, -1], [1, 0], [0, 1]]) {
        const px = cx + ox * dx * 0.36;
        const py = cy + oy * dy * 0.36;
        A.vl(ix(px, py), iy(px, py, D.WALL_Z), zpx(D.WALL_Z), ox + oy < 0 ? '#4a4a70' : '#5a5a80');
        E.px(ix(px, py), iy(px, py, D.WALL_Z), pal.accent);
      }
    },
    workbench(A, E, gx, gy, pal, r, dx, dy) {
      isoBox(A, gx + 0.03, gy + 0.03, 0, dx - 0.06, dy - 0.06, 8, '#6a6a88', '#4a4a68', '#34344c', '#8a8aa8');
      quad(A, [[gx + 0.06, gy + 0.06, 8.2], [gx + dx - 0.06, gy + 0.06, 8.2], [gx + dx - 0.06, gy + dy - 0.06, 8.2], [gx + 0.06, gy + dy - 0.06, 8.2]], '#3a3a50');
      isoBox(A, gx + 0.1, gy + 0.06, 8, 0.1, 0.1, 4, '#c8752d', '#9a5a22', '#6a3a16');
      isoBox(A, gx + dx - 0.18, gy + 0.08, 8, 0.08, 0.08, 3, '#5a6070', '#454a58', '#30343e');
      quad(E, [[gx + 0.03, gy + dy - 0.03, 5], [gx + dx - 0.03, gy + dy - 0.03, 5], [gx + dx - 0.03, gy + dy - 0.03, 6], [gx + 0.03, gy + dy - 0.03, 6]], shade(pal.accent, 0.6));
    },
    dishMount(A, E, gx, gy, pal, r, dx, dy) {
      const cx = gx + dx / 2;
      const cy = gy + dy / 2;
      isoCyl(A, cx, cy, 0, 0.16, 4, '#4a4a70', '#2e2e4a', '#5a5a80');
      isoCyl(A, cx, cy, 4, 0.05, D.WALL_Z + 2, '#8a8ab0', '#4a4a6a', '#9a9ac0');
      for (const z of [10, 20]) E.px(ix(cx, cy) - 1, iy(cx, cy, z), pal.accent);
    },
    turretBase(A, E, gx, gy, pal, r, dx, dy) {
      const cx = gx + dx / 2;
      const cy = gy + dy / 2;
      isoCyl(A, cx, cy, 0, 0.2, 6, '#5a3a44', '#3a2230', '#6a4a54');
      isoCyl(A, cx, cy, 6, 0.09, D.WALL_Z - 4, '#7a6a80', '#4a3a50', '#8a7a90');
      for (const z of [12, 22]) {
        const yy = iy(cx, cy, z);
        A.ellipse(ix(cx, cy), yy, 7, 3.5 * (I.P.HH / 16), '#3a2a3a');
        E.ellipse(ix(cx, cy), yy + 1, 5, 2 * (I.P.HH / 16), shade(pal.accent, 0.5));
      }
    },
    /* Mining laser column: a power coupling up to the roof mount, with a chunk hopper beside it. */
    laserBase(A, E, gx, gy, pal, r, dx, dy) {
      const cx = gx + dx / 2;
      const cy = gy + dy / 2;
      isoCyl(A, cx, cy, 0, 0.21, 5, '#4a3a2a', '#2e2418', '#5a4a36');
      isoCyl(A, cx, cy, 5, 0.1, D.WALL_Z - 3, '#8a7a68', '#4e4232', '#9a8a76');
      for (const z of [10, 17, 24]) {
        const yy = iy(cx, cy, z);
        E.ellipse(ix(cx, cy), yy + 1, 4, 1.6 * (I.P.HH / 16), shade(pal.accent, 0.55 + (z % 3) * 0.1));
      }
      // Hopper where cut chunks drop in.
      isoBox(A, gx + dx - 0.16, gy + 0.03, 0, 0.14, 0.14, 8, '#6a5a44', '#4a3e2e', '#2e261c', '#8a7a60');
      quad(E, [[gx + dx - 0.15, gy + 0.04, 8.1], [gx + dx - 0.03, gy + 0.04, 8.1], [gx + dx - 0.03, gy + 0.16, 8.1], [gx + dx - 0.15, gy + 0.16, 8.1]], '#5a3008');
    },
    /* Gas scoop: a ribbed funnel whose mouth glows with drawn-in gas. */
    scoopIntake(A, E, gx, gy, pal, r, dx, dy) {
      const cx = gx + dx / 2;
      const cy = gy + dy / 2;
      isoCyl(A, cx, cy, 0, 0.2, 4, '#3a3a58', '#262640', '#4a4a6a');
      isoCyl(A, cx, cy, 4, 0.12, 14, '#7a7aa0', '#46466a', null);
      isoCyl(A, cx, cy, 18, 0.19, 6, '#9a9ac0', '#5a5a80', '#2a1a10');
      E.ellipse(ix(cx, cy), iy(cx, cy, 24), 9, 4.5 * (I.P.HH / 16), '#3a1806');
      E.ellipse(ix(cx, cy), iy(cx, cy, 24), 5, 2.5 * (I.P.HH / 16), '#8a4010');
      for (let k = 0; k < 3; k++) isoLine(A, [cx - 0.12, cy + 0.12, 7 + k * 4], [cx + 0.12, cy + 0.12, 7 + k * 4], '#5a5a80');
    },
    /* Outpost pod packed for flight: a squat capsule with folded legs, a drill nose and a ready light. */
    podPack(A, E, gx, gy, pal, r, dx, dy) {
      const cx = gx + dx / 2;
      const cy = gy + dy / 2;
      for (const [ox, oy] of [[-0.17, -0.17], [0.17, -0.17], [0.17, 0.17], [-0.17, 0.17]]) {
        A.line(ix(cx + ox, cy + oy), iy(cx + ox, cy + oy, 1), ix(cx + ox * 0.5, cy + oy * 0.5), iy(cx + ox * 0.5, cy + oy * 0.5, 14), '#8a8eb0');
      }
      isoBox(A, cx - 0.15, cy - 0.15, 4, 0.3, 0.3, 18, '#d8dcec', '#9aa0bc', '#6a7090', '#ffffff');
      isoLine(E, [cx - 0.15, cy + 0.15, 12], [cx + 0.15, cy + 0.15, 12], shade(pal.accent, 0.9));
      isoLine(E, [cx + 0.15, cy - 0.15, 12], [cx + 0.15, cy + 0.15, 12], shade(pal.accent, 0.7));
      isoCyl(A, cx, cy, 22, 0.08, 7, '#c8752d', '#7a4418', '#e89a50');
      isoCyl(A, cx, cy, 29, 0.03, 4, '#b0b4d0', '#6a6e90', '#ffffff');
    },
  };

  /* Static light contribution of a prop (radial pools in the light buffer). */
  function propLight(lp, Lc, pr, t, on, oy) {
    const cx = ix(pr.gx + pr.dx / 2, pr.gy + pr.dy / 2);
    const cy = iy(pr.gx + pr.dx / 2, pr.gy + pr.dy / 2, 0) - oy;
    const k = on;
    switch (pr.kind) {
      case 'holo':
        lp.add(Lc, cx, cy - 14, 34, [0.4, 1.3, 1.5], 0.7 * k);
        break;
      case 'engineCore':
        lp.add(Lc, cx, cy - 10, 40, [0.5, 0.8, 1.8], (0.8 + 0.2 * Math.sin(t * 6)) * k);
        break;
      case 'forge':
        lp.add(Lc, cx, cy - 12, 32, [1.8, 0.7, 0.2], (0.5 + 0.2 * Math.sin(t * 5)) * k);
        break;
      case 'shieldCore':
        lp.add(Lc, cx, cy - 12, 40, [0.3, 1.1, 1.8], (0.5 + 0.12 * Math.sin(t * 2)) * k);
        break;
      case 'reactorCore':
        lp.add(Lc, cx, cy - 26, 64, [1.7, 0.75, 0.35], (0.6 + 0.12 * Math.sin(t * 3)) * k);
        break;
      case 'rack':
      case 'planterBed':
        lp.add(Lc, cx, cy - 6, 20, [1.3, 0.7, 1.3], 0.35 * k, 0.6);
        break;
      case 'specimen':
        lp.add(Lc, cx, cy - 8, 20, [0.4, 1.4, 0.8], 0.6 * k);
        break;
      case 'pod':
        lp.add(Lc, cx, cy - 8, 20, [0.4, 1.3, 1.5], 0.6 * k);
        break;
      case 'desk':
        lp.add(Lc, cx, cy - 10, 16, [1.6, 1.1, 0.6], 0.6 * k);
        break;
      case 'lamp':
        lp.add(Lc, cx, cy - 16, 30, [1.4, 1.4, 0.8], 0.6 * k);
        break;
      case 'pond':
        lp.add(Lc, cx, cy, 26, [0.4, 0.9, 1.3], 0.4 * k, 0.55);
        break;
      case 'table':
        lp.add(Lc, cx, cy - 8, 26, [1.6, 1.15, 0.65], 0.55 * k, 0.7);
        break;
      case 'dispenser':
        lp.add(Lc, cx, cy - 8, 18, [1.5, 1.0, 0.6], 0.45 * k);
        break;
      case 'liftTube':
        lp.add(Lc, cx, cy, 26, [1.0, 0.7, 1.6], 0.55 * k, 0.6);
        break;
      case 'workbench':
        lp.add(Lc, cx, cy - 6, 22, [1.6, 1.2, 0.6], 0.5 * k);
        break;
      case 'turretBase':
        lp.add(Lc, cx, cy - 10, 22, [1.6, 0.5, 0.5], 0.45 * k);
        break;
      case 'dishMount':
        lp.add(Lc, cx, cy - 10, 22, [0.7, 0.8, 1.7], 0.45 * k);
        break;
      case 'laserBase':
        lp.add(Lc, cx, cy - 10, 24, [1.7, 1.1, 0.5], 0.45 * k);
        break;
      case 'scoopIntake':
        lp.add(Lc, cx, cy - 16, 26, [1.6, 0.8, 0.4], 0.5 * k);
        break;
      case 'podPack':
        lp.add(Lc, cx, cy - 12, 26, [0.6, 1.6, 0.9], 0.45 * k);
        break;
      default:
        break;
    }
  }

  /* Per-frame animated overlay of a prop (drawn in absolute world pixels, already deck-shifted by oy). */
  function propDyn(A0, E0, pr, ctx) {
    const { t, km, oy, working } = ctx;
    const cx = ix(pr.gx + pr.dx / 2, pr.gy + pr.dy / 2);
    const cy = iy(pr.gx + pr.dx / 2, pr.gy + pr.dy / 2, 0) - oy;
    switch (pr.kind) {
      case 'holo': {
        const r = 9;
        const a = t * 0.9;
        const hy = cy - zpx(18);
        for (let i = 0; i < 36; i++) {
          const th = (i / 36) * TAU;
          E0.px(cx + Math.cos(th) * r, hy + Math.sin(th) * r, rgba('#7af6ff', 0.7));
          E0.px(cx + Math.cos(th) * r * Math.cos(a), hy + Math.sin(th) * r, rgba('#3ad0f0', 0.45));
          E0.px(cx + Math.cos(th) * r, hy + Math.sin(th) * r * 0.3, rgba('#3ad0f0', 0.45));
        }
        break;
      }
      case 'reactorCore': {
        const H = zpx(52);
        const base = cy - zpx(6);
        for (let z = 0; z < H; z++) {
          const w = 3 + Math.round(1.5 * Math.sin(z * 0.4 - t * 6));
          const v = 0.6 + 0.4 * Math.sin(z * 0.3 - t * 4);
          E0.hl(cx - w, base - z, w * 2, v > 0.85 ? '#ffb060' : v > 0.6 ? '#d86a20' : '#8a3008');
        }
        break;
      }
      case 'engineCore': {
        const v = 0.6 + 0.4 * Math.sin(t * 8);
        E0.ellipse(cx, cy - zpx(13), 5, 2.5, v > 0.8 ? '#cfe8ff' : '#6aa0ff');
        break;
      }
      case 'specimen': {
        for (let i = 0; i < 3; i++) {
          const ph = (t * 8 + i * 5) % zpx(14);
          E0.px(cx - 1 + i, cy - 3 - ph, '#d8ffe8');
        }
        break;
      }
      case 'pond': {
        for (let i = 0; i < 10; i++) {
          const gx = pr.gx + 0.1 + hash(i, 1) * (pr.dx - 0.2);
          const gy = pr.gy + 0.1 + hash(i, 2) * (pr.dy - 0.2);
          if (Math.sin(t * 2 + i * 1.7) > 0.7) E0.px(ix(gx, gy), iy(gx, gy, 1) - oy, '#bfeaff');
        }
        break;
      }
      case 'planterBed':
        E0.poly([cx - 20, cy - 16, cx + 20, cy - 16, cx + 26, cy, cx - 26, cy], rgba('#ff4fd8', 0.04 * (0.5 + 0.5 * km)));
        break;
      case 'workbench':
        if (working) {
          const ax = cx + Math.round(Math.sin(t * 3) * 4);
          const ay = cy - zpx(14);
          A0.line(cx - 6, cy - zpx(8), ax, ay, '#9a9ab8');
          A0.rect(ax - 1, ay - 1, 3, 2, '#c8c8e0');
          if (Math.sin(t * 17) > 0.3) {
            E0.px(ax + 1, ay + 2, '#ffe9a0');
            E0.px(ax + 2 + Math.round(Math.sin(t * 40) * 2), ay + 1, '#ffb040');
          }
        }
        break;
      case 'liftTube':
        if (ctx.liftActive) {
          for (let z = 0; z < zpx(D.WALL_Z); z += 2) E0.hl(cx - 6, cy - z, 12, rgba('#c08aff', 0.12 + 0.1 * Math.sin(z * 0.5 - t * 12)));
        }
        break;
      case 'table':
        if (Math.sin(t * 1.3 + pr.gx * 3) > 0.92) E0.px(cx + 2, cy - zpx(16), '#fff2c0');
        break;
      case 'scoopIntake': {
        // Gas spiraling into the mouth while the scoop drinks.
        if (!ctx.scooping) break;
        const my = cy - zpx(24);
        for (let i = 0; i < 6; i++) {
          const ph = (t * 0.9 + i / 6) % 1;
          const a = i * 1.05 + t * 3;
          const rr = 11 * (1 - ph);
          E0.px(cx + Math.cos(a) * rr, my + Math.sin(a) * rr * 0.5 - (1 - ph) * 6, rgba(i % 2 ? '#ff9a4a' : '#6a9aff', 0.4 + 0.6 * ph));
        }
        break;
      }
      case 'podPack':
        if (Math.sin(t * 3 + pr.gx) > 0) E0.px(cx, cy - zpx(34), '#7cff9b');
        break;
      default:
        break;
    }
  }

  SS.Props = { PROPS, propLight, propDyn };
})();
