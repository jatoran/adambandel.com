import { RESOURCES, TEMPLATE, TEMPLATES, RESEARCH, FACILITIES, RECIPES } from './company-catalog.js';
import { assignmentFor } from './company-hud.js';

export function createCompanyPanels({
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
  getFilter,
}) {
  const title = (name, note, value = '') =>
    `<div class="panel-title"><div><h2>${name}</h2><p>${note}</p></div>${value ? `<span class="panel-total">${value}</span>` : ''}</div>`;
  const sections = (panel, items) =>
    `<div class="panel-sections">${items.map(([id, label]) => `<button data-section="${panel}" data-value="${id}" class="${hud.sections[panel] === id ? 'active' : ''}">${label}</button>`).join('')}</div>`;
  const details = (id, label, content) =>
    `<details data-detail="${id}"><summary>${label}</summary><div class="detail-body">${content}</div></details>`;
  const facilities = () =>
    Object.entries(FACILITIES)
      .map(([id, f]) => {
        const level = company.state.facilities[id];
        return `<article class="compact-card"><div class="row"><h3>${f.name}</h3>${tag(`Level ${level} / ${f.max}`)}</div><p>${f.description}</p><div class="actions">${button(level >= f.max ? 'Fully upgraded' : `Upgrade · ${credits(f.base * level)}`, 'upgrade', id, 'small', level >= f.max || company.state.cash < f.base * level)}${button('Locate ↗', 'watch', f.sector, 'small subtle')}</div></article>`;
      })
      .join('');

  function orders() {
    const s = company.state,
      active = s.orders.filter((o) => o.status === 'accepted'),
      offers = s.orders.filter((o) => o.status === 'offered');
    const scope = hud.sections.orders;
    const list =
      scope === 'active'
        ? active
        : scope === 'offers'
          ? offers
          : s.orders
              .filter((o) => ['success', 'failed'].includes(o.status))
              .slice(-20)
              .reverse();
    return (
      title('Orders', 'Accept a deadline. Fulfill manually when you decide.', `${active.length}/8 active`) +
      sections('orders', [
        ['active', `Active ${active.length}`],
        ['offers', `Available ${offers.length}`],
        ['history', 'History'],
      ]) +
      `<div class="compact-list">${
        list
          .map((o) => {
            const ready = company.ready(o),
              accepted = o.status === 'accepted',
              offered = o.status === 'offered';
            const have =
              o.type === 'ship'
                ? company.available(o.template).length
                : o.type === 'material'
                  ? company.total(o.good, true)
                  : o.repaired
                    ? 1
                    : 0;
            const queued =
              o.type === 'ship'
                ? s.jobs.filter((j) => j.kind === 'construction' && j.template === o.template).length
                : 0;
            const missing = Math.max(0, o.quantity - have - queued);
            return `<article class="compact-card order-row ${ready ? 'order-ready' : ''}" data-order="${o.id}"><div class="row"><span class="eyebrow">${escape(o.client)}</span><span class="gold">${credits(o.reward)}</span></div><div class="row"><h3>${escape(company.orderName(o))}</h3>${tag(ready ? 'Ready' : o.type === 'repair' ? 'Service' : o.type, ready ? 'ready' : '')}</div><div class="row order-timing"><span>${accepted ? `${fmt(have)}/${o.quantity} available${queued ? ` · ${queued} building` : ''}` : o.type === 'repair' && !Object.keys(o.recipe).length ? 'No materials needed' : 'No automatic allocation'}</span><span class="gold mono">${accepted ? duration(o.deadline - sim.time) + ' left' : offered ? duration(o.duration) + ' deadline' : o.status === 'success' ? 'Delivered' : 'Missed'}</span></div>${o.type === 'repair' && Object.keys(o.recipe).length ? recipe(o.recipe) : ''}<div class="actions">${accepted ? button('Fulfill order', 'fulfill', o.id, 'small primary', !ready) + (o.type === 'ship' && missing ? button(`Build missing (${missing})`, 'build-order', o.id, 'small', !company.buildable(o.template)) : '') : offered ? button('Accept order', 'accept', o.id, 'small primary', active.length >= 8) : ''}</div></article>`;
          })
          .join('') || '<div class="empty">No orders in this view.</div>'
      }</div>`
    );
  }

  function production() {
    const s = company.state,
      filter = getFilter();
    let html = title(
      'Atlas shipyard',
      'Fixed ship patterns. Materials and crews move automatically.',
      `Tier ${s.facilities.yard}`
    );
    html += `<div class="bay-strip ${hud.sections.production === 'templates' ? 'condensed' : ''}">${sim.yards
      .map((y) => {
        const j = s.jobs.find((j) => j.id === y.companyJob);
        return `<div><span class="eyebrow">${y.name}</span><strong>${j ? escape(j.name) : 'Available'}</strong><small>${j ? escape(y.blocked || sim.yardPhase(y)) : 'Build or accept service'}</small>${progress(j ? j.elapsed / j.duration : 0)}</div>`;
      })
      .join('')}</div>`;
    html += sections('production', [
      ['templates', 'Ship templates'],
      ['queue', `Work queue ${s.jobs.length}`],
    ]);
    if (hud.sections.production === 'queue')
      return (
        html +
        s.jobs
          .map(
            (j) =>
              `<article class="compact-card"><div class="row"><h3>${escape(j.name)}</h3>${tag(j.status)}</div><p>${j.status === 'working' ? duration(Math.max(0, j.duration - j.elapsed)) + ' base work remaining' : 'Materials deliver to Atlas automatically.'}</p>${progress(j.elapsed / j.duration)}<div class="actions">${j.status === 'queued' ? button('Prioritize', 'priority', j.id, 'small') : ''}${j.kind === 'construction' && j.status !== 'working' ? button('Cancel build', 'cancel-job', j.id, 'small subtle') : ''}</div></article>`
          )
          .join('') +
        (!s.jobs.length ? '<div class="empty">Both bays are ready for work.</div>' : '')
      );
    const matches = (t) =>
      filter === 'all' ||
      (filter === 'available' && company.buildable(t.id)) ||
      (filter === 'civilian' && !!t.income) ||
      (filter === 'industry' && ['Tug', 'Scout', 'Hauler', 'Mining rig', 'Refinery pod'].includes(t.role)) ||
      (filter === 'naval' && ['escort', 'frigate', 'destroyer'].includes(t.id));
    html += `<div class="filters">${[
      ['all', 'All'],
      ['available', 'Buildable'],
      ['industry', 'Industry'],
      ['civilian', 'Civilian'],
      ['naval', 'Fleet'],
    ]
      .map(
        ([id, label]) =>
          `<button data-filter="${id}" class="${filter === id ? 'active' : ''}">${label}</button>`
      )
      .join('')}</div>`;
    return (
      html +
      TEMPLATES.filter(matches)
        .map((t) => {
          const blocked = !company.unlocked(t.id)
            ? RESEARCH.find((r) => r.id === t.research).name
            : s.facilities.yard < t.tier
              ? `Atlas level ${t.tier} required`
              : '';
          return `<article class="compact-card template-row" data-template-row="${t.id}"><div class="template-main"><canvas data-template="${t.id}" aria-label="${t.name} pattern"></canvas><div><h3>${t.name}</h3><small>${t.role} · Tier ${t.tier}</small><p>${duration(t.time / (1 + (s.facilities.yard - 1) * 0.3))} · ${credits(t.fee)} labor</p></div>${button('Build', 'build', t.id, 'small primary', !company.buildable(t.id) || s.cash < t.fee)}</div>${blocked ? `<p class="unlock-note">${blocked}</p>` : ''}${details(`template-${t.id}`, 'Materials, specification & purchase', `<p>${t.description}</p>${recipe(t.recipe)}<div class="row"><small>Sale value ${credits(t.price)}</small>${button(`Buy · ${credits(Math.round(t.price * 1.16))}`, 'buy-asset', t.id, 'small', !company.unlocked(t.id) || s.cash < Math.round(t.price * 1.16))}</div>`)}</article>`;
        })
        .join('')
    );
  }

  function assignment() {
    const a = company.state.fleet.find((a) => a.id === hud.assignment);
    if (!a || a.status !== 'idle') return '';
    const count = company.galaxy.state.sites.filter((site) => assignmentFor(a, site)).length;
    const t = TEMPLATE[a.template];
    const unavailable = t.capacity
      ? 'Commission an outpost before assigning this hauler.'
      : a.template === 'scout'
        ? 'No sites currently need a survey.'
        : 'Survey a compatible site or prepare its outpost first.';
    return `<section class="assignment-card"><div class="row"><div><span class="eyebrow">CHOOSE ON THE MAP</span><h3>${escape(a.name)}</h3></div>${button('Cancel', 'cancel-assignment', '', 'small subtle')}</div><p>${count ? 'Click a highlighted destination to dispatch immediately.' : unavailable}</p><small>${count} compatible ${count === 1 ? 'destination' : 'destinations'} · Esc to cancel</small></section>`;
  }
  function fleet() {
    const s = company.state,
      scope = hud.sections.fleet;
    const assets = s.fleet.filter(
      (a) =>
        scope === 'all' ||
        (scope === 'idle' && a.status === 'idle') ||
        (scope === 'working' && a.status !== 'idle')
    );
    return (
      title(
        'Company fleet',
        'Dispatch a vessel, then click its destination on the galaxy.',
        `${s.fleet.length} assets`
      ) +
      assignment() +
      sections('fleet', [
        ['all', 'All'],
        ['idle', 'Available'],
        ['working', 'Assigned'],
      ]) +
      assets
        .map((a) => {
          const t = TEMPLATE[a.template],
            site = a.mission && company.galaxy.site(a.mission.site);
          const assignable =
            t.environments || t.capacity || ['scout', 'refinery', 'escort'].includes(a.template);
          return `<article class="compact-card fleet-row ${hud.assignment === a.id ? 'selected' : ''}" data-asset="${a.id}"><div class="template-main"><canvas data-template="${a.template}" aria-label="${t.name}"></canvas><div><h3>${escape(a.name)}</h3><small>${t.role} · ${Math.round(a.condition * 100)}% condition</small><p>${site ? site.name + ' · ' : ''}${escape(a.mission?.blocked || a.mission?.phase || a.status)}</p></div>${tag(a.status, a.status === 'idle' ? 'ready' : '')}</div><div class="actions">${a.status === 'idle' ? `${assignable ? button('Dispatch', 'begin-assignment', a.id, 'small primary', a.condition < 0.6) : t.income || t.role === 'Tug' ? button(t.income ? 'Run service' : 'Assign to port', 'service', a.id, 'small primary', a.condition < 0.6) : ''}${a.condition < 0.999 ? button('Repair', 'repair-asset', a.id, 'small') : ''}${button(`Sell · ${credits(t.price * a.condition)}`, 'sell-asset', a.id, 'small subtle')}` : ['route', 'escort', 'port', 'passenger'].includes(a.status) ? button(a.mission?.recall ? 'Recall pending' : 'Recall', 'recall', a.id, 'small', !!a.mission?.recall) : ''}${site ? `<button class="small subtle" data-site="${site.id}">View site ↗</button>` : ''}</div></article>`;
        })
        .join('') +
      (!assets.length ? '<div class="empty">No vessels match this view.</div>' : '') +
      company.state.shipments
        .filter((s) => s.template && !['complete', 'departed'].includes(s.status))
        .map(
          (s) =>
            `<div class="queue-item"><span>${TEMPLATE[s.template].name} inbound</span>${tag(s.status)}</div>`
        )
        .join('')
    );
  }

  function supply() {
    const s = company.state;
    let html = title(
      'Supply & logistics',
      'Private stock, market trades, and automated procurement.',
      `${company.storageLimit()} / material`
    );
    html += sections('supply', [
      ['stock', 'Stock & market'],
      ['policies', 'Automation'],
      ['processing', 'Processing'],
      ['inbound', 'Inbound'],
    ]);
    if (hud.sections.supply === 'stock')
      return (
        html +
        `<div class="stock-legend"><span>Available / inbound</span><span>Price per unit · trade in units</span></div>` +
        Object.entries(RESOURCES)
          .map(
            ([g, r]) =>
              `<article class="stock-row" data-resource="${g}"><div class="row"><h3><span class="resource-dot" style="background:${r.color}"></span>${r.name}</h3><strong>${fmt(company.total(g, true))}<small> / +${fmt(company.inbound(g) + company.total(g) - company.total(g, true))}</small></strong></div><div class="row"><small>${credits(s.market[g].price)}/u · ${s.market[g].stock} for sale</small><div class="actions">${button('Buy 10', 'buy10', g, 'small', s.cash < s.market[g].price * 10)}${button('Buy 25', 'buy25', g, 'small', s.cash < s.market[g].price * 25)}${button('Sell 10', 'sell10', g, 'small subtle', company.total(g, true) < 10)}</div></div></article>`
          )
          .join('')
      );
    if (hud.sections.supply === 'policies')
      return (
        html +
        `<form id="policy-form" class="policy-editor"><label for="policy-good">Material</label><select id="policy-good">${Object.entries(
          RESOURCES
        )
          .map(([g, r]) => `<option value="${g}">${r.name}</option>`)
          .join(
            ''
          )}</select><div class="form-pair"><label>Buy up to<input id="policy-target" type="number" min="0" max="${company.storageLimit()}" value="${s.policies.ore.target}"/></label><label>Sell above<input id="policy-sell" type="number" min="0" max="${company.storageLimit()}" value="${s.policies.ore.sellAbove}"/></label></div><button class="primary small">Save policy</button><p>Zero disables a rule. Inbound cargo counts toward targets. Orders do not reserve stock.</p></form><form id="procurement-form" class="compact-card policy-editor"><label for="procurement-budget">Automatic purchases / minute</label><div class="row"><input id="procurement-budget" type="number" min="0" max="100000" value="${s.procurementBudget}"/><button class="small">Set budget</button></div><small>${credits(s.procurementSpent)} spent this minute</small></form><h3 class="section-caption">Current rules</h3>${Object.entries(
          RESOURCES
        )
          .map(
            ([g, r]) =>
              `<div class="rule-row"><span>${r.name}</span><span>Buy ${s.policies[g].target || 'off'} · Sell ${s.policies[g].sellAbove || 'off'}</span></div>`
          )
          .join('')}`
      );
    if (hud.sections.supply === 'processing')
      return (
        html +
        Object.entries(RECIPES)
          .map(
            ([g, r]) =>
              `<article class="compact-card"><div class="row"><h3>${RESOURCES[g].name}</h3>${tag(s.processing[g] ? 'Connected' : 'Paused')}</div><p>${Object.entries(
                r.input
              )
                .map(([input, q]) => `${q} ${RESOURCES[input].name}`)
                .join(
                  ', '
                )} → ${r.output} ${RESOURCES[g].name} / ${r.time}s</p><small>${s.batches.filter((b) => b.good === g).length} active batches · Target ${Math.max(50, s.policies[g].target)} units</small><div class="actions">${button(s.processing[g] ? 'Pause processing' : 'Connect processing', 'processing', g, 'small')}</div></article>`
          )
          .join('')
      );
    const inbound = s.shipments.filter((s) => s.status !== 'departed');
    return (
      html +
      (inbound
        .map(
          (sh) =>
            `<article class="compact-card"><div class="row"><h3>${escape(sh.label)}</h3>${tag(sh.status)}</div><p>${
              Object.entries(sh.goods)
                .map(([g, q]) => `${q} ${RESOURCES[g].name}`)
                .join(' · ') || 'Vessel delivery'
            }</p></article>`
        )
        .join('') || '<div class="empty">No shipments inbound.</div>')
    );
  }

  function research() {
    const s = company.state;
    let html =
      title(
        'Research & engineering',
        'Unlock ship patterns and remote extraction technology.',
        `${s.research.length}/${RESEARCH.length} complete`
      ) +
      sections('research', [
        ['projects', 'Research'],
        ['facilities', 'Facilities'],
      ]);
    if (hud.sections.research === 'facilities') return html + facilities();
    return (
      html +
      RESEARCH.map((r) => {
        const done = s.research.includes(r.id),
          active = s.study?.id === r.id,
          locked = r.prerequisite && !s.research.includes(r.prerequisite);
        return `<article class="compact-card"><div class="row"><h3>${r.name}</h3>${tag(done ? 'Complete' : active ? 'In progress' : locked ? 'Locked' : 'Available', done ? 'ready' : '')}</div><p>${r.description}</p>${done ? '' : recipe(r.samples)}<div class="row"><small>${credits(r.cost)} · ${duration(r.time / (1 + (s.facilities.lab - 1) * 0.5))}</small>${done ? '' : button(active ? 'In progress' : 'Research', 'research', r.id, 'small primary', active || !!s.study || locked || s.cash < r.cost || !company.has(r.samples))}</div>${active ? progress(s.study.elapsed / r.time) : ''}${locked ? '<small class="gold">Requires Deep industry</small>' : ''}</article>`;
      }).join('')
    );
  }
  function overview() {
    const s = company.state;
    let html =
      title('Company', 'Facilities, civic growth, and operating finances.', `${s.reputation} reputation`) +
      sections('company', [
        ['facilities', 'Facilities'],
        ['growth', 'Expansion'],
        ['ledger', 'Finances'],
        ['dispatch', 'Dispatch'],
      ]);
    if (hud.sections.company === 'facilities') return html + facilities();
    if (hud.sections.company === 'growth')
      return (
        html +
        `<div class="metric-grid"><div><strong>${sim.world.activeModules.length}/16</strong><small>New districts</small></div><div><strong>${sim.npcs.length}</strong><small>Residents</small></div></div><p>${escape(sim.construction.blocked || sim.constructionPhase())}</p><form id="growth-form" class="compact-card policy-editor"><label for="growth-budget">Maximum budget per district</label><div class="row"><input id="growth-budget" type="number" min="0" max="100000" value="${s.growthBudget}"/><button class="small">Set budget</button></div><p>Each district costs 2,000 credits. Set a lower budget to pause new projects. Construction follows company employment.</p></form>`
      );
    if (hud.sections.company === 'ledger')
      return (
        html +
        `<div class="metric-grid"><div><strong>${credits(s.earned)}</strong><small>Income</small></div><div><strong>${credits(s.spent)}</strong><small>Spent</small></div></div>${
          s.ledger
            .slice(0, 50)
            .map(
              (x) =>
                `<div class="ledger-row"><div>${escape(x.reason)}<small>${duration(x.time)}</small></div><strong class="${x.amount > 0 ? 'good' : 'muted'}">${x.amount > 0 ? '+' : ''}${credits(x.amount)}</strong></div>`
            )
            .join('') || '<p>No transactions yet.</p>'
        }`
      );
    return (
      html +
      s.events
        .slice(0, 30)
        .map((e) => `<div class="event ${e.kind}"><time>${duration(e.time)}</time>${escape(e.text)}</div>`)
        .join('')
    );
  }
  return { orders, production, fleet, supply, research, company: overview };
}
