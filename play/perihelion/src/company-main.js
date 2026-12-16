import { CompanySim } from './company-sim.js';
import { CompanyRenderer, drawTemplate, drawOutpost } from './company-renderer.js';
import { RESOURCES, TEMPLATE } from './company-catalog.js';
import { Diagnostics } from './diagnostics.js';
import { AmbientAudio } from './audio.js';
import { loadCompany, saveCompany, encodeCompany, restoreCompany, COMPANY_SAVE_KEY } from './company-save.js';
import { center, WIDTH, HEIGHT, STOPS } from './megaworld.js';
import { SHIP_PHASES } from './industrial-sim.js';
import { CompanyHUD, COMPANY_FACILITIES, facilityAt, assignmentFor, dispatchAsset } from './company-hud.js';
import { createCompanyPanels } from './company-panels.js';

const $ = (id) => document.getElementById(id);
const diagnostics = new Diagnostics(),
  sim = new CompanySim({ diagnostics });
const loaded = loadCompany(sim),
  company = sim.company;
const renderer = new CompanyRenderer($('world'), sim),
  audio = new AmbientAudio();
const keys = new Set();
const hud = new CompanyHUD();
let filter = 'all',
  selection = null,
  paused = false,
  speed = 1;
let lastFrame = performance.now(),
  lastUI = 0,
  lastSave = 0,
  drag = null,
  exploring = false,
  toastTimer;
let saveBlocked = !!loaded.error;
const fmt = (n) => Math.round(n).toLocaleString();
const credits = (n) => `${fmt(n)} cr`;
const duration = (n) =>
  `${Math.max(0, Math.floor(n / 60))}:${String(Math.max(0, Math.floor(n % 60))).padStart(2, '0')}`;
const escape = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]
  );
const typing = () => ['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName);
const progress = (value) =>
  `<div class="progress"><span style="width:${Math.max(0, Math.min(100, value * 100))}%"></span></div>`;
const button = (label, action, id = '', cls = '', disabled = false) =>
  `<button class="${cls}" data-action="${action}" data-id="${escape(id)}" ${disabled ? 'disabled' : ''}>${label}</button>`;
const tag = (label, cls = '') => `<span class="tag ${cls}">${escape(label)}</span>`;
const recipe = (r) =>
  `<div class="recipe">${Object.entries(r)
    .map(
      ([g, q]) =>
        `<span class="${company.total(g, true) < q ? 'missing' : ''}">${q} ${RESOURCES[g].name}</span>`
    )
    .join('')}</div>`;
const fleetOptions = (predicate) =>
  company.state.fleet
    .filter((a) => a.status === 'idle' && a.condition >= 0.6 && predicate(a))
    .map((a) => `<option value="${a.id}">${escape(a.name)}</option>`)
    .join('');
const panels = createCompanyPanels({
  company,
  sim,
  hud,
  escape,
  fmt,
  credits,
  duration,
  button,
  tag,
  progress,
  recipe,
  getFilter: () => filter,
});
function toast(message, error = false) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  $('toast').classList.toggle('error', error);
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => ($('toast').hidden = true), 6500);
}
function setTab(next) {
  if (next === 'station' || next === 'galaxy') {
    setView(next);
    return;
  }
  rememberPanel();
  if (!hud.open(next)) return;
  keys.clear();
  renderUI(true);
  $('inspector').scrollTop = hud.scroll.get(hud.key) || 0;
  diagnostics.log('info', 'company-ui', 'department.open', {
    panel: hud.panel,
    view: hud.view,
    site: hud.site,
  });
}
function rememberPanel() {
  hud.scroll.set(hud.key, $('inspector').scrollTop);
}
function setView(view) {
  rememberPanel();
  if (!hud.switchView(view)) return;
  keys.clear();
  renderer.mode = hud.view;
  $('world-controls').hidden = hud.view !== 'station';
  $('local-chat').hidden = hud.view !== 'station' || !exploring;
  $('world-heading').innerHTML =
    hud.view === 'galaxy'
      ? '<div class="eyebrow">SOL REACH / LOGISTICS NETWORK</div><h1>Galaxy operations</h1><p>Select a site to inspect or assign a vessel.</p>'
      : '<div class="eyebrow">PERIHELION / LIVE STATION</div><h1>Your orbital shipworks</h1><p>Mint markers identify company facilities. Click to manage.</p>';
  renderer.resize();
  $('facility-tooltip').hidden = true;
  renderer.hoverFacility = null;
  document.querySelectorAll('[data-view]').forEach((b) => {
    b.classList.toggle('active', b.dataset.view === hud.view);
    b.setAttribute('aria-pressed', String(b.dataset.view === hud.view));
  });
  renderUI(true);
  $('inspector').scrollTop = hud.scroll.get(hud.key) || 0;
  diagnostics.log('info', 'company-ui', 'world.open', { view: hud.view, panel: hud.panel });
}
function selectSite(id, inspect = true) {
  if (!company.galaxy.site(id)) return;
  rememberPanel();
  hud.selectSite(id);
  renderer.selectedSite = id;
  if (inspect && hud.panel !== 'fleet') hud.open('overview');
  renderUI(true);
  if (hud.panel === 'overview') $('inspector').scrollTop = hud.scroll.get(hud.key) || 0;
  diagnostics.log('info', 'company-ui', 'site.selected', {
    site: id,
    panel: hud.panel,
    assignment: hud.assignment,
  });
}
function watch(id) {
  if (hud.view !== 'station') setView('station');
  const targets = {
    harbor: { x: 8160, y: 3800, zoom: 0.53 },
    shipyard: { x: 8630, y: 2250, zoom: 0.48 },
    freight: { ...center('freight'), zoom: 0.8 },
    expansion: { x: 9700, y: 6300, zoom: 0.4 },
  };
  renderer.focus(targets[id] || center(id), targets[id]?.zoom || 0.9);
}
function openFacility(facility) {
  renderer.hoverFacility = facility.id;
  selection = null;
  if (facility.id === 'foundry') hud.sections.supply = 'processing';
  if (facility.id === 'freight') hud.sections.supply = 'stock';
  if (facility.id === 'expansion') hud.sections.company = 'growth';
  setTab(facility.panel);
  diagnostics.log('info', 'company-ui', 'facility.open', {
    facility: facility.id,
    panel: facility.panel,
    view: hud.view,
  });
}
function bayHTML(y) {
  const j = company.state.jobs.find((j) => j.id === y.companyJob);
  return `<div class="bay"><div class="row"><span class="label">${escape(y.name)} / ${j?.kind === 'repair' ? 'SERVICE' : 'ASSEMBLY'}</span>${tag(j ? (y.blocked ? 'Waiting' : 'Working') : 'Available', y.blocked && j ? 'warn' : '')}</div><h4>${j ? escape(j.name) : 'Ready for your next ship'}</h4><p>${j ? escape(y.blocked || sim.yardPhase(y)) : 'Build a template or accept a repair order.'}</p>${progress(j ? j.elapsed / j.duration : 0)}${j?.kind === 'construction' && j.status === 'delivering' ? `<div class="actions spaced">${button('Cancel unstarted build', 'cancel-job', j.id, 'small subtle')}</div>` : ''}</div>`;
}
function renderStation() {
  const s = company.state;
  let inspect = '';
  if (selection?.type === 'ship') {
    const ship = sim.ships.find((x) => x.id === selection.id);
    if (ship)
      inspect = `<div class="bay"><div class="eyebrow">VESSEL INSPECTOR</div><h3>${escape(ship.name)}</h3><p>${SHIP_PHASES[ship.stage]} · ${ship.unloaded} / ${ship.manifest.length} cargo pallets</p><p>${ship.companyShipment ? 'Company charter: delivering your cargo.' : 'Independent traffic serving the public station.'}</p>${progress(ship.progress)}</div>`;
  } else if (selection?.type === 'crew') {
    const n = sim.npcs.find((n) => n.id === selection.id);
    if (n)
      inspect = `<div class="bay"><div class="eyebrow">STATION RESIDENT</div><h3>${escape(n.name)}</h3><p>${escape(n.role)} · ${escape(n.species)}</p><p>${escape(n.action)}</p></div>`;
  } else if (selection?.type === 'room')
    inspect = `<div class="bay"><div class="eyebrow">DISTRICT INSPECTOR</div><h3>${escape(selection.room.name)}</h3><p>${escape(selection.room.description)}</p></div>`;
  const steps = [
    {
      done: s.orders.some((o) => o.status !== 'offered'),
      title: 'Take your first order',
      detail: 'The Port Authority needs a Mule tug. Starting materials cover its construction.',
      action: 'orders',
      label: 'Open order board',
    },
    {
      done: s.manufactured > 0,
      title: 'Put Atlas to work',
      detail: 'Choose a fixed template. Crews and cargo handle the rest.',
      action: 'production',
      label: 'Open shipyard',
    },
    {
      done: s.completedOrders > 0,
      title: 'Deliver when you decide',
      detail: 'Click Fulfill order once the ship is ready. Payment arrives immediately.',
      action: 'orders',
      label: 'Review orders',
    },
    {
      done: !!company.galaxy.site('cinder').outpost?.haulers.length,
      title: 'Connect your first mine',
      detail: 'Deploy your Prospector at Cinder Belt, then assign your Wayfarer.',
      action: 'galaxy',
      label: 'Open galaxy map',
    },
  ];
  const action = sim.availableAction();
  return `<div class="eyebrow">COMPANY OPERATIONS / LIVE</div><h2>Perihelion headquarters</h2><p class="intro">A working port. Your industrial empire.</p>
    <div class="metric-grid"><div><strong>${s.fleet.length}</strong><small>Owned assets</small></div><div><strong>${sim.npcs.length}</strong><small>Residents</small></div><div><strong>${s.manufactured}</strong><small>Ships built</small></div></div>
    ${inspect}${exploring ? `<div class="bay"><div class="row"><h4>On foot / ${sim.player.mode}</h4>${tag(`${Math.round(sim.player.oxygen)}% O₂`)}</div><p>WASD to move. Click the deck to walk. Local chat only hears nearby voices.</p>${button(action?.label || 'Interact [E]', 'interact', '', 'small spaced', !action)}</div>` : ''}
    ${company
      .alerts()
      .map(
        (a) =>
          `<button class="alert" data-tab="${a.tab}" ${a.site ? `data-site="${a.site}"` : ''}>${escape(a.text)} ↗</button>`
      )
      .join('')}
    <div class="section-title"><h3>Atlas dry docks</h3>${button('Manage ↗', 'tab', 'production', 'small subtle')}</div>${sim.yards.map(bayHTML).join('')}
    ${steps.every((x) => x.done) ? '' : `<h3>Establish your company</h3>${steps.map((x, i) => `<div class="step ${x.done ? 'done' : ''}"><div class="number">${x.done ? '✓' : i + 1}</div><div><h4>${x.title}</h4><p>${x.detail}</p>${x.done ? '' : button(x.label + ' ↗', 'tab', x.action, 'small')}</div></div>`).join('')}`}
    <h3>Station pulse</h3><div class="site-stat"><span>Power / demand</span><strong>${fmt(sim.grid.generation)} / ${fmt(sim.grid.demand)} MW</strong></div><div class="site-stat"><span>Atmosphere</span><strong>${fmt(sim.grid.pressure)} kPa</strong></div><div class="site-stat"><span>Civic expansion</span><strong>${sim.world.activeModules.length} / 16 districts</strong></div>
    <h3>Company dispatch</h3>${s.events.slice(0, 7).map(eventHTML).join('')}`;
}
function eventHTML(e) {
  return `<div class="event ${e.kind}"><time>${duration(e.time)}</time>${escape(e.text)}</div>`;
}
function renderGalaxy() {
  const site = company.galaxy.site(hud.site),
    o = site.outpost,
    s = company.state;
  const chooser = (label, id, options, action, actionLabel) =>
    `<div class="form-stack"><label for="${id}">${label}</label><select id="${id}">${options || '<option value="">No compatible idle vessel</option>'}</select>${button(actionLabel, action, site.id, 'primary', !options)}</div>`;
  let content = `<div class="eyebrow">REMOTE OPERATIONS / ${site.kind.toUpperCase()}</div><h2>${site.name}</h2><p class="intro">${site.description}</p><div class="site-picker">${company.galaxy.state.sites.map((x) => `<button data-site="${x.id}" class="${x.id === site.id ? 'active' : ''}">${x.name}</button>`).join('')}</div><div class="divider"></div>`;
  if (!site.surveyed)
    return (
      content +
      `<h3>Survey the deposit</h3><p>Dispatch a scout to reveal material reserves, hazards, and extraction requirements.</p>${
        site.survey
          ? `${progress(site.survey.elapsed / site.survey.duration)}<p class="spaced">Survey returns in ${duration(site.survey.duration - site.survey.elapsed)}.</p>`
          : chooser(
              'Survey vessel / 3 deuterium',
              'site-scout',
              fleetOptions((a) => a.template === 'scout'),
              'scout',
              'Dispatch scout'
            )
      }<p class="spaced"><small>Ships stay at your command. You do not travel to remote sites yourself.</small></p>`
    );
  content += `<div class="site-stat"><span>Deposit</span><strong>${RESOURCES[site.good].name}</strong></div><div class="site-stat"><span>Remaining reserve</span><strong>${fmt(site.reserve)} units</strong></div><div class="site-stat"><span>One-way travel</span><strong>${duration(company.galaxy.travel(site))}</strong></div><div class="site-stat"><span>Current route risk</span><strong class="gold">${Math.round(site.risk * s.war.pressure * (o?.escortId ? 0.25 : 1) * 100)}%</strong></div>`;
  if (!o) {
    const options = fleetOptions(
      (a) =>
        TEMPLATE[a.template].environments?.includes(site.kind) &&
        (!site.rig || a.template === site.rig || a.template === 'stellar')
    );
    const required =
      site.kind === 'gas'
        ? 'Cloud Cathedral'
        : ['star', 'neutron', 'blackhole'].includes(site.kind)
          ? 'Helios Crown'
          : site.kind === 'crystal' || site.rig
            ? 'Borealis'
            : 'Prospector or Borealis';
    return (
      content +
      `<h3>Establish an outpost</h3><p>${required} required. The deployment package includes extraction, storage, power, and automated local transfers.</p>${chooser(`Compatible rig / ${credits(site.lease)} site lease`, 'site-rig', options, 'deploy', 'Deploy & commission')}<div class="actions">${button('Build or buy a rig ↗', 'tab', 'production', 'small subtle')}</div>`
    );
  }
  if (o.status === 'deploying')
    return (
      content +
      `<h3>Commissioning in progress</h3><p>Your rig is in transit. Remote tenders will assemble facilities and connect their utilities.</p>${progress(o.elapsed / o.duration)}<p class="spaced">${duration(o.duration - o.elapsed)} until extraction starts.</p>`
    );
  const good = company.galaxy.output(site),
    rate = company.galaxy.rate(site) * (o.refining ? 0.8 : 1);
  const haulRate = o.haulers.reduce((n, id) => {
    const a = s.fleet.find((a) => a.id === id);
    return n + (TEMPLATE[a.template].capacity / (company.galaxy.travel(site) * 2 + 160)) * 60;
  }, 0);
  content += `<h3>${o.refining ? 'Extraction + refining' : 'Extraction facility'} / L${o.level}</h3>${o.blocked ? `<div class="alert">${escape(o.blocked)}</div>` : ''}<div class="site-stat"><span>Output</span><strong>${rate.toFixed(1)} ${RESOURCES[good].name}/min</strong></div><div class="site-stat"><span>Transport estimate</span><strong>${haulRate.toFixed(1)} units/min</strong></div><div class="site-stat"><span>Output buffer</span><strong>${fmt(o.stock)} / ${company.galaxy.capacity(site)}</strong></div>${progress(o.stock / company.galaxy.capacity(site))}<div class="site-stat"><span>Facility condition</span><strong>${Math.round(o.condition * 100)}%</strong></div><div class="site-stat"><span>Maintenance budget</span><strong>${credits(70 * o.level)}/min</strong></div><div class="actions spaced">${button(o.paused ? 'Resume extraction' : 'Pause extraction', 'outpost-pause', site.id, 'small')}${button(`Upgrade / ${credits(4500 * o.level)}`, 'outpost-upgrade', site.id, 'small', o.level >= 3 || s.cash < 4500 * o.level)}${button(o.maintenance ? 'Maintenance on' : 'Maintenance off', 'outpost-maintenance', site.id, 'small')}</div><h3>Connection to Perihelion</h3><p>Each hauler automatically loads, returns, docks, unloads, and departs. A voyage uses 2 deuterium and 25 credits.</p>`;
  content += o.haulers
    .map((id) => {
      const a = s.fleet.find((a) => a.id === id);
      return `<div class="route"><strong>${escape(a.name)}</strong><span class="muted">${escape(a.mission.blocked || a.mission.phase)} · ${TEMPLATE[a.template].capacity} capacity</span>${a.mission.duration && !['waiting', 'docking'].includes(a.mission.phase) ? progress(a.mission.elapsed / a.mission.duration) : ''}<div class="actions spaced">${button(a.mission.recall ? 'Recall pending' : 'Recall', 'recall', a.id, 'small', !!a.mission.recall)}</div></div>`;
    })
    .join('');
  content += chooser(
    'Add a hauler to this connection',
    'site-hauler',
    fleetOptions((a) => !!TEMPLATE[a.template].capacity),
    'route',
    'Connect hauler'
  );
  content += `<div class="actions">${button(o.transportPaused ? 'Resume transport' : 'Pause departures', 'outpost-transport', site.id, 'small')}</div>`;
  if (site.good === 'ore' && !o.refinery)
    content += `<h3>Refine at the source</h3><p>Install a Hearth pod to turn every 10 ore into 8 hull alloy before shipping.</p>${chooser(
      'Refinery package',
      'site-refinery',
      fleetOptions((a) => a.template === 'refinery'),
      'refinery',
      'Deploy refinery pod'
    )}`;
  if (o.refinery === 'deploying') content += '<p class="spaced gold">Refinery deployment in progress.</p>';
  content += `<h3>Convoy protection</h3>${
    o.escortId
      ? `<p>Picket escort assigned. Disruption risk reduced by 75%.</p>${button('Recall escort', 'recall', o.escortId, 'small spaced')}`
      : chooser(
          'Escort vessel',
          'site-escort',
          fleetOptions((a) => a.template === 'escort'),
          'escort',
          'Assign escort'
        )
  }`;
  return content;
}
function renderUI(force = false) {
  const s = company.state,
    tab = hud.content;
  const dispatchShip = s.fleet.find((a) => a.id === hud.assignment);
  if (hud.assignment && (!dispatchShip || dispatchShip.status !== 'idle' || dispatchShip.condition < 0.6))
    hud.cancelAssignment();
  renderer.assignment = hud.assignment;
  if (hud.view === 'galaxy') {
    $('world-heading').querySelector('h1').textContent = hud.assignment
      ? `Dispatch ${dispatchShip.name}`
      : 'Galaxy operations';
    $('world-heading').querySelector('p').textContent = hud.assignment
      ? 'Click a highlighted destination to dispatch. Esc cancels.'
      : 'Select a site to inspect or assign a vessel.';
  }
  $('cash').innerHTML = `${fmt(s.cash)} <i>cr</i>`;
  $('active-count').textContent = `${s.orders.filter((o) => o.status === 'accepted').length} / 8`;
  $('war-state').textContent = ['Stabilizing', 'Mobilization', 'Frontier offensive', 'Relief corridor'][
    s.war.phase
  ];
  $('clock').textContent = duration(sim.time);
  $('pause').textContent = paused ? '▶' : 'Ⅱ';
  $('pause').setAttribute('aria-label', paused ? 'Resume simulation' : 'Pause simulation');
  $('speed').textContent = `${speed}×`;
  const ready = s.orders.filter((o) => company.ready(o)).length;
  $('ready-count').hidden = !ready;
  $('ready-count').textContent = ready;
  $('status-line').textContent =
    hud.view === 'station'
      ? `${fmt(sim.npcs.length)} RESIDENTS / ${sim.ships.length} BERTHS OCCUPIED`
      : 'PERIHELION / PRIVATE COMPANY CHARTER';
  if (typing() && !force) return;
  $('context-button').textContent =
    hud.view === 'galaxy' ? `${company.galaxy.site(hud.site).name} ↗` : 'Station overview ↗';
  $('context-button').classList.toggle('active', hud.panel === 'overview');
  $('hud-context').innerHTML =
    `<span>${hud.view === 'galaxy' ? '✧ ' + company.galaxy.site(hud.site).name : '◈ Perihelion station'}</span><span>${hud.assignment ? 'Click a destination on the map' : 'World view stays live'}</span>`;
  document.querySelectorAll('.hud-nav [data-tab]').forEach((b) => {
    b.classList.toggle('active', b.dataset.tab === hud.panel);
    b.setAttribute('aria-pressed', String(b.dataset.tab === hud.panel));
  });
  renderer.activeDepartment = hud.panel;
  const host = $('inspector'),
    scroll = host.scrollTop;
  if (host.dataset.contextKey) {
    hud.forms.set(host.dataset.contextKey, {
      ...(hud.forms.get(host.dataset.contextKey) || {}),
      ...Object.fromEntries(
        [...host.querySelectorAll('input[id],select[id]')].map((el) => [el.id, el.value])
      ),
    });
  }
  const focused = host.contains(document.activeElement) ? document.activeElement : null;
  const focusSelector = focused?.dataset.action
    ? `[data-action="${CSS.escape(focused.dataset.action)}"][data-id="${CSS.escape(focused.dataset.id || '')}"]`
    : focused?.tagName === 'SUMMARY'
      ? `details[data-detail="${CSS.escape(focused.parentElement.dataset.detail || '')}"] summary`
      : null;
  const render = {
    station: renderStation,
    galaxy: renderGalaxy,
    ...panels,
  }[tab];
  host.dataset.panel = tab;
  host.dataset.contextKey = hud.key;
  host.innerHTML = render();
  for (const [id, value] of Object.entries(hud.forms.get(hud.key) || {})) {
    const input = host.querySelector(`#${CSS.escape(id)}`);
    if (input && (input.tagName !== 'SELECT' || [...input.options].some((o) => o.value === value)))
      input.value = value;
  }
  host.querySelectorAll('details[data-detail]').forEach((d) => {
    d.open = hud.expanded.has(d.dataset.detail);
    d.addEventListener('toggle', () => {
      if (d.isConnected) {
        if (d.open) hud.expanded.add(d.dataset.detail);
        else hud.expanded.delete(d.dataset.detail);
      }
    });
  });
  host
    .querySelectorAll('canvas[data-template]')
    .forEach((canvas) => drawTemplate(canvas, canvas.dataset.template));
  if (tab === 'galaxy') {
    const site = company.galaxy.site(hud.site);
    if (site.outpost) {
      const preview = document.createElement('canvas');
      preview.className = 'outpost-art';
      preview.setAttribute('aria-label', `${site.name} deployed facility`);
      host.querySelector('.site-picker').before(preview);
      drawOutpost(preview, site, sim.time);
    }
  }
  if (focusSelector) host.querySelector(focusSelector)?.focus({ preventScroll: true });
  host.scrollTop = scroll;
  if (exploring && hud.view === 'station') {
    const lines = sim.messages.filter((m) => m.channel === 'local' && m.heard).slice(-5);
    $('chat-lines').innerHTML =
      lines.map((m) => `<div><b>${escape(m.name)}</b> ${escape(m.text)}</div>`).join('') ||
      '<span class="muted">Move near people to hear their conversations.</span>';
    $('chat-lines').scrollTop = $('chat-lines').scrollHeight;
  }
}
function interact(destination) {
  const result = sim.interact(destination);
  if (result.chooseTram) {
    $('tram-options').innerHTML =
      STOPS.map((s) => button(s.name, 'tram', s.id)).join('') +
      (result.skiff ? button('Launch maintenance skiff', 'tram', 'skiff', 'primary') : '');
    $('tram').showModal();
  } else if (result.message) toast(result.message, !result.ok);
}
function download(name, content) {
  const url = URL.createObjectURL(new Blob([content], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function save() {
  if (saveBlocked) {
    toast(
      'The existing save could not be loaded and has been preserved. Export this session from the handbook; automatic saving is disabled.',
      true
    );
    return;
  }
  const saved = saveCompany(sim);
  $('save-status').textContent = saved ? `Saved ${duration(sim.time)}` : 'Save unavailable';
  if (!saved) toast('Local storage could not save. Export your company from the handbook.', true);
}
function act(action, id) {
  let result;
  const g = company.galaxy;
  switch (action) {
    case 'context':
      setTab('overview');
      return;
    case 'begin-assignment': {
      const a = company.state.fleet.find((a) => a.id === id);
      rememberPanel();
      if (!hud.beginAssignment(a)) {
        toast('Choose an idle, serviceable vessel for dispatch.', true);
        return;
      }
      clearTimeout(toastTimer);
      $('toast').hidden = true;
      setView('galaxy');
      $('inspector').scrollTop = 0;
      diagnostics.log('info', 'company-ui', 'dispatch.targeting', { assetId: id, view: hud.view });
      return;
    }
    case 'cancel-assignment':
      hud.cancelAssignment();
      result = { ok: true, message: 'Dispatch canceled.' };
      break;
    case 'dispatch-to-site': {
      const assetId = hud.assignment;
      result = dispatchAsset(company, assetId, id);
      if (result.ok) hud.cancelAssignment();
      diagnostics.log(result.ok ? 'info' : 'warning', 'company-ui', 'dispatch.result', {
        assetId,
        siteId: id,
        outcome: result.ok ? 'success' : 'rejected',
        message: result.message,
      });
      break;
    }
    case 'tab':
      setTab(id);
      return;
    case 'accept':
      result = company.acceptOrder(id);
      if (result.ok) hud.sections.orders = 'active';
      break;
    case 'fulfill':
      result = company.fulfillOrder(id);
      break;
    case 'build':
      result = company.queueBuild(id);
      break;
    case 'build-order': {
      const o = company.state.orders.find((o) => o.id === id);
      const count = Math.max(
        0,
        o.quantity -
          company.available(o.template).length -
          company.state.jobs.filter((j) => j.template === o.template).length
      );
      result = count
        ? company.queueBuild(o.template, count)
        : { ok: true, message: 'Enough ships are available or already in production.' };
      break;
    }
    case 'priority':
      result = company.prioritizeJob(id);
      break;
    case 'cancel-job':
      result = company.cancelJob(id);
      break;
    case 'buy-asset':
      result = company.buyAsset(id);
      break;
    case 'sell-asset':
      result = company.sellAsset(id);
      break;
    case 'repair-asset':
      result = company.serviceAsset(id);
      break;
    case 'service':
      result = g.assignService(id);
      break;
    case 'recall':
      result = g.recall(id);
      break;
    case 'research':
      result = company.startResearch(id);
      break;
    case 'upgrade':
      result = company.upgrade(id);
      break;
    case 'buy10':
      result = company.buyResource(id, 10);
      break;
    case 'buy25':
      result = company.buyResource(id, 25);
      break;
    case 'sell10':
      result = company.sellResource(id, 10);
      break;
    case 'processing':
      result = company.toggleProcessing(id);
      break;
    case 'scout':
      result = g.scout(id, $('site-scout').value);
      break;
    case 'deploy':
      result = g.deploy(id, $('site-rig').value);
      break;
    case 'route':
      result = g.assignRoute(id, $('site-hauler').value);
      break;
    case 'escort':
      result = g.assignEscort(id, $('site-escort').value);
      break;
    case 'refinery':
      result = g.installRefinery(id, $('site-refinery').value);
      break;
    case 'outpost-upgrade':
      result = g.upgrade(id);
      break;
    case 'outpost-pause':
      result = g.toggle(id, 'paused');
      break;
    case 'outpost-maintenance':
      result = g.toggle(id, 'maintenance');
      break;
    case 'outpost-transport':
      result = g.toggle(id, 'transportPaused');
      break;
    case 'overview':
      renderer.overviewMode();
      break;
    case 'watch':
      watch(id);
      return;
    case 'walk':
      exploring = !exploring;
      $('local-chat').hidden = !exploring;
      if (exploring) renderer.followPlayer();
      break;
    case 'overlay':
      renderer.overlay = renderer.overlay === 'freight' ? 'none' : 'freight';
      break;
    case 'interact':
      interact();
      break;
    case 'tram':
      $('tram').close();
      interact(id);
      break;
    case 'export':
      download('perihelion-company.json', encodeCompany(sim));
      return;
    case 'import':
      $('save-import').click();
      return;
    case 'diagnostics':
      download('perihelion-diagnostics.json', diagnostics.export());
      return;
  }
  if (result) {
    toast(result.message, !result.ok);
    diagnostics.log(result.ok ? 'info' : 'warning', 'company-ui', action, {
      entityId: id,
      outcome: result.ok ? 'success' : 'rejected',
      message: result.message,
    });
  }
  renderUI(true);
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button, a.brand');
  if (!b || b.disabled) return;
  if (b.matches('a.brand')) {
    e.preventDefault();
    setTab('station');
    return;
  }
  if (b.dataset.view) {
    setView(b.dataset.view);
    return;
  }
  if (b.dataset.site) selectSite(b.dataset.site);
  if (b.dataset.tab) {
    setTab(b.dataset.tab);
    return;
  }
  if (b.dataset.filter) {
    filter = b.dataset.filter;
    renderUI(true);
    return;
  }
  if (b.dataset.site) return;
  if (b.dataset.section) {
    hud.sections[b.dataset.section] = b.dataset.value;
    renderUI(true);
    $('inspector').scrollTop = 0;
    diagnostics.log('info', 'company-ui', 'section.open', {
      panel: b.dataset.section,
      section: b.dataset.value,
    });
    return;
  }
  if (b.dataset.watch) {
    watch(b.dataset.watch);
    return;
  }
  if (b.dataset.action) act(b.dataset.action, b.dataset.id);
});
document.addEventListener('change', (e) => {
  if (e.target.id === 'policy-good') {
    const p = company.state.policies[e.target.value];
    $('policy-target').value = p.target;
    $('policy-sell').value = p.sellAbove;
  }
});
document.addEventListener('submit', (e) => {
  let result;
  if (e.target.id === 'policy-form')
    result = company.setPolicy(
      $('policy-good').value,
      Number($('policy-target').value),
      Number($('policy-sell').value)
    );
  else if (e.target.id === 'procurement-form')
    result = company.setBudget('procurementBudget', Number($('procurement-budget').value));
  else if (e.target.id === 'growth-form')
    result = company.setBudget('growthBudget', Number($('growth-budget').value));
  else return;
  e.preventDefault();
  toast(result.message, !result.ok);
  document.activeElement.blur();
  renderUI(true);
});
$('chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const value = $('chat-input').value.trim();
  if (value) {
    sim.say(sim.player, value);
    sim.messages.at(-1).heard = true;
    $('chat-input').value = '';
    renderUI(true);
  }
});
$('pause').onclick = () => {
  paused = !paused;
  renderUI(true);
};
$('speed').onclick = () => {
  speed = speed === 8 ? 1 : speed * 2;
  renderUI(true);
};
$('help').onclick = () => $('handbook').showModal();
$('save').onclick = () => save();
$('save-import').addEventListener('change', async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    if (file.size > 10000000) throw new Error('Save file is too large.');
    const json = await file.text();
    const candidate = new CompanySim();
    restoreCompany(candidate, json);
    const previous = localStorage.getItem(COMPANY_SAVE_KEY);
    if (previous) localStorage.setItem(`${COMPANY_SAVE_KEY}.backup`, previous);
    localStorage.setItem(COMPANY_SAVE_KEY, encodeCompany(candidate));
    saveBlocked = true;
    location.reload();
  } catch (error) {
    toast(`Save import failed: ${error.message}`, true);
    diagnostics.log('warning', 'company-save', 'import.failed', { message: error.message });
  }
  e.target.value = '';
});
$('sound').onclick = async () => {
  try {
    const enabled = await audio.toggle();
    $('sound').textContent = enabled ? 'Sound on' : 'Sound off';
    $('sound').setAttribute('aria-label', enabled ? 'Disable station ambience' : 'Enable station ambience');
  } catch (e) {
    toast('Station audio is unavailable in this browser.', true);
    diagnostics.log('warning', 'audio', 'enable.failed', { message: e.message });
  }
};
window.addEventListener('keydown', (e) => {
  if (typing() || document.querySelector('dialog[open]')) return;
  const k = e.key.toLowerCase();
  if (
    ['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k) &&
    hud.view === 'station'
  ) {
    e.preventDefault();
    keys.add(k);
    if (!exploring) act('walk');
  }
  if (e.repeat) return;
  if (k === ' ') {
    e.preventDefault();
    paused = !paused;
    renderUI(true);
  }
  if (k === 'g') setTab('galaxy');
  if (k === 'escape') {
    if (hud.assignment) act('cancel-assignment');
    else setTab('overview');
  }
  if (k === 'f') {
    setTab('station');
    exploring = true;
    $('local-chat').hidden = false;
    renderer.followPlayer();
  }
  if (k === 'e' && hud.view === 'station') interact();
  if (k === '+' || k === '=') renderer.camera.targetZoom = Math.min(3.2, renderer.camera.targetZoom * 1.3);
  if (k === '-') renderer.camera.targetZoom = Math.max(0.04, renderer.camera.targetZoom / 1.3);
  if (k === '?') $('handbook').showModal();
});
window.addEventListener('keyup', (e) => keys.delete(e.key.toLowerCase()));
window.addEventListener('blur', () => keys.clear());
document.addEventListener('visibilitychange', () => {
  keys.clear();
  lastFrame = performance.now();
  if (document.hidden) save();
});
window.addEventListener('pagehide', save);
window.addEventListener('resize', () => renderer.resize());
const canvas = $('world');
canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  canvas.setPointerCapture(e.pointerId);
  drag = { x: e.clientX, y: e.clientY, lastX: e.clientX, lastY: e.clientY, moved: false };
});
canvas.addEventListener('pointermove', (e) => {
  if (drag && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) > 5) drag.moved = true;
  if (hud.view !== 'station') {
    const site = renderer.siteAt(e.clientX, e.clientY);
    canvas.style.cursor = hud.assignment
      ? site &&
        !assignmentFor(
          company.state.fleet.find((a) => a.id === hud.assignment),
          site
        )
        ? 'not-allowed'
        : 'crosshair'
      : site
        ? 'pointer'
        : 'default';
    return;
  }
  if (!drag) {
    const facility = renderer.facilityAtScreen(e.clientX, e.clientY, exploring);
    renderer.hoverFacility = facility?.id || null;
    canvas.style.cursor = facility ? 'pointer' : 'grab';
    const tooltip = $('facility-tooltip');
    tooltip.hidden = !facility;
    if (facility) {
      tooltip.textContent = `${facility.label} · Open ${facility.badge.toLowerCase()} ↗`;
      tooltip.style.left = `${Math.min(e.clientX + 14, renderer.viewBounds.right - 220)}px`;
      tooltip.style.top = `${e.clientY + 18}px`;
    }
    return;
  }
  $('facility-tooltip').hidden = true;
  if (drag.moved) {
    renderer.follow = null;
    renderer.overview = false;
    renderer.camera.x = Math.max(
      0,
      Math.min(WIDTH, renderer.camera.x - (e.clientX - drag.lastX) / renderer.camera.zoom)
    );
    renderer.camera.y = Math.max(
      0,
      Math.min(HEIGHT, renderer.camera.y - (e.clientY - drag.lastY) / renderer.camera.zoom)
    );
  }
  drag.lastX = e.clientX;
  drag.lastY = e.clientY;
});
canvas.addEventListener('pointerup', (e) => {
  if (!drag || e.button !== 0) return;
  const clicked = !drag.moved;
  drag = null;
  if (!clicked) return;
  if (hud.view === 'galaxy') {
    const site = renderer.siteAt(e.clientX, e.clientY);
    if (site) {
      const targeting = !!hud.assignment;
      selectSite(site.id, !targeting);
      if (targeting) act('dispatch-to-site', site.id);
    }
    return;
  }
  const p = renderer.screenToWorld(e.clientX, e.clientY);
  const facility =
    renderer.facilityAtScreen(e.clientX, e.clientY, true) || (!exploring && facilityAt(p.x, p.y));
  if (facility) {
    openFacility(facility);
    return;
  }
  const ship = sim.ships.find((s) => p.x > s.x && p.x < s.x + s.length && Math.abs(p.y - s.y) < s.width / 2);
  const npc = sim.npcs.find(
    (n) => Math.hypot(n.x - p.x, n.y - 12 - p.y) < 15 / Math.max(0.6, renderer.camera.zoom)
  );
  if (ship) selection = { type: 'ship', id: ship.id };
  else if (npc) selection = { type: 'crew', id: npc.id };
  else if (exploring) {
    selection = null;
    sim.navigate(p.x, p.y);
  } else {
    selection = { type: 'room', room: sim.world.roomAt(p.x, p.y) };
  }
  if (selection) {
    rememberPanel();
    hud.open('overview');
  }
  renderUI(true);
});
canvas.addEventListener('pointerleave', () => {
  $('facility-tooltip').hidden = true;
  renderer.hoverFacility = null;
});
canvas.addEventListener('pointercancel', () => (drag = null));
canvas.addEventListener(
  'wheel',
  (e) => {
    if (hud.view !== 'station') return;
    e.preventDefault();
    renderer.overview = false;
    renderer.camera.targetZoom = Math.max(
      0.04,
      Math.min(3.2, renderer.camera.targetZoom * Math.exp(-e.deltaY * 0.001))
    );
  },
  { passive: false }
);
window.station = Object.freeze({
  snapshot: () => sim.snapshot(),
  company: () => structuredClone(company.state),
  inventory: () =>
    Object.fromEntries(
      Object.keys(RESOURCES).map((g) => [
        g,
        { stored: company.total(g, true), total: company.total(g), inbound: company.inbound(g) },
      ])
    ),
  camera: () => ({ ...renderer.camera }),
  ui: () => ({ ...hud.snapshot(), sections: { ...hud.sections }, worldBounds: { ...renderer.viewBounds } }),
  facilities: () => structuredClone(COMPANY_FACILITIES),
  facilityMarkers: () => structuredClone(renderer.facilityLabels || []),
  worldToScreen: (x, y) => renderer.worldToScreen(x, y),
  sitePoint: (id) => renderer.sitePoint(company.galaxy.site(id)),
  diagnostics: () => JSON.parse(diagnostics.export()),
});
function frame(now) {
  const dt = Math.min(0.1, (now - lastFrame) / 1000);
  lastFrame = now;
  if (!document.hidden) {
    if (!paused) {
      sim.update(dt * speed);
      if (!typing() && hud.view === 'station') {
        const dx =
            Number(keys.has('d') || keys.has('arrowright')) - Number(keys.has('a') || keys.has('arrowleft')),
          dy = Number(keys.has('s') || keys.has('arrowdown')) - Number(keys.has('w') || keys.has('arrowup'));
        if (dx || dy) sim.movePlayer(dx, dy, dt);
      }
    }
    renderer.render(dt);
    if (now - lastUI > 700) {
      renderUI();
      lastUI = now;
    }
    if (now - lastSave > 20000 && !saveBlocked) {
      save();
      lastSave = now;
    }
  }
  requestAnimationFrame(frame);
}
setView('station');
if (loaded.error)
  toast(
    'An existing company save could not be loaded. It is preserved; autosave is disabled. Export this session from the handbook.',
    true
  );
else if (loaded.restored) toast('Company operations restored.');
requestAnimationFrame(frame);
