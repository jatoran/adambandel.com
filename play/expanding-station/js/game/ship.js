/*
 * Ship model: rectangular rooms on a 3D grid (x, y cells; d = deck, 0 is the lowest deck).
 * The persistent state is `state.ship` (plain JSON); this class keeps derived indexes over it.
 *
 * Links: two rooms whose floors are on the same deck and share a cell edge are linked when they
 * are the same type ('open': they merge into one hall) or when one is circulation, a corridor or
 * lift ('door'). Other neighbors are separated by a solid wall. Lifts stacked directly above each
 * other are linked across decks.
 *
 * Invariants:
 *  - Rooms never overlap each other or a blocked lane cell.
 *  - Every room except the bridge is linked to at least one other room when placed, and removing a
 *    room may never cut any room off from the bridge through links.
 *  - Lane rooms keep their lane cells empty: engines (back, -x), docks (front, +x), gas scoops
 *    (front or up), turrets, sensors, mining lasers and outpost pods (up: every deck above).
 *    Lane cells may lie outside the build limits.
 *  - `version` bumps on every structural change (place, complete, remove, breach state).
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const log = SS.log.child('ship');

  const key = (x, y, d) => ((d * 64 + (x + 32)) * 64 + (y + 32));

  class Ship {
    constructor(game, st) {
      this.game = game;
      this.st = st;
      this.version = 0;
      this.reindex();
    }

    get rooms() {
      return this.st.rooms;
    }

    reindex() {
      this.cells = new Map();
      this.blocked = new Map();
      this.byId = new Map();
      for (const r of this.st.rooms) this.indexRoom(r);
      this.version += 1;
    }

    indexRoom(r) {
      this.byId.set(r.id, r);
      for (const [cx, cy, cd] of this.cellsOf(r)) this.cells.set(key(cx, cy, cd), r);
      if (r.lane) for (const [cx, cy, cd] of this.laneCells(D.TYPE[r.type], r.x, r.y, r.d, r.lane)) this.blocked.set(key(cx, cy, cd), r);
    }

    *cellsOf(r) {
      for (let k = 0; k < r.dz; k++) for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) yield [r.x + i, r.y + j, r.d + k];
    }

    roomAt(x, y, d) {
      return this.cells.get(key(x, y, d)) || null;
    }

    room(id) {
      return this.byId.get(id) || null;
    }

    isBlocked(x, y, d) {
      return this.blocked.has(key(x, y, d));
    }

    inLimits(x, y, d) {
      const L = D.LIMIT;
      return x >= L.minX && x <= L.maxX && y >= L.minY && y <= L.maxY && d >= 0 && d <= D.MAX_DECK;
    }

    laneCells(type, x, y, d, dir) {
      const out = [];
      const dz = type.decks;
      const len = type.laneLen || 1;
      if (dir === 'back' || dir === 'front') {
        for (let k = 1; k <= len; k++) {
          const cx = dir === 'back' ? x - k : x + type.w - 1 + k;
          for (let j = 0; j < type.h; j++) for (let q = 0; q < dz; q++) out.push([cx, y + j, d + q]);
        }
      } else if (dir === 'up') {
        for (let cd = d + dz; cd <= D.MAX_DECK; cd++) for (let j = 0; j < type.h; j++) for (let i = 0; i < type.w; i++) out.push([x + i, y + j, cd]);
      }
      return out;
    }

    /* Link between two room types across a shared same-deck edge: 'open', 'door' or null (wall). */
    static linkTypes(ta, tb) {
      if (ta === tb) return 'open';
      if (D.TYPE[ta].circulation || D.TYPE[tb].circulation) return 'door';
      return null;
    }

    /* Lifts directly above and below (x, y, d), as rooms or null. */
    stackedLifts(x, y, d) {
      const pick = (dd) => {
        const n = this.roomAt(x, y, dd);
        return n && n.type === 'lift' && n.d === dd ? n : null;
      };
      return { below: pick(d - 1), above: pick(d + 1) };
    }

    /* Validates a placement. Returns { ok, reason, lane, touch, stack }; touch counts links. */
    check(typeId, x, y, d) {
      const type = D.TYPE[typeId];
      if (!type) return { ok: false, reason: 'unknown room type' };
      if (type.unique && this.st.rooms.some((r) => r.type === typeId)) return { ok: false, reason: `${type.name} already exists` };
      for (let k = 0; k < type.decks; k++) {
        for (let j = 0; j < type.h; j++) {
          for (let i = 0; i < type.w; i++) {
            const cx = x + i;
            const cy = y + j;
            const cd = d + k;
            if (!this.inLimits(cx, cy, cd)) return { ok: false, reason: cd > D.MAX_DECK ? 'too tall for the top deck' : 'outside the hull limits' };
            if (this.roomAt(cx, cy, cd)) return { ok: false, reason: 'occupied' };
            if (this.isBlocked(cx, cy, cd)) return { ok: false, reason: 'keep-clear lane of an engine, dock or roof mount' };
          }
        }
      }
      let touch = 0;
      let stack = null;
      if (this.st.rooms.length) {
        const probe = (cx, cy) => {
          const n = this.roomAt(cx, cy, d);
          if (n && n.d === d && Ship.linkTypes(typeId, n.type)) touch += 1;
        };
        for (let i = 0; i < type.w; i++) {
          probe(x + i, y - 1);
          probe(x + i, y + type.h);
        }
        for (let j = 0; j < type.h; j++) {
          probe(x - 1, y + j);
          probe(x + type.w, y + j);
        }
        if (typeId === 'lift') {
          stack = this.stackedLifts(x, y, d);
          if (stack.below) touch += 1;
          if (stack.above) touch += 1;
        }
        if (!touch) {
          let reason = 'must open onto a corridor or lift, or extend a room of the same type';
          if (typeId === 'lift') reason = 'must join a corridor, or stack directly on or under another lift';
          else if (type.circulation) reason = 'must join a corridor, a lift or the bridge';
          return { ok: false, reason };
        }
      }
      let lane = null;
      if (type.lanes) {
        for (const dir of type.lanes) {
          const cells = this.laneCells(type, x, y, d, dir);
          if (cells.every(([cx, cy, cd]) => !this.roomAt(cx, cy, cd) && !this.isBlocked(cx, cy, cd))) {
            lane = dir;
            break;
          }
        }
        if (!lane) return { ok: false, reason: laneReason(type.lanes) };
      }
      return { ok: true, lane, touch, stack };
    }

    candidates(typeId, d) {
      const type = D.TYPE[typeId];
      if (!type) return [];
      const L = D.LIMIT;
      const out = [];
      for (let y = L.minY; y <= L.maxY - type.h + 1; y++) {
        for (let x = L.minX; x <= L.maxX - type.w + 1; x++) {
          const c = this.check(typeId, x, y, d);
          if (c.ok) out.push({ x, y, d, lane: c.lane, touch: c.touch, stack: c.stack });
        }
      }
      return out;
    }

    frontierCells(typeId, d) {
      const type = D.TYPE[typeId];
      const set = new Map();
      for (const c of this.candidates(typeId, d)) {
        for (let j = 0; j < type.h; j++) for (let i = 0; i < type.w; i++) set.set(key(c.x + i, c.y + j, d), [c.x + i, c.y + j]);
      }
      return [...set.values()];
    }

    /* Adds a room. Blueprints (default) wait for builders; `instant` rooms are complete. */
    place(typeId, x, y, d, opts = {}) {
      const op = opts.op || SS.log.newOp('place');
      const c = this.check(typeId, x, y, d);
      if (!c.ok) {
        log.warn('place-rejected', { type: typeId, x, y, d, reason: c.reason }, op);
        return { ok: false, reason: c.reason };
      }
      const type = D.TYPE[typeId];
      const st = this.st;
      const room = {
        id: st.nextId++,
        type: typeId,
        x,
        y,
        d,
        w: type.w,
        h: type.h,
        dz: type.decks,
        lane: c.lane,
        seed: Math.floor(this.game.rand.next() * 0x7fffffff),
        status: opts.instant ? 'built' : 'blueprint',
        progress: opts.instant ? 1 : 0,
        hp: this.maxHp(typeId),
        breached: false,
        builtAt: opts.instant ? -100 : null,
        placedAt: this.game.state.time,
      };
      if (typeId === 'laser') {
        room.aim = Math.PI * 0.25;
        room.target = null;
        room.beam = null;
        room.filter = 'any';
      }
      if (typeId === 'turret') {
        room.aim = Math.PI * 0.75;
        room.cool = 0;
        room.kills = 0;
        room.firing = 0;
      }
      st.rooms.push(room);
      this.indexRoom(room);
      this.version += 1;
      log.info('room-placed', { id: room.id, type: typeId, x, y, d, lane: c.lane, status: room.status, source: opts.source || 'unknown' }, op);
      return { ok: true, room };
    }

    complete(room) {
      if (room.status === 'built') return;
      room.status = 'built';
      room.progress = 1;
      room.builtAt = this.game.state.time;
      room.hp = this.maxHp(room.type);
      this.version += 1;
      log.info('room-built', { id: room.id, type: room.type, d: room.d });
      this.game.emit({ type: 'sound', sound: 'build' });
      if (room.type === 'laser' && !this.game.state.flags.firstLaserOnline) {
        this.game.state.flags.firstLaserOnline = true;
        this.game.nebula.setProspect(true, 'first-laser');
        this.game.feed('Mining online. Prospecting follows nearby ore. Shift+B boosts output; the helm controls harvesting and defense.', 'good');
      }
    }

    setBreached(room, on) {
      if (room.breached === on) return;
      room.breached = on;
      this.version += 1;
      log.info(on ? 'room-breached' : 'room-sealed', { id: room.id, type: room.type, hp: Math.round(room.hp) });
    }

    /* Removes a room if that keeps every other room linked to the bridge. */
    canRemove(room) {
      if (room.type === 'bridge') return { ok: false, reason: 'the bridge cannot be removed' };
      const rest = this.st.rooms.filter((r) => r !== room);
      const bridge = rest.find((r) => r.type === 'bridge');
      if (!bridge) return { ok: false, reason: 'no bridge' };
      const seen = new Set([bridge.id]);
      const queue = [bridge];
      while (queue.length) {
        const r = queue.shift();
        for (const n of this.links(r)) {
          if (n === room || seen.has(n.id)) continue;
          seen.add(n.id);
          queue.push(n);
        }
      }
      if (seen.size !== rest.length) return { ok: false, reason: 'other rooms would be cut off from the ship' };
      return { ok: true };
    }

    remove(room, op) {
      const can = this.canRemove(room);
      if (!can.ok) return can;
      const idx = this.st.rooms.indexOf(room);
      if (idx < 0) return { ok: false, reason: 'unknown room' };
      this.st.rooms.splice(idx, 1);
      this.reindex();
      log.info('room-removed', { id: room.id, type: room.type }, op);
      return { ok: true };
    }

    /* Rooms linked to r: same-deck edge neighbors with an open or door link, and stacked lifts. */
    links(r) {
      const out = new Set();
      const add = (cx, cy) => {
        const n = this.roomAt(cx, cy, r.d);
        if (n && n !== r && n.d === r.d && Ship.linkTypes(r.type, n.type)) out.add(n);
      };
      for (let i = 0; i < r.w; i++) {
        add(r.x + i, r.y - 1);
        add(r.x + i, r.y + r.h);
      }
      for (let j = 0; j < r.h; j++) {
        add(r.x - 1, r.y + j);
        add(r.x + r.w, r.y + j);
      }
      if (r.type === 'lift') {
        const s = this.stackedLifts(r.x, r.y, r.d);
        if (s.below) out.add(s.below);
        if (s.above) out.add(s.above);
      }
      return [...out];
    }

    /* True when some cell of the room has nothing above it (moths can reach the roof). */
    roofExposed(r) {
      for (let j = 0; j < r.h; j++) for (let i = 0; i < r.w; i++) if (!this.roomAt(r.x + i, r.y + j, r.d + r.dz)) return true;
      return false;
    }

    maxHp(typeId) {
      const base = D.TYPE[typeId].hp;
      return Math.round(base * (this.game.mods ? this.game.mods.hull : 1));
    }

    built() {
      return this.st.rooms.filter((r) => r.status === 'built');
    }

    working() {
      return this.st.rooms.filter((r) => r.status === 'built' && !r.breached);
    }

    count(typeId, opts = {}) {
      let n = 0;
      for (const r of this.st.rooms) {
        if (r.type !== typeId) continue;
        if (opts.built && r.status !== 'built') continue;
        if (opts.working && (r.status !== 'built' || r.breached)) continue;
        n++;
      }
      return n;
    }

    mass() {
      let m = 0;
      for (const r of this.st.rooms) if (r.status === 'built') m += D.TYPE[r.type].mass;
      return m;
    }

    bounds() {
      const rooms = this.st.rooms;
      if (!rooms.length) return { minX: 0, minY: 0, maxX: 1, maxY: 0, maxD: 0 };
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      let maxD = 0;
      for (const r of rooms) {
        minX = Math.min(minX, r.x);
        minY = Math.min(minY, r.y);
        maxX = Math.max(maxX, r.x + r.w - 1);
        maxY = Math.max(maxY, r.y + r.h - 1);
        maxD = Math.max(maxD, r.d + r.dz - 1);
      }
      return { minX, minY, maxX, maxY, maxD };
    }

    topDeck() {
      return this.bounds().maxD;
    }

    /* Highest deck any room has its floor on (tall rooms' upper halves do not count). */
    floorTop() {
      let top = 0;
      for (const r of this.st.rooms) top = Math.max(top, r.d);
      return top;
    }
  }

  function laneReason(lanes) {
    const text = {
      back: '3 empty cells behind it (toward the upper left)',
      front: '3 empty cells in front of it (toward the lower right)',
      up: 'open sky above it',
    };
    return 'needs ' + (lanes.map((d) => text[d]).filter(Boolean).join(' or ') || 'open space');
  }

  Ship.key = key;
  SS.Ship = Ship;
})();
