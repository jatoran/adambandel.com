import { encodeSave, restoreSave } from './station-save.js';
import { RESOURCES, TEMPLATE, FACILITIES, RESEARCH, SITES, RECIPES } from './company-catalog.js';

export const COMPANY_SAVE_KEY = 'perihelion.company.save.v1';
const FREIGHT_FIELDS = ['boxes', 'serial', 'delivered', 'transfers', 'consumed', 'produced', 'reroutes'];
export function encodeCompany(sim) {
  return JSON.stringify({
    version: 1,
    savedAt: Date.now(),
    station: JSON.parse(encodeSave(sim)),
    company: sim.company.state,
    cargo: Object.fromEntries(FREIGHT_FIELDS.map((k) => [k, sim.companyFreight[k]])),
  });
}
function assert(value, message) {
  if (!value) throw new Error(`Invalid company save: ${message}`);
}
function validate(data, sim) {
  assert(data?.version === 1 && data.station && data.company && data.cargo, 'schema');
  const s = data.company,
    f = data.cargo;
  const finite = (v, depth = 0) => {
    assert(depth < 35, 'object depth');
    if (typeof v === 'number') assert(Number.isFinite(v), 'numeric value');
    if (v && typeof v === 'object')
      for (const [k, x] of Object.entries(v)) {
        assert(!['__proto__', 'constructor', 'prototype'].includes(k), 'property');
        finite(x, depth + 1);
      }
  };
  finite(data);
  for (const key of Object.keys(sim.company.state)) assert(Object.hasOwn(s, key), `missing ${key}`);
  for (const key of [
    'nextTick',
    'nextOffers',
    'nextMarket',
    'nextAccounts',
    'procurementBudget',
    'procurementSpent',
    'procurementCycle',
    'growthBudget',
    'completedOrders',
    'failedOrders',
    'manufactured',
    'serviced',
  ])
    assert(Number.isFinite(s[key]) && s[key] >= 0, key);
  assert(
    s.war &&
      Number.isInteger(s.war.phase) &&
      s.war.phase >= 0 &&
      s.war.phase <= 3 &&
      s.war.pressure >= 0 &&
      s.war.pressure <= 1 &&
      Number.isFinite(s.war.next),
    'war state'
  );
  assert(
    s.cash >= 0 &&
      s.cash < 1e12 &&
      s.earned >= 0 &&
      s.spent >= 0 &&
      Math.abs(80000 + s.earned - s.spent - s.cash) < 0.1,
    'cash ledger'
  );
  assert(Number.isInteger(s.serial) && s.serial >= 0 && s.reputation >= 0 && s.reputation <= 100, 'counters');
  for (const [key, max] of Object.entries({
    fleet: 160,
    jobs: 30,
    orders: 100,
    shipments: 2000,
    events: 80,
    ledger: 100,
    research: 10,
    batches: 6,
  }))
    assert(Array.isArray(s[key]) && s[key].length <= max, key);
  for (const key of ['fleet', 'jobs', 'orders', 'shipments'])
    assert(new Set(s[key].map((x) => x.id)).size === s[key].length, `${key} IDs`);
  for (const good of Object.keys(RECIPES))
    assert(typeof s.processing?.[good] === 'boolean', 'refinery policy');
  for (const b of s.batches)
    assert(RECIPES[b.good] && Number.isFinite(b.elapsed) && b.elapsed >= 0, 'refinery batch');
  for (const key of Object.keys(FACILITIES))
    assert(
      Number.isInteger(s.facilities?.[key]) && s.facilities[key] >= 1 && s.facilities[key] <= 3,
      'facility'
    );
  const recipe = (r) => {
    assert(r && typeof r === 'object' && !Array.isArray(r), 'manifest');
    for (const [g, q] of Object.entries(r))
      assert(RESOURCES[g] && Number.isFinite(q) && q >= 0 && q <= 10000, 'resource');
  };
  const statuses = [
    'idle',
    'route',
    'escort',
    'scouting',
    'deploying',
    'deployed',
    'servicing',
    'passenger',
    'port',
  ];
  for (const a of s.fleet) {
    assert(
      TEMPLATE[a.template] &&
        typeof a.name === 'string' &&
        statuses.includes(a.status) &&
        a.condition >= 0 &&
        a.condition <= 1,
      'fleet asset'
    );
    if (a.mission)
      assert(
        SITES.some((site) => site.id === a.mission.site),
        'mission site'
      );
    if (a.status === 'route')
      assert(
        a.mission &&
          ['waiting', 'outbound', 'loading', 'returning', 'docking'].includes(a.mission.phase) &&
          TEMPLATE[a.template].capacity,
        'hauling assignment'
      );
  }
  for (const j of s.jobs) {
    assert(
      ['repair', 'construction'].includes(j.kind) &&
        ['queued', 'delivering', 'working'].includes(j.status) &&
        j.duration > 0 &&
        j.elapsed >= 0,
      'job'
    );
    recipe(j.recipe);
    if (j.kind === 'construction') assert(TEMPLATE[j.template], 'build template');
    if (j.assetId)
      assert(
        s.fleet.some((a) => a.id === j.assetId && a.status === 'servicing'),
        'service asset'
      );
  }
  for (const o of s.orders) {
    assert(
      ['ship', 'material', 'repair'].includes(o.type) &&
        ['offered', 'accepted', 'success', 'failed'].includes(o.status) &&
        o.reward > 0 &&
        o.duration > 0 &&
        o.quantity >= 1,
      'order'
    );
    if (o.type === 'ship') assert(TEMPLATE[o.template], 'order template');
    if (o.type === 'material') assert(RESOURCES[o.good], 'order material');
    if (o.type === 'repair') recipe(o.recipe);
    if (o.status !== 'offered') assert(Number.isFinite(o.deadline), 'order deadline');
  }
  for (const sh of s.shipments) {
    assert(
      ['transit', 'waiting', 'docking', 'complete', 'departed'].includes(sh.status) &&
        Number.isFinite(sh.eta),
      'shipment'
    );
    recipe(sh.goods);
    if (sh.template) assert(TEMPLATE[sh.template], 'purchased template');
    if (sh.status === 'docking' || sh.status === 'complete')
      assert(
        data.station.state.ships.some((ship) => ship.companyShipment === sh.id),
        'docked shipment'
      );
  }
  assert(
    s.research.every((id) => RESEARCH.some((r) => r.id === id)) &&
      new Set(s.research).size === s.research.length,
    'research'
  );
  if (s.study) assert(RESEARCH.some((r) => r.id === s.study.id) && s.study.elapsed >= 0, 'active study');
  for (const g of Object.keys(RESOURCES)) {
    assert(s.market[g]?.stock >= 0 && s.market[g]?.price > 0, 'market');
    assert(s.policies[g]?.target >= 0 && s.policies[g]?.sellAbove >= 0, 'stock policy');
  }
  assert(
    s.galaxy &&
      Array.isArray(s.galaxy.sites) &&
      s.galaxy.sites.length === SITES.length &&
      new Set(s.galaxy.sites.map((site) => site.id)).size === SITES.length,
    'galaxy'
  );
  for (const site of s.galaxy.sites) {
    const def = SITES.find((x) => x.id === site.id);
    assert(
      def &&
        site.good === def.good &&
        site.reserve >= 0 &&
        site.reserve <= def.reserve &&
        typeof site.surveyed === 'boolean',
      'deposit'
    );
    if (site.survey)
      assert(
        s.fleet.some((a) => a.id === site.survey.assetId && a.status === 'scouting') &&
          site.survey.duration > 0,
        'survey'
      );
    const o = site.outpost;
    if (!o) continue;
    assert(
      ['deploying', 'active'].includes(o.status) &&
        Number.isInteger(o.level) &&
        o.level >= 1 &&
        o.level <= 3 &&
        o.stock >= 0 &&
        o.raw >= 0 &&
        o.condition >= 0 &&
        o.condition <= 1,
      'outpost'
    );
    assert(
      s.fleet.some((a) => a.id === o.rigId && ['deploying', 'deployed'].includes(a.status)),
      'deployed rig'
    );
    assert(
      Array.isArray(o.haulers) &&
        new Set(o.haulers).size === o.haulers.length &&
        o.haulers.every((id) =>
          s.fleet.some((a) => a.id === id && a.status === 'route' && a.mission.site === site.id)
        ),
      'route fleet'
    );
    if (o.escortId)
      assert(
        s.fleet.some((a) => a.id === o.escortId && a.status === 'escort'),
        'escort'
      );
  }
  assert(Array.isArray(f.boxes) && f.boxes.length < 5000, 'freight bounds');
  const network = sim.companyFreight;
  for (const key of FREIGHT_FIELDS) assert(Object.hasOwn(f, key), `missing freight ${key}`);
  for (const key of ['serial', 'delivered', 'transfers', 'reroutes'])
    assert(Number.isFinite(f[key]) && f[key] >= 0, 'freight counters');
  assert(f.produced && f.consumed, 'freight accounting');
  for (const b of f.boxes) {
    assert(
      network.nodes.has(b.node) &&
        network.nodes.has(b.target) &&
        RESOURCES[b.commodity] &&
        b.quantity >= 0 &&
        b.quantity <= 10 &&
        ['stored', 'queued', 'moving', 'lifting', 'consumed'].includes(b.state) &&
        Array.isArray(b.route),
      'container'
    );
    for (const hop of b.route)
      assert(
        network.edges.some(
          (e) =>
            e.id === hop.edge &&
            ((e.a === hop.from && e.b === hop.to) || (e.b === hop.from && e.a === hop.to))
        ),
        'freight route'
      );
    if (b.state === 'queued' || b.state === 'moving')
      assert(b.routeIndex >= 0 && b.routeIndex < b.route.length, 'freight position');
    if (b.state === 'moving')
      assert(network.edges.some((e) => e.id === b.edgeId) && Array.isArray(b.path), 'moving container');
  }
  for (const g of Object.keys(RESOURCES))
    assert(
      Math.abs(
        (f.produced[g] || 0) -
          (f.consumed[g] || 0) -
          f.boxes.reduce((n, b) => n + (b.commodity === g ? b.quantity : 0), 0)
      ) < 0.00001,
      'material ledger'
    );
}
export function restoreCompany(sim, json) {
  assert(typeof json === 'string' && json.length < 10000000, 'size');
  const data = JSON.parse(json);
  validate(data, sim);
  restoreSave(sim, JSON.stringify(data.station));
  sim.company.state = data.company;
  for (const key of FREIGHT_FIELDS) sim.companyFreight[key] = data.cargo[key];
  for (const e of sim.companyFreight.edges) {
    e.capacity = (e.type === 'belt' ? 4 : 7) + (data.company.facilities.logistics - 1) * 2;
    e.load = data.cargo.boxes.filter((b) => b.state === 'moving' && b.edgeId === e.id).length;
  }
  sim.log('company.save.restored', { simTime: sim.time });
  return data.savedAt;
}
export function loadCompany(sim, storage = globalThis.localStorage) {
  try {
    const json = storage.getItem(COMPANY_SAVE_KEY);
    return json ? { restored: restoreCompany(sim, json), error: null } : { restored: null, error: null };
  } catch (error) {
    sim.diagnostics?.log('warning', 'company-save', 'restore.failed', { message: error.message });
    return { restored: null, error: error.message };
  }
}
export function saveCompany(sim, storage = globalThis.localStorage) {
  try {
    storage.setItem(COMPANY_SAVE_KEY, encodeCompany(sim));
    return true;
  } catch (error) {
    sim.diagnostics?.log('warning', 'company-save', 'persist.failed', { message: error.message });
    return false;
  }
}
