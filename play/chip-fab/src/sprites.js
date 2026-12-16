// Procedural pixel art. All sprites are authored as character-grid maps and
// compiled into canvases at startup. '.' = transparent.
// Map data is DOM-free; buildSpriteStore() (canvas compilation) needs a browser.

import { TILE } from './config.js';
import { ITEMS, BUILDINGS, ORES } from './data.js';
import { makeRng } from './util.js';

// Shared structural palette used by most buildings.
const P = {
  o: '#14151f', // outline
  d: '#2b2e3a', // dark metal
  m: '#4a5061', // metal
  l: '#717a92', // light metal
  h: '#a6aec5', // highlight
  y: '#e8c84a', // hazard yellow
  r: '#d04848', // warning red
  w: '#e8ecf4', // white
};

// ------------------------------------------------------------ Pixel maps ---

// 16x16 building chassis: plain machine box with a front window slot.
// k/a/b = accent dark/mid/bright (recolored per machine), g = glow window.
const MAP_BOX = [
  '................',
  '.oooooooooooooo.',
  'oLLLLLLLLLLLLLLo',
  'oLmmmmmmmmmmmmho',
  'oLmaaaaaaaaaamho',
  'oLmabbbbbbbbamho',
  'oLmabggggggbamho',
  'oLmabggggggbamho',
  'oLmabbbbbbbbamho',
  'oLmaaaaaaaaaamho',
  'oLmmmmmmmmmmmmho',
  'oLmkkkkkkkkkkmho',
  'oLmkyykkkkyykmho',
  'oLmmmmmmmmmmmmho',
  'odddddddddddddho',
  '.oooooooooooooo.',
].map(r => r.replace(/L/g, 'l'));

// Furnace: heavy body, glowing mouth (g), chimney stub.
const MAP_FURNACE = [
  '................',
  '.oooooooooooooo.',
  'ommmddddddddmmho',
  'omdddddddddddmho',
  'odmmmmmmmmmmmdho',
  'odmaaaaaaaaamdho',
  'odmaooooooooamho',
  'odmaoggggggoamho',
  'odmaogggggGoamho',
  'odmaoggGggggamho',
  'odmaooooooooamho',
  'odmaaaaaaaaamdho',
  'odmmmmmmmmmmmdho',
  'omdddkkkkkkdddho',
  'ommmddddddddmmho',
  '.oooooooooooooo.',
];

// Chemical tanks.
const MAP_TANKS = [
  '................',
  '.oooooooooooooo.',
  'ommmmmmmmmmmmmho',
  'omoooooomooooomo',
  'omabbbaomoabbbao',
  'omabggaomoabggao',
  'omabggaomoabggao',
  'omaaaaaomoaaaaao',
  'omabbbaomoabbbao',
  'omaaaaaomoaaaaao',
  'omoooooomooooomo',
  'ommmmmmmmmmmmmho',
  'omkykykykykykmho',
  'ommmmmmmmmmmmmho',
  'odddddddddddddho',
  '.oooooooooooooo.',
];

// Crystal grower: tall cylinder with a glowing boule.
const MAP_CYLINDER = [
  '......oooo......',
  '....oommmmoo....',
  '...ommllllmmo...',
  '..omlhhhhhhlmo..',
  '..omlhaaaahlmo..',
  '.omlhabggbahlmo.',
  '.omlhabggbahlmo.',
  '.omlhabggbahlmo.',
  '.omlhabggbahlmo.',
  '.omlhaabbaahlmo.',
  '..omlhaaaahlmo..',
  '..omllhhhhllmo..',
  '...ommllllmmo...',
  '..oodmmmmmmdoo..',
  '.okkkddddddkkko.',
  '..oooooooooooo..',
];

// Storage chest.
const MAP_CHEST = [
  '................',
  '................',
  '..oooooooooooo..',
  '.oaabbbbbbbbaao.',
  '.oabbbbbbbbbbao.',
  '.oaaaaaaaaaaaao.',
  '.oooooooooooooo.',
  '.oaaaaaooaaaaao.',
  '.oaaaaaoyoaaaao.',
  '.oaaaaaoooaaaao.',
  '.oaaaaaaaaaaaao.',
  '.oakaaaaaaaakao.',
  '.oakaaaaaaaakao.',
  '.oakkkkkkkkkkao.',
  '..oooooooooooo..',
  '................',
];

// Solar panel.
const MAP_SOLAR = [
  '................',
  '.oooooooooooooo.',
  'obbgbbgbbgbbgbbo',
  'obbgbbgbbgbbgbbo',
  'oggggggggggggggo',
  'obbgbbgbbgbbgbbo',
  'obbgbbgbbgbbgbbo',
  'oggggggggggggggo',
  'obbgbbgbbgbbgbbo',
  'obbgbbgbbgbbgbbo',
  'oggggggggggggggo',
  'obbgbbgbbgbbgbbo',
  'obbgbbgbbgbbgbbo',
  '.oooooooooooooo.',
  '..omm......mmo..',
  '...o........o...',
];

// Miner: drill rig on legs (accent recolored per mark).
const MAP_MINER = [
  '................',
  '..oo........oo..',
  '.omloooooooolmo.',
  '.omammmmmmmmamo.',
  '..oamllllllmao..',
  '..oamlhhhhlmao..',
  '...oamlhhlmao...',
  '...oamabbamao...',
  '....oabbbbao....',
  '....oabggbao....',
  '.....obggbo.....',
  '.....oabbao.....',
  '......obbo......',
  '..ooo.oyyo.ooo..',
  '.okkkooooookkko.',
  '..ooo......ooo..',
];

// Coal generator: boiler with chimney; F pixels animate as fire when burning.
const MAP_GENERATOR = [
  '....oooo........',
  '...omllmo.......',
  '...omllmo.......',
  '.ooommmmooooooo.',
  'ommmmmmmmmmmmmho',
  'omdddddddddddmho',
  'odmaaaaaaaaamdho',
  'odmaooooooooamho',
  'odmaoFFFFFFoamho',
  'odmaoFFffFFoamho',
  'odmaooooooooamho',
  'odmaaaaaaaaamdho',
  'odmmmmmmmmmmmdho',
  'omdddkkkkkkdddho',
  'ommmmddddddmmmho',
  '.oooooooooooooo.',
];

// Wafer slicer: box with a circular saw window.
const MAP_SLICER = [
  '................',
  '.oooooooooooooo.',
  'olllllllllllllho',
  'olmmmmmmmmmmmmho',
  'olmaaaaaaaaaamho',
  'olmaawwwwwaaamho',
  'olmaawoowwaaamho',
  'olmaawwwwwaaamho',
  'olmaawwowwaaamho',
  'olmaawwwwwaaamho',
  'olmaaaaaaaaaamho',
  'olmkkkkkkkkkkmho',
  'olmkyKyKyKyKkmho',
  'olmmmmmmmmmmmmho',
  'odddddddddddddho',
  '.oooooooooooooo.',
].map(r => r.replace(/K/g, 'k'));

// Splitter: low housing with three output arrows.
const MAP_SPLITTER = [
  '................',
  '.oooooooooooooo.',
  'ommmmmmwmmmmmmho',
  'ommmmmwwwmmmmmho',
  'ommmmwwwwwmmmmho',
  'ommmmmmwmmmmmmho',
  'omw.........wmho',
  'omww.......wwmho',
  'omwww.....wwwmho',
  'omww.......wwmho',
  'omw.........wmho',
  'ommmmmmmmmmmmmho',
  'omkmkmkmkmkmkmho',
  'ommmmmmmmmmmmmho',
  'odddddddddddddho',
  '.oooooooooooooo.',
].map(r => r.replace(/\./g, 'a'));

// Tunnel entrance/exit: belt ramp into the ground.
const MAP_TUNNEL_IN = [
  '................',
  '.oooooooooooooo.',
  'ommmmmmmmmmmmmho',
  'omaaaaaaaaaaamho',
  'omaddddddddddmho',
  'omadooooooooamho',
  'omadoooooooodho.',
  'omadoooooooodho.',
  'omadoooooooodho.',
  'omadooooooooamho',
  'omaddddddddddmho',
  'omaaaaaaaaaaamho',
  'omyayayayayaymho',
  'ommmmmmmmmmmmmho',
  'odddddddddddddho',
  '.oooooooooooooo.',
];

// Lithography machine (2x2 tiles = 32x32): cleanroom scanner with lens column.
const MAP_LITHO = [
  '................................',
  '..oooooooooooooooooooooooooooo..',
  '.owwwwwwwwwwwwwwwwwwwwwwwwwwhho.',
  'owwhhhhhhhhhhhhhhhhhhhhhhhhwhho',
  'owhmmmmmmmmmmmmmmmmmmmmmmmmhhho',
  'owhmaaaaaaaaaaaaaaaaaaaaaamhhho',
  'owhmabbbbbbbbbbbbbbbbbbbbamhhho',
  'owhmaboooooooooooooooooobamhhho',
  'owhmaboggggggggggggggggobamhhho',
  'owhmaboggGGggggggggGGggobamhhho',
  'owhmabogggggggggggggggGobamhhho',
  'owhmaboooooooooooooooooobamhhho',
  'owhmabbbbbbbbbbbbbbbbbbbbamhhho',
  'owhmaaaaaaaammmmmmaaaaaaaamhhho',
  'owhmmmmmmmmmoLLLLommmmmmmmmhhho',
  'owhmaaaaaaamoLggLomaaaaaaamhhho',
  'owhmaaaaaaamoLggLomaaaaaaamhhho',
  'owhmmmmmmmmmoLLLLommmmmmmmmhhho',
  'owhmyayayaymoooooomyayayaymhhho',
  'owhmmmmmmmmmmwwwwmmmmmmmmmmhhho',
  'owhmkkkkkkkkmwggwmkkkkkkkkmhhho',
  'owhmkkkkkkkkmwggwmkkkkkkkkmhhho',
  'owhmmmmmmmmmmwwwwmmmmmmmmmmhhho',
  'owhmaaaaaaaaaaaaaaaaaaaaaamhhho',
  'owhmabbbbbbbbbbbbbbbbbbbbamhhho',
  'owhmabkbkbkbkbkbkbkbkbkbkamhhho',
  'owhmabbbbbbbbbbbbbbbbbbbbamhhho',
  'owhmaaaaaaaaaaaaaaaaaaaaaamhhho',
  'owhmmmmmmmmmmmmmmmmmmmmmmmmhhho',
  'owddddddddddddddddddddddddddhho',
  '.oooooooooooooooooooooooooooo..',
  '................................',
].map(r => {
  r = r.replace(/L/g, 'l');
  // Pad 31-wide hand rows to 32 by widening just before the right edge.
  if (r.length === 31) r = r.slice(0, 29) + r[28] + r.slice(29);
  return r;
});

// Data center (3x3 tiles = 48x48): big facility with glowing server rows.
function makeDataCenterMap() {
  const rows = [];
  rows.push('.'.repeat(48));
  rows.push('.' + 'o'.repeat(46) + '.');
  rows.push('o' + 'h'.repeat(45) + 'o');
  rows.push('o' + 'h' + 'm'.repeat(43) + 'h' + 'o');
  // Roof with vents
  for (let i = 0; i < 4; i++) {
    let r = 'ohm';
    for (let x = 0; x < 41; x++) r += (x % 6 === 2 || x % 6 === 3) && i % 3 === 1 ? 'd' : 'm';
    rows.push(r + 'mho');
  }
  rows.push('o' + 'h' + 'd'.repeat(43) + 'h' + 'o');
  // Server hall rows: alternating rack lines (a) with glow LEDs (g/G)
  for (let band = 0; band < 5; band++) {
    rows.push('ohd' + 'a'.repeat(42) + 'ho');
    let leds = 'ohd';
    for (let x = 0; x < 42; x++) leds += x % 4 === 1 ? 'g' : (x % 4 === 3 ? 'G' : 'k');
    rows.push(leds + 'ho');
    rows.push('ohd' + 'a'.repeat(42) + 'ho');
    if (band < 4) rows.push('ohd' + 'd'.repeat(42) + 'ho');
  }
  rows.push('o' + 'h' + 'd'.repeat(43) + 'h' + 'o');
  // Entrance band
  let door = 'ohm';
  for (let x = 0; x < 41; x++) door += (x >= 17 && x <= 23) ? (x === 20 ? 'y' : 'w') : 'm';
  rows.push(door + 'mho');
  rows.push('o' + 'h'.repeat(45) + 'o');
  rows.push('o' + 'd'.repeat(46) + 'o');
  rows.push('.' + 'o'.repeat(46) + '.');
  while (rows.length < 48) rows.splice(rows.length - 4, 0, 'ohd' + 'm'.repeat(42) + 'ho');
  return rows.map(r => {
    if (r.length > 48) return r.slice(0, 48);
    if (r.length < 48) return r + '.'.repeat(48 - r.length);
    return r;
  });
}
const MAP_DATACENTER = makeDataCenterMap();

// ----------------------------------------------------------- Player maps ---

// 16x16, worker with yellow hard hat. Palettes: s skin, t hat, c shirt,
// p pants, k boots, o outline, e eye.
const PLAYER_PAL = {
  o: '#1a1626', s: '#e8b088', t: '#e8c84a', T: '#b8982a',
  c: '#3a6ea5', C: '#2a5080', p: '#2e3440', k: '#191d24', e: '#1a1626',
  '.': null,
};

const PLAYER_DOWN_0 = [
  '................',
  '.....oooooo.....',
  '....ottttttto...',
  '...otttttttto...',
  '...oTTTTTTTTo...',
  '...osssssssso...',
  '...osesssseso...',
  '...osssssssso...',
  '....ossssso.....',
  '...occccccco....',
  '..ocsccccccso...',
  '..ocsccccccso...',
  '...occccccco....',
  '....opppppo.....',
  '....opo.opo.....',
  '....oko.oko.....',
];
const PLAYER_DOWN_1 = PLAYER_DOWN_0.slice(0, 13).concat([
  '....opppppo.....',
  '...opo..opo.....',
  '...oko...oko....',
]);
const PLAYER_DOWN_2 = PLAYER_DOWN_0.slice(0, 13).concat([
  '....opppppo.....',
  '....opo..opo....',
  '...oko...oko....',
]);

const PLAYER_UP_0 = [
  '................',
  '.....oooooo.....',
  '....ottttttto...',
  '...otttttttto...',
  '...oTTTTTTTTo...',
  '...otttttttto...',
  '...otttttttto...',
  '....otttttto....',
  '....ossssso.....',
  '...occccccco....',
  '..ocsccccccso...',
  '..ocsccccccso...',
  '...occccccco....',
  '....opppppo.....',
  '....opo.opo.....',
  '....oko.oko.....',
];
const PLAYER_UP_1 = PLAYER_UP_0.slice(0, 13).concat([
  '....opppppo.....',
  '...opo..opo.....',
  '...oko...oko....',
]);
const PLAYER_UP_2 = PLAYER_UP_0.slice(0, 13).concat([
  '....opppppo.....',
  '....opo..opo....',
  '...oko...oko....',
]);

// Side view faces right; left is mirrored at compile time.
const PLAYER_SIDE_0 = [
  '................',
  '.....oooooo.....',
  '....ottttttto...',
  '....tttttttto...',
  '....oTTTTTTTo...',
  '....ossssssso...',
  '....osssseso....',
  '....ossssso.....',
  '.....osssso.....',
  '....occccco.....',
  '....occcccso....',
  '....occcccso....',
  '....occccco.....',
  '.....opppo......',
  '.....oppo.......',
  '.....okko.......',
];
const PLAYER_SIDE_1 = PLAYER_SIDE_0.slice(0, 13).concat([
  '.....opppo......',
  '....opo.opo.....',
  '....oko.oko.....',
]);
const PLAYER_SIDE_2 = PLAYER_SIDE_0.slice(0, 13).concat([
  '.....opppo......',
  '.....opppo......',
  '......okko......',
]);

// ------------------------------------------------------------- Item maps ---

// 8x8 shapes recolored per item. a = mid, b = bright, k = dark, o = outline.
const SHAPE_ORE = [
  '..o..o..',
  '.oao.oao',
  'oabaoaba',
  'oaaaoaao',
  '.oo.oo..',
  '.oao.oa.',
  'oabaoabo',
  '.oo..oo.',
];
const SHAPE_INGOT = [
  '........',
  '........',
  '..ooooo.',
  '.obbbao.',
  'obaaaao.',
  'oaaaaoo.',
  '.ooooo..',
  '........',
];
const SHAPE_PANE = [
  '.oooooo.',
  'obbbbbao',
  'obbbbaao',
  'obbbaabo',
  'obbaabbo',
  'obaabbbo',
  'oaabbbbo',
  '.oooooo.',
];
const SHAPE_COIL = [
  '..oooo..',
  '.oaabbo.',
  'oao..oao',
  'ob.oo.bo',
  'ob.oo.ao',
  'oao..oao',
  '.obbaao.',
  '..oooo..',
];
const SHAPE_FLASK = [
  '...oo...',
  '..oako..',
  '..oako..',
  '.oaabbo.',
  'oaabbbao',
  'oabbbbao',
  'oaabbaao',
  '.oooooo.',
];
const SHAPE_CANISTER = [
  '..oooo..',
  '.okaako.',
  '.oabbao.',
  '.oabbao.',
  '.oaabao.',
  '.oaabao.',
  '.okaako.',
  '..oooo..',
];
const SHAPE_CRYSTAL = [
  '...oo...',
  '..obbo..',
  '.obbbao.',
  '.obbaao.',
  '.obaaao.',
  '.oaaaao.',
  '..oaao..',
  '...oo...',
];
const SHAPE_WAFER = [
  '..oooo..',
  '.obbbbo.',
  'obbbbabo',
  'obbbaabo',
  'obbaabbo',
  'obaabbbo',
  '.oaabbo.',
  '..oooo..',
];
const SHAPE_WAFER_GRID = [
  '..oooo..',
  '.obabao.',
  'obababao',
  'oaaaaaao',
  'obababao',
  'oaaaaaao',
  '.obabao.',
  '..oooo..',
];
const SHAPE_DIE = [
  'o.o..o.o',
  '.oooooo.',
  'ooabbaoo',
  '.obbbbo.',
  '.obbbbo.',
  'ooabbaoo',
  '.oooooo.',
  'o.o..o.o',
];
const SHAPE_PCB = [
  '.oooooo.',
  'oaaaaaao',
  'oabkbkao',
  'oaakaaao',
  'oabkbkao',
  'oaakaaao',
  'oabbbkao',
  '.oooooo.',
];
const SHAPE_LENS = [
  '..oooo..',
  '.oaaaao.',
  'oaabbaao',
  'oabwwbao',
  'oabwbbao',
  'oaabbaao',
  '.oaaaao.',
  '..oooo..',
];
const SHAPE_GEAR = [
  '.o.oo.o.',
  'ooabbaoo',
  '.abbbba.',
  'oab..bao',
  'oab..bao',
  '.abbbba.',
  'ooabbaoo',
  '.o.oo.o.',
];
const SHAPE_CHIP = [
  '.o.oo.o.',
  'oooooooo',
  'oabbbbao',
  '.obkkbo.',
  '.obkkbo.',
  'oabbbbao',
  'oooooooo',
  '.o.oo.o.',
];
const SHAPE_RAM = [
  '........',
  'oooooooo',
  'obkbkbko',
  'obkbkbko',
  'oaaaaaao',
  'oa.aa.ao',
  'oooooooo',
  '........',
];
const SHAPE_GPU = [
  '.ooooooo',
  'oabbbbao',
  'oaokbkao',
  'oaobboao',
  'oabbbbao',
  'oooooooo',
  '..oo.oo.',
  '........',
];
const SHAPE_PSU = [
  '.oooooo.',
  'oaaaaaao',
  'oaokkoao',
  'oaokkoao',
  'oaaaaaao',
  'oabbakao',
  'oaaaaaao',
  '.oooooo.',
];
const SHAPE_SERVER = [
  '........',
  'oooooooo',
  'oabababo',
  'oaaaaabo',
  'okkkkkbo',
  'oabababo',
  'oooooooo',
  '........',
];
const SHAPE_RACK = [
  '.oooooo.',
  'oabababo',
  'oaaaaaao',
  'obababao',
  'oaaaaaao',
  'oabababo',
  'oaaaaaao',
  '.oooooo.',
];
const SHAPE_PELLET = [
  '........',
  '..oooo..',
  '.obbbao.',
  '.obbaao.',
  '.oaaaao.',
  '..oooo..',
  '........',
  '........',
];

// Map each item to a shape + colors.
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  const r = Math.min(255, Math.max(0, Math.round(((n >> 16) & 255) * f)));
  const g = Math.min(255, Math.max(0, Math.round(((n >> 8) & 255) * f)));
  const b = Math.min(255, Math.max(0, Math.round((n & 255) * f)));
  return '#' + ((r << 16) | (g << 8) | b).toString(16).padStart(6, '0');
}

const ITEM_SHAPES = {
  iron_ore: SHAPE_ORE, copper_ore: SHAPE_ORE, coal: SHAPE_ORE, quartz: SHAPE_ORE,
  iron: SHAPE_INGOT, copper: SHAPE_INGOT, steel: SHAPE_INGOT, silicon: SHAPE_INGOT,
  glass: SHAPE_PANE, copper_wire: SHAPE_COIL, plastic: SHAPE_PELLET,
  photoresist: SHAPE_FLASK, dopant: SHAPE_CANISTER, crystal: SHAPE_CRYSTAL,
  wafer: SHAPE_WAFER, pwafer: SHAPE_WAFER_GRID, dwafer: SHAPE_WAFER_GRID,
  die: SHAPE_DIE, pcb: SHAPE_PCB, lens: SHAPE_LENS, parts: SHAPE_GEAR,
  cpu: SHAPE_CHIP, ram: SHAPE_RAM, gpu: SHAPE_GPU, psu: SHAPE_PSU,
  server: SHAPE_SERVER, rack: SHAPE_RACK, ai_rack: SHAPE_RACK,
};

// ------------------------------------------------------- Building accents ---

// Accent colors per building (k dark, a mid, b bright, g glow).
const BUILDING_STYLE = {
  miner:    { map: MAP_MINER, k: '#5a3214', a: '#a05818', b: '#d88030', g: '#ffd060' },
  miner2:   { map: MAP_MINER, k: '#16425a', a: '#2878a0', b: '#48b0d8', g: '#a0e8ff' },
  miner3:   { map: MAP_MINER, k: '#4a1a5a', a: '#8030a0', b: '#b858d8', g: '#e8a0ff' },
  smelter:  { map: MAP_FURNACE, k: '#3a2018', a: '#6a4030', b: '#9a6040', g: '#ff9030', G: '#ffd860' },
  coal_gen: { map: MAP_GENERATOR, k: '#3a2020', a: '#5a3030', b: '#8a4040', F: '#ff8020', f: '#ffe060' },
  solar:    { map: MAP_SOLAR, k: '#10243a', a: '#1a3a5a', b: '#2858a0', g: '#4888d8' },
  chest:    { map: MAP_CHEST, k: '#4a3520', a: '#7a5c38', b: '#a8855a', g: '#ffd860' },
  wire_mill:{ map: MAP_BOX, k: '#5a3214', a: '#7a4a20', b: '#b87030', g: '#f0a050' },
  chem_plant:{ map: MAP_TANKS, k: '#1a3a24', a: '#2a5a38', b: '#3a8a50', g: '#80e858' },
  assembler:{ map: MAP_BOX, k: '#16324a', a: '#235080', b: '#3878b8', g: '#70c0f0' },
  crystal_grower:{ map: MAP_CYLINDER, k: '#1a3a44', a: '#2a5a68', b: '#3a8294', g: '#70e0d8' },
  wafer_slicer:{ map: MAP_SLICER, k: '#2a3a4a', a: '#3a5a74', b: '#5888a8', g: '#a8d8e8' },
  litho:    { map: MAP_LITHO, k: '#2a1a4a', a: '#46309a', b: '#7050cc', g: '#a890ff', G: '#e8e0ff' },
  fab_station:{ map: MAP_BOX, k: '#4a3a10', a: '#8a6a18', b: '#c0a030', g: '#f0e060' },
  dicer:    { map: MAP_SLICER, k: '#3a2a3a', a: '#5a4460', b: '#887090', g: '#d8b8e0' },
  chip_assembler:{ map: MAP_BOX, k: '#3a1a4a', a: '#5c2a80', b: '#8848b8', g: '#c890f0' },
  server_assembler:{ map: MAP_BOX, k: '#1a2050', a: '#2c3880', b: '#4858c0', g: '#90a0f8' },
  rack_assembler:{ map: MAP_BOX, k: '#101840', a: '#1e2a68', b: '#3040a0', g: '#7088e8' },
  data_center:{ map: MAP_DATACENTER, k: '#0a1828', a: '#16283e', b: '#24405e', g: '#30c8e8', G: '#80f0ff' },
  splitter: { map: MAP_SPLITTER, k: '#2a3040', a: '#3e4658', b: '#5a6478', g: '#9aa3b8' },
  tunnel:   { map: MAP_TUNNEL_IN, k: '#20242e', a: '#3e4658', b: '#5a6478', g: '#9aa3b8' },
};

// ----------------------------------------------------------- Compilation ---

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function compileMap(rows, pal) {
  const h = rows.length, w = rows[0].length;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  for (let y = 0; y < h; y++) {
    const row = rows[y];
    for (let x = 0; x < w; x++) {
      const ch = row[x];
      if (ch === '.') continue;
      const color = pal[ch];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  return c;
}

function mirrorCanvas(src) {
  const c = makeCanvas(src.width, src.height);
  const ctx = c.getContext('2d');
  ctx.translate(src.width, 0);
  ctx.scale(-1, 1);
  ctx.drawImage(src, 0, 0);
  return c;
}

// Validate all maps (also runs headless in tests via validateMaps()).
export function validateMaps() {
  const problems = [];
  const checkRows = (name, rows, w) => {
    rows.forEach((r, i) => {
      if (r.length !== w) problems.push(`${name} row ${i}: len ${r.length} != ${w}`);
    });
  };
  for (const [id, style] of Object.entries(BUILDING_STYLE)) {
    const def = BUILDINGS[id];
    checkRows('building ' + id, style.map, def.w * TILE);
    if (style.map.length !== def.h * TILE) problems.push(`building ${id}: ${style.map.length} rows != ${def.h * TILE}`);
  }
  for (const [id, shape] of Object.entries(ITEM_SHAPES)) checkRows('item ' + id, shape, 8);
  for (const [name, m] of Object.entries({
    PLAYER_DOWN_0, PLAYER_DOWN_1, PLAYER_DOWN_2,
    PLAYER_UP_0, PLAYER_UP_1, PLAYER_UP_2,
    PLAYER_SIDE_0, PLAYER_SIDE_1, PLAYER_SIDE_2,
  })) {
    checkRows('player ' + name, m, 16);
    if (m.length !== 16) problems.push(`player ${name}: ${m.length} rows`);
  }
  for (const id of Object.keys(BUILDINGS)) {
    if (!BUILDING_STYLE[id] && BUILDINGS[id].kind !== 'belt') problems.push(`no style for building ${id}`);
  }
  for (const id of Object.keys(ITEMS)) {
    if (!ITEM_SHAPES[id]) problems.push(`no shape for item ${id}`);
  }
  return problems;
}

// ------------------------------------------------------------- Terrain -----

function makeTerrainTile(base, speckles, speckleColors, seed) {
  const c = makeCanvas(TILE, TILE);
  const ctx = c.getContext('2d');
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, TILE, TILE);
  const rng = makeRng(seed);
  for (let i = 0; i < speckles; i++) {
    ctx.fillStyle = speckleColors[Math.floor(rng() * speckleColors.length)];
    const x = Math.floor(rng() * TILE), y = Math.floor(rng() * TILE);
    ctx.fillRect(x, y, 1 + Math.floor(rng() * 2), 1);
  }
  return c;
}

function makeRockTile(seed) {
  const c = makeCanvas(TILE, TILE);
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#4e5560';
  ctx.fillRect(0, 0, TILE, TILE);
  const rng = makeRng(seed);
  for (let i = 0; i < 5; i++) {
    const x = Math.floor(rng() * 12), y = Math.floor(rng() * 12);
    const w = 3 + Math.floor(rng() * 5), h = 3 + Math.floor(rng() * 4);
    ctx.fillStyle = '#5d6571';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#6e7785';
    ctx.fillRect(x, y, w, 1);
    ctx.fillStyle = '#3a4049';
    ctx.fillRect(x, y + h - 1, w, 1);
  }
  ctx.fillStyle = '#2d323b';
  for (let i = 0; i < 8; i++) {
    ctx.fillRect(Math.floor(rng() * TILE), Math.floor(rng() * TILE), 2, 1);
  }
  return c;
}

function makeOreOverlay(itemColor, seed) {
  const c = makeCanvas(TILE, TILE);
  const ctx = c.getContext('2d');
  const rng = makeRng(seed);
  const dark = shade(itemColor, 0.55);
  const bright = shade(itemColor, 1.25);
  for (let i = 0; i < 5; i++) {
    const x = 1 + Math.floor(rng() * 11), y = 1 + Math.floor(rng() * 11);
    const s = 2 + Math.floor(rng() * 2);
    ctx.fillStyle = '#14151f';
    ctx.fillRect(x - 1, y, s + 2, s);
    ctx.fillRect(x, y - 1, s, s + 2);
    ctx.fillStyle = itemColor;
    ctx.fillRect(x, y, s, s);
    ctx.fillStyle = bright;
    ctx.fillRect(x, y, 1, 1);
    ctx.fillStyle = dark;
    ctx.fillRect(x + s - 1, y + s - 1, 1, 1);
  }
  return c;
}

// --------------------------------------------------------------- Belts -----

// Belt sprites: 4 dirs x 4 animation frames, generated programmatically.
function makeBeltFrames(railColor, treadColor, arrowColor) {
  const frames = [];
  for (let dir = 0; dir < 4; dir++) {
    const dirFrames = [];
    for (let f = 0; f < 4; f++) {
      const c = makeCanvas(TILE, TILE);
      const ctx = c.getContext('2d');
      ctx.save();
      ctx.translate(TILE / 2, TILE / 2);
      ctx.rotate((dir - 1) * Math.PI / 2); // base art points East
      ctx.translate(-TILE / 2, -TILE / 2);
      // Tread
      ctx.fillStyle = treadColor;
      ctx.fillRect(0, 2, TILE, TILE - 4);
      // Moving tread stripes
      ctx.fillStyle = '#23252e';
      for (let x = -4; x < TILE + 4; x += 4) {
        ctx.fillRect(((x + f) % (TILE + 4)) - 2, 3, 1, TILE - 6);
      }
      // Chevron arrow
      ctx.fillStyle = arrowColor;
      const ax = ((f * 2) % 8) + 4;
      ctx.fillRect(ax, 6, 1, 4);
      ctx.fillRect(ax + 1, 7, 1, 2);
      // Rails
      ctx.fillStyle = railColor;
      ctx.fillRect(0, 0, TILE, 2);
      ctx.fillRect(0, TILE - 2, TILE, 2);
      ctx.fillStyle = '#14151f';
      ctx.fillRect(0, 1, TILE, 1);
      ctx.fillRect(0, TILE - 2, TILE, 1);
      ctx.restore();
      dirFrames.push(c);
    }
    frames.push(dirFrames);
  }
  return frames;
}

// ------------------------------------------------------------ The store ----

export function buildSpriteStore() {
  const S = { terrain: {}, ore: {}, buildings: {}, items: {}, itemUrls: {}, player: {}, belts: {} };

  S.terrain.grass = makeTerrainTile('#42603a', 26, ['#4e7042', '#37512f', '#5a7e4a'], 101);
  S.terrain.grass2 = makeTerrainTile('#3c5836', 26, ['#48663e', '#324a2c', '#52744a'], 202);
  S.terrain.dirt = makeTerrainTile('#6e5a40', 22, ['#7d6a4e', '#5d4a34', '#8a7658'], 303);
  S.terrain.rock = makeRockTile(404);

  ORES.forEach((ore, i) => {
    S.ore[ore] = makeOreOverlay(ITEMS[ore].color, 500 + i * 17);
  });

  // Buildings.
  for (const [id, style] of Object.entries(BUILDING_STYLE)) {
    const pal = { ...P, ...style };
    delete pal.map;
    S.buildings[id] = compileMap(style.map, pal);
    // Variant frames for animated glow (swap glow color brighter).
    if (id === 'coal_gen') {
      S.buildings[id + '_lit'] = compileMap(style.map, { ...pal, F: '#ffd060', f: '#fff0a0' });
    }
    if (id === 'data_center') {
      S.buildings[id + '_lit'] = compileMap(style.map, { ...pal, g: style.G, G: style.g });
    }
    if (id === 'litho') {
      S.buildings[id + '_lit'] = compileMap(style.map, { ...pal, g: '#d8c8ff', G: '#ffffff' });
    }
  }

  // Belt tiers.
  S.belts.belt = makeBeltFrames('#4a5061', '#33353f', '#7a8699');
  S.belts.belt2 = makeBeltFrames('#3a6ea5', '#33353f', '#70c0f0');
  S.belts.belt3 = makeBeltFrames('#8030a0', '#33353f', '#e8a0ff');

  // Items.
  for (const [id, item] of Object.entries(ITEMS)) {
    const shape = ITEM_SHAPES[id];
    const base = item.color;
    const pal = {
      o: '#14151f',
      a: base,
      b: shade(base, 1.3),
      k: shade(base, 0.55),
      w: '#ffffff',
    };
    S.items[id] = compileMap(shape, pal);
    // Upscaled data URL for DOM UI.
    const big = makeCanvas(24, 24);
    const bctx = big.getContext('2d');
    bctx.imageSmoothingEnabled = false;
    bctx.drawImage(S.items[id], 0, 0, 24, 24);
    S.itemUrls[id] = big.toDataURL();
  }

  // Player.
  const pp = PLAYER_PAL;
  const down = [PLAYER_DOWN_0, PLAYER_DOWN_1, PLAYER_DOWN_2].map(m => compileMap(m, pp));
  const up = [PLAYER_UP_0, PLAYER_UP_1, PLAYER_UP_2].map(m => compileMap(m, pp));
  const right = [PLAYER_SIDE_0, PLAYER_SIDE_1, PLAYER_SIDE_2].map(m => compileMap(m, pp));
  const left = right.map(mirrorCanvas);
  S.player = { 0: up, 1: right, 2: down, 3: left };

  // Status icons (8x8).
  S.icons = {
    noPower: compileMap([
      '...bb...',
      '..bb....',
      '.bbbb...',
      '...bb...',
      '..bb....',
      '.bb.....',
      'bb......',
      '........',
    ], { b: '#ffd040' }),
    blocked: compileMap([
      '..bb....',
      '..bb....',
      '..bb....',
      '..bb....',
      '..bb....',
      '........',
      '..bb....',
      '..bb....',
    ], { b: '#ff5050' }),
    noRecipe: compileMap([
      '.bbbb...',
      'bb..bb..',
      '...bb...',
      '..bb....',
      '..bb....',
      '........',
      '..bb....',
      '........',
    ], { b: '#80c0ff' }),
    noOre: compileMap([
      'b......b',
      '.b....b.',
      '..b..b..',
      '...bb...',
      '...bb...',
      '..b..b..',
      '.b....b.',
      'b......b',
    ], { b: '#ff8050' }),
  };

  return S;
}

export { BUILDING_STYLE, ITEM_SHAPES };
