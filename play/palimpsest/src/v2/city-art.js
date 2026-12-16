/** Original city-scale pixel architecture. Drawing functions never own game state. */
export const palette = Object.freeze({
  ink: '#132e35', deep: '#203e44', shade: '#345257', steel: '#628084',
  stone: '#c6c6ad', cream: '#e3ddbd', light: '#f2e8c7', concrete: '#a4ada0',
  teal: '#438f87', mint: '#85c7ae', glass: '#65a9a2', glassDark: '#306469',
  gold: '#d6ae62', goldDark: '#a58048', red: '#a5655b', redDark: '#764a45',
  leaf: '#55856c', leafLight: '#86ac78', leafDark: '#35644f', water: '#498b99',
});

const P = palette;
const number = (value, fallback = 0) => Number.isFinite(Number(value)) ? Number(value) : fallback;
const clamp = (n, a, b) => Math.max(a, Math.min(b, Number.isFinite(Number(n)) ? Number(n) : a));
const mod = (n, m) => ((n % m) + m) % m;
const hash = (n) => {
  let value = Math.imul((Number(n) || 0) ^ 0x45d9f3b, 0x45d9f3b);
  value = Math.imul(value ^ (value >>> 16), 0x45d9f3b);
  return ((value ^ (value >>> 16)) >>> 0) / 4294967296;
};
const rect = (ctx, color, x, y, w, h) => {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
};

// Flat-color scanlines intentionally avoid anti-aliased polygon edges.
function poly(ctx, color, vertices) {
  ctx.fillStyle = color;
  const low = Math.ceil(Math.min(...vertices.map(p => p[1])));
  const high = Math.ceil(Math.max(...vertices.map(p => p[1])));
  for (let y = low; y < high; y++) {
    const yy = y + 0.5;
    const xs = [];
    for (let i = 0; i < vertices.length; i++) {
      const a = vertices[i], b = vertices[(i + 1) % vertices.length];
      if ((a[1] <= yy && b[1] > yy) || (b[1] <= yy && a[1] > yy)) {
        xs.push(a[0] + (yy - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
      }
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const left = Math.ceil(xs[i] - 0.5), right = Math.ceil(xs[i + 1] - 0.5);
      if (right > left) ctx.fillRect(left, y, right - left, 1);
    }
  }
}

function points(x, y, a, b, z = 0) {
  return [
    [x + (b - a) / 2, y - (a + b) / 4 - z],
    [x + (a + b) / 2, y + (a - b) / 4 - z],
    [x + (a - b) / 2, y + (a + b) / 4 - z],
    [x - (a + b) / 2, y + (b - a) / 4 - z],
  ];
}

function slab(ctx, x, y, a, b, h, top = P.cream, left = P.concrete, right = P.shade) {
  const base = points(x, y, a, b), roof = points(x, y, a, b, h);
  poly(ctx, left, [roof[3], roof[2], base[2], base[3]]);
  poly(ctx, right, [roof[2], roof[1], base[1], base[2]]);
  poly(ctx, top, roof);
  return roof;
}

function faceBand(ctx, x, y, a, b, height, colorLeft, colorRight, thickness = 1) {
  const p = points(x, y, a, b, height);
  poly(ctx, colorLeft, [p[3], p[2], [p[2][0], p[2][1] + thickness], [p[3][0], p[3][1] + thickness]]);
  poly(ctx, colorRight, [p[2], p[1], [p[1][0], p[1][1] + thickness], [p[2][0], p[2][1] + thickness]]);
}

function windows(ctx, x, y, a, b, h, options = {}) {
  const p = points(x, y, a, b, h);
  const spacing = options.spacing || 4;
  const story = options.story || 7;
  const glass = !!options.glass;
  for (let row = 0; row < Math.floor((h - 4) / story); row++) {
    const yy = 4 + row * story;
    for (let face = 0; face < 2; face++) {
      const start = face ? p[2] : p[3];
      const length = face ? b : a;
      const slope = face ? -0.5 : 0.5;
      for (let col = 0; col < Math.floor((length - 2) / spacing); col++) {
        const u = 2 + col * spacing;
        const wx = start[0] + u, wy = start[1] + u * slope + yy;
        const lit = hash((options.seed || 0) + row * 67 + col * 13 + face * 229);
        const color = lit > 0.83 ? P.gold : lit > 0.52 ? (options.lit || P.mint) : glass ? (face ? '#427e80' : '#74aaa5') : (face ? '#365756' : '#537975');
        const width = glass ? spacing - 1 : 2;
        poly(ctx, color, [[wx, wy], [wx + width, wy + width * slope], [wx + width, wy + width * slope + 3], [wx, wy + 3]]);
        if (lit > 0.96 && !face) rect(ctx, P.light, wx, wy, 1, 1);
      }
    }
  }
}

function building(ctx, x, y, a, b, h, options = {}) {
  slab(ctx, x, y, a, b, h, options.roof || P.concrete, options.left || P.cream, options.right || P.steel);
  windows(ctx, x, y, a, b, h, options);
  if (options.bands !== false) {
    for (let z = 12; z < h - 3; z += 21) faceBand(ctx, x, y, a, b, z, options.trim || P.light, options.trimRight || P.shade, 1);
  }
  slab(ctx, x, y - h, a + 1, b + 1, 2, options.rim || P.cream, options.trim || P.concrete, options.trimRight || P.shade);
  slab(ctx, x, y - h - 2, Math.max(2, a - 4), Math.max(2, b - 4), 1, options.roof || P.concrete, P.shade, P.deep);
}

function tree(ctx, x, y, size = 1, seed = 0) {
  const w = Math.max(3, Math.round(6 * size)), h = Math.round(10 * size);
  rect(ctx, P.goldDark, x, y - Math.round(h / 2), 1, Math.round(h / 2));
  poly(ctx, P.leafDark, [[x - w, y - h / 2], [x - w + 1, y - h], [x, y - h - 3], [x + w, y - h], [x + w - 1, y - h / 2], [x, y - h / 2 + 2]]);
  poly(ctx, seed % 2 ? P.leaf : P.leafLight, [[x - w + 1, y - h], [x, y - h - 3], [x + w - 1, y - h], [x + 1, y - h + 3], [x - w + 2, y - h + 2]]);
  rect(ctx, P.leafLight, x - 2, y - h, 2, 1);
}

function planter(ctx, x, y, a = 8, b = 6, seed = 0) {
  slab(ctx, x, y, a, b, 2, P.leafDark, P.goldDark, P.deep);
  tree(ctx, x, y - 2, 0.55, seed);
}

function roofGarden(ctx, x, y, a, b, seed = 0) {
  slab(ctx, x, y, a, b, 1, '#6c8e70', P.leafDark, P.leafDark);
  tree(ctx, x - a / 4, y - b / 8, 0.48, seed);
  tree(ctx, x + b / 4, y + a / 8, 0.42, seed + 1);
  poly(ctx, P.cream, points(x, y + 1, a / 2, 2, 1));
}

function hvac(ctx, x, y, size = 7) {
  slab(ctx, x, y, size, size - 2, 4, P.light, P.steel, P.shade);
  poly(ctx, P.deep, points(x, y - 4, size - 2, size - 4));
  rect(ctx, P.steel, x - 1, y - 5, 2, 2);
}

function dish(ctx, x, y, seed = 0) {
  rect(ctx, P.steel, x - 1, y - 13, 2, 14);
  poly(ctx, P.shade, [[x - 9, y - 15], [x - 4, y - 10], [x + 4, y - 11], [x + 8, y - 18], [x + 1, y - 18]]);
  poly(ctx, P.light, [[x - 9, y - 15], [x - 5, y - 18], [x + 2, y - 20], [x + 8, y - 18], [x + 1, y - 14], [x - 4, y - 12]]);
  rect(ctx, P.gold, x + 1, y - 21, 1, 5);
  rect(ctx, seed % 2 ? P.mint : P.red, x + 1, y - 22, 1, 1);
}

function cylinder(ctx, x, y, w, h, color = P.cream) {
  const top = [[x - w / 2, y - h - w / 8], [x - w / 4, y - h - w / 4], [x + w / 4, y - h - w / 4], [x + w / 2, y - h - w / 8], [x + w / 2, y - h + w / 8], [x + w / 4, y - h + w / 4], [x - w / 4, y - h + w / 4], [x - w / 2, y - h + w / 8]];
  poly(ctx, P.shade, [[x - w / 2, y - h], [x + w / 2, y - h], [x + w / 2, y + w / 8], [x + w / 4, y + w / 4], [x - w / 4, y + w / 4], [x - w / 2, y + w / 8]]);
  rect(ctx, color, x - w / 2, y - h, w / 2, h + w / 8);
  rect(ctx, P.concrete, x - w / 2, y - h, 2, h);
  poly(ctx, color, top);
  return top;
}

function cross(ctx, x, y, color = P.red, size = 3) {
  rect(ctx, color, x - size / 2, y - size * 1.5, size, size * 3);
  rect(ctx, color, x - size * 1.5, y - size / 2, size * 3, size);
}

function solar(ctx, x, y, a = 16, b = 10) {
  rect(ctx, P.shade, x - 5, y - 2, 1, 6);
  rect(ctx, P.shade, x + 5, y - 2, 1, 6);
  slab(ctx, x, y - 2, a, b, 1, '#3e6f7c', P.concrete, P.steel);
  for (let i = 3; i < a; i += 4) {
    const q = points(x, y - 3, a, b);
    poly(ctx, '#7ca6aa', [[q[3][0] + i, q[3][1] + i / 2], [q[3][0] + i + 1, q[3][1] + i / 2], [q[0][0] + i + 1, q[0][1] + i / 2], [q[0][0] + i, q[0][1] + i / 2]]);
  }
}

function plaza(ctx, seed) {
  poly(ctx, '#102c324d', points(2, 4, 46, 43));
  slab(ctx, 0, 0, 43, 43, 4, '#899b8c', P.shade, P.deep);
  poly(ctx, '#adad96', points(0, -4, 39, 39));
  poly(ctx, '#718f83', points(-22, -4, 5, 30));
  poly(ctx, '#c8c5a8', points(0, -4, 2, 40));
  poly(ctx, '#c8c5a8', points(0, -4, 40, 2));
  const p = points(0, -4, 42, 42);
  for (let i = 5; i < 38; i += 7) {
    rect(ctx, P.gold, p[3][0] + i, p[3][1] + i / 2, 2, 1);
    rect(ctx, P.mint, p[2][0] + i, p[2][1] - i / 2, 2, 1);
  }
  if (seed % 2) planter(ctx, -31, -2, 6, 4, seed);
}

const styles = {
  glass: { left: P.glassDark, right: '#245159', roof: P.teal, glass: true, trim: P.mint, trimRight: P.teal, rim: P.light },
  brick: { left: P.red, right: P.redDark, roof: '#607268', trim: P.cream, trimRight: P.goldDark, rim: P.cream },
  dark: { left: '#35535a', right: '#24414a', roof: P.steel, glass: true, trim: P.teal, trimRight: '#31636a', rim: P.concrete },
};

const districts = {
  habitat(ctx, o) {
    const h = 91 + o.level * 9;
    building(ctx, 9, -6, 23, 23, h, { seed: o.seed });
    roofGarden(ctx, 9, -h - 9, 17, 16, o.seed);
    building(ctx, -21, 0, 18, 18, h - 29, { left: '#d9d0ad', right: '#7f9690', seed: o.seed + 7 });
    roofGarden(ctx, -21, -h + 25, 12, 12, o.seed + 1);
    slab(ctx, -4, -h + 37, 24, 7, 4, P.cream, P.glassDark, P.shade);
    for (let z = 18; z < h - 8; z += 21) {
      slab(ctx, 12, -6 - z, 24, 24, 2, '#8aa190', P.cream, P.shade);
      planter(ctx, 19, -z - 3, 5, 4, o.seed + z);
    }
    building(ctx, 5, 11, 26, 17, 17, { seed: o.seed + 2, bands: false, left: P.concrete, right: P.shade });
    roofGarden(ctx, 5, -9, 21, 12, o.seed + 2);
    planter(ctx, -19, 12, 8, 5, o.seed);
    rect(ctx, P.gold, 3, 4, 2, 8);
  },
  research(ctx, o) {
    const h = 67 + o.level * 8;
    building(ctx, 3, -11, 23, 22, h, { ...styles.glass, seed: o.seed });
    dish(ctx, 5, -h - 14, o.seed);
    building(ctx, -22, 0, 17, 22, 46 + o.level * 4, { ...styles.glass, seed: o.seed + 14 });
    hvac(ctx, -21, -52 - o.level * 4, 8);
    building(ctx, 23, 1, 18, 16, 38 + o.level * 3, { seed: o.seed + 40 });
    slab(ctx, -5, -35, 24, 6, 6, P.cream, P.glass, P.glassDark);
    slab(ctx, 18, -26, 6, 21, 5, P.cream, P.glass, P.glassDark);
    building(ctx, 0, 12, 23, 12, 16, { ...styles.glass, seed: o.seed + 5 });
    roofGarden(ctx, 0, -7, 18, 8, o.seed);
    planter(ctx, 24, 11, 6, 5, 0);
    rect(ctx, P.gold, -2, -h - 31, 1, 8);
  },
  university(ctx, o) {
    const h = 42 + o.level * 5;
    building(ctx, 0, -14, 22, 22, h + 23, { ...styles.brick, seed: o.seed });
    slab(ctx, 0, -h - 40, 13, 13, 6, P.cream, P.goldDark, P.redDark);
    cylinder(ctx, 0, -h - 45, 13, 6, P.gold);
    rect(ctx, P.goldDark, -1, -h - 60, 2, 8);
    building(ctx, -22, 0, 16, 23, h, { ...styles.brick, seed: o.seed + 8 });
    building(ctx, 23, 0, 22, 16, h - 6, { ...styles.brick, seed: o.seed + 15 });
    roofGarden(ctx, 0, 6, 17, 15, o.seed);
    slab(ctx, 0, 9, 7, 7, 5, P.light, P.concrete, P.shade);
    rect(ctx, P.gold, 0, -4, 1, 12);
    poly(ctx, P.teal, [[1, -4], [8, -2], [1, 0]]);
    building(ctx, 0, 17, 28, 8, 10, { ...styles.brick, seed: o.seed + 9, story: 6 });
  },
  industry(ctx, o) {
    cylinder(ctx, -12, -12, 10, 82 + o.level * 5, P.red);
    cylinder(ctx, 6, -15, 8, 66 + o.level * 4, P.steel);
    rect(ctx, P.cream, -17, -80 - o.level * 5, 10, 4);
    rect(ctx, P.deep, -15, -96 - o.level * 5, 6, 2);
    building(ctx, -5, 0, 35, 28, 34, { seed: o.seed, left: P.concrete, right: P.steel, roof: '#84968a', story: 10 });
    for (let i = 0; i < 4; i++) {
      const x = -18 + i * 10, y = -39 + i * 3;
      poly(ctx, P.light, [[x - 8, y + 5], [x - 4, y - 5], [x + 5, y - 9], [x + 10, y + 1]]);
      poly(ctx, P.glassDark, [[x - 8, y + 5], [x - 4, y - 5], [x - 4, y + 6]]);
      poly(ctx, P.teal, [[x - 3, y - 4], [x + 4, y - 7], [x + 4, y - 3], [x - 3, y + 1]]);
    }
    slab(ctx, 18, 10, 16, 13, 14, P.goldDark, P.red, P.redDark);
    for (let i = 0; i < 4; i++) rect(ctx, P.cream, 11 + i * 3, -7 + i, 1, 11);
    slab(ctx, -16, 13, 15, 7, 5, P.steel, P.shade, P.deep);
    rect(ctx, P.gold, -22, 11, 7, 2);
    rect(ctx, P.ink, -20, 13, 2, 2);
    rect(ctx, P.ink, -16, 13, 2, 2);
  },
  energy(ctx, o) {
    const h = 51 + o.level * 7;
    cylinder(ctx, 11, -7, 31, h, P.concrete);
    poly(ctx, P.cream, [[-4, -h - 11], [1, -h + 12], [0, -12], [-4, -8]]);
    poly(ctx, P.shade, [[24, -h - 11], [19, -h + 12], [24, -7], [27, -10]]);
    poly(ctx, P.deep, [[0, -h - 12], [6, -h - 15], [16, -h - 15], [22, -h - 12], [17, -h - 9], [5, -h - 9]]);
    building(ctx, -19, 5, 22, 17, 27, { ...styles.dark, seed: o.seed, story: 9 });
    hvac(ctx, -20, -25, 9);
    cylinder(ctx, 21, 12, 12, 20, P.cream);
    solar(ctx, -6, 13, 19, 11);
    solar(ctx, -25, -1, 14, 8);
    rect(ctx, P.gold, -30, -52, 1, 26);
    rect(ctx, P.gold, -36, -49, 12, 1);
    rect(ctx, P.steel, -34, -48, 1, 5);
    rect(ctx, P.steel, -26, -48, 1, 5);
    rect(ctx, P.red, -30, -54, 1, 2);
  },
  water(ctx, o) {
    building(ctx, 9, -10, 18, 17, 51 + o.level * 7, { ...styles.glass, seed: o.seed });
    cylinder(ctx, 9, -66 - o.level * 7, 22, 9, P.cream);
    cylinder(ctx, -12, 3, 34, 11, P.concrete);
    poly(ctx, P.water, [[-28, -10], [-20, -15], [-5, -15], [4, -11], [3, -6], [-5, -2], [-19, -2], [-28, -6]]);
    poly(ctx, P.mint, [[-23, -11], [-18, -13], [-8, -13], [-3, -11], [-8, -10], [-18, -10]]);
    rect(ctx, P.cream, -13, -15, 2, 14);
    rect(ctx, P.steel, -26, -9, 27, 1);
    cylinder(ctx, 22, 8, 17, 15, P.concrete);
    poly(ctx, P.water, [[15, -9], [20, -12], [26, -12], [30, -9], [26, -5], [20, -5]]);
    slab(ctx, -11, 16, 20, 6, 7, P.cream, P.steel, P.shade);
    rect(ctx, P.teal, -20, 9, 2, 6);
    rect(ctx, P.teal, -12, 13, 2, 6);
    planter(ctx, -29, 4, 5, 4, o.seed);
  },
  food(ctx, o) {
    const h = 48 + o.level * 9;
    building(ctx, 3, -7, 26, 25, h, { ...styles.glass, seed: o.seed, story: 9, trim: P.light });
    for (let z = 10; z < h; z += 12) {
      faceBand(ctx, 3, -7, 26, 25, z, P.leafLight, P.leafDark, 3);
      faceBand(ctx, 3, -7, 26, 25, z - 3, P.cream, P.steel, 1);
    }
    roofGarden(ctx, 3, -h - 10, 21, 20, o.seed);
    building(ctx, -17, 9, 23, 13, 17, { ...styles.glass, seed: o.seed + 1, story: 6 });
    poly(ctx, P.mint, [[-35, -13], [-22, -25], [-1, -14], [1, -10], [-15, -4]]);
    for (let i = 0; i < 4; i++) poly(ctx, P.cream, [[-31 + i * 8, -14 + i * 4], [-22 + i * 8, -25 + i * 4], [-21 + i * 8, -24 + i * 4], [-30 + i * 8, -13 + i * 4]]);
    roofGarden(ctx, 19, 8, 15, 13, o.seed + 4);
    cylinder(ctx, 30, -3, 8, 19, P.cream);
  },
  healthcare(ctx, o) {
    const h = 63 + o.level * 7;
    building(ctx, 0, -7, 22, 22, h, { seed: o.seed, left: P.light, right: P.concrete, trim: P.teal });
    building(ctx, -22, 0, 17, 19, h - 25, { seed: o.seed + 1, left: P.cream, trim: P.teal });
    building(ctx, 23, 0, 19, 16, h - 31, { seed: o.seed + 2, left: P.cream, trim: P.teal });
    cross(ctx, -9, -h + 4, P.red, 3);
    slab(ctx, 0, -h - 11, 15, 15, 1, P.teal, P.deep, P.shade);
    poly(ctx, P.light, points(0, -h - 12, 9, 9));
    poly(ctx, P.teal, points(0, -h - 12, 7, 7));
    rect(ctx, P.light, -3, -h - 14, 1, 5);
    rect(ctx, P.light, 2, -h - 14, 1, 5);
    rect(ctx, P.light, -2, -h - 12, 4, 1);
    building(ctx, 0, 14, 25, 10, 12, { ...styles.glass, seed: o.seed });
    slab(ctx, 2, 5, 28, 12, 2, P.teal, P.light, P.steel);
    rect(ctx, P.light, -15, 10, 8, 4);
    rect(ctx, P.red, -12, 9, 2, 5);
    rect(ctx, P.ink, -14, 14, 2, 2);
    rect(ctx, P.ink, -9, 14, 2, 2);
    planter(ctx, 25, 12, 6, 4, o.seed);
  },
  commons(ctx, o) {
    building(ctx, -21, -2, 19, 19, 24 + o.level * 4, { seed: o.seed, left: P.cream, right: P.goldDark, story: 7 });
    roofGarden(ctx, -21, -32 - o.level * 4, 15, 15, o.seed);
    building(ctx, 21, -3, 18, 19, 30 + o.level * 5, { ...styles.brick, seed: o.seed + 4 });
    roofGarden(ctx, 21, -39 - o.level * 5, 13, 14, o.seed);
    building(ctx, 0, -17, 11, 11, 63 + o.level * 4, { ...styles.glass, seed: o.seed + 10 });
    slab(ctx, 0, 7, 24, 23, 2, '#769079', P.leafDark, P.shade);
    cylinder(ctx, 0, 7, 17, 2, P.cream);
    poly(ctx, P.water, points(0, 4, 7, 7));
    rect(ctx, P.mint, -1, -1, 2, 5);
    for (const [x, y] of [[-15, 2], [-18, 10], [14, 4], [16, 11], [0, -3]]) planter(ctx, x, y, 6, 5, o.seed + x);
    slab(ctx, -12, 13, 7, 3, 3, P.gold, P.goldDark, P.deep);
    slab(ctx, 11, 15, 7, 3, 3, P.gold, P.goldDark, P.deep);
  },
  transit(ctx, o) {
    building(ctx, 5, -11, 16, 16, 67 + o.level * 6, { seed: o.seed, left: P.cream, right: P.steel, trim: P.teal });
    rect(ctx, P.deep, -3, -68 - o.level * 6, 7, 7);
    rect(ctx, P.gold, -2, -67 - o.level * 6, 5, 5);
    rect(ctx, P.ink, 0, -67 - o.level * 6, 1, 3);
    rect(ctx, P.ink, 0, -65 - o.level * 6, 2, 1);
    building(ctx, 0, 5, 33, 28, 21, { ...styles.glass, seed: o.seed, story: 8 });
    slab(ctx, 0, -18, 40, 31, 3, P.teal, P.mint, P.glassDark);
    for (let i = 0; i < 4; i++) poly(ctx, P.mint, points(-13 + i * 9, -21 + i * 2, 3, 22));
    poly(ctx, P.deep, [[-25, 0], [-8, 8], [-8, 14], [-25, 6]]);
    const offset = Math.floor(mod(o.time / 200, 13));
    slab(ctx, -18 + offset, 6 + offset / 2, 14, 5, 4, P.cream, P.teal, P.deep);
    rect(ctx, P.gold, -24 + offset, 5 + offset / 2, 2, 1);
    planter(ctx, 28, 5, 5, 5, o.seed);
    rect(ctx, P.gold, 22, -10, 1, 20);
    rect(ctx, P.teal, 19, -12, 7, 4);
  },
  security(ctx, o) {
    building(ctx, -5, -9, 20, 19, 69 + o.level * 7, { ...styles.dark, seed: o.seed });
    slab(ctx, -5, -80 - o.level * 7, 25, 24, 7, P.cream, P.glass, P.glassDark);
    dish(ctx, -5, -89 - o.level * 7, o.seed);
    building(ctx, -23, 7, 15, 16, 22, { seed: o.seed, left: P.steel, right: P.shade });
    building(ctx, 23, 3, 17, 14, 27, { seed: o.seed + 5, left: P.steel, right: P.shade });
    slab(ctx, 1, 12, 25, 8, 9, P.cream, P.concrete, P.shade);
    poly(ctx, P.deep, [[-8, 3], [2, 8], [2, 16], [-8, 11]]);
    rect(ctx, P.gold, -6, 7, 1, 8);
    rect(ctx, P.gold, -1, 10, 1, 8);
    for (let i = 0; i < 4; i++) rect(ctx, i % 2 ? P.deep : P.gold, -9 + i * 3, 11 + i, 3, 2);
    rect(ctx, P.red, -7, -107 - o.level * 7, 1, 1);
  },
  compute(ctx, o) {
    const h = 63 + o.level * 7;
    building(ctx, 11, -8, 24, 23, h + 14, { ...styles.dark, seed: o.seed, story: 6, spacing: 3 });
    building(ctx, -20, 1, 18, 22, h - 8, { ...styles.dark, seed: o.seed + 15, story: 6, spacing: 3 });
    building(ctx, 4, 12, 26, 15, 31, { ...styles.dark, seed: o.seed + 7, story: 6, spacing: 3 });
    for (let i = 0; i < 3; i++) {
      hvac(ctx, 4 + i * 6, -h - 25 + i * 3, 6);
      hvac(ctx, -25 + i * 5, -h + 5 + i * 2, 6);
      hvac(ctx, -4 + i * 7, -23 + i * 3, 6);
    }
    for (let i = 0; i < 3; i++) {
      rect(ctx, P.teal, -30 + i * 3, -40, 1, 34);
      rect(ctx, P.mint, -29 + i * 3, -28, 1, 9);
    }
    rect(ctx, hash(Math.floor(o.time / 650) + o.seed) > 0.5 ? P.gold : P.mint, 12, -h - 31, 2, 1);
  },
  culture(ctx, o) {
    building(ctx, 13, -10, 21, 22, 61 + o.level * 6, { ...styles.brick, seed: o.seed, trim: P.gold });
    dish(ctx, 15, -76 - o.level * 6, o.seed);
    building(ctx, -19, 1, 21, 20, 34, { ...styles.dark, seed: o.seed + 15, story: 8 });
    slab(ctx, -19, -37, 24, 23, 4, P.red, P.gold, P.redDark);
    building(ctx, 4, 12, 27, 14, 17, { seed: o.seed, left: P.red, right: P.redDark, roof: P.teal });
    for (let i = 0; i < 4; i++) {
      rect(ctx, i % 2 ? P.mint : P.gold, -11 + i * 5, -11 + i * 2, 2, 5);
      rect(ctx, P.gold, -27 + i * 3, -30 + i, 1, 11 - i * 2);
    }
    slab(ctx, 4, -8, 30, 17, 1, P.gold, P.light, P.goldDark);
    planter(ctx, -20, 13, 5, 4, o.seed);
    planter(ctx, 28, 6, 5, 4, o.seed + 1);
  },
  headquarters(ctx, o) {
    const h = 86 + o.level * 6;
    building(ctx, 2, -6, 25, 25, h, { ...styles.glass, seed: o.seed, trim: P.gold, trimRight: P.goldDark, rim: P.gold });
    building(ctx, 2, -h - 9, 15, 15, 12, { seed: o.seed, left: P.cream, right: P.goldDark, story: 6, rim: P.gold });
    rect(ctx, P.gold, 1, -h - 36, 2, 18);
    rect(ctx, P.light, 1, -h - 37, 2, 1);
    for (let z = 12; z < h; z += 12) faceBand(ctx, 2, -6, 25, 25, z, P.gold, P.goldDark, 1);
    building(ctx, -23, 3, 17, 16, 39, { seed: o.seed, left: P.cream, right: P.steel, trim: P.gold });
    building(ctx, 24, 1, 16, 16, 51, { seed: o.seed + 8, left: P.cream, right: P.steel, trim: P.gold });
    roofGarden(ctx, -23, -39, 12, 11, o.seed);
    roofGarden(ctx, 24, -53, 11, 11, o.seed + 1);
    slab(ctx, 1, 12, 28, 13, 10, P.cream, P.goldDark, P.shade);
    for (let i = 0; i < 4; i++) rect(ctx, P.light, -12 + i * 5, 3 + i * 2, 2, 9);
    poly(ctx, P.teal, points(1, 17, 14, 6, 1));
    rect(ctx, P.gold, 0, 4, 2, 9);
  },
};

function crane(ctx, progress, seed) {
  const x = seed % 2 ? 23 : -25;
  const y = -92 - Math.round(progress * 20);
  rect(ctx, P.goldDark, x - 2, y, 4, -y + 3);
  rect(ctx, P.gold, x - 2, y, 1, -y + 3);
  for (let z = y + 4; z < 0; z += 8) {
    rect(ctx, P.deep, x - 1, z, 2, 5);
    rect(ctx, P.gold, x - 1, z + 2, 2, 1);
  }
  rect(ctx, P.gold, x - 33, y, 52, 3);
  rect(ctx, P.goldDark, x - 33, y + 2, 52, 1);
  rect(ctx, P.shade, x + 12, y + 3, 7, 6);
  rect(ctx, P.cream, x - 28, y + 3, 1, 30);
  rect(ctx, P.gold, x - 30, y + 32, 5, 2);
  poly(ctx, P.gold, [[x - 32, y], [x - 1, y - 12], [x - 1, y - 11], [x - 30, y]]);
  rect(ctx, P.red, x - 1, y - 14, 2, 2);
}

/** 3 x 3 tile district. Level 1..3; progress 0..1; time is milliseconds. */
export function drawDistrict(ctx, kind, x, y, options = {}) {
  const o = {
    level: Math.round(clamp(options.level ?? 1, 1, 3)),
    progress: clamp(options.progress ?? 1, 0, 1),
    time: number(options.time),
    seed: Math.floor(number(options.seed)),
    population: Math.max(0, number(options.population, 200)),
  };
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  plaza(ctx, o.seed);
  ctx.save();
  if (o.progress < 1) {
    ctx.beginPath();
    ctx.rect(-80, -8 - Math.ceil(o.progress * 165), 160, 220);
    ctx.clip();
  }
  (districts[kind] || districts.research)(ctx, o);
  ctx.restore();
  if (o.progress < 1) crane(ctx, o.progress, o.seed);
  if (o.population > 0 && o.progress === 1) {
    const count = Math.min(7, 2 + Math.floor(o.population / 1500));
    for (let i = 0; i < count; i++) {
      const px = -26 + i * 8 + Math.floor(hash(o.seed + i) * 3);
      const py = 17 - Math.abs(px) / 2;
      drawMiniPerson(ctx, px, py, o.seed + i, o.time);
    }
  }
  ctx.restore();
}

/** A 10,000+ person megastructure with up to twelve habitable terraced decks. */
export function drawArcology(ctx, x, y, options = {}) {
  const levels = Math.round(clamp(options.levels ?? options.floors ?? 12, 1, 12));
  const seed = Math.floor(number(options.seed));
  const time = number(options.time);
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  poly(ctx, '#102c3266', points(5, 6, 112, 104));
  slab(ctx, 0, 0, 110, 106, 7, P.concrete, P.shade, P.deep);
  poly(ctx, P.cream, points(0, -7, 106, 102));
  for (let floor = 0; floor < levels; floor++) {
    const a = 99 - floor * 3, b = 95 - floor * 3;
    const yy = -7 - floor * 10;
    const gardenLevel = floor % 3 === 2;
    slab(ctx, 0, yy, a, b, 9, gardenLevel ? '#829d82' : P.concrete, floor % 3 ? P.cream : P.glassDark, floor % 3 ? P.steel : '#254e57');
    windows(ctx, 0, yy, a, b, 9, { seed: seed + floor * 39, spacing: 4, story: 5, lit: floor % 3 ? P.gold : P.mint, glass: floor % 3 === 0 });
    faceBand(ctx, 0, yy, a, b, 9, P.light, P.teal, 1);
    if (gardenLevel) {
      for (let i = 0; i < 5; i++) {
        const xx = -33 + i * 15;
        const py = yy - 10 + (a + b) / 4 - Math.abs(xx - 2) / 2 - 2;
        planter(ctx, xx, py, 6, 4, seed + floor + i);
      }
    }
    if (floor % 4 === 1) {
      const p = points(0, yy, a, b, 5);
      rect(ctx, P.gold, p[3][0] + 4, p[3][1] + 2, 3, 2);
      rect(ctx, P.mint, p[1][0] - 5, p[1][1] + 2, 3, 2);
    }
  }
  const topY = -8 - levels * 10;
  const topA = 99 - (levels - 1) * 3;
  const topB = 95 - (levels - 1) * 3;
  roofGarden(ctx, -18, topY - 2, Math.min(28, topA - 6), Math.min(24, topB - 6), seed);
  roofGarden(ctx, 21, topY + 5, 22, 18, seed + 10);
  building(ctx, 0, topY - 8, 23, 22, 24, { ...styles.glass, seed, story: 6, rim: P.gold });
  building(ctx, -27, topY + 3, 14, 12, 13, { seed: seed + 6, story: 5 });
  hvac(ctx, -28, topY - 13, 7);
  dish(ctx, 29, topY - 1, seed);
  rect(ctx, P.gold, 0, topY - 51, 2, 18);
  rect(ctx, hash(Math.floor(time / 900) + seed) > 0.5 ? P.red : P.light, 0, topY - 53, 2, 2);

  // Two glazed lift spines join the terraces to the public arrival podium.
  for (const side of [-1, 1]) {
    const sx = side * 54;
    const h = Math.min(99, levels * 9 - 2);
    building(ctx, sx, 6, 7, 7, h, { ...styles.glass, seed: seed + side * 3, story: 8, spacing: 3, bands: false, rim: P.gold });
    const carY = 2 - mod(Math.floor(time / 350) + seed * 3 + side * 8, Math.max(1, h - 8));
    rect(ctx, P.gold, sx - 3, carY, 2, 4);
  }
  building(ctx, -7, 34, 42, 16, 15, { ...styles.glass, seed: seed + 19, story: 6, rim: P.cream });
  slab(ctx, -7, 17, 45, 20, 2, P.teal, P.mint, P.shade);
  poly(ctx, P.cream, points(-7, 42, 27, 6));
  for (const [tx, ty] of [[-76, 6], [-66, 15], [-52, 25], [70, 7], [59, 16], [44, 27], [25, 38]]) planter(ctx, tx, ty, 8, 6, seed + tx);
  for (let i = 0; i < 12; i++) {
    const px = -40 + i * 7;
    drawMiniPerson(ctx, px, 44 - Math.abs(px) / 2, seed + i, time);
  }
  slab(ctx, 65, 23, 21, 6, 4, P.cream, P.teal, P.deep);
  for (let i = 0; i < 5; i++) rect(ctx, P.mint, 54 + i * 3, 17 + i, 2, 2);
  ctx.restore();
}

/** Tiny residents establish the architectural scale. Feet sit at the anchor. */
export function drawMiniPerson(ctx, x, y, seed = 0, time = 0) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  const n = Math.floor(number(seed));
  const step = mod(Math.floor(number(time) / 200) + n, 2);
  const clothes = [P.light, P.teal, P.gold, P.red, P.steel][mod(n, 5)];
  rect(ctx, '#173a4266', -1, 0, 4, 1);
  rect(ctx, P.deep, 0, -1, 1, 2);
  rect(ctx, P.deep, 2, -1 + step, 1, 2 - step);
  rect(ctx, clothes, 0, -4, 3, 3);
  rect(ctx, n % 3 ? '#c69f79' : '#895e45', 1, -6, 2, 2);
  rect(ctx, P.deep, 1, -7, 2, 1);
  ctx.restore();
}
