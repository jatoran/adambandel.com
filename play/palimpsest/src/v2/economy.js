import { DISTRICTS, SECTORS, EDUCATION, CHARTERS, CULTURES, SITES, MILESTONES, OBJECTIVES, ERAS, technology, yearOf } from './catalog.js';
import { clamp, random, notify, earn, spend } from './model.js';
import { metrics, campusMetrics, marketState, researchRequirements, evidenceRate } from './metrics.js';

export function objectiveProgress(s, id, m = metrics(s)) {
  if (id === 'intelligence') return { done: s.science.completed.includes('superintelligence'), progress: s.science.completed.includes('superintelligence') ? 1 : s.science.completed.length / 12 };
  if (id === 'civilization') return { done: s.science.completed.includes('superintelligence') && m.independentCities >= 2, progress: Math.min(1, (m.independentCities / 2 + (s.science.completed.includes('superintelligence') ? 1 : 0)) / 2) };
  if (id === 'education') return { done: m.learners >= 50000 && m.influence >= 80, progress: Math.min(1, Math.min(m.learners / 50000, m.influence / 80)) };
  if (id === 'industry') { const majors = s.ventures.filter(v => v.level >= 5 && v.progress >= 1).length; return { done: m.income * 30 >= 100000000 && majors >= 3 && m.influence >= 80, progress: Math.min(1, m.income * 30 / 100000000, majors / 3, m.influence / 80) }; }
  return { done: false, progress: 0 };
}
export function milestoneValue(s, id, m = metrics(s)) {
  const goal = MILESTONES.find(g => g.id === id);
  return ({ earned: s.stats.earned, ventures: s.ventures.filter(v => v.progress >= 1).length, campuses: s.campuses.length, largestCity: m.largestCity, largeCities: m.largeCities, learners: m.learners, intelligence: s.science.completed.includes('superintelligence') ? 1 : 0 })[goal?.metric] || 0;
}
export function advanceDay(s) {
  const before = metrics(s);
  // Whole-day domain updates make a fast-forward identical to consecutive ordinary days.
  for (const v of s.ventures) if (v.progress < 1) {
    const def = SECTORS[v.sector], crew = s.studio.crew.filter(p => p.role === def.skills).length;
    v.progress = Math.min(1, v.progress + (1 + crew * .12) / (def.development + (v.level - 1) * 5));
    if (v.progress >= 1) notify(s, `${def.name} enterprise is live`, `Your level ${v.level} operation now earns recurring income.`, 'enterprise');
  }
  for (const c of s.campuses) {
    for (const d of c.districts) if (d.progress < 1) {
      d.progress = Math.min(1, d.progress + (s.science.completed.includes('robotics') ? 1.6 : 1) / DISTRICTS[d.type].days);
      if (d.progress >= 1) notify(s, `${DISTRICTS[d.type].name} operational`, `${c.name}, deck ${d.floor + 1}.`, 'construction');
    }
    const cm = campusMetrics(s, c), ed = EDUCATION[c.education], site = SITES.find(site => site.id === c.site);
    const coverageMean = Object.values(cm.coverage).reduce((a, b) => a + b, 0) / Object.values(cm.coverage).length;
    const target = 45 + coverageMean * 35 + CHARTERS[c.charter].wellbeing + CULTURES[c.culture].wellbeing + (c.living === 'generous' ? 8 : 0) - (c.access === 'sealed' ? 5 : 0) - (s.cash < 0 ? 18 : 0);
    c.wellbeing = clamp(c.wellbeing + (target - c.wellbeing) * .018, 0, 100);
    c.training = clamp(c.training + (cm.learners / Math.max(1, c.residents) * ed.quality - .12) * .00035, .8, 1.65);
    const graduates = cm.learners / 730 * ed.graduates * (s.founder.focus === 'education' ? 1.2 : 1);
    c.graduates += graduates; s.stats.graduates += graduates;
    if (Math.floor(s.day) % 30 === 0) {
      const available = Math.max(0, Math.floor(Math.min(cm.housing, 1000000) - c.residents));
      const attraction = Math.floor((35 + c.residents * .045 + s.prestige * 1.5) * site.migration * c.wellbeing / 80 * cm.attraction);
      const arrivals = Math.min(available, Math.max(0, attraction));
      if (c.wellbeing >= 50 && s.cash > arrivals * 35 && arrivals) { c.residents += arrivals; spend(s, arrivals * 35); s.stats.migrated += arrivals; }
      if (c.wellbeing < 35) { const leaving = Math.min(c.residents - 20, Math.ceil(c.residents * .025)); c.residents -= Math.max(0, leaving); if (leaving > 0) notify(s, 'Residents are leaving', `${c.name} needs better services and living conditions.`, 'warning'); }
    }
  }
  const m = metrics(s);
  earn(s, m.income); spend(s, m.expenses);
  if (s.project) {
    const def = SECTORS[s.project.sector];
    const staff = s.studio.crew.filter(p => p.role === def.skills).length;
    s.project.remaining = Math.max(0, s.project.remaining - (1 + staff * .1 + (s.founder.focus === 'enterprise' ? .2 : 0)));
    if (s.project.remaining <= 0) {
      const payment = Math.round(def.reward * (1 + staff * .12) * (s.science.completed.includes('digital') ? 1.2 : 1));
      earn(s, payment); s.stats.contracts++; s.prestige += .15;
      if (!s.studio.automate || s.stats.contracts % 12 === 0) notify(s, 'Commission delivered', `${def.name}: $${payment.toLocaleString('en-US')} earned.`, 'money');
      s.project = null;
    }
  }
  const t = technology(s.science.active);
  if (t && !researchRequirements(s, t, m).length) {
    s.science.progress[t.id] += evidenceRate(s, t, m);
    if (s.science.progress[t.id] >= t.evidence) {
      s.science.progress[t.id] = t.evidence; s.science.completed.push(t.id); s.science.active = null;
      s.prestige += t.lead * 2; s.world.divergence = clamp(s.world.divergence + t.lead * .7, 0, 100);
      notify(s, `Breakthrough: ${t.name}`, 'Decide whether to license the technology, publish it, or retain the advantage.', 'breakthrough');
    }
  }
  s.world.influence = m.influence;
  const published = Object.values(s.science.decisions).filter(choice => choice === 'publish').length;
  s.world.divergence = clamp(s.world.divergence + m.income / 150000000 + s.science.completed.length * .0007 * (1 - m.protection * .7) + published * .002, 0, 100);
  s.world.rivals = 1 + Math.max(0, yearOf(s) - 1990) * .05 + s.world.divergence * .004 * (1 - m.protection * .75) + published * .04;
  for (const sector of Object.keys(SECTORS)) {
    const market = marketState(s, sector);
    const drift = .00028 + market.wave * .0013 - market.bust * .00165;
    const uncertainty = (random(s) - .5) * (.014 + s.world.divergence * .00007);
    s.world.indices[sector] = clamp(s.world.indices[sector] * Math.exp(drift + uncertainty), .1, 10000000);
  }
  const era = [...ERAS].reverse().find(e => yearOf(s) >= e.year) || ERAS[0];
  if (era.year !== s.world.era) { s.world.era = era.year; notify(s, era.name, era.description, 'history'); }
  if (Math.floor(s.day) % 30 === 0) {
    s.history.push({ day: Math.floor(s.day), cash: s.cash, people: m.people, income: m.income * 30, expenses: m.expenses * 30, divergence: s.world.divergence, influence: m.influence });
    if (s.history.length > 240) s.history.shift();
  }
  for (const goal of MILESTONES) if (!s.milestones.includes(goal.id) && milestoneValue(s, goal.id, m) >= goal.target) { s.milestones.push(goal.id); s.prestige += 3; notify(s, goal.name, goal.description, 'milestone'); }
  for (const id of Object.keys(OBJECTIVES)) if (!s.achieved.includes(id) && objectiveProgress(s, id, m).done) { s.achieved.push(id); notify(s, OBJECTIVES[id].name, 'Objective achieved. Your institutions continue to shape the world.', 'achievement'); }
  if (s.cash < 0 && Math.floor(s.day) % 30 === 0) notify(s, 'Operating deficit', 'Suspend unneeded districts, sell investments, or grow profitable enterprises. Free commissions remain available.', 'warning');
  return before;
}
