import { RESOURCES, TEMPLATE, TEMPLATES, RESEARCH, FACILITIES, RECIPES } from './company-catalog.js';
import { CompanyGalaxy } from './company-galaxy.js';

const ok = (message) => ({ ok: true, message });
const no = (message) => ({ ok: false, message });
export class Company {
  constructor(sim) {
    this.sim = sim;
    this.cargo = sim.companyFreight;
    this.state = {
      cash: 80000,
      reputation: 20,
      serial: 0,
      earned: 0,
      spent: 0,
      facilities: { yard: 1, repair: 1, refinery: 1, logistics: 1, lab: 1 },
      fleet: [],
      jobs: [],
      orders: [],
      shipments: [],
      research: [],
      study: null,
      policies: Object.fromEntries(Object.keys(RESOURCES).map((g) => [g, { target: 0, sellAbove: 0 }])),
      procurementBudget: 3000,
      procurementSpent: 0,
      procurementCycle: 0,
      processing: { alloy: true, parts: false },
      batches: [],
      events: [],
      ledger: [],
      nextTick: 0,
      nextOffers: 120,
      nextMarket: 60,
      nextAccounts: 60,
      growthBudget: 3000,
      growthPaid: -1,
      completedOrders: 0,
      failedOrders: 0,
      manufactured: 0,
      serviced: 0,
      milestones: [],
      war: { phase: 0, pressure: 0.25, next: 240 },
      market: Object.fromEntries(
        Object.entries(RESOURCES).map(([g, r]) => [
          g,
          { price: r.price, stock: g === 'antimatter' ? 16 : g === 'exotics' ? 30 : 160 },
        ])
      ),
      galaxy: null,
    };
    for (const [g, q] of Object.entries({
      ore: 80,
      alloy: 120,
      parts: 80,
      electronics: 45,
      fuel: 100,
      coolant: 50,
      titanium: 16,
    }))
      this.cargo.create('freight', g, q, 'company founding stock');
    for (const [g, q] of Object.entries({ alloy: 60, parts: 35, electronics: 20 }))
      this.cargo.create('shipyard', g, q, 'company yard stock');
    this.addAsset('scout');
    this.addAsset('hauler');
    this.addAsset('miner');
    this.galaxy = new CompanyGalaxy(this);
    this.addOrder('tug', 1, 900, 'Port Authority');
    this.addOrder('shuttle', 2, 1200, 'Civitas Transit');
    this.addOrder('miner', 1, 1100, 'Outer Belt Cooperative');
    this.addMaterialOrder('alloy', 40, 780);
    this.addRepairOrder();
    this.addRepairOrder(true);
    this.event(
      'Company charter issued. Two Atlas bays and a starter exploration fleet are yours.',
      'milestone'
    );
  }
  id(prefix) {
    return `${prefix}-${++this.state.serial}`;
  }
  get time() {
    return this.sim.time;
  }
  event(text, kind = 'operation') {
    this.state.events.unshift({ id: this.id('event'), time: this.time, text, kind });
    this.state.events.length = Math.min(80, this.state.events.length);
    this.sim.log('company.event', { kind, text });
  }
  money(amount, reason) {
    if (!Number.isFinite(amount) || this.state.cash + amount < -0.00001) return false;
    this.state.cash = Math.round((this.state.cash + amount) * 100) / 100;
    if (amount > 0) this.state.earned += amount;
    else this.state.spent -= amount;
    this.state.ledger.unshift({ time: this.time, amount, reason });
    this.state.ledger.length = Math.min(100, this.state.ledger.length);
    this.sim.log('company.transaction', { amount, reason, balance: this.state.cash });
    return true;
  }
  total(g, storedOnly = false) {
    return this.cargo.boxes.reduce(
      (n, b) =>
        n +
        (b.commodity === g && b.state !== 'consumed' && (!storedOnly || b.state === 'stored')
          ? b.quantity
          : 0),
      0
    );
  }
  inbound(g) {
    const remote = this.state.fleet.reduce(
      (n, a) => n + (a.status === 'route' && a.mission.phase === 'returning' ? a.mission.goods?.[g] || 0 : 0),
      0
    );
    return this.state.shipments.reduce((n, s) => {
      if (['transit', 'waiting'].includes(s.status)) return n + (s.goods[g] || 0);
      if (s.status !== 'docking') return n;
      const ship = this.sim.ships.find((ship) => ship.id === s.shipId);
      return (
        n +
        (ship
          ? ship.manifest.reduce(
              (sum, good, i) => sum + (i >= ship.unloaded && good === g ? ship.quantities[i] : 0),
              0
            )
          : 0)
      );
    }, remote);
  }
  has(recipe) {
    return Object.entries(recipe).every(([g, q]) => this.total(g, true) >= q);
  }
  consume(recipe, reason) {
    if (!this.has(recipe)) return false;
    for (const [g, q] of Object.entries(recipe)) {
      let remaining = q;
      for (const node of this.cargo.nodes.keys()) {
        const used = Math.min(remaining, this.cargo.amount(node, g));
        if (used) this.cargo.consume(node, g, used, reason);
        remaining -= used;
        if (!remaining) break;
      }
    }
    return true;
  }
  available(template) {
    return this.state.fleet.filter(
      (a) => a.template === template && a.status === 'idle' && a.condition >= 0.6
    );
  }
  committedAssets() {
    return (
      this.state.fleet.length +
      this.state.jobs.filter((j) => j.kind === 'construction').length +
      this.state.shipments.filter((s) => s.template && ['transit', 'waiting', 'docking'].includes(s.status))
        .length
    );
  }
  unlocked(template) {
    const t = TEMPLATE[template];
    return !!t && (!t.research || this.state.research.includes(t.research));
  }
  buildable(template) {
    return this.unlocked(template) && this.state.facilities.yard >= TEMPLATE[template].tier;
  }
  addAsset(template, source = 'Founding fleet') {
    const asset = {
      id: this.id('asset'),
      template,
      name: `${TEMPLATE[template].name} ${this.state.serial}`,
      status: 'idle',
      condition: 1,
      mission: null,
      source,
    };
    this.state.fleet.push(asset);
    return asset;
  }
  addOrder(template, quantity, duration, client = 'Humanity Fleet') {
    const t = TEMPLATE[template];
    this.state.orders.push({
      id: this.id('order'),
      type: 'ship',
      template,
      quantity,
      duration,
      reward: Math.round(
        t.price * quantity * (client === 'Humanity Fleet' ? 1.32 + this.state.war.pressure * 0.2 : 1.22)
      ),
      client,
      status: 'offered',
      offered: this.time,
    });
  }
  addMaterialOrder(good, quantity, duration) {
    this.state.orders.push({
      id: this.id('order'),
      type: 'material',
      good,
      quantity,
      duration,
      reward: Math.round(RESOURCES[good].price * quantity * 1.65),
      client: 'Frontier Supply',
      status: 'offered',
      offered: this.time,
    });
  }
  addRepairOrder(inspection = false) {
    const level = this.state.facilities.repair;
    this.state.orders.push({
      id: this.id('order'),
      type: 'repair',
      name: inspection
        ? 'Dockside inspection'
        : ['Battle-scarred hauler', 'Convoy engine overhaul', 'Passenger liner refit'][
            Math.floor(this.sim.random() * 3)
          ],
      recipe: inspection ? {} : { parts: 4 + level * 2, alloy: 4 * level },
      work: inspection ? 40 : 90 + level * 20,
      quantity: 1,
      duration: 780,
      reward: inspection ? 1600 : 4200 + level * 1500,
      client: inspection ? 'Port Authority' : 'Fleet Service Bureau',
      status: 'offered',
      offered: this.time,
    });
  }
  acceptOrder(id) {
    const o = this.state.orders.find((o) => o.id === id);
    if (!o || o.status !== 'offered') return no('This order is no longer available.');
    if (this.state.orders.filter((o) => o.status === 'accepted').length >= 8)
      return no('Finish an active order before accepting another.');
    if (o.type === 'repair' && this.state.jobs.length >= 30) return no('The production queue is full.');
    o.status = 'accepted';
    o.deadline = this.time + o.duration;
    if (o.type === 'repair')
      this.state.jobs.push({
        id: this.id('job'),
        kind: 'repair',
        orderId: id,
        name: o.name,
        recipe: o.recipe,
        duration: o.work,
        elapsed: 0,
        status: 'queued',
        paid: true,
      });
    this.event(`Accepted ${this.orderName(o)}. Fulfillment remains manual.`);
    return ok('Order accepted. Nothing is allocated until you fulfill it.');
  }
  orderName(o) {
    return o.type === 'ship'
      ? `${o.quantity} ${TEMPLATE[o.template].name}`
      : o.type === 'material'
        ? `${o.quantity} ${RESOURCES[o.good].name}`
        : o.name;
  }
  ready(o) {
    return (
      o.status === 'accepted' &&
      this.time < o.deadline &&
      (o.type === 'ship'
        ? this.available(o.template).length >= o.quantity
        : o.type === 'material'
          ? this.total(o.good, true) >= o.quantity
          : !!o.repaired)
    );
  }
  fulfillOrder(id) {
    const o = this.state.orders.find((o) => o.id === id);
    if (!o || !this.ready(o))
      return no(
        'This order is not ready. Use idle, serviceable ships or delivered materials before its deadline.'
      );
    if (o.type === 'ship') {
      const ids = new Set(
        this.available(o.template)
          .slice(0, o.quantity)
          .map((a) => a.id)
      );
      this.state.fleet = this.state.fleet.filter((a) => !ids.has(a.id));
    } else if (o.type === 'material') this.consume({ [o.good]: o.quantity }, `Order ${id}`);
    o.status = 'success';
    o.completed = this.time;
    this.money(o.reward, `${o.client}: ${this.orderName(o)}`);
    this.state.reputation = Math.min(100, this.state.reputation + 3);
    this.state.completedOrders++;
    this.event(
      `Delivered ${this.orderName(o)} to ${o.client}. +${o.reward.toLocaleString()} credits.`,
      'success'
    );
    return ok('Order fulfilled. Payment received.');
  }
  queueBuild(template, count = 1) {
    const t = TEMPLATE[template];
    if (!t || !this.buildable(template))
      return no('Research this template and upgrade Atlas to its required tier first.');
    if (!Number.isInteger(count) || count < 1 || count > 10 || this.state.jobs.length + count > 30)
      return no('Choose 1 to 10 ships. The queue holds 30 jobs.');
    if (this.committedAssets() + count > 160)
      return no('Fleet limit reached. Sell or deliver vessels to free capacity.');
    if (!this.money(-t.fee * count, `Assembly labor: ${count} ${t.name}`))
      return no('Insufficient credits for assembly labor.');
    for (let i = 0; i < count; i++)
      this.state.jobs.push({
        id: this.id('job'),
        kind: 'construction',
        template,
        name: t.name,
        recipe: t.recipe,
        duration: t.time,
        elapsed: 0,
        status: 'queued',
        paid: true,
        fee: t.fee,
      });
    this.event(`${count} ${t.name} queued at Atlas. Finished ships go to your fleet.`);
    return ok('Production queued. Materials move to Atlas automatically.');
  }
  cancelJob(id) {
    const j = this.state.jobs.find((j) => j.id === id);
    if (!j || !['queued', 'delivering'].includes(j.status) || j.kind !== 'construction')
      return no('Only an unstarted ship build can be canceled.');
    this.state.jobs = this.state.jobs.filter((j) => j.id !== id);
    this.money(j.fee, `Canceled ${j.name}`);
    return ok('Build canceled; labor refunded.');
  }
  prioritizeJob(id) {
    const i = this.state.jobs.findIndex((j) => j.id === id && j.status === 'queued');
    if (i < 0) return no('Only waiting jobs can be prioritized.');
    this.state.jobs.unshift(...this.state.jobs.splice(i, 1));
    return ok('Moved to the front of the waiting queue.');
  }
  shipment(goods, label, extra = {}) {
    const s = {
      id: this.id('shipment'),
      goods,
      label,
      status: 'transit',
      eta: this.time + 35,
      created: this.time,
      ...extra,
    };
    this.state.shipments.push(s);
    return s;
  }
  buyResource(g, quantity, automated = false) {
    const market = this.state.market[g];
    if (!market || !Number.isInteger(quantity) || quantity < 1 || quantity > 200)
      return no('Choose 1 to 200 units.');
    if (market.stock < quantity) return no('Not enough stock on the market. More arrives each minute.');
    if (this.total(g) + this.inbound(g) + quantity > this.storageLimit())
      return no('Warehouse allocation is full. Use stock or upgrade logistics.');
    const cost = Math.ceil(market.price * quantity);
    if (automated && this.state.procurementSpent + cost > this.state.procurementBudget)
      return no('Procurement budget reached.');
    if (!this.money(-cost, `Buy ${quantity} ${RESOURCES[g].name}`)) return no('Insufficient credits.');
    market.stock -= quantity;
    if (automated) this.state.procurementSpent += cost;
    this.shipment({ [g]: quantity }, `Market / ${RESOURCES[g].name}`);
    return ok('Purchased. A freighter will deliver through the anchorage.');
  }
  sellResource(g, quantity) {
    if (!RESOURCES[g] || !Number.isInteger(quantity) || quantity < 1 || !this.has({ [g]: quantity }))
      return no('Not enough delivered, unallocated material.');
    const m = this.state.market[g];
    if (m.stock + quantity > 400) return no('The local market is saturated.');
    this.consume({ [g]: quantity }, 'Spot market sale');
    m.stock += quantity;
    this.money(Math.floor(m.price * quantity * 0.78), `Sell ${quantity} ${RESOURCES[g].name}`);
    return ok('Materials sold to a station buyer.');
  }
  buyAsset(template) {
    if (!this.unlocked(template)) return no('This vessel requires research.');
    if (this.committedAssets() >= 160) return no('Fleet capacity reached.');
    const t = TEMPLATE[template];
    if (!this.money(-Math.round(t.price * 1.16), `Buy ${t.name}`)) return no('Insufficient credits.');
    this.shipment({}, `Delivery / ${t.name}`, { template });
    return ok('Vessel purchased. Delivery is on its way to the station.');
  }
  sellAsset(id) {
    const a = this.state.fleet.find((a) => a.id === id);
    if (!a || a.status !== 'idle') return no('Recall this vessel before selling it.');
    this.money(Math.floor(TEMPLATE[a.template].price * a.condition), `Sell ${a.name}`);
    this.state.fleet = this.state.fleet.filter((x) => x !== a);
    return ok('Vessel sold.');
  }
  serviceAsset(id) {
    const a = this.state.fleet.find((a) => a.id === id);
    if (!a || a.status !== 'idle' || a.condition >= 0.999) return no('Recall a worn vessel to service it.');
    if (this.state.jobs.length >= 30) return no('The service queue is full.');
    const cost = Math.ceil((1 - a.condition) * TEMPLATE[a.template].price * 0.08);
    if (!this.money(-cost, `Service ${a.name}`)) return no('Insufficient credits.');
    a.status = 'servicing';
    this.state.jobs.push({
      id: this.id('job'),
      kind: 'repair',
      assetId: id,
      name: a.name,
      recipe: { parts: 3 },
      duration: 45,
      elapsed: 0,
      status: 'queued',
    });
    return ok('Vessel entered the service queue.');
  }
  upgrade(id) {
    const f = FACILITIES[id],
      level = this.state.facilities[id];
    if (!f || level >= f.max) return no('Facility is already fully upgraded.');
    if (!this.money(-f.base * level, `Upgrade ${f.name} to ${level + 1}`)) return no('Insufficient credits.');
    this.state.facilities[id]++;
    for (const e of this.cargo.edges)
      e.capacity = (e.type === 'belt' ? 4 : 7) + (this.state.facilities.logistics - 1) * 2;
    this.event(`${f.name} upgraded to level ${level + 1}.`, 'success');
    return ok('Facility upgraded.');
  }
  startResearch(id) {
    const r = RESEARCH.find((r) => r.id === id);
    if (!r || this.state.study || this.state.research.includes(id))
      return no('Choose an unfinished project with an available research team.');
    if (r.prerequisite && !this.state.research.includes(r.prerequisite))
      return no('Complete the prerequisite research first.');
    if (this.state.cash < r.cost || !this.has(r.samples))
      return no('Research needs its credit budget and delivered material samples.');
    this.money(-r.cost, `Research ${r.name}`);
    this.consume(r.samples, `Research samples: ${r.name}`);
    this.state.study = { id, elapsed: 0 };
    return ok('Research started.');
  }
  storageLimit() {
    return 260 + (this.state.facilities.logistics - 1) * 180;
  }
  setPolicy(g, target, sellAbove) {
    if (
      !RESOURCES[g] ||
      !Number.isInteger(target) ||
      !Number.isInteger(sellAbove) ||
      target < 0 ||
      sellAbove < 0 ||
      target > this.storageLimit() ||
      sellAbove > this.storageLimit() ||
      (sellAbove && sellAbove <= target)
    )
      return no(
        'Use stock targets within warehouse capacity, with the sell threshold above the buy target. Zero disables a rule.'
      );
    this.state.policies[g] = { target, sellAbove };
    return ok('Stock policy saved. Incoming purchases count toward the target.');
  }
  setBudget(kind, value) {
    if (
      !['procurementBudget', 'growthBudget'].includes(kind) ||
      !Number.isInteger(value) ||
      value < 0 ||
      value > 100000
    )
      return no('Use a budget between 0 and 100,000 credits.');
    this.state[kind] = value;
    return ok('Budget updated.');
  }
  toggleProcessing(g) {
    if (!RECIPES[g]) return no('Unknown processing lane.');
    this.state.processing[g] = !this.state.processing[g];
    return ok(`${RESOURCES[g].name} processing ${this.state.processing[g] ? 'enabled' : 'paused'}.`);
  }
  update(dt) {
    const s = this.state;
    this.cargo.update(dt);
    for (const y of this.sim.yards) this.updateBay(y, dt);
    this.galaxy.update(dt);
    if (s.study) {
      const r = RESEARCH.find((r) => r.id === s.study.id);
      s.study.elapsed += dt * (1 + (s.facilities.lab - 1) * 0.5) * this.sim.grid.efficiency;
      if (s.study.elapsed >= r.time) {
        s.research.push(r.id);
        s.study = null;
        this.event(`${r.name} researched. New templates are available.`, 'success');
      }
    }
    for (const b of s.batches) {
      b.elapsed += dt * this.sim.grid.efficiency;
      if (b.elapsed >= RECIPES[b.good].time) {
        this.cargo.create('foundry', b.good, RECIPES[b.good].output, 'company refining');
        b.done = true;
      }
    }
    s.batches = s.batches.filter((b) => !b.done);
    if (this.time >= s.nextTick) {
      s.nextTick = this.time + 1;
      this.tick();
    }
  }
  updateBay(y, dt) {
    const s = this.state;
    let job = s.jobs.find((j) => j.id === y.companyJob);
    if (!job) {
      for (const id of y.workerIds) {
        const n = this.sim.npcs.find((n) => n.id === id);
        if (n) n.task = null;
      }
      y.workerIds = [];
      job = s.jobs.find((j) => j.status === 'queued');
      if (!job) {
        y.idle = true;
        y.blocked = 'Available';
        y.stage = 0;
        y.progress = 0;
        return;
      }
      y.companyJob = job.id;
      job.status = 'delivering';
      y.vessel = job.name;
      const template = job.template && TEMPLATE[job.template];
      y.length = template ? 200 + template.tier * 100 + (template.income ? 100 : 0) : 560;
      y.width = template?.role === 'Scout' ? 100 : template?.environments ? 190 : 145;
      y.kind = job.kind;
      y.stage = 0;
      y.progress = 0;
      y.idle = false;
      this.sim.assignCrew(y, 'shipyard', y.entry, 3);
    }
    if (job.status === 'delivering') {
      for (const [g, q] of Object.entries(job.recipe)) this.cargo.request('shipyard', g, q);
      if (!this.sim.crewReady(y)) {
        y.blocked = 'Crew in transit';
        return;
      }
      if (!this.cargo.consumeRecipe('shipyard', job.recipe, job.name)) {
        const missing = Object.entries(job.recipe)
          .filter(([g, q]) => this.cargo.amount('shipyard', g) < q)
          .map(([g, q]) => `${Math.ceil(q - this.cargo.amount('shipyard', g))} ${RESOURCES[g].name}`);
        y.blocked = `Awaiting ${missing.join(', ')}`;
        return;
      }
      job.status = 'working';
      this.event(`${job.name} started in ${y.id === 'yard-0' ? 'Atlas One' : 'Atlas Two'}.`);
    }
    y.blocked = null;
    const level = s.facilities[job.kind === 'repair' ? 'repair' : 'yard'];
    job.elapsed += dt * this.sim.grid.efficiency * (1 + (level - 1) * 0.3);
    const phase = Math.min(5.999, (job.elapsed / job.duration) * 6);
    y.stage = Math.floor(phase);
    y.progress = phase % 1;
    if (job.elapsed >= job.duration) {
      if (job.kind === 'construction') {
        this.addAsset(job.template, 'Atlas shipyards');
        s.manufactured++;
        this.sim.metrics.builtShips++;
      } else {
        const o = s.orders.find((o) => o.id === job.orderId);
        if (o) o.repaired = true;
        const a = s.fleet.find((a) => a.id === job.assetId);
        if (a) {
          a.status = 'idle';
          a.condition = 1;
        }
        s.serviced++;
        this.sim.metrics.repairs++;
      }
      this.event(
        `${job.name} complete. ${job.orderId ? 'Fulfill its order to collect payment.' : 'Available in your fleet.'}`,
        'success'
      );
      s.jobs = s.jobs.filter((j) => j !== job);
      y.companyJob = null;
      y.idle = true;
      for (const id of y.workerIds) {
        const n = this.sim.npcs.find((n) => n.id === id);
        if (n) n.task = null;
      }
      y.workerIds = [];
    }
  }
  tick() {
    const s = this.state;
    for (const o of s.orders)
      if (o.status === 'accepted' && this.time >= o.deadline) {
        o.status = 'failed';
        o.completed = this.time;
        s.failedOrders++;
        s.reputation = Math.max(0, s.reputation - 4);
        s.jobs = s.jobs.filter((j) => j.orderId !== o.id || j.status === 'working');
        this.event(`Deadline missed: ${this.orderName(o)}. Your owned stock remains yours.`, 'warning');
      }
    for (const sh of s.shipments)
      if (sh.status === 'transit' && this.time >= sh.eta) {
        sh.status = 'waiting';
        this.sim.nextArrival = Math.min(this.sim.nextArrival, this.time);
      }
    for (const b of this.cargo.boxes)
      if (
        b.state === 'stored' &&
        b.node.startsWith('dock') &&
        this.cargo.hasCapacity('freight', b.commodity, b.quantity)
      )
        this.cargo.send(b, 'freight');
    for (const b of this.cargo.boxes)
      if (
        b.state === 'stored' &&
        b.node === 'foundry' &&
        ['alloy', 'parts'].includes(b.commodity) &&
        !(
          b.commodity === 'alloy' &&
          s.processing.parts &&
          this.cargo.amount('foundry', 'alloy') <= 8 * s.facilities.refinery
        ) &&
        this.cargo.hasCapacity('freight', b.commodity, b.quantity)
      )
        this.cargo.send(b, 'freight');
    this.cargo.boxes = this.cargo.boxes.filter((b) => b.state !== 'consumed');
    for (const [g, enabled] of Object.entries(s.processing)) {
      const r = RECIPES[g];
      if (
        !enabled ||
        s.batches.filter((b) => b.good === g).length >= s.facilities.refinery ||
        this.total(g) + s.batches.filter((b) => b.good === g).length * r.output >
          Math.max(50, s.policies[g].target) ||
        !this.cargo.hasCapacity('foundry', g, r.output)
      )
        continue;
      for (const [input, q] of Object.entries(r.input))
        this.cargo.request('foundry', input, q * s.facilities.refinery);
      if (this.cargo.consumeRecipe('foundry', r.input, `Refine ${g}`))
        s.batches.push({ good: g, elapsed: 0 });
    }
    if (this.time >= s.procurementCycle) {
      s.procurementCycle = this.time + 60;
      s.procurementSpent = 0;
    }
    for (const [g, p] of Object.entries(s.policies)) {
      const missing = Math.floor(p.target - this.total(g) - this.inbound(g));
      if (missing > 0) this.buyResource(g, Math.min(missing, 40), true);
      if (p.sellAbove && this.total(g, true) > p.sellAbove)
        this.sellResource(g, Math.min(20, Math.floor(this.total(g, true) - p.sellAbove)));
    }
    if (this.time >= s.nextMarket) {
      s.nextMarket = this.time + 60;
      for (const [g, m] of Object.entries(s.market)) {
        m.stock = Math.min(260, m.stock + (g === 'antimatter' ? 3 : g === 'exotics' ? 8 : 35));
        m.price = Math.round(RESOURCES[g].price * (0.85 + s.war.pressure * 0.28 + (260 - m.stock) / 650));
      }
    }
    if (this.time >= s.nextOffers) {
      s.nextOffers = this.time + 120;
      s.orders = s.orders.filter((o) => o.status !== 'offered' || this.time - o.offered < 480);
      const archive = s.orders.filter((o) => ['success', 'failed'].includes(o.status)).slice(-30);
      s.orders = [...archive, ...s.orders.filter((o) => ['offered', 'accepted'].includes(o.status))];
      if (s.orders.filter((o) => o.status === 'offered').length < 8) {
        const pool = TEMPLATES.filter((t) => this.buildable(t.id));
        const t = pool[Math.floor(this.sim.random() * pool.length)];
        this.addOrder(
          t.id,
          1 + Math.floor(this.sim.random() * 2),
          1000 + t.time * 3,
          ['Humanity Fleet', 'Civitas Transit', 'Outer Belt Cooperative'][Math.floor(this.sim.random() * 3)]
        );
        this.addRepairOrder(this.state.cash < 2500 || this.sim.random() < 0.3);
      }
    }
    if (this.time >= s.war.next) {
      s.war.phase = (s.war.phase + 1) % 4;
      s.war.next = this.time + 240;
      s.war.pressure = [0.25, 0.7, 0.95, 0.4][s.war.phase];
      this.event(
        [
          'Front stabilizing. Civilian trade is recovering.',
          'Fleet mobilization. Naval demand and route hazards are rising.',
          'Frontier offensive. Convoys face heavy disruption.',
          'Relief corridor opened. Service docks expect returning ships.',
        ][s.war.phase],
        'war'
      );
    }
    s.shipments = s.shipments.filter((sh) => sh.status !== 'departed' || this.time - sh.completed < 120);
    if (this.time >= s.nextAccounts) {
      s.nextAccounts = this.time + 60;
      for (const a of s.fleet)
        if (a.status === 'passenger') {
          if (a.condition < 0.5) {
            a.status = 'idle';
            this.event(`${a.name} returned for service.`, 'warning');
          } else {
            this.money(
              Math.round(TEMPLATE[a.template].income * (1 - s.war.pressure * 0.12)),
              `Passenger service: ${a.name}`
            );
            a.condition -= 0.006;
          }
        }
    }
  }
  alerts() {
    const result = [];
    for (const y of this.sim.yards)
      if (!y.idle && y.blocked) result.push({ text: `${y.vessel}: ${y.blocked}`, tab: 'production' });
    if (this.state.orders.some((o) => this.ready(o)))
      result.push({ text: 'Order requirements met. Fulfill manually to get paid.', tab: 'orders' });
    if (this.state.orders.some((o) => o.status === 'accepted' && o.deadline - this.time < 120))
      result.push({ text: 'An order deadline is less than two minutes away.', tab: 'orders' });
    for (const site of this.state.galaxy.sites)
      if (site.outpost?.status === 'active' && !site.outpost.haulers.length)
        result.push({
          text: `${site.name}: production is accumulating. Assign a hauler.`,
          tab: 'galaxy',
          site: site.id,
        });
    if (this.state.cash < 3000)
      result.push({ text: 'Low cash. Dockside inspection orders require no materials.', tab: 'orders' });
    return result.slice(0, 6);
  }
}
