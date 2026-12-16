// Dev/demo tools: "skip to endgame" builds a working megafactory, unlocks all
// research, grants resources and upgrade levels. (No DOM — headless-testable.)

import { SPAWN_X, SPAWN_Y } from './config.js';
import { TECHS, RECIPES } from './data.js';
import { T_ROCK, T_DIRT } from './world.js';
import { MILESTONE_ITEMS } from './game.js';

// Blueprint origin relative to spawn, and overall footprint (relative tiles).
const ORIGIN_DX = 4, ORIGIN_DY = -16;
const REGION = { x0: -2, y0: -2, x1: 44, y1: 26 };
const ORE_RICHNESS = 400000;

export function setupEndgame(game, player) {
  const OX = SPAWN_X + ORIGIN_DX;
  const OY = SPAWN_Y + ORIGIN_DY;

  // ---- 1. Research everything, set upgrade levels, grant resources.
  for (const tech of TECHS) {
    if (!game.researched.has(tech.id)) {
      game.researched.add(tech.id);
      game.applyTechUnlocks(tech);
    }
  }
  game.upgrades = {
    ...game.upgrades,
    process_node: Math.max(game.upgradeLevel('process_node'), 2),
    mining_tech: Math.max(game.upgradeLevel('mining_tech'), 2),
    parallelism: Math.max(game.upgradeLevel('parallelism'), 2),
    dc_capacity: Math.max(game.upgradeLevel('dc_capacity'), 2),
    grid_eff: Math.max(game.upgradeLevel('grid_eff'), 3),
    turbine_tech: Math.max(game.upgradeLevel('turbine_tech'), 2),
  };
  game.recomputeMults();

  const grants = {
    iron_ore: 20000, copper_ore: 20000, coal: 20000, quartz: 20000,
    iron: 10000, copper: 10000, steel: 10000, silicon: 10000, glass: 5000,
    copper_wire: 5000, plastic: 3000, photoresist: 1000, dopant: 1000,
    crystal: 500, wafer: 500, pwafer: 200, dwafer: 200, die: 1000,
    pcb: 2000, lens: 500, parts: 2000,
    cpu: 300, ram: 600, gpu: 200, psu: 200, server: 100, rack: 24, ai_rack: 12,
  };
  for (const [id, n] of Object.entries(grants)) game.addToInventory(id, n);
  game.compute += 100000;
  game.totalCompute += 100000;

  // Don't spam a dozen "first item!" toasts when the factory spins up.
  for (const id of Object.keys(MILESTONE_ITEMS)) game.flags.add('first_' + id);

  // ---- 2. Clear the build site: demolish, flatten rock, strip ore.
  for (let y = OY + REGION.y0; y <= OY + REGION.y1; y++) {
    for (let x = OX + REGION.x0; x <= OX + REGION.x1; x++) {
      if (!game.world.inBounds(x, y)) continue;
      if (game.entityAt(x, y)) game.demolish(x, y);
      if (game.world.terrainAt(x, y) === T_ROCK) game.setTerrain(x, y, T_DIRT);
      game.clearOre(x, y);
    }
  }

  // ---- 3. Blueprint helpers.
  const place = (type, dx, dy, dir = 1) => game.placeRaw(type, OX + dx, OY + dy, dir);
  const ore = (dx, dy, type) => game.placeOre(OX + dx, OY + dy, type, ORE_RICHNESS);
  const machine = (type, dx, dy, dir, recipeId) => {
    const ent = place(type, dx, dy, dir);
    if (recipeId) game.selectRecipe(ent, recipeId);
    prefill(ent);
    return ent;
  };
  const prefill = (ent) => {
    if (ent.kind !== 'machine' || !ent.recipe) return;
    for (const id of Object.keys(RECIPES[ent.recipe].in)) ent.inBuf[id] = 8;
  };
  const minerOn = (dx, dy, oreType, dir) => {
    ore(dx, dy, oreType);
    return place('miner3', dx, dy, dir);
  };
  const beltRun = (x0, y0, x1, y1, dir) => {
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) place('belt3', x, y, dir);
  };

  // ---- 4. Power district: 80 solar panels + 4 self-feeding coal generators.
  for (let y = 0; y < 8; y++) for (let x = 0; x < 10; x++) place('solar', x, y, 1);
  for (const x of [12, 14, 16, 18]) {
    minerOn(x, 0, 'coal', 2);
    place('belt3', x, 1, 2);
    const gen = place('coal_gen', x, 2, 2);
    gen.fuel = 20;
  }

  // ---- 5. Smelting district: self-sustaining ore -> ingot -> chest lanes.
  const lane = (dy, oreType, recipeId) => {
    minerOn(0, dy, oreType, 1);
    beltRun(1, dy, 2, dy, 1);
    machine('smelter', 3, dy, 1, recipeId);
    beltRun(4, dy, 5, dy, 1);
    place('chest', 6, dy, 1);
  };
  lane(10, 'iron_ore', 'iron');
  lane(12, 'iron_ore', 'iron');
  lane(14, 'copper_ore', 'copper');
  lane(16, 'quartz', 'silicon');
  // Steel lane: iron smelter feeds a steel smelter; coal miner feeds in from below.
  minerOn(0, 18, 'iron_ore', 1);
  place('belt3', 1, 18, 1);
  machine('smelter', 2, 18, 1, 'iron');
  place('belt3', 3, 18, 1);
  machine('smelter', 4, 18, 1, 'steel');
  minerOn(4, 19, 'coal', 0);
  place('belt3', 5, 18, 1);
  place('chest', 6, 18, 1);

  // ---- 6. The chip line: quartz -> silicon -> crystal -> wafer -> litho ->
  //         etch -> dice -> split dies to CPU + RAM packaging.
  minerOn(12, 10, 'quartz', 1);
  place('belt3', 13, 10, 1);
  minerOn(12, 9, 'quartz', 1);                 // second quartz feed from above
  place('belt3', 13, 9, 1);
  place('belt3', 14, 9, 2);
  machine('smelter', 14, 10, 1, 'silicon');
  place('belt3', 15, 10, 1);
  machine('crystal_grower', 16, 10, 1, 'crystal');
  place('belt3', 17, 10, 1);
  machine('wafer_slicer', 18, 10, 1, 'wafer');
  place('belt3', 19, 10, 1);
  machine('litho', 20, 9, 1, 'pwafer');        // 2x2, fed wafers from the west
  machine('chem_plant', 20, 11, 0, 'photoresist'); // feeds litho from below
  minerOn(21, 11, 'quartz', 3);                // quartz into photoresist plant
  machine('chem_plant', 20, 12, 0, 'plastic'); // plastic into photoresist plant
  minerOn(20, 13, 'coal', 0);                  // coal into plastic plant
  place('belt3', 22, 10, 1);
  machine('fab_station', 23, 10, 1, 'dwafer');
  machine('chem_plant', 23, 11, 0, 'dopant');  // dopant into the etch station
  minerOn(23, 12, 'coal', 0);
  place('belt3', 24, 10, 1);
  machine('dicer', 25, 10, 1, 'die');
  place('splitter', 26, 10, 1);                // dies -> CPU (front) + RAM (left)
  machine('chip_assembler', 27, 10, 1, 'cpu');
  machine('assembler', 27, 11, 0, 'pcb');      // boards into the CPU packager
  machine('chem_plant', 26, 11, 1, 'plastic'); // plastic into the board assembler
  minerOn(25, 11, 'coal', 1);
  machine('wire_mill', 27, 12, 0, 'copper_wire');
  machine('smelter', 27, 13, 0, 'copper');
  minerOn(27, 14, 'copper_ore', 0);
  place('belt3', 28, 10, 1);
  place('chest', 29, 10, 1);                   // CPUs land here
  machine('chip_assembler', 26, 9, 0, 'ram');  // RAM branch
  place('belt3', 26, 8, 1);
  place('belt3', 27, 8, 1);
  place('chest', 28, 8, 1);

  // ---- 7. Products district (prefilled, top up by hand): GPU, PSU, servers,
  //         racks. The rack integrator belts straight into a data center.
  machine('chip_assembler', 12, 16, 1, 'gpu');
  place('belt3', 13, 16, 1);
  place('chest', 14, 16, 1);
  machine('server_assembler', 12, 18, 1, 'psu');
  place('belt3', 13, 18, 1);
  place('chest', 14, 18, 1);
  machine('server_assembler', 16, 16, 1, 'server');
  place('belt3', 17, 16, 1);
  place('chest', 18, 16, 1);
  machine('rack_assembler', 16, 18, 1, 'rack');
  beltRun(17, 18, 23, 18, 1);                  // racks ride east into DC #1
  machine('rack_assembler', 16, 20, 1, 'ai_rack');
  place('belt3', 17, 20, 1);
  place('chest', 18, 20, 1);

  // ---- 8. Data centers, pre-racked.
  for (const dx of [24, 28, 32]) {
    const dc = place('data_center', dx, 17, 1);
    dc.racks.rack = 6;
    dc.racks.ai_rack = 4;
  }

  // ---- 9. Move the player to the factory plaza.
  player.x = OX + 15 + 0.5;
  player.y = OY + 23 + 0.5;
  player.dir = 0;

  game.notify('Endgame demo loaded: 3 data centers online, full chip line running.');
  game.notify('Explore the chip line east of the smelters — click machines to inspect.');

  return { ox: OX, oy: OY };
}
