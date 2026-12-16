import { VERSION, SECTORS, TECHNOLOGIES, PEOPLE, GRID, PLOT, SITES } from './catalog.js';

export const clamp = (n, min = 0, max = 1) => Math.max(min, Math.min(max, n));
export const own = (object, key) => Object.hasOwn(object, key);
export function uid(s, prefix) { return `${prefix}-${s.nextId++}`; }
export function random(s) { s.seed = (Math.imul(s.seed, 1664525) + 1013904223) >>> 0; return s.seed / 4294967296; }
export function notify(s, title, body, kind = 'info') {
  s.journal.unshift({ id: uid(s, 'event'), day: Math.floor(s.day), title, body, kind });
  s.journal.length = Math.min(160, s.journal.length);
}
export function createGame(seed = 19902026) {
  const s = {
    version: VERSION, seed, nextId: 1, day: 0, cash: 0, debt: 0, prestige: 0,
    founder: { focus: 'enterprise' }, studio: { rooms: [], crew: [], automate: false, sector: 'software' },
    project: null, ventures: [], campuses: [], blueprints: [],
    science: { active: null, completed: [], progress: Object.fromEntries(TECHNOLOGIES.map(t => [t.id, 0])), decisions: {}, automate: false },
    world: { divergence: 0, influence: 0, era: 1990, indices: Object.fromEntries(Object.keys(SECTORS).map(id => [id, 100])), holdings: {}, rivals: 1 },
    objective: 'civilization', achieved: [], milestones: [], journal: [], history: [],
    stats: { earned: 0, spent: 0, contracts: 0, graduates: 0, migrated: 0, automated: 0 },
  };
  notify(s, 'January 1990. Nothing in your account.', 'You carry an intelligence from 2026. Choose your first commission and build something the world will pay for.', 'founding');
  return s;
}
export function createCampus(s, siteId, name) {
  const site = SITES.find(r => r.id === siteId);
  return {
    id: uid(s, 'campus'), site: siteId, name: name || site.name, decks: 1,
    residents: 80, wellbeing: 78, training: 1, graduates: 0,
    education: 'apprenticeship', charter: 'sovereign', culture: 'focused', allocation: 'balanced', living: 'comfortable', access: 'controlled',
    districts: [{ id: uid(s, 'district'), type: 'headquarters', floor: 0, x: 9, y: 9, level: 1, progress: 1, enabled: true }],
    delegation: { enabled: false, blueprint: 'balanced', reserve: 300000, monthlyBudget: 2000000, spent: 0, month: 0, recruit: true, expand: true, target: 12000, cursor: 0, lastAction: 'Awaiting delegation.' },
  };
}
export const campusById = (s, id) => s.campuses.find(c => c.id === id);
export function makeCrew(s, role) {
  const id = uid(s, 'colleague');
  return { id, name: PEOPLE[(s.nextId - 1) % PEOPLE.length], role, skill: Math.round(55 + random(s) * 35), seed: s.nextId * 7, joined: Math.floor(s.day) };
}
export const plotValid = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 1 && y >= 1 && x + 3 <= GRID && y + 3 <= GRID && (x - 1) % PLOT === 0 && (y - 1) % PLOT === 0;
export function districtAt(campus, floor, x, y) { return campus.districts.find(d => d.floor === floor && x >= d.x && x < d.x + 3 && y >= d.y && y < d.y + 3); }
export function freePlots(campus, floor) {
  const plots = [];
  for (let y = 1; y < GRID; y += PLOT) for (let x = 1; x < GRID; x += PLOT) if (!districtAt(campus, floor, x, y)) plots.push({ x, y, floor });
  return plots;
}
export function firstPlot(campus) {
  for (let floor = 0; floor < campus.decks; floor++) { const plot = freePlots(campus, floor)[0]; if (plot) return plot; }
  return null;
}
export function spend(s, amount) { s.cash -= amount; s.stats.spent += amount; }
export function earn(s, amount) { s.cash += amount; s.stats.earned += amount; }
