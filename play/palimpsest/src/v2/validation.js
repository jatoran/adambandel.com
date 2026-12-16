import { VERSION, MAX_DECKS, MAX_CAMPUSES, DISTRICTS, STUDIO_ROOMS, SECTORS, CREW_ROLES, SITES, EDUCATION, CHARTERS, CULTURES, BLUEPRINTS, TECHNOLOGIES, OBJECTIVES, MILESTONES } from './catalog.js';
import { own, plotValid } from './model.js';
import { ALLOCATIONS } from './metrics.js';

export function validateSave(value) {
  const bad = message => { throw new Error(message); };
  const obj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
  const num = (n, lo = 0, hi = 1e16) => typeof n === 'number' && Number.isFinite(n) && n >= lo && n <= hi;
  const int = (n, lo, hi) => Number.isInteger(n) && num(n, lo, hi);
  const str = (s, length = 200) => typeof s === 'string' && s.length > 0 && s.length <= length;
  const enumOf = (v, options) => typeof v === 'string' && own(options, v);
  if (!obj(value) || value.version !== VERSION) bad('This is not an expanded-campaign save. Earlier saves remain playable in the legacy version.');
  const s = value;
  if (!num(s.cash, -1e15, 1e15) || !num(s.day, 0, 365250) || !num(s.debt) || !num(s.prestige) || !int(s.seed, 0, 4294967295) || !int(s.nextId, 1, Number.MAX_SAFE_INTEGER)) bad('Invalid campaign finances or clock.');
  const ids = new Set();
  const checkId = id => { if (!str(id, 80) || ids.has(id)) bad('Invalid or duplicate entity identifier.'); const suffix = Number(id.split('-').at(-1)); if (!int(suffix, 1, s.nextId - 1)) bad('Invalid entity sequence.'); ids.add(id); };
  if (!obj(s.founder) || !['enterprise', 'research', 'education'].includes(s.founder.focus)) bad('Invalid founder focus.');
  if (!obj(s.studio) || !Array.isArray(s.studio.rooms) || s.studio.rooms.length > 20 || !Array.isArray(s.studio.crew) || s.studio.crew.length > 36 || typeof s.studio.automate !== 'boolean' || !enumOf(s.studio.sector, SECTORS)) bad('Invalid founding studio.');
  const roomTiles = new Set();
  for (const r of s.studio.rooms) {
    if (!obj(r) || !enumOf(r.type, STUDIO_ROOMS)) bad('Invalid studio room.'); checkId(r.id);
    const def = STUDIO_ROOMS[r.type];
    if (!int(r.x, 0, 12 - def.w) || !int(r.y, 0, 10 - def.h) || (r.x < 3 && r.y < 2)) bad('Invalid studio footprint.');
    for (let y = r.y; y < r.y + def.h; y++) for (let x = r.x; x < r.x + def.w; x++) { const key = `${x}:${y}`; if (roomTiles.has(key)) bad('Overlapping studio rooms.'); roomTiles.add(key); }
  }
  for (const p of s.studio.crew) { if (!obj(p) || !str(p.name, 100) || !enumOf(p.role, CREW_ROLES) || !num(p.skill, 0, 100) || !num(p.seed) || !num(p.joined, 0, s.day + 1)) bad('Invalid colleague.'); checkId(p.id); }
  if (s.project !== null) { if (!obj(s.project) || !enumOf(s.project.sector, SECTORS) || !num(s.project.remaining, 0, 100) || !num(s.project.total, 1, 100)) bad('Invalid commission.'); checkId(s.project.id); }
  if (!Array.isArray(s.ventures) || s.ventures.length > Object.keys(SECTORS).length) bad('Invalid business portfolio.');
  const sectors = new Set();
  for (const v of s.ventures) { if (!obj(v) || !enumOf(v.sector, SECTORS) || sectors.has(v.sector) || !int(v.level, 1, 8) || !num(v.progress, 0, 1) || !num(v.founded, 0, s.day + 1)) bad('Invalid enterprise.'); checkId(v.id); sectors.add(v.sector); }
  if (!Array.isArray(s.campuses) || s.campuses.length > MAX_CAMPUSES) bad('Invalid campus network.');
  const sites = new Set();
  for (const c of s.campuses) {
    if (!obj(c) || !str(c.name, 48) || !SITES.some(site => site.id === c.site) || sites.has(c.site) || !int(c.decks, 1, MAX_DECKS) || !int(c.residents, 0, 1000000) || !num(c.wellbeing, 0, 100) || !num(c.training, .8, 1.65) || !num(c.graduates)) bad('Invalid campus.');
    checkId(c.id); sites.add(c.site);
    if (!enumOf(c.education, EDUCATION) || !enumOf(c.charter, CHARTERS) || !enumOf(c.culture, CULTURES) || !enumOf(c.allocation, ALLOCATIONS) || !['comfortable', 'generous'].includes(c.living) || !['open', 'controlled', 'sealed'].includes(c.access)) bad('Invalid institutional policy.');
    if (!Array.isArray(c.districts) || c.districts.length > 36 * c.decks) bad('Invalid district count.');
    const occupied = new Set(); let cores = 0;
    for (const d of c.districts) {
      if (!obj(d) || !enumOf(d.type, DISTRICTS) || !int(d.floor, 0, c.decks - 1) || !plotValid(d.x, d.y) || !int(d.level, 1, 3) || !num(d.progress, 0, 1) || typeof d.enabled !== 'boolean') bad('Invalid district.');
      checkId(d.id); const key = `${d.floor}:${d.x}:${d.y}`; if (occupied.has(key)) bad('Overlapping city districts.'); occupied.add(key);
      if (d.type === 'headquarters') { cores++; if (!d.enabled || d.level !== 1 || d.progress !== 1 || d.floor !== 0 || d.x !== 9 || d.y !== 9) bad('Invalid civic core.'); }
    }
    if (cores !== 1) bad('Each campus needs exactly one civic core.');
    const a = c.delegation;
    if (!obj(a) || ['enabled','recruit','expand'].some(k => typeof a[k] !== 'boolean') || !enumOf(a.blueprint, BLUEPRINTS) || !num(a.reserve, 0, 1e10) || !num(a.monthlyBudget, 0, 1e10) || !num(a.spent) || !int(a.month, 0, 20000) || !int(a.target, 0, 1000000) || !int(a.cursor, 0, 1e12) || !str(a.lastAction, 500)) bad('Invalid director mandate.');
  }
  if (!obj(s.science) || !Array.isArray(s.science.completed) || new Set(s.science.completed).size !== s.science.completed.length || !obj(s.science.progress) || !obj(s.science.decisions) || typeof s.science.automate !== 'boolean') bad('Invalid research portfolio.');
  const techIds = new Set(TECHNOLOGIES.map(t => t.id));
  if (s.science.completed.some(id => !techIds.has(id)) || (s.science.active !== null && (!techIds.has(s.science.active) || s.science.completed.includes(s.science.active)))) bad('Invalid research program.');
  for (const t of TECHNOLOGIES) { if (!num(s.science.progress[t.id], 0, t.evidence)) bad('Invalid evidence.'); if (s.science.completed.includes(t.id) && (s.science.progress[t.id] !== t.evidence || t.prereqs.some(id => !s.science.completed.includes(id)))) bad('Inconsistent scientific progression.'); }
  for (const [id, decision] of Object.entries(s.science.decisions)) if (!s.science.completed.includes(id) || !['license','publish','retain'].includes(decision)) bad('Invalid research decision.');
  if (!obj(s.world) || !num(s.world.divergence, 0, 100) || !num(s.world.influence, 0, 100) || !num(s.world.rivals) || !int(s.world.era, 1990, 2026) || !obj(s.world.indices) || !obj(s.world.holdings)) bad('Invalid world state.');
  for (const sector of Object.keys(SECTORS)) if (!num(s.world.indices[sector], .1, 10000000)) bad('Invalid market index.');
  for (const [sector, h] of Object.entries(s.world.holdings)) if (!enumOf(sector, SECTORS) || !obj(h) || !num(h.units) || !num(h.invested)) bad('Invalid financial holding.');
  if (!enumOf(s.objective, OBJECTIVES) || !Array.isArray(s.achieved) || s.achieved.some(id => !enumOf(id, OBJECTIVES)) || !Array.isArray(s.milestones) || s.milestones.some(id => !MILESTONES.some(m => m.id === id))) bad('Invalid objectives.');
  if (!Array.isArray(s.blueprints) || s.blueprints.length > 12) bad('Invalid blueprint library.');
  for (const b of s.blueprints) { if (!obj(b) || !str(b.name, 40) || !Array.isArray(b.entries) || !b.entries.length || b.entries.length > 36) bad('Invalid saved blueprint.'); checkId(b.id); const plots = new Set(); for (const r of b.entries) { const key = `${r.x}:${r.y}`; if (!enumOf(r.type, DISTRICTS) || r.type === 'headquarters' || !plotValid(r.x, r.y) || plots.has(key)) bad('Invalid blueprint parcel.'); plots.add(key); } }
  if (!obj(s.stats) || ['earned','spent','contracts','graduates','migrated','automated'].some(k => !num(s.stats[k]))) bad('Invalid statistics.');
  if (!Array.isArray(s.history) || s.history.length > 240 || s.history.some(h => !obj(h) || ['day','people','income','expenses','divergence','influence'].some(k => !num(h[k])) || !num(h.cash, -1e15, 1e15))) bad('Invalid history.');
  if (!Array.isArray(s.journal) || s.journal.length > 160) bad('Invalid journal.');
  for (const row of s.journal) { if (!obj(row) || !str(row.title, 300) || !str(row.body, 2000) || !str(row.kind, 40) || !num(row.day, 0, s.day + 1)) bad('Invalid journal entry.'); checkId(row.id); }
  return JSON.parse(JSON.stringify(s));
}
