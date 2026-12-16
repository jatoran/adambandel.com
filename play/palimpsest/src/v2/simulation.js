import { VERSION, GRID, MAX_DECKS, MAX_CAMPUSES, SECTORS, STUDIO_ROOMS, DISTRICTS, SITES, EDUCATION, CHARTERS, CULTURES, BLUEPRINTS, TECHNOLOGIES, CREW_ROLES, OBJECTIVES, technology } from './catalog.js';
import { createGame, createCampus, makeCrew, campusById, uid, notify, spend, earn, own, clamp, plotValid, districtAt, freePlots, firstPlot } from './model.js';
import { metrics, campusMetrics, ventureMetrics, researchRequirements, ALLOCATIONS } from './metrics.js';
import { advanceDay } from './economy.js';
export { createGame } from './model.js';
export { metrics, campusMetrics, researchRequirements } from './metrics.js';

const fail = error => ({ ok: false, error });
const ok = details => ({ ok: true, ...details });
const affordable = (s, cost) => Number.isFinite(cost) && cost >= 0 && s.cash + 1e-6 >= cost;
export const deckCost = (s, c) => Math.round(450000 * 1.3 ** (c.decks - 1) * (s.science.completed.includes('materials') ? .75 : 1));
export const upgradeCost = d => Math.round(DISTRICTS[d.type].cost * (.75 + (d.level - 1) * .45));
export function studioPlacement(s, type, x, y) {
  if (!own(STUDIO_ROOMS, type)) return fail('Choose a room type.');
  const d = STUDIO_ROOMS[type];
  if (!Number.isInteger(x) || !Number.isInteger(y) || x < 0 || y < 0 || x + d.w > 12 || y + d.h > 10) return fail('Place the room inside the rented floor.');
  if (x < 3 && y < 2) return fail('Keep the founder interface clear.');
  if (s.studio.rooms.some(r => { const def = STUDIO_ROOMS[r.type]; return x < r.x + def.w && x + d.w > r.x && y < r.y + def.h && y + d.h > r.y; })) return fail('This footprint overlaps an existing room.');
  if (!affordable(s, d.cost)) return fail('Earn enough capital before fitting out this room.');
  return ok();
}
export function placement(s, campusId, type, floor, x, y) {
  const c = campusById(s, campusId);
  if (!c) return fail('Select an established campus.');
  if (!own(DISTRICTS, type) || type === 'headquarters') return fail('Select a district from the catalog.');
  const d = DISTRICTS[type];
  if (d.unlock && !s.science.completed.includes(d.unlock)) return fail(`Complete ${technology(d.unlock).name} first.`);
  if (!Number.isInteger(floor) || floor < 0 || floor >= c.decks) return fail('Construct this deck before placing districts.');
  if (!plotValid(x, y)) return fail('Choose a marked district parcel. Streets and lift access are reserved.');
  if (districtAt(c, floor, x, y)) return fail('This parcel is already occupied.');
  if (!affordable(s, d.cost)) return fail('Insufficient capital for this district.');
  return ok();
}
export function blueprintPlan(s, c, blueprintId, floor) {
  if (!Number.isInteger(floor) || floor < 0 || floor >= c.decks) return { entries: [], cost: 0, error: 'Choose an existing deck.' };
  const custom = s.blueprints.find(b => b.id === blueprintId);
  const plan = [];
  if (custom) for (const entry of custom.entries) plan.push({ ...entry, floor });
  else if (own(BLUEPRINTS, blueprintId)) {
    const plots = freePlots(c, floor);
    const sequence = BLUEPRINTS[blueprintId].sequence.filter(type => !DISTRICTS[type].unlock || s.science.completed.includes(DISTRICTS[type].unlock));
    if (plots.length < sequence.length) return { entries: [], cost: 0, error: 'This deck does not have enough free parcels for the blueprint.' };
    sequence.forEach((type, index) => plan.push({ type, ...plots[index] }));
  } else return { entries: [], cost: 0, error: 'Unknown blueprint.' };
  for (const entry of plan) { const check = placement({ ...s, cash: Number.MAX_SAFE_INTEGER }, c.id, entry.type, floor, entry.x, entry.y); if (!check.ok) return { entries: [], cost: 0, error: check.error }; }
  return { entries: plan, cost: plan.reduce((sum, entry) => sum + DISTRICTS[entry.type].cost, 0) };
}
function insertDistrict(s, c, a) {
  const def = DISTRICTS[a.district || a.room || a.type];
  const type = a.district || a.room || a.type;
  const district = { id: uid(s, 'district'), type, floor: a.floor, x: a.x, y: a.y, level: 1, progress: 0, enabled: true };
  spend(s, def.cost); c.districts.push(district); return district;
}
export function command(s, a) {
  if (!a || typeof a.type !== 'string') return fail('Invalid action.');
  switch (a.type) {
    case 'commission': {
      if (!own(SECTORS, a.sector)) return fail('Choose a line of work.');
      if (s.project) return fail('Deliver the current commission before accepting another.');
      const d = SECTORS[a.sector];
      s.project = { id: uid(s, 'commission'), sector: a.sector, remaining: d.days, total: d.days }; s.studio.sector = a.sector;
      if (!a.automated) notify(s, d.gig, 'The founder is turning future knowledge into a paid deliverable.', 'enterprise');
      return ok();
    }
    case 'build-studio': {
      const check = studioPlacement(s, a.room, a.x, a.y); if (!check.ok) return check;
      spend(s, STUDIO_ROOMS[a.room].cost); const room = { id: uid(s, 'room'), type: a.room, x: a.x, y: a.y }; s.studio.rooms.push(room);
      notify(s, `${STUDIO_ROOMS[a.room].name} ready`, 'Your early team has room to grow.', 'construction'); return ok({ id: room.id });
    }
    case 'hire': {
      if (!own(CREW_ROLES, a.role)) return fail('Choose a profession.');
      const m = metrics(s);
      if (s.studio.crew.length + 1 >= m.studio.capacity) return fail('Fit out more rooms before hiring.');
      if (s.studio.crew.length >= 36) return fail('Delegate larger teams through your campus workforce policies.');
      if (!affordable(s, 2500)) return fail('A relocation package costs $2,500.');
      spend(s, 2500); const person = makeCrew(s, a.role); s.studio.crew.push(person); notify(s, `${person.name} joins the team`, CREW_ROLES[a.role].description, 'people'); return ok({ id: person.id });
    }
    case 'studio-automation': {
      if (!s.studio.crew.some(p => p.role === 'administration')) return fail('Hire an administrator to manage commissions.');
      s.studio.automate = !s.studio.automate; return ok();
    }
    case 'focus': if (!['enterprise', 'research', 'education'].includes(a.value)) return fail('Unknown founder focus.'); else { s.founder.focus = a.value; return ok(); }
    case 'launch': {
      if (!own(SECTORS, a.sector)) return fail('Unknown industry.');
      if (s.ventures.some(v => v.sector === a.sector)) return fail('You already operate in this industry. Expand that enterprise.');
      const d = SECTORS[a.sector]; if (!affordable(s, d.cost)) return fail('Fund development with commissions or existing operations.');
      spend(s, d.cost); s.ventures.push({ id: uid(s, 'venture'), sector: a.sector, level: 1, progress: 0, founded: Math.floor(s.day) });
      notify(s, `${d.name} enterprise commissioned`, 'Development has begun. Revenue follows the first release.', 'enterprise'); return ok();
    }
    case 'expand-venture': {
      const v = s.ventures.find(v => v.id === a.id); if (!v) return fail('Enterprise not found.');
      if (v.progress < 1) return fail('Finish the current release before expanding.');
      if (v.level >= metrics(s).maxVentureLevel) return fail('Grow your founding team or campus population to manage a larger enterprise.');
      const cost = ventureMetrics(s, v).nextCost; if (!affordable(s, cost)) return fail('Insufficient capital for this expansion.');
      spend(s, cost); v.level++; v.progress = 0; notify(s, `${SECTORS[v.sector].name} is expanding`, `Level ${v.level} production is in development.`, 'enterprise'); return ok();
    }
    case 'establish': {
      const site = SITES.find(site => site.id === a.site); if (!site) return fail('Choose a campus location.');
      if (s.campuses.some(c => c.site === a.site)) return fail('You already operate at this location.');
      if (s.campuses.length >= MAX_CAMPUSES) return fail('All available campus locations are established.');
      if (!affordable(s, site.cost)) return fail(`This founding charter requires $${site.cost.toLocaleString('en-US')}.`);
      if (a.name !== undefined && (typeof a.name !== 'string' || a.name.trim().length < 1 || a.name.length > 48)) return fail('Campus names must contain 1 to 48 characters.');
      spend(s, site.cost); const c = createCampus(s, site.id, a.name?.trim()); s.campuses.push(c);
      notify(s, `${c.name} established`, 'The first 80 residents arrive. Plan the districts that will make this a self-contained city.', 'campus'); return ok({ campusId: c.id });
    }
    case 'build': {
      const valid = placement(s, a.campus, a.district, a.floor, a.x, a.y); if (!valid.ok) return valid;
      const c = campusById(s, a.campus), d = insertDistrict(s, c, a);
      if (!a.automated) notify(s, `${DISTRICTS[d.type].name} commissioned`, `${c.name}, deck ${d.floor + 1}.`, 'construction'); return ok({ id: d.id });
    }
    case 'new-deck': {
      const c = campusById(s, a.campus); if (!c) return fail('Select a campus.');
      if (c.decks >= MAX_DECKS) return fail('This arcology has reached twelve decks. Establish another campus.');
      const cost = deckCost(s, c); if (!affordable(s, cost)) return fail('Insufficient capital for another structural deck.');
      spend(s, cost); c.decks++; notify(s, 'Another level of the city', `${c.name} now has ${c.decks} decks. Transit and utility trunks connect automatically.`, 'construction'); return ok();
    }
    case 'upgrade': case 'toggle-district': case 'dismantle': {
      const c = campusById(s, a.campus), d = c?.districts.find(d => d.id === a.id); if (!d || d.type === 'headquarters') return fail('The civic core is permanent.');
      if (a.type === 'upgrade') { if (d.progress < 1 || d.level >= 3) return fail('Only completed districts below level 3 can be upgraded.'); const cost = upgradeCost(d); if (!affordable(s, cost)) return fail('Insufficient capital for this upgrade.'); spend(s, cost); d.level++; return ok(); }
      const housingLost = (DISTRICTS[d.type].housing || 0) * (1 + (d.level - 1) * .65);
      if (d.enabled && housingLost && campusMetrics(s, c).housing - housingLost < c.residents) return fail('Provide replacement housing before closing these homes.');
      if (a.type === 'toggle-district') d.enabled = !d.enabled;
      else { earn(s, Math.round(DISTRICTS[d.type].cost * .35)); c.districts = c.districts.filter(r => r.id !== d.id); }
      return ok();
    }
    case 'recruit': {
      const c = campusById(s, a.campus); if (!c) return fail('Select a campus.');
      if (!Number.isInteger(a.count) || a.count < 1 || a.count > 10000) return fail('Recruit between 1 and 10,000 residents at a time.');
      if (c.residents + a.count > 1000000) return fail('This campus has reached its population limit. Establish another arcology.');
      if (c.residents + a.count > Math.floor(campusMetrics(s, c).housing)) return fail('Complete enough housing before inviting this cohort.');
      const cost = a.count * 65; if (!affordable(s, cost)) return fail('Insufficient funds for relocation and onboarding.');
      spend(s, cost); c.residents += a.count; s.stats.migrated += a.count;
      if (!a.automated) notify(s, 'A new cohort arrives', `${a.count.toLocaleString('en-US')} people are making their lives in ${c.name}.`, 'people'); return ok();
    }
    case 'transfer': {
      const from = campusById(s, a.from), to = campusById(s, a.to);
      if (!from || !to || from === to || !Number.isInteger(a.count) || a.count <= 0 || a.count > from.residents - 20) return fail('Choose a valid transfer between two campuses.');
      if (to.residents + a.count > Math.min(1000000, campusMetrics(s, to).housing)) return fail('The destination needs more homes.');
      if (!affordable(s, a.count * 20)) return fail('The relocation budget is insufficient.');
      spend(s, a.count * 20); from.residents -= a.count; to.residents += a.count; return ok();
    }
    case 'campus-policy': {
      const c = campusById(s, a.campus); if (!c) return fail('Select a campus.');
      const maps = { education: EDUCATION, charter: CHARTERS, culture: CULTURES, allocation: ALLOCATIONS };
      if (own(maps, a.policy)) {
        if (!own(maps[a.policy], a.value)) return fail('Unknown institutional model.');
        if (a.policy === 'education' && EDUCATION[a.value].unlock && !s.science.completed.includes(EDUCATION[a.value].unlock)) return fail('Develop the teaching technology before adopting this framework.');
      } else if (a.policy === 'living') { if (!['comfortable', 'generous'].includes(a.value)) return fail('Unknown living standard.'); }
      else if (a.policy === 'access') { if (!['open', 'controlled', 'sealed'].includes(a.value)) return fail('Unknown access policy.'); }
      else return fail('Unknown campus policy.');
      c[a.policy] = a.value; return ok();
    }
    case 'rename': { const c = campusById(s, a.campus); if (!c || typeof a.name !== 'string' || !a.name.trim() || a.name.length > 48) return fail('Use a campus name between 1 and 48 characters.'); c.name = a.name.trim(); return ok(); }
    case 'delegation': {
      const c = campusById(s, a.campus); if (!c) return fail('Select a campus.');
      const keys = ['enabled', 'blueprint', 'reserve', 'monthlyBudget', 'recruit', 'expand', 'target'];
      if (!keys.includes(a.key)) return fail('Unknown director instruction.');
      if (['enabled', 'recruit', 'expand'].includes(a.key) && typeof a.value !== 'boolean') return fail('Use an enabled or disabled setting.');
      if (a.key === 'blueprint' && !own(BLUEPRINTS, a.value)) return fail('Choose a director strategy.');
      if (['reserve', 'monthlyBudget', 'target'].includes(a.key) && (!Number.isFinite(a.value) || a.value < 0 || a.value > 1e10 || (a.key === 'target' && (a.value > 1000000 || !Number.isInteger(a.value))))) return fail('Use a valid nonnegative limit.');
      c.delegation[a.key] = a.value; return ok();
    }
    case 'blueprint': {
      const c = campusById(s, a.campus); if (!c) return fail('Select a campus.');
      const plan = blueprintPlan(s, c, a.blueprint, a.floor); if (plan.error) return fail(plan.error);
      if (!plan.entries.length) return fail('This blueprint contains no districts.');
      if (!affordable(s, plan.cost)) return fail('Fund the entire blueprint before commissioning it.');
      for (const entry of plan.entries) insertDistrict(s, c, { ...entry, district: entry.type });
      notify(s, 'A district plan takes shape', `${plan.entries.length} districts commissioned in ${c.name}.`, 'construction'); return ok();
    }
    case 'save-blueprint': {
      const c = campusById(s, a.campus); if (!c || !Number.isInteger(a.floor) || a.floor < 0 || a.floor >= c.decks) return fail('Select an existing deck.');
      if (s.blueprints.length >= 12) return fail('The blueprint library holds twelve saved plans.');
      if (typeof a.name !== 'string' || !a.name.trim() || a.name.length > 40) return fail('Name this blueprint using 1 to 40 characters.');
      const entries = c.districts.filter(d => d.floor === a.floor && d.type !== 'headquarters').map(({ type, x, y }) => ({ type, x, y }));
      if (!entries.length) return fail('Place some districts before saving this deck.');
      s.blueprints.push({ id: uid(s, 'blueprint'), name: a.name.trim(), entries }); return ok();
    }
    case 'research': {
      const t = technology(a.id); if (!t || s.science.completed.includes(t.id)) return fail('Choose an unfinished research program.');
      const issues = researchRequirements(s, t); if (issues.length) return fail(issues[0]);
      if (s.science.active === t.id) return ok();
      if (!s.science.progress[t.id]) { if (!affordable(s, t.cost)) return fail('Insufficient capital to commission this program.'); spend(s, t.cost); s.science.progress[t.id] = .001; }
      s.science.active = t.id; if (!a.automated) notify(s, 'Research commissioned', t.name, 'research'); return ok();
    }
    case 'research-automation': s.science.automate = !s.science.automate; return ok();
    case 'decide': {
      const t = technology(a.id); if (!t || !s.science.completed.includes(t.id) || s.science.decisions[t.id]) return fail('No decision is pending for this discovery.');
      if (!['license', 'publish', 'retain'].includes(a.choice)) return fail('Choose a commercialization policy.');
      s.science.decisions[t.id] = a.choice;
      if (a.choice === 'license') { earn(s, t.cost * .35); s.world.divergence = clamp(s.world.divergence + t.lead * .5, 0, 100); }
      if (a.choice === 'publish') { s.prestige += t.lead * 4; s.world.divergence = clamp(s.world.divergence + t.lead, 0, 100); }
      if (a.choice === 'retain') s.prestige += t.lead;
      notify(s, { license: 'Technology licensed', publish: 'Knowledge shared', retain: 'Advantage retained' }[a.choice], t.name, 'research'); return ok();
    }
    case 'invest': {
      if (!own(SECTORS, a.sector) || !Number.isFinite(a.amount) || a.amount < 1000 || a.amount > 1e12) return fail('Invest at least $1,000 in a listed industry.');
      if (!affordable(s, a.amount)) return fail('Insufficient investment capital.');
      const holding = s.world.holdings[a.sector] || { units: 0, invested: 0 };
      holding.units += a.amount / s.world.indices[a.sector]; holding.invested += a.amount; s.world.holdings[a.sector] = holding; spend(s, a.amount); return ok();
    }
    case 'divest': { if (!own(s.world.holdings, a.sector)) return fail('No holding exists in this industry.'); const value = s.world.holdings[a.sector].units * s.world.indices[a.sector]; earn(s, value); s.world.holdings[a.sector] = { units: 0, invested: 0 }; return ok({ value }); }
    case 'objective': if (!own(OBJECTIVES, a.value)) return fail('Choose an institutional objective.'); else { s.objective = a.value; return ok(); }
    default: return fail('Unknown command.');
  }
}

export function automate(s) {
  if (s.studio.automate && !s.project && s.studio.crew.some(p => p.role === 'administration')) { if (command(s, { type: 'commission', sector: s.studio.sector, automated: true }).ok) s.stats.automated++; }
  if (Math.floor(s.day) % 7 !== 0) return;
  for (const c of s.campuses) {
    const director = c.delegation;
    if (!director.enabled) continue;
    const month = Math.floor(s.day / 30); if (director.month !== month) { director.month = month; director.spent = 0; }
    let allowance = Math.min(s.cash - director.reserve, director.monthlyBudget - director.spent);
    if (allowance <= 0) { director.lastAction = 'Holding the required cash reserve.'; continue; }
    const m = campusMetrics(s, c), projected = campusMetrics(s, c, true);
    let type;
    const needs = [
      ['energy', projected.power < projected.draw * 1.15], ['food', projected.food < Math.max(c.residents, Math.min(projected.housing, director.target))],
      ['water', projected.water < Math.max(c.residents, Math.min(projected.housing, director.target))], ['healthcare', projected.health < Math.max(c.residents, Math.min(projected.housing, director.target))],
      ['transit', projected.transit < Math.max(c.residents, Math.min(projected.housing, director.target))], ['commons', projected.amenities < c.residents],
      ['security', c.access !== 'open' && projected.security < c.residents * .8],
      ['habitat', projected.housing < director.target && projected.housing < c.residents * 1.2 + 300],
    ];
    type = needs.find(([, needed]) => needed)?.[0];
    if (!type && projected.pending < 3 && c.residents < director.target) {
      const sequence = BLUEPRINTS[director.blueprint].sequence;
      for (let i = 0; i < sequence.length; i++) { const candidate = sequence[director.cursor % sequence.length]; director.cursor++; if (!DISTRICTS[candidate].unlock || s.science.completed.includes(DISTRICTS[candidate].unlock)) { type = candidate; break; } }
    }
    if (type && projected.pending < 3) {
      let plot = firstPlot(c);
      if (!plot && director.expand && c.decks < MAX_DECKS && deckCost(s, c) <= allowance) { const cost = deckCost(s, c); if (command(s, { type: 'new-deck', campus: c.id }).ok) { director.spent += cost; allowance -= cost; s.stats.automated++; plot = firstPlot(c); } }
      if (plot && DISTRICTS[type].cost <= allowance && command(s, { type: 'build', campus: c.id, district: type, ...plot, automated: true }).ok) { director.spent += DISTRICTS[type].cost; allowance -= DISTRICTS[type].cost; director.lastAction = `Commissioned ${DISTRICTS[type].name.toLowerCase()}.`; s.stats.automated++; }
    }
    if (director.recruit && m.coverage.food >= .95 && m.coverage.water >= .95 && m.coverage.health >= .95 && m.coverage.power >= .95 && c.wellbeing >= 55) {
      const count = Math.floor(Math.min(10000, m.housing - c.residents, director.target - c.residents, 350 + c.residents * .05, allowance / 65));
      if (count > 0 && command(s, { type: 'recruit', campus: c.id, count, automated: true }).ok) { director.spent += count * 65; director.lastAction = `Welcomed ${count.toLocaleString('en-US')} residents.`; s.stats.automated++; }
    }
  }
  if (s.science.automate && !s.science.active) {
    const m = metrics(s);
    const next = TECHNOLOGIES.find(t => !s.science.completed.includes(t.id) && !researchRequirements(s, t, m).length && t.cost < s.cash * .18);
    if (next && command(s, { type: 'research', id: next.id, automated: true }).ok) { s.stats.automated++; notify(s, 'The research director commissioned a program', next.name, 'automation'); }
  }
}
export function advance(s, days) {
  if (!Number.isFinite(days) || days <= 0) return;
  let remaining = Math.min(days, 36525);
  while (remaining > 1e-8) {
    const whole = Math.floor(s.day + 1e-8), slice = Math.min(remaining, whole + 1 - s.day);
    s.day += slice; remaining -= slice;
    if (Math.floor(s.day + 1e-8) > whole) { s.day = Math.round(s.day * 1e8) / 1e8; advanceDay(s); automate(s); }
  }
}
