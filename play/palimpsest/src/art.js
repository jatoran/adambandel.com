/** Original pixel sprites. All positions use a centered 32 x 16 ground anchor. */
export const palette = Object.freeze({
  ink: '#152d36', shadow: '#14343d', dark: '#244653', slate: '#426270',
  steel: '#77959b', light: '#afc7bd', cream: '#efe1b4', paper: '#fff0cb',
  ochre: '#b98946', amber: '#e4b85a', mint: '#8ad7b2', teal: '#3d9c91',
  deepTeal: '#236b70', blue: '#75b7c2', red: '#c36b68', plum: '#6f5a78',
});

const P = palette;
const rect = (ctx, color, x, y, w, h) => {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(w)), Math.max(1, Math.round(h)));
};

// Scanline rasterization keeps silhouettes crisp even at shallow isometric angles.
const poly = (ctx, color, vertices) => {
  ctx.fillStyle = color;
  const minY = Math.ceil(Math.min(...vertices.map(p => p[1])));
  const maxY = Math.ceil(Math.max(...vertices.map(p => p[1])));
  for (let y = minY; y < maxY; y++) {
    const scanY = y + 0.5;
    const hits = [];
    for (let i = 0; i < vertices.length; i++) {
      const a = vertices[i];
      const b = vertices[(i + 1) % vertices.length];
      if ((a[1] <= scanY && b[1] > scanY) || (b[1] <= scanY && a[1] > scanY)) {
        hits.push(a[0] + (scanY - a[1]) * (b[0] - a[0]) / (b[1] - a[1]));
      }
    }
    hits.sort((a, b) => a - b);
    for (let i = 0; i + 1 < hits.length; i += 2) {
      const left = Math.ceil(hits[i] - 0.5);
      const right = Math.ceil(hits[i + 1] - 0.5);
      if (right > left) ctx.fillRect(left, y, right - left, 1);
    }
  }
};

const diamond = (ctx, color, x, y, w, d) => poly(ctx, color, [
  [x, y - d / 2], [x + w / 2, y], [x, y + d / 2], [x - w / 2, y],
]);

const block = (ctx, x, y, w, d, h, top = P.cream, left = P.ochre, right = P.dark) => {
  poly(ctx, left, [[x - w / 2, y - h], [x, y + d / 2 - h], [x, y + d / 2], [x - w / 2, y]]);
  poly(ctx, right, [[x, y + d / 2 - h], [x + w / 2, y - h], [x + w / 2, y], [x, y + d / 2]]);
  diamond(ctx, top, x, y - h, w, d);
};

const shadow = (ctx, w = 25, d = 11) => diamond(ctx, '#183d414d', 2, 3, w, d);
const blink = (time, variant, period = 1000) => Math.floor((Number(time) || 0) / period + variant) % 2 === 0;
const mod = (n, m) => ((Number(n) || 0) % m + m) % m;

function monitor(ctx, x, y, time, variant) {
  block(ctx, x, y, 8, 4, 2, P.slate, P.dark, P.ink);
  rect(ctx, P.dark, x - 1, y - 6, 2, 5);
  block(ctx, x, y - 4, 10, 5, 8, P.cream, P.steel, P.slate);
  poly(ctx, P.ink, [[x - 4, y - 11], [x, y - 9], [x, y - 4], [x - 4, y - 6]]);
  rect(ctx, P.mint, x - 3, y - 9, 2, 1);
  rect(ctx, P.teal, x - 3, y - 7, 2, 1);
  if (blink(time, variant)) rect(ctx, P.mint, x - 1, y - 6, 1, 1);
  rect(ctx, P.ochre, x + 2, y - 7, 2, 1);
}

function plant(ctx, x = 0, y = 0, tall = false) {
  block(ctx, x, y, 8, 5, 5, P.ochre, '#b4734f', '#795647');
  diamond(ctx, P.ink, x, y - 5, 6, 3);
  rect(ctx, P.deepTeal, x - 1, y - (tall ? 20 : 14), 2, tall ? 16 : 10);
  poly(ctx, P.teal, [[x, y - 7], [x - 6, y - 12], [x - 6, y - 17], [x - 2, y - 15]]);
  poly(ctx, P.mint, [[x, y - 9], [x + 6, y - 13], [x + 6, y - 18], [x + 2, y - 15]]);
  if (tall) {
    poly(ctx, '#66b28e', [[x, y - 13], [x - 4, y - 20], [x - 2, y - 24], [x + 1, y - 19]]);
    rect(ctx, '#bcddb0', x + 3, y - 16, 2, 1);
  }
}

const renderers = {
  desk(ctx, v, time) {
    rect(ctx, P.dark, -11, -6, 2, 11);
    rect(ctx, P.dark, 9, -7, 2, 10);
    rect(ctx, P.slate, -1, -1, 2, 11);
    block(ctx, 0, -4, 27, 13, 3, P.cream, P.ochre, '#8b7449');
    monitor(ctx, -3, -8, time, v);
    diamond(ctx, P.steel, -3, -5, 8, 4);
    rect(ctx, P.paper, 5, -8, 4, 2);
    rect(ctx, P.red, 8, -10, 2, 3);
    block(ctx, -9, 4, 8, 5, 4, P.teal, P.deepTeal, P.dark);
    rect(ctx, P.dark, -13, -1, 2, 6);
    rect(ctx, P.teal, -13, -5, 6, 6);
  },
  server(ctx, v, time) {
    block(ctx, 0, 1, 17, 9, 29, P.steel, P.dark, P.ink);
    poly(ctx, P.slate, [[-7, -27], [-1, -24], [-1, 3], [-7, 0]]);
    for (let i = 0; i < 5; i++) {
      const y = -23 + i * 5;
      poly(ctx, P.ink, [[-6, y], [-1, y + 2], [-1, y + 5], [-6, y + 3]]);
      rect(ctx, blink(time, i + v, 700) ? P.mint : P.deepTeal, -5, y + 1, 1, 1);
      rect(ctx, i === 3 ? P.amber : P.teal, -3, y + 2, 1, 1);
      poly(ctx, '#305160', [[2, y + 3], [6, y + 1], [6, y + 2], [2, y + 4]]);
    }
    diamond(ctx, P.dark, 0, -28, 9, 4);
    rect(ctx, P.blue, -2, -30, 2, 1);
  },
  bench(ctx, v, time) {
    block(ctx, 0, 0, 28, 13, 8, P.steel, P.cream, '#91a69d');
    poly(ctx, P.ochre, [[-12, -6], [-2, -1], [-2, 4], [-12, -1]]);
    rect(ctx, P.dark, -9, -3, 3, 1);
    block(ctx, 4, -11, 11, 6, 7, P.paper, P.light, P.slate);
    rect(ctx, P.ink, 0, -17, 4, 4);
    rect(ctx, blink(time, v) ? P.mint : P.teal, 1, -16, 2, 2);
    rect(ctx, P.steel, -7, -16, 2, 7);
    rect(ctx, P.blue, -8, -14, 4, 4);
    rect(ctx, P.mint, -7, -14, 2, 3);
    rect(ctx, P.cream, -8, -17, 4, 1);
    diamond(ctx, P.paper, -1, -7, 7, 3);
    rect(ctx, P.red, 8, -8, 2, 2);
  },
  reactor(ctx, v, time) {
    block(ctx, 0, 1, 27, 14, 4, P.slate, P.dark, P.ink);
    block(ctx, 0, -4, 20, 10, 23, P.light, P.deepTeal, P.dark);
    poly(ctx, P.teal, [[-8, -25], [-1, -21], [-1, -7], [-8, -11]]);
    poly(ctx, '#6ac8b1', [[-6, -22], [-2, -20], [-2, -9], [-6, -11]]);
    rect(ctx, P.mint, -5, -20, 2, 8);
    block(ctx, 0, -22, 23, 11, 4, P.cream, P.ochre, P.slate);
    block(ctx, 0, -6, 23, 11, 3, P.steel, P.dark, P.ink);
    diamond(ctx, P.deepTeal, 0, -27, 12, 6);
    diamond(ctx, blink(time, v, 800) ? P.mint : P.teal, 0, -27, 7, 3);
    rect(ctx, P.amber, 4, -15, 2, 2);
    rect(ctx, P.ink, 8, -16, 2, 7);
    rect(ctx, P.ochre, -11, -1, 3, 2);
  },
  cooler(ctx, v, time) {
    block(ctx, 0, 1, 23, 12, 19, P.light, P.steel, P.slate);
    diamond(ctx, P.dark, 0, -18, 17, 8);
    diamond(ctx, P.ink, 0, -18, 12, 6);
    const spin = blink(time, v, 220);
    diamond(ctx, P.steel, 0, -18, spin ? 11 : 5, spin ? 3 : 6);
    rect(ctx, P.light, -1, -19, 2, 2);
    for (let i = 0; i < 4; i++) poly(ctx, P.dark, [[-9, -14 + i * 3], [-2, -10 + i * 3], [-2, -9 + i * 3], [-9, -13 + i * 3]]);
    rect(ctx, P.blue, 4, -11, 2, 6);
    rect(ctx, P.mint, 7, -8, 1, 2);
  },
  bed(ctx, v) {
    block(ctx, 0, 0, 27, 14, 4, P.ochre, '#96774e', P.dark);
    block(ctx, 0, -3, 25, 13, 3, P.paper, P.light, P.slate);
    poly(ctx, P.cream, [[-12, -7], [0, -13], [0, -19], [-12, -13]]);
    poly(ctx, P.ochre, [[0, -13], [1, -13], [1, -19], [0, -19]]);
    poly(ctx, v % 2 ? P.teal : '#789eb3', [[-7, -7], [5, -13], [12, -9], [0, -3]]);
    poly(ctx, v % 2 ? P.deepTeal : '#537889', [[0, -3], [12, -9], [12, -6], [0, 0]]);
    diamond(ctx, P.paper, -5, -11, 11, 5);
    diamond(ctx, P.light, -5, -10, 8, 2);
  },
  sofa(ctx, v) {
    const main = v % 2 ? '#b68261' : P.teal;
    const dark = v % 2 ? '#855d4e' : P.deepTeal;
    block(ctx, 0, 1, 26, 12, 6, main, dark, P.dark);
    poly(ctx, dark, [[-13, -5], [0, -11], [0, -18], [-13, -12]]);
    poly(ctx, main, [[-11, -7], [0, -12], [0, -16], [-11, -11]]);
    poly(ctx, P.light, [[-9, -7], [-4, -10], [-1, -8], [-6, -5]]);
    poly(ctx, main, [[-4, -5], [5, -9], [10, -7], [1, -2]]);
    block(ctx, -10, -1, 6, 4, 8, main, dark, P.dark);
    block(ctx, 10, -2, 6, 4, 8, main, dark, P.dark);
    rect(ctx, P.ink, -9, 4, 2, 3);
    rect(ctx, P.ink, 8, 3, 2, 3);
  },
  table(ctx, v) {
    block(ctx, 0, 0, 5, 3, 9, P.ochre, '#8d6e48', P.dark);
    diamond(ctx, P.dark, 0, 2, 13, 6);
    block(ctx, 0, -7, 24, 12, 3, P.cream, P.ochre, '#967f56');
    diamond(ctx, P.paper, -3, -11, 7, 4);
    rect(ctx, P.red, 3, -14, 2, 4);
    rect(ctx, P.paper, 3, -14, 2, 1);
    if (v % 2) plant(ctx, 0, -13);
  },
  plant(ctx, v) { plant(ctx, 0, 0, v % 2 === 0); },
  tank(ctx, v, time) {
    block(ctx, 0, 1, 22, 11, 4, P.slate, P.dark, P.ink);
    block(ctx, 0, -3, 17, 9, 25, P.blue, P.deepTeal, '#285961');
    poly(ctx, '#71baa9', [[-7, -26], [-1, -23], [-1, -4], [-7, -7]]);
    poly(ctx, '#93d5b7', [[-6, -24], [-4, -23], [-4, -8], [-6, -9]]);
    rect(ctx, P.teal, -2, -20, 2, 10);
    block(ctx, 0, -26, 20, 10, 3, P.light, P.steel, P.slate);
    for (let i = 0; i < 3; i++) {
      const bubbleY = -7 - mod(Math.floor((Number(time) || 0) / 250) + i * 6 + v, 16);
      rect(ctx, P.mint, -5 + i, bubbleY, 1, 1);
    }
    rect(ctx, P.amber, 5, -12, 2, 3);
  },
  robot(ctx, v, time) {
    const step = blink(time, v, 350) ? 1 : 0;
    rect(ctx, P.ink, -5, -1 + step, 4, 4);
    rect(ctx, P.ink, 2, -2 - step, 4, 4);
    block(ctx, 0, -2, 13, 7, 9, P.cream, P.steel, P.slate);
    block(ctx, 0, -13, 10, 6, 7, P.paper, P.light, P.steel);
    rect(ctx, P.ink, -4, -18, 5, 3);
    rect(ctx, P.mint, -3, -17, 1, 1);
    rect(ctx, P.mint, -1, -17, 1, 1);
    rect(ctx, P.dark, -8, -11, 2, 7);
    rect(ctx, P.ochre, -9, -5, 3, 2);
    rect(ctx, P.dark, 7, -12, 2, 7);
    rect(ctx, P.ochre, 6, -7, 4, 2);
    rect(ctx, P.teal, -3, -8, 3, 2);
    rect(ctx, P.dark, 2, -24, 1, 4);
    rect(ctx, blink(time, v) ? P.amber : P.red, 1, -25, 3, 2);
  },
  bookcase(ctx, v) {
    block(ctx, 0, 0, 23, 11, 25, P.ochre, '#7c6248', '#594f42');
    poly(ctx, P.ink, [[-10, -24], [-1, -20], [-1, 3], [-10, -1]]);
    const colors = [P.cream, P.teal, P.red, P.blue, P.amber];
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 4; col++) {
        const yy = -22 + row * 8 + Math.floor(col / 2);
        rect(ctx, colors[mod(col + row + v, colors.length)], -9 + col * 2, yy, 1, 5);
      }
      poly(ctx, P.ochre, [[-10, -17 + row * 8], [-1, -13 + row * 8], [-1, -12 + row * 8], [-10, -16 + row * 8]]);
    }
    poly(ctx, '#907450', [[2, -20], [9, -24], [9, -2], [2, 2]]);
  },
  terminal(ctx, v, time) {
    block(ctx, 0, 1, 18, 9, 15, P.steel, P.slate, P.dark);
    block(ctx, 0, -13, 21, 10, 6, P.light, P.steel, P.slate);
    poly(ctx, P.ink, [[-8, -19], [0, -23], [7, -20], [-1, -16]]);
    poly(ctx, P.teal, [[-6, -19], [0, -22], [5, -20], [-1, -17]]);
    rect(ctx, P.mint, -3, -20, 4, 1);
    rect(ctx, P.mint, -3, -18, 2, 1);
    rect(ctx, blink(time, v, 650) ? P.amber : P.ochre, -7, -14, 2, 2);
    rect(ctx, P.ink, -5, -8, 3, 4);
    rect(ctx, P.blue, -4, -7, 1, 2);
  },
  solar(ctx) {
    rect(ctx, P.slate, -8, -6, 2, 10);
    rect(ctx, P.slate, 9, -6, 2, 9);
    poly(ctx, P.light, [[-14, -12], [3, -20], [15, -11], [-2, -3]]);
    poly(ctx, '#335d7b', [[-12, -12], [3, -19], [13, -11], [-2, -4]]);
    poly(ctx, P.blue, [[-12, -12], [3, -19], [3, -18], [-12, -11]]);
    for (let i = 0; i < 3; i++) poly(ctx, P.slate, [[-8 + i * 5, -14 - i * 2], [-7 + i * 5, -14 - i * 2], [3 + i * 5, -7 - i * 2], [2 + i * 5, -7 - i * 2]]);
    poly(ctx, P.blue, [[-7, -8], [8, -15], [9, -14], [-6, -7]]);
  },
  elevator(ctx, v, time) {
    block(ctx, 0, 0, 29, 15, 30, P.light, P.slate, P.dark);
    poly(ctx, P.cream, [[-13, -29], [-1, -23], [-1, 6], [-13, 0]]);
    poly(ctx, P.dark, [[-11, -24], [-3, -20], [-3, 4], [-11, 0]]);
    poly(ctx, P.steel, [[-10, -23], [-7, -21], [-7, 1], [-10, 0]]);
    poly(ctx, P.slate, [[-6, -21], [-4, -20], [-4, 3], [-6, 2]]);
    rect(ctx, P.mint, -9, -27, 3, 1);
    rect(ctx, P.ink, 2, -16, 3, 6);
    rect(ctx, blink(time, v, 1300) ? P.amber : P.teal, 3, -15, 1, 1);
    rect(ctx, P.mint, 3, -12, 1, 1);
    diamond(ctx, P.ochre, 0, 5, 25, 8);
    poly(ctx, P.cream, [[-11, 3], [-3, 7], [-2, 6], [-10, 2]]);
  },
  crystal(ctx, v, time) {
    block(ctx, 0, 0, 21, 11, 5, P.slate, P.dark, P.ink);
    diamond(ctx, P.teal, 0, -5, 17, 8);
    poly(ctx, P.deepTeal, [[-1, -32], [-9, -18], [-6, -8], [0, -5], [7, -10], [8, -22]]);
    poly(ctx, P.mint, [[-1, -32], [-8, -18], [0, -15], [3, -23]]);
    poly(ctx, '#5bbbb0', [[-1, -32], [3, -23], [8, -22]]);
    poly(ctx, P.teal, [[0, -15], [3, -23], [8, -22], [7, -10], [0, -5]]);
    poly(ctx, P.blue, [[-8, -18], [0, -15], [0, -5], [-6, -8]]);
    if (blink(time, v, 1600)) { rect(ctx, P.paper, -3, -25, 1, 3); rect(ctx, P.paper, -4, -24, 3, 1); }
  },
  microscope(ctx, v, time) {
    block(ctx, 0, 1, 22, 11, 8, P.cream, P.light, P.slate);
    diamond(ctx, P.dark, 0, -10, 12, 6);
    rect(ctx, P.steel, 2, -22, 3, 13);
    rect(ctx, P.paper, -2, -24, 6, 4);
    rect(ctx, P.slate, -4, -25, 4, 3);
    rect(ctx, P.dark, -5, -24, 2, 2);
    rect(ctx, P.steel, -2, -20, 2, 5);
    diamond(ctx, P.dark, -1, -13, 8, 4);
    rect(ctx, P.blue, -2, -14, 2, 1);
    rect(ctx, P.ochre, 5, -18, 2, 2);
    rect(ctx, blink(time, v) ? P.mint : P.teal, -6, -5, 2, 1);
  },
  lamp(ctx, v, time) {
    diamond(ctx, P.dark, 0, 1, 10, 5);
    rect(ctx, P.slate, -1, -27, 2, 28);
    rect(ctx, P.ochre, 0, -26, 1, 25);
    block(ctx, 0, -25, 12, 6, 4, P.cream, P.amber, P.ochre);
    diamond(ctx, P.paper, 0, -25, 8, 4);
    rect(ctx, P.paper, -3, -26, 6, 2);
  },
};

export const propKinds = Object.freeze(Object.keys(renderers));

/** Draw one prop without changing caller transform, alpha, style, or smoothing. */
export function drawProp(ctx, kind, x, y, variant = 0, time = 0) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  shadow(ctx, kind === 'lamp' ? 11 : 26, kind === 'lamp' ? 5 : 12);
  const renderer = renderers[kind];
  if (renderer) renderer(ctx, Math.floor(mod(variant, 10000)), time);
  else block(ctx, 0, 0, 20, 10, 10, P.cream, P.ochre, P.dark);
  ctx.restore();
}

/** Person feet sit at x,y. Direction accepts N/E/S/W or an angle in radians. */
export function drawPerson(ctx, x, y, person = {}, time = 0) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  const numericSeed = Number(person.seed ?? person.id);
  const seed = Number.isFinite(numericSeed) ? Math.abs(numericSeed) : String(person.id || 'person').split('').reduce((a, c) => a + c.charCodeAt(0), 0);
  const skin = ['#ebc296', '#c58d6b', '#996344', '#754e3e'][mod(seed, 4)];
  const hair = ['#443e37', '#79573c', '#bc945d', '#d6d1bf', '#222f32'][mod(Math.floor(seed / 3), 5)];
  const coats = { scientist: P.paper, researcher: P.paper, engineer: P.amber, technician: P.teal, resident: P.blue, director: P.cream, security: P.slate, founder: P.cream };
  const coat = typeof person.color === 'string' ? person.color : (coats[person.role] || [P.paper, P.teal, P.amber][mod(seed, 3)]);
  const walking = person.moving !== false && person.state !== 'working' && person.state !== 'resting';
  const step = walking && blink(time, seed / 3, 180) ? 1 : 0;
  const direction = person.direction;
  const back = direction === 'N' || direction === 'north' || direction === 'NW' || (typeof direction === 'number' && direction < -0.5);
  const right = direction === 'E' || direction === 'east' || direction === 'NE' || (typeof direction === 'number' && Math.cos(direction) > 0);
  diamond(ctx, '#15323866', 1, 0, 9, 4);
  rect(ctx, P.ink, -3, -3 + step, 2, 4 - step);
  rect(ctx, P.ink, 1, -3 - step, 2, 4);
  rect(ctx, P.dark, -2, -5, 4, 3);
  rect(ctx, coat, -3, -11, 6, 7);
  rect(ctx, coat, -4, -10 + step, 1, 4);
  rect(ctx, coat, 3, -10 - step, 1, 4);
  rect(ctx, skin, -4, -6 + step, 1, 2);
  rect(ctx, skin, 3, -6 - step, 1, 2);
  rect(ctx, skin, -2, -16, 4, 5);
  rect(ctx, hair, -2, -17, 4, 2);
  rect(ctx, hair, right ? -3 : 2, -16, 1, 3);
  if (back) {
    rect(ctx, hair, -2, -16, 4, 4);
    rect(ctx, P.light, -1, -10, 2, 1);
  } else {
    rect(ctx, P.ink, right ? 1 : -2, -14, 1, 1);
    rect(ctx, P.light, 0, -10, 1, 5);
    rect(ctx, P.teal, -2, -9, 1, 2);
    rect(ctx, P.paper, -2, -9, 1, 1);
  }
  if (person.role === 'founder' || person.role === 'director') rect(ctx, P.amber, 3, -7 - step, 2, 1);
  ctx.restore();
}

/** A compact sculptural tree suitable for gardens or the surface campus. */
export function drawTree(ctx, x, y, variant = 0) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  const v = mod(variant, 3);
  shadow(ctx, 30, 14);
  rect(ctx, '#695344', -2, -21, 4, 22);
  rect(ctx, '#a67e53', -2, -17, 1, 17);
  poly(ctx, '#695344', [[0, -11], [-6, -17], [-6, -21], [1, -16]]);
  poly(ctx, '#695344', [[0, -13], [5, -20], [7, -20], [2, -11]]);
  const dark = ['#326c61', '#3c7763', '#597556'][v];
  const mid = ['#4c9273', '#6b9e71', '#89a563'][v];
  const light = ['#77b88a', '#9abd80', '#bac382'][v];
  poly(ctx, dark, [[-12, -16], [-15, -24], [-9, -31], [0, -35], [10, -30], [15, -22], [11, -15], [1, -11]]);
  poly(ctx, mid, [[-14, -24], [-9, -31], [0, -35], [10, -30], [12, -23], [3, -19], [-5, -20]]);
  poly(ctx, light, [[-10, -27], [-5, -32], [1, -34], [7, -30], [4, -26], [-2, -25]]);
  poly(ctx, mid, [[-11, -17], [-8, -22], [-1, -23], [3, -18], [-2, -14]]);
  rect(ctx, '#bdd79b', -6, -29, 3, 1);
  rect(ctx, light, 6, -22, 3, 2);
  rect(ctx, dark, -8, -23, 3, 2);
  rect(ctx, dark, 4, -16, 3, 1);
  ctx.restore();
}

/** Low underground stone outcrop, confined to a 30 x 16 ground footprint. */
export function drawRock(ctx, x, y, variant = 0) {
  ctx.save();
  ctx.translate(Math.round(x), Math.round(y));
  const v = Math.floor(mod(variant, 3));
  const rise = [0, -3, 3][v];
  diamond(ctx, '#182a2966', 0, 1, 30, 14);
  poly(ctx, '#243732', [[-14, -1], [-9, 4], [1, 7], [13, 1], [11, -5], [0, -8], [-9, -5]]);
  poly(ctx, '#34443e', [[-13, -8 + rise], [-5, -5 + rise], [-1, 5], [-8, 3], [-13, -1]]);
  poly(ctx, '#243732', [[-5, -5 + rise], [4, -7 + rise], [12, -12 + rise], [12, 0], [1, 6], [-1, 5]]);
  poly(ctx, '#47554b', [[-13, -8 + rise], [-9, -15 + rise], [0, -19 + rise], [7, -16 + rise], [12, -12 + rise], [4, -7 + rise], [-5, -5 + rise]]);
  poly(ctx, '#596456', [[-9, -15 + rise], [0, -19 + rise], [5, -16 + rise], [1, -12 + rise], [-7, -10 + rise], [-12, -9 + rise]]);
  poly(ctx, '#3a4942', [[1, -12 + rise], [5, -16 + rise], [7, -16 + rise], [12, -12 + rise], [4, -7 + rise]]);
  poly(ctx, '#34443e', [[-7, -10 + rise], [1, -12 + rise], [4, -7 + rise], [-5, -5 + rise]]);
  poly(ctx, '#47554b', [[4, -7 + rise], [8, -9 + rise], [8, 0], [2, 3]]);
  poly(ctx, '#786e4e', [[-8, -14 + rise], [-4, -15 + rise], [-5, -13 + rise], [-9, -11 + rise]]);
  rect(ctx, '#968456', -7, -13 + rise, 2, 1);
  poly(ctx, '#655f47', [[-9, -5 + rise], [-7, -4 + rise], [-5, 1], [-7, 0]]);
  rect(ctx, '#243732', -2, -16 + rise, 1, 3);
  rect(ctx, '#34443e', 7, -11 + rise, 2, 1);
  if (v === 1) {
    poly(ctx, '#34443e', [[-13, 1], [-11, -4], [-6, -4], [-3, 1], [-7, 4]]);
    poly(ctx, '#596456', [[-13, 1], [-11, -4], [-8, -5], [-6, -4], [-8, 0]]);
    poly(ctx, '#47554b', [[-8, 0], [-6, -4], [-3, 1], [-7, 4]]);
  } else {
    poly(ctx, '#34443e', [[8, 3], [10, -2], [13, -2], [14, 1], [11, 4]]);
    poly(ctx, '#596456', [[8, 3], [10, -2], [12, -3], [13, -2], [11, 1]]);
    rect(ctx, '#786e4e', 11, 0, 1, 1);
  }
  ctx.restore();
}
