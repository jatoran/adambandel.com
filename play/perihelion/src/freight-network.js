import { center, DOCKS } from './megaworld.js';
import { RESOURCES } from './company-catalog.js';
export const GOODS = {
  ...RESOURCES,
  ore: { name: 'Salvage metal', color: '#ac8c75' },
  alloy: { name: 'Structural alloy', color: '#c7bf91' },
  parts: { name: 'Machine parts', color: '#e8ad69' },
  fuel: { name: 'Deuterium', color: '#88bdda' },
  coolant: { name: 'Coolant', color: '#85d6c7' },
  food: { name: 'Provisions', color: '#a9ca84' },
  waste: { name: 'Reclaimables', color: '#a89fb5' },
};
const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export function compactPath(path) {
  return (
    path?.filter(
      (p, i, a) =>
        i === 0 ||
        i === a.length - 1 ||
        p.x - a[i - 1].x !== a[i + 1].x - p.x ||
        p.y - a[i - 1].y !== a[i + 1].y - p.y
    ) || []
  );
}
export function advance(entity, path, budget) {
  while (entity.waypoint < path.length && budget > 0) {
    const p = path[entity.waypoint],
      d = distance(entity, p);
    if (d <= budget) {
      entity.x = p.x;
      entity.y = p.y;
      budget -= d;
      entity.waypoint++;
    } else {
      entity.x += ((p.x - entity.x) / d) * budget;
      entity.y += ((p.y - entity.y) / d) * budget;
      budget = 0;
    }
  }
  return entity.waypoint >= path.length;
}
export class FreightNetwork {
  constructor(sim, { seedStock = true, serviceReserves = true } = {}) {
    this.sim = sim;
    this.serviceReserves = serviceReserves;
    this.nodes = new Map();
    this.edges = [];
    this.boxes = [];
    this.serial = 0;
    this.delivered = 0;
    this.transfers = 0;
    this.consumed = {};
    this.produced = {};
    this.reroutes = 0;
    this.maintenance = 0;
    for (const id of [
      'harbor',
      'freight',
      'foundry',
      'shipyard',
      'salvage',
      'reactor',
      'coolant',
      'hydro',
      'waste',
      'expansion',
      'hangar',
      'market',
    ])
      this.nodes.set(id, { id, ...sim.world.nearest(...Object.values(center(id))), edges: [] });
    for (const d of DOCKS) this.nodes.set(d.id, { id: d.id, ...d.entry, edges: [] });
    const links = [
      ['dock-0', 'harbor', 'crane'],
      ['dock-1', 'harbor', 'crane'],
      ['dock-2', 'harbor', 'crane'],
      ['harbor', 'freight', 'rail'],
      ['freight', 'foundry', 'rail'],
      ['foundry', 'shipyard', 'belt'],
      ['freight', 'salvage', 'belt'],
      ['salvage', 'foundry', 'rail'],
      ['freight', 'reactor', 'rail'],
      ['reactor', 'coolant', 'pipe'],
      ['freight', 'hydro', 'rail'],
      ['hydro', 'market', 'belt'],
      ['hydro', 'waste', 'belt'],
      ['waste', 'foundry', 'rail'],
      ['salvage', 'expansion', 'rail'],
      ['freight', 'hangar', 'rail'],
      ['hangar', 'expansion', 'rail'],
      ['freight', 'market', 'belt'],
      ['harbor', 'foundry', 'rail'],
    ];
    for (const [a, b, type] of links) {
      const path = compactPath(sim.world.path(this.nodes.get(a), this.nodes.get(b)));
      if (!path.length) throw new Error(`Disconnected freight route ${a}/${b}`);
      const length = path.reduce((sum, p, i) => sum + (i ? distance(path[i - 1], p) : 0), 0);
      const e = {
        id: `edge-${this.edges.length}`,
        a,
        b,
        type,
        path,
        length,
        capacity: type === 'belt' ? 4 : 7,
        load: 0,
        closedUntil: 0,
      };
      this.edges.push(e);
      this.nodes.get(a).edges.push(e);
      this.nodes.get(b).edges.push(e);
    }
    if (seedStock)
      for (const [node, stock] of Object.entries({
        harbor: { fuel: 40 },
        freight: { ore: 100, alloy: 100, parts: 90, fuel: 100, coolant: 100, food: 80 },
        foundry: { ore: 60, alloy: 30 },
        shipyard: { parts: 60, alloy: 60 },
        reactor: { fuel: 30, coolant: 30 },
        coolant: { coolant: 30 },
        hydro: { coolant: 30 },
        expansion: { alloy: 40, parts: 30 },
        hangar: { parts: 20 },
        waste: { waste: 30 },
        market: { food: 20 },
      }))
        for (const [commodity, quantity] of Object.entries(stock))
          this.create(node, commodity, quantity, 'station reserve');
  }
  create(node, commodity, quantity, source) {
    if (!this.nodes.has(node) || !GOODS[commodity] || !(quantity > 0))
      throw new Error('Invalid physical freight manifest');
    while (quantity > 0) {
      const amount = Math.min(10, quantity);
      quantity -= amount;
      const p = this.nodes.get(node);
      this.boxes.push({
        id: `cargo-${++this.serial}`,
        commodity,
        quantity: amount,
        source,
        node,
        target: node,
        state: 'stored',
        x: p.x,
        y: p.y,
        route: [],
        routeIndex: 0,
        waypoint: 0,
        edgeId: null,
        wait: 0,
        createdAt: this.sim.time,
      });
      this.produced[commodity] = (this.produced[commodity] || 0) + amount;
    }
    this.sim.log('cargo.created', { node, commodity, source });
  }
  amount(node, commodity) {
    return this.boxes.reduce(
      (n, b) => n + (b.state === 'stored' && b.node === node && b.commodity === commodity ? b.quantity : 0),
      0
    );
  }
  hasCapacity(node, commodity, quantity = 10) {
    const limit =
      node === 'freight'
        ? 260
        : node.startsWith('dock')
          ? 160
          : node === 'foundry' && commodity === 'alloy'
            ? 120
            : 100;
    return this.amount(node, commodity) + this.inbound(node, commodity) + quantity <= limit;
  }
  inbound(node, commodity) {
    return this.boxes.reduce(
      (n, b) => n + (b.state !== 'stored' && b.target === node && b.commodity === commodity ? b.quantity : 0),
      0
    );
  }
  consume(node, commodity, quantity, reason) {
    if (this.amount(node, commodity) < quantity) return false;
    let remaining = quantity;
    for (const b of this.boxes) {
      if (b.node !== node || b.commodity !== commodity || b.state !== 'stored') continue;
      const q = Math.min(b.quantity, remaining);
      b.quantity -= q;
      remaining -= q;
      if (!b.quantity) b.state = 'consumed';
      if (!remaining) break;
    }
    this.consumed[commodity] = (this.consumed[commodity] || 0) + quantity;
    this.sim.log('cargo.consumed', { node, commodity, quantity, reason });
    return true;
  }
  consumeRecipe(node, recipe, reason) {
    if (Object.entries(recipe).some(([k, v]) => this.amount(node, k) < v)) return false;
    for (const [k, v] of Object.entries(recipe)) this.consume(node, k, v, reason);
    return true;
  }
  route(start, goal) {
    const dist = new Map([[start, 0]]),
      prev = new Map(),
      open = new Set(this.nodes.keys());
    while (open.size) {
      let n = null,
        cost = Infinity;
      for (const id of open)
        if ((dist.get(id) ?? Infinity) < cost) {
          n = id;
          cost = dist.get(id);
        }
      if (!n) break;
      if (n === goal) {
        const result = [];
        while (n !== start) {
          const p = prev.get(n);
          result.unshift({ edge: p.edge.id, from: p.from, to: n });
          n = p.from;
        }
        return result;
      }
      open.delete(n);
      for (const e of this.nodes.get(n).edges) {
        if (e.closedUntil > this.sim.time) continue;
        const to = e.a === n ? e.b : e.a,
          candidate = cost + e.length / (e.type === 'rail' ? 230 : 120) + (e.load / e.capacity) * 18;
        if (candidate < (dist.get(to) ?? Infinity)) {
          dist.set(to, candidate);
          prev.set(to, { edge: e, from: n });
        }
      }
    }
    return null;
  }
  send(box, target) {
    if (box.state !== 'stored' || box.node === target) return false;
    const route = this.route(box.node, target);
    if (!route) return false;
    box.target = target;
    box.route = route;
    box.routeIndex = 0;
    box.state = 'queued';
    box.wait = 0;
    this.transfers++;
    return true;
  }
  request(node, commodity, desired) {
    let needed = desired - this.amount(node, commodity) - this.inbound(node, commodity);
    if (needed <= 0) return;
    const stock = this.boxes
      .filter(
        (b) =>
          b.state === 'stored' &&
          !b.exportFor &&
          b.commodity === commodity &&
          b.node !== node &&
          (['freight', 'salvage', 'foundry', 'hydro', 'waste', 'hangar'].includes(b.node) ||
            b.node.startsWith('dock'))
      )
      .sort((a, b) => a.createdAt - b.createdAt);
    for (const b of stock) {
      const reserve = !this.serviceReserves
        ? 0
        : b.node === 'foundry' && (commodity === 'ore' || commodity === 'alloy')
          ? 24
          : b.node === 'hydro' && commodity === 'coolant'
            ? 12
            : 0;
      if (this.amount(b.node, commodity) - b.quantity < reserve) continue;
      if (this.send(b, node)) needed -= b.quantity;
      if (needed <= 0) break;
    }
  }
  balance() {
    for (const [node, wants] of Object.entries({
      harbor: { fuel: 30 },
      foundry: { ore: 50, alloy: 40 },
      shipyard: { parts: 45, alloy: 35 },
      reactor: { fuel: 24, coolant: 20 },
      coolant: { coolant: 20 },
      hydro: { coolant: 20 },
      expansion: { alloy: 38, parts: 30 },
      hangar: { parts: 15 },
      market: { food: 20 },
      waste: { waste: 20 },
    }))
      for (const [commodity, q] of Object.entries(wants)) this.request(node, commodity, q);
    // Customs pallets travel through the warehouse before assignment to a consumer.
    for (const b of this.boxes)
      if (
        b.state === 'stored' &&
        b.node.startsWith('dock') &&
        !b.exportFor &&
        this.hasCapacity('freight', b.commodity, b.quantity)
      )
        this.send(b, 'freight');
    this.boxes = this.boxes.filter((b) => b.state !== 'consumed');
  }
  update(dt) {
    for (const b of this.boxes) {
      if (b.state === 'queued') {
        b.wait += dt;
        let hop = b.route[b.routeIndex],
          e = this.edges.find((e) => e.id === hop.edge);
        if ((e.closedUntil > this.sim.time || b.wait > 18) && b.wait > 3) {
          const alternate = this.route(b.node, b.target);
          if (alternate && alternate[0]?.edge !== hop.edge) {
            b.route = alternate;
            b.routeIndex = 0;
            hop = alternate[0];
            e = this.edges.find((e) => e.id === hop.edge);
            b.wait = 0;
            this.reroutes++;
            this.sim.log('cargo.reroute', { entityId: b.id, edge: e.id });
          }
        }
        if (e.closedUntil > this.sim.time || e.load >= e.capacity) continue;
        // Stagger admission to preserve spacing on each physical freight link.
        if (
          this.boxes.some((o) => o !== b && o.edgeId === e.id && o.state === 'moving' && distance(o, b) < 48)
        )
          continue;
        b.path = hop.from === e.a ? e.path : [...e.path].reverse();
        b.waypoint = 0;
        b.edgeId = e.id;
        b.state = 'moving';
        e.load++;
      } else if (b.state === 'moving') {
        const e = this.edges.find((e) => e.id === b.edgeId);
        const speed = (e.type === 'rail' ? 230 : e.type === 'pipe' ? 170 : 120) * this.sim.grid.efficiency;
        if (advance(b, b.path, speed * dt)) {
          e.load--;
          b.node = b.route[b.routeIndex].to;
          b.edgeId = null;
          b.path = null;
          b.routeIndex++;
          b.wait = 0;
          if (b.routeIndex === b.route.length) {
            b.state = 'lifting';
            b.wait = 2.5;
          } else b.state = 'queued';
        }
      } else if (b.state === 'lifting') {
        b.wait -= dt;
        if (b.wait <= 0) {
          b.state = 'stored';
          this.delivered++;
          this.sim.log('cargo.delivered', {
            entityId: b.id,
            node: b.node,
            commodity: b.commodity,
            source: b.source,
          });
        }
      }
    }
  }
  snapshot() {
    return {
      delivered: this.delivered,
      reroutes: this.reroutes,
      transfers: this.transfers,
      containers: this.boxes.length,
      inTransit: this.boxes.filter((b) => !['stored', 'consumed'].includes(b.state)).length,
      queued: this.boxes.filter((b) => b.state === 'queued').length,
      produced: { ...this.produced },
      consumed: { ...this.consumed },
      inventory: Object.fromEntries(
        [...this.nodes.keys()].map((id) => [
          id,
          Object.fromEntries(Object.keys(GOODS).map((g) => [g, this.amount(id, g)])),
        ])
      ),
    };
  }
}
