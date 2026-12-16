import { SITES, HOME, TEMPLATE, RESOURCES } from './company-catalog.js';

const ok = (message) => ({ ok: true, message });
const no = (message) => ({ ok: false, message });
export class CompanyGalaxy {
  constructor(company) {
    this.company = company;
    company.state.galaxy = {
      sites: SITES.map((s) => ({ ...s, surveyed: s.id === 'cinder', survey: null, outpost: null })),
      delivered: {},
      mined: {},
      nextService: 60,
    };
  }
  get state() {
    return this.company.state.galaxy;
  }
  get fleet() {
    return this.company.state.fleet;
  }
  site(id) {
    return this.state.sites.find((s) => s.id === id);
  }
  travel(site) {
    return 25 + Math.hypot(site.x - HOME.x, site.y - HOME.y) * 0.28;
  }
  scout(id, assetId) {
    const site = this.site(id),
      a = this.fleet.find((a) => a.id === assetId);
    if (!site || site.surveyed || site.survey)
      return no('This site is already surveyed or has a survey in progress.');
    if (!a || TEMPLATE[a.template].role !== 'Scout' || a.status !== 'idle' || a.condition < 0.6)
      return no('Select an idle, serviceable scout.');
    if (!this.company.consume({ fuel: 3 }, 'Survey expedition'))
      return no('Surveying requires 3 units of delivered deuterium.');
    const duration = this.travel(site) * 1.5;
    site.survey = { assetId, duration, elapsed: 0 };
    a.status = 'scouting';
    a.mission = { site: id };
    this.company.event(`${a.name} departed to survey ${site.name}.`);
    return ok('Scout dispatched. The survey will reveal extraction requirements.');
  }
  deploy(id, assetId) {
    const site = this.site(id),
      a = this.fleet.find((a) => a.id === assetId),
      t = a && TEMPLATE[a.template];
    if (!site?.surveyed || site.outpost) return no('Survey an unclaimed site first.');
    if (
      !a ||
      a.status !== 'idle' ||
      a.condition < 0.6 ||
      !t.environments?.includes(site.kind) ||
      (site.rig && a.template !== site.rig && a.template !== 'stellar')
    )
      return no('Select an idle rig compatible with this deposit.');
    if (!this.company.money(-site.lease, `Lease and commission ${site.name}`))
      return no('Insufficient credits for the site lease.');
    a.status = 'deploying';
    a.mission = { site: id };
    site.outpost = {
      rigId: assetId,
      status: 'deploying',
      elapsed: 0,
      duration: this.travel(site) + 50,
      level: 1,
      stock: 0,
      raw: 0,
      condition: a.condition,
      haulers: [],
      escortId: null,
      refinery: false,
      refining: false,
      paused: false,
      maintenance: true,
      transportPaused: false,
      shipped: 0,
      extracted: 0,
      blocked: null,
    };
    this.company.event(`${t.name} deployment bound for ${site.name}.`, 'milestone');
    return ok('Deployment launched. Construction and commissioning are automatic.');
  }
  installRefinery(id, assetId) {
    const site = this.site(id),
      a = this.fleet.find((a) => a.id === assetId);
    if (!site?.outpost || site.good !== 'ore' || site.outpost.refinery)
      return no('A refinery pod requires an ore outpost without an installed refinery.');
    if (!a || a.template !== 'refinery' || a.status !== 'idle')
      return no('Select an idle Hearth refinery pod.');
    a.status = 'deploying';
    a.mission = { site: id, refinery: true, elapsed: 0, duration: this.travel(site) + 35 };
    site.outpost.refinery = 'deploying';
    return ok('Refinery pod en route. The output will become hull alloy after commissioning.');
  }
  assignRoute(id, assetId) {
    const site = this.site(id),
      a = this.fleet.find((a) => a.id === assetId);
    if (!site?.outpost || site.outpost.status !== 'active')
      return no('Wait for the outpost to finish commissioning.');
    if (!a || a.status !== 'idle' || !TEMPLATE[a.template].capacity || a.condition < 0.6)
      return no('Choose an idle, serviceable hauler.');
    a.status = 'route';
    a.mission = { site: id, phase: 'waiting', elapsed: 0 };
    site.outpost.haulers.push(assetId);
    this.company.event(`${a.name} assigned to ${site.name} / Perihelion.`);
    return ok(
      'Route connected. The hauler will handle loading, travel, docking, and unloading automatically.'
    );
  }
  assignEscort(id, assetId) {
    const site = this.site(id),
      a = this.fleet.find((a) => a.id === assetId);
    if (!site?.outpost || site.outpost.escortId) return no('Choose an outpost without an escort.');
    if (!a || a.status !== 'idle' || a.template !== 'escort' || a.condition < 0.6)
      return no('Choose an idle Picket escort.');
    site.outpost.escortId = assetId;
    a.status = 'escort';
    a.mission = { site: id };
    return ok('Escort assigned. Route disruption risk reduced by 75%.');
  }
  assignService(id) {
    const a = this.fleet.find((a) => a.id === id),
      t = a && TEMPLATE[a.template];
    if (!a || a.status !== 'idle' || a.condition < 0.6 || (!t.income && t.role !== 'Tug'))
      return no('Choose an idle passenger vessel or tug.');
    a.status = t.role === 'Tug' ? 'port' : 'passenger';
    return ok(
      t.role === 'Tug'
        ? 'Tug assigned to company docking operations.'
        : 'Passenger service started. Net fares are paid each minute.'
    );
  }
  recall(id) {
    const a = this.fleet.find((a) => a.id === id);
    if (!a || ['idle', 'servicing', 'deployed', 'deploying', 'scouting'].includes(a.status))
      return no('This asset cannot be recalled in its current state.');
    if (a.status === 'route' && a.mission.phase !== 'waiting') {
      a.mission.recall = true;
      return ok('Recall ordered. The hauler will finish its current delivery first.');
    }
    this.release(a);
    return ok('Vessel recalled to your available fleet.');
  }
  release(a) {
    const site = a.mission && this.site(a.mission.site);
    if (site?.outpost) {
      site.outpost.haulers = site.outpost.haulers.filter((id) => id !== a.id);
      if (site.outpost.escortId === a.id) site.outpost.escortId = null;
    }
    a.status = 'idle';
    a.mission = null;
  }
  upgrade(id) {
    const site = this.site(id),
      o = site?.outpost;
    if (!o || o.status !== 'active' || o.level >= 3) return no('Choose an active outpost below level 3.');
    if (!this.company.money(-4500 * o.level, `Upgrade ${site.name}`)) return no('Insufficient credits.');
    o.level++;
    return ok('Extraction and storage capacity increased.');
  }
  toggle(id, key) {
    const o = this.site(id)?.outpost;
    if (
      !o ||
      !['paused', 'transportPaused', 'maintenance', 'refining'].includes(key) ||
      (key === 'refining' && o.refinery !== true)
    )
      return no('This outpost control is unavailable.');
    if (key === 'refining' && (o.stock > 0.001 || o.raw > 0.001))
      return no('Empty the output buffer before switching processing mode.');
    o[key] = !o[key];
    return ok('Outpost policy updated.');
  }
  output(site) {
    return site.outpost?.refining ? 'alloy' : site.good;
  }
  rate(site) {
    return (
      site.rate *
      site.outpost.level *
      (1 + (this.company.state.facilities.lab - 1) * 0.12) *
      Math.max(0.2, site.outpost.condition)
    );
  }
  capacity(site) {
    return 180 * site.outpost.level;
  }
  tripComplete(assetId) {
    const a = this.fleet.find((a) => a.id === assetId);
    if (!a || a.status !== 'route') return;
    if (a.mission.recall || a.condition < 0.5) {
      this.company.event(`${a.name} returned to the fleet${a.condition < 0.5 ? ' for service' : ''}.`);
      this.release(a);
    } else {
      a.mission.phase = 'waiting';
      a.mission.elapsed = 0;
      delete a.mission.goods;
    }
  }
  update(dt) {
    const c = this.company;
    for (const site of this.state.sites) {
      if (site.survey) {
        site.survey.elapsed += dt;
        if (site.survey.elapsed >= site.survey.duration) {
          const a = this.fleet.find((a) => a.id === site.survey.assetId);
          if (a) {
            a.condition = Math.max(0, a.condition - 0.015);
            a.status = 'idle';
            a.mission = null;
          }
          site.surveyed = true;
          site.survey = null;
          c.event(
            `Survey complete: ${site.name}. ${RESOURCES[site.good].name} deposit confirmed.`,
            'success'
          );
        }
      }
      const o = site.outpost;
      if (!o) continue;
      if (o.status === 'deploying') {
        o.elapsed += dt;
        if (o.elapsed >= o.duration) {
          o.status = 'active';
          const a = this.fleet.find((a) => a.id === o.rigId);
          if (a) a.status = 'deployed';
          c.event(`${site.name} commissioned. Assign a hauler to bring its output home.`, 'success');
        }
        continue;
      }
      const freeRaw = o.refining
        ? (this.capacity(site) - o.stock) / 0.8 - o.raw
        : this.capacity(site) - o.stock;
      o.blocked = o.paused
        ? 'Extraction paused'
        : site.reserve <= 0
          ? 'Deposit exhausted'
          : o.condition < 0.15
            ? 'Maintenance required'
            : freeRaw < 0.000001
              ? 'Storage full: increase hauling capacity'
              : null;
      if (!o.blocked) {
        const q = Math.max(0, Math.min(site.reserve, freeRaw, (this.rate(site) * dt) / 60));
        site.reserve -= q;
        o.extracted += q;
        this.state.mined[site.good] = (this.state.mined[site.good] || 0) + q;
        if (o.refining) o.raw += q;
        else o.stock += q;
      }
      if (o.refining && o.raw >= 10 && o.stock + 8 <= this.capacity(site)) {
        o.raw -= 10;
        o.stock += 8;
      }
      o.condition = Math.max(0, o.condition - dt * 0.0001);
      const rig = this.fleet.find((a) => a.id === o.rigId);
      if (rig) rig.condition = o.condition;
    }
    for (const a of this.fleet) {
      const m = a.mission;
      if (a.status === 'deploying' && m?.refinery) {
        m.elapsed += dt;
        if (m.elapsed >= m.duration) {
          const o = this.site(m.site).outpost;
          o.refinery = true;
          a.status = 'deployed';
          o.raw += o.stock;
          o.stock = 0;
          o.refining = true;
          c.event(
            `Hearth refinery commissioned at ${this.site(m.site).name}. Ore now becomes alloy before shipping.`,
            'success'
          );
        }
      }
      if (a.status !== 'route') continue;
      const site = this.site(m.site),
        o = site.outpost;
      const capacity = TEMPLATE[a.template].capacity;
      if (m.phase === 'waiting') {
        if (m.recall || a.condition < 0.5) {
          this.release(a);
          continue;
        }
        if (o.transportPaused || o.stock < Math.min(20, capacity * 0.25)) continue;
        const good = this.output(site);
        if (c.total(good) + c.inbound(good) >= c.storageLimit()) {
          m.blocked = 'Destination storage full';
          continue;
        }
        if (!c.has({ fuel: 2 }) || c.state.cash < 25) {
          m.blocked = 'Needs 2 deuterium and 25 credits for the next voyage';
          continue;
        }
        c.consume({ fuel: 2 }, `Route fuel: ${a.name}`);
        c.money(-25, `Port & transit fees: ${a.name}`);
        m.blocked = null;
        m.phase = 'outbound';
        m.elapsed = 0;
        m.duration = this.travel(site);
      } else if (m.phase === 'outbound') {
        m.elapsed += dt;
        if (m.elapsed >= m.duration) {
          m.phase = 'loading';
          m.elapsed = 0;
          m.duration = 12;
        }
      } else if (m.phase === 'loading') {
        m.elapsed += dt;
        if (m.elapsed >= m.duration) {
          const good = this.output(site);
          const quantity = Math.max(
            0,
            Math.min(
              capacity,
              Math.floor(o.stock),
              Math.floor(c.storageLimit() - c.total(good) - c.inbound(good))
            )
          );
          o.stock -= quantity;
          o.shipped += quantity;
          m.goods = { [this.output(site)]: quantity };
          m.phase = 'returning';
          m.elapsed = 0;
          m.duration = this.travel(site);
          const risk = site.risk * c.state.war.pressure * (o.escortId ? 0.25 : 1);
          if (c.sim.random() < risk) {
            m.duration += 50;
            a.condition = Math.max(0.1, a.condition - 0.12);
            c.event(
              `${a.name} diverted around a war patrol near ${site.name}. Cargo intact; arrival delayed.`,
              'warning'
            );
          }
        }
      } else if (m.phase === 'returning') {
        m.elapsed += dt;
        if (m.elapsed >= m.duration) {
          const shipment = c.shipment(m.goods, `${a.name} / ${site.name}`, {
            status: 'waiting',
            eta: c.time,
            assetId: a.id,
            siteId: site.id,
          });
          m.phase = 'docking';
          m.shipmentId = shipment.id;
          a.condition = Math.max(0.1, a.condition - 0.012);
          c.sim.nextArrival = Math.min(c.sim.nextArrival, c.time);
        }
      }
    }
    if (c.time >= this.state.nextService) {
      this.state.nextService = c.time + 60;
      for (const site of this.state.sites) {
        const o = site.outpost;
        if (!o || o.status !== 'active' || !o.maintenance) continue;
        if (c.money(-70 * o.level, `Remote maintenance: ${site.name}`))
          o.condition = Math.min(1, o.condition + 0.1);
      }
    }
  }
}
