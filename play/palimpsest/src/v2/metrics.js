import { DISTRICTS, STUDIO_ROOMS, CREW_ROLES, SECTORS, EDUCATION, CHARTERS, CULTURES, SITES, ERAS, technology, yearOf } from './catalog.js';
import { clamp } from './model.js';

export const ALLOCATIONS = {
  balanced: { name: 'Balanced workforce', science: .30, engineering: .30, creative: .15, services: .25 },
  research: { name: 'Scientific concentration', science: .48, engineering: .24, creative: .08, services: .20 },
  industry: { name: 'Industrial concentration', science: .18, engineering: .48, creative: .10, services: .24 },
  creative: { name: 'Creative concentration', science: .16, engineering: .20, creative: .42, services: .22 },
};
export function studioMetrics(s) {
  const roles = Object.fromEntries(Object.keys(CREW_ROLES).map(role => [role, s.studio.crew.filter(p => p.role === role).length]));
  const capacity = 1 + s.studio.rooms.reduce((n, r) => n + STUDIO_ROOMS[r.type].capacity, 0);
  const labs = s.studio.rooms.filter(r => r.type === 'laboratory').length;
  return { roles, capacity, research: Math.min(labs * 8, roles.science * 3), industry: s.studio.rooms.filter(r => r.type === 'workshop').length * 30, education: s.studio.rooms.filter(r => r.type === 'seminar').length * 40,
    upkeep: s.studio.rooms.reduce((n, r) => n + STUDIO_ROOMS[r.type].upkeep, 0) + s.studio.crew.reduce((n, p) => n + CREW_ROLES[p.role].salary, 0) };
}
export function campusMetrics(s, c, projected = false) {
  const site = SITES.find(site => site.id === c.site), ed = EDUCATION[c.education], charter = CHARTERS[c.charter], culture = CULTURES[c.culture];
  const completed = s.science.completed;
  const totals = { housing: 0, power: 0, draw: 0, food: 0, water: 0, health: 0, transit: 0, amenities: 0, education: 0, research: 0, industry: 0, compute: 0, creative: 0, security: 0, jobs: 0, upkeep: 0 };
  const counts = {};
  let operating = 0, pending = 0;
  for (const d of c.districts) {
    if (d.progress < 1) pending++;
    if ((!projected && d.progress < 1) || !d.enabled) continue;
    const def = DISTRICTS[d.type], scale = 1 + (d.level - 1) * .65;
    for (const key of Object.keys(totals)) totals[key] += (def[key] || 0) * (key === 'upkeep' ? 1 + (d.level - 1) * .42 : scale);
    counts[d.type] = (counts[d.type] || 0) + 1;
    operating++;
  }
  totals.power *= (site.power || 1) * (completed.includes('energy') ? 1.8 : 1);
  totals.food *= site.food || 1;
  totals.education *= site.education || 1;
  totals.health *= completed.includes('medicine') ? 1.25 : 1;
  totals.compute *= completed.includes('compute') ? 1.25 : 1;
  const people = c.residents;
  const draw = totals.draw + people * .025;
  const coverage = {
    homes: clamp(totals.housing / Math.max(1, people)), food: clamp(totals.food / Math.max(1, people)), water: clamp(totals.water / Math.max(1, people)),
    health: clamp(totals.health / Math.max(1, people)), amenities: clamp(totals.amenities / Math.max(1, people)),
    transit: clamp(totals.transit / Math.max(1, people)), power: clamp(totals.power / Math.max(1, draw)),
  };
  const selfSufficiency = Math.min(coverage.food, coverage.water, coverage.health, coverage.transit, coverage.power) * 100;
  const allocation = ALLOCATIONS[c.allocation], workers = Math.floor(people * .62);
  const cohorts = { scientists: Math.floor(workers * allocation.science), engineers: Math.floor(workers * allocation.engineering), creators: Math.floor(workers * allocation.creative), services: 0, students: Math.floor(people * .18), families: 0 };
  cohorts.services = workers - cohorts.scientists - cohorts.engineers - cohorts.creators;
  cohorts.families = people - workers - cohorts.students;
  const staffing = clamp(workers / Math.max(1, totals.jobs), .1, 1);
  const serviceFactor = (.45 + c.wellbeing / 180) * (.6 + coverage.power * .4) * (.7 + coverage.transit * .3);
  const quality = ed.quality * c.training * site.research;
  const securityCoverage = clamp(totals.security / Math.max(240, people));
  const protection = c.access === 'open' ? .15 : (c.access === 'sealed' ? .55 : .35) + securityCoverage * .4 + (c.charter === 'sovereign' ? .1 : 0);
  const attraction = c.access === 'open' ? 1.3 : c.access === 'sealed' ? .65 : 1;
  const science = Math.min(totals.research, cohorts.scientists) * serviceFactor;
  const industry = Math.min(totals.industry, cohorts.engineers * 1.6) * ed.industry * culture.industry * (site.industry || 1) * (completed.includes('fabrication') ? 1.2 : 1);
  const creative = Math.min(totals.creative, cohorts.creators * 1.5);
  const learners = Math.min(totals.education, cohorts.students + totals.education * (c.charter === 'commons' ? .5 : .25) * (c.access === 'sealed' ? .35 : c.access === 'open' ? 1.25 : 1));
  const researchRate = science * quality * ed.research * culture.research * (charter.research || 1) * .085;
  const compute = totals.compute * (.65 + staffing * .35) * coverage.power;
  const imports = Math.max(0, people - totals.food) * 2 + Math.max(0, people - totals.water) + Math.max(0, people - totals.health) * 2 + Math.max(0, draw - totals.power) * 30;
  const living = people * (c.living === 'generous' ? 4.6 : 2.5);
  const expenses = (totals.upkeep + living + learners * .25 * ed.cost + imports + c.decks * 300 + (c.access === 'sealed' ? people * .25 : 0)) * site.upkeep * (completed.includes('robotics') ? .84 : 1);
  const revenue = (industry * 16 + creative * 18 + science * 7 + learners * (c.charter === 'commons' ? .7 : 2.2)) * charter.revenue;
  const warnings = [];
  if (coverage.homes < 1) warnings.push('More housing is needed.');
  if (coverage.food < .95) warnings.push('Food production depends on imports.');
  if (coverage.water < .95) warnings.push('Water systems need expansion.');
  if (coverage.health < .95) warnings.push('Healthcare capacity is stretched.');
  if (coverage.power < .95) warnings.push('Power shortages slow the campus.');
  if (coverage.transit < .95) warnings.push('Transit capacity limits productivity.');
  return { ...totals, draw, counts, people, cohorts, workers, staffing, operating, pending, coverage, selfSufficiency, quality, science, researchRate, securityCoverage, protection: clamp(protection), attraction, productiveIndustry: industry, productiveCreative: creative, effectiveCompute: compute, learners, revenue, expenses, net: revenue - expenses, warnings };
}
export function marketState(s, sector) {
  const def = SECTORS[sector], year = yearOf(s) + (s.day % 365) / 365;
  const acceleration = Math.min(14, s.world.divergence * .075 + (s.science.completed.includes('networks') ? 1.5 : 0));
  const effectiveYear = year + acceleration;
  const readiness = clamp(.7 + (effectiveYear - def.boom + 5) * .075, .45, 1.9);
  const wave = Math.exp(-(((effectiveYear - def.boom - 2) / 4) ** 2));
  const bust = ['software', 'computing', 'games'].includes(sector) ? Math.exp(-(((effectiveYear - 2001) / 1.2) ** 2)) : 0;
  const multiplier = readiness * (1 + wave * .5) * (1 - bust * .3);
  const status = bust > .45 ? 'Correction' : wave > .5 ? 'Expansion' : effectiveYear < def.boom ? 'Early market' : 'Established';
  const confidence = yearOf(s) >= 2026 ? 0 : clamp(1 - s.world.divergence / 120 - Math.max(0, year - 1990) / 85, .08, .98);
  return { year, effectiveYear, acceleration, readiness, wave, bust, multiplier, status, confidence };
}
export function ventureMetrics(s, v) {
  const def = SECTORS[v.sector], market = marketState(s, v.sector);
  const crew = s.studio.crew.filter(p => p.role === def.skills).length;
  const roomBonus = s.studio.rooms.some(r => STUDIO_ROOMS[r.type].sector === v.sector) ? 1.15 : 1;
  const techBonus = 1 + s.science.completed.length * .045;
  const rivalry = 1 / (1 + (s.world.rivals - 1) * .24);
  const gross = def.income * 2.65 ** (v.level - 1) * market.multiplier * techBonus * roomBonus * (1 + Math.min(.3, crew * .035)) * rivalry;
  const revenue = v.progress >= 1 ? gross : 0;
  const expenses = v.progress >= 1 ? gross * (.22 + v.level * .012) : def.income * .03;
  return { revenue, expenses, net: revenue - expenses, market, nextCost: Math.round(def.cost * 2.9 ** v.level), remoteLearners: v.sector === 'education' && v.progress >= 1 ? Math.floor(300 * 2.45 ** (v.level - 1) * market.readiness) : 0 };
}
export function metrics(s) {
  const studio = studioMetrics(s), campuses = s.campuses.map(c => ({ id: c.id, ...campusMetrics(s, c) }));
  const ventures = s.ventures.map(v => ({ id: v.id, ...ventureMetrics(s, v) }));
  const sum = key => campuses.reduce((n, c) => n + (c[key] || 0), 0);
  const people = sum('people');
  const science = studio.research + sum('science');
  const retained = Object.values(s.science.decisions).filter(v => v === 'retain').length;
  const licenses = s.science.completed.reduce((n, id) => n + (s.science.decisions[id] === 'license' ? technology(id).cost * .001 : 0), 0);
  const income = ventures.reduce((n, v) => n + v.revenue, 0) + sum('revenue') + licenses;
  const expenses = ventures.reduce((n, v) => n + v.expenses, 0) + sum('expenses') + studio.upkeep + s.debt * .0005;
  const remoteLearners = ventures.reduce((n, v) => n + v.remoteLearners, 0);
  const learners = sum('learners') + remoteLearners;
  const influence = clamp(Math.sqrt(people) * .13 + s.science.completed.length * 3 + Math.log10(Math.max(1, income)) * 4 + Math.sqrt(learners) * .06 + Math.sqrt(s.stats.graduates) * .03, 0, 100);
  const protection = people ? campuses.reduce((n, c) => n + c.people * c.protection, 0) / people : .35;
  const researchRate = ((s.founder.focus === 'research' ? 2.4 : .8) + studio.research * .65 + sum('researchRate')) * (1 + retained * .08) * (s.science.completed.includes('agi') ? 1.6 : 1);
  const portfolio = Object.entries(s.world.holdings).reduce((n, [sector, h]) => n + h.units * s.world.indices[sector], 0);
  const maxVentureLevel = Math.min(8, 1 + Math.floor(s.studio.crew.length / 3) + Math.floor(people / 2200));
  const largeCities = campuses.filter(c => c.people >= 10000).length;
  const independentCities = campuses.filter(c => c.people >= 10000 && c.selfSufficiency >= 95).length;
  return { studio, campuses, ventures, people, science, research: science, researchRate, industry: studio.industry + sum('productiveIndustry'), compute: sum('effectiveCompute'), education: studio.education + sum('education'), power: sum('power'), health: sum('health'),
    learners, remoteLearners, income, expenses, net: income - expenses, licenses, influence, protection, portfolio, netWorth: s.cash + portfolio - s.debt,
    maxVentureLevel, largeCities, independentCities, largestCity: Math.max(0, ...campuses.map(c => c.people)),
    wellbeing: people ? campuses.reduce((n, c) => n + c.people * s.campuses.find(x => x.id === c.id).wellbeing, 0) / people : 80,
    stage: independentCities >= 2 ? 'Civilization' : largeCities ? 'Arcology network' : people >= 1000 ? 'City building' : s.campuses.length ? 'Institution' : s.ventures.length ? 'Enterprise' : 'A second beginning',
  };
}
export function evidenceRate(s, t, m = metrics(s)) {
  // More laboratories accelerate a program up to its irreducible experimental cycle.
  return Math.min(m.researchRate, t.evidence / t.minDays);
}
export function researchRequirements(s, t, m = metrics(s)) {
  const issues = [];
  for (const id of t.prereqs) if (!s.science.completed.includes(id)) issues.push(`Complete ${technology(id).name}`);
  for (const [key, need] of Object.entries(t.requires)) if ((m[key] || 0) + 1e-6 < need) issues.push(`${Math.floor(m[key] || 0).toLocaleString('en-US')} / ${need.toLocaleString('en-US')} ${key === 'research' ? 'working researchers' : key}`);
  return issues;
}
export const currentEra = s => [...ERAS].reverse().find(e => yearOf(s) >= e.year) || ERAS[0];
