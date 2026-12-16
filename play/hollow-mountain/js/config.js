// HOLLOW MOUNTAIN v2 - canonical configuration.
// Single source of truth for game data and tuning. No module redefines these.
'use strict';
window.MS = window.MS || {};

MS.config = {
  version: '2.0.0',
  saveKey: 'hollow-mountain-save-v2',
  logKey: 'hollow-mountain-log-v1',

  world: {
    width: 128,            // tiles; x in [0, width)
    chunkRows: 32,
    maxDepth: 2400,
    surfaceY: 0,           // first rock row; y < 0 is sky
    campX: 64,             // shaft entrance x
    resources: {
      veinAttempts: [8, 12], // clustered attempts per 32-row chunk; richness still gates ordinary starts
      startAttempts: 8,      // candidate retries before an ordinary vein is dropped
      richnessThreshold: 0.40,
      shaftRadius: [3, 10],  // guaranteed veins stay close to each entry/elevator berth
      shaftVerticalRadius: 6,
      traceOuterChance: 0.38,// sparse second-ring hints; adjacent ore always leaves a stronger trace
    },
  },

  tile: { size: 20 },

  physics: {
    gravity: 30,           // tiles/s^2
    terminal: 22,          // max fall speed tiles/s
    moveAccel: 46,         // ground accel toward input
    airControl: 0.72,      // fraction of accel while airborne
    jumpVel: 11.5,         // base jump impulse (≈2.2 tiles); Rig Yard/cards scale
    coyoteSec: 0.10,
    jumpBufferSec: 0.12,
    swimSpeedFrac: [0, 0.45, 0.9], // water movement by sealed-suit level 0/1/2 (0 = cannot enter)
  },

  // Rock tiers. mat 0 = air. hardness = min pick tier for full-speed digging
  // (lower picks dig at 35%, never zero). xp granted when the tile breaks.
  rock: [
    null,
    { name: 'loam',      hp: 10,  hardness: 1, xp: 1 },
    { name: 'sandstone', hp: 22,  hardness: 1, xp: 2 },
    { name: 'limestone', hp: 40,  hardness: 2, xp: 4 },
    { name: 'slate',     hp: 75,  hardness: 3, xp: 7 },
    { name: 'basalt',    hp: 130, hardness: 4, xp: 11 },
    { name: 'deepstone', hp: 220, hardness: 5, xp: 16 },
    { name: 'cache',     hp: 30,  hardness: 1, xp: 10 },  // supply crate: break -> free card pick + materials
    { name: 'vaultdoor', hp: 400, hardness: 6, xp: 50 },  // Sealed Ruin door: undamageable without the Resonance Key
  ],

  // Ores. id = index. xp = XP on pickup BEFORE combo multiplier.
  // tier = trade/crafting band (Trading Post converts between adjacent tiers).
  ores: [
    null,
    { id: 1,  key: 'coal',      name: 'Coal',       glyph: '▪', color: '#4a4a52', tier: 1, xp: 6,   rarity: 10,  veinLen: [8, 26], tone: 0 },
    { id: 2,  key: 'copper',    name: 'Copper',     glyph: '●', color: '#c47b4a', tier: 1, xp: 8,   rarity: 8,   veinLen: [6, 20], tone: 1 },
    { id: 3,  key: 'tin',       name: 'Tin',        glyph: '·', color: '#a8b0b8', tier: 1, xp: 9,   rarity: 6,   veinLen: [5, 16], tone: 2 },
    { id: 4,  key: 'iron',      name: 'Iron',       glyph: '◆', color: '#b8663f', tier: 2, xp: 12,  rarity: 8,   veinLen: [6, 22], tone: 3 },
    { id: 5,  key: 'silver',    name: 'Silver',     glyph: '◈', color: '#d8dde6', tier: 2, xp: 18,  rarity: 5,   veinLen: [5, 14], tone: 4 },
    { id: 6,  key: 'gold',      name: 'Gold',       glyph: '✶', color: '#e8c355', tier: 3, xp: 26,  rarity: 4,   veinLen: [4, 12], tone: 5 },
    { id: 7,  key: 'amethyst',  name: 'Amethyst',   glyph: '♦', color: '#9d6fd4', tier: 3, xp: 34,  rarity: 3,   veinLen: [4, 10], tone: 6 },
    { id: 8,  key: 'fossil',    name: 'Fossil',     glyph: 'Ω', color: '#cbbfa3', tier: 3, xp: 40,  rarity: 2,   veinLen: [1, 3],  tone: 7 },
    { id: 9,  key: 'cobalt',    name: 'Cobalt',     glyph: '◆', color: '#4f7fd9', tier: 3, xp: 40,  rarity: 4,   veinLen: [5, 14], tone: 4 },
    { id: 10, key: 'sapphire',  name: 'Sapphire',   glyph: '♦', color: '#3f8fe8', tier: 4, xp: 52,  rarity: 3,   veinLen: [4, 10], tone: 6 },
    { id: 11, key: 'ruby',      name: 'Ruby',       glyph: '♦', color: '#e04f5f', tier: 4, xp: 62,  rarity: 3,   veinLen: [4, 10], tone: 7 },
    { id: 12, key: 'opal',      name: 'Opal',       glyph: '❖', color: '#8fe8d8', tier: 4, xp: 95,  rarity: 2,   veinLen: [3, 8],  tone: 8 },
    { id: 13, key: 'geode',     name: 'Geode',      glyph: '◎', color: '#c9a0ff', tier: 4, xp: 115, rarity: 1,   veinLen: [1, 1],  tone: 9 },
    { id: 14, key: 'sunstone',  name: 'Sunstone',   glyph: '✹', color: '#ff9a3d', tier: 5, xp: 135, rarity: 2,   veinLen: [3, 8],  tone: 8 },
    { id: 15, key: 'voidstone', name: 'Voidstone',  glyph: '◍', color: '#6f5fa8', tier: 5, xp: 185, rarity: 2,   veinLen: [3, 7],  tone: 9 },
    { id: 16, key: 'starmetal', name: 'Starmetal',  glyph: '✦', color: '#e8f0ff', tier: 6, xp: 260, rarity: 1,   veinLen: [2, 6],  tone: 10 },
    { id: 17, key: 'heartshard',name: 'Heartshard', glyph: '❤', color: '#ff5f8f', tier: 6, xp: 600, rarity: 0.15,veinLen: [1, 1],  tone: 11, tradeable: false }, // Sealed Ruin only: never minted at the Trading Post
    { id: 18, key: 'diamond',   name: 'Diamond',    glyph: '◇', color: '#bfefff', tier: 5, xp: 160, rarity: 0,   veinLen: [1, 2],  tone: 10, tradeable: false }, // diamond caverns only: never minted at the Trading Post
    { id: 19, key: 'relic',     name: 'Ancient Relic', glyph: '✧', color: '#ffd9f0', tier: 0, xp: 90, rarity: 0, veinLen: [1, 1],  tone: 11, tradeable: false, relic: true }, // buried singles; grants a permanent boon, never carried
  ],

  strata: [
    { key: 'topsoil',   name: 'Topsoil & Roots',  yMin: 0,    yMax: 80,
      palette: { bg: '#12100c', rock: ['#3a3226', '#4a4030', '#57492f'], accent: '#7a9a4f', fog: '#0c0a08' },
      mats: [[1, 8], [2, 2]], oreIds: [1, 2, 3], caveScale: 0.30, root: 57,
      line: 'The wind fades behind you.' },
    { key: 'sandstone', name: 'The Sandstone Sea', yMin: 80,  yMax: 200,
      palette: { bg: '#120e09', rock: ['#4f3d26', '#63492a', '#755a33'], accent: '#c98f4a', fog: '#0d0a06' },
      mats: [[2, 8], [3, 2]], oreIds: [1, 4, 5], caveScale: 0.26, root: 55,
      line: 'Ancient dunes, pressed to stone.' },
    { key: 'hollows',   name: 'Limestone Hollows', yMin: 200, yMax: 380,
      palette: { bg: '#0b0e10', rock: ['#39434a', '#46525a', '#556069'], accent: '#8fb8c9', fog: '#070a0c' },
      mats: [[3, 8], [4, 2]], oreIds: [5, 6, 7, 8], caveScale: 0.42, root: 52,
      line: 'Water was here once. It left rooms.' },
    { key: 'slate',     name: 'Deep Slate',        yMin: 380, yMax: 600,
      palette: { bg: '#090a0e', rock: ['#2e3340', '#3a404f', '#474e5f'], accent: '#6f8fd9', fog: '#060709' },
      mats: [[4, 8], [5, 2]], oreIds: [6, 8, 9, 10], caveScale: 0.30, root: 50,
      line: 'The pressure has a sound, if you hold still.' },
    { key: 'crystal',   name: 'Crystal Caverns',   yMin: 600, yMax: 900,
      palette: { bg: '#0a0812', rock: ['#332c4a', '#403759', '#4e4469'], accent: '#b48fe8', fog: '#070510' },
      mats: [[4, 6], [5, 4]], oreIds: [10, 11, 12, 13], caveScale: 0.46, root: 48,
      line: 'Light lives here without you.' },
    { key: 'magma',     name: 'Magma Glass',       yMin: 900, yMax: 1300,
      palette: { bg: '#0e0605', rock: ['#33201c', '#402822', '#503028'], accent: '#ff7a3d', fog: '#0a0403' },
      mats: [[5, 8], [6, 2]], oreIds: [11, 13, 14], caveScale: 0.34, root: 45,
      line: 'The mountain remembers being liquid.' },
    { key: 'silence',   name: 'The Silence',       yMin: 1300, yMax: 2400,
      palette: { bg: '#050508', rock: ['#1e2030', '#272a3d', '#31344a'], accent: '#8f8fd9', fog: '#030305' },
      mats: [[6, 9], [5, 1]], oreIds: [12, 15, 16, 17], caveScale: 0.20, root: 40,
      line: 'No one has ever heard this place.' },
  ],

  scale: [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24, 27],

  // XP curve: xp needed for level n -> n+1 is round(base * growth^(n-1)).
  // base 50 / growth 1.19: first level lands ~20-35s in, and the gentle
  // growth keeps level-ups arriving through the whole run (sim target: the
  // longest mid-run gap stays under ~60s on an ordinary run).
  xp: { base: 55, growth: 1.20, maxLevel: 40 },

  combo: {
    window: 4.0,           // sec between ore pickups to keep the chain
    perStep: 0.12,         // mult = 1 + perStep * count (sameVein steps count double)
    maxMult: 8.0,
    sameVeinBonus: 2,      // consecutive same-vein pickups add 2 count instead of 1
    musicTiers: [4, 8, 16, 28],  // chain counts adding melody/harmony/percussion/swell
    overdrive: { tier: 4, radius: 4.5 },  // charged at musicTiers[tier-1]; F to release
  },

  // Base kit before buildings (building effects add to these).
  player: {
    speed: 6.5,            // tiles/s horizontal
    digDps: 26,
    pickTier: 1,
    lampOil: 180,          // seconds; first runs end wanting a little more - Lamphouse growth supplies it
    lampRadius: 6.5,       // tiles
    cargoMax: 32,          // units; materials ARE the meta - a good shallow run should not cap out in its first minute
    oilPerDig: 0.30,       // extra oil per tile broken (player pick only)
    lowOilFrac: 0.15,
    jumpVelMul: 1.0,
    magnetRadius: 1.4,     // ore pickup radius (drops fly to player)
  },

  // Heat: rated depth by suit tier (index = Suit Lab heat tier owned, 0 = none).
  // Below rated depth the meter fills over fillSec (scaled up to 3x faster when
  // far past rating); above it, drains over drainSec. Full meter = auto-recall.
  heat: { ratedDepth: [600, 950, 1350, 1800, 2400], fillSec: 30, drainSec: 12 },

  // In-run upgrade cards. pool 'starter' is always available; otherwise the
  // named building (at listed level) must be built to enter the draw pool.
  // stacks = max copies. requires: [cardKey, minStacks] - the card only enters
  // the draw once you own its base ability (augment cards).
  // Effects are data the player module interprets via 'fx'.
  cards: [
    // ---- mining ----
    { key: 'powerPick',  name: 'Keen Edge',      glyph: '⛏', cat: 'mining', stacks: 8, pool: 'starter',
      desc: '+30% dig power.', fx: { digMul: 0.30 } },
    { key: 'widePick',   name: 'Broad Swing',    glyph: '⤢', cat: 'mining', stacks: 5, pool: 'starter',
      desc: 'Your dig also hits the 2 tiles flanking the target at 40% power per stack.', fx: { wideFrac: 0.40 } },
    { key: 'shatter',    name: 'Shatter Point',  glyph: '✸', cat: 'mining', stacks: 6, pool: 'starter',
      desc: 'Breaking a tile has a 12% chance per stack to fracture adjacent rock (40% damage).', fx: { shatterChance: 0.12, shatterFrac: 0.40 } },
    { key: 'reach',      name: 'Long Haft',      glyph: '↦', cat: 'mining', stacks: 3, pool: 'starter',
      desc: 'Your pick reaches 1 tile further per stack.', fx: { reachAdd: 1 } },
    { key: 'echo',       name: 'Echo Strike',    glyph: '≡', cat: 'mining', stacks: 4, pool: ['forge', 1],
      desc: 'Breaking a tile has a 12% chance per stack to instantly break the tile behind it.', fx: { echoChance: 0.12 } },
    { key: 'frenzy',     name: 'Ore Fever',      glyph: '!', cat: 'mining', stacks: 4, pool: ['forge', 2],
      desc: 'Collecting ore grants +35% dig power per stack for 4s.', fx: { frenzy: 0.35 } },
    { key: 'hardbreak',  name: 'Star Bit',       glyph: '✦', cat: 'mining', stacks: 3, pool: ['forge', 2],
      desc: '+1 effective pick tier.', fx: { pickTierAdd: 1 } },
    { key: 'drillDash',  name: 'Drill Dash',     glyph: '»', cat: 'mining', stacks: 5, pool: 'starter',
      desc: 'Double-tap a direction: dash through rock, breaking soft tiles. +1 tile and -1s cooldown per stack (base 4 tiles / 6s).', fx: { dashTiles: 4, dashCd: 6 } },
    { key: 'shockdash',  name: 'Shock Dash',     glyph: '≫', cat: 'mining', stacks: 2, pool: 'starter', requires: ['drillDash', 1],
      desc: 'Dashing also fractures the rock beside your path (50% power per stack).', fx: { shockDash: 0.5 } },
    // ---- tools ----
    { key: 'whirl',      name: 'Pick Cyclone',   glyph: '✻', cat: 'tools', stacks: 6, pool: 'starter',
      desc: 'Pickaxes whirl around you, grinding everything adjacent. Each stack spins harder.', fx: { whirl: 1 } },
    { key: 'heavyblades',name: 'Heavy Blades',   glyph: '✠', cat: 'tools', stacks: 3, pool: 'starter', requires: ['whirl', 2],
      desc: 'The cyclone reaches +0.5 further and hits +20% harder per stack.', fx: { whirlRad: 0.5, whirlPower: 0.20 } },
    { key: 'orbit',      name: 'Orbit Drill',    glyph: '⊚', cat: 'tools', stacks: 6, pool: 'starter',
      desc: 'A drill bit orbits you, grinding rock it touches (30% power). One more bit per stack.', fx: { orbitBits: 1 } },
    { key: 'flywheel',   name: 'Flywheel',       glyph: '↻', cat: 'tools', stacks: 3, pool: 'starter', requires: ['orbit', 2],
      desc: 'Orbit drills spin 40% faster and hit 20% harder per stack.', fx: { orbitSpeed: 0.40, orbitPower: 0.20 } },
    { key: 'thumper',    name: 'Seismic Thumper',glyph: '◉', cat: 'tools', stacks: 5, pool: ['workshop', 1],
      desc: 'Every 6s, a pulse fractures rock around you (radius grows with stacks) for 55% power.', fx: { thumper: 1 } },
    { key: 'deepcharge', name: 'Deep Charge',    glyph: '◈', cat: 'tools', stacks: 3, pool: ['workshop', 1], requires: ['thumper', 1],
      desc: 'The thumper recharges 1.3s faster per stack.', fx: { thumperHaste: 1.3 } },
    { key: 'laser',      name: 'Bore Laser',     glyph: '─', cat: 'tools', stacks: 5, pool: ['workshop', 1],
      desc: 'While digging, a beam damages further tiles along your dig line (reach grows with stacks) at 40% power.', fx: { laser: 1 } },
    { key: 'focus',      name: 'Focused Beam',   glyph: '═', cat: 'tools', stacks: 3, pool: ['workshop', 1], requires: ['laser', 1],
      desc: 'The beam burns +25% hotter per stack.', fx: { laserPower: 0.25 } },
    { key: 'drone',      name: 'Rockworm',       glyph: '~', cat: 'tools', stacks: 4, pool: ['workshop', 2],
      desc: 'A worm drone seeks exposed ore nearby, mines it into your cargo. One more per stack.', fx: { drones: 1 } },
    { key: 'carbide',    name: 'Carbide Teeth',  glyph: '≈', cat: 'tools', stacks: 3, pool: ['workshop', 2], requires: ['drone', 1],
      desc: 'Rockworms chew +40% faster per stack.', fx: { droneChew: 0.40 } },
    // ---- senses ----
    { key: 'assay',      name: 'Field Assay',    glyph: '?', cat: 'senses', stacks: 2, pool: 'starter',
      desc: 'Q: sample nearby rock - richness and a direction hint. Stack 2: larger radius + distance.', fx: { assay: 1 } },
    { key: 'ping',       name: 'Seismic Charge', glyph: '◦', cat: 'senses', stacks: 2, pool: ['surveyor', 1],
      desc: 'E: echoes reveal hollows and veins around you. Stack 2: greater range.', fx: { ping: 1 } },
    { key: 'oresense',   name: 'Ore-Sense',      glyph: '◌', cat: 'senses', stacks: 5, pool: ['surveyor', 2],
      desc: 'Ore glows faintly through solid rock; wider per stack.', fx: { oresense: 1 } },
    { key: 'veinsight',  name: 'Vein Sight',     glyph: '∿', cat: 'senses', stacks: 1, pool: ['surveyor', 3],
      desc: 'Exposed ore reveals its whole vein ribbon as a ghost.', fx: { veinsight: 1 } },
    { key: 'scholar',    name: "Scholar's Eye",  glyph: '◉', cat: 'senses', stacks: 5, pool: ['surveyor', 1],
      desc: '+10% XP from everything, per stack.', fx: { xpMul: 0.10 } },
    // ---- mobility ----
    { key: 'highjump',   name: 'Spring Heels',   glyph: '↑', cat: 'mobility', stacks: 5, pool: 'starter',
      desc: '+22% jump power.', fx: { jumpMul: 0.22 } },
    { key: 'haste',      name: "Miner's Rhythm", glyph: '♩', cat: 'mobility', stacks: 5, pool: 'starter',
      desc: '+12% move speed.', fx: { speedMul: 0.12 } },
    { key: 'moonboots',  name: 'Moon Boots',     glyph: '☾', cat: 'mobility', stacks: 3, pool: ['rigyard', 1],
      desc: 'Gravity pulls 12% softer per stack - float further, fall gentler.', fx: { gravCut: 0.12 } },
    { key: 'doublejump', name: 'Second Wind',    glyph: '⇈', cat: 'mobility', stacks: 1, pool: ['rigyard', 1],
      desc: 'Jump once more in mid-air.', fx: { doubleJump: 1 } },
    { key: 'wallgrip',   name: "Climber's Grip", glyph: '⌐', cat: 'mobility', stacks: 3, pool: 'starter',
      desc: 'Wall climbing is always available. Each stack climbs faster and reduces passive slide; stack 3 never slips.', fx: { wallGrip: 1 } },
    { key: 'stomp',      name: 'Stone Stomp',    glyph: '⇓', cat: 'mobility', stacks: 3, pool: ['rigyard', 2],
      desc: 'Landing hard fractures the rock beneath you; wider per stack.', fx: { stomp: 1 } },
    { key: 'glide',      name: 'Canvas Wings',   glyph: '⌒', cat: 'mobility', stacks: 1, pool: ['rigyard', 2],
      desc: 'Hold jump while falling to glide.', fx: { glide: 1 } },
    { key: 'thermals',   name: 'Thermals',       glyph: '≀', cat: 'mobility', stacks: 2, pool: ['rigyard', 2], requires: ['glide', 1],
      desc: 'You glide on warmer air: fall 40% slower per stack while gliding.', fx: { thermal: 0.6 } },
    { key: 'grapnel',    name: 'Grapnel',        glyph: '⌁', cat: 'mobility', stacks: 1, pool: ['rigyard', 3],
      desc: 'G: fire a hook up to 12 tiles along your aim; reel to the rock it bites.', fx: { grapnel: 1 } },
    { key: 'winch',      name: 'Fast Winch',     glyph: '⌂', cat: 'mobility', stacks: 2, pool: ['rigyard', 3], requires: ['grapnel', 1],
      desc: 'The hook flies +4 tiles further and reels 40% faster per stack.', fx: { winchRange: 4, winchSpeed: 0.40 } },
    // ---- economy ----
    { key: 'magnet',     name: 'Lodestone',      glyph: '◇', cat: 'economy', stacks: 6, pool: 'starter',
      desc: '+1.2 pickup radius: distant breaks collect instantly, loose ore flies to you sooner.', fx: { magnetAdd: 1.2 } },
    { key: 'packs',      name: 'Side Packs',     glyph: '□', cat: 'economy', stacks: 6, pool: 'starter',
      desc: '+8 cargo capacity this run.', fx: { cargoAdd: 8 } },
    { key: 'oil',        name: 'Oil Reserve',    glyph: '♨', cat: 'economy', stacks: 6, pool: 'starter',
      desc: '+50s lamp oil, refilled now.', fx: { oilAdd: 50 } },
    { key: 'oilpress',   name: 'Oil Press',      glyph: '⌾', cat: 'economy', stacks: 4, pool: 'starter',
      desc: 'Collecting ore refunds 0.4s of lamp oil per stack.', fx: { oilOnOre: 0.4 } },
    { key: 'wick',       name: 'Wide Wick',      glyph: '☀', cat: 'economy', stacks: 5, pool: 'starter',
      desc: '+1.5 light radius.', fx: { lightAdd: 1.5 } },
    { key: 'lucky',      name: 'Lucky Strike',   glyph: '☘', cat: 'economy', stacks: 5, pool: 'starter',
      desc: '12% chance per stack that an ore pickup yields double material.', fx: { luckyChance: 0.12 } },
    { key: 'longchain',  name: 'Long Chain',     glyph: '∞', cat: 'economy', stacks: 3, pool: 'starter',
      desc: 'The combo window lasts +1.2s per stack.', fx: { windowAdd: 1.2 } },
    { key: 'odcell',     name: 'Overdrive Cell', glyph: '◙', cat: 'economy', stacks: 3, pool: ['workshop', 2],
      desc: 'Overdrive bursts reach +1.5 tiles further per stack.', fx: { odRadius: 1.5 } },
  ],

  // Evolutions: offered as a level-up choice once all components are maxed;
  // picking one consumes nothing and marks the run blessed with the effect.
  evolutions: [
    { key: 'seismicHalo', name: 'Seismic Halo', glyph: '◎', needs: [['orbit', 3], ['thumper', 2]],
      desc: 'Your orbit drills each pulse like thumpers. The mountain hums.', fx: { seismicHalo: 1 } },
    { key: 'sunlance',    name: 'Sunlance',     glyph: '☀', needs: [['laser', 2], ['powerPick', 5]],
      desc: 'The bore laser burns a full 9-tile line at 80% power.', fx: { sunlance: 1 } },
    { key: 'swarm',       name: 'The Swarm',    glyph: '≋', needs: [['drone', 2], ['magnet', 3]],
      desc: 'Four rockworms, twice as fast, and everything they touch flies to you.', fx: { swarm: 1 } },
    { key: 'skyhook',     name: 'Skyhook',      glyph: '☍', needs: [['grapnel', 1], ['doublejump', 1]],
      desc: 'The grapnel reaches 20 tiles and resets your air jump.', fx: { skyhook: 1 } },
    { key: 'cavesong',    name: 'Cavesong',     glyph: '♪', needs: [['oresense', 3], ['veinsight', 1]],
      desc: 'Every vein within 12 tiles sings; ore XP +25%.', fx: { cavesong: 1 } },
  ],

  // Buildings. Fixed sites on the surface (site = x offset from campX, drawn by
  // the renderer with per-level art). cost[i] = materials for level i+1
  // ({oreKey: qty}). effects are cumulative per level and read via MS.base.
  // unlocks: [cardPool building requirement is expressed on the cards].
  buildings: [
    { key: 'forge',    name: 'Forge',             site: -14, max: 5,
      cost: [{ coal: 8, copper: 5 }, { iron: 12, silver: 5 }, { gold: 12, cobalt: 8 }, { ruby: 12, sunstone: 6 }, { starmetal: 6, voidstone: 10 }],
      fx: [{ digMul: 0.25 }, { pickTier: 1 }, { digMul: 0.35 }, { pickTier: 1, digMul: 0.35 }, { pickTier: 2, digMul: 0.5 }],
      desc: 'Base dig power and pick tier. Unlocks advanced mining cards.' },
    { key: 'workshop', name: 'Workshop',          site: -8, max: 5,
      cost: [{ copper: 9, tin: 6 }, { iron: 16, silver: 9 }, { gold: 14, amethyst: 8 }, { sapphire: 10, opal: 6 }, { sunstone: 10, starmetal: 4 }],
      fx: [{}, {}, {}, {}, { resonanceKey: 1 }],
      desc: 'Unlocks auto-tool cards and evolutions. Level 5 crafts the Resonance Key.' },
    { key: 'suitlab',  name: 'Suit Lab',          site: 8, max: 5,
      cost: [{ tin: 8, coal: 7 }, { silver: 12, iron: 11 }, { cobalt: 12, gold: 10 }, { opal: 8, ruby: 10 }, { voidstone: 8, diamond: 4 }],
      fx: [{}, { heatTier: 1 }, { heatTier: 1 }, { heatTier: 1 }, { heatTier: 1 }],
      desc: 'Heat suit tiers (deeper rated depth). Crafts sealed suit, filter mask, heatproof boots.' },
    { key: 'rigyard',  name: 'Rig Yard',          site: 14, max: 4,
      cost: [{ copper: 6, coal: 6 }, { iron: 14, tin: 10 }, { cobalt: 10, sapphire: 8 }, { sunstone: 8, opal: 8 }],
      fx: [{ jumpMul: 0.12 }, { speedMul: 0.10 }, { jumpMul: 0.15 }, { speedMul: 0.12, jumpMul: 0.12 }],
      desc: 'Base jump and speed. Unlocks advanced mobility cards.' },
    { key: 'surveyor', name: "Surveyor's Office", site: -20, max: 4,
      cost: [{ tin: 5, copper: 5 }, { silver: 10, fossil: 3 }, { gold: 12, fossil: 6 }, { opal: 6, fossil: 10 }],
      fx: [{}, {}, {}, {}],
      desc: 'Unlocks sense cards and posts objectives. Higher levels post richer objectives.' },
    { key: 'elevator', name: 'Elevator',          site: 0, max: 5,
      cost: [{ iron: 8, coal: 14 }, { silver: 14, iron: 16 }, { gold: 18, cobalt: 14 }, { ruby: 14, sapphire: 12 }, { sunstone: 12, voidstone: 8 }],
      fx: [{ startDepth: 200 }, { startDepth: 400 }, { startDepth: 650 }, { startDepth: 950 }, { startDepth: 1350 }],
      desc: 'Start expeditions deeper. Each level extends the shaft.' },
    { key: 'lamphouse',name: 'Lamphouse',         site: 4, max: 4,
      cost: [{ coal: 9, tin: 4 }, { silver: 9, coal: 20 }, { amethyst: 8, gold: 8 }, { sunstone: 6, opal: 6 }],
      fx: [{ oilAdd: 40, lightAdd: 0.8 }, { oilAdd: 45, lightAdd: 1.0 }, { oilAdd: 50, lightAdd: 1.2 }, { oilAdd: 60, lightAdd: 1.5 }],
      desc: 'More lamp oil and a wider light.' },
    { key: 'trade',    name: 'Trading Post',      site: -26, max: 3,
      cost: [{ copper: 8, tin: 6 }, { silver: 14, gold: 6 }, { sapphire: 8, ruby: 8 }],
      fx: [{ tradeRate: 4 }, { tradeRate: 3 }, { tradeRate: 2 }],
      desc: 'Convert N materials of one tier into 1 of an adjacent tier. Levels improve the rate.' },
    { key: 'museum',   name: 'Museum',            site: 20, max: 3,
      cost: [{ fossil: 3, silver: 7 }, { amethyst: 10, fossil: 8 }, { opal: 8, diamond: 2 }],
      fx: [{}, {}, {}],
      desc: 'Houses the codex. While built, each completed stratum set grants +4% XP permanently.' },
    { key: 'quarters', name: 'Quarters',          site: 26, max: 3,
      cost: [{ coal: 11, copper: 7 }, { gold: 10, silver: 16 }, { sunstone: 6, ruby: 10 }],
      fx: [{ startLevel: 1 }, { fourthChoice: 1 }, { startLevel: 1 }],
      desc: 'Start runs at a higher level; level 2 adds a 4th card choice.' },
    { key: 'pulley',   name: 'Pulley Line',       site: -4, max: 2,
      cost: [{ iron: 9, tin: 7 }, { cobalt: 8, gold: 10 }],
      fx: [{ pods: 1 }, { pods: 1 }],
      desc: 'T: send a cargo pod up the line from anywhere - materials bank, run continues. Pods per run.' },
    { key: 'refinery', name: 'Refinery',          site: -32, max: 3,
      cost: [{ silver: 10, gold: 6 }, { sapphire: 8, cobalt: 8 }, { opal: 6, sunstone: 6 }],
      fx: [{ yieldChance: 0.06 }, { yieldChance: 0.07 }, { yieldChance: 0.07 }],
      desc: 'Refined handling: each level adds a chance every ore pickup yields +1 material.' },
    { key: 'archive',  name: 'Archive',           site: 32, max: 2,
      cost: [{ fossil: 5, amethyst: 6 }, { opal: 5, fossil: 8 }],
      fx: [{ objSlots: 1 }, { objSlots: 1 }],
      desc: "The Surveyor's records: +1 active contract per level." },
    { key: 'shrine',   name: 'Gem Shrine',        site: -38, max: 3,
      cost: [{ amethyst: 8, gold: 8 }, { ruby: 8, opal: 6 }, { voidstone: 6, starmetal: 3 }],
      fx: [{ relicAmp: 0.25 }, { relicAmp: 0.25 }, { relicAmp: 0.25 }],
      desc: 'Houses your Ancient Relics; each level amplifies every relic boon by 25%.' },
  ],

  // Provisions: one-run consumables bought at the shaft before descending -
  // a sink for surplus common materials. Each can be taken once per run.
  provisions: [
    { key: 'stoke',   name: 'Stoked Lamp',   building: 'lamphouse', cost: { coal: 15 },  fx: { oilMul: 0.25 },  desc: '+25% lamp oil, this run.' },
    { key: 'hone',    name: 'Honed Edge',    building: 'forge',     cost: { copper: 10 },fx: { digMul: 0.15 },  desc: '+15% dig power, this run.' },
    { key: 'rations', name: 'Packed Rations',building: 'quarters',  cost: { tin: 8 },    fx: { xpMul: 0.10 },   desc: '+10% XP, this run.' },
    { key: 'ballast', name: 'Spare Packs',   building: 'rigyard',   cost: { iron: 6 },   fx: { cargoAdd: 6 },   desc: '+6 cargo, this run.' },
  ],

  // Ancient Relic boons: applied permanently in this cycle as relics are found
  // (the Gem Shrine amplifies them). text is the discovery toast.
  relicBoons: [
    { fx: { digMul: 0.03 },  text: 'The pick remembers older hands. (+3% dig power, forever)' },
    { fx: { xpMul: 0.03 },   text: 'You read the dark a little better. (+3% XP, forever)' },
    { fx: { oilAdd: 10 },    text: 'The flame learns patience. (+10s oil, forever)' },
    { fx: { cargoAdd: 2 },   text: 'Your straps sit truer. (+2 cargo, forever)' },
    { fx: { lightAdd: 0.4 }, text: 'The light leans further out. (+0.4 light, forever)' },
    { fx: { speedMul: 0.02 },text: 'The mountain lets you pass. (+2% speed, forever)' },
  ],

  // Gear: permanent traversal items crafted at the Suit Lab (lab level gates).
  gear: [
    { key: 'sealed1',  name: 'Sealed Suit',    labLevel: 1, cost: { tin: 16, silver: 8 },   desc: 'Enter water; move slowly, mine submerged veins.' },
    { key: 'sealed2',  name: 'Diving Rig',     labLevel: 3, cost: { cobalt: 12, opal: 4 },  desc: 'Move freely underwater.', needs: 'sealed1' },
    { key: 'filter',   name: 'Filter Mask',    labLevel: 2, cost: { silver: 12, amethyst: 6 }, desc: 'Gas no longer blurs vision or breaks combos.' },
    { key: 'boots',    name: 'Heatproof Boots',labLevel: 4, cost: { sunstone: 8, ruby: 8 }, desc: 'Walk the glass bridges over lava.' },
  ],

  // Landmark features: guaranteed once per run within the band, placed
  // deterministically from the run seed. kind is interpreted by world.js.
  features: [
    { kind: 'river',   band: [230, 360],  desc: 'Underground River' },
    { kind: 'crevasse',band: [400, 580],  desc: 'The Crevasse' },
    { kind: 'diamond', band: [640, 860],  desc: 'Diamond Cavern' },
    { kind: 'lake',    band: [700, 880],  desc: 'Great Lake' },
    { kind: 'magma',   band: [950, 1250], desc: 'Magma Channel' },
    { kind: 'ruin',    band: [1350, 1700],desc: 'Sealed Ruin' },
  ],
  // Gas pockets: not landmarks; scattered in caves from y>=300 (see world.js).
  gas: { minY: 300, chance: 0.18 },      // chance a large cave pocket is gassed

  // Supply caches: buried crates. Breaking one: free card pick + materials.
  caches: { everyRows: 150, perBand: [1, 2], rewardOre: 3 },  // 3 units of a band-appropriate ore

  // Surveyor objectives: up to 3 active; templates scaled by surveyor level.
  objectives: {
    active: 3,
    templates: [
      { kind: 'reachDepth', text: 'Reach {n}m',              reward: 'band' },
      { kind: 'collectOre', text: 'Collect {n} {ore}',       reward: 'band' },
      { kind: 'enterFeature', text: 'Find the {feature}',    reward: 'band' },
      { kind: 'combo',      text: 'Reach a x{n} combo',      reward: 'band' },
    ],
  },

  museumSetBonus: 0.04,    // +XP per completed stratum set

  autosaveSec: 30,
  logRing: 2000,
  logPersist: 400,
};
