/*
 * Game data: resources, crew roles and traits, room types (with prop layouts and crew slots),
 * technologies, creatures, the Azure Rim region (fields, lodes, gas clouds, currents), starting
 * ship, and every balance constant.
 *
 * Tile space: each grid cell is SUB x SUB walk tiles. Prop layouts and slots use tile coordinates
 * inside a room's footprint (0..w*SUB-1, 0..h*SUB-1). Props block walking unless `flat`.
 * Slot kinds: work (role job), bed (sleep), seat (eat / socialize), patient (medbay bed).
 * Slot `face` is the screen direction the crew faces while using it (1 = right, -1 = left);
 * `at` is the tile a lying pose is drawn on (beds).
 */
(function () {
  'use strict';

  const SS = (window.SS = window.SS || {});

  const SUB = 4;
  const MAX_DECK = 3;
  // Vertical world units shared by simulation and renderer: one deck is DECK_Z tall, walls WALL_Z, floor slabs SLAB_Z.
  const DECK_Z = 40;
  const WALL_Z = 30;
  const SLAB_Z = 10;
  const LIMIT = { minX: -7, maxX: 8, minY: -5, maxY: 5 };

  /* ---------- resources ---------- */

  const RES = ['ore', 'ice', 'gas', 'lumen', 'food', 'alloy'];
  const RES_INFO = {
    ore: { name: 'Ore', color: '#d7a46a', desc: 'Raw metal for construction, repairs and outpost pods. Mining lasers cut it from rocks and scrap; ore outposts drill it.' },
    ice: { name: 'Ice', color: '#8fe6ff', desc: 'Water ice from comet chunks. Hydroponics turns it into food.' },
    gas: { name: 'Gas', color: '#ff9a4a', desc: 'Volatiles. Fuel for reactors and engines, burned as the ship flies. Scoops fill the tanks inside gas clouds.' },
    lumen: { name: 'Lumen', color: '#6affd0', desc: 'Luminous crystal unique to the Azure Rim. Feeds research.' },
    food: { name: 'Food', color: '#a6f06a', desc: 'Meals for the crew, grown in hydroponics.' },
    alloy: { name: 'Alloy', color: '#c2afff', desc: 'Refined in a Foundry from 4 ore and 0.5 gas per unit. Used for refits, shields, outpost specializations and passage calibration.' },
  };

  /* ---------- crew ---------- */

  const SKILLS = ['piloting', 'engineering', 'botany', 'science', 'medicine', 'gunnery'];
  const SKILL_NAME = { piloting: 'Piloting', engineering: 'Engineering', botany: 'Botany', science: 'Science', medicine: 'Medicine', gunnery: 'Gunnery' };

  const ROLES = [
    { id: 'pilot', name: 'Pilot', skill: 'piloting', uniform: '#3d6ee0', dark: '#27449a', trim: '#9cc0ff', desc: 'Flies the ship from the bridge. An unstaffed bridge travels at reduced speed.' },
    { id: 'engineer', name: 'Engineer', skill: 'engineering', uniform: '#e07a32', dark: '#9a4a1c', trim: '#ffd08a', desc: 'Builds and repairs rooms, tends reactors and engines.' },
    { id: 'botanist', name: 'Botanist', skill: 'botany', uniform: '#3fae62', dark: '#24703c', trim: '#b4f5b8', desc: 'Works hydroponics and the arboretum.' },
    { id: 'scientist', name: 'Scientist', skill: 'science', uniform: '#8a55dc', dark: '#57309a', trim: '#d6b8ff', desc: 'Runs research labs and sensor arrays.' },
    { id: 'medic', name: 'Medic', skill: 'medicine', uniform: '#e6e8f2', dark: '#a4a8bc', trim: '#ff6a80', desc: 'Heals the injured and rescues downed crew.' },
    { id: 'gunner', name: 'Gunner', skill: 'gunnery', uniform: '#c8414e', dark: '#7e2230', trim: '#ffb0a0', desc: 'Runs the mining lasers in peace and mans the turrets in a fight.' },
  ];
  const ROLE = Object.fromEntries(ROLES.map((r) => [r.id, r]));

  const TRAITS = [
    { id: 'nightowl', name: 'Night Owl', desc: 'Tires 25% slower.', fx: { restDecay: 0.75 } },
    { id: 'greenthumb', name: 'Green Thumb', desc: '+2 Botany.', fx: { skill: { botany: 2 } } },
    { id: 'steady', name: 'Steady Hands', desc: '+2 Medicine, +1 Gunnery.', fx: { skill: { medicine: 2, gunnery: 1 } } },
    { id: 'glutton', name: 'Big Appetite', desc: 'Gets hungry 30% faster.', fx: { foodDecay: 1.3 } },
    { id: 'stargazer', name: 'Stargazer', desc: '+2 Science, happier with a sensor array aboard.', fx: { skill: { science: 2 } } },
    { id: 'tough', name: 'Tough', desc: '+30% health.', fx: { maxHealth: 1.3 } },
    { id: 'slacker', name: 'Easygoing', desc: 'Works 15% slower but rarely loses morale.', fx: { work: 0.85, moraleFloor: 0.35 } },
    { id: 'optimist', name: 'Optimist', desc: 'Morale settles higher.', fx: { morale: 0.12 } },
    { id: 'insomniac', name: 'Insomniac', desc: 'Sleep restores 30% slower.', fx: { sleepRate: 0.7 } },
    { id: 'tinkerer', name: 'Tinkerer', desc: '+2 Engineering.', fx: { skill: { engineering: 2 } } },
    { id: 'hotshot', name: 'Hotshot', desc: '+2 Piloting, +1 Gunnery.', fx: { skill: { piloting: 2, gunnery: 1 } } },
    { id: 'skittish', name: 'Skittish', desc: 'Morale drops harder during alerts.', fx: { alertMorale: 2 } },
  ];
  const TRAIT = Object.fromEntries(TRAITS.map((t) => [t.id, t]));

  const FIRST_NAMES = [
    'Mara', 'Ilya', 'Noor', 'Tomas', 'Yuki', 'Ade', 'Rhea', 'Bastien', 'Kaia', 'Oskar', 'Priya', 'Dario', 'Wen', 'Ines', 'Kofi', 'Saoirse',
    'Leif', 'Amara', 'Ravi', 'Hana', 'Mateo', 'Esme', 'Jun', 'Farah', 'Teodor', 'Lucia', 'Nikhil', 'Odette', 'Emre', 'Zola', 'Arlo', 'Sana',
    'Vik', 'Talia', 'Bram', 'Mirela', 'Kenji', 'Nadia', 'Cass', 'Idris', 'Pell', 'Rosa', 'Soren', 'Aiyana', 'Hugo', 'Lena', 'Obi', 'Wren',
  ];
  const LAST_NAMES = [
    'Okafor', 'Varga', 'Lindqvist', 'Tanaka', 'Moreau', 'Haddad', 'Novak', 'Achterberg', 'Reyes', 'Kowalczyk', 'Osei', 'Brennan', 'Castellanos',
    'Ivanova', 'Sato', 'Mbeki', 'Fontaine', 'Petrov', 'Quist', 'Ramadan', 'Aalto', 'Delacroix', 'Nakamura', 'Ferreira', 'Halloran', 'Szabo',
    'Kwan', 'Oyelaran', 'Marchetti', 'Vance', 'Ekdahl', 'Iqbal', 'Rasku', 'Tiwari', 'Drummond', 'Abara', 'Lisowski', 'Okonkwo', 'Strand',
  ];
  const BIO_ORIGINS = [
    'Grew up on a hydroponic barge in the Sol belt',
    'Former ice hauler out of Ceres',
    'Third-generation spacer, born between stations',
    'Left a quiet survey post looking for something bigger',
    'Trained at the Luna academy, finished near the top',
    'Spent a decade on deep-salvage crews',
    'Signed on after a colony contract fell through',
    'Raised in the orbital rings of Europa',
    'Ex-navy, discharged with honors and a few scars',
    'Volunteered the day the Lantern was commissioned',
  ];
  const BIO_QUIRKS = [
    'Keeps a pressed flower from Earth in their locker.',
    'Hums old songs while working.',
    'Collects nebula photographs.',
    'Never misses a meal, never sits alone.',
    'Swears the moths can sense fear.',
    'Writes letters home that never get sent.',
    'Has named every plant in hydroponics.',
    'Talks to the reactor when nobody is listening.',
    'Can sleep through anything except silence.',
    'Plays chess against the ship computer and loses.',
  ];

  /* ---------- room types ---------- */

  /*
   * Fields: w, h (cells), decks (height in decks), cost, work (build work units), mass, hp,
   * power (draw), gen (power generated), lanes ('back' = -x, 'front' = +x, 'up' = open sky; with
   * several lanes the first clear one is used), laneLen, props [kind, tx, ty, tw, th, flat], slots,
   * beds, storage, thrust, berth, key, circulation (corridors and lifts: the walkways every other
   * room must open onto).
   *
   * Layout rule (checked by validateLayouts): the free tiles of a room form one connected area
   * that reaches every slot and at least one doorway tile (the middle two tiles) of every cell
   * edge, because a room may be entered from whichever side its corridor is on.
   */
  const ROOM_TYPES = [
    {
      id: 'bridge', name: 'Bridge', w: 2, h: 1, decks: 1, color: '#5ef2ff', unique: true, buildable: false,
      cost: {}, work: 0, mass: 12, hp: 160, power: 2, gen: 6, thrust: 4, storage: 0,
      desc: 'Command, navigation and the ship\'s backup power cells. Pilots fly the ship from here.',
      props: [['console', 0, 0], ['console', 3, 0], ['console', 4, 0], ['console', 7, 0], ['holo', 3, 1, 2, 2], ['plant', 0, 3], ['plant', 7, 3]],
      slots: [{ kind: 'work', role: 'pilot', tx: 0, ty: 1, face: 1 }, { kind: 'work', role: 'pilot', tx: 7, ty: 1, face: 1 }],
    },
    {
      id: 'corridor', name: 'Corridor', w: 1, h: 1, decks: 1, color: '#9ab4ff', key: 'O', circulation: true,
      cost: { ore: 8 }, work: 5, mass: 1, hp: 60, power: 0,
      desc: 'Walkway that links the ship. Every room must open onto a corridor or lift, or extend a room of the same type.',
      props: [],
      slots: [],
    },
    {
      id: 'lift', name: 'Lift', w: 1, h: 1, decks: 1, color: '#c08aff', key: 'U', circulation: true,
      cost: { ore: 20 }, work: 12, mass: 2, hp: 70, power: 1,
      desc: 'Elevator between decks: stack lifts directly above each other to link them. On its own deck a lift works like a corridor.',
      props: [['liftTube', 1, 1, 2, 2, true], ['plant', 3, 3]],
      slots: [],
    },
    {
      id: 'quarters', name: 'Quarters', w: 1, h: 1, decks: 1, color: '#ffb35c', key: 'Q',
      cost: { ore: 30 }, work: 16, mass: 4, hp: 80, power: 1, beds: 2,
      desc: 'Two bunks. Free bunks attract recruits through the docking bay; crew without a bunk sleep on the floor and lose morale.',
      props: [['bed', 0, 0], ['bed', 0, 2], ['locker', 3, 0], ['desk', 3, 3]],
      slots: [{ kind: 'bed', tx: 1, ty: 0, at: [0, 0], face: -1 }, { kind: 'bed', tx: 1, ty: 2, at: [0, 2], face: -1 }],
    },
    {
      id: 'mess', name: 'Mess Hall', w: 2, h: 1, decks: 1, color: '#ffd86a', key: 'N',
      cost: { ore: 35 }, work: 24, mass: 6, hp: 100, power: 2,
      desc: 'Tables and a food dispenser. Crew eat and unwind here; eating elsewhere hurts morale.',
      props: [['dispenser', 3, 0, 2, 1], ['table', 2, 1, 2, 2], ['table', 4, 1, 2, 2], ['plant', 0, 0], ['plant', 7, 0]],
      slots: [
        { kind: 'seat', tx: 1, ty: 1, face: 1 }, { kind: 'seat', tx: 1, ty: 2, face: 1 },
        { kind: 'seat', tx: 6, ty: 1, face: -1 }, { kind: 'seat', tx: 6, ty: 2, face: -1 },
        { kind: 'seat', tx: 2, ty: 3, face: 1 }, { kind: 'seat', tx: 3, ty: 3, face: -1 },
        { kind: 'seat', tx: 4, ty: 3, face: 1 }, { kind: 'seat', tx: 5, ty: 3, face: -1 },
      ],
    },
    {
      id: 'hydro', name: 'Hydroponics', w: 2, h: 1, decks: 1, color: '#7cff6b', key: 'H',
      cost: { ore: 40 }, work: 24, mass: 7, hp: 100, power: 3,
      desc: 'Grow-lit racks that turn ice into food. Botanists multiply the yield.',
      props: [['rack', 0, 0], ['rack', 3, 0], ['rack', 4, 0], ['rack', 7, 0], ['planterBed', 2, 1, 4, 2], ['rack', 0, 3], ['rack', 7, 3]],
      slots: [{ kind: 'work', role: 'botanist', tx: 1, ty: 1, face: 1 }, { kind: 'work', role: 'botanist', tx: 6, ty: 2, face: -1 }],
    },
    {
      id: 'reactor', name: 'Reactor', w: 1, h: 1, decks: 2, color: '#ff8a3c', key: 'R',
      cost: { ore: 70 }, work: 30, mass: 10, hp: 120, power: 0, gen: 22,
      desc: 'Two-deck fusion column burning gas for power. An engineer on duty boosts output.',
      props: [['reactorCore', 1, 1, 2, 2], ['console', 3, 0]],
      slots: [{ kind: 'work', role: 'engineer', tx: 3, ty: 1, face: 1 }],
    },
    {
      id: 'engine', name: 'Engine', w: 1, h: 1, decks: 1, color: '#6fb5ff', key: 'E', lanes: ['back'], laneLen: 3,
      cost: { ore: 55 }, work: 22, mass: 6, hp: 100, power: 1, thrust: 10,
      desc: 'Plasma drive. More thrust means faster travel. Needs open space behind it.',
      props: [['engineCore', 1, 1, 2, 2], ['console', 3, 0]],
      slots: [{ kind: 'work', role: 'engineer', tx: 3, ty: 1, face: 1 }],
    },
    {
      id: 'cargo', name: 'Cargo Hold', w: 2, h: 1, decks: 1, color: '#e0a040', key: 'C',
      cost: { ore: 25 }, work: 18, mass: 5, hp: 100, power: 0, storage: 250,
      desc: 'Raises storage for every resource.',
      props: [['crates', 0, 0], ['crates', 3, 0], ['crates', 4, 0], ['crates', 7, 0], ['crates', 0, 3], ['crates', 3, 3], ['crates', 4, 3], ['crates', 7, 3]],
      slots: [],
    },
    {
      id: 'dock', name: 'Docking Bay', w: 2, h: 1, decks: 1, color: '#3fe0b0', key: 'D', lanes: ['front'], laneLen: 3,
      cost: { ore: 50 }, work: 26, mass: 8, hp: 110, power: 2, berth: 1,
      desc: 'Home berth for one freighter that hauls outpost stock home. Salvage shuttles launch from here, and new crew come aboard here.',
      props: [['pad', 3, 1, 4, 2, true], ['console', 0, 0], ['crates', 0, 3], ['tank', 2, 0]],
      slots: [],
    },
    {
      id: 'laser', name: 'Mining Laser', w: 1, h: 1, decks: 1, color: '#ffb347', key: 'B', lanes: ['up'],
      cost: { ore: 35 }, work: 8, mass: 5, hp: 90, power: 2,
      desc: 'Roof cutter. Fires on its own at rocks, ice and crystal within reach and pulls the chunks aboard; a gunner at the console cuts much faster. Needs open sky above.',
      props: [['laserBase', 1, 1, 2, 2], ['console', 0, 0]],
      slots: [{ kind: 'work', role: 'gunner', tx: 0, ty: 1, face: 1 }],
    },
    {
      id: 'scoop', name: 'Gas Scoop', w: 1, h: 1, decks: 1, color: '#ff9a4a', key: 'V', lanes: ['front', 'up'], laneLen: 3,
      cost: { ore: 40 }, work: 18, mass: 4, hp: 90, power: 1,
      desc: 'Intake that fills the tanks while the ship is inside a gas cloud, faster while it moves. Needs 3 empty cells in front of it or open sky above.',
      props: [['scoopIntake', 1, 1, 2, 2], ['tank', 0, 3]],
      slots: [],
    },
    {
      id: 'pod', name: 'Outpost Pod', w: 1, h: 1, decks: 1, color: '#7cff9b', key: 'P', lanes: ['up'],
      cost: { ore: 60 }, work: 26, mass: 7, hp: 90, power: 0,
      desc: 'An automated outpost packed for flight. Fly within reach of a lode and launch it from its panel: it lands, unfolds and mines on its own. A second pod on the same lode upgrades the outpost. Needs open sky above.',
      props: [['podPack', 1, 1, 2, 2], ['console', 0, 0]],
      slots: [],
    },
    {
      id: 'lab', name: 'Research Lab', w: 1, h: 1, decks: 1, color: '#b98cff', key: 'L',
      cost: { ore: 40, lumen: 5 }, work: 20, mass: 5, hp: 90, power: 3,
      desc: 'Scientists turn lumen into research.',
      props: [['specimen', 0, 0], ['rack', 3, 0], ['desk', 0, 3], ['specimen', 3, 3]],
      slots: [{ kind: 'work', role: 'scientist', tx: 1, ty: 3, face: -1 }],
    },
    {
      id: 'medbay', name: 'Medbay', w: 1, h: 1, decks: 1, color: '#ff5a7a', key: 'M',
      cost: { ore: 40 }, work: 20, mass: 5, hp: 90, power: 2,
      desc: 'Injured crew heal here, much faster with a medic on duty.',
      props: [['pod', 0, 0], ['cross', 3, 0], ['bed', 0, 3], ['bed', 3, 3]],
      slots: [
        { kind: 'work', role: 'medic', tx: 1, ty: 1, face: -1 },
        { kind: 'patient', tx: 1, ty: 3, at: [0, 3], face: -1 },
        { kind: 'patient', tx: 2, ty: 3, at: [3, 3], face: 1 },
      ],
    },
    {
      id: 'sensor', name: 'Sensor Array', w: 1, h: 1, decks: 1, color: '#8aa0ff', key: 'S', lanes: ['up'],
      cost: { ore: 35 }, work: 18, mass: 4, hp: 80, power: 2,
      desc: 'Extends scan range and gives earlier swarm warnings. Needs open sky above.',
      props: [['dishMount', 1, 1, 2, 2], ['console', 0, 0]],
      slots: [{ kind: 'work', role: 'scientist', tx: 0, ty: 1, face: 1 }],
    },
    {
      id: 'turret', name: 'Turret', w: 1, h: 1, decks: 1, color: '#ff5a5a', key: 'T', lanes: ['up'],
      cost: { ore: 45 }, work: 20, mass: 6, hp: 130, power: 1,
      desc: 'Roof-mounted pulse cannon. Fires on its own; a gunner at the console fires faster and truer. Needs open sky above.',
      props: [['turretBase', 1, 1, 2, 2], ['console', 0, 0]],
      slots: [{ kind: 'work', role: 'gunner', tx: 0, ty: 1, face: 1 }],
    },
    {
      id: 'garden', name: 'Arboretum', w: 2, h: 2, decks: 2, color: '#c8f060', key: 'G',
      cost: { ore: 70, ice: 30 }, work: 40, mass: 12, hp: 120, power: 2,
      desc: 'Two-deck garden. Raises morale for the whole crew and gives them a place to unwind.',
      props: [['tree', 1, 1, 2, 2], ['tree', 5, 1, 2, 2], ['tree', 1, 5, 2, 2], ['pond', 3, 3, 2, 2, true], ['tree', 5, 5, 2, 2], ['lamp', 0, 0], ['lamp', 7, 7], ['bench', 4, 6], ['bench', 6, 4]],
      slots: [
        { kind: 'work', role: 'botanist', tx: 3, ty: 2, face: -1 },
        { kind: 'seat', tx: 4, ty: 7, face: -1 },
        { kind: 'seat', tx: 7, ty: 4, face: -1 },
      ],
    },
  ];
  ROOM_TYPES.push(
    {
      id: 'foundry', name: 'Foundry', w: 1, h: 1, decks: 1, color: '#eeb482', key: 'A',
      cost: { ore: 45, gas: 5 }, work: 24, mass: 7, hp: 110, power: 4,
      desc: 'Refines 4 ore and 0.5 gas into one alloy. Engineers accelerate production. COMMAND sets reserves so construction and reactor fuel stay protected.',
      props: [['forge', 1, 1, 2, 2], ['console', 3, 0]],
      slots: [{ kind: 'work', role: 'engineer', tx: 3, ty: 1, face: -1 }],
    },
    {
      id: 'shield', name: 'Shield Emitter', w: 1, h: 1, decks: 1, color: '#7fdcff', key: 'Y',
      cost: { ore: 50, alloy: 8 }, work: 28, mass: 6, hp: 100, power: 4,
      desc: 'Stores 60 shield charge to absorb moth attacks. Recharges after 5 seconds without a shield hit, using a little lumen. Research Repulsor Harmonics to scatter a swarm.',
      props: [['shieldCore', 1, 1, 2, 2], ['console', 0, 0]],
      slots: [{ kind: 'work', role: 'engineer', tx: 0, ty: 1, face: 1 }],
    }
  );
  const TYPE = Object.fromEntries(ROOM_TYPES.map((t) => [t.id, t]));
  for (const t of ROOM_TYPES) {
    t.decks = t.decks || 1;
    t.slots = t.slots || [];
    t.props = t.props || [];
    t.beds = t.beds || 0;
    t.storage = t.storage || 0;
    t.gen = t.gen || 0;
    t.thrust = t.thrust || 0;
    t.berth = t.berth || 0;
    t.circulation = !!t.circulation;
    if (t.buildable === undefined) t.buildable = true;
    // Walk-blocking tiles from non-flat props, as a Set of tx * 64 + ty.
    t.blocked = new Set();
    for (const [, tx, ty, tw = 1, th = 1, flat] of t.props) {
      if (flat) continue;
      for (let i = 0; i < tw; i++) for (let j = 0; j < th; j++) t.blocked.add((tx + i) * 64 + ty + j);
    }
  }

  /* Checks the layout rule for every room type; returns a list of problems (logged at load). */
  function validateLayouts() {
    const problems = [];
    for (const t of ROOM_TYPES) {
      const W = t.w * SUB;
      const H = t.h * SUB;
      const free = (tx, ty) => tx >= 0 && ty >= 0 && tx < W && ty < H && !t.blocked.has(tx * 64 + ty);
      let start = null;
      let total = 0;
      for (let tx = 0; tx < W; tx++) {
        for (let ty = 0; ty < H; ty++) {
          if (!free(tx, ty)) continue;
          total++;
          if (!start) start = [tx, ty];
        }
      }
      const seen = new Set();
      if (start) {
        const stack = [start];
        seen.add(start[0] * 64 + start[1]);
        while (stack.length) {
          const [x, y] = stack.pop();
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = x + dx;
            const ny = y + dy;
            if (!free(nx, ny) || seen.has(nx * 64 + ny)) continue;
            seen.add(nx * 64 + ny);
            stack.push([nx, ny]);
          }
        }
      }
      if (seen.size !== total) problems.push(`${t.id}: ${total - seen.size} walkable tiles are cut off`);
      for (const s of t.slots) if (!seen.has(s.tx * 64 + s.ty)) problems.push(`${t.id}: slot at ${s.tx},${s.ty} is unreachable`);
      const door = (a, b) => seen.has(a[0] * 64 + a[1]) || seen.has(b[0] * 64 + b[1]);
      for (let i = 0; i < t.w; i++) {
        if (!door([i * SUB + 1, 0], [i * SUB + 2, 0])) problems.push(`${t.id}: back doorway of cell ${i} is blocked`);
        if (!door([i * SUB + 1, H - 1], [i * SUB + 2, H - 1])) problems.push(`${t.id}: front doorway of cell ${i} is blocked`);
      }
      for (let j = 0; j < t.h; j++) {
        if (!door([0, j * SUB + 1], [0, j * SUB + 2])) problems.push(`${t.id}: left doorway of cell ${j} is blocked`);
        if (!door([W - 1, j * SUB + 1], [W - 1, j * SUB + 2])) problems.push(`${t.id}: right doorway of cell ${j} is blocked`);
      }
    }
    return problems;
  }
  const layoutProblems = validateLayouts();
  if (layoutProblems.length && SS.log) SS.log.child('defs').error('room-layout-invalid', { problems: layoutProblems });

  /* ---------- technologies ---------- */

  const TECHS = [
    { id: 'scanners', name: 'Deep Scanners', cost: 24, desc: 'Sensor range +50%, swarm warnings 8 s earlier.' },
    { id: 'spectra', name: 'Grow Spectra', cost: 20, desc: 'Hydroponics yield +35%.' },
    { id: 'lenses', name: 'Focusing Lenses', cost: 24, desc: 'Mining lasers cut 40% faster and reach 3 cells farther.' },
    { id: 'tethers', name: 'Cargo Tethers', cost: 24, desc: 'Freighters carry 50% more and fly 20% faster.' },
    { id: 'targeting', name: 'Targeting Cores', cost: 28, desc: 'Unmanned turrets fire faster and more accurately.' },
    { id: 'hull', name: 'Reinforced Hull', cost: 36, desc: 'Room hull points +50%.' },
    { id: 'drills', name: 'Deep Drills', cost: 28, desc: 'Outposts mine 40% more.' },
    { id: 'capacitors', name: 'Ion Capacitors', cost: 24, desc: 'Ion storms charge the ship (+12 power) and no longer throw off turrets.' },
    { id: 'precision', name: 'Precision Engineering', cost: 40, requires: ['lenses'], desc: 'Unlocks Mk III room refits, raising equipment output to +50%.' },
    { id: 'repulsor', name: 'Repulsor Harmonics', cost: 36, requires: ['hull'], desc: 'Shield emitters can discharge a pulse: scatter and stun moths for 5 s. Costs 20 shield, 5 gas and 2 lumen; 45 s cooldown.' },
    { id: 'radshield', name: 'Radiation Shielding', cost: 70, requires: ['scanners', 'hull'], desc: 'Protects the hull from the Crimson Reach. Also resolve three field discoveries and calibrate the passage in COMMAND.' },
  ];
  const TECH = Object.fromEntries(TECHS.map((t) => [t.id, t]));

  /* ---------- creatures ---------- */

  const CREATURES = {
    // appetite: hull points a creature chews before it is sated and drifts away.
    moth: { name: 'Glimmer Moth', hp: 14, speed: 3.0, dps: 2.0, appetite: 30, cost: 1, size: 1, color: '#9ff6ff' },
    lantern: { name: 'Lantern Moth', hp: 70, speed: 1.5, dps: 5, appetite: 140, cost: 6, size: 2, color: '#ffe08a' },
  };

  /* ---------- region: the Azure Rim ---------- */

  /*
   * World units are ship cells: the ship's grid and the region share one scale, so the region is
   * one continuous space the ship flies through.
   * Fields are named places with a radius; their bodies (rocks, scrap, ice, crystal, comets) are
   * generated from the voyage seed by SS.World. bodies: { kind, count, rMin, rMax }.
   * lodes: outpost anchors at offsets from the field center; rate is the per-second yield of a
   * level 1 outpost. wreck: a salvageable derelict at the field center (crew come home as
   * survivors). backdrop: distant scenery weights of the ship-view sky near this field.
   * gas: clouds a Gas Scoop can skim (s = peak density). currents: fast gas streams between field
   * centers that speed travel along them.
   */
  const REGION = {
    id: 'azure',
    name: 'The Azure Rim',
    size: [760, 470],
    palette: { deep: [0.025, 0.05, 0.16], mid: [0.12, 0.38, 0.78], hi: [0.72, 0.9, 1.0], accent: [0.42, 1.0, 0.86] },
    stars: [[150, 210, 1.0], [470, 120, 0.8], [600, 400, 0.7]],
    storm: { cx: 430, cy: 250, rx: 170, ry: 105, period: 900, r: 62, phase: 0.62 },
    fields: [
      {
        id: 'anchorage', name: 'Drift Anchorage', kind: 'debris', x: 110, y: 250, r: 40, start: true,
        desc: 'A slow-turning field of hull plates and old mining scrap. Quiet, and close to home.',
        bodies: { kind: 'scrap', count: 100, rMin: 0.3, rMax: 1.1 },
        lodes: [{ res: 'ore', rate: 0.15, at: [15, -11] }],
        backdrop: { asteroids: 0.45, comets: 0, swirl: 0, motes: 0.1, dark: 0, star: 1.0 },
      },
      {
        id: 'kessler', name: 'Kessler Shoal', kind: 'asteroids', x: 235, y: 132, r: 55,
        desc: 'Dense metallic asteroids lit silver by the nearby blue giant.',
        bodies: { kind: 'rock', count: 190, rMin: 0.35, rMax: 2.2 },
        lodes: [{ res: 'ore', rate: 0.3, at: [-12, 9] }, { res: 'ore', rate: 0.22, at: [21, -18] }],
        backdrop: { asteroids: 1.0, comets: 0, swirl: 0, motes: 0, dark: 0, star: 0.9 },
      },
      {
        id: 'rime', name: 'Rime Comets', kind: 'comets', x: 212, y: 380, r: 48,
        desc: 'A swarm of dirty-ice comets trailing pale tails away from the light.',
        bodies: { kind: 'ice', count: 100, rMin: 0.3, rMax: 1.3, comets: 5 },
        lodes: [{ res: 'ice', rate: 0.12, at: [9, -7] }],
        backdrop: { asteroids: 0.25, comets: 1.0, swirl: 0, motes: 0.1, dark: 0, star: 0.8 },
      },
      {
        id: 'eddy', name: 'Cobalt Eddy', kind: 'gas', x: 362, y: 268, r: 70,
        desc: 'A slow whirlpool of cold volatiles. Scoops fill fast here.',
        bodies: { kind: 'rock', count: 22, rMin: 0.3, rMax: 0.8 },
        lodes: [{ res: 'gas', rate: 0.11, at: [-11, 13] }],
        backdrop: { asteroids: 0.1, comets: 0, swirl: 1.0, motes: 0.2, dark: 0, star: 0.7 },
      },
      {
        id: 'halcyon', name: 'Wreck of the Halcyon', kind: 'wreck', x: 398, y: 92, r: 24,
        desc: 'A survey ship that went silent two years ago. Its beacon still pulses: two cryo pods report signs of life.',
        bodies: { kind: 'scrap', count: 45, rMin: 0.3, rMax: 1.2 },
        wreck: { name: 'Halcyon', kind: 'wreck', r: 4, salvage: { ore: 140, gas: 40, crew: [{ role: 'medic' }, { role: 'gunner' }], origin: 'Revived from a cryo pod on the Wreck of the Halcyon' } },
        backdrop: { asteroids: 0.35, comets: 0, swirl: 0.2, motes: 0, dark: 0.15, star: 0.7 },
      },
      {
        id: 'shimmer', name: 'Shimmer Reef', kind: 'lumen', x: 330, y: 422, r: 42,
        desc: 'Thin reefs of lumen crystal. A poor yield, but no moths nest here.',
        bodies: { kind: 'crystal', count: 70, rMin: 0.3, rMax: 0.9 },
        lodes: [{ res: 'lumen', rate: 0.035, at: [7, 8] }],
        backdrop: { asteroids: 0.15, comets: 0.3, swirl: 0, motes: 0.7, dark: 0, star: 0.75 },
      },
      {
        id: 'hush', name: 'The Hush', kind: 'globule', x: 522, y: 372, r: 70, hide: 0.4,
        desc: 'A dark dust globule that swallows light. Inside, the ship is nearly invisible. A lone escape pod drifts at its heart.',
        bodies: { kind: 'rock', count: 30, rMin: 0.4, rMax: 1.6 },
        wreck: { name: 'escape pod', kind: 'capsule', r: 1, salvage: { ore: 30, crew: [{ role: 'scientist' }], origin: 'Rescued from an escape pod drifting in the Hush' } },
        backdrop: { asteroids: 0.2, comets: 0, swirl: 0.3, motes: 0.15, dark: 0.85, star: 0.25 },
      },
      {
        id: 'veil', name: 'Glimmer Veil', kind: 'lumen', x: 562, y: 168, r: 48, nest: 1.8,
        desc: 'Rich lumen crystal, and the nest the moths come from. Expect company.',
        bodies: { kind: 'crystal', count: 110, rMin: 0.3, rMax: 1.1 },
        lodes: [{ res: 'lumen', rate: 0.065, at: [-8, 11] }],
        backdrop: { asteroids: 0.1, comets: 0, swirl: 0.15, motes: 1.0, dark: 0, star: 0.6, nest: 1 },
      },
      {
        id: 'threshold', name: 'Crimson Threshold', kind: 'gate', x: 702, y: 258, r: 40, gate: true,
        desc: 'Where the blue gives way to the radiation-red glow of the Crimson Reach. Unshielded hulls do not survive the crossing.',
        backdrop: { asteroids: 0.05, comets: 0, swirl: 0.2, motes: 0.1, dark: 0, star: 0.5, gate: 1 },
      },
    ],
    gas: [
      { x: 362, y: 268, r: 70, s: 1.0, swirl: 1 },
      { x: 262, y: 296, r: 20, s: 0.65 },
      { x: 468, y: 214, r: 24, s: 0.7 },
      { x: 640, y: 338, r: 18, s: 0.6 },
      { x: 160, y: 168, r: 18, s: 0.55 },
      { x: 300, y: 190, r: 14, s: 0.5 },
    ],
    currents: [['anchorage', 'eddy'], ['eddy', 'veil'], ['kessler', 'halcyon'], ['rime', 'shimmer']],
    currentWidth: 14,
  };
  const FIELD = Object.fromEntries(REGION.fields.map((f) => [f.id, f]));
  const FIELD_KIND = { debris: 'Debris field', asteroids: 'Asteroid shoal', comets: 'Comet swarm', gas: 'Gas eddy', wreck: 'Derelict', lumen: 'Lumen reef', globule: 'Dark globule', gate: 'Region gate' };

  /* ---------- starting ship ---------- */

  const STARTER = {
    // A short corridor spine aft of the bridge. Order matters: every room must link to one placed before it.
    rooms: [
      ['bridge', 2, 0],
      ['corridor', 1, 0],
      ['corridor', 0, 0],
      ['corridor', -1, 0],
      ['engine', -2, 0],
      ['reactor', -1, 1],
      ['hydro', 0, 1],
      ['quarters', -1, -1],
      ['quarters', 0, -1],
    ],
    crew: ['pilot', 'engineer', 'engineer', 'botanist'],
    stock: { ore: 280, ice: 60, gas: 140, lumen: 20, food: 45 },
  };

  /* ---------- balance ---------- */

  const BAL = {
    baseStorage: 300,
    // Crew needs (fraction per second) and actions.
    foodDecay: 1 / 240,
    restDecay: 1 / 420,
    sleepRate: 1 / 40,
    eatTime: 4,
    hungerAt: 0.3,
    tiredAt: 0.22,
    walkSpeed: 1.2,
    alertWalkSpeed: 2.0,
    injuredWalkSpeed: 0.55,
    starveDamage: 0.4,
    breachDamage: 4,
    bleedTime: 60,
    rescueTime: 4,
    healRate: 0.6,
    medicHealBonus: 2.2,
    healAt: 45,
    // Work.
    buildRate: 1,
    repairRate: 6,
    repairOrePerHp: 0.08,
    xpPerLevel: 70,
    // Production.
    hydroRate: 0.024,
    hydroIcePerFood: 0.5,
    labRate: 0.16,
    lumenPerRp: 0.1,
    reactorGas: 0.035,
    stormPower: 12,
    // Helm (world units = cells, seconds). Gas burns per cell flown: fuelPerCell x mass x throttle fuel.
    shipBaseSpeed: 6,
    accelTime: 3,
    fuelPerCell: 0.0025,
    currentBoost: 2.2,
    currentFuel: 0.55,
    unstaffedBridge: 0.6,
    arriveDist: 0.6,
    throttle: {
      slow: { name: 'Slow', speed: 0.55, fuel: 0.6, sig: 0.5 },
      cruise: { name: 'Cruise', speed: 1, fuel: 1, sig: 1 },
      burn: { name: 'Burn', speed: 1.45, fuel: 1.9, sig: 2 },
    },
    // Heading turn rate of the ship (radians per second); the world turns around the ship on screen.
    turnRate: 0.9,
    sensorRange: 190,
    sensorPerArray: 80,
    // Mining lasers and scoops. Laser rate is resource units per second from the target body.
    laserRange: 10,
    laserRate: 1.0,
    prospectRange: 30,
    laserManned: 1.3,
    lensesRate: 1.4,
    lensesRange: 3,
    laserSig: 1.5,
    laserRetarget: 0.25,
    regrowTime: 900,
    regrowDistance: 70,
    scoopRate: 0.5,
    scoopMotion: 0.8,
    // Engines leave this much gas in the tanks for the reactors and fall back to bridge thrusters.
    gasReserve: 20,
    // Outposts and logistics.
    podRange: 60,
    podSpeed: 12,
    podLift: 1.6,
    deployTime: 6,
    outpostCap: 150,
    outpostLevels: [0, 1, 1.8, 2.5],
    maxOutpostLevel: 3,
    drillsYield: 1.4,
    freighterSpeed: 14,
    freighterCap: 40,
    freighterLoadTime: 3,
    freighterLaunch: 2.6,
    freighterApproach: 3,
    laneMouth: 9,
    salvageTime: 20,
    salvageRange: 25,
    salvageAbort: 45,
    shuttleSpeed: 12,
    // Recruitment (seconds) and passenger shuttles.
    recruitFirst: 45,
    recruitBase: 75,
    recruitPerCrew: 15,
    recruitMorale: 0.4,
    maxCrew: 24,
    shuttleApproach: 6,
    shuttleDocked: 4,
    shuttleDepart: 5,
    // Threat and combat (cells, seconds).
    graceTime: 300,
    threatPerSig: 1 / 50,
    waveThreshold: 100,
    warnBase: 14,
    warnPerSensor: 10,
    turretRange: 6.5,
    turretDamage: 5,
    turretManned: { interval: 0.55, hit: 0.82 },
    turretAuto: { interval: 1.4, hit: 0.55 },
    turretTargeting: { interval: 0.8, hit: 0.7 },
    turretFirePower: 4,
    boltSpeed: 18,
    breachRecover: 0.3,
    waveTimeout: 100,
  };

  SS.Defs = {
    SUB,
    MAX_DECK,
    DECK_Z,
    WALL_Z,
    SLAB_Z,
    LIMIT,
    RES,
    RES_INFO,
    SKILLS,
    SKILL_NAME,
    ROLES,
    ROLE,
    TRAITS,
    TRAIT,
    FIRST_NAMES,
    LAST_NAMES,
    BIO_ORIGINS,
    BIO_QUIRKS,
    ROOM_TYPES,
    TYPE,
    TECHS,
    TECH,
    CREATURES,
    REGION,
    FIELD,
    FIELD_KIND,
    STARTER,
    BAL,
    validateLayouts,
  };
})();
