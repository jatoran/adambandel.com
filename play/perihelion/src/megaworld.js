// One deck metre is represented by 16 world pixels, with a large exterior flight region.
export const TILE = 16,
  COLS = 768,
  ROWS = 560;
export const WIDTH = COLS * TILE,
  HEIGHT = ROWS * TILE;
const sector = (id, name, x, y, w, h, kind, color, description) => ({
  id,
  name,
  x: x * TILE,
  y: y * TILE,
  w: w * TILE,
  h: h * TILE,
  kind,
  color,
  description,
});
export const SECTORS = [
  sector(
    'heart',
    'Meridian Junction',
    252,
    228,
    64,
    64,
    'concourse',
    '#71d9ce',
    'The crossing of the long avenues. Every district is connected.'
  ),
  sector(
    'harbor',
    'Leviathan Anchorage',
    372,
    220,
    112,
    56,
    'port',
    '#e6b06b',
    'Deep-space freight. Tugs, articulated docking arms and container cranes.'
  ),
  sector(
    'foundry',
    'Vulcan Fabrication',
    326,
    124,
    80,
    64,
    'factory',
    '#ee9666',
    'Recovered metal becomes the components that keep the station growing.'
  ),
  sector(
    'shipyard',
    'Atlas Shipyards',
    422,
    98,
    92,
    78,
    'yard',
    '#edc887',
    'Two capital dry docks. Hull stripping, engine replacement and flight trials.'
  ),
  sector(
    'salvage',
    'The Breakers',
    396,
    342,
    106,
    72,
    'salvage',
    '#d4b672',
    'Wrecks arrive intact. Inspection, containment, dismantling and recovery.'
  ),
  sector(
    'freight',
    'The Undertow',
    330,
    284,
    70,
    52,
    'warehouse',
    '#d4b672',
    'Physical freight moves through conveyors, rail junctions and busy stores.'
  ),
  sector(
    'reactor',
    'Helios Reactor Hall',
    230,
    110,
    66,
    58,
    'reactor',
    '#96bfef',
    'Three fusion cores, reserve batteries and a demand-responsive power grid.'
  ),
  sector(
    'coolant',
    'The Cold End',
    158,
    134,
    60,
    48,
    'coolant',
    '#81cee4',
    'Heat exchangers feed the enormous exterior radiator wings.'
  ),
  sector(
    'hydro',
    'Hanging Gardens',
    146,
    304,
    74,
    74,
    'garden',
    '#98c68f',
    'Food, clean air and a little sunlight at the end of a long shift.'
  ),
  sector(
    'warrens',
    'The Warrens',
    136,
    214,
    96,
    66,
    'habitat',
    '#b99bca',
    'Apartments, narrow service passages and warm windows above the docks.'
  ),
  sector(
    'market',
    'Saffron Arcade',
    224,
    302,
    64,
    54,
    'market',
    '#dbaf89',
    'Night kitchens and supply stalls along the southern pedestrian avenue.'
  ),
  sector(
    'waste',
    'Reclamation Works',
    250,
    368,
    64,
    40,
    'waste',
    '#a7c890',
    'Waste is separated, filtered and returned to the fabrication cycle.'
  ),
  sector(
    'science',
    'Faraday Laboratories',
    134,
    94,
    54,
    38,
    'science',
    '#9aacdf',
    'Survey instruments and a sealed annex for unusual salvage.'
  ),
  sector(
    'medical',
    'Wayfarer Infirmary',
    206,
    178,
    45,
    40,
    'medical',
    '#9cdbca',
    'A quiet corner beside the noisy main arteries.'
  ),
  sector(
    'overlook',
    'Pelago Glasshouse',
    82,
    254,
    46,
    64,
    'observatory',
    '#7eb5db',
    'The ocean world fills the windows. Shuttles cross the blue limb.'
  ),
  sector(
    'airlock',
    'West Hull Access',
    78,
    182,
    42,
    42,
    'airlock',
    '#c9dce1',
    'Suit lockers and a tender pad. Cycle the airlock to walk the hull.'
  ),
  sector(
    'control',
    'Traffic & Dispatch',
    300,
    194,
    58,
    28,
    'control',
    '#8ed6d2',
    'Every manifest, repair order and approach clearance passes through here.'
  ),
  sector(
    'hangar',
    'Kepler Flight Deck',
    320,
    374,
    64,
    54,
    'hangar',
    '#8faed0',
    'Mining sorties, patrols and the maintenance skiffs.'
  ),
  sector(
    'expansion',
    'Dawn Extension',
    512,
    364,
    52,
    46,
    'expansion',
    '#e5bd7c',
    'New pressure hulls are being connected to the living station.'
  ),
];
export const sectorById = (id) => SECTORS.find((s) => s.id === id);
export const center = (id) => {
  const s = sectorById(id);
  return { x: s.x + s.w / 2, y: s.y + s.h / 2 };
};
export const DOCKS = [0, 1, 2].map((i) => ({
  id: `dock-${i}`,
  name: ['AURORA', 'TITAN', 'NOMAD'][i],
  x: 8032,
  y: 3300 + i * 500,
  w: 560,
  h: 220,
  entry: { x: 7608, y: 3304 + i * 496 },
}));
export const DRYDOCKS = [0, 1].map((i) => ({
  id: `yard-${i}`,
  name: `ATLAS ${i + 1}`,
  x: 8512,
  y: 1800 + i * 920,
  w: 760,
  h: 480,
  entry: { x: 7976, y: 1880 + i * 560 },
}));
export const SALVAGE_BERTH = { x: 8384, y: 5960, entry: { x: 7816, y: 6024 } };
export const EXPANSIONS = [0, 1, 2, 3].map((i) =>
  sector(
    `module-${i}`,
    ['Dawn Habitat', 'Dawn Greenhouse', 'Dawn Workshop', 'Dawn Observatory'][i],
    574 + (i % 2) * 56,
    352 + Math.floor(i / 2) * 52,
    48,
    42,
    ['habitat', 'garden', 'factory', 'observatory'][i],
    ['#bfa6d5', '#95c9a0', '#e8ab76', '#8ab9de'][i],
    'A commissioned module, built from the station’s own recovered materials.'
  )
);
export const AIRLOCKS = [
  { id: 'west', name: 'West hull airlock', x: 1320, y: 3256 },
  { id: 'east', name: 'Breakers hull airlock', x: 7960, y: 6504 },
  { id: 'flight', name: 'Kepler tender pad', x: 5928, y: 6712 },
];
export const STOPS = ['heart', 'harbor', 'shipyard', 'reactor', 'airlock', 'hydro', 'salvage', 'hangar'].map(
  (id) => ({ id, name: sectorById(id).name, ...center(id) })
);

class Heap {
  constructor() {
    this.a = [];
  }
  push(id, score) {
    const v = { id, score },
      a = this.a;
    let i = a.length;
    a.push(v);
    while (i) {
      const p = (i - 1) >> 1;
      if (a[p].score <= score) break;
      a[i] = a[p];
      i = p;
    }
    a[i] = v;
  }
  pop() {
    const a = this.a,
      first = a[0],
      last = a.pop();
    if (a.length) {
      let i = 0;
      while (i * 2 + 1 < a.length) {
        let j = i * 2 + 1;
        if (j + 1 < a.length && a[j + 1].score < a[j].score) j++;
        if (a[j].score >= last.score) break;
        a[i] = a[j];
        i = j;
      }
      a[i] = last;
    }
    return first.id;
  }
}
export class Megaworld {
  constructor() {
    this.floor = new Uint8Array(COLS * ROWS);
    this.walkable = new Uint8Array(COLS * ROWS);
    this.acoustic = new Uint8Array(COLS * ROWS);
    this.zones = new Uint8Array(COLS * ROWS);
    this.rooms = [...SECTORS];
    this.props = [];
    this.revision = 0;
    this.activeModules = [];
    this.bulkheads = new Map();
    this.generation = 0;
    this.seen = new Uint32Array(COLS * ROWS);
    this.cost = new Float32Array(COLS * ROWS);
    this.came = new Int32Array(COLS * ROWS);
    // Two concentric circulation routes and crossing avenues keep the city permeable.
    for (const [a, b, width] of [
      [[112, 256], [480, 256], 8],
      [[284, 96], [284, 408], 8],
      [[180, 160], [456, 160], 5],
      [[180, 380], [456, 380], 5],
      [[180, 120], [180, 380], 5],
      [[444, 140], [444, 380], 5],
      [[104, 202], [284, 202], 5],
      [[284, 312], [456, 312], 5],
      [[456, 388], [542, 388], 6],
    ])
      this.corridor({ x: a[0] * 16 + 8, y: a[1] * 16 + 8 }, { x: b[0] * 16 + 8, y: b[1] * 16 + 8 }, width);
    for (const s of this.rooms) this.addRoom(s);
    for (const s of this.rooms) {
      const c = { x: s.x + s.w / 2, y: s.y + s.h / 2 };
      this.corridor(c, { x: c.x, y: 4104 }, 5);
    }
    for (const d of DOCKS) {
      this.corridor(d.entry, { x: d.x + 16, y: d.entry.y }, 4);
      this.corridor(center('harbor'), d.entry, 4);
    }
    for (const d of DRYDOCKS) this.corridor(d.entry, { x: d.x + 50, y: d.entry.y }, 4);
    this.corridor(SALVAGE_BERTH.entry, { x: SALVAGE_BERTH.x + 8, y: SALVAGE_BERTH.entry.y }, 4);
    for (const a of AIRLOCKS)
      this.corridor(a, center(a.id === 'west' ? 'airlock' : a.id === 'east' ? 'salvage' : 'hangar'), 4);
    for (const s of this.rooms) this.furnish(s);
    // Clear all interchanges after furniture placement. Vehicle transfer nodes are never obstructed.
    for (const s of this.rooms) {
      const p = center(s.id);
      this.clear(p.x - 40, p.y - 40, 80, 80);
    }
    for (const a of AIRLOCKS) this.clear(a.x - 24, a.y - 24, 48, 48);
    this.revision++;
  }
  fill(x, y, w, h, zone = 0) {
    for (let yy = Math.floor(y / 16); yy < Math.ceil((y + h) / 16); yy++)
      for (let xx = Math.floor(x / 16); xx < Math.ceil((x + w) / 16); xx++) {
        if (xx < 0 || yy < 0 || xx >= COLS || yy >= ROWS) continue;
        const i = yy * COLS + xx;
        this.floor[i] = this.walkable[i] = this.acoustic[i] = 1;
        if (zone) this.zones[i] = zone;
      }
  }
  clear(x, y, w, h) {
    for (let yy = Math.floor(y / 16); yy < Math.ceil((y + h) / 16); yy++)
      for (let xx = Math.floor(x / 16); xx < Math.ceil((x + w) / 16); xx++) {
        const i = yy * COLS + xx;
        if (this.floor[i]) this.walkable[i] = 1;
      }
  }
  corridor(a, b, width = 4) {
    const r = width * 8;
    this.fill(Math.min(a.x, b.x) - r, a.y - r, Math.abs(b.x - a.x) + r * 2, r * 2);
    this.fill(b.x - r, Math.min(a.y, b.y) - r, r * 2, Math.abs(b.y - a.y) + r * 2);
  }
  addRoom(s) {
    this.fill(s.x, s.y, s.w, s.h, this.rooms.indexOf(s) + 1);
    const cut = 5;
    for (let y = 0; y < cut; y++)
      for (let x = 0; x < cut - y; x++)
        for (const [xx, yy] of [
          [s.x / 16 + x, s.y / 16 + y],
          [(s.x + s.w) / 16 - 1 - x, s.y / 16 + y],
          [s.x / 16 + x, (s.y + s.h) / 16 - 1 - y],
          [(s.x + s.w) / 16 - 1 - x, (s.y + s.h) / 16 - 1 - y],
        ]) {
          const i = yy * COLS + xx;
          this.floor[i] = this.walkable[i] = this.acoustic[i] = 0;
        }
  }
  prop(s, type, x, y, w, h, extra = {}) {
    const d = { id: `prop-${this.props.length}`, sector: s.id, type, x: s.x + x, y: s.y + y, w, h, ...extra };
    this.props.push(d);
    const bounds =
      type === 'cabin'
        ? [
            [6, 4, 32, 48],
            [62, 6, 40, 19],
            [73, 67, 31, 18],
            [30, 62, 22, 22],
          ]
        : [[0, 0, w, h]];
    for (const [ox, oy, ww, hh] of bounds)
      for (let yy = Math.floor((d.y + oy) / 16); yy < Math.ceil((d.y + oy + hh) / 16); yy++)
        for (let xx = Math.floor((d.x + ox) / 16); xx < Math.ceil((d.x + ox + ww) / 16); xx++) {
          this.walkable[yy * COLS + xx] = 0;
          if (type === 'partition') this.acoustic[yy * COLS + xx] = 0;
        }
    return d;
  }
  closeBulkhead(id, x, y, w, h) {
    if (this.bulkheads.has(id)) return;
    const cells = [];
    for (let yy = Math.floor(y / 16); yy < Math.ceil((y + h) / 16); yy++)
      for (let xx = Math.floor(x / 16); xx < Math.ceil((x + w) / 16); xx++) {
        const index = yy * COLS + xx;
        cells.push({ index, walk: this.walkable[index], hear: this.acoustic[index] });
        this.walkable[index] = this.acoustic[index] = 0;
      }
    this.bulkheads.set(id, { id, x, y, w, h, cells });
    this.revision++;
  }
  openBulkhead(id) {
    const gate = this.bulkheads.get(id);
    if (!gate) return;
    for (const cell of gate.cells) {
      this.walkable[cell.index] = cell.walk;
      this.acoustic[cell.index] = cell.hear;
    }
    this.bulkheads.delete(id);
    this.revision++;
  }
  furnish(s) {
    const cx = s.w / 2,
      cy = s.h / 2;
    // Clear horizontal and vertical circulation axes are shared by pedestrians and cargo.
    for (let y = 64; y < s.h - 96; y += 160)
      for (let x = 64; x < s.w - 96; x += 176) {
        if (Math.abs(x + 40 - cx) < 88 || Math.abs(y + 40 - cy) < 72) continue;
        if (
          DOCKS.some(
            (d) => Math.abs(d.entry.x - (s.x + x + 40)) < 90 && Math.abs(d.entry.y - (s.y + y + 32)) < 70
          )
        )
          continue;
        const n = (x / 16 + y / 16) % 7;
        const types = {
          habitat: 'cabin',
          garden: 'growbed',
          market: 'stall',
          medical: 'medpod',
          reactor: 'capacitor',
          coolant: 'pump',
          factory: 'fabricator',
          warehouse: 'rack',
          port: 'rack',
          yard: 'workbench',
          salvage: 'scrap',
          waste: 'tank',
          science: 'lab',
          airlock: 'suit',
          control: 'console',
          hangar: 'workbench',
          concourse: n < 3 ? 'tree' : 'bench',
          observatory: n < 3 ? 'tree' : 'bench',
          expansion: 'scaffold',
        };
        this.prop(
          s,
          types[s.kind] || 'console',
          x,
          y,
          s.kind === 'habitat' ? 112 : 80,
          s.kind === 'habitat' ? 112 : 64,
          { variant: n }
        );
        if (s.kind === 'habitat') {
          // Real apartment partitions with a 32-pixel doorway and internal furnishings.
          this.prop(s, 'partition', x - 16, y - 16, 144, 8);
          this.prop(s, 'partition', x - 16, y - 16, 8, 128);
          this.prop(s, 'partition', x - 16, y + 112, 40, 8);
          this.prop(s, 'partition', x + 64, y + 112, 64, 8);
        }
      }
    if (s.kind === 'reactor')
      for (let i = 0; i < 3; i++) this.prop(s, 'core', 96 + i * 288, 96, 128, 144, { core: i });
    if (s.kind === 'garden') this.prop(s, 'pond', cx - 144, cy + 104, 288, 112);
    if (s.kind === 'concourse')
      for (const [x, y] of [
        [cx - 200, cy - 192],
        [cx + 104, cy - 192],
        [cx - 200, cy + 96],
        [cx + 104, cy + 96],
      ])
        this.prop(s, 'tree', x, y, 96, 96, { variant: 3 });
    if (s.kind === 'coolant')
      for (let i = 0; i < 3; i++) this.prop(s, 'exchanger', 72 + i * 256, 80, 160, 120);
  }
  commission(index) {
    if (this.activeModules.includes(index)) return false;
    const s = (this.expansions || EXPANSIONS)[index];
    if (!s) return false;
    this.rooms.push(s);
    this.addRoom(s);
    this.corridor({ x: 8672, y: 6208 }, { x: s.x + 32, y: s.y + s.h / 2 }, 5);
    this.furnish(s);
    this.activeModules.push(index);
    this.revision++;
    return true;
  }
  index(x, y) {
    return Math.floor(y / 16) * COLS + Math.floor(x / 16);
  }
  hasFloor(x, y) {
    return x >= 0 && y >= 0 && x < COLS && y < ROWS && !!this.floor[y * COLS + x];
  }
  canWalk(x, y, radius = 4) {
    for (const [dx, dy] of [
      [-radius, -radius],
      [radius, -radius],
      [-radius, radius],
      [radius, radius],
    ]) {
      const xx = Math.floor((x + dx) / 16),
        yy = Math.floor((y + dy) / 16);
      if (xx < 0 || yy < 0 || xx >= COLS || yy >= ROWS || !this.walkable[yy * COLS + xx]) return false;
    }
    return true;
  }
  roomAt(x, y) {
    return (
      this.rooms[this.zones[this.index(x, y)] - 1] || {
        id: 'avenue',
        name: this.hasFloor(Math.floor(x / 16), Math.floor(y / 16)) ? 'Service avenues' : 'Exterior hull',
        description: 'Long transit galleries connect the station districts.',
        color: '#76a2b7',
      }
    );
  }
  nearest(x, y, r = 24) {
    const tx = Math.floor(x / 16),
      ty = Math.floor(y / 16);
    for (let radius = 0; radius <= r; radius++)
      for (let dy = -radius; dy <= radius; dy++)
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.abs(dx) !== radius && Math.abs(dy) !== radius) continue;
          const xx = (tx + dx) * 16 + 8,
            yy = (ty + dy) * 16 + 8;
          if (this.canWalk(xx, yy)) return { x: xx, y: yy };
        }
    return null;
  }
  path(from, to) {
    const a = this.nearest(from.x, from.y),
      b = this.nearest(to.x, to.y);
    if (!a || !b) return null;
    const start = this.index(a.x, a.y),
      goal = this.index(b.x, b.y),
      gen = ++this.generation,
      heap = new Heap();
    this.seen[start] = gen;
    this.cost[start] = 0;
    heap.push(start, 0);
    while (heap.a.length) {
      const id = heap.pop();
      if (id === goal) {
        const p = [];
        let n = id;
        while (n !== start) {
          p.push({ x: (n % COLS) * 16 + 8, y: Math.floor(n / COLS) * 16 + 8 });
          n = this.came[n];
        }
        p.push(a);
        return p.reverse();
      }
      const x = id % COLS,
        y = Math.floor(id / COLS);
      for (const next of [
        x > 0 ? id - 1 : -1,
        x < COLS - 1 ? id + 1 : -1,
        y > 0 ? id - COLS : -1,
        y < ROWS - 1 ? id + COLS : -1,
      ]) {
        if (next < 0 || !this.walkable[next]) continue;
        const cost = this.cost[id] + 1;
        if (this.seen[next] === gen && this.cost[next] <= cost) continue;
        this.seen[next] = gen;
        this.cost[next] = cost;
        this.came[next] = id;
        heap.push(
          next,
          cost +
            Math.abs((next % COLS) - (goal % COLS)) +
            Math.abs(Math.floor(next / COLS) - Math.floor(goal / COLS))
        );
      }
    }
    return null;
  }
  canHear(a, b, r = 160) {
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (d > r) return false;
    const steps = Math.max(1, Math.ceil(d / 4));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps,
        x = a.x + (b.x - a.x) * t,
        y = a.y + (b.y - a.y) * t;
      if (!this.acoustic[this.index(x, y)]) return false;
    }
    return true;
  }
}
