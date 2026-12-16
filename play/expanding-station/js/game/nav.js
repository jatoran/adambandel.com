/*
 * Crew navigation graph over built rooms.
 *
 * Nodes are walk tiles (SUB x SUB per cell) on a room's floor deck; tiles under non-flat props are
 * excluded. Edges join 4-neighbors inside a room and cross room boundaries only where the rooms
 * are linked (Ship.linkTypes): anywhere along an 'open' edge between rooms of the same type, and
 * through the doorway tiles (the middle two tiles of each cell edge) of a 'door' onto a corridor
 * or lift. Stacked lifts join decks. Breached rooms stay walkable but cost more, so crew avoid
 * them unless their task is inside.
 */
(function () {
  'use strict';

  const SS = window.SS;
  const D = SS.Defs;
  const SUB = D.SUB;
  const log = SS.log.child('nav');

  const nodeKey = (d, tx, ty) => ((d * 256 + (tx + 128)) * 256 + (ty + 128));
  const LIFT_COST = 5;
  const BREACH_COST = 8;

  class MinHeap {
    constructor() {
      this.k = [];
      this.p = [];
    }

    push(key, pri) {
      const k = this.k;
      const p = this.p;
      let i = k.length;
      k.push(key);
      p.push(pri);
      while (i > 0) {
        const parent = (i - 1) >> 1;
        if (p[parent] <= pri) break;
        k[i] = k[parent];
        p[i] = p[parent];
        i = parent;
      }
      k[i] = key;
      p[i] = pri;
    }

    pop() {
      const k = this.k;
      const p = this.p;
      const top = k[0];
      const lastK = k.pop();
      const lastP = p.pop();
      if (k.length) {
        let i = 0;
        const n = k.length;
        for (;;) {
          let c = 2 * i + 1;
          if (c >= n) break;
          if (c + 1 < n && p[c + 1] < p[c]) c++;
          if (p[c] >= lastP) break;
          k[i] = k[c];
          p[i] = p[c];
          i = c;
        }
        k[i] = lastK;
        p[i] = lastP;
      }
      return top;
    }

    get size() {
      return this.k.length;
    }
  }

  class Nav {
    constructor(ship) {
      this.ship = ship;
      this.version = -1;
      this.nodes = new Map();
      this.reachable = new Set();
    }

    sync() {
      if (this.version === this.ship.version) return false;
      this.rebuild();
      this.version = this.ship.version;
      return true;
    }

    rebuild() {
      const t0 = performance.now();
      const nodes = new Map();
      const ship = this.ship;
      for (const room of ship.rooms) {
        if (room.status !== 'built') continue;
        const type = D.TYPE[room.type];
        for (let tx = 0; tx < room.w * SUB; tx++) {
          for (let ty = 0; ty < room.h * SUB; ty++) {
            if (type.blocked.has(tx * 64 + ty)) continue;
            const ax = room.x * SUB + tx;
            const ay = room.y * SUB + ty;
            const k = nodeKey(room.d, ax, ay);
            nodes.set(k, { key: k, d: room.d, tx: ax, ty: ay, room, gx: (ax + 0.5) / SUB, gy: (ay + 0.5) / SUB, adj: [], cost: [] });
          }
        }
      }
      for (const n of nodes.values()) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const m = nodes.get(nodeKey(n.d, n.tx + dx, n.ty + dy));
          if (!m || !passable(n, m)) continue;
          n.adj.push(m.key);
          n.cost.push(1);
        }
      }
      // Lifts: tile (1,1) of a lift room joins the same tile of a lift directly above.
      for (const room of ship.rooms) {
        if (room.type !== 'lift' || room.status !== 'built') continue;
        const up = ship.roomAt(room.x, room.y, room.d + 1);
        if (!up || up.type !== 'lift' || up.status !== 'built') continue;
        const a = nodes.get(nodeKey(room.d, room.x * SUB + 1, room.y * SUB + 1));
        const b = nodes.get(nodeKey(up.d, up.x * SUB + 1, up.y * SUB + 1));
        if (!a || !b) continue;
        a.adj.push(b.key);
        a.cost.push(LIFT_COST);
        b.adj.push(a.key);
        b.cost.push(LIFT_COST);
        a.lift = b.key;
        b.lift = a.key;
      }
      this.nodes = nodes;
      this.computeReachable();
      log.debug('nav-rebuilt', { nodes: nodes.size, reachable: this.reachable.size, ms: Math.round((performance.now() - t0) * 10) / 10 });
    }

    /* Rooms reachable on foot from the bridge. */
    computeReachable() {
      const bridge = this.ship.rooms.find((r) => r.type === 'bridge');
      this.reachable = new Set();
      if (!bridge) return;
      const start = this.roomTiles(bridge)[0];
      if (start === undefined) return;
      const seen = new Set([start]);
      const queue = [start];
      while (queue.length) {
        const n = this.nodes.get(queue.pop());
        this.reachable.add(n.room.id);
        for (const k of n.adj) {
          if (seen.has(k)) continue;
          seen.add(k);
          queue.push(k);
        }
      }
      this.reachableNodes = seen;
    }

    isReachable(room) {
      return this.reachable.has(room.id);
    }

    node(k) {
      return this.nodes.get(k);
    }

    roomTiles(room) {
      const out = [];
      for (let tx = 0; tx < room.w * SUB; tx++) {
        for (let ty = 0; ty < room.h * SUB; ty++) {
          const k = nodeKey(room.d, room.x * SUB + tx, room.y * SUB + ty);
          if (this.nodes.has(k)) out.push(k);
        }
      }
      return out;
    }

    slotTile(room, slot) {
      const k = nodeKey(room.d, room.x * SUB + slot.tx, room.y * SUB + slot.ty);
      return this.nodes.has(k) ? k : null;
    }

    /*
     * Tiles from which builders can work on a blueprint: walkable tiles of built neighbors
     * adjacent to a shared edge, or directly below / above its footprint.
     */
    workTiles(bp) {
      const out = new Set();
      for (let dd = bp.d; dd < bp.d + bp.dz; dd++) {
        for (let i = 0; i < bp.w * SUB; i++) {
          for (const ty of [bp.y * SUB - 1, (bp.y + bp.h) * SUB]) {
            const k = nodeKey(dd, bp.x * SUB + i, ty);
            if (this.nodes.has(k)) out.add(k);
          }
        }
        for (let j = 0; j < bp.h * SUB; j++) {
          for (const tx of [bp.x * SUB - 1, (bp.x + bp.w) * SUB]) {
            const k = nodeKey(dd, tx, bp.y * SUB + j);
            if (this.nodes.has(k)) out.add(k);
          }
        }
      }
      for (const dd of [bp.d - 1, bp.d + bp.dz]) {
        for (let i = 0; i < bp.w * SUB; i++) {
          for (let j = 0; j < bp.h * SUB; j++) {
            const k = nodeKey(dd, bp.x * SUB + i, bp.y * SUB + j);
            const n = this.nodes.get(k);
            if (n && n.room.d === dd) out.add(k);
          }
        }
      }
      return [...out];
    }

    /* A* from one tile to the nearest of several goal tiles. Returns the key path excluding start, or null. */
    path(from, goals, opts = {}) {
      if (!this.nodes.has(from)) return null;
      const goalSet = new Set(goals.filter((g) => this.nodes.has(g)));
      if (!goalSet.size) return null;
      if (goalSet.has(from)) return [];
      const goalNodes = [...goalSet].map((g) => this.nodes.get(g));
      const h = (n) => {
        let best = Infinity;
        for (const g of goalNodes) {
          const v = Math.abs(n.tx - g.tx) + Math.abs(n.ty - g.ty) + Math.abs(n.d - g.d) * LIFT_COST;
          if (v < best) best = v;
        }
        return best;
      };
      const avoid = opts.avoidRoom === undefined ? null : opts.avoidRoom;
      const g = new Map([[from, 0]]);
      const prev = new Map();
      const open = new MinHeap();
      open.push(from, h(this.nodes.get(from)));
      const closed = new Set();
      let found = null;
      let guard = 0;
      while (open.size && guard++ < 20000) {
        const k = open.pop();
        if (closed.has(k)) continue;
        if (goalSet.has(k)) {
          found = k;
          break;
        }
        closed.add(k);
        const n = this.nodes.get(k);
        const gk = g.get(k);
        for (let i = 0; i < n.adj.length; i++) {
          const mk = n.adj[i];
          if (closed.has(mk)) continue;
          const m = this.nodes.get(mk);
          let c = n.cost[i];
          if (m.room.breached && m.room.id !== avoid) c *= BREACH_COST;
          const ng = gk + c;
          if (ng < (g.has(mk) ? g.get(mk) : Infinity)) {
            g.set(mk, ng);
            prev.set(mk, k);
            open.push(mk, ng + h(m));
          }
        }
      }
      if (found === null) return null;
      const out = [];
      let k = found;
      while (k !== from) {
        out.push(k);
        k = prev.get(k);
      }
      out.reverse();
      return out;
    }

    /* Nearest walkable tile to a grid position on a deck (used to re-home crew after changes). */
    nearest(gx, gy, d) {
      let best = null;
      let bestD = Infinity;
      for (const n of this.nodes.values()) {
        const v = Math.abs(n.gx - gx) + Math.abs(n.gy - gy) + Math.abs(n.d - d) * 3;
        if (v < bestD) {
          bestD = v;
          best = n;
        }
      }
      return best;
    }
  }

  /* Movement between adjacent tiles: free inside a room; across linked rooms along open edges or through doorways. */
  function passable(a, b) {
    if (a.room === b.room) return true;
    const link = SS.Ship.linkTypes(a.room.type, b.room.type);
    if (!link) return false;
    if (link === 'open') return true;
    const along = a.tx !== b.tx ? ((a.ty % SUB) + SUB) % SUB : ((a.tx % SUB) + SUB) % SUB;
    return along === 1 || along === 2;
  }

  Nav.nodeKey = nodeKey;
  SS.Nav = Nav;
})();
