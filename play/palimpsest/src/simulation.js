import { VERSION, GRID, DAY_SECONDS, FLOORS, ROOMS, TECHS, ROLES, FIRST_NAMES, LAST_NAMES, TRAITS, EVENTS, MILESTONES, techById } from './data.js';

export const clamp = (n, min, max) => Math.max(min, Math.min(max, n));
export const indexOf = (x, y) => y * GRID.width + x;
export const inBounds = (x, y) => Number.isInteger(x) && Number.isInteger(y) && x >= 0 && y >= 0 && x < GRID.width && y < GRID.height;
export function random(state) {
  state.seed = (Math.imul(1664525, state.seed) + 1013904223) >>> 0;
  return state.seed / 4294967296;
}
function nextId(s, prefix) { return `${prefix}-${s.nextId++}`; }
function person(s, role, starting = false) {
  const id = nextId(s, 'person');
  const n = s.nextId;
  return { id, name: `${FIRST_NAMES[n % FIRST_NAMES.length]} ${LAST_NAMES[(n * 7) % LAST_NAMES.length]}`, role, skill: Math.round(46 + random(s) * 35), trait: TRAITS[Math.floor(random(s) * TRAITS.length)].id, tier: 1, clearance: 1, morale: 82, training: 0, joined: Math.floor(s.day), seed: Math.floor(random(s) * 10000), fee: starting ? 0 : Math.round(2200 + random(s) * 3000), floor: 0 };
}
function digRect(floor, x, y, w, h) { for (let yy = y; yy < y + h; yy++) for (let xx = x; xx < x + w; xx++) floor.tiles[indexOf(xx, yy)] = 1; }
function addRoom(s, type, x, y, floor = 0) {
  const r = { id: nextId(s, 'room'), type, x, y, floor, rotation: 0, progress: 1, level: 1, enabled: true };
  s.rooms.push(r);
  const def = ROOMS[type];
  digRect(s.floors[floor], x, y, def.w, def.h);
  return r;
}
export function createGame(seed = 19902026) {
  const s = {
    version: VERSION, seed, nextId: 1, day: 0, cash: 98000, prestige: 12, exposure: 8, moraleBoost: 0,
    floors: FLOORS.map(f => ({ id: f.id, unlocked: f.id === 0, tiles: Array(GRID.width * GRID.height).fill(0) })),
    rooms: [], people: [], candidates: [], activeResearch: 'compression', research: {}, completed: [], decisions: {},
    policies: { culture: 'balanced', security: 'standard', living: 'comfortable' },
    milestones: [], notifications: [], event: null, eventCounter: 0, loans: 0, lastLoanDay: -30, debt: 0,
    stats: { earned: 0, spent: 0, experiments: 0, built: 0, hired: 0 }, victory: false, tutorialDismissed: false,
  };
  for (const t of TECHS) s.research[t.id] = 0;
  digRect(s.floors[0], 5, 4, 21, 17);
  digRect(s.floors[0], 13, 0, 2, 4);
  addRoom(s, 'lab', 6, 5);
  addRoom(s, 'workshop', 16, 5);
  addRoom(s, 'generator', 22, 5);
  addRoom(s, 'cooling', 22, 9);
  addRoom(s, 'core', 13, 10);
  addRoom(s, 'housing', 6, 14);
  addRoom(s, 'commons', 16, 14);
  addRoom(s, 'garden', 21, 15);
  for (const [role, count] of Object.entries({ scientist: 5, engineer: 3, technician: 3, scholar: 3 })) for (let i = 0; i < count; i++) s.people.push(person(s, role, true));
  refreshCandidates(s);
  notify(s, 'Welcome to 1990', 'Your founding team is ready. A smaller world is already in research.', 'research');
  return s;
}
export function notify(s, title, body, kind = 'info') {
  s.notifications.unshift({ id: nextId(s, 'notice'), day: Math.floor(s.day), title, body, kind });
  s.notifications = s.notifications.slice(0, 80);
}
function refreshCandidates(s) {
  s.candidates = ['scientist', 'engineer', 'technician', 'scholar', 'scientist', 'engineer'].map(r => person(s, r));
}
export function dimensions(room) {
  const d = ROOMS[room.type];
  return room.rotation ? { w: d.h, h: d.w } : { w: d.w, h: d.h };
}
export function roomAt(s, floor, x, y) {
  return s.rooms.find(r => { const d = dimensions(r); return r.floor === floor && x >= r.x && x < r.x + d.w && y >= r.y && y < r.y + d.h; });
}
export function connectedTiles(s, floorId) {
  const f = s.floors[floorId];
  const found = new Set();
  if (!f?.unlocked) return found;
  const core = s.rooms.find(r => r.type === 'core' && r.floor === floorId);
  if (!core) return found;
  const first = indexOf(core.x, core.y);
  const queue = [first];
  found.add(first);
  for (let i = 0; i < queue.length; i++) {
    const idx = queue[i]; const x = idx % GRID.width; const y = Math.floor(idx / GRID.width);
    for (const [xx, yy] of [[x-1,y],[x+1,y],[x,y-1],[x,y+1]]) {
      const n = indexOf(xx, yy);
      if (inBounds(xx, yy) && f.tiles[n] && !found.has(n)) { found.add(n); queue.push(n); }
    }
  }
  return found;
}
export function findPath(s, floorId, from, to) {
  if (!inBounds(from.x, from.y) || !inBounds(to.x, to.y)) return [];
  const f = s.floors[floorId]; const start = indexOf(from.x, from.y); const end = indexOf(to.x, to.y);
  if (!f || !f.tiles[start] || !f.tiles[end]) return [];
  const previous = new Int32Array(GRID.width * GRID.height).fill(-1);
  const queue = [start]; previous[start] = start;
  for (let i = 0; i < queue.length && previous[end] === -1; i++) {
    const idx = queue[i]; const x = idx % GRID.width; const y = Math.floor(idx / GRID.width);
    for (const [xx, yy] of [[x+1,y],[x,y+1],[x-1,y],[x,y-1]]) {
      const n = indexOf(xx, yy);
      if (inBounds(xx, yy) && f.tiles[n] && previous[n] === -1) { previous[n] = idx; queue.push(n); }
    }
  }
  if (previous[end] === -1) return [];
  const route = []; let at = end;
  while (at !== start) { route.push({ x: at % GRID.width, y: Math.floor(at / GRID.width) }); at = previous[at]; }
  return route.reverse();
}
export function metrics(s) {
  const connections = s.floors.map(f => connectedTiles(s, f.id));
  const connected = r => connections[r.floor].has(indexOf(r.x, r.y));
  const operational = s.rooms.filter(r => r.progress >= 1 && r.enabled && connected(r));
  const counts = {};
  let power = 0, powerUsed = 0, cooling = 0, coolingUsed = 0, beds = 0, amenities = 0, upkeep = 0;
  for (const r of operational) {
    const d = ROOMS[r.type]; const mult = 1 + (r.level - 1) * .4;
    counts[r.type] = (counts[r.type] || 0) + 1;
    if (d.power < 0) power -= d.power * mult; else powerUsed += d.power * mult;
    if (d.cooling < 0) cooling -= d.cooling * mult; else coolingUsed += d.cooling * mult;
    beds += Math.floor((d.beds || 0) * mult);
    amenities += (d.amenity || 0) * mult;
  }
  for (const r of s.rooms) if (r.progress >= 1 && r.enabled) upkeep += ROOMS[r.type].upkeep * (1 + (r.level - 1) * .35);
  const roles = Object.fromEntries(Object.keys(ROLES).map(role => [role, s.people.filter(p => p.role === role).length]));
  const payroll = s.people.reduce((n, p) => n + ROLES[p.role].salary * (1 + (p.tier - 1) * .25), 0);
  const comfortCost = s.policies.living === 'generous' ? s.people.length * 55 : s.people.length * 20;
  const securityCost = s.policies.security === 'strict' ? 450 : s.policies.security === 'open' ? 0 : 150;
  const licenses = s.completed.reduce((n, id) => n + (s.decisions[id] === 'license' ? techById(id).income : 0), 0);
  const consulting = 2600 + Math.min(s.prestige, 200) * 4;
  const income = licenses + consulting;
  const expenses = upkeep + payroll + comfortCost + securityCost + s.debt * .002;
  const morale = s.people.length ? s.people.reduce((n,p) => n + p.morale, 0) / s.people.length : 50;
  const powerRatio = powerUsed > 0 ? Math.min(1, power / powerUsed) : 1;
  const coolingRatio = coolingUsed > 0 ? Math.min(1, cooling / coolingUsed) : 1;
  const maintenance = Math.min(1, (roles.technician * 5 + 6 + (s.completed.includes('robotics') ? operational.length * .2 : 0)) / Math.max(1, operational.length));
  const efficiency = Math.min(powerRatio, coolingRatio) * (.65 + maintenance * .35) * (.45 + morale / 180);
  const scienceCapacity = operational.filter(r => r.type === 'lab').reduce((n,r) => n + ROOMS.lab.slots * (1 + (r.level - 1) * .4), 0);
  const engineeringCapacity = operational.filter(r => r.type === 'workshop').reduce((n,r) => n + ROOMS.workshop.slots * (1 + (r.level - 1) * .4), 0);
  const scientists = Math.min(roles.scientist, Math.floor(scienceCapacity));
  const engineers = Math.min(roles.engineer, Math.floor(engineeringCapacity));
  const avgSkill = s.people.filter(p => p.role === 'scientist').reduce((n,p) => n + p.skill, 0) / Math.max(1, roles.scientist);
  const culture = s.policies.culture === 'open' ? 1.2 : s.policies.culture === 'intensive' ? 1.35 : 1;
  const retained = Object.values(s.decisions).filter(d => d === 'retain').length;
  const researchRate = scientists * (.52 + avgSkill / 150) * efficiency * culture * (1 + retained * .06 + (counts.academy || 0) * .04);
  const warnings = [];
  if (powerRatio < 1) warnings.push('Power demand exceeds generation. Build a power station.');
  if (coolingRatio < 1) warnings.push('Cooling is overloaded. Build a cooling plant.');
  if (beds < s.people.length) warnings.push('Residents need more housing.');
  if (amenities < s.people.length) warnings.push('Build a commons or garden to improve campus life.');
  if (maintenance < 1) warnings.push('Hire technicians to maintain the expanding campus.');
  if (morale < 50) warnings.push('Low morale is slowing research. Improve living conditions.');
  if (s.exposure > 65) warnings.push('Exposure is high. Add security or tighten access.');
  return { operational, connected, counts, roles, power, powerUsed, cooling, coolingUsed, beds, amenities, upkeep, payroll, licenses, consulting, income, expenses, net: income - expenses, morale, efficiency, researchRate, scientists, engineers, scienceCapacity, engineeringCapacity, warnings };
}
export function researchRequirements(s, tech, m = metrics(s)) {
  const issues = [];
  for (const id of tech.prereqs) if (!s.completed.includes(id)) issues.push(`Complete ${techById(id).name}`);
  for (const [type, count] of Object.entries(tech.rooms)) if ((m.counts[type] || 0) < count) issues.push(`${count} operational ${ROOMS[type].name.toLowerCase()}${count > 1 ? 's' : ''}`);
  if (m.scientists < tech.scientists) issues.push(`${tech.scientists} scientists with laboratory workstations (${m.scientists} available)`);
  if (m.engineers < tech.engineers) issues.push(`${tech.engineers} engineers with workshop stations (${m.engineers} available)`);
  if (tech.clearance) {
    const cleared = role => s.people.filter(p=>p.role===role&&p.clearance>=tech.clearance).length;
    if(cleared('scientist')<tech.scientists)issues.push(`${tech.scientists} scientists with clearance ${tech.clearance} (grant access in People)`);
    if(cleared('engineer')<tech.engineers)issues.push(`${tech.engineers} engineers with clearance ${tech.clearance} (grant access in People)`);
  }
  if (m.power < m.powerUsed) issues.push('Sufficient power generation');
  if (m.cooling < m.coolingUsed) issues.push('Sufficient cooling');
  return issues;
}
export function placement(s, type, floorId, x, y, rotation = 0) {
  const d = ROOMS[type];
  if (!Object.hasOwn(ROOMS,type) || type === 'core') return { ok: false, error: 'Choose a room from the construction catalog.' };
  if (!s.floors[floorId]?.unlocked) return { ok: false, error: 'This level has not been unlocked.' };
  if (d.unlock && !s.completed.includes(d.unlock)) return { ok: false, error: `Research ${techById(d.unlock).name} first.` };
  const w = rotation ? d.h : d.w; const h = rotation ? d.w : d.h;
  if (!inBounds(x,y) || !inBounds(x+w-1,y+h-1)) return { ok: false, error: 'Keep the room inside the excavation boundary.' };
  if (s.cash < d.cost) return { ok: false, error: 'Insufficient funds for this room.' };
  for (let yy=y; yy<y+h; yy++) for (let xx=x; xx<x+w; xx++) {
    if (roomAt(s,floorId,xx,yy)) return { ok: false, error: 'This footprint overlaps another room.' };
    if (!s.floors[floorId].tiles[indexOf(xx,yy)]) return { ok: false, error: 'Excavate the entire footprint first (E).' };
  }
  const connected = connectedTiles(s, floorId);
  if (!connected.has(indexOf(x,y))) return { ok: false, error: 'Excavate a corridor connecting this site to the lift.' };
  return { ok: true, w, h };
}
const fail = error => ({ ok: false, error });
export function command(s, action) {
  if (!action || typeof action.type !== 'string') return fail('Invalid command.');
  const m = metrics(s);
  switch (action.type) {
    case 'build': {
      const valid = placement(s, action.room, action.floor, action.x, action.y, action.rotation || 0);
      if (!valid.ok) return valid;
      const def = ROOMS[action.room];
      s.cash -= def.cost; s.stats.spent += def.cost; s.stats.built++;
      const r = { id: nextId(s,'room'), type: action.room, floor: action.floor, x: action.x, y: action.y, rotation: action.rotation ? 1 : 0, level: 1, progress: 0, enabled: true };
      s.rooms.push(r);
      notify(s, 'Construction authorized', `${def.name} is being fitted out.`, 'build');
      return { ok: true, roomId: r.id };
    }
    case 'excavate': {
      const floor = s.floors[action.floor];
      if (!floor?.unlocked || !inBounds(action.x, action.y)) return fail('Choose a tile on an unlocked floor.');
      if (floor.tiles[indexOf(action.x,action.y)]) return fail('This tile is already excavated.');
      if (s.cash < 120) return fail('Excavation costs $120 per tile.');
      const neighbor = [[action.x-1,action.y],[action.x+1,action.y],[action.x,action.y-1],[action.x,action.y+1]].some(([x,y]) => inBounds(x,y) && floor.tiles[indexOf(x,y)]);
      if (!neighbor) return fail('Excavate outward from an existing corridor.');
      floor.tiles[indexOf(action.x,action.y)] = 1; s.cash -= 120; s.stats.spent += 120;
      return { ok: true };
    }
    case 'upgrade': {
      const r = s.rooms.find(r => r.id === action.id);
      if (!r || r.type === 'core') return fail('This room cannot be upgraded.');
      if (r.progress < 1) return fail('Finish construction before upgrading.');
      if (r.level >= 3) return fail('This room is already at its highest tier.');
      const cost = Math.round(ROOMS[r.type].cost * .65 * r.level);
      if (s.cash < cost) return fail('Insufficient funds for this upgrade.');
      s.cash -= cost; s.stats.spent += cost; r.level++;
      notify(s, 'A higher standard', `${ROOMS[r.type].name} upgraded to tier ${r.level}.`, 'build');
      return { ok: true };
    }
    case 'toggle-room': {
      const r = s.rooms.find(r => r.id === action.id);
      if (!r || r.type === 'core') return fail('The founder interface must remain active.');
      r.enabled = !r.enabled; return { ok: true };
    }
    case 'dismantle': {
      const r = s.rooms.find(r => r.id === action.id);
      if (!r || r.type === 'core') return fail('The central interface cannot be dismantled.');
      const bedsLost = (ROOMS[r.type].beds || 0) * (1 + (r.level-1)*.4);
      if (bedsLost && m.beds - bedsLost < s.people.length) return fail('Provide replacement homes before dismantling occupied residences.');
      s.cash += Math.round(ROOMS[r.type].cost * .4); s.rooms = s.rooms.filter(x => x.id !== r.id);
      notify(s, 'Space reclaimed', `${ROOMS[r.type].name} dismantled. 40% of its original cost recovered.`, 'build');
      return { ok: true };
    }
    case 'research': {
      const t = techById(action.id);
      if (!t) return fail('Unknown research program.');
      if (s.completed.includes(t.id)) return fail('This program is already complete.');
      const problems = researchRequirements(s,t,m);
      if (problems.length) return fail(problems[0]);
      if (s.activeResearch === t.id) return { ok: true };
      const started = s.research[t.id] > 0;
      if (!started && s.cash < t.cost) return fail('Insufficient funds to commission this program.');
      if (!started) { s.cash -= t.cost; s.stats.spent += t.cost; s.research[t.id] = .001; }
      s.activeResearch = t.id;
      notify(s,'Program commissioned',t.name,'research');
      return { ok: true };
    }
    case 'decide': {
      const t = techById(action.id);
      if (!t || !s.completed.includes(t.id) || s.decisions[t.id]) return fail('No decision is pending for this program.');
      if (!['license','publish','retain'].includes(action.choice)) return fail('Choose license, publish, or retain.');
      s.decisions[t.id] = action.choice;
      if (action.choice === 'license') { s.cash += t.reward; s.stats.earned += t.reward; s.exposure += 6; }
      if (action.choice === 'publish') { s.cash += t.reward * .6; s.stats.earned += t.reward * .6; s.prestige += t.prestige; s.exposure = Math.max(0,s.exposure-3); s.moraleBoost += 4; }
      if (action.choice === 'retain') { s.exposure = Math.max(0,s.exposure-5); s.moraleBoost += 2; }
      notify(s, action.choice === 'license' ? 'A new source of income' : action.choice === 'publish' ? 'Knowledge shared' : 'An advantage preserved', t.name, 'research');
      return { ok: true };
    }
    case 'hire': {
      const p = s.candidates.find(p => p.id === action.id);
      if (!p) return fail('This applicant is no longer available.');
      if (s.people.length >= m.beds) return fail('Build or upgrade residences before hiring more people.');
      if (s.cash < p.fee) return fail('Insufficient funds for the relocation package.');
      if (s.people.length >= 180) return fail('This campus has reached its 180-resident capacity.');
      s.cash -= p.fee; s.stats.spent += p.fee; s.stats.hired++;
      p.joined = Math.floor(s.day); s.people.push(p); s.candidates = s.candidates.filter(x => x.id !== p.id);
      notify(s,'Welcome to the institute',`${p.name} joined as a ${ROLES[p.role].name.toLowerCase()}.`,'people');
      return { ok: true };
    }
    case 'promote': {
      const p = s.people.find(p => p.id === action.id);
      if (!p || p.tier >= 3) return fail('This resident is already at the highest living tier.');
      const cost = p.tier * 1800;
      if (s.cash < cost) return fail('Insufficient funds for the living-tier upgrade.');
      s.cash -= cost; s.stats.spent += cost; p.tier++; p.morale = clamp(p.morale+12,0,100);
      return { ok: true };
    }
    case 'clearance': {
      const p = s.people.find(p => p.id === action.id);
      if (!p) return fail('Resident not found.');
      p.clearance = p.clearance >= 3 ? 1 : p.clearance+1; return { ok: true };
    }
    case 'retrain': {
      const p = s.people.find(p => p.id === action.id);
      if (!p || !Object.hasOwn(ROLES,action.role)) return fail('Choose a valid resident and role.');
      if (p.role === action.role) return fail('This resident already holds that role.');
      if (!m.counts.academy) return fail('Build an academy before retraining residents.');
      if (s.cash < 2500) return fail('Retraining costs $2,500.');
      s.cash -= 2500; s.stats.spent += 2500; p.role = action.role; p.skill = Math.max(35,p.skill-12); p.training = 0;
      return { ok: true };
    }
    case 'policy': {
      const options = { culture:['balanced','open','intensive'],security:['open','standard','strict'],living:['comfortable','generous'] };
      if (!options[action.policy]?.includes(action.value)) return fail('Unknown institutional policy.');
      s.policies[action.policy] = action.value; return { ok: true };
    }
    case 'event': {
      if (!s.event) return fail('There is no pending event.');
      const e = EVENTS.find(e => e.id === s.event.id); const choice = e?.choices[action.choice];
      if (!choice) return fail('Choose a valid response.');
      const effect = choice.effect;
      if (effect.cash < 0 && s.cash < -effect.cash) return fail('Insufficient funds for that response.');
      s.cash += effect.cash || 0; s.prestige += effect.prestige || 0; s.exposure = clamp(s.exposure + (effect.exposure || 0),0,100); s.moraleBoost += effect.morale || 0;
      if (effect.research && s.activeResearch) s.research[s.activeResearch] += effect.research;
      notify(s,e.title,choice.text,'event'); s.event = null;
      return { ok: true };
    }
    case 'loan': {
      if (s.day - s.lastLoanDay < 30) return fail('A new bridge loan is available 30 days after the previous one.');
      s.cash += 40000; s.debt += 40000; s.lastLoanDay = s.day; s.loans++;
      notify(s,'Bridge financing secured','$40,000 received. Daily interest is 0.2% of the outstanding balance.','money');
      return { ok: true };
    }
    case 'repay': {
      const amount = Math.min(s.debt, 40000);
      if (!amount) return fail('The institute has no outstanding debt.');
      if (s.cash < amount) return fail('Insufficient funds to repay this balance.');
      s.cash -= amount; s.debt -= amount; return { ok: true };
    }
    case 'dismiss-tutorial': s.tutorialDismissed = true; return { ok: true };
    default: return fail('Unknown action.');
  }
}
function completeResearch(s, t) {
  s.research[t.id] = t.points; s.completed.push(t.id); s.activeResearch = null; s.prestige += t.prestige; s.stats.experiments++;
  notify(s, 'Breakthrough: ' + t.name, 'Decide whether to license, publish, or retain this technology.', 'breakthrough');
  for (const def of FLOORS) if (def.unlock === t.id && !s.floors[def.id].unlocked) {
    s.floors[def.id].unlocked = true;
    digRect(s.floors[def.id],11,8,9,10);
    addRoom(s,'core',13,10,def.id);
    notify(s,'A deeper future',`${def.label}: ${def.name} is ready for excavation.`,'build');
  }
  if (t.id === 'autonomy') { s.victory = true; notify(s,'A future of its own','The institute can now create knowledge beyond anything you brought from 2026. The campus remains yours to expand.','victory'); }
}
export function milestoneProgress(s, goal, m = metrics(s)) {
  switch (goal.metric) {
    case 'tech': return s.completed.length;
    case 'community': return m.counts.academy ? Math.min(s.people.length,m.beds) : 0;
    case 'floors': return new Set(m.operational.filter(r=>r.type!=='core').map(r=>r.floor)).size;
    case 'prestige': return s.prestige;
    case 'victory': return s.victory ? 1 : 0;
    default: return 0;
  }
}
function daily(s) {
  const m = metrics(s);
  s.cash += m.net; s.stats.earned += m.income; s.stats.spent += m.expenses;
  const housingPenalty = Math.max(0, s.people.length - m.beds) * 3;
  const amenityBonus = Math.min(10, m.amenities / Math.max(1,s.people.length) * 8);
  for (const p of s.people) {
    const traitBonus = p.trait === 'family' ? Math.min(5, m.beds / Math.max(1,s.people.length) * 3) : p.trait === 'ambitious' ? (p.tier-1) * 4 : p.trait === 'curious' && s.policies.culture === 'open' ? 5 : 0;
    const target = 65 + amenityBonus + (p.tier-1)*3 + traitBonus + s.moraleBoost - housingPenalty + (s.policies.living==='generous'?8:0) - (s.policies.culture==='intensive'?14:0) - (s.policies.security==='strict'?6:0) - (s.cash<0?18:0);
    p.morale = clamp(p.morale + (target-p.morale)*.1,0,100);
    p.skill = clamp(p.skill + (m.counts.academy ? .18 : .035),0,100);
    if (p.role === 'scholar' && m.counts.academy) {
      p.training += (p.trait==='curious'?1.3:1) * m.counts.academy;
      if (p.training >= 16) { p.role='scientist'; p.skill=Math.max(p.skill,65); notify(s,'A new generation',`${p.name} graduated from the academy and joined the scientific staff.`,'people'); }
    }
  }
  s.moraleBoost *= .94;
  const security = (m.counts.security || 0) * .45 + (s.policies.security==='strict'? .55 : s.policies.security==='standard'?.2:0);
  const visibility = s.completed.length * .03 + (s.policies.culture==='open'?.2:0) + (s.policies.security==='open'?.25:0);
  s.exposure = clamp(s.exposure+visibility-security,0,100);
  if (s.exposure > 80 && Math.floor(s.day)%10===0) { s.cash-=5000; notify(s,'An expensive distraction','Heightened scrutiny cost $5,000 in external reviews. Strengthen security.','warning'); }
  if (Math.floor(s.day)%7===0) refreshCandidates(s);
  if (Math.floor(s.day)%15===0 && !s.event) { const e = EVENTS[s.eventCounter++ % EVENTS.length]; s.event={id:e.id,day:Math.floor(s.day)}; }
  if (s.cash < -15000) {
    s.cash += 40000; s.debt += 40000; s.prestige = Math.max(0,s.prestige-8);
    notify(s,'Emergency stabilization','The board arranged a $40,000 bridge loan. Review daily expenses and license a discovery.','warning');
  }
  for (const goal of MILESTONES) if (!s.milestones.includes(goal.id) && milestoneProgress(s,goal,m)>=goal.target) {
    s.milestones.push(goal.id); s.cash+=goal.reward; s.stats.earned+=goal.reward;
    notify(s,goal.title,`Milestone achieved. A $${goal.reward.toLocaleString('en-US')} endowment has been received.`,'milestone');
  }
}
export function advance(s, seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return;
  let remaining = Math.min(seconds, DAY_SECONDS * 365);
  // Split at day boundaries so fast-forward and ordinary play produce the same economy.
  while (remaining > .0000001) {
    const toBoundary = (Math.floor(s.day + 1e-9) + 1 - s.day) * DAY_SECONDS;
    const slice = Math.min(remaining,Math.max(.000001,toBoundary));
    const days = slice / DAY_SECONDS; const previousDay = Math.floor(s.day + 1e-9);
    const m = metrics(s);
    for (const r of s.rooms) if (r.progress < 1 && m.connected(r)) {
      const before = r.progress;
      r.progress = Math.min(1, r.progress + days / ROOMS[r.type].buildDays * (s.completed.includes('automation')?1.5:1) * (s.completed.includes('robotics')?1.2:1) * (.7+Math.min(.6,m.roles.technician*.1)));
      if (before < 1 && r.progress >= 1) notify(s,'Room operational',`${ROOMS[r.type].name} is ready.`,'build');
    }
    const t = techById(s.activeResearch);
    if (t && !researchRequirements(s,t,m).length) {
      s.research[t.id] += m.researchRate * days;
      if (s.research[t.id] >= t.points) completeResearch(s,t);
    }
    s.day += days; remaining -= slice;
    if (Math.floor(s.day + 1e-9) > previousDay) { s.day = Math.round(s.day*1e9)/1e9; daily(s); }
  }
}

export function validateSave(input) {
  const bad = message => { throw new Error(message); };
  if (!input || typeof input !== 'object' || input.version !== VERSION) bad('Unsupported save version.');
  for (const key of ['day','cash','prestige','exposure','moraleBoost','debt','seed','nextId','loans','lastLoanDay','eventCounter']) if (!Number.isFinite(input[key])) bad(`Invalid ${key}.`);
  if (input.day<0 || input.day>1000000 || Math.abs(input.cash)>1e14 || input.debt<0 || input.exposure<0 || input.exposure>100 || !Number.isSafeInteger(input.nextId) || input.nextId<1) bad('Save values are outside supported limits.');
  if (!Array.isArray(input.floors) || input.floors.length!==FLOORS.length) bad('Invalid floor data.');
  input.floors.forEach((f,i)=>{ if (f.id!==i || typeof f.unlocked!=='boolean' || !Array.isArray(f.tiles) || f.tiles.length!==GRID.width*GRID.height || f.tiles.some(v=>v!==0&&v!==1)) bad('Invalid terrain.'); });
  if (!Array.isArray(input.rooms) || input.rooms.length>500) bad('Invalid rooms.');
  const ids = new Set(); const occupied = new Set();
  for (const r of input.rooms) {
    if (!Object.hasOwn(ROOMS,r.type) || typeof r.id!=='string' || ids.has(r.id) || !Number.isInteger(r.floor) || !input.floors[r.floor]?.unlocked || ![0,1].includes(r.rotation) || ![1,2,3].includes(r.level) || !Number.isFinite(r.progress) || r.progress<0 || r.progress>1 || typeof r.enabled!=='boolean') bad('Invalid room record.');
    if(r.type==='core'&&(!r.enabled||r.progress!==1||r.level!==1))bad('Invalid founder interface.');
    ids.add(r.id); const {w,h} = dimensions(r);
    if (!inBounds(r.x,r.y) || !inBounds(r.x+w-1,r.y+h-1)) bad('Room is outside map.');
    for(let y=r.y;y<r.y+h;y++) for(let x=r.x;x<r.x+w;x++){const key=`${r.floor}:${x}:${y}`;if(occupied.has(key)||!input.floors[r.floor].tiles[indexOf(x,y)])bad('Room footprint is invalid.');occupied.add(key);}
  }
  for(const f of input.floors) if(f.unlocked && input.rooms.filter(r=>r.floor===f.id&&r.type==='core').length!==1)bad('Every unlocked floor needs exactly one interface.');
  if (!Array.isArray(input.people)||input.people.length>180||!Array.isArray(input.candidates)||input.candidates.length>12)bad('Invalid population.');
  for(const p of [...input.people,...input.candidates]) {
    if(typeof p.id!=='string'||ids.has(p.id)||typeof p.name!=='string'||p.name.length>100||!Object.hasOwn(ROLES,p.role)||!TRAITS.some(t=>t.id===p.trait)||![1,2,3].includes(p.tier)||![1,2,3].includes(p.clearance))bad('Invalid resident.');
    ids.add(p.id);
    for(const k of ['skill','morale','training','seed','fee','joined'])if(!Number.isFinite(p[k])||p[k]<0)bad('Invalid resident attributes.');
    if(p.skill>100||p.morale>100)bad('Invalid resident attributes.');
  }
  if(!Array.isArray(input.completed)||input.completed.some(id=>!techById(id))||new Set(input.completed).size!==input.completed.length)bad('Invalid completed programs.');
  if(input.activeResearch!==null&&(!techById(input.activeResearch)||input.completed.includes(input.activeResearch)))bad('Invalid active program.');
  if(!input.research||TECHS.some(t=>!Number.isFinite(input.research[t.id])||input.research[t.id]<0))bad('Invalid research progress.');
  for(const id of input.completed){const t=techById(id);if(input.research[id]<t.points||t.prereqs.some(p=>!input.completed.includes(p)))bad('Inconsistent completed research.');}
  for(const f of FLOORS)if(input.floors[f.id].unlocked!==(f.unlock===null||input.completed.includes(f.unlock)))bad('Inconsistent floor unlocks.');
  if(!input.decisions||Object.entries(input.decisions).some(([id,value])=>!input.completed.includes(id)||!['license','publish','retain'].includes(value)))bad('Invalid research decisions.');
  if(!input.policies||!['balanced','open','intensive'].includes(input.policies.culture)||!['open','standard','strict'].includes(input.policies.security)||!['comfortable','generous'].includes(input.policies.living))bad('Invalid policy.');
  if(!Array.isArray(input.milestones)||input.milestones.some(id=>!MILESTONES.some(g=>g.id===id)))bad('Invalid milestones.');
  if(!Array.isArray(input.notifications)||input.notifications.length>80||input.notifications.some(n=>typeof n.id!=='string'||typeof n.title!=='string'||typeof n.body!=='string'||n.title.length>300||n.body.length>2000||!Number.isFinite(n.day)))bad('Invalid activity journal.');
  if(input.event!==null&&(!EVENTS.some(e=>e.id===input.event?.id)||!Number.isFinite(input.event.day)))bad('Invalid event.');
  if(typeof input.victory!=='boolean'||typeof input.tutorialDismissed!=='boolean'||!input.stats||['earned','spent','experiments','built','hired'].some(k=>!Number.isFinite(input.stats[k])||input.stats[k]<0))bad('Invalid campaign data.');
  if(input.victory!==input.completed.includes('autonomy'))bad('Inconsistent campaign completion.');
  for(const id of [...ids,...input.notifications.map(n=>n.id)]){const n=Number(id.split('-').at(-1));if(!Number.isSafeInteger(n)||n>=input.nextId||n<1)bad('Invalid entity sequence.');}
  // Deserialize to plain data. UI escapes all player-controlled strings.
  return JSON.parse(JSON.stringify(input));
}
