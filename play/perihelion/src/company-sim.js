import { IndustrialSim } from './industrial-sim.js';
import { FreightNetwork } from './freight-network.js';
import { Company } from './company-economy.js';
import { EXPANSIONS } from './megaworld.js';

export class CompanySim extends IndustrialSim {
  constructor(options = {}) {
    super(options);
    this.world.expansions = [
      ...EXPANSIONS,
      ...Array.from({ length: 12 }, (_, i) => ({
        id: `module-${i + 4}`,
        name: `${['Ember', 'Juniper', 'Aurora'][Math.floor(i / 4)]} ${['Habitat', 'Gardens', 'Works', 'Arcade'][i % 4]}`,
        x: (110 + (i % 6) * 72) * 16,
        y: (444 + Math.floor(i / 6) * 52) * 16,
        w: 60 * 16,
        h: 40 * 16,
        kind: ['habitat', 'garden', 'factory', 'market'][i % 4],
        color: ['#bfa6d5', '#95c9a0', '#e8ab76', '#8ab9de'][i % 4],
        description: 'A civic district commissioned as the company and its workforce grow.',
      })),
    ];
    this.companyFreight = new FreightNetwork(this, { seedStock: false, serviceReserves: false });
    this.companyFreight.hasCapacity = (node, good, q = 10) =>
      this.companyFreight.amount(node, good) + this.companyFreight.inbound(node, good) + q <=
      (node === 'freight' ? this.company.storageLimit() : 240);
    this.company = new Company(this);
    for (const y of this.yards) {
      for (const id of y.workerIds) {
        const n = this.npcs.find((n) => n.id === id);
        if (n) n.task = null;
      }
      y.workerIds = [];
      y.idle = true;
      y.companyJob = null;
      y.progress = 0;
      y.stage = 0;
    }
    this.messages = [];
    this.history = [];
    this.broadcast(
      'PORT AUTHORITY',
      'Perihelion Company charter active. Atlas dry docks are ready for your first order.',
      { x: 7800, y: 3400 }
    );
  }
  updateYards(dt) {
    if (this.company) {
      for (const e of this.companyFreight.edges)
        e.closedUntil = this.freight.edges.find((x) => x.id === e.id).closedUntil;
      this.company.update(dt);
    }
  }
  updatePlayer(dt) {
    const before = this.player.credits;
    super.updatePlayer(dt);
    if (this.company && this.player.credits > before)
      this.company.money(this.player.credits - before, 'Emergency assistance');
  }
  yardPhase(y) {
    return y.idle ? 'available for company work' : super.yardPhase(y);
  }
  updateConstruction(dt) {
    if (!this.company) return;
    const s = this.company.state,
      b = this.construction;
    if (b.index >= this.world.expansions.length) return;
    const demand =
      1 +
      Math.floor(
        (s.manufactured + s.serviced + this.company.galaxy.state.sites.filter((x) => x.outpost).length * 4) /
          6
      );
    if (b.index >= demand) {
      b.blocked = 'Housing follows company employment';
      return;
    }
    if (s.growthPaid !== b.index) {
      if (s.growthBudget < 2000 || s.cash < 2000) {
        b.blocked = 'Civic expansion needs a 2,000 credit module budget';
        return;
      }
      this.company.money(-2000, `Civic district ${b.index + 1}`);
      s.growthPaid = b.index;
    }
    super.updateConstruction(dt);
  }
  spawnShip(dockIndex = null, stage = 0) {
    if (!super.spawnShip(dockIndex, stage)) return false;
    // Keep one public berth available so civic fuel and utility supplies cannot be starved by private work.
    const delivery =
      this.ships.filter((s) => s.companyShipment).length < 2
        ? this.company?.state.shipments.find((s) => s.status === 'waiting')
        : null;
    if (delivery) {
      const ship = this.ships[this.ships.length - 1];
      ship.companyShipment = delivery.id;
      ship.name = delivery.label.toUpperCase();
      ship.color = '#87c8bb';
      ship.manifest = [];
      ship.quantities = [];
      for (const [g, total] of Object.entries(delivery.goods))
        for (let q = total; q > 0; q -= 10) {
          ship.manifest.push(g);
          ship.quantities.push(Math.min(q, 10));
        }
      delivery.status = 'docking';
      delivery.shipId = ship.id;
      this.company.event(`${delivery.label} cleared for approach.`, 'logistics');
    }
    return true;
  }
  freightForShip(ship) {
    return ship.companyShipment ? this.companyFreight : this.freight;
  }
  onShipUnloaded(ship) {
    const s = this.company?.state.shipments.find((s) => s.id === ship.companyShipment);
    if (!s || s.status !== 'docking') return;
    s.status = 'complete';
    s.completed = this.time;
    if (s.template) this.company.addAsset(s.template, 'Market purchase');
    if (s.siteId)
      for (const [g, q] of Object.entries(s.goods))
        this.company.galaxy.state.delivered[g] = (this.company.galaxy.state.delivered[g] || 0) + q;
    this.company.event(`${s.label} unloaded. Cargo is moving through Undertow.`, 'success');
  }
  onShipDeparted(ship) {
    const s = this.company?.state.shipments.find((s) => s.id === ship.companyShipment);
    if (s?.assetId) this.company.galaxy.tripComplete(s.assetId);
    if (s) {
      s.status = 'departed';
      s.completed = this.time;
    }
  }
  updateShips(dt) {
    const tug = this.company?.state.fleet.filter((a) => a.status === 'port').length || 0;
    // Tug assistance accelerates only alignment and clamping, preserving the actual docking phases.
    for (const ship of this.ships)
      if (ship.companyShipment && [1, 2].includes(ship.stage))
        ship.progress +=
          (dt / (ship.stage === 1 ? 18 : 7)) *
          Math.min(0.6, tug * 0.15 + (this.company.state.facilities.logistics - 1) * 0.1);
    super.updateShips(dt);
  }
}
