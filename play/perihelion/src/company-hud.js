import { SECTORS, DRYDOCKS } from './megaworld.js';
import { TEMPLATE } from './company-catalog.js';

export const DEPARTMENTS = ['orders', 'production', 'fleet', 'supply', 'research', 'company'];
export class CompanyHUD {
  constructor() {
    this.view = 'station';
    this.panel = 'overview';
    this.site = 'cinder';
    this.assignment = null;
    this.scroll = new Map();
    this.expanded = new Set();
    this.forms = new Map();
    this.sections = {
      orders: 'offers',
      production: 'templates',
      fleet: 'all',
      supply: 'stock',
      research: 'projects',
      company: 'facilities',
    };
  }
  open(panel) {
    if (panel !== 'overview' && !DEPARTMENTS.includes(panel)) return false;
    this.panel = panel;
    return true;
  }
  switchView(view) {
    if (!['station', 'galaxy'].includes(view)) return false;
    if (view === 'station') this.cancelAssignment();
    this.view = view;
    return true;
  }
  beginAssignment(asset) {
    const template = asset && TEMPLATE[asset.template];
    if (
      !template ||
      asset.status !== 'idle' ||
      asset.condition < 0.6 ||
      !(
        template.environments ||
        template.capacity ||
        ['scout', 'refinery', 'escort'].includes(asset.template)
      )
    )
      return false;
    this.assignment = asset.id;
    this.view = 'galaxy';
    this.panel = 'fleet';
    return true;
  }
  cancelAssignment() {
    this.assignment = null;
  }
  selectSite(id) {
    this.site = id;
  }
  get content() {
    return this.panel === 'overview' ? this.view : this.panel;
  }
  get key() {
    return this.panel === 'overview' ? `${this.view}/${this.site}` : this.panel;
  }
  snapshot() {
    return { view: this.view, panel: this.panel, site: this.site, assignment: this.assignment };
  }
}

const facilities = [
  ['shipyard', 'Atlas shipyard', 'production', 'SHIPYARD'],
  ['foundry', 'Vulcan processing', 'supply', 'PROCESSING'],
  ['freight', 'Undertow stores', 'supply', 'SUPPLY'],
  ['science', 'Research laboratories', 'research', 'RESEARCH'],
  ['hangar', 'Kepler fleet office', 'fleet', 'FLEET'],
  ['control', 'Commercial dispatch', 'orders', 'ORDERS'],
  ['expansion', 'Expansion authority', 'company', 'COMPANY'],
];
export const COMPANY_FACILITIES = [
  ...DRYDOCKS.map((d) => ({
    id: d.id,
    label: `${d.name} bay`,
    panel: 'production',
    badge: 'SHIPYARD',
    x: d.x - 50,
    y: d.y - 255,
    w: 740,
    h: 510,
    priority: 2,
  })),
  ...facilities.map(([id, label, panel, badge]) => ({
    ...SECTORS.find((s) => s.id === id),
    id,
    label,
    panel,
    badge,
    priority: 1,
  })),
];
export function facilityAt(x, y) {
  return COMPANY_FACILITIES.find((f) => x >= f.x && x <= f.x + f.w && y >= f.y && y <= f.y + f.h) || null;
}

export function assignmentFor(asset, site) {
  if (!asset || asset.status !== 'idle' || asset.condition < 0.6 || !site) return null;
  const t = TEMPLATE[asset.template],
    o = site.outpost;
  if (asset.template === 'scout')
    return !site.surveyed && !site.survey
      ? { action: 'scout', label: 'Dispatch scout', cost: '3 deuterium' }
      : null;
  if (!site.surveyed) return null;
  if (t.environments)
    return !o &&
      t.environments.includes(site.kind) &&
      (!site.rig || asset.template === site.rig || asset.template === 'stellar')
      ? { action: 'deploy', label: 'Deploy rig', cost: `${site.lease.toLocaleString()} cr lease` }
      : null;
  if (t.capacity)
    return o?.status === 'active'
      ? { action: 'route', label: 'Connect hauler', cost: `${t.capacity} units / trip` }
      : null;
  if (asset.template === 'refinery')
    return o && site.good === 'ore' && !o.refinery
      ? { action: 'refinery', label: 'Deploy refinery', cost: '10 ore → 8 alloy' }
      : null;
  if (asset.template === 'escort')
    return o && !o.escortId
      ? { action: 'escort', label: 'Assign escort', cost: '75% less disruption risk' }
      : null;
  return null;
}

export function dispatchAsset(company, assetId, siteId) {
  const asset = company.state.fleet.find((a) => a.id === assetId);
  const command = assignmentFor(asset, company.galaxy.site(siteId));
  const method = {
    scout: 'scout',
    deploy: 'deploy',
    route: 'assignRoute',
    refinery: 'installRefinery',
    escort: 'assignEscort',
  }[command?.action];
  return method
    ? company.galaxy[method](siteId, assetId)
    : { ok: false, message: 'This vessel cannot operate at that site. Click a highlighted destination.' };
}
