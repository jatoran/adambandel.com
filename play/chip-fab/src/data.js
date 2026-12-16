// Static game data: items, recipes, buildings, research, upgrades. (No DOM.)

// ---------------------------------------------------------------- Items ----

export const ITEMS = {
  // Raw
  iron_ore:    { name: 'Iron Ore',        color: '#b08a6a', tier: 0 },
  copper_ore:  { name: 'Copper Ore',      color: '#d98a4f', tier: 0 },
  coal:        { name: 'Coal',            color: '#3a3a44', tier: 0 },
  quartz:      { name: 'Quartz',          color: '#e8e4f0', tier: 0 },
  // Smelted
  iron:        { name: 'Iron Ingot',      color: '#c8ccd4', tier: 1 },
  copper:      { name: 'Copper Ingot',    color: '#e8854a', tier: 1 },
  steel:       { name: 'Steel',           color: '#7d8aa0', tier: 1 },
  silicon:     { name: 'Silicon',         color: '#4a6878', tier: 1 },
  glass:       { name: 'Glass',           color: '#bfe6f0', tier: 1 },
  // Intermediates
  copper_wire: { name: 'Copper Wire',     color: '#f0a050', tier: 2 },
  plastic:     { name: 'Plastic',         color: '#e8e0c8', tier: 2 },
  photoresist: { name: 'Photoresist',     color: '#b8e048', tier: 2 },
  dopant:      { name: 'Dopant Gas',      color: '#80d8c8', tier: 2 },
  crystal:     { name: 'Silicon Crystal', color: '#6890a8', tier: 2 },
  wafer:       { name: 'Silicon Wafer',   color: '#9ab8c8', tier: 2 },
  pwafer:      { name: 'Patterned Wafer', color: '#8888d8', tier: 3 },
  dwafer:      { name: 'Doped Wafer',     color: '#a070d0', tier: 3 },
  die:         { name: 'Silicon Die',     color: '#b090e8', tier: 3 },
  pcb:         { name: 'Circuit Board',   color: '#3f9f50', tier: 2 },
  lens:        { name: 'Precision Lens',  color: '#a8e0f8', tier: 2 },
  parts:       { name: 'Precision Parts', color: '#9aa8c0', tier: 2 },
  // Products
  cpu:         { name: 'CPU',             color: '#d8c050', tier: 4 },
  ram:         { name: 'RAM Stick',       color: '#50b860', tier: 4 },
  gpu:         { name: 'GPU',             color: '#d05858', tier: 4 },
  psu:         { name: 'Power Supply',    color: '#888898', tier: 4 },
  server:      { name: 'Server',          color: '#6878d8', tier: 5 },
  rack:        { name: 'Server Rack',     color: '#4858a8', tier: 5 },
  ai_rack:     { name: 'AI Rack',         color: '#d858b8', tier: 5 },
};

// -------------------------------------------------------------- Recipes ----

// time = seconds at 1x speed. building = which machine runs it.
export const RECIPES = {
  // Smelter
  iron:        { in: { iron_ore: 1 },              out: { iron: 1 },        time: 1.5, building: 'smelter' },
  copper:      { in: { copper_ore: 1 },            out: { copper: 1 },      time: 1.5, building: 'smelter' },
  silicon:     { in: { quartz: 2 },                out: { silicon: 1 },     time: 2.0, building: 'smelter' },
  glass:       { in: { quartz: 1 },                out: { glass: 1 },       time: 1.5, building: 'smelter' },
  steel:       { in: { iron: 1, coal: 1 },         out: { steel: 1 },       time: 3.0, building: 'smelter' },
  // Wire mill
  copper_wire: { in: { copper: 1 },                out: { copper_wire: 2 }, time: 1.5, building: 'wire_mill' },
  // Crystal growth (Czochralski)
  crystal:     { in: { silicon: 3 },               out: { crystal: 1 },     time: 6.0, building: 'crystal_grower' },
  // Wafer slicing
  wafer:       { in: { crystal: 1 },               out: { wafer: 3 },       time: 4.0, building: 'wafer_slicer' },
  // Chemical plant
  plastic:     { in: { coal: 1 },                  out: { plastic: 1 },     time: 2.0, building: 'chem_plant' },
  photoresist: { in: { plastic: 1, quartz: 1 },    out: { photoresist: 1 }, time: 3.0, building: 'chem_plant' },
  dopant:      { in: { coal: 2 },                  out: { dopant: 1 },      time: 3.0, building: 'chem_plant' },
  // Component assembler
  pcb:         { in: { plastic: 1, copper_wire: 2 }, out: { pcb: 1 },       time: 3.0, building: 'assembler' },
  lens:        { in: { glass: 2 },                 out: { lens: 1 },        time: 3.0, building: 'assembler' },
  parts:       { in: { steel: 1, copper_wire: 2 }, out: { parts: 1 },       time: 3.0, building: 'assembler' },
  // Photolithography
  pwafer:      { in: { wafer: 1, photoresist: 1 }, out: { pwafer: 1 },      time: 5.0, building: 'litho' },
  // Etch & implant
  dwafer:      { in: { pwafer: 1, dopant: 1 },     out: { dwafer: 1 },      time: 4.0, building: 'fab_station' },
  // Dicing
  die:         { in: { dwafer: 1 },                out: { die: 4 },         time: 3.0, building: 'dicer' },
  // Chip packaging
  cpu:         { in: { die: 2, pcb: 1 },           out: { cpu: 1 },         time: 4.0, building: 'chip_assembler' },
  ram:         { in: { die: 1, pcb: 1 },           out: { ram: 1 },         time: 3.0, building: 'chip_assembler' },
  gpu:         { in: { die: 4, pcb: 1, copper_wire: 2 }, out: { gpu: 1 },   time: 6.0, building: 'chip_assembler' },
  // Server assembly
  psu:         { in: { copper_wire: 2, steel: 1 }, out: { psu: 1 },         time: 3.0, building: 'server_assembler' },
  server:      { in: { cpu: 1, ram: 2, psu: 1, steel: 2 }, out: { server: 1 }, time: 8.0, building: 'server_assembler' },
  // Rack assembly
  rack:        { in: { server: 4, steel: 4 },      out: { rack: 1 },        time: 10.0, building: 'rack_assembler' },
  ai_rack:     { in: { server: 2, gpu: 4, steel: 4 }, out: { ai_rack: 1 },  time: 12.0, building: 'rack_assembler' },
};

// Recipes grouped by building, in definition order.
export const BUILDING_RECIPES = {};
for (const [id, r] of Object.entries(RECIPES)) {
  (BUILDING_RECIPES[r.building] ??= []).push(id);
}

// ------------------------------------------------------------ Buildings ----

// kind: miner | belt | tunnel | splitter | machine | generator | chest | datacenter
export const BUILDINGS = {
  miner: {
    name: 'Miner Mk1', kind: 'miner', w: 1, h: 1, power: 5, mineTime: 2.0,
    cost: { iron_ore: 10 }, cat: 'extraction',
    desc: 'Place on an ore deposit. Extracts ore and ejects it forward.',
  },
  miner2: {
    name: 'Miner Mk2', kind: 'miner', w: 1, h: 1, power: 15, mineTime: 0.67,
    cost: { steel: 15, parts: 5 }, cat: 'extraction',
    desc: '3x faster mining drill.',
  },
  miner3: {
    name: 'Miner Mk3', kind: 'miner', w: 1, h: 1, power: 40, mineTime: 0.22,
    cost: { steel: 40, parts: 20 }, cat: 'extraction',
    desc: '9x faster plasma drill.',
  },
  belt: {
    name: 'Belt Mk1', kind: 'belt', w: 1, h: 1, power: 0, speed: 2,
    cost: { iron_ore: 1 }, cat: 'logistics',
    desc: 'Moves items at 2 tiles/s. Drag to lay a path.',
  },
  belt2: {
    name: 'Belt Mk2', kind: 'belt', w: 1, h: 1, power: 0, speed: 4,
    cost: { iron: 2 }, cat: 'logistics',
    desc: 'Moves items at 4 tiles/s.',
  },
  belt3: {
    name: 'Belt Mk3', kind: 'belt', w: 1, h: 1, power: 0, speed: 8,
    cost: { steel: 2 }, cat: 'logistics',
    desc: 'Moves items at 8 tiles/s.',
  },
  tunnel: {
    name: 'Underground Belt', kind: 'tunnel', w: 1, h: 1, power: 0, speed: 2,
    cost: { iron: 4 }, cat: 'logistics',
    desc: 'Place an entrance, then an exit in line within 6 tiles. Items travel underground.',
  },
  splitter: {
    name: 'Splitter', kind: 'splitter', w: 1, h: 1, power: 0,
    cost: { iron: 6, copper: 4 }, cat: 'logistics',
    desc: 'Distributes incoming items between forward, left and right outputs.',
  },
  chest: {
    name: 'Storage Chest', kind: 'chest', w: 1, h: 1, power: 0,
    cost: { iron_ore: 5 }, cat: 'logistics',
    desc: 'Stores up to 400 items. Open it (click / E) to collect them.',
  },
  coal_gen: {
    name: 'Coal Generator', kind: 'generator', w: 1, h: 1, powerGen: 60, burnTime: 4,
    cost: { iron_ore: 10, copper_ore: 5 }, cat: 'power',
    desc: 'Burns coal to make 60 power. Feed coal by belt or by hand.',
  },
  solar: {
    name: 'Solar Panel', kind: 'generator', w: 1, h: 1, powerGen: 20, burnTime: 0,
    cost: { glass: 10, silicon: 10, copper_wire: 5 }, cat: 'power',
    desc: 'Generates 20 power. No fuel needed.',
  },
  smelter: {
    name: 'Smelter', kind: 'machine', w: 1, h: 1, power: 10,
    cost: { iron_ore: 10 }, cat: 'processing',
    desc: 'Smelts ore into ingots, silicon and glass. Click to choose a recipe.',
  },
  wire_mill: {
    name: 'Wire Mill', kind: 'machine', w: 1, h: 1, power: 10,
    cost: { iron: 10, copper: 5 }, cat: 'processing',
    desc: 'Draws copper ingots into wire.',
  },
  crystal_grower: {
    name: 'Crystal Grower', kind: 'machine', w: 1, h: 1, power: 20,
    cost: { steel: 10, copper: 10 }, cat: 'silicon',
    desc: 'Pulls single-crystal silicon boules from molten silicon.',
  },
  wafer_slicer: {
    name: 'Wafer Slicer', kind: 'machine', w: 1, h: 1, power: 15,
    cost: { steel: 8, copper_wire: 10 }, cat: 'silicon',
    desc: 'Slices crystals into polished wafers.',
  },
  chem_plant: {
    name: 'Chemical Plant', kind: 'machine', w: 1, h: 1, power: 15,
    cost: { steel: 10, glass: 5 }, cat: 'processing',
    desc: 'Refines coal into plastic, photoresist and dopant gas.',
  },
  assembler: {
    name: 'Component Assembler', kind: 'machine', w: 1, h: 1, power: 20,
    cost: { steel: 10, copper_wire: 10 }, cat: 'processing',
    desc: 'Builds circuit boards, lenses and precision parts.',
  },
  litho: {
    name: 'Lithography Machine', kind: 'machine', w: 2, h: 2, power: 60,
    cost: { steel: 25, lens: 5, parts: 10 }, cat: 'silicon',
    desc: 'Projects circuit patterns onto coated wafers. The heart of the fab.',
  },
  fab_station: {
    name: 'Etch & Implant Station', kind: 'machine', w: 1, h: 1, power: 40,
    cost: { steel: 15, parts: 5 }, cat: 'silicon',
    desc: 'Etches patterns and implants dopants into wafers.',
  },
  dicer: {
    name: 'Wafer Dicer', kind: 'machine', w: 1, h: 1, power: 20,
    cost: { steel: 10, parts: 5 }, cat: 'silicon',
    desc: 'Cuts finished wafers into individual silicon dies.',
  },
  chip_assembler: {
    name: 'Chip Packaging Plant', kind: 'machine', w: 1, h: 1, power: 30,
    cost: { steel: 20, pcb: 10 }, cat: 'products',
    desc: 'Packages dies into CPUs, RAM and GPUs.',
  },
  server_assembler: {
    name: 'Server Assembler', kind: 'machine', w: 1, h: 1, power: 40,
    cost: { steel: 30, pcb: 10 }, cat: 'products',
    desc: 'Assembles PSUs and full servers.',
  },
  rack_assembler: {
    name: 'Rack Integrator', kind: 'machine', w: 1, h: 1, power: 50,
    cost: { steel: 40, parts: 20 }, cat: 'products',
    desc: 'Integrates servers into data center racks.',
  },
  data_center: {
    name: 'Data Center', kind: 'datacenter', w: 3, h: 3, power: 20,
    rackPower: 40, aiRackPower: 120, baseSlots: 8,
    cost: { steel: 100, pcb: 20, parts: 20 }, cat: 'products',
    desc: 'Feed it racks. Installed racks generate Compute forever. 8 slots (upgradable).',
  },
};

// Display order for build menus.
export const BUILD_ORDER = [
  'miner', 'miner2', 'miner3',
  'belt', 'belt2', 'belt3', 'tunnel', 'splitter', 'chest',
  'coal_gen', 'solar',
  'smelter', 'wire_mill', 'chem_plant', 'assembler',
  'crystal_grower', 'wafer_slicer', 'litho', 'fab_station', 'dicer',
  'chip_assembler', 'server_assembler', 'rack_assembler', 'data_center',
];

export const START_BUILDINGS = ['miner', 'belt', 'chest', 'coal_gen', 'smelter'];
export const START_RECIPES = ['iron', 'copper', 'silicon', 'glass'];

// ------------------------------------------------------------- Research ----

// cost.items: paid from player inventory. cost.compute: paid from compute.
export const TECHS = [
  {
    id: 'metallurgy', name: 'Metallurgy',
    desc: 'Steel smelting and the Wire Mill.',
    cost: { items: { iron: 20, copper: 15 } }, requires: [],
    unlocks: { buildings: ['wire_mill'], recipes: ['steel', 'copper_wire'] },
  },
  {
    id: 'logistics', name: 'Advanced Logistics',
    desc: 'Splitters and underground belts.',
    cost: { items: { iron: 25, copper: 10 } }, requires: [],
    unlocks: { buildings: ['splitter', 'tunnel'], recipes: [] },
  },
  {
    id: 'belt_mk2', name: 'Fast Belts',
    desc: 'Belt Mk2 — twice the speed.',
    cost: { items: { steel: 15 } }, requires: ['metallurgy'],
    unlocks: { buildings: ['belt2'], recipes: [] },
  },
  {
    id: 'silicon_age', name: 'Silicon Age',
    desc: 'Grow monocrystalline silicon and slice it into wafers.',
    cost: { items: { silicon: 25, steel: 10 } }, requires: ['metallurgy'],
    unlocks: { buildings: ['crystal_grower', 'wafer_slicer'], recipes: ['crystal', 'wafer'] },
  },
  {
    id: 'chemistry', name: 'Coal Chemistry',
    desc: 'Plastic, photoresist and dopant gas from coal.',
    cost: { items: { steel: 15, copper_wire: 20 } }, requires: ['metallurgy'],
    unlocks: { buildings: ['chem_plant'], recipes: ['plastic', 'photoresist', 'dopant'] },
  },
  {
    id: 'components', name: 'Electronic Components',
    desc: 'Circuit boards, precision lenses and machined parts.',
    cost: { items: { plastic: 20, copper_wire: 20 } }, requires: ['chemistry'],
    unlocks: { buildings: ['assembler'], recipes: ['pcb', 'lens', 'parts'] },
  },
  {
    id: 'solar_power', name: 'Photovoltaics',
    desc: 'Solar panels — clean, fuel-free power.',
    cost: { items: { glass: 15, silicon: 15 } }, requires: ['silicon_age'],
    unlocks: { buildings: ['solar'], recipes: [] },
  },
  {
    id: 'miner_mk2', name: 'Improved Drills',
    desc: 'Miner Mk2 — 3x mining speed.',
    cost: { items: { steel: 20, copper_wire: 15 } }, requires: ['metallurgy'],
    unlocks: { buildings: ['miner2'], recipes: [] },
  },
  {
    id: 'lithography', name: 'Photolithography',
    desc: 'The lithography machine, etch & implant station, and wafer dicer.',
    cost: { items: { lens: 5, parts: 10, steel: 20 } }, requires: ['components', 'silicon_age'],
    unlocks: { buildings: ['litho', 'fab_station', 'dicer'], recipes: ['pwafer', 'dwafer', 'die'] },
  },
  {
    id: 'packaging', name: 'Chip Packaging',
    desc: 'Package raw dies into CPUs, RAM and GPUs.',
    cost: { items: { die: 8, pcb: 10 } }, requires: ['lithography'],
    unlocks: { buildings: ['chip_assembler'], recipes: ['cpu', 'ram', 'gpu'] },
  },
  {
    id: 'servers', name: 'Server Hardware',
    desc: 'Assemble PSUs and rack-mount servers.',
    cost: { items: { cpu: 5, ram: 10 } }, requires: ['packaging'],
    unlocks: { buildings: ['server_assembler'], recipes: ['psu', 'server'] },
  },
  {
    id: 'racks', name: 'Rack Integration',
    desc: 'Integrate servers into full racks.',
    cost: { items: { server: 4, steel: 50 } }, requires: ['servers'],
    unlocks: { buildings: ['rack_assembler'], recipes: ['rack'] },
  },
  {
    id: 'datacenter', name: 'Data Centers',
    desc: 'Deploy racks into data centers and start generating Compute.',
    cost: { items: { rack: 2, steel: 80 } }, requires: ['racks'],
    unlocks: { buildings: ['data_center'], recipes: [] },
  },
  {
    id: 'ai_compute', name: 'AI Accelerators',
    desc: 'GPU-dense AI racks worth 10x the compute.',
    cost: { items: { gpu: 8 }, compute: 500 }, requires: ['datacenter'],
    unlocks: { buildings: [], recipes: ['ai_rack'] },
  },
  {
    id: 'belt_mk3', name: 'Maglev Belts',
    desc: 'Belt Mk3 — 8 tiles per second.',
    cost: { items: { steel: 40 }, compute: 800 }, requires: ['datacenter', 'belt_mk2'],
    unlocks: { buildings: ['belt3'], recipes: [] },
  },
  {
    id: 'miner_mk3', name: 'Plasma Drills',
    desc: 'Miner Mk3 — 9x mining speed.',
    cost: { items: { parts: 25 }, compute: 1500 }, requires: ['datacenter', 'miner_mk2'],
    unlocks: { buildings: ['miner3'], recipes: [] },
  },
];

// Repeatable compute-cost upgrades; cost = base * growth^level.
export const UPGRADES = [
  {
    id: 'process_node', name: 'Process Node Shrink',
    desc: 'All machines work 40% faster per level.',
    base: 400, growth: 8, max: 0, // 0 = unlimited
    effect: { machineSpeed: 1.4 },
  },
  {
    id: 'mining_tech', name: 'Mining Technology',
    desc: 'All miners work 40% faster per level.',
    base: 250, growth: 8, max: 0,
    effect: { minerSpeed: 1.4 },
  },
  {
    id: 'parallelism', name: 'Massive Parallelism',
    desc: 'Data centers produce 2x compute per level.',
    base: 1000, growth: 10, max: 0,
    effect: { computeRate: 2 },
  },
  {
    id: 'dc_capacity', name: 'Density Engineering',
    desc: '+4 rack slots in every data center per level.',
    base: 600, growth: 6, max: 0,
    effect: { dcSlots: 4 }, // additive
  },
  {
    id: 'grid_eff', name: 'Grid Efficiency',
    desc: 'All machines use 12% less power per level.',
    base: 300, growth: 7, max: 12,
    effect: { powerUse: 0.88 },
  },
  {
    id: 'turbine_tech', name: 'Turbine Technology',
    desc: 'Generators produce 30% more power per level.',
    base: 350, growth: 7, max: 0,
    effect: { genOutput: 1.3 },
  },
];

export function upgradeCost(up, level) {
  return Math.floor(up.base * Math.pow(up.growth, level));
}

// Ore types in the world.
export const ORES = ['iron_ore', 'copper_ore', 'coal', 'quartz'];
