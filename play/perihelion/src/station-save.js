import { EXPANSIONS } from './megaworld.js';
const KEY = 'perihelion.industrial.save.v2';
const FIELDS = [
  'seed',
  'rngState',
  'time',
  'serial',
  'messages',
  'history',
  'incidents',
  'responders',
  'npcs',
  'ships',
  'arrivals',
  'departures',
  'nextArrival',
  'nextIncident',
  'nextBalance',
  'nextSpeech',
  'nextDemand',
  'grid',
  'metrics',
  'player',
  'foundry',
  'yards',
  'salvage',
  'construction',
  'traffic',
];
export function encodeSave(sim) {
  return JSON.stringify({
    version: 2,
    savedAt: Date.now(),
    state: Object.fromEntries(FIELDS.map((k) => [k, sim[k]])),
    modules: sim.world.activeModules,
    maintenance: {
      machines: sim.maintenance.machines,
      nextDispatch: sim.maintenance.nextDispatch,
      completed: sim.maintenance.completed,
    },
    freight: {
      boxes: sim.freight.boxes,
      serial: sim.freight.serial,
      delivered: sim.freight.delivered,
      transfers: sim.freight.transfers,
      consumed: sim.freight.consumed,
      produced: sim.freight.produced,
      reroutes: sim.freight.reroutes,
      edges: sim.freight.edges.map((e) => ({ id: e.id, load: e.load, closedUntil: e.closedUntil })),
    },
  });
}
export function restoreSave(sim, json) {
  if (typeof json !== 'string' || json.length > 6000000)
    throw new Error('Station save exceeds its size limit');
  const data = JSON.parse(json),
    s = data.state,
    f = data.freight;
  if (
    !data.maintenance ||
    !Array.isArray(data.maintenance.machines) ||
    data.version !== 2 ||
    !s ||
    !f ||
    !Array.isArray(data.modules) ||
    data.modules.some(
      (i) => !Number.isInteger(i) || i < 0 || i >= (sim.world.expansions || EXPANSIONS).length
    ) ||
    !Array.isArray(s.npcs) ||
    s.npcs.length > 600 ||
    !Array.isArray(s.ships) ||
    s.ships.length > 3 ||
    !Array.isArray(f.boxes) ||
    f.boxes.length > 5000 ||
    !Array.isArray(f.edges) ||
    f.edges.length !== sim.freight.edges.length ||
    !Number.isFinite(s.time) ||
    s.time < 0 ||
    !s.player ||
    !s.grid ||
    !s.metrics ||
    !s.construction ||
    !s.salvage
  )
    throw new Error('Invalid station save schema');
  const finite = (v, depth = 0) => {
    if (depth > 30) throw new Error('Invalid station save depth');
    if (typeof v === 'number' && !Number.isFinite(v)) throw new Error('Invalid numeric state');
    if (v && typeof v === 'object') for (const value of Object.values(v)) finite(value, depth + 1);
  };
  finite(data);
  for (const key of FIELDS) if (!(key in s)) throw new Error(`Missing saved state ${key}`);
  if (
    !Array.isArray(s.grid.reactors) ||
    s.grid.reactors.length !== 3 ||
    s.grid.reactors.some((r) => typeof r !== 'boolean') ||
    !Array.isArray(s.yards) ||
    s.yards.length !== 2 ||
    !Array.isArray(s.traffic) ||
    s.traffic.length !== 24 ||
    !Array.isArray(s.incidents) ||
    !Array.isArray(s.responders) ||
    !Array.isArray(s.messages) ||
    s.messages.length > 240 ||
    !Array.isArray(s.history) ||
    s.history.length > 120 ||
    !Array.isArray(s.player.path) ||
    !['walk', 'eva', 'skiff'].includes(s.player.mode) ||
    new Set(data.modules).size !== data.modules.length
  )
    throw new Error('Invalid saved system state');
  for (const n of s.npcs)
    if (!Array.isArray(n.path) || typeof n.id !== 'string' || !Number.isFinite(n.x) || !Number.isFinite(n.y))
      throw new Error('Invalid saved crew member');
  for (const m of data.maintenance.machines)
    if (
      typeof m.id !== 'string' ||
      !sim.freight.nodes.has(m.sector) ||
      m.condition < 0 ||
      m.condition > 1 ||
      !Number.isFinite(m.progress)
    )
      throw new Error('Invalid saved machine');
  for (const k of ['serial', 'completed', 'nextDispatch']) {
    const value = k === 'serial' ? f[k] : data.maintenance[k];
    if (!Number.isFinite(value) || value < 0) throw new Error('Invalid saved counter');
  }
  if (s.player.x < 0 || s.player.x > 12288 || s.player.y < 0 || s.player.y > 8960)
    throw new Error('Player outside saved region');
  for (const b of f.boxes) {
    if (
      !sim.freight.nodes.has(b.node) ||
      !sim.freight.nodes.has(b.target) ||
      b.quantity < 0 ||
      !['ore', 'alloy', 'parts', 'fuel', 'coolant', 'food', 'waste'].includes(b.commodity) ||
      !['stored', 'queued', 'moving', 'lifting', 'consumed'].includes(b.state) ||
      !Array.isArray(b.route)
    )
      throw new Error('Invalid saved freight');
    for (const hop of b.route)
      if (
        !sim.freight.edges.some((e) => e.id === hop.edge) ||
        !sim.freight.nodes.has(hop.from) ||
        !sim.freight.nodes.has(hop.to)
      )
        throw new Error('Invalid saved freight route');
    if (b.state === 'moving' && (!Array.isArray(b.path) || !sim.freight.edges.some((e) => e.id === b.edgeId)))
      throw new Error('Invalid moving freight');
  }
  for (const good of ['ore', 'alloy', 'parts', 'fuel', 'coolant', 'food', 'waste']) {
    const produced = f.produced?.[good] || 0,
      consumed = f.consumed?.[good] || 0,
      physical = f.boxes.reduce((n, b) => n + (b.commodity === good ? b.quantity : 0), 0);
    if (produced < 0 || consumed < 0 || produced - consumed !== physical)
      throw new Error('Saved material ledger does not reconcile');
  }
  const docks = new Set();
  for (const ship of s.ships) {
    if (
      docks.has(ship.dockId) ||
      !sim.freight.nodes.has(ship.dockId) ||
      !Number.isInteger(ship.stage) ||
      ship.stage < 0 ||
      ship.stage > 7
    )
      throw new Error('Invalid saved berth assignment');
    docks.add(ship.dockId);
  }
  // Validate before applying. Restore derived geometry from commissioned module IDs.
  for (const key of ['machines', 'nextDispatch', 'completed']) sim.maintenance[key] = data.maintenance[key];
  for (const i of data.modules) sim.world.commission(i);
  for (const i of s.incidents)
    if (i.kind === 'leak' && i.state !== 'resolved') sim.world.closeBulkhead(i.id, 2080, 3200, 32, 80);
  for (const key of FIELDS) sim[key] = s[key];
  for (const key of ['boxes', 'serial', 'delivered', 'transfers', 'consumed', 'produced', 'reroutes'])
    sim.freight[key] = f[key];
  for (const e of sim.freight.edges) {
    const saved = f.edges.find((x) => x.id === e.id);
    e.closedUntil = saved?.closedUntil || 0;
    e.load = f.boxes.filter((b) => b.state === 'moving' && b.edgeId === e.id).length;
  }
  sim.log('save.restored', { savedAt: data.savedAt, simTime: sim.time });
  return data.savedAt;
}
export function loadStation(sim, storage = globalThis.localStorage) {
  try {
    const json = storage.getItem(KEY);
    if (!json) return null;
    return restoreSave(sim, json);
  } catch (error) {
    sim.diagnostics?.log('warning', 'save', 'restore.failed', { message: error.message });
    return null;
  }
}
export function saveStation(sim, storage = globalThis.localStorage) {
  try {
    storage.setItem(KEY, encodeSave(sim));
    sim.log('save.persisted', { simTime: sim.time });
    return true;
  } catch (error) {
    sim.diagnostics?.log('warning', 'save', 'persist.failed', { message: error.message });
    return false;
  }
}
