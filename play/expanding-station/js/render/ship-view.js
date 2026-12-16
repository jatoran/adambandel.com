/*
 * Ship view: the neon isometric diorama of the ship, drawn into the pipeline layers.
 *
 * Rooms are cached as deck-0 sprites (base, props, optional facade) and shifted up by
 * Iso.deckPx(d). Painter's order is a topological sort of room boxes by any separating axis
 * (x, then y, then deck), restricted to pairs whose screen boxes overlap.
 * Deck focus: rooms on the viewed deck draw last at full strength; rooms entirely below it draw
 * first as translucent, dimmed context (fainter the deeper they are), so lower decks never cover
 * the focused one; decks above it are hidden and drawn as faint wireframes (lifts brighter).
 * Covered lower rooms show a hull facade on their exterior front edges. Moths high above the ship
 * draw last; diving and latched moths draw with their target room so nearer rooms occlude them.
 * Walls follow room links: none between rooms of the same type, doorways onto corridors and lifts,
 * and solid partitions between unlinked rooms.
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const I = SS.Iso;
  const { ix, iy, deckPx, zpx, quad, isoLine, boxEdges } = I;
  const { clamp, lerp, ease, rng, hash, mix, shade, rgba, TAU } = SS.util;
  const { PROPS, propLight, propDyn } = SS.Props;
  const SP = SS.Sprites;
  const log = SS.log.child('render.ship');

  const SUB = D.SUB;
  const WH = D.WALL_Z;
  const PH = 13;
  const SLAB = D.SLAB_Z;
  const DZ = D.DECK_Z;

  const NP = {
    bridge: { floor: '#343e43', tile: '#414d50', accent: '#83cfca', light: [1.05, 1.0, 0.88] },
    corridor: { floor: '#30363b', tile: '#373f43', accent: '#afbbc0', light: [1.05, 1.0, 0.88] },
    quarters: { floor: '#443d36', tile: '#50483f', accent: '#e7c185', light: [1.05, 1.0, 0.88] },
    mess: { floor: '#494034', tile: '#554b3e', accent: '#d7b979', light: [1.05, 1.0, 0.88] },
    hydro: { floor: '#293c34', tile: '#324a3e', accent: '#91c794', light: [1.05, 1.0, 0.88] },
    engine: { floor: '#313c44', tile: '#3c4851', accent: '#9cbcd0', light: [1.05, 1.0, 0.88] },
    reactor: { floor: '#46372e', tile: '#524237', accent: '#e5a365', light: [1.05, 1.0, 0.88] },
    lift: { floor: '#363b40', tile: '#42484d', accent: '#b4c2c4', light: [1.05, 1.0, 0.88] },
    lab: { floor: '#393d48', tile: '#454a56', accent: '#a6bad4', light: [1.05, 1.0, 0.88] },
    medbay: { floor: '#3b4649', tile: '#4b5759', accent: '#d9d8bc', light: [1.05, 1.0, 0.88] },
    cargo: { floor: '#413c30', tile: '#504a3c', accent: '#d0b578', light: [1.05, 1.0, 0.88] },
    sensor: { floor: '#323c48', tile: '#3c4855', accent: '#98b5cc', light: [1.05, 1.0, 0.88] },
    dock: { floor: '#34423f', tile: '#41514c', accent: '#92c7b3', light: [1.05, 1.0, 0.88] },
    laser: { floor: '#433b2e', tile: '#524939', accent: '#e6bd75', light: [1.05, 1.0, 0.88] },
    scoop: { floor: '#3e4037', tile: '#4b4e42', accent: '#bfca99', light: [1.05, 1.0, 0.88] },
    pod: { floor: '#334135', tile: '#405144', accent: '#abc992', light: [1.05, 1.0, 0.88] },
    foundry: { floor: '#463b31', tile: '#55483b', accent: '#d7a978', light: [1.05, 1.0, 0.88] },
    shield: { floor: '#303e48', tile: '#3c4f58', accent: '#89c8d5', light: [1.05, 1.0, 0.88] },
    turret: { floor: '#463532', tile: '#56423d', accent: '#df9b83', light: [1.05, 1.0, 0.88] },
    garden: { floor: '#2b4031', tile: '#38533c', accent: '#b2c896', light: [1.05, 1.0, 0.88] },
  };
  for (const t of D.ROOM_TYPES) if (!NP[t.id]) log.error('palette-missing', { type: t.id });

  const W = {
    left: '#68757b',
    leftHi: '#89969a',
    right: '#414e57',
    rightHi: '#596874',
    top: '#b0b8b7',
    slabL: '#303941',
    slabR: '#202c35',
    metal: '#849090',
    metalHi: '#bbc2bb',
    metalLo: '#53616a',
  };

  const PLUME = [];
  for (let i = 0; i <= 32; i++) {
    const v = i / 32;
    PLUME.push(v < 0.4 ? mix('#000000', '#3a1a8a', v / 0.4) : v < 0.7 ? mix('#3a1a8a', '#4a8aff', (v - 0.4) / 0.3) : v < 0.9 ? mix('#4a8aff', '#c8f0ff', (v - 0.7) / 0.2) : mix('#c8f0ff', '#ffffff', (v - 0.9) / 0.1));
  }
  const plume = (v) => PLUME[Math.round(clamp(v, 0, 1) * 32)];

  class Particles {
    constructor(max) {
      this.list = [];
      this.max = max;
    }

    spawn(p) {
      if (this.list.length >= this.max) this.list.shift();
      this.list.push(p);
    }

    burst(x, y, n, o) {
      for (let i = 0; i < n; i++) {
        const a = (o.angle || 0) + (Math.random() - 0.5) * (o.spread === undefined ? TAU : o.spread);
        const s = o.speed * (0.4 + Math.random() * 0.8);
        this.spawn({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s, life: o.life * (0.5 + Math.random() * 0.7), max: o.life, color: o.colors[Math.floor(Math.random() * o.colors.length)], g: o.gravity || 0, drag: o.drag || 0, size: o.size || 1, layer: o.layer || 'emit' });
      }
    }

    update(dt) {
      const L = this.list;
      let w = 0;
      for (let i = 0; i < L.length; i++) {
        const p = L[i];
        p.life -= dt;
        if (p.life <= 0) continue;
        p.vy += p.g * dt;
        if (p.drag) {
          const k = Math.max(0, 1 - p.drag * dt);
          p.vx *= k;
          p.vy *= k;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        L[w++] = p;
      }
      L.length = w;
    }
  }

  class ShipView {
    constructor(app) {
      this.app = app;
      this.rooms = new Map();
      this.order = [];
      this.lp = new SS.LightPainter();
      this.fe = 1;
      this.particles = new Particles(1200);
      this.syncKey = '';
      this.muzzle = new Map();
      this.flash = 0;
      this.flashTimer = 0;
      this.env = null;
      // Showcase (trailer beauty shots): every deck up to the viewed one draws at full strength and
      // decks above it are not drawn at all.
      this.showcase = false;
    }

    get game() {
      return this.app.game;
    }

    /* Drops every cache tied to the current game (room sprites by id, particles, muzzle flashes). */
    reset() {
      this.rooms.clear();
      this.order = [];
      this.syncKey = '';
      this.particles.list.length = 0;
      this.muzzle.clear();
      this.flash = 0;
      this.flashTimer = 0;
      this.env = null;
    }

    /* ---------- caches ---------- */

    sync() {
      const key = this.game.ship.version + ':' + I.P.version;
      if (key === this.syncKey) return;
      const t0 = performance.now();
      this.rebuild();
      this.syncKey = key;
      const ms = performance.now() - t0;
      if (ms > 6) log.debug('rebuild', { ms: Math.round(ms * 10) / 10, rooms: this.game.ship.rooms.length });
    }

    rebuild() {
      const ship = this.game.ship;
      const live = new Set();
      for (const room of ship.rooms) {
        live.add(room.id);
        const info = this.neighborInfo(room);
        const cur = this.rooms.get(room.id);
        if (!cur || cur.sig !== info.sig) {
          try {
            this.rooms.set(room.id, this.buildRoom(room, info));
          } catch (err) {
            log.error('room-build-failed', { id: room.id, type: room.type, message: err.message, stack: err.stack });
          }
        }
      }
      for (const id of [...this.rooms.keys()]) if (!live.has(id)) this.rooms.delete(id);
      this.order = this.depthOrder(ship.rooms);
    }

    neighborInfo(room) {
      const ship = this.game.ship;
      // Edge kinds: ext (open space), rail (a neighbor whose floor is on another deck), and for
      // same-deck neighbors the link: open (same type), door (corridor or lift) or wall.
      const kindAt = (nx, ny, nd) => {
        const r = ship.roomAt(nx, ny, nd);
        if (!r || r.status !== 'built') return 'ext';
        if (r.d !== room.d || nd !== room.d) return 'rail';
        return SS.Ship.linkTypes(room.type, r.type) || 'wall';
      };
      const upper = (nx, ny) => (room.dz > 1 && ship.roomAt(nx, ny, room.d + 1) ? 'occ' : 'ext');
      const covered = (cx, cy) => !!ship.roomAt(cx, cy, room.d + room.dz);
      const info = { back: [], left: [], front: [], right: [], backUp: [], leftUp: [], coverFront: [], coverRight: [] };
      for (let i = 0; i < room.w; i++) {
        info.back.push(kindAt(room.x + i, room.y - 1, room.d));
        info.backUp.push(upper(room.x + i, room.y - 1));
        info.front.push(kindAt(room.x + i, room.y + room.h, room.d));
        info.coverFront.push(covered(room.x + i, room.y + room.h - 1));
      }
      for (let j = 0; j < room.h; j++) {
        info.left.push(kindAt(room.x - 1, room.y + j, room.d));
        info.leftUp.push(upper(room.x - 1, room.y + j));
        info.right.push(kindAt(room.x + room.w, room.y + j, room.d));
        info.coverRight.push(covered(room.x + room.w - 1, room.y + j));
      }
      info.sig = JSON.stringify([info, room.lane, room.type, I.P.version]);
      return info;
    }

    /* Topological painter's order over room boxes (separating axis: x, y, then deck). */
    depthOrder(rooms) {
      const n = rooms.length;
      const box = rooms.map((r) => this.screenBox(r));
      const before = rooms.map(() => []);
      for (let i = 0; i < n; i++) {
        for (let j = i + 1; j < n; j++) {
          const A = box[i];
          const B = box[j];
          if (A.x1 <= B.x0 || B.x1 <= A.x0 || A.y1 <= B.y0 || B.y1 <= A.y0) continue;
          const a = rooms[i];
          const b = rooms[j];
          let aBehind = null;
          if (a.x + a.w <= b.x) aBehind = true;
          else if (b.x + b.w <= a.x) aBehind = false;
          else if (a.y + a.h <= b.y) aBehind = true;
          else if (b.y + b.h <= a.y) aBehind = false;
          else if (a.d + a.dz <= b.d) aBehind = true;
          else if (b.d + b.dz <= a.d) aBehind = false;
          if (aBehind === true) before[j].push(i);
          else if (aBehind === false) before[i].push(j);
        }
      }
      const state = new Array(n).fill(0);
      const out = [];
      const visit = (i) => {
        if (state[i]) return;
        state[i] = 1;
        for (const k of before[i]) visit(k);
        state[i] = 2;
        out.push(rooms[i]);
      };
      const seeds = rooms.map((r, i) => i).sort((p, q) => rooms[p].x + rooms[p].y + rooms[p].d * 2 - (rooms[q].x + rooms[q].y + rooms[q].d * 2));
      for (const i of seeds) visit(i);
      return out;
    }

    wallTop(room) {
      return room.dz * DZ - SLAB;
    }

    screenBox(room) {
      const top = this.wallTop(room) + 30;
      const oy = deckPx(room.d);
      return {
        x0: ix(room.x, room.y + room.h),
        x1: ix(room.x + room.w, room.y),
        y0: iy(room.x, room.y, top) - oy,
        y1: iy(room.x + room.w, room.y + room.h, -SLAB) - oy,
      };
    }

    roomBox(room) {
      const top = this.wallTop(room) + 70;
      let x0 = Infinity;
      let x1 = -Infinity;
      let y0 = Infinity;
      let y1 = -Infinity;
      for (const [gx, gy] of [[room.x, room.y], [room.x + room.w, room.y], [room.x + room.w, room.y + room.h], [room.x, room.y + room.h]]) {
        x0 = Math.min(x0, ix(gx, gy));
        x1 = Math.max(x1, ix(gx, gy));
        y0 = Math.min(y0, iy(gx, gy, top));
        y1 = Math.max(y1, iy(gx, gy, -SLAB - 4));
      }
      return { x0: Math.floor(x0) - 40, y0: Math.floor(y0), x1: Math.ceil(x1) + 40, y1: Math.ceil(y1) + 2 };
    }

    buildRoom(room, info) {
      const bb = this.roomBox(room);
      const w = bb.x1 - bb.x0;
      const h = bb.y1 - bb.y0;
      const alb = SS.makeCanvas(w, h);
      const emit = SS.makeCanvas(w, h);
      const A = new SS.Painter(alb.ctx).at(-bb.x0, -bb.y0);
      const E = new SS.Painter(emit.ctx).at(-bb.x0, -bb.y0);
      const pal = NP[room.type];
      const r = rng(room.seed);
      this.paintBase(A, E, room, info, pal, r);
      const props = [];
      const type = D.TYPE[room.type];
      for (const [kind, tx, ty, tw = 1, th = 1, flat] of type.props) {
        const gx = room.x + tx / SUB;
        const gy = room.y + ty / SUB;
        props.push(this.buildProp(kind, gx, gy, tw / SUB, th / SUB, pal, rng(room.seed + tx * 31 + ty * 7), room, flat));
      }
      let facade = null;
      if (info.coverFront.some((v, i) => v && info.front[i] === 'ext') || info.coverRight.some((v, j) => v && info.right[j] === 'ext')) {
        const fa = SS.makeCanvas(w, h);
        const fe = SS.makeCanvas(w, h);
        const FA = new SS.Painter(fa.ctx).at(-bb.x0, -bb.y0);
        const FE = new SS.Painter(fe.ctx).at(-bb.x0, -bb.y0);
        this.paintFacade(FA, FE, room, info, pal, r);
        facade = { alb: fa.canvas, emit: fe.canvas, mask: SS.makeMask(fa.canvas) };
      }
      return { sig: info.sig, bb, alb: alb.canvas, emit: emit.canvas, mask: SS.makeMask(alb.canvas), props, facade };
    }

    buildProp(kind, gx, gy, dx, dy, pal, r, room, flat) {
      const x0 = Math.floor(ix(gx, gy + dy)) - 16;
      const x1 = Math.ceil(ix(gx + dx, gy)) + 16;
      const y0 = Math.floor(iy(gx, gy, 80));
      const y1 = Math.ceil(iy(gx + dx, gy + dy, -2)) + 2;
      const alb = SS.makeCanvas(x1 - x0, y1 - y0);
      const emit = SS.makeCanvas(x1 - x0, y1 - y0);
      const A = new SS.Painter(alb.ctx).at(-x0, -y0);
      const E = new SS.Painter(emit.ctx).at(-x0, -y0);
      try {
        PROPS[kind](A, E, gx, gy, pal, r, dx, dy);
      } catch (err) {
        log.error('prop-paint-failed', { kind, room: room.id, message: err.message });
      }
      return { kind, gx, gy, dx, dy, x0, y0, alb: alb.canvas, emit: emit.canvas, mask: SS.makeMask(alb.canvas), flat: !!flat, depth: flat ? gx + gy - 10 : gx + dx / 2 + gy + dy / 2 + 0.05 };
    }

    paintBase(A, E, room, info, pal, r) {
      const { x, y, w, h } = room;
      const tall = room.dz > 1;
      const sameDeck = (k) => k === 'open' || k === 'door' || k === 'wall';
      // Slab front faces on exterior front edges.
      for (let j = 0; j < h; j++) {
        if (sameDeck(info.right[j])) continue;
        quad(A, [[x + w, y + j, 0], [x + w, y + j + 1, 0], [x + w, y + j + 1, -SLAB], [x + w, y + j, -SLAB]], W.slabR);
        isoLine(A, [x + w, y + j, -1], [x + w, y + j + 1, -1], shade(pal.accent, 0.8));
        for (let k = 0.2; k < 1; k += 0.3) E.px(ix(x + w, y + j + k), iy(x + w, y + j + k, -6), shade(pal.accent, 0.5));
      }
      for (let i = 0; i < w; i++) {
        if (sameDeck(info.front[i])) continue;
        quad(A, [[x + i, y + h, 0], [x + i + 1, y + h, 0], [x + i + 1, y + h, -SLAB], [x + i, y + h, -SLAB]], W.slabL);
        isoLine(A, [x + i, y + h, -1], [x + i + 1, y + h, -1], shade(pal.accent, 0.9));
        for (let k = 0.2; k < 1; k += 0.3) E.px(ix(x + i + k, y + h), iy(x + i + k, y + h, -6), shade(pal.accent, 0.5));
      }
      // Floor.
      if (room.type === 'corridor') this.paintCorridorFloor(A, E, room, info, pal);
      else if (room.type === 'garden') {
        quad(A, [[x, y, 0], [x + w, y, 0], [x + w, y + h, 0], [x, y + h, 0]], '#2a5a24');
        for (let k = 0; k < 900; k++) {
          const gx = x + r() * w;
          const gy = y + r() * h;
          A.px(ix(gx, gy), iy(gx, gy, 0), r() < 0.5 ? '#3a7a2e' : r() < 0.5 ? '#1e4a1c' : '#5a9a3a');
        }
      } else {
        quad(A, [[x, y, 0], [x + w, y, 0], [x + w, y + h, 0], [x, y + h, 0]], pal.floor);
        for (let i = 0; i < w * 2; i++) {
          for (let j = 0; j < h * 2; j++) {
            if ((i + j) % 2 === 0) quad(A, [[x + i / 2, y + j / 2, 0], [x + (i + 1) / 2, y + j / 2, 0], [x + (i + 1) / 2, y + (j + 1) / 2, 0], [x + i / 2, y + (j + 1) / 2, 0]], pal.tile);
            A.px(ix(x + i / 2 + 0.06, y + j / 2 + 0.06), iy(x + i / 2 + 0.06, y + j / 2 + 0.06, 0), mix(pal.tile, '#ffffff', 0.25));
          }
        }
        for (let i = 1; i < w * 2; i++) isoLine(A, [x + i / 2, y, 0], [x + i / 2, y + h, 0], shade(pal.floor, 0.7));
        for (let j = 1; j < h * 2; j++) isoLine(A, [x, y + j / 2, 0], [x + w, y + j / 2, 0], shade(pal.floor, 0.7));
      }
      // Back walls (y = room.y faces +y; x = room.x faces +x): none on open edges, doorways onto
      // corridors and lifts, low solid partitions between unlinked rooms, full hull outside.
      const full = tall ? 2 * DZ - SLAB : WH;
      for (let i = 0; i < w; i++) {
        const kind = info.back[i];
        if (kind === 'open') continue;
        const hgt = kind === 'ext' ? (tall && info.backUp[i] === 'ext' ? full : WH) : PH;
        this.wallSeg(A, E, [x + i, y], [x + i + 1, y], hgt, kind === 'door', W.left, W.leftHi, pal, r, 'back');
      }
      for (let j = 0; j < h; j++) {
        const kind = info.left[j];
        if (kind === 'open') continue;
        const hgt = kind === 'ext' ? (tall && info.leftUp[j] === 'ext' ? full : WH) : PH;
        this.wallSeg(A, E, [x, y + j], [x, y + j + 1], hgt, kind === 'door', W.right, W.rightHi, pal, r, 'left');
      }
      // Front lips with neon on exterior front edges.
      for (let i = 0; i < w; i++) {
        if (info.front[i] !== 'ext') continue;
        quad(A, [[x + i, y + h - 0.03, 0], [x + i + 1, y + h - 0.03, 0], [x + i + 1, y + h - 0.03, 3], [x + i, y + h - 0.03, 3]], W.left);
        isoLine(A, [x + i, y + h - 0.03, 3], [x + i + 1, y + h - 0.03, 3], pal.accent);
      }
      for (let j = 0; j < h; j++) {
        if (info.right[j] !== 'ext' || room.type === 'dock') continue;
        quad(A, [[x + w - 0.03, y + j, 0], [x + w - 0.03, y + j + 1, 0], [x + w - 0.03, y + j + 1, 3], [x + w - 0.03, y + j, 3]], W.right);
        isoLine(A, [x + w - 0.03, y + j, 3], [x + w - 0.03, y + j + 1, 3], pal.accent);
      }
      // Floor emblems and perimeter neon (none along open edges, so merged rooms read as one hall).
      if (room.type !== 'corridor') {
        for (let i = 0; i < w; i++) {
          for (let j = 0; j < h; j++) {
            const cx = x + i + 0.5;
            const cy = y + j + 0.5;
            const d = 0.16;
            const col = shade(pal.accent, 0.08);
            isoLine(E, [cx - d, cy, 0], [cx, cy - d, 0], col);
            isoLine(E, [cx, cy - d, 0], [cx + d, cy, 0], col);
            isoLine(E, [cx + d, cy, 0], [cx, cy + d, 0], col);
            isoLine(E, [cx, cy + d, 0], [cx - d, cy, 0], col);
          }
        }
      }
      const rim = shade(pal.accent, 0.12);
      for (let i = 0; i < w; i++) {
        if (info.back[i] === 'open') continue;
        isoLine(E, [x + i + (i === 0 ? 0.04 : 0), y + 0.04, 0], [x + i + 1 - (i === w - 1 ? 0.04 : 0), y + 0.04, 0], rim);
      }
      for (let j = 0; j < h; j++) {
        if (info.left[j] === 'open') continue;
        isoLine(E, [x + 0.04, y + j + (j === 0 ? 0.04 : 0), 0], [x + 0.04, y + j + 1 - (j === h - 1 ? 0.04 : 0), 0], rim);
      }
      if (room.type === 'medbay') {
        const cx = ix(x + 0.5, y + 0.5);
        const cy = iy(x + 0.5, y + 0.5, 0);
        E.rect(cx - 6, cy - 1, 12, 2, '#5a1424');
        E.rect(cx - 2, cy - 3, 4, 6, '#5a1424');
      }
      if (room.type === 'reactor' || room.type === 'turret') {
        for (let k = 0; k < 12; k++) isoLine(A, [x + 0.1 + k * 0.07, y + 0.9, 0], [x + 0.14 + k * 0.07, y + 0.9, 0], k % 2 ? '#e2ac38' : '#2a2430');
      }
    }

    /* Corridor deck: grated plates, hallway edge lights along closed sides, and guide lights from a
     * center hub toward every linked side, so the walkway network reads at a glance. */
    paintCorridorFloor(A, E, room, info, pal) {
      const { x, y } = room;
      quad(A, [[x, y, 0], [x + 1, y, 0], [x + 1, y + 1, 0], [x, y + 1, 0]], pal.floor);
      quad(A, [[x + 0.12, y + 0.12, 0], [x + 0.88, y + 0.12, 0], [x + 0.88, y + 0.88, 0], [x + 0.12, y + 0.88, 0]], pal.tile);
      for (let k = 1; k < 8; k++) {
        const v = 0.12 + (k * 0.76) / 8;
        isoLine(A, [x + v, y + 0.14, 0], [x + v, y + 0.86, 0], shade(pal.tile, 0.72));
      }
      for (const v of [0.12, 0.88]) {
        isoLine(A, [x + 0.12, y + v, 0], [x + 0.88, y + v, 0], shade(pal.floor, 1.35));
        isoLine(A, [x + v, y + 0.12, 0], [x + v, y + 0.88, 0], shade(pal.floor, 1.35));
      }
      const cx = x + 0.5;
      const cy = y + 0.5;
      const linked = (k) => k === 'open' || k === 'door';
      const sides = [
        [info.back[0], [cx, y + 0.06], [[x + 0.1, y + 0.08], [x + 0.9, y + 0.08]]],
        [info.front[0], [cx, y + 0.94], [[x + 0.1, y + 0.92], [x + 0.9, y + 0.92]]],
        [info.left[0], [x + 0.06, cy], [[x + 0.08, y + 0.1], [x + 0.08, y + 0.9]]],
        [info.right[0], [x + 0.94, cy], [[x + 0.92, y + 0.1], [x + 0.92, y + 0.9]]],
      ];
      for (const [kind, end, edge] of sides) {
        if (linked(kind)) {
          for (let s = 0; s < 3; s++) {
            const t0 = 0.22 + s * 0.26;
            const t1 = t0 + 0.13;
            isoLine(E, [lerp(cx, end[0], t0), lerp(cy, end[1], t0), 0], [lerp(cx, end[0], t1), lerp(cy, end[1], t1), 0], shade(pal.accent, 0.75));
          }
        } else {
          isoLine(E, [edge[0][0], edge[0][1], 0], [edge[1][0], edge[1][1], 0], shade(pal.accent, 0.32));
        }
      }
      const d = 0.07;
      const hub = shade(pal.accent, 0.5);
      isoLine(E, [cx - d, cy, 0], [cx, cy - d, 0], hub);
      isoLine(E, [cx, cy - d, 0], [cx + d, cy, 0], hub);
      isoLine(E, [cx + d, cy, 0], [cx, cy + d, 0], hub);
      isoLine(E, [cx, cy + d, 0], [cx - d, cy, 0], hub);
    }

    wallSeg(A, E, a, b, height, door, face, faceHi, pal, r, side) {
      const [ax, ay] = a;
      const [bx, by] = b;
      const seg = (t0, t1, hgt) => {
        const p0 = [lerp(ax, bx, t0), lerp(ay, by, t0)];
        const p1 = [lerp(ax, bx, t1), lerp(ay, by, t1)];
        quad(A, [[p0[0], p0[1], 0], [p1[0], p1[1], 0], [p1[0], p1[1], hgt], [p0[0], p0[1], hgt]], face);
        isoLine(A, [p0[0], p0[1], hgt], [p1[0], p1[1], hgt], W.top);
        isoLine(A, [p0[0], p0[1], hgt - 1], [p1[0], p1[1], hgt - 1], faceHi);
      };
      if (height < WH) {
        const spans = door ? [[0, 0.3], [0.7, 1]] : [[0, 1]];
        for (const [t0, t1] of spans) isoLine(E, [lerp(ax, bx, t0), lerp(ay, by, t0), height], [lerp(ax, bx, t1), lerp(ay, by, t1), height], shade(pal.accent, 0.28));
      }
      if (door) {
        seg(0, 0.3, height);
        seg(0.7, 1, height);
        for (const t of [0.3, 0.7]) {
          const px = lerp(ax, bx, t);
          const py = lerp(ay, by, t);
          A.vl(ix(px, py), iy(px, py, 14), zpx(14), W.metal);
          E.vl(ix(px, py), iy(px, py, 14), 2, pal.accent);
        }
        isoLine(A, [lerp(ax, bx, 0.3), lerp(ay, by, 0.3), 14], [lerp(ax, bx, 0.7), lerp(ay, by, 0.7), 14], W.metal);
        return;
      }
      seg(0, 1, height);
      if (height < WH) return;
      // Exterior wall: neon top trim, panel seams, windows onto the nebula (one row per deck).
      isoLine(A, [ax, ay, height], [bx, by, height], W.top);
      isoLine(E, [ax, ay, height - 1], [bx, by, height - 1], shade(pal.accent, 0.35));
      for (const t of [0.25, 0.5, 0.75]) isoLine(A, [lerp(ax, bx, t), lerp(ay, by, t), 2], [lerp(ax, bx, t), lerp(ay, by, t), height - 3], shade(face, 0.75));
      const levels = height > WH + 4 ? [0, DZ] : [0];
      for (const zb of levels) {
        if (r() < 0.75) {
          const pts = [
            [lerp(ax, bx, 0.32), lerp(ay, by, 0.32), zb + 9],
            [lerp(ax, bx, 0.68), lerp(ay, by, 0.68), zb + 9],
            [lerp(ax, bx, 0.68), lerp(ay, by, 0.68), zb + 23],
            [lerp(ax, bx, 0.32), lerp(ay, by, 0.32), zb + 23],
          ];
          const ctx = A.ctx;
          ctx.save();
          ctx.globalCompositeOperation = 'destination-out';
          quad(A, pts, '#000');
          ctx.restore();
          quad(A, pts, rgba('#8a7aff', 0.1));
          isoLine(A, pts[0], pts[1], W.metal);
          isoLine(A, pts[3], pts[2], W.metal);
          A.vl(ix(pts[0][0], pts[0][1]), iy(pts[0][0], pts[0][1], zb + 23), zpx(14), W.metal);
          A.vl(ix(pts[1][0], pts[1][1]), iy(pts[1][0], pts[1][1], zb + 23), zpx(14), W.metal);
          const mx = (pts[0][0] + pts[1][0]) / 2;
          const my = (pts[0][1] + pts[1][1]) / 2;
          A.vl(ix(mx, my), iy(mx, my, zb + 23), zpx(14), W.metalLo);
        } else {
          const px = lerp(ax, bx, 0.5);
          const py = lerp(ay, by, 0.5);
          const ox = side === 'back' ? 0.12 : 0;
          const oy = side === 'back' ? 0 : 0.12;
          quad(E, [[px - ox, py - oy, zb + 10], [px + ox, py + oy, zb + 10], [px + ox, py + oy, zb + 20], [px - ox, py - oy, zb + 20]], shade(pal.accent, 0.3));
        }
      }
    }

    /* Hull wall over a covered room's exterior front edges, with lit windows. */
    paintFacade(A, E, room, info, pal, r) {
      const { x, y, w, h } = room;
      const hgt = room.dz * DZ - SLAB;
      const glow = mix(pal.accent, '#ffe6b0', 0.4);
      const wall = (a, b, face, faceHi, cover) => {
        if (!cover) return;
        quad(A, [[a[0], a[1], 0], [b[0], b[1], 0], [b[0], b[1], hgt], [a[0], a[1], hgt]], face);
        isoLine(A, [a[0], a[1], hgt - 1], [b[0], b[1], hgt - 1], faceHi);
        isoLine(E, [a[0], a[1], 2], [b[0], b[1], 2], shade(pal.accent, 0.6));
        for (let zb = 0; zb < hgt - 10; zb += DZ) {
          const n = 3;
          for (let k = 0; k < n; k++) {
            const t0 = 0.12 + k * 0.28;
            const t1 = t0 + 0.18;
            const p = (t, z) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), z];
            quad(A, [p(t0, zb + 11), p(t1, zb + 11), p(t1, zb + 20), p(t0, zb + 20)], '#120e22');
            if (r() < 0.8) quad(E, [p(t0 + 0.02, zb + 12), p(t1 - 0.02, zb + 12), p(t1 - 0.02, zb + 19), p(t0 + 0.02, zb + 19)], shade(glow, 0.45 + r() * 0.35));
          }
          isoLine(A, [a[0], a[1], zb + 24], [b[0], b[1], zb + 24], shade(face, 0.75));
        }
      };
      for (let i = 0; i < w; i++) wall([x + i, y + h], [x + i + 1, y + h], W.left, W.leftHi, info.coverFront[i] && info.front[i] === 'ext');
      for (let j = 0; j < h; j++) wall([x + w, y + j], [x + w, y + j + 1], W.right, W.rightHi, info.coverRight[j] && info.right[j] === 'ext');
    }

    /* ---------- frame update ---------- */

    update(dt) {
      const g = this.game;
      this.particles.update(dt);
      for (const [id, v] of this.muzzle) {
        const nv = v - dt;
        if (nv <= 0) this.muzzle.delete(id);
        else this.muzzle.set(id, nv);
      }
      // Storm lightning flashes.
      const storm = g.nebula.stormLevel();
      this.flashTimer -= dt;
      if (storm > 0.3 && this.flashTimer <= 0) {
        this.flashTimer = 1.5 + Math.random() * 5 / storm;
        this.flash = 0.6 + Math.random() * 0.4;
      }
      this.flash = Math.max(0, this.flash - dt * 3.5);
      for (const fx of g.combat.drainFx()) this.onFx(fx);
      // Construction sparks at builders, repair sparks, breach smoke.
      for (const c of g.state.crew) {
        if (c.status !== 'active' || !c.task || c.task.phase !== 'act') continue;
        if ((c.task.kind === 'build' || c.task.kind === 'repair') && Math.random() < dt * 9) {
          const x = ix(c.gx, c.gy) + c.facing * 3;
          const y = iy(c.gx, c.gy, 6) - deckPx(c.d);
          this.particles.burst(x, y, 2, { speed: 30, life: 0.45, colors: ['#ffe9a0', '#ffb040', '#9afcff'], gravity: 60, drag: 1 });
        }
      }
      for (const r of g.ship.rooms) {
        if (r.status !== 'built') continue;
        const max = g.ship.maxHp(r.type);
        const k = r.hp / max;
        const oy = deckPx(r.d);
        if (r.breached && Math.random() < dt * 6) {
          const gx = r.x + Math.random() * r.w;
          const gy = r.y + Math.random() * r.h;
          this.particles.spawn({ x: ix(gx, gy), y: iy(gx, gy, 10 + Math.random() * 20) - oy, vx: (Math.random() - 0.5) * 8, vy: -12 - Math.random() * 10, life: 1.6, max: 1.6, color: '#5a5068', g: -4, drag: 0.6, size: 2, layer: 'alb' });
        }
        if (k < 0.6 && !r.breached && Math.random() < dt * (1 - k) * 3) {
          const gx = r.x + Math.random() * r.w;
          const gy = r.y + Math.random() * r.h;
          this.particles.burst(ix(gx, gy), iy(gx, gy, 18) - oy, 3, { speed: 40, life: 0.4, colors: ['#ffe9a0', '#ff8a3a'], gravity: 80 });
        }
      }
      this.env = this.computeEnv();
    }

    onFx(fx) {
      const top = (x, y, z) => [ix(x, y), iy(x, y, z)];
      if (fx.type === 'death') {
        const [sx, sy] = top(fx.x, fx.y, fx.z);
        const big = fx.kind === 'lantern';
        this.particles.burst(sx, sy, big ? 46 : 18, { speed: big ? 46 : 30, life: big ? 2.2 : 1.4, colors: big ? ['#ffe08a', '#ffb040', '#9ff6ff', '#ffffff'] : ['#9ff6ff', '#e8ffff', '#5ae0f0'], gravity: 8, drag: 1.4 });
      } else if (fx.type === 'hit') {
        const [sx, sy] = top(fx.x, fx.y, fx.z);
        this.particles.burst(sx, sy, 6, { speed: 40, life: 0.3, colors: ['#ffffff', '#ffd0d0', '#ff8a8a'], drag: 2 });
      } else if (fx.type === 'miss') {
        const [sx, sy] = top(fx.x, fx.y, fx.z);
        this.particles.burst(sx, sy, 3, { speed: 20, life: 0.25, colors: ['#ff8a8a'], drag: 2 });
      } else if (fx.type === 'muzzle') {
        this.muzzle.set(fx.room, 0.09);
      } else if (fx.type === 'breach') {
        const r = this.game.ship.room(fx.room);
        if (!r) return;
        const [sx, sy] = top(r.x + r.w / 2, r.y + r.h / 2, WH);
        this.particles.burst(sx, sy - deckPx(r.d), 40, { speed: 70, life: 1.1, colors: ['#ffe9a0', '#ff8a3a', '#ff4a3a', '#8a8aa8'], gravity: 50, drag: 0.8 });
      }
    }

    /*
     * Environment lighting from the region, the ship's surroundings and the alert state.
     * The ship's bow (+x grid) always points down-right on screen, so map directions are rotated
     * by rho = (screen angle of the bow) - heading into screen directions.
     */
    computeEnv() {
      const g = this.game;
      const neb = g.nebula;
      const bd = neb.backdrop();
      const reg = D.REGION;
      const [sx, sy] = neb.shipPos();
      const heading = neb.heading();
      const rho = Math.atan2(I.P.HH, I.P.HW) - heading;
      const cr = Math.cos(rho);
      const sr = Math.sin(rho);
      const toScreen = (vx, vy) => {
        const l = Math.hypot(vx, vy) || 1;
        return [(vx * cr - vy * sr) / l, (vx * sr + vy * cr) / l];
      };
      const star = reg.stars[0];
      const kd = Math.hypot(star[0] - sx, star[1] - sy) || 1;
      const keyDir = toScreen(star[0] - sx, star[1] - sy);
      const gate = D.FIELD.threshold;
      const gateDir = toScreen(gate.x - sx, gate.y - sy);
      const keyI = bd.star * (0.55 + 0.45 * Math.exp(-kd / 260));
      const alert = g.combat.alert;
      const dark = bd.dark || 0;
      const amb0 = [0.75, 0.78, 0.81].map((v) => v * (1 - dark * 0.45));
      const key = reg.palette.hi.map((v) => v * 0.42 * keyI);
      return { bd, keyDir, gateDir, rho, heading, keyI, amb0, key, alert, dark, storm: bd.storm, flash: this.flash };
    }

    roomAmbient(room) {
      const env = this.env;
      if (env.alert) return [0.76, 0.48, 0.40];
      const b = this.game.ship.bounds();
      const cx = (b.minX + b.maxX + 1) / 2;
      const cy = (b.minY + b.maxY + 1) / 2;
      const rx = room.x + room.w / 2 - cx;
      const ry = room.y + room.h / 2 - cy;
      // Screen-space direction of the room from the ship center, compared with the key star direction.
      const sxr = rx - ry;
      const syr = (rx + ry) * 0.6 - room.d * 0.8;
      const len = Math.hypot(sxr, syr) || 1;
      const f = clamp(0.55 + 0.45 * ((sxr / len) * env.keyDir[0] + (syr / len) * env.keyDir[1]) * Math.min(1, len / 3), 0, 1);
      const fl = env.flash * env.storm;
      return [0, 1, 2].map((i) => env.amb0[i] + env.key[i] * f + fl * [0.5, 0.42, 0.85][i]);
    }

    /* ---------- render settings ---------- */

    ambient() {
      return [0.64, 0.68, 0.72];
    }

    worldBounds() {
      let x0 = Infinity;
      let y0 = Infinity;
      let x1 = -Infinity;
      let y1 = -Infinity;
      for (const r of this.game.ship.rooms) {
        const oy = deckPx(r.d);
        x0 = Math.min(x0, ix(r.x, r.y + r.h));
        x1 = Math.max(x1, ix(r.x + r.w, r.y));
        y0 = Math.min(y0, iy(r.x, r.y, this.wallTop(r) + 4) - oy);
        y1 = Math.max(y1, iy(r.x + r.w, r.y + r.h, -SLAB) - oy);
      }
      if (x0 === Infinity) return { x0: -100, y0: -100, x1: 100, y1: 100 };
      return { x0: x0 - 10, y0: y0 - 8, x1: x1 + 10, y1: y1 + 6 };
    }

    /* ---------- picking ---------- */

    cellAt(wx, wy, d) {
      return I.cellAt(wx, wy, d * DZ);
    }

    /* Whether a room is on the focused deck (tall rooms count on every deck they span). */
    inFocus(room, vd) {
      return room.d <= vd && vd < room.d + room.dz;
    }

    /* Draw strength of a room below the focused deck: fainter the deeper it is. */
    fadeOf(room, vd) {
      if (this.showcase || this.inFocus(room, vd)) return 1;
      const gap = vd - (room.d + room.dz - 1);
      return gap <= 1 ? 0.5 : gap === 2 ? 0.3 : 0.2;
    }

    /* Picks crew, then rooms; the focused deck wins over the faded decks below it. */
    pick(wx, wy) {
      const g = this.game;
      const vd = this.app.viewDeck;
      let best = null;
      let bestScore = -Infinity;
      for (const c of g.state.crew) {
        if (c.status !== 'active' && c.status !== 'downed') continue;
        if (c.d > vd) continue;
        const x = ix(c.gx, c.gy);
        const y = iy(c.gx, c.gy, 0) - deckPx(c.d);
        if (wx >= x - 4 && wx <= x + 4 && wy >= y - 12 && wy <= y + 1) {
          const score = c.gx + c.gy + (c.d === vd ? 1000 : c.d * 4);
          if (score > bestScore) {
            bestScore = score;
            best = { kind: 'crew', id: c.id };
          }
        }
      }
      if (best) return best;
      const hit = (r) => {
        const cell = I.cellAt(wx, wy, r.d * DZ);
        return cell.gx >= r.x && cell.gx < r.x + r.w && cell.gy >= r.y && cell.gy < r.y + r.h;
      };
      for (const focus of [true, false]) {
        for (let i = this.order.length - 1; i >= 0; i--) {
          const r = this.order[i];
          if (r.d > vd || this.inFocus(r, vd) !== focus) continue;
          if (hit(r)) return { kind: 'room', id: r.id };
        }
      }
      return null;
    }

    /* ---------- drawing ---------- */

    draw(L, view, t) {
      const g = this.game;
      if (!this.env) this.env = this.computeEnv();
      const Actx = L.alb.ctx;
      const Ectx = L.emit.ctx;
      const Lc = L.light.ctx;
      const A0 = new SS.Painter(Actx);
      const E0 = new SS.Painter(Ectx);
      const vd = this.app.viewDeck;
      const alert = this.env.alert;
      const sel = this.app.selection;
      const hov = this.app.hover;

      // Group crew and moths by room.
      const crewByRoom = new Map();
      for (const c of g.state.crew) {
        if (c.status !== 'active' && c.status !== 'downed') continue;
        if (c.d > vd) continue;
        const n = g.nav.node(SS.Nav.nodeKey(c.d, c.tx, c.ty));
        const room = n ? n.room : null;
        if (!room) continue;
        if (!crewByRoom.has(room.id)) crewByRoom.set(room.id, []);
        crewByRoom.get(room.id).push(c);
      }
      const mothByRoom = new Map();
      const skyMoths = [];
      const top = g.combat.shipTopZ();
      for (const m of g.state.combat.creatures) {
        const r = m.target ? g.ship.room(m.target) : null;
        const over = r && m.x >= r.x - 0.1 && m.x <= r.x + r.w + 0.1 && m.y >= r.y - 0.1 && m.y <= r.y + r.h + 0.1;
        if (r && over && m.z < top + 6) {
          if (r.d > vd) continue;
          if (!mothByRoom.has(r.id)) mothByRoom.set(r.id, []);
          mothByRoom.get(r.id).push(m);
        } else skyMoths.push(m);
      }

      // Engine plumes behind everything (faded with their deck).
      const traveling = g.nebula.moving();
      for (const room of g.ship.rooms) {
        if (room.type !== 'engine' || room.status !== 'built' || room.breached || room.d > vd) continue;
        const fade = this.fadeOf(room, vd);
        Actx.globalAlpha = fade;
        Ectx.globalAlpha = fade;
        this.drawEnginePlume(A0, E0, Lc, room, t, traveling ? 1 : 0.32, fade);
        Actx.globalAlpha = 1;
        Ectx.globalAlpha = 1;
      }

      const liftActive = new Set();
      for (const c of g.state.crew) {
        if (c.lift && c.status === 'active') {
          const n = g.nav.node(c.lift.from);
          if (n) liftActive.add(n.room.id);
          const m = g.nav.node(c.lift.to);
          if (m) liftActive.add(m.room.id);
        }
      }

      // Decks below the focus first (faded), then the focused deck on top; each list keeps painter's order.
      // Showcase draws every visible deck solid, in plain painter's order.
      const below = [];
      const focus = [];
      for (const room of this.order) {
        if (room.d > vd) continue;
        (this.showcase || this.inFocus(room, vd) ? focus : below).push(room);
      }
      for (const room of below.concat(focus)) {
        const R = this.rooms.get(room.id);
        if (!R) continue;
        const oy = deckPx(room.d);
        if (R.bb.x1 < view.ox || R.bb.x0 > view.ox + view.w || R.bb.y1 - oy < view.oy || R.bb.y0 - oy > view.oy + view.h) continue;
        this.drawRoom(A0, E0, Lc, Actx, Ectx, room, R, t, {
          oy,
          alert,
          crew: crewByRoom.get(room.id) || [],
          moths: mothByRoom.get(room.id) || [],
          liftActive: liftActive.has(room.id),
          vd,
          sel,
          hov,
          fade: this.fadeOf(room, vd),
        });
      }

      // Hidden decks: faint floor outlines that stay out of the way; lifts keep a full outline so vertical links stay readable.
      // Showcase leaves them out entirely.
      for (const room of g.ship.rooms) {
        if (room.d <= vd || this.showcase) continue;
        const E = E0.at(0, -deckPx(room.d));
        if (room.type === 'lift') boxEdges(E, room.x, room.y, room.w, room.h, 0, this.wallTop(room), rgba(NP.lift.accent, 0.3));
        else {
          const col = rgba(NP[room.type].accent, 0.1);
          const { x, y, w, h } = room;
          isoLine(E, [x, y, 0], [x + w, y, 0], col);
          isoLine(E, [x + w, y, 0], [x + w, y + h, 0], col);
          isoLine(E, [x + w, y + h, 0], [x, y + h, 0], col);
          isoLine(E, [x, y + h, 0], [x, y, 0], col);
        }
        E0.at(0, 0);
      }

      // Moths in the open sky, then bolts and particles.
      for (const m of skyMoths) this.drawMothAt(A0, E0, Lc, m, t);
      this.drawBolts(E0, Lc, t);
      for (const p of this.particles.list) {
        const a = clamp((p.life / p.max) * 1.4, 0, 1);
        if (p.layer === 'alb') A0.rect(p.x, p.y, p.size, p.size, rgba(p.color, a * 0.5));
        else E0.rect(p.x, p.y, p.size, p.size, rgba(p.color, a));
      }

      // Selected crew ring (drawn last so it is never hidden).
      if (sel && sel.kind === 'crew') {
        const c = g.crew.byId(sel.id);
        if (c && (c.status === 'active' || c.status === 'downed') && c.d <= vd) {
          const x = ix(c.gx, c.gy);
          const y = iy(c.gx, c.gy, 0) - deckPx(c.d);
          const pulse = 0.6 + 0.4 * Math.sin(t * 5);
          E0.ring(x + 0.5, y, 4.5, 5.6, rgba('#5ef2ff', pulse));
          E0.px(x, y - 15 - Math.round(Math.sin(t * 4)), '#5ef2ff');
          E0.rect(x - 1, y - 17 - Math.round(Math.sin(t * 4)), 3, 1, '#5ef2ff');
        }
      }
    }

    /* Draws one room; rooms below the focused deck draw translucent (o.fade < 1) with dimmed light. */
    drawRoom(A0, E0, Lc, Actx, Ectx, room, R, t, o) {
      const fade = o.fade === undefined ? 1 : o.fade;
      this.fe = fade < 1 ? fade * 0.7 : 1;
      Actx.globalAlpha = fade;
      Ectx.globalAlpha = this.fe;
      try {
        this.drawRoomBody(A0, E0, Lc, Actx, Ectx, room, R, t, o, fade);
      } finally {
        Actx.globalAlpha = 1;
        Ectx.globalAlpha = 1;
        Ectx.globalCompositeOperation = 'source-over';
        this.fe = 1;
      }
    }

    drawRoomBody(A0, E0, Lc, Actx, Ectx, room, R, t, o, fade) {
      const g = this.game;
      const { oy, alert } = o;
      const pal = NP[room.type];
      const built = room.status === 'built';
      const p = built ? 1 : room.progress;
      // Lights: powered, not breached, flicker on after completion, brownout flicker.
      let on = 1;
      if (!built) on = 0;
      else {
        const since = g.state.time - (room.builtAt || -100);
        if (since < 1.4) on = SS.util.hash(room.id, Math.floor(since * 16)) < since / 1.2 ? 1 : 0.15;
        const P = g.economy.roomPower(room);
        on *= P;
        if (P < 0.7 && hash(room.id, Math.floor(t * 6)) < (0.7 - P) * 0.8) on *= 0.25;
        if (room.breached) on = 0;
      }
      // Light strength: corridors are dimmer than rooms; faded decks are dimmer still.
      const km = (room.type === 'corridor' ? 0.6 : 1) * fade;
      const top = this.wallTop(room);

      // Light map, clipped to the room's screen silhouette.
      Lc.save();
      Lc.beginPath();
      const hex = [
        [room.x, room.y, top + 46],
        [room.x + room.w, room.y, top + 46],
        [room.x + room.w, room.y, -SLAB],
        [room.x + room.w, room.y + room.h, -SLAB],
        [room.x, room.y + room.h, -SLAB],
        [room.x, room.y + room.h, top + 46],
      ];
      hex.forEach(([gx, gy, z], i) => (i ? Lc.lineTo(ix(gx, gy), iy(gx, gy, z) - oy) : Lc.moveTo(ix(gx, gy), iy(gx, gy, z) - oy)));
      Lc.closePath();
      Lc.clip();
      const amb = this.roomAmbient(room).map((v) => v * (0.55 + 0.45 * fade) * (built ? 1 : 0.6));
      this.lp.fill(Lc, R.bb.x0, R.bb.y0 - oy, R.bb.x1 - R.bb.x0, R.bb.y1 - R.bb.y0, amb);
      if (on > 0) {
        for (let i = 0; i < room.w; i++) {
          for (let j = 0; j < room.h; j++) {
            const cx = ix(room.x + i + 0.5, room.y + j + 0.5);
            const cy = iy(room.x + i + 0.5, room.y + j + 0.5, 0) - oy;
            this.lp.add(Lc, cx, cy, 46, alert ? [1.7, 0.3, 0.25] : pal.light, 0.8 * km * on, 0.55);
            this.lp.add(Lc, cx, cy - 22, 36, alert ? [1.5, 0.25, 0.2] : pal.light, 0.35 * km * on);
          }
        }
        if (alert) {
          const pulse = 0.5 + 0.5 * Math.sin(t * 5 + room.id);
          const cx = ix(room.x + room.w / 2, room.y + room.h / 2);
          const cy = iy(room.x + room.w / 2, room.y + room.h / 2, 0) - oy;
          this.lp.add(Lc, cx + Math.cos(t * 3) * 20, cy + Math.sin(t * 3) * 10, 50, [1.8, 0.2, 0.2], (0.3 + 0.6 * pulse) * fade, 0.55);
        }
        for (const pr of R.props) propLight(this.lp, Lc, pr, t, on * fade, oy);
      }
      if (room.breached) {
        const pulse = 0.5 + 0.5 * Math.sin(t * 7 + room.id);
        const cx = ix(room.x + room.w / 2, room.y + room.h / 2);
        const cy = iy(room.x + room.w / 2, room.y + room.h / 2, 10) - oy;
        this.lp.add(Lc, cx, cy, 40, [1.9, 0.25, 0.2], 0.6 * pulse * fade);
      }
      for (const m of o.moths) this.mothLight(Lc, m);
      Lc.restore();

      // Blueprint stage: hologram wireframe until the scan reaches the floor.
      if (!built && p < 0.12) {
        this.drawWireframe(E0, room, 1, t, oy, p);
        this.drawBlueprintMark(E0, room, t, oy);
        return;
      }

      // Base (floor and walls), revealed bottom-up while under construction.
      const reveal = built ? 1 : clamp((p - 0.12) / 0.6, 0, 1);
      const bx = R.bb.x0;
      const by = R.bb.y0 - oy;
      if (reveal >= 1) {
        Actx.drawImage(R.alb, bx, by);
        Ectx.drawImage(R.mask, bx, by);
        Ectx.globalCompositeOperation = 'lighter';
        Ectx.globalAlpha = (0.25 + 0.75 * clamp(on, 0, 1)) * this.fe;
        Ectx.drawImage(R.emit, bx, by);
        Ectx.globalAlpha = this.fe;
        Ectx.globalCompositeOperation = 'source-over';
      } else {
        const H = R.bb.y1 - R.bb.y0;
        const cut = Math.floor(H * (1 - reveal));
        Actx.drawImage(R.alb, 0, cut, R.alb.width, H - cut, bx, by + cut, R.alb.width, H - cut);
        Ectx.drawImage(R.mask, 0, cut, R.alb.width, H - cut, bx, by + cut, R.alb.width, H - cut);
        E0.hl(bx + 30, by + cut, R.bb.x1 - R.bb.x0 - 60, rgba('#9afcff', 0.9));
        this.drawWireframe(E0, room, 1, t, oy, p);
      }

      // Props, crew and moths, depth sorted.
      const items = [];
      if (p >= 0.6) for (const pr of R.props) items.push({ d: pr.depth, pr });
      for (const c of o.crew) items.push({ d: c.gx + c.gy + 0.01, c });
      for (const m of o.moths) items.push({ d: m.x + m.y + 5, m });
      items.sort((a, b) => a.d - b.d);
      const drop = built || p >= 0.9 ? 0 : Math.round((1 - ease.outBounce(clamp((p - 0.6) / 0.3, 0, 1))) * 40);
      const working = false;
      const scooping = room.type === 'scoop' && built && !room.breached && g.harvest.scooping > 0;
      for (const it of items) {
        if (it.pr) {
          const pr = it.pr;
          const py = pr.y0 - oy - drop;
          Actx.drawImage(pr.alb, pr.x0, py);
          Ectx.drawImage(pr.mask, pr.x0, py);
          Ectx.globalCompositeOperation = 'lighter';
          Ectx.globalAlpha = (0.3 + 0.7 * clamp(on, 0, 1)) * this.fe;
          Ectx.drawImage(pr.emit, pr.x0, py);
          Ectx.globalAlpha = this.fe;
          Ectx.globalCompositeOperation = 'source-over';
          if (on > 0.1) propDyn(A0, E0, pr, { t, km, oy, working, scooping, liftActive: o.liftActive });
        } else if (it.c) {
          this.drawCrewMember(A0, E0, Actx, Ectx, it.c, room, t);
        } else if (it.m) {
          this.drawMothAt(A0, E0, null, it.m, t);
        }
      }

      // Roof equipment and dock traffic.
      if (built) {
        if (room.type === 'turret') this.drawTurretHead(A0, E0, Lc, room, t, oy, on);
        if (room.type === 'laser') this.drawLaserHead(A0, E0, Lc, room, t, on);
        if (room.type === 'sensor') this.drawDish(A0, E0, room, t, oy, on);
        if (room.type === 'dock') this.drawDock(A0, E0, Lc, room, t, oy);
      }

      // Facade over the front of covered rooms whose cover is visible.
      if (R.facade && room.d + room.dz <= o.vd) {
        Actx.drawImage(R.facade.alb, bx, by);
        Ectx.drawImage(R.facade.mask, bx, by);
        Ectx.globalCompositeOperation = 'lighter';
        Ectx.globalAlpha = (0.15 + 0.85 * clamp(on, 0, 1)) * this.fe;
        Ectx.drawImage(R.facade.emit, bx, by);
        Ectx.globalAlpha = this.fe;
        Ectx.globalCompositeOperation = 'source-over';
      }

      // Status markers: unreachable rooms and selection / hover outlines.
      if (built && !g.nav.isReachable(room) && Math.sin(t * 4) > -0.2) this.drawMarker(E0, room, oy, '#ffb040', 'warn');
      if (built && room.breached) this.drawMarker(E0, room, oy, '#ff4a4a', 'breach');
      const isSel = o.sel && o.sel.kind === 'room' && o.sel.id === room.id;
      const isHov = o.hov && o.hov.kind === 'room' && o.hov.id === room.id;
      if (isSel || isHov) {
        const col = rgba(pal.accent, isSel ? 0.7 + 0.3 * Math.sin(t * 4) : 0.45);
        const E = E0.at(0, -oy);
        boxEdges(E, room.x + 0.02, room.y + 0.02, room.w - 0.04, room.h - 0.04, 0.5, 0.5, col);
        E0.at(0, 0);
      }
    }

    drawCrewMember(A0, E0, Actx, Ectx, c, room, t) {
      const g = this.game;
      const oy = deckPx(c.d);
      const task = c.task;
      if (c.status === 'downed') {
        SP.drawDowned(A0, E0, c, ix(c.gx, c.gy), iy(c.gx, c.gy, 0) - oy, t);
        return;
      }
      if (task && task.phase === 'act' && (task.kind === 'sleep' || task.kind === 'heal') && task.slot !== undefined && task.slot !== null) {
        const r = g.ship.room(task.roomId);
        const slot = r && D.TYPE[r.type].slots[task.slot];
        if (slot && slot.at) {
          const gx = r.x + (slot.at[0] + 0.5) / SUB;
          const gy = r.y + (slot.at[1] + 0.2) / SUB;
          SP.drawSleeper(A0, E0, c, ix(gx, gy), iy(gx, gy, 5) - deckPx(r.d), t);
          return;
        }
      }
      let x = ix(c.gx, c.gy);
      let y = iy(c.gx, c.gy, 0) - oy;
      if (c.lift) {
        const n = g.nav.node(c.lift.from);
        const k = clamp(1 - c.lift.t / 1.1, 0, 1);
        if (n) {
          x = ix(n.gx, n.gy);
          y = iy(n.gx, n.gy, 0) - deckPx(n.d) - Math.round(ease.inOutCubic(k) * DZ * I.P.KZ) * c.lift.dir;
        }
      }
      let pose = 'stand';
      if (c.path && c.path.length && !c.lift) pose = Math.floor(c.anim * 8) % 2 ? 'walkB' : 'stand';
      if (task && task.phase === 'act') {
        if (task.kind === 'eat' || task.kind === 'socialize') pose = task.slot !== undefined && task.slot !== null ? 'sit' : 'stand';
        else if (task.kind === 'work' || task.kind === 'build' || task.kind === 'repair' || task.kind === 'rescue') pose = Math.floor(c.anim * 3) % 2 ? 'work0' : 'work1';
        else if (task.kind === 'sleep') pose = 'sit';
      }
      const bob = pose === 'walkB' ? -1 : 0;
      SP.drawCrew(Actx, Ectx, c, x, y + bob, pose, c.facing || 1);
      if (task && task.kind === 'eat' && task.phase === 'act' && Math.sin(t * 6 + c.id) > 0.6) E0.px(x + (c.facing || 1) * 3, y - 6, '#ffcf7a');
      if (c.breakdown > 0 && Math.sin(t * 3) > 0) E0.px(x, y - 13, '#ff8a3a');
      // New arrivals: a widening ring as they step aboard, then a bobbing marker for a while.
      if (g.crew.isNew(c, 30)) {
        const age = g.state.time - c.joinedAt;
        if (age < 4) E0.ring(x + 0.5, y, 2 + age * 2.5, 3 + age * 2.5, rgba('#7cff9b', 1 - age / 4));
        const by = y - 16 + Math.round(Math.sin(t * 4));
        E0.poly([x - 2, by - 3, x + 3, by - 3, x + 0.5, by], '#7cff9b');
      }
    }

    mothLight(Lc, m) {
      const x = ix(m.x, m.y);
      const y = iy(m.x, m.y, m.z);
      this.lp.add(Lc, x, y + 4, m.kind === 'lantern' ? 40 : 26, m.kind === 'lantern' ? [1.4, 1.2, 0.6] : [0.5, 1.3, 1.5], m.kind === 'lantern' ? 0.7 : 0.5);
    }

    drawMothAt(A0, E0, Lc, m, t) {
      const x = ix(m.x, m.y);
      const y = iy(m.x, m.y, m.z);
      if (Lc) this.mothLight(Lc, m);
      SP.drawMoth(A0, E0, m, x, y, t);
    }

    drawBolts(E0, Lc, t) {
      for (const b of this.game.state.combat.bolts) {
        const k = clamp(b.t / b.T, 0, 1);
        const x = lerp(b.x0, b.tx, k);
        const y = lerp(b.y0, b.ty, k);
        const z = lerp(b.z0, b.tz, k);
        const k2 = clamp(k - 0.18, 0, 1);
        const x2 = lerp(b.x0, b.tx, k2);
        const y2 = lerp(b.y0, b.ty, k2);
        const z2 = lerp(b.z0, b.tz, k2);
        E0.line(ix(x2, y2), iy(x2, y2, z2), ix(x, y), iy(x, y, z), '#ff6a6a');
        E0.rect(ix(x, y) - 1, iy(x, y, z) - 1, 2, 2, '#ffe0e0');
        this.lp.add(Lc, ix(x, y), iy(x, y, z), 16, [1.8, 0.5, 0.5], 0.5);
      }
    }

    drawTurretHead(A0, E0, Lc, room, t, oy, on) {
      const g = this.game;
      const h = g.combat.turretHead(room);
      const cx = ix(h.x, h.y);
      const cy = iy(h.x, h.y, h.z);
      const yaw = room.aim === undefined ? Math.PI * 0.75 : room.aim;
      const dx = Math.cos(yaw);
      const dy = Math.sin(yaw);
      let vx = (dx - dy) * I.P.HW;
      let vy = (dx + dy) * I.P.HH;
      const vl = Math.hypot(vx, vy) || 1;
      vx /= vl;
      vy /= vl;
      const sh = I.P.HH / 16;
      A0.ellipse(cx, cy + 2, 8, 4 * sh, '#3a2a3a');
      E0.ellipse(cx, cy + 2, 8, 4 * sh, '#000');
      A0.ellipse(cx, cy, 7, 3.5 * sh, '#8a7a96');
      A0.ellipse(cx, cy - 1, 6, 3 * sh, '#b0a2bc');
      // Twin barrels along the aim, back barrel first.
      const px = -vy;
      const py = vx;
      const order = vy < 0 ? [1, -1] : [-1, 1];
      for (const s of order) {
        const bx = cx + px * 2 * s;
        const by = cy - 2 + py * 1 * s;
        A0.line(bx, by, bx + vx * 10, by + vy * 10 - 1, '#d8d0e0');
        A0.line(bx, by + 1, bx + vx * 10, by + vy * 10, '#5a4a66');
      }
      A0.ellipse(cx, cy - 3, 4, 2.4 * sh, '#c8bcd4');
      E0.px(cx - 1, cy - 4, on > 0.2 ? '#ff5a5a' : '#3a0a0a');
      if (this.muzzle.has(room.id)) {
        const mx = cx + vx * 12;
        const my = cy - 2 + vy * 12;
        E0.ellipse(mx, my, 3, 3, '#fff0e0');
        E0.ellipse(mx + vx * 3, my + vy * 3, 2, 2, '#ff8a6a');
        this.lp.add(Lc, mx, my + 6, 40, [1.9, 0.8, 0.6], 0.8);
      }
    }

    /* Mining laser emitter: a squat housing that tracks its target with a lens barrel; it glows while cutting. */
    drawLaserHead(A0, E0, Lc, room, t, on) {
      const g = this.game;
      const h = g.harvest.head(room);
      const cx = ix(h.x, h.y);
      const cy = iy(h.x, h.y, h.z - 4);
      const yaw = room.aim === undefined ? Math.PI * 0.25 : room.aim;
      let vx = (Math.cos(yaw) - Math.sin(yaw)) * I.P.HW;
      let vy = (Math.cos(yaw) + Math.sin(yaw)) * I.P.HH;
      const vl = Math.hypot(vx, vy) || 1;
      vx /= vl;
      vy /= vl;
      const sh = I.P.HH / 16;
      const cutting = room.beam === 'cut';
      A0.ellipse(cx, cy + 3, 8, 4 * sh, '#3a2e22');
      E0.ellipse(cx, cy + 3, 8, 4 * sh, '#000');
      A0.ellipse(cx, cy + 1, 7, 3.5 * sh, '#9a8a70');
      A0.ellipse(cx, cy, 6, 3 * sh, '#c8b898');
      // Barrel (drawn back to front by its screen direction) and lens.
      const bx = cx + vx * 9;
      const by = cy - 2 + vy * 9;
      A0.line(cx, cy - 2, bx, by, '#e0d4bc');
      A0.line(cx, cy - 1, bx, by + 1, '#6a5a44');
      E0.ellipse(bx, by, 2.2, 2.2, cutting ? '#fff4d0' : on > 0.2 ? '#7a4a18' : '#2a1a08');
      if (cutting) {
        E0.ellipse(bx, by, 4, 4, rgba('#ffb347', 0.45 + 0.2 * Math.sin(t * 30)));
        this.lp.add(Lc, bx, by + 4, 34, [1.9, 1.2, 0.5], 0.8);
      } else if (room.beam === 'full' && Math.sin(t * 3) > 0) E0.px(cx, cy - 5, '#ffd84a');
    }

    drawDish(A0, E0, room, t, oy, on) {
      const gx = room.x + 0.5;
      const gy = room.y + 0.5;
      const z = room.dz * DZ - SLAB + room.d * DZ + 4;
      const cx = ix(gx, gy);
      const cy = iy(gx, gy, z);
      const a = t * 0.6 + room.id;
      const rx = 9 * Math.abs(Math.cos(a)) + 3;
      const sh = I.P.HH / 16;
      A0.ellipse(cx, cy, rx, 6 * sh, '#b8bcd8');
      A0.ellipse(cx + Math.cos(a) * 1.5, cy - 1, rx - 2, 4.5 * sh, '#7a7ea8');
      E0.ellipse(cx, cy, rx, 6 * sh, '#000');
      const fx = cx + Math.cos(a) * 6;
      A0.line(cx, cy - 1, fx, cy - 7, '#9a9ec0');
      E0.px(fx, cy - 8, on > 0.2 && Math.sin(t * 3) > 0 ? '#9ab8ff' : '#1a2040');
    }

    drawDock(A0, E0, Lc, room, t, oy) {
      const g = this.game;
      const f = g.state.nebula.freighters.find((x) => x.dockId === room.id);
      const st = g.outposts.padState(f);
      const fieldOn = st.mode !== 'pad';
      for (let j = 0; j < room.h; j++) {
        const gx = room.x + room.w;
        const a = [gx, room.y + j + 0.05];
        const b = [gx, room.y + j + 0.95];
        for (let z = 0; z < 20; z += 2) {
          E0.line(ix(a[0], a[1]), iy(a[0], a[1], z) - oy, ix(b[0], b[1]), iy(b[0], b[1], z) - oy, rgba('#3fe0b0', fieldOn ? 0.18 + 0.1 * Math.sin(t * 6 + z) : 0.06));
        }
        E0.line(ix(a[0], a[1]), iy(a[0], a[1], 20) - oy, ix(b[0], b[1]), iy(b[0], b[1], 20) - oy, '#3fe0b0');
      }
      const visitor = g.recruits.shuttleAt(room.id);
      if (visitor) this.drawVisitor(A0, E0, Lc, room, visitor, t, oy);
      if (st.mode === 'away') return;
      let dx = 0;
      let dz = 0;
      let thrust = 0;
      if (st.mode === 'launch') {
        const k = st.k;
        dz = Math.min(10, k * 26);
        dx = k > 0.45 ? Math.pow((k - 0.45) / 0.55, 2) * 9 : 0;
        thrust = k > 0.45 ? 1 : 0;
      } else if (st.mode === 'approach') {
        const k = st.k;
        dx = 9 * Math.pow(1 - k, 2.2);
        dz = 10 * (1 - ease.inOutCubic(clamp((k - 0.7) / 0.3, 0, 1)));
        thrust = k < 0.85 ? -1 : 0;
      }
      const gx = room.x + 1.25 + dx;
      const gy = room.y + 0.5;
      const sx = ix(gx, gy);
      const sy = iy(gx, gy, 2 + dz) - oy;
      A0.ellipse(ix(gx, gy), iy(gx, gy, 0) - oy, 14, 6, rgba('#000000', 0.35));
      SP.drawShuttle(A0, E0, sx, sy, thrust, t, plume);
      if (thrust > 0) this.lp.add(Lc, sx - 20, sy - 4, 40, [0.5, 0.8, 1.7], 0.8);
      if (f && (f.state === 'unload' || f.state === 'approach') && f.amount > 0 && st.mode === 'pad') {
        const col = D.RES_INFO[f.res] ? D.RES_INFO[f.res].color : '#ffffff';
        const k = 1 - f.t / D.BAL.freighterLoadTime;
        const cx = ix(room.x + 0.6 - k * 0.3, room.y + 0.5);
        const cy = iy(room.x + 0.6 - k * 0.3, room.y + 0.5, 3) - oy;
        A0.rect(cx - 2, cy - 4, 5, 4, col);
        A0.rect(cx - 2, cy - 4, 5, 1, mix(col, '#ffffff', 0.4));
      }
    }

    /* Passenger shuttle bringing new crew: glides in along the dock's front lane, holds at the
     * mouth with a boarding beam while passengers step aboard, then climbs away. */
    drawVisitor(A0, E0, Lc, room, v, t, oy) {
      const W0 = room.x + room.w;
      const gy = room.y + 0.5;
      let gx;
      let z;
      let thrust = 0;
      if (v.phase === 'approach') {
        const k = ease.outCubic(v.k);
        gx = W0 + 0.8 + (1 - k) * 7;
        z = 16 + (1 - k) * 36;
        thrust = v.k < 0.85 ? -1 : 0;
      } else if (v.phase === 'docked') {
        gx = W0 + 0.8;
        z = 15 + Math.sin(t * 2.2) * 0.8;
      } else {
        const k = ease.inCubic(v.k);
        gx = W0 + 0.8 + k * 9;
        z = 15 + k * 42;
        thrust = 1;
      }
      const sx = ix(gx, gy);
      const sy = iy(gx, gy, z) - oy;
      A0.ellipse(ix(gx, gy), iy(gx, gy, 0) - oy, 12, 5, rgba('#000000', 0.25 * clamp(1 - (z - 15) / 40, 0, 1)));
      if (v.phase === 'docked') {
        // Boarding beam from the shuttle hatch to the pad edge.
        const pulse = 0.45 + 0.35 * Math.sin(t * 6);
        const ex = ix(W0, gy);
        const ey = iy(W0, gy, 2) - oy;
        for (let k = 0; k <= 10; k++) {
          const f = k / 10;
          E0.rect(lerp(sx - 6, ex, f) - 1, lerp(sy + 4, ey, f), 3, 1, rgba('#7cff9b', pulse * (0.4 + 0.6 * f)));
        }
        this.lp.add(Lc, ex, ey, 30, [0.6, 1.6, 0.9], 0.6);
      }
      SP.drawShuttle(A0, E0, sx, sy, thrust, t, plume, 'passenger');
      if (thrust > 0) this.lp.add(Lc, sx - 20, sy - 4, 40, [1.6, 1.0, 0.5], 0.7);
    }

    drawEnginePlume(A0, E0, Lc, room, t, power, fade = 1) {
      const oy = deckPx(room.d);
      const burning = power > 0.5;
      const len = (burning ? 1.9 : 0.42) * (0.92 + 0.08 * Math.sin(t * 0.7 + room.seed));
      for (let j = 0; j < room.h; j++) {
        const gy = room.y + j + 0.5;
        const gx0 = room.x;
        const steps = burning ? 40 : 14;
        // Outer turbulent sheath, then a hotter inner flame.
        for (const [wk, lv] of [[1.0, 0.3], [0.5, 0.66]]) {
          for (let s = steps - 1; s >= 0; s--) {
            const f = s / steps;
            const wob = burning ? Math.sin(s * 0.9 - t * 23 + room.seed) * f * 0.06 : 0;
            const gx = gx0 - 0.3 - f * len;
            const flick = 0.82 + 0.18 * Math.sin(s * 0.6 - t * 40 + room.seed);
            const fade = Math.pow(1 - f, 1.1);
            const r = burning ? (5 + f * 11) * wk * flick : (4.5 - f * 2.5) * wk * flick;
            E0.ellipse(ix(gx, gy + wob), iy(gx, gy + wob, 12) - oy, r, r * 0.8, plume((lv * fade * flick + 0.03) * (burning ? 1 : 0.75)));
          }
        }
        if (power > 0.5) {
          for (let s = 0; s < steps * 1.6; s++) {
            const f = s / (steps * 2);
            if (f > 0.8) break;
            const gx = gx0 - 0.3 - f * len;
            const diamond = Math.pow(Math.abs(Math.sin(s * 0.3 - t * 2)), 4);
            const fade = Math.pow(1 - f, 0.7);
            E0.rect(ix(gx, gy) - 1, iy(gx, gy, 12) - oy - 1, 2 + Math.round(diamond * 2), 2 + Math.round(diamond), plume((0.82 + 0.18 * diamond) * fade + 0.1));
          }
        }
        this.lp.add(Lc, ix(gx0 - 0.8, gy), iy(gx0 - 0.8, gy, 12) - oy, 50 + 40 * power, [0.5, 0.75, 1.7], (0.4 + 0.4 * power) * fade);
        for (let k = 0; k < 10; k++) {
          const gx = gx0 - 0.02 - k * 0.025;
          const r = 4 + k * 0.7;
          A0.ellipse(ix(gx, gy), iy(gx, gy, 12) - oy, r * 0.75, r * (I.P.HH / 16), k === 9 ? '#2a2a44' : k % 3 === 0 ? '#5a5a80' : '#7a7aa0');
        }
        E0.ellipse(ix(gx0 - 0.25, gy), iy(gx0 - 0.25, gy, 12) - oy, 5, 7, '#9ac0ff');
      }
    }

    drawWireframe(E0, room, k, t, oy, p) {
      const col = rgba('#7af6ff', 0.55 + 0.25 * Math.sin(t * (p > 0 ? 20 : 3)));
      const E = E0.at(0, -oy);
      boxEdges(E, room.x, room.y, room.w, room.h, 0, this.wallTop(room), col);
      if (p > 0) {
        for (let i = 0; i < room.w * 4; i++) {
          for (let j = 0; j < room.h * 4; j++) {
            if (hash(i, j, Math.floor(t * 10)) > 0.97) {
              const gx = room.x + (i + 0.5) / 4;
              const gy = room.y + (j + 0.5) / 4;
              E.px(ix(gx, gy), iy(gx, gy, 0), '#9afcff');
            }
          }
        }
      }
      E0.at(0, 0);
    }

    drawBlueprintMark(E0, room, t, oy) {
      const g = this.game;
      const busy = g.state.crew.some((c) => c.task && c.task.kind === 'build' && c.task.roomId === room.id);
      const cx = ix(room.x + room.w / 2, room.y + room.h / 2);
      const cy = iy(room.x + room.w / 2, room.y + room.h / 2, 16) - oy;
      const col = busy ? '#9afcff' : Math.sin(t * 3) > 0 ? '#ffd84a' : '#8a6a20';
      // Wrench glyph.
      E0.rect(cx - 1, cy - 3, 2, 7, col);
      E0.rect(cx - 3, cy - 4, 2, 2, col);
      E0.rect(cx + 1, cy - 4, 2, 2, col);
    }

    drawMarker(E0, room, oy, col, kind) {
      const cx = ix(room.x + room.w / 2, room.y + room.h / 2);
      const cy = iy(room.x + room.w / 2, room.y + room.h / 2, this.wallTop(room) + 12) - oy;
      if (kind === 'warn') {
        E0.poly([cx, cy - 6, cx + 5, cy + 3, cx - 5, cy + 3], col);
        E0.rect(cx, cy - 3, 1, 3, '#000');
        E0.px(cx, cy + 1, '#000');
      } else {
        E0.rect(cx - 4, cy - 4, 9, 9, col);
        E0.line(cx - 3, cy - 3, cx + 3, cy + 3, '#000');
        E0.line(cx + 3, cy - 3, cx - 3, cy + 3, '#000');
      }
    }

    drawPlacement(L, view, t, pl) {
      const E = new SS.Painter(L.emit.ctx);
      const type = D.TYPE[pl.typeId];
      const pulse = 0.5 + 0.5 * Math.sin(t * 4);
      const col = type.color;
      const oy = deckPx(pl.deck);
      E.at(0, -oy);
      for (const [cx, cy] of pl.frontier) {
        const a = rgba(col, 0.22 + 0.12 * pulse);
        isoLine(E, [cx + 0.08, cy + 0.08, 0], [cx + 0.92, cy + 0.08, 0], a);
        isoLine(E, [cx + 0.92, cy + 0.08, 0], [cx + 0.92, cy + 0.92, 0], a);
        isoLine(E, [cx + 0.92, cy + 0.92, 0], [cx + 0.08, cy + 0.92, 0], a);
        isoLine(E, [cx + 0.08, cy + 0.92, 0], [cx + 0.08, cy + 0.08, 0], a);
      }
      const ship = this.game.ship;
      for (const k of ship.blocked.keys()) {
        const d = Math.floor(k / 4096);
        if (d !== pl.deck) continue;
        const rem = k - d * 4096;
        const cx = Math.floor(rem / 64) - 32;
        const cy = (rem % 64) - 32;
        for (let i = 1; i < 6; i++) isoLine(E, [cx + i / 6, cy + 0.05, 0], [cx + i / 6, cy + 0.95, 0], rgba('#ff6a4a', 0.12));
      }
      if (pl.typeId === 'lift') this.drawLiftGuides(E, pl, t, pulse);
      E.at(0, -oy);
      if (pl.hover) {
        const { x, y } = pl.hover;
        const ok = pl.hover.ok;
        const c = ok ? col : '#ff4a4a';
        quad(E, [[x, y, 0], [x + type.w, y, 0], [x + type.w, y + type.h, 0], [x, y + type.h, 0]], rgba(c, 0.14 + 0.06 * pulse));
        boxEdges(E, x, y, type.w, type.h, 0, type.decks * DZ - SLAB, rgba(c, 0.9));
        if (ok && pl.hover.stack) {
          // A bright shaft between the hovered lift and the lifts it will link to.
          for (const other of [pl.hover.stack.below, pl.hover.stack.above]) {
            if (!other) continue;
            const z0 = Math.min(other.d, pl.deck) * DZ;
            const z1 = Math.max(other.d, pl.deck) * DZ + WH;
            const E2 = E.at(0, 0);
            for (const [qx, qy] of [[x + 0.15, y + 0.15], [x + 0.85, y + 0.15], [x + 0.85, y + 0.85], [x + 0.15, y + 0.85]]) isoLine(E2, [qx, qy, z0], [qx, qy, z1], rgba(col, 0.75 + 0.25 * pulse));
            E.at(0, -oy);
          }
        }
        if (ok && pl.hover.lane) {
          for (const [lx, ly, ld] of ship.laneCells(type, x, y, pl.deck, pl.hover.lane)) {
            const E2 = E.at(0, -deckPx(ld));
            for (let i = 1; i < 6; i++) isoLine(E2, [lx + i / 6, ly + 0.05, 0], [lx + i / 6, ly + 0.95, 0], rgba(col, 0.25));
            E.at(0, -oy);
          }
        }
      }
      E.at(0, 0);
    }
  }

  /*
   * Lift placement guides: every lift on another deck shows as a wireframe with a dashed shaft to
   * the deck being built on; on the adjacent decks the cell directly above or below it is marked
   * as a stacking target (bright when it is a valid spot), so stacked lifts line up at a glance.
   */
  ShipView.prototype.drawLiftGuides = function (E, pl, t, pulse) {
    const ship = this.game.ship;
    const col = D.TYPE.lift.color;
    for (const L of ship.rooms) {
      if (L.type !== 'lift' || L.d === pl.deck) continue;
      const cx = L.x + 0.5;
      const cy = L.y + 0.5;
      E.at(0, 0);
      boxEdges(E, L.x, L.y, 1, 1, L.d * DZ, L.d * DZ + WH, rgba(col, 0.7));
      const z0 = Math.min(L.d, pl.deck) * DZ;
      const z1 = Math.max(L.d, pl.deck) * DZ + WH;
      for (let z = z0; z < z1; z += 5) E.px(ix(cx, cy), iy(cx, cy, z + ((t * 20) % 5)), rgba(col, 0.55));
      if (Math.abs(L.d - pl.deck) !== 1) continue;
      const ok = pl.cands.some((c) => c.x === L.x && c.y === L.y);
      const E2 = E.at(0, -deckPx(pl.deck));
      quad(E2, [[L.x + 0.1, L.y + 0.1, 0], [L.x + 0.9, L.y + 0.1, 0], [L.x + 0.9, L.y + 0.9, 0], [L.x + 0.1, L.y + 0.9, 0]], rgba(ok ? col : '#ff4a4a', ok ? 0.1 + 0.08 * pulse : 0.08));
      boxEdges(E2, L.x + 0.06, L.y + 0.06, 0.88, 0.88, 0, 2, rgba(ok ? '#ffffff' : '#ff6a6a', ok ? 0.45 + 0.35 * pulse : 0.35));
      // Arrow toward the lift it would link to.
      const ax = ix(cx, cy);
      const ay = iy(cx, cy, 0) - deckPx(pl.deck);
      const up = L.d > pl.deck;
      const s = up ? -1 : 1;
      E.at(0, 0);
      E.poly([ax - 3, ay - 6 * s - 4, ax + 4, ay - 6 * s - 4, ax + 0.5, ay - 6 * s - 4 + 4 * s], ok ? '#ffffff' : rgba('#ff6a6a', 0.6));
    }
    E.at(0, 0);
  };

  ShipView.NP = NP;
  ShipView.plume = plume;
  SS.ShipView = ShipView;
})();
