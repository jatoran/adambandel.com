import { compactPath } from './freight-network.js';
export class Maintenance {
  constructor(sim) {
    this.sim = sim;
    this.nextDispatch = 2;
    this.completed = 0;
    this.serial = 0;
    this.machines = sim.world.props
      .filter(
        (p) =>
          ['fabricator', 'pump', 'capacitor', 'exchanger', 'core', 'growbed', 'tank'].includes(p.type) &&
          sim.freight.nodes.has(p.sector)
      )
      .map((p, i) => ({
        id: p.id,
        sector: p.sector,
        type: p.type,
        x: p.x + p.w / 2,
        y: p.y + p.h + 14,
        condition: i % 13 === 0 ? 0.38 : 0.66 + (i % 7) * 0.04,
        wear: 0.00011 + (i % 5) * 0.000025,
        workerId: null,
        progress: 0,
      }));
  }
  update(dt) {
    const s = this.sim;
    for (const m of this.machines) {
      m.condition = Math.max(0.15, m.condition - dt * m.wear * (s.grid.heat > 75 ? 2 : 1));
      if (!m.workerId) continue;
      const n = s.npcs.find((n) => n.id === m.workerId);
      if (!n) {
        m.workerId = null;
        continue;
      }
      if (n.path.length) continue;
      if (n.maintenanceStage === 'pickup') {
        if (s.freight.consume(m.sector, 'parts', 1, 'maintenance kit')) {
          n.carrying = 'parts';
          n.maintenanceStage = 'repair';
          n.path = compactPath(s.world.path(n, m));
          n.waypoint = 0;
          n.action = `Delivering a spare to ${m.type}`;
        } else {
          s.freight.request(m.sector, 'parts', 10);
          n.action = 'Waiting for a physical maintenance kit';
        }
      } else if (n.maintenanceStage === 'repair') {
        n.phase = 'working';
        n.action = `Servicing ${m.type} / ${Math.round(m.progress * 100)}%`;
        m.progress += dt / 15;
        if (m.progress >= 1 || m.condition >= 0.99) {
          m.condition = 1;
          m.progress = 0;
          m.workerId = null;
          n.carrying = null;
          n.task = null;
          n.maintenanceStage = null;
          n.timer = 6;
          this.completed++;
          s.log('maintenance.complete', { entityId: m.id, workerId: n.id });
        }
      }
    }
    if (s.time < this.nextDispatch) return;
    this.nextDispatch = s.time + 4;
    for (const m of this.machines
      .filter((m) => m.condition < 0.5 && !m.workerId)
      .sort((a, b) => a.condition - b.condition)) {
      if (this.machines.filter((x) => x.workerId && x.sector === m.sector).length >= 2) continue;
      const n = s.npcs
        .filter((n) => !n.task && !n.shipId && n.home === m.sector && !n.onBreak)
        .sort((a, b) => Math.hypot(a.x - m.x, a.y - m.y) - Math.hypot(b.x - m.x, b.y - m.y))[0];
      if (!n) continue;
      m.workerId = n.id;
      n.task = `maintenance-${m.id}`;
      n.maintenanceStage = 'pickup';
      n.action = `Collecting a kit for ${m.type}`;
      n.path = compactPath(s.world.path(n, s.freight.nodes.get(m.sector)));
      n.waypoint = 0;
      s.freight.request(m.sector, 'parts', 10);
      s.log('maintenance.dispatched', { entityId: m.id, workerId: n.id, condition: m.condition });
    }
  }
  health() {
    return this.machines.reduce((n, m) => n + m.condition, 0) / this.machines.length;
  }
  snapshot() {
    return {
      completed: this.completed,
      health: this.health(),
      pending: this.machines.filter((m) => m.condition < 0.5).length,
      active: this.machines
        .filter((m) => m.workerId)
        .map((m) => ({
          id: m.id,
          sector: m.sector,
          type: m.type,
          condition: m.condition,
          worker: m.workerId,
          progress: m.progress,
          x: m.x,
          y: m.y,
        })),
    };
  }
}
