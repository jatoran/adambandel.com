import {
  Megaworld,
  SECTORS,
  DOCKS,
  DRYDOCKS,
  SALVAGE_BERTH,
  EXPANSIONS,
  AIRLOCKS,
  STOPS,
  center,
  WIDTH,
  HEIGHT,
} from './megaworld.js';
import { Maintenance } from './maintenance.js';
import { FreightNetwork, advance, compactPath } from './freight-network.js';

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
export const SHIP_PHASES = [
  'approach',
  'tug assist',
  'clamping',
  'equalizing',
  'unloading',
  'fuel & export loading',
  'releasing',
  'departing',
];
const FIRST = [
  'Bex',
  'Orin',
  'Mara',
  'Sol',
  'Pax',
  'Ivo',
  'Tala',
  'Neri',
  'Fenn',
  'Kato',
  'Jun',
  'Vela',
  'Rook',
  'Asha',
  'Rune',
  'Edda',
  'Kit',
  'Sana',
  'Lio',
  'Noor',
  'Zed',
  'Rhea',
];
const LAST = [
  'Vale',
  'Chen',
  'Okoro',
  'Moss',
  'Reed',
  'Park',
  'Sato',
  'Voss',
  'Khan',
  'Nash',
  'Rao',
  'Quill',
];
export class IndustrialSim {
  constructor({ seed = 81723, diagnostics = null } = {}) {
    this.seed = seed;
    this.rngState = seed >>> 0;
    this.diagnostics = diagnostics;
    this.time = 0;
    this.serial = 0;
    this.world = new Megaworld();
    this.messages = [];
    this.history = [];
    this.incidents = [];
    this.responders = [];
    this.npcs = [];
    this.ships = [];
    this.arrivals = 0;
    this.departures = 0;
    this.nextArrival = 24;
    this.nextIncident = 70;
    this.nextBalance = 0;
    this.nextSpeech = 8;
    this.nextDemand = 1;
    this.grid = {
      reactors: [true, true, true],
      generation: 0,
      demand: 0,
      battery: 100,
      heat: 27,
      pressure: 100,
      oxygen: 98,
      efficiency: 1,
      loadShed: false,
      solar: 1,
      foodCycle: 0,
      wasteCycle: 0,
      fuelCycle: 0,
      coolantCycle: 0,
    };
    this.metrics = {
      repairs: 0,
      builtShips: 0,
      wrecks: 0,
      modules: 0,
      mining: 0,
      shuttles: 0,
      patrols: 0,
      incidentsResolved: 0,
      playerRepairs: 0,
      convoys: 0,
      exports: 0,
    };
    this.player = {
      id: 'player',
      name: 'You',
      x: 6904,
      y: 3944,
      path: [],
      waypoint: 0,
      direction: 1,
      step: 0,
      moving: false,
      color: '#cfba88',
      skin: '#ddba9b',
      hair: '#494654',
      hat: false,
      isPlayer: true,
      mode: 'walk',
      oxygen: 100,
      credits: 60,
      tool: null,
      transit: null,
    };
    const start = this.world.nearest(this.player.x, this.player.y);
    Object.assign(this.player, start);
    this.freight = new FreightNetwork(this);
    this.foundry = { stage: 'smelting', progress: 0, reserved: false, cycles: 0, blocked: null };
    this.yards = DRYDOCKS.map((d, i) => ({
      ...d,
      kind: i ? 'construction' : 'repair',
      vessel: i ? 'NEW HORIZON' : 'IRON PILGRIM',
      stage: 0,
      progress: i ? 0.18 : 0.35,
      reserved: false,
      cycles: 0,
      workerIds: [],
      blocked: null,
    }));
    this.salvage = {
      ...SALVAGE_BERTH,
      stage: 0,
      progress: 0.35,
      serial: 1,
      hazard: 'reactor',
      contained: false,
      reserved: false,
      workerIds: [],
      recovered: 0,
    };
    this.construction = { index: 0, stage: 0, progress: 0.15, reserved: false, workerIds: [], blocked: null };
    this.traffic = [];
    this.spawnPopulation();
    this.maintenance = new Maintenance(this);
    for (let i = 0; i < 3; i++) this.spawnShip(i, i === 0 ? 4 : i === 1 ? 2 : 0);
    for (let i = 0; i < 24; i++) this.spawnTraffic(i);
    this.broadcast(
      'DISPATCH',
      'Leviathan is accepting inbound freight. Atlas dry docks and the Breakers are active.',
      center('harbor')
    );
    this.log('simulation.start', { seed, rooms: this.world.rooms.length, population: this.npcs.length });
  }
  random() {
    let t = (this.rngState = (this.rngState + 0x6d2b79f5) >>> 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  range(a, b) {
    return a + (b - a) * this.random();
  }
  log(operation, data = {}) {
    this.diagnostics?.log('info', 'industry', operation, {
      simTime: Math.round(this.time * 10) / 10,
      ...data,
    });
  }
  broadcast(name, text, point, kind = 'operation') {
    const msg = {
      id: ++this.serial,
      time: this.time,
      name,
      text,
      channel: 'radio',
      kind,
      x: point?.x ?? 0,
      y: point?.y ?? 0,
    };
    this.messages.push(msg);
    this.history.push(msg);
    if (this.messages.length > 240) this.messages.shift();
    if (this.history.length > 120) this.history.shift();
    this.log('radio.broadcast', { entityId: msg.id, kind, name });
  }
  say(npc, text) {
    const heard = this.player.mode === 'walk' && this.world.canHear(this.player, npc);
    this.messages.push({
      id: ++this.serial,
      time: this.time,
      name: npc.name,
      text,
      channel: 'local',
      heard,
      x: npc.x,
      y: npc.y,
    });
    if (this.messages.length > 240) this.messages.shift();
    npc.speechUntil = this.time + 3;
  }
  spawnPopulation() {
    for (const s of SECTORS.filter((s) => s.id !== 'expansion'))
      for (
        let i = 0;
        i <
        (s.kind === 'habitat'
          ? 30
          : s.kind === 'port'
            ? 36
            : ['factory', 'warehouse', 'yard', 'salvage', 'market'].includes(s.kind)
              ? 18
              : 12);
        i++
      ) {
        const p = this.world.nearest(s.x + this.range(24, s.w - 24), s.y + this.range(24, s.h - 24));
        if (!p) continue;
        const id = this.npcs.length;
        this.npcs.push({
          id: `crew-${id}`,
          name: `${FIRST[id % FIRST.length]} ${LAST[Math.floor(id / FIRST.length) % LAST.length]}`,
          home: s.id,
          ...p,
          color: ['#bf9c72', '#79abae', '#cb856b', '#9693ba', '#9fb07c'][id % 5],
          skin: ['#d5ac8c', '#a97f65', '#b1c9b1', '#c5b1cb'][id % 4],
          hair: ['#34374a', '#bdba9f', '#7a564a'][id % 3],
          species: ['human', 'synth', 'luman', 'human', 'cephalid', 'human', 'sylvan'][id % 7],
          role: ['Engineer', 'Cargo technician', 'Mechanic', 'Surveyor'][id % 4],
          hat: id % 3 === 0,
          step: 0,
          direction: 1,
          moving: false,
          path: [],
          waypoint: 0,
          timer: this.range(0, 12),
          action: 'Starting shift',
          task: null,
          phase: 'idle',
          speechUntil: 0,
        });
      }
    for (const y of this.yards) this.assignCrew(y, 'shipyard', y.entry, 3);
    this.assignCrew(this.salvage, 'salvage', this.salvage.entry, 3);
    this.assignCrew(this.construction, 'expansion', center('expansion'), 4);
  }
  assignCrew(job, home, target, count) {
    const candidates = this.npcs
      .filter((n) => !n.task)
      .sort(
        (a, b) =>
          (a.home === home ? -100000 : 0) +
          dist(a, target) -
          ((b.home === home ? -100000 : 0) + dist(b, target))
      );
    job.workerIds = [];
    for (const n of candidates.slice(0, count)) {
      n.task = job.id || (job === this.salvage ? 'salvage' : 'construction');
      n.action =
        job.kind === 'repair'
          ? 'Replacing damaged hull systems'
          : job.kind === 'construction'
            ? 'Assembling a new vessel'
            : job === this.salvage
              ? 'Breaking and sorting the wreck'
              : 'Installing the Dawn extension';
      n.path = compactPath(
        this.world.path(n, { x: target.x + (job.workerIds.length - 1) * 24, y: target.y + 24 })
      );
      n.waypoint = 0;
      job.workerIds.push(n.id);
    }
  }
  crewReady(job) {
    return job.workerIds.some((id) => {
      const n = this.npcs.find((n) => n.id === id);
      return n && !n.path.length;
    });
  }
  spawnShip(dockIndex = null, stage = 0) {
    const free = DOCKS.filter((d) => !this.ships.some((s) => s.dockId === d.id));
    const dock = dockIndex === null ? free[0] : DOCKS[dockIndex];
    if (!dock || this.ships.some((s) => s.dockId === dock.id)) return false;
    const number = ++this.serial,
      names = [
        'CATHEDRAL OF DUST',
        'SEVEN DISTANT SUNS',
        'LOW ORBIT SAINT',
        'THE LONG RETURN',
        'AMBER LEVIATHAN',
        'PILGRIM ENGINE',
      ];
    const manifest = Array.from({ length: 8 }, () => {
      const needs = ['ore', 'fuel', 'coolant', 'alloy']
        .map((g) => ({
          g,
          amount: this.freight.boxes
            .filter((b) => b.commodity === g && b.state !== 'consumed')
            .reduce((n, b) => n + b.quantity, 0),
        }))
        .sort((a, b) => a.amount - b.amount);
      return needs[Math.floor(this.random() * 2)].g;
    });
    const s = {
      id: `vessel-${number}`,
      name: names[this.arrivals % names.length],
      dockId: dock.id,
      stage,
      progress: 0,
      x: dock.x + 2100,
      y: dock.y - 500,
      length: this.range(440, 610),
      width: this.range(170, 215),
      color: ['#8da9ac', '#c2a47c', '#9a9ab8'][this.arrivals % 3],
      manifest,
      unloaded: 0,
      cargoTimer: 0,
      fuel: stage >= 4 ? 0.28 : 0,
      fuelReserved: false,
      exportIds: [],
      exportsLoaded: 0,
      crew: 0,
      crewIds: [],
      returned: 0,
      completed: false,
    };
    this.ships.push(s);
    this.arrivals++;
    this.positionShip(s);
    this.log('ship.arrive', { entityId: s.id, dock: dock.id, name: s.name });
    return true;
  }
  positionShip(s) {
    const d = DOCKS.find((d) => d.id === s.dockId),
      p = s.progress,
      t = p * p * (3 - 2 * p);
    if (s.stage === 0) {
      s.x = d.x + 1900 - t * 1560;
      s.y = d.y - 500 + t * 500;
    } else if (s.stage === 1) {
      s.x = d.x + 340 - t * 240;
      s.y = d.y;
    } else if (s.stage < 7) {
      s.x = d.x + 100;
      s.y = d.y;
    } else {
      s.x = d.x + 100 + t * 2100;
      s.y = d.y + t * 450;
    }
  }
  unloadCrew(ship) {
    const d = DOCKS.find((d) => d.id === ship.dockId);
    for (let i = 0; i < 6; i++) {
      const id = `visitor-${++this.serial}`,
        n = {
          id,
          name: `${FIRST[this.serial % FIRST.length]} / ${ship.name.split(' ')[0]}`,
          home: 'harbor',
          shipId: ship.id,
          ...d.entry,
          color: ship.color,
          skin: '#c4a48f',
          hair: '#453846',
          species: i === 2 ? 'synth' : 'human',
          role: 'Freighter crew',
          step: 0,
          direction: 3,
          path: [],
          waypoint: 0,
          timer: i * 0.8,
          phase: 'idle',
          action: 'Clearing customs',
          task: null,
          speechUntil: 0,
        };
      this.npcs.push(n);
      ship.crewIds.push(id);
    }
    ship.crew = 6;
  }
  updateShips(dt) {
    for (const s of this.ships) {
      const d = DOCKS.find((d) => d.id === s.dockId);
      const imports = this.freightForShip?.(s) || this.freight;
      const duration = [30, 18, 7, 8, 1, 18, 8, 30][s.stage];
      if (s.stage === 4) {
        s.cargoTimer += dt * this.grid.efficiency;
        if (!s.crewIds.length) this.unloadCrew(s);
        if (
          s.cargoTimer >= 4 &&
          s.unloaded < s.manifest.length &&
          imports.hasCapacity(d.id, s.manifest[s.unloaded], s.quantities?.[s.unloaded] || 10)
        ) {
          s.cargoTimer = 0;
          const good = s.manifest[s.unloaded];
          imports.create(d.id, good, s.quantities?.[s.unloaded] || 10, s.id);
          s.unloaded++;
          this.log('ship.crane.unload', { entityId: s.id, container: s.unloaded });
        }
        s.progress = s.manifest.length ? s.unloaded / s.manifest.length : 1;
        if (
          s.unloaded >= s.manifest.length &&
          imports.boxes.every((b) => b.source !== s.id || b.node !== d.id)
        )
          this.changeShipStage(s);
      } else if (s.stage === 5) {
        if (!s.fuelReserved)
          s.fuelReserved = this.freight.consume('harbor', 'fuel', 6, 'freighter refuelling');
        if (s.fuelReserved) s.fuel = clamp(s.fuel + dt / 18, 0, 1);
        s.progress = s.fuel;
        if (!s.exportIds.length) {
          const boxes = this.freight.boxes
            .filter(
              (b) =>
                b.state === 'stored' &&
                !b.exportFor &&
                ['freight', 'foundry', 'salvage', 'hydro', 'hangar', 'waste'].includes(b.node) &&
                this.freight.amount(b.node, b.commodity) > 50
            )
            .sort(
              (a, b) => this.freight.amount(b.node, b.commodity) - this.freight.amount(a.node, a.commodity)
            );
          for (const box of boxes.slice(0, 16))
            if (this.freight.send(box, d.id)) {
              box.exportFor = s.id;
              s.exportIds.push(box.id);
            }
        }
        s.cargoTimer += dt;
        if (s.cargoTimer >= 2) {
          const box = this.freight.boxes.find(
            (b) => b.exportFor === s.id && b.state === 'stored' && b.node === d.id
          );
          if (box) {
            const quantity = box.quantity;
            s.loadingCargo = { commodity: box.commodity, until: this.time + 2 };
            this.freight.consumed[box.commodity] = (this.freight.consumed[box.commodity] || 0) + quantity;
            box.state = 'consumed';
            box.quantity = 0;
            s.exportsLoaded++;
            this.metrics.exports += quantity;
            this.log('ship.crane.export', { entityId: s.id, cargo: box.id, quantity });
            s.cargoTimer = 0;
          }
        }
        if (s.fuel >= 1 && s.exportsLoaded >= s.exportIds.length) {
          for (const id of s.crewIds) {
            const n = this.npcs.find((n) => n.id === id);
            if (n && !n.returning) {
              n.returning = true;
              n.action = 'Returning to airlock';
              n.path = compactPath(this.world.path(n, d.entry));
              n.waypoint = 0;
            }
          }
          if (s.returned === s.crewIds.length) this.changeShipStage(s);
        }
      } else {
        s.progress += dt / duration;
        if (s.progress >= 1) {
          if (s.stage === 7) {
            s.completed = true;
            this.onShipDeparted?.(s);
            this.departures++;
            this.broadcast('ANCHORAGE', `${s.name} outbound. Berth ${d.name} is clear.`, d);
          } else this.changeShipStage(s);
        }
      }
      this.positionShip(s);
    }
    this.ships = this.ships.filter((s) => !s.completed);
    if (this.time >= this.nextArrival) {
      if (this.spawnShip()) this.nextArrival = this.time + this.range(25, 45);
      else this.nextArrival = this.time + 8;
    }
  }
  changeShipStage(s) {
    if (s.stage === 4) this.onShipUnloaded?.(s);
    s.stage++;
    s.progress = 0;
    this.log('ship.phase', { entityId: s.id, phase: SHIP_PHASES[s.stage] });
    if (s.stage === 2)
      this.broadcast(
        'TUG CONTROL',
        `${s.name} on final alignment. Clamps extending.`,
        DOCKS.find((d) => d.id === s.dockId)
      );
    if (s.stage === 4)
      this.broadcast(
        'CUSTOMS',
        `${s.name}: manifest cleared. Container cranes are taking the load.`,
        DOCKS.find((d) => d.id === s.dockId)
      );
  }
  updatePeople(dt) {
    for (const n of this.npcs) {
      n.moving = !!n.path.length;
      if (n.path.length) {
        const oldX = n.x,
          oldY = n.y;
        if (advance(n, n.path, dt * (n.returning ? 95 : n.task ? 82 : 58))) {
          n.path = [];
          n.timer = this.range(4, 18);
        }
        n.step += dt * 9;
        n.direction = Math.abs(n.x - oldX) > Math.abs(n.y - oldY) ? (n.x > oldX ? 2 : 3) : n.y > oldY ? 1 : 0;
      } else if (n.returning) {
        const s = this.ships.find((s) => s.id === n.shipId);
        if (s) {
          s.returned++;
          s.crew--;
          n.boarded = true;
        }
        continue;
      } else if (n.task) {
        n.phase = 'working';
        continue;
      } else {
        n.timer -= dt;
        if (n.timer > 0) continue;
        const room = this.world.rooms.find((s) => s.id === n.home) || SECTORS[0];
        const props = this.world.props.filter((p) => p.sector === room.id && p.type !== 'partition'),
          station = props.length ? props[Math.floor(this.random() * props.length)] : null;
        const target = station
          ? this.world.nearest(station.x + station.w / 2, station.y + station.h + 16)
          : this.world.nearest(room.x + this.range(32, room.w - 32), room.y + this.range(32, room.h - 32));
        n.path = target ? compactPath(this.world.path(n, target)) : [];
        n.waypoint = 0;
        n.timer = this.range(4, 18);
        n.action =
          {
            warehouse: 'Checking freight seals',
            reactor: 'Inspecting the coolant loop',
            factory: 'Moving between fabrication cells',
            garden: 'Harvesting and checking the beds',
            habitat: 'Walking home from shift',
            salvage: 'Sorting recovered equipment',
            yard: 'Collecting replacement tools',
            port: 'Clearing incoming cargo',
          }[room.kind] || 'On station rounds';
        n.phase = 'activity';
      }
    }
    this.npcs = this.npcs.filter((n) => !n.boarded);
    if (this.time > this.nextSpeech) {
      this.nextSpeech = this.time + 2.8;
      const nearby = this.npcs.filter((n) => dist(n, this.player) < 240);
      const pool = nearby.length ? nearby : this.npcs;
      const speaker = pool[Math.floor(this.random() * pool.length)];
      if (speaker) this.say(speaker, this.localLine(speaker));
    }
  }
  localLine(n) {
    const lines = {
      harbor: [
        `The next lift is ${this.freight.boxes.filter((b) => b.state === 'queued').length} pallets deep. Keep the crosswalk clear.`,
        `Tug control has ${this.ships.length} freighters on the board.`,
        `I can see the clamp lights. Wait for green.`,
      ],
      shipyard: [
        `Atlas one is on ${this.yardPhase(this.yards[0])}.`,
        `Watch the gantry. New engine coming through.`,
        `That hull looked a lot worse when it arrived.`,
      ],
      reactor: [
        `Bus load is ${Math.round(this.grid.demand)} megawatts.`,
        `Battery reserve at ${Math.round(this.grid.battery)} percent.`,
        `Check the return pipe before opening the valve.`,
      ],
      salvage: [
        `Wreck ${this.salvage.serial}: ${this.salvagePhase()}.`,
        `That core is going into containment. Nobody cuts until it is safe.`,
        `Another pallet of recovered metal for Vulcan.`,
      ],
      warrens: [
        `You can hear the freight rail through this wall.`,
        `I left my boots in the other service passage.`,
        `Taking the tram to the next shift.`,
      ],
    };
    return (lines[n.home] || [
      'Keep the yellow lane clear.',
      'Dispatch has the next work order.',
      'The night shift left the tools by the lift.',
    ])[Math.floor(this.random() * 3)];
  }
  yardPhase(y) {
    return (
      y.kind === 'repair'
        ? ['inspection', 'panel removal', 'engine replacement', 'hull welding', 'systems test', 'departure']
        : [
            'keel assembly',
            'frame construction',
            'engine installation',
            'hull plating',
            'pressure test',
            'launch',
          ]
    )[y.stage];
  }
  updateYards(dt) {
    for (const y of this.yards) {
      y.blocked = null;
      if (y.stage === 5) {
        y.progress += dt / 24;
        if (y.progress >= 1) {
          if (y.kind === 'repair') this.metrics.repairs++;
          else this.metrics.builtShips++;
          y.cycles++;
          this.broadcast(
            'ATLAS',
            `${y.vessel} cleared for flight. ${y.kind === 'repair' ? 'Repairs signed off.' : 'New vessel commissioned.'}`,
            y
          );
          y.stage = 0;
          y.progress = 0;
          y.reserved = false;
          y.vessel =
            y.kind === 'repair'
              ? ['IRON PILGRIM', 'NIGHT FERRY', 'STILL WATER'][y.cycles % 3]
              : `HORIZON ${y.cycles + 1}`;
        }
        continue;
      }
      if (!this.crewReady(y)) {
        y.blocked = 'Waiting for the yard crew';
        continue;
      }
      if (!y.reserved) {
        const recipe =
          y.stage === 0
            ? {}
            : y.stage === 2
              ? { parts: 6 }
              : y.stage < 4
                ? { alloy: 6, parts: 2 }
                : { parts: 1 };
        if (!this.freight.consumeRecipe('shipyard', recipe, y.id)) {
          y.blocked = 'Waiting for physical parts delivery';
          continue;
        }
        y.reserved = true;
        this.log('yard.work.start', { entityId: y.id, vessel: y.vessel, phase: this.yardPhase(y) });
      }
      y.progress += (dt * this.grid.efficiency) / (y.kind === 'repair' ? 24 : 32);
      if (y.progress >= 1) {
        y.progress = 0;
        y.stage++;
        y.reserved = false;
        this.log('yard.work.complete', { entityId: y.id, stage: y.stage });
      }
    }
  }
  salvagePhase() {
    return [
      'towing wreck',
      'drone inspection',
      'hazard containment',
      'stripping equipment',
      'cutting hull',
      'recovering materials',
    ][this.salvage.stage];
  }
  updateSalvage(dt) {
    const s = this.salvage;
    if (s.stage > 1 && !this.crewReady(s)) return;
    s.blocked = null;
    const products =
      s.stage === 2 && s.hazard === 'reactor'
        ? { fuel: 10 }
        : s.stage === 3
          ? { parts: 14 }
          : s.stage === 4
            ? { ore: 46, waste: 8 }
            : {};
    if (Object.entries(products).some(([g, q]) => !this.freight.hasCapacity('salvage', g, q))) {
      s.blocked = 'Recovery buffers full / awaiting freight';
      return;
    }
    const duration = [25, 16, 22, 22, 30, 12][s.stage];
    s.progress += (dt * this.grid.efficiency) / duration;
    if (s.progress >= 1) {
      s.progress = 0;
      s.stage++;
      this.log('salvage.phase', { wreck: s.serial, phase: this.salvagePhase() });
      if (s.stage === 2)
        this.broadcast(
          'BREAKERS',
          `Wreck ${s.serial}: ${s.hazard === 'reactor' ? 'an intact reactor' : s.hazard === 'ordnance' ? 'unexploded ordnance' : 'unknown biological residue'} detected. Containment field engaged.`,
          s,
          'hazard'
        );
      if (s.stage === 3) {
        s.contained = true;
        this.broadcast(
          'CONTAINMENT',
          `Wreck ${s.serial} is safe to cut. ${s.hazard === 'reactor' ? 'Recovered fuel sent for processing.' : 'Hazard sealed in an isolated cask.'}`,
          s
        );
        if (s.hazard === 'reactor') this.freight.create('salvage', 'fuel', 10, `wreck-${s.serial}`);
      }
      if (s.stage === 4) this.freight.create('salvage', 'parts', 14, `wreck-${s.serial}`);
      if (s.stage === 5) {
        this.freight.create('salvage', 'ore', 46, `wreck-${s.serial}`);
        this.freight.create('salvage', 'waste', 8, `wreck-${s.serial}`);
        s.recovered += 60;
      }
      if (s.stage === 6) {
        s.stage = 0;
        s.serial++;
        s.contained = false;
        s.hazard = ['reactor', 'ordnance', 'biological'][s.serial % 3];
        this.metrics.wrecks++;
      }
    }
  }
  constructionPhase() {
    return this.construction.index >= (this.world.expansions || EXPANSIONS).length
      ? 'All districts commissioned'
      : [
          'module delivery',
          'structural frame',
          'deck installation',
          'utility connections',
          'pressure testing',
          'open to residents',
        ][this.construction.stage];
  }
  updateConstruction(dt) {
    const expansions = this.world.expansions || EXPANSIONS;
    const b = this.construction;
    b.blocked = null;
    if (b.index >= expansions.length) return;
    if (b.stage > 0 && !this.crewReady(b)) {
      b.blocked = 'Construction crew in transit';
      return;
    }
    if (!b.reserved) {
      const recipe =
        b.stage === 1
          ? { alloy: 18 }
          : b.stage === 2
            ? { alloy: 10 }
            : b.stage === 3
              ? { parts: 12, coolant: 2 }
              : {};
      if (recipe.coolant) this.freight.request('expansion', 'coolant', 10);
      if (!this.freight.consumeRecipe('expansion', recipe, 'station expansion')) {
        b.blocked = 'Waiting for structural supplies';
        return;
      }
      b.reserved = true;
      this.log('construction.phase.start', { module: b.index, phase: this.constructionPhase() });
    }
    b.progress += (dt * this.grid.efficiency) / [30, 38, 35, 35, 20, 8][b.stage];
    if (b.progress >= 1) {
      b.progress = 0;
      b.stage++;
      b.reserved = false;
      if (b.stage === 5) {
        this.world.commission(b.index);
        this.metrics.modules++;
        this.broadcast(
          'DAWN ENGINEERING',
          `${expansions[b.index].name} has passed pressure testing. The bulkhead is open.`,
          { x: expansions[b.index].x, y: expansions[b.index].y }
        );
        this.log('construction.commission', { module: b.index });
        const room = expansions[b.index];
        for (let i = 0; i < 8; i++) {
          let n = this.npcs.find((n) => n.home === 'warrens' && !n.task);
          if (i >= 4 && n) {
            n = {
              ...n,
              id: `settler-${++this.serial}`,
              name: `${FIRST[this.serial % FIRST.length]} Dawn`,
              ...center('expansion'),
              path: [],
              waypoint: 0,
              task: null,
              carrying: null,
              maintenanceStage: null,
            };
            this.npcs.push(n);
            this.log('resident.arrived', { entityId: n.id, module: b.index });
          }
          if (n) {
            n.home = room.id;
            n.action = 'Moving into the new district';
            n.path = compactPath(this.world.path(n, { x: room.x + room.w / 2, y: room.y + room.h / 2 }));
            n.waypoint = 0;
          }
        }
      } else if (b.stage === 6) {
        b.index++;
        b.stage = 0;
        if (b.index < expansions.length)
          this.broadcast(
            'DAWN ENGINEERING',
            `Construction tender bringing ${expansions[b.index].name} into position.`,
            center('expansion')
          );
      }
    }
  }
  updateIndustry(dt) {
    const f = this.foundry;
    f.blocked = null;
    const output = f.stage === 'smelting' ? 'alloy' : 'parts',
      capacity =
        this.freight.hasCapacity('foundry', output, 12) && this.freight.hasCapacity('foundry', 'waste', 2);
    if (!f.reserved && capacity) {
      const recipe = f.stage === 'smelting' ? { ore: 10 } : { alloy: 8 };
      if (this.freight.consumeRecipe('foundry', recipe, 'fabrication')) f.reserved = true;
      else f.blocked = `Awaiting ${f.stage === 'smelting' ? 'recovered metal' : 'alloy'}`;
    }
    if (!capacity) f.blocked = 'Output buffers full';
    if (f.reserved && capacity) {
      f.progress += (dt * this.grid.efficiency) / 12;
      if (f.progress >= 1) {
        this.freight.create(
          'foundry',
          f.stage === 'smelting' ? 'alloy' : 'parts',
          f.stage === 'smelting' ? 12 : 10,
          'Vulcan fabrication'
        );
        this.freight.create('foundry', 'waste', 2, 'fabrication offcuts');
        f.stage = f.stage === 'smelting' ? 'machining' : 'smelting';
        f.progress = 0;
        f.reserved = false;
        f.cycles++;
      }
    }
    const g = this.grid;
    g.foodCycle += dt * this.grid.efficiency;
    g.wasteCycle += dt * this.grid.efficiency;
    g.fuelCycle += dt;
    g.coolantCycle += dt;
    if (g.foodCycle >= 45) {
      if (
        this.freight.hasCapacity('hydro', 'food', 8) &&
        this.freight.consume('hydro', 'coolant', 1, 'hydroponic water')
      ) {
        this.freight.create('hydro', 'food', 8, 'hydroponics');
        g.foodCycle = 0;
      } else g.foodCycle = 44;
    }
    if (g.wasteCycle >= 28) {
      if (
        this.freight.hasCapacity('waste', 'coolant', 4) &&
        this.freight.hasCapacity('waste', 'ore', 3) &&
        this.freight.consume('waste', 'waste', 6, 'reclamation')
      ) {
        this.freight.create('waste', 'coolant', 4, 'reclamation');
        this.freight.create('waste', 'ore', 3, 'reclamation');
      }
      g.wasteCycle = 0;
    }
    if (g.fuelCycle >= 50) {
      for (let i = 0; i < 3; i++)
        if (g.reactors[i] && !this.freight.consume('reactor', 'fuel', 1, 'fusion core'))
          g.reactors[i] = false;
      g.fuelCycle = 0;
      this.freight.consume('market', 'food', Math.ceil(this.npcs.length / 40), 'crew meals');
      this.freight.create('waste', 'waste', 3, 'station life support');
    }
    if (g.coolantCycle >= 36) {
      this.freight.consume('coolant', 'coolant', 1, 'heat rejection');
      g.coolantCycle = 0;
    }
  }
  updateGrid(dt) {
    const g = this.grid;
    g.demand =
      72 +
      this.yards.filter((y) => !y.idle && y.stage < 5).length * 18 +
      (this.foundry.reserved ? 24 : 0) +
      (this.construction.index < (this.world.expansions || EXPANSIONS).length && !this.construction.blocked
        ? 16
        : 0) +
      this.freight.boxes.filter((b) => b.state === 'moving').length * 0.35 +
      (this.companyFreight?.boxes.filter((b) => b.state === 'moving').length || 0) * 0.35 +
      (this.company?.state.batches.length || 0) * 9 +
      (this.company?.state.study ? 12 : 0);
    g.generation = g.reactors.filter(Boolean).length * 62 + g.solar * 22;
    const deficit = g.demand - g.generation;
    g.battery = clamp(g.battery - deficit * dt * 0.007, 0, 100);
    g.loadShed = deficit > 0;
    g.efficiency =
      (deficit > 0 ? (g.battery > 3 ? 0.76 : 0.3) : 1) * (0.85 + 0.15 * (this.maintenance?.health() ?? 1));
    const coolant = this.freight.amount('coolant', 'coolant') > 0;
    const targetHeat = 28 + g.demand * 0.22 + (coolant ? 0 : 42);
    g.heat += (targetHeat - g.heat) * Math.min(1, dt * 0.03);
    const leaks = this.incidents.filter((i) => i.kind === 'leak' && i.state !== 'resolved').length;
    g.pressure = clamp(g.pressure + (leaks ? -1.3 : 0.65) * dt, 65, 100);
    g.oxygen = clamp(g.oxygen + (this.freight.amount('hydro', 'coolant') > 0 ? 0.08 : -0.015) * dt, 80, 100);
    // Refuelled idle cores restart after dispatch verifies the feed reservoir.
    if (
      !this.incidents.some((i) => i.kind === 'reactor' && i.state !== 'resolved') &&
      this.freight.amount('reactor', 'fuel') > 2
    )
      g.reactors = g.reactors.map(() => true);
  }
  spawnTraffic(i) {
    const kind = ['miner', 'shuttle', 'patrol', 'convoy'][i % 4],
      home =
        kind === 'shuttle'
          ? { x: 8000, y: 3920 }
          : kind === 'convoy'
            ? { x: 9860 + (i % 3) * 80, y: 4540 + Math.floor(i / 4) * 46 }
            : center('hangar'),
      target =
        kind === 'miner'
          ? { x: 10400 + (i % 3) * 440, y: 6950 + (i % 5) * 170 }
          : kind === 'shuttle'
            ? { x: 1800, y: 8100 }
            : kind === 'patrol'
              ? { x: 11000, y: 1400 + i * 130 }
              : { x: 11600, y: 3200 + (i % 5) * 90 };
    this.traffic.push({
      id: `traffic-${i}`,
      kind,
      home,
      target,
      x: home.x,
      y: home.y,
      phase: 'outbound',
      progress: (i % 6) / 6,
      wait: 0,
      angle: 0,
      loaded: false,
    });
  }
  updateTraffic(dt) {
    for (const t of this.traffic) {
      if (t.wait > 0) {
        t.wait -= dt;
        continue;
      }
      if (
        t.kind === 'miner' &&
        t.phase === 'returning' &&
        t.progress > 0.98 &&
        !this.freight.hasCapacity('hangar', 'ore', 8)
      ) {
        t.wait = 3;
        continue;
      }
      const start = t.phase === 'outbound' ? t.home : t.target,
        end = t.phase === 'outbound' ? t.target : t.home;
      t.progress += dt / (t.kind === 'shuttle' ? 44 : t.kind === 'convoy' ? 62 : 38);
      const p = clamp(t.progress, 0, 1);
      t.x = start.x + (end.x - start.x) * p;
      t.y = start.y + (end.y - start.y) * p + Math.sin(p * Math.PI) * 180;
      t.angle = Math.atan2(end.y - start.y, end.x - start.x);
      if (t.progress >= 1) {
        t.progress = 0;
        if (t.phase === 'outbound') {
          t.phase = 'returning';
          t.wait = t.kind === 'miner' ? 18 : t.kind === 'convoy' ? 24 : 8;
          t.loaded = t.kind === 'miner';
        } else {
          t.phase = 'outbound';
          t.wait = t.kind === 'convoy' ? Math.max(12, 120 - (this.time % 120)) : 12;
          if (t.kind === 'miner') {
            this.freight.create('hangar', 'ore', 8, t.id);
            this.metrics.mining++;
          }
          if (t.kind === 'shuttle') this.metrics.shuttles++;
          if (t.kind === 'patrol') this.metrics.patrols++;
          if (t.kind === 'convoy') this.metrics.convoys++;
          t.loaded = false;
        }
      }
    }
  }
  triggerIncident(kind = null) {
    const kinds = ['debris', 'fire', 'reactor', 'leak', 'disabled'];
    kind = kind || kinds[this.metrics.incidentsResolved % kinds.length];
    if (this.incidents.some((i) => i.kind === kind && i.state !== 'resolved')) return null;
    const points = {
        debris: { x: 2860, y: 720 },
        fire: center('freight'),
        reactor: center('reactor'),
        leak: { x: 2152, y: 3240 },
        disabled: { x: 9820, y: 2860 },
      },
      point = points[kind];
    if (!point) return null;
    const i = {
      id: `incident-${++this.serial}`,
      kind,
      ...point,
      state: 'responding',
      progress: 0,
      age: 0,
      createdAt: this.time,
      droneId: null,
      playerHelp: 0,
    };
    this.incidents.push(i);
    const from = kind === 'fire' || kind === 'reactor' ? center('hangar') : { x: 1336, y: 3256 };
    const r = {
      id: `response-${++this.serial}`,
      incidentId: i.id,
      ...from,
      home: from,
      phase: 'outbound',
      progress: 0,
      angle: 0,
      exterior: !['fire', 'reactor'].includes(kind),
      path: [],
      waypoint: 0,
    };
    if (!r.exterior) r.path = compactPath(this.world.path(from, point));
    i.droneId = r.id;
    this.responders.push(r);
    if (kind === 'leak') {
      this.world.closeBulkhead(i.id, 2080, 3200, 32, 80);
      this.replanForBulkhead();
    }
    if (kind === 'reactor') {
      this.grid.reactors[1] = false;
      this.grid.reactors[2] = false;
    }
    if (kind === 'debris') this.grid.solar = 0.25;
    if (kind === 'fire') {
      const e = this.freight.edges.find((e) => e.a === 'harbor' && e.b === 'freight');
      e.closedUntil = this.time + 90;
      i.edgeId = e.id;
    }
    const messages = {
      debris: 'Debris strike on the solar wing. Exterior repair drones dispatched.',
      fire: 'Freight bay fire. Bulkhead closed, suppression crew inbound. Routing freight through Vulcan.',
      reactor: 'Helios cores two and three have tripped. Batteries online. Nonessential loads reduced.',
      leak: 'Pressure loss in the western service gallery. Isolation shutters sealed. Hull team dispatched.',
      disabled: 'Disabled survey ship drifting across the approach lane. Rescue tug responding.',
    };
    this.broadcast('STATION ALERT', messages[kind], point, 'alert');
    this.log('incident.start', { entityId: i.id, kind });
    return i;
  }
  updateIncidents(dt) {
    if (this.time >= this.nextIncident) {
      this.triggerIncident();
      this.nextIncident = this.time + this.range(90, 125);
    }
    for (const r of this.responders) {
      const i = this.incidents.find((i) => i.id === r.incidentId);
      if (!i) continue;
      const target = r.phase === 'returning' ? r.home : i;
      if (r.phase === 'working') continue;
      let arrived;
      if (r.exterior) {
        const d = dist(r, target),
          step = dt * 260;
        r.angle = Math.atan2(target.y - r.y, target.x - r.x);
        if (d <= step) {
          r.x = target.x;
          r.y = target.y;
          arrived = true;
        } else {
          r.x += ((target.x - r.x) / d) * step;
          r.y += ((target.y - r.y) / d) * step;
        }
      } else arrived = advance(r, r.path, dt * 180);
      if (arrived) {
        if (r.phase === 'returning') r.done = true;
        else {
          r.phase = 'working';
          i.state = 'repairing';
          this.log('incident.response.arrived', { entityId: i.id, drone: r.id });
        }
      }
    }
    for (const i of this.incidents) {
      if (i.state === 'resolved') continue;
      i.age += dt;
      if (i.state === 'repairing') {
        i.progress += dt / (i.kind === 'disabled' ? 28 : 24);
        if (i.progress >= 1) this.resolveIncident(i);
      }
    }
    this.responders = this.responders.filter((r) => !r.done);
    this.incidents = this.incidents.filter((i) => i.state !== 'resolved' || this.time - i.resolvedAt < 35);
  }
  replanForBulkhead() {
    for (const n of [...this.npcs, this.player]) {
      if (!this.world.canWalk(n.x, n.y) && (!n.mode || n.mode === 'walk')) {
        const safe = this.world.nearest(n.x, n.y);
        if (safe) Object.assign(n, safe);
      }
      if (n.path?.length && (!n.mode || n.mode === 'walk')) {
        const target = n.path.at(-1);
        n.path = compactPath(this.world.path(n, target));
        n.waypoint = 0;
      }
    }
    const t = this.player.transit;
    if (t) {
      t.path = compactPath(this.world.path(t, t.path.at(-1)));
      t.waypoint = 0;
    }
    this.log('bulkhead.routes.replanned');
  }
  resolveIncident(i) {
    if (i.state === 'resolved') return;
    i.state = 'resolved';
    i.progress = 1;
    i.resolvedAt = this.time;
    this.metrics.incidentsResolved++;
    if (i.kind === 'leak') this.world.openBulkhead(i.id);
    if (i.kind === 'reactor') this.grid.reactors = [true, true, true];
    if (i.kind === 'debris') this.grid.solar = 1;
    if (i.edgeId) this.freight.edges.find((e) => e.id === i.edgeId).closedUntil = 0;
    const r = this.responders.find((r) => r.id === i.droneId);
    if (r) {
      r.phase = 'returning';
      r.path = r.exterior ? [] : compactPath(this.world.path(r, r.home));
      r.waypoint = 0;
    }
    this.broadcast(
      'ENGINEERING',
      `${{ debris: 'Solar wing restored', fire: 'Fire contained and freight bay reopened', reactor: 'Fusion cores synchronized. Station power restored', leak: 'Hull patch pressure-tested. Gallery reopened', disabled: 'Disabled vessel secured and towed out of the lane' }[i.kind]}.`,
      i,
      'resolved'
    );
    this.log('incident.resolved', {
      entityId: i.id,
      kind: i.kind,
      elapsed: this.time - i.createdAt,
      playerHelp: i.playerHelp,
    });
  }
  availableAction() {
    const p = this.player;
    if (p.transit) return { type: 'riding', label: `Tram to ${p.transit.name}`, disabled: true };
    if (p.mode === 'skiff') return { type: 'land', label: 'Return maintenance skiff to its pad' };
    const emergency = this.incidents.find((i) => i.state !== 'resolved' && dist(p, i) < 90);
    if (emergency) return { type: 'repair', id: emergency.id, label: `Assist ${emergency.kind} response` };
    const a = AIRLOCKS.find((a) => dist(p, a) < 75);
    if (a)
      return {
        type: 'airlock',
        id: a.id,
        label: p.mode === 'eva' ? 'Cycle airlock / enter station' : 'Cycle airlock / begin EVA',
      };
    if (p.mode === 'eva') return { type: 'return', label: 'Call suit rescue / return to airlock' };
    const hangar = center('hangar');
    if (dist(p, hangar) < 85)
      return { type: 'tram', id: 'hangar', skiff: true, label: 'Flight desk / tram and maintenance skiffs' };
    const stop = STOPS.find((s) => dist(p, s) < 85);
    if (stop) return { type: 'tram', id: stop.id, label: 'Board the station tram' };
    return null;
  }
  interact(destination = null) {
    const a = this.availableAction(),
      p = this.player;
    if (!a || a.disabled)
      return { ok: false, message: 'Walk to an airlock, tram stop, flight deck or active repair.' };
    if (a.type === 'repair') {
      const i = this.incidents.find((i) => i.id === a.id);
      p.tool = { incidentId: i.id, progress: 0 };
      return { ok: true, message: 'Repair tool engaged. Stay nearby for ten seconds.' };
    }
    if (a.type === 'airlock') {
      p.mode = p.mode === 'eva' ? 'walk' : 'eva';
      p.oxygen = 100;
      p.path = [];
      p.lastAirlock = a.id;
      this.log('player.airlock', { mode: p.mode, airlock: a.id });
      return {
        ok: true,
        message:
          p.mode === 'eva'
            ? 'EVA suit sealed. WASD thrusters. E near the airlock to return.'
            : 'Airlock pressure equalized. Welcome aboard.',
      };
    }
    if (a.type === 'return') {
      this.returnPlayer();
      return { ok: true, message: 'Suit rescue returned you to the airlock.' };
    }
    if (a.type === 'tram' && a.skiff && destination === 'skiff') {
      p.mode = 'skiff';
      p.path = [];
      p.skiffHome = { x: p.x, y: p.y };
      this.log('player.skiff.launch');
      return { ok: true, message: 'Maintenance skiff launched. WASD to fly. E to return to the pad.' };
    }
    if (a.type === 'land') {
      Object.assign(p, p.skiffHome);
      p.mode = 'walk';
      this.log('player.skiff.land');
      return { ok: true, message: 'Skiff docked at Kepler.' };
    }
    if (a.type === 'tram') {
      if (!destination) return { ok: true, chooseTram: true, skiff: !!a.skiff };
      const stop = STOPS.find((s) => s.id === destination);
      if (!stop || stop.id === a.id) return { ok: false, message: 'Choose a different tram stop.' };
      const path = compactPath(this.world.path(p, stop));
      if (!path.length) return { ok: false, message: 'That tram connection is unavailable.' };
      p.transit = { id: stop.id, name: stop.name, path, waypoint: 0, x: p.x, y: p.y };
      p.path = [];
      this.log('player.tram.board', { destination });
      return { ok: true, message: `Tram departing for ${stop.name}.` };
    }
    return { ok: false, message: 'No action available.' };
  }
  returnPlayer() {
    const a = AIRLOCKS.find((a) => a.id === this.player.lastAirlock) || AIRLOCKS[0];
    Object.assign(this.player, { x: a.x, y: a.y, mode: 'walk', oxygen: 100, path: [], tool: null });
    this.log('player.eva.rescue');
  }
  navigate(x, y) {
    const p = this.player;
    if (p.transit) return false;
    if (p.mode !== 'walk') {
      p.path = [{ x: clamp(x, 64, WIDTH - 64), y: clamp(y, 64, HEIGHT - 64) }];
      p.waypoint = 0;
      return true;
    }
    const target = this.world.nearest(x, y, 5);
    if (!target) return false;
    const path = compactPath(this.world.path(p, target));
    if (!path.length) return false;
    p.path = path;
    p.waypoint = 0;
    return true;
  }
  movePlayer(dx, dy, dt) {
    const p = this.player;
    if (p.transit || (!dx && !dy)) return;
    p.path = [];
    const d = Math.hypot(dx, dy),
      speed = p.mode === 'skiff' ? 500 : p.mode === 'eva' ? 155 : 115,
      xx = (dx / d) * dt * speed,
      yy = (dy / d) * dt * speed;
    // Small collision steps prevent tunnelling when an animation frame stalls.
    const n = Math.max(1, Math.ceil(Math.max(Math.abs(xx), Math.abs(yy)) / 4));
    for (let i = 0; i < n; i++) {
      if (p.mode !== 'walk' || this.world.canWalk(p.x + xx / n, p.y))
        p.x = clamp(p.x + xx / n, 16, WIDTH - 16);
      if (p.mode !== 'walk' || this.world.canWalk(p.x, p.y + yy / n))
        p.y = clamp(p.y + yy / n, 16, HEIGHT - 16);
    }
    p.moving = true;
    p.step += dt * 10;
    p.direction = Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 2 : 3) : dy > 0 ? 1 : 0;
  }
  updatePlayer(dt) {
    const p = this.player;
    if (p.transit) {
      const t = p.transit;
      if (advance(t, t.path, dt * 560)) {
        p.transit = null;
        this.log('player.tram.arrive', { destination: t.id });
      }
      p.x = t.x;
      p.y = t.y;
      return;
    }
    if (p.path.length) {
      const oldX = p.x,
        oldY = p.y;
      if (advance(p, p.path, dt * (p.mode === 'skiff' ? 500 : p.mode === 'eva' ? 155 : 115))) p.path = [];
      p.moving = true;
      p.step += dt * 10;
      p.direction = Math.abs(p.x - oldX) > Math.abs(p.y - oldY) ? (p.x > oldX ? 2 : 3) : p.y > oldY ? 1 : 0;
    } else p.moving = false;
    if (p.mode === 'eva') {
      p.oxygen = Math.max(0, p.oxygen - dt * 0.18);
      if (p.oxygen === 0) {
        this.returnPlayer();
        this.broadcast('SUIT RESCUE', 'Low-oxygen return completed. Your suit is being recharged.', p);
      }
    }
    if (p.tool) {
      const i = this.incidents.find((i) => i.id === p.tool.incidentId);
      if (!i || i.state === 'resolved' || dist(i, p) > 100) {
        p.tool = null;
        return;
      }
      p.tool.progress += dt;
      i.playerHelp += dt;
      if (p.tool.progress >= 10) {
        this.resolveIncident(i);
        p.tool = null;
        p.credits += 25;
        this.metrics.playerRepairs++;
      }
    }
  }
  update(dt) {
    dt = clamp(dt, 0, 2);
    while (dt > 0) {
      const step = Math.min(dt, 0.1);
      dt -= step;
      this.time += step;
      this.updateGrid(step);
      this.updateShips(step);
      this.updatePeople(step);
      this.maintenance.update(step);
      this.freight.update(step);
      this.updateYards(step);
      this.updateSalvage(step);
      this.updateConstruction(step);
      this.updateIndustry(step);
      this.updateTraffic(step);
      this.updateIncidents(step);
      this.updatePlayer(step);
      if (this.time >= this.nextBalance) {
        this.nextBalance = this.time + 3;
        this.freight.balance();
      }
    }
  }
  snapshot() {
    return {
      version: 3,
      time: this.time,
      seed: this.seed,
      population: this.npcs.length,
      player: {
        x: this.player.x,
        y: this.player.y,
        mode: this.player.mode,
        oxygen: this.player.oxygen,
        credits: this.player.credits,
        transit: this.player.transit?.id || null,
      },
      grid: { ...this.grid, reactors: [...this.grid.reactors] },
      metrics: { ...this.metrics },
      arrivals: this.arrivals,
      departures: this.departures,
      ships: this.ships.map((s) => ({
        id: s.id,
        name: s.name,
        dock: s.dockId,
        phase: SHIP_PHASES[s.stage],
        progress: s.progress,
        x: s.x,
        y: s.y,
        cargo: s.unloaded,
        crew: s.crew,
      })),
      yards: this.yards.map((y) => ({
        id: y.id,
        name: y.vessel,
        phase: this.yardPhase(y),
        progress: y.progress,
        blocked: y.blocked,
      })),
      salvage: {
        phase: this.salvagePhase(),
        wreck: this.salvage.serial,
        hazard: this.salvage.hazard,
        contained: this.salvage.contained,
        progress: this.salvage.progress,
      },
      construction: {
        index: this.construction.index,
        phase: this.constructionPhase(),
        progress: this.construction.progress,
        blocked: this.construction.blocked,
        modules: [...this.world.activeModules],
      },
      foundry: { ...this.foundry },
      freight: this.freight.snapshot(),
      maintenance: this.maintenance.snapshot(),
      incidents: this.incidents.map((i) => ({ ...i })),
      rooms: this.world.rooms.map((s) => ({ id: s.id, name: s.name, x: s.x, y: s.y, w: s.w, h: s.h })),
      nearby: this.npcs
        .filter((n) => this.world.canHear(this.player, n))
        .map((n) => ({ id: n.id, name: n.name, action: n.action, x: n.x, y: n.y })),
      messages: this.messages.map((m) => ({ ...m })),
    };
  }
}
