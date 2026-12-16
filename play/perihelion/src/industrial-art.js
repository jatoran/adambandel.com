import { px, shape, stroke, text, glow } from './pixel-art.js';
export { px, shape, stroke, text, glow };
export const hash = (x, y = 0) => {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return n - Math.floor(n);
};
export function panel(c, x, y, w, h, color = '#526672', accent = '#9daeb3') {
  px(c, x + 5, y + 9, w, h, '#030b13aa');
  px(c, x, y, w, h, '#152a36');
  px(c, x, y, w, h - 6, color);
  px(c, x + 2, y + 2, w - 4, 3, accent);
  px(c, x + 3, y + h - 8, w - 6, 2, '#071c2b70');
  if (w > 24 && h > 20) {
    for (const xx of [x + 5, x + w - 7])
      for (const yy of [y + 8, y + h - 12]) {
        px(c, xx, yy, 2, 2, '#172d3a');
        px(c, xx, yy, 1, 1, '#c1cbc3');
      }
  }
}
export function stripes(c, x, y, w, h, color = '#d2ac67') {
  px(c, x, y, w, h, '#293640');
  c.save();
  c.beginPath();
  c.rect(x, y, w, h);
  c.clip();
  for (let i = -h; i < w + h; i += 16)
    shape(
      c,
      [
        [x + i, y],
        [x + i + 7, y],
        [x + i + 7 + h, y + h],
        [x + i + h, y + h],
      ],
      color
    );
  c.restore();
}
export function container(c, x, y, commodity = 'ore', scale = 1) {
  const colors = {
    ore: '#a4866c',
    alloy: '#bec2b4',
    parts: '#d2a66c',
    fuel: '#8badc4',
    coolant: '#6facab',
    food: '#9bb977',
    waste: '#968397',
  };
  c.save();
  c.translate(Math.round(x), Math.round(y));
  c.scale(scale, scale);
  panel(c, -15, -10, 30, 20, colors[commodity], '#d8d7b788');
  for (let i = 0; i < 5; i++) px(c, -11 + i * 5, -5, 2, 10, '#17293950');
  px(c, -3, -7, 7, 3, '#d8decc');
  px(c, -1, -6, 2, 1, '#365465');
  c.restore();
}
export function tree(c, x, y, size = 1, pink = false) {
  c.save();
  c.translate(x, y);
  c.scale(size, size);
  panel(c, -20, 5, 40, 26, '#5a6a63', '#9aa991');
  px(c, -3, -20, 6, 32, '#89785e');
  stroke(
    c,
    [
      [0, -5],
      [-15, -21],
    ],
    '#8b8060',
    4
  );
  stroke(
    c,
    [
      [0, -10],
      [15, -26],
    ],
    '#8b8060',
    3
  );
  for (let i = 0; i < 34; i++) {
    const xx = Math.sin(i * 7.13) * 25,
      yy = Math.cos(i * 2.71) * 21;
    px(
      c,
      xx - 6,
      yy - 34,
      12,
      9,
      (pink ? ['#6a506b', '#99708b', '#c38ea9', '#e1b1bf'] : ['#365d52', '#56836a', '#85a77c', '#b4c28a'])[
        i % 4
      ]
    );
  }
  c.restore();
}
export function machine(c, d) {
  const { x, y, w, h, type } = d,
    v = d.variant || 0;
  if (type === 'partition') {
    panel(c, x, y, w, h, '#8e8b96', '#b7b2b3');
    return;
  }
  if (type === 'tree') {
    tree(c, x + w / 2, y + h / 2, 1.2, v === 3);
    return;
  }
  if (type === 'pond') {
    panel(c, x - 5, y - 5, w + 10, h + 10, '#627a77', '#a5c1ac');
    px(c, x, y, w, h, '#2d6770');
    for (let i = 0; i < 25; i++) {
      const xx = x + hash(i, 2) * w,
        yy = y + hash(i, 4) * h;
      px(c, xx, yy, 12, 2, '#87b6aa');
    }
    for (let i = 0; i < 7; i++)
      px(c, x + hash(i, 11) * w, y + hash(i, 12) * h, 8, 4, i % 2 ? '#dcad77' : '#c8d5b0');
    return;
  }
  if (type === 'cabin') {
    px(c, x - 6, y - 6, w + 12, h + 12, ['#4b465b', '#524b57', '#4a5358'][v % 3]);
    for (let i = 0; i < h; i += 8) px(c, x - 5, y + i, w + 10, 1, '#82708430');
    px(c, x + 20, y + 56, 74, 36, ['#90757555', '#80969244', '#bd957944'][v % 3]);
    for (let i = 0; i < 6; i++) px(c, x + 22, y + 58 + i * 6, 70, 1, '#c2ac9844');
    panel(c, x + 6, y + 4, 32, 48, '#a398b8', '#d3c1bf');
    px(c, x + 8, y + 10, 28, 9, '#ded3c2');
    px(c, x + 8, y + 24, 28, 22, ['#8a9aaa', '#a190b1', '#aa9b82'][v % 3]);
    panel(c, x + 62, y + 6, 40, 19, '#726b69', '#b2a395');
    px(c, x + 74, y, 15, 10, '#193540');
    px(c, x + 76, y + 2, 11, 6, '#76b2bd');
    panel(c, x + 73, y + 67, 31, 18, '#b0957c', '#d0b29c');
    panel(c, x + 30, y + 62, 22, 22, '#8d827a', '#b4ad94');
    tree(c, x + 14, y + 94, 0.35, v % 4 === 0);
    px(c, x + 51, y + 99, 30, 4, '#c7a870');
    panel(c, x + 42, y - 4, 13, 19, '#b6b8a3', '#ddceb4');
    px(c, x + 44, y - 1, 9, 12, ['#638b98', '#be947b', '#9aaa7e'][v % 3]);
    for (let j = 0; j < 4; j++)
      px(c, x + 94 + j * 3, y + 38, 2, 10, ['#9db7ab', '#c2a487', '#9c92b3'][j % 3]);
    px(c, x + 92, y + 49, 16, 3, '#bba684');
    text(c, `${Math.floor(x / 16) % 99}-${Math.floor(y / 16) % 9}`, x + 9, y + 122, '#bcb69f', 6);
    return;
  }
  if (type === 'growbed') {
    panel(c, x, y, w, h, '#506b60', '#9bb29a');
    px(c, x + 5, y + 8, w - 10, h - 19, '#334c42');
    for (let row = 0; row < 3; row++)
      for (let i = 0; i < 6; i++) {
        px(c, x + 10 + i * 11, y + 13 + row * 12, 7, 7, ['#6e9661', '#9db56b', '#c0cc82'][row]);
        px(c, x + 12 + i * 11, y + 11 + row * 12, 3, 3, '#cedd95');
      }
    px(c, x + 3, y + 7, 2, h - 16, '#93c7b4');
    px(c, x - 3, y - 10, w + 6, 4, '#6c8b85');
    px(c, x + 4, y - 9, w - 8, 2, '#dcdfb2');
    return;
  }
  if (type === 'rack') {
    panel(c, x, y, w, h, '#4b6166', '#afb7a3');
    for (let row = 0; row < 2; row++) {
      for (let i = 0; i < 3; i++)
        container(
          c,
          x + 14 + i * 25,
          y + 15 + row * 26,
          ['ore', 'parts', 'coolant', 'food'][Math.floor(v + row + i) % 4],
          0.7
        );
      px(c, x - 3, y + 25 + row * 26, w + 6, 4, '#a38e69');
    }
    for (const xx of [x, x + w - 4]) px(c, xx, y - 8, 4, h + 4, '#bdac80');
    return;
  }
  if (type === 'core') {
    panel(c, x, y, w, h, '#435b6c', '#afbec6');
    stripes(c, x, y + h - 8, w, 8);
    for (const xx of [x + 8, x + w - 22]) panel(c, xx, y + 17, 14, h - 42, '#7a919c', '#c0ced2');
    shape(
      c,
      [
        [x + 32, y + 10],
        [x + w - 32, y + 10],
        [x + w - 20, y + 38],
        [x + w - 20, y + h - 38],
        [x + w - 34, y + h - 20],
        [x + 34, y + h - 20],
        [x + 20, y + h - 38],
        [x + 20, y + 38],
      ],
      '#21384d'
    );
    for (let j = 0; j < 8; j++) {
      px(c, x + 27, y + 28 + j * 10, w - 54, 3, '#6b8fa1');
      px(c, x + 48, y + 27 + j * 10, w - 96, 5, '#a1dacf');
    }
    panel(c, x + w / 2 - 23, y + h / 2 - 24, 46, 42, '#203d51', '#629baf');
    px(c, x + w / 2 - 13, y + h / 2 - 16, 26, 22, '#83c7d2');
    text(c, `H${d.core + 1}`, x + w / 2, y + h - 27, '#ccdee1', 9);
    return;
  }
  if (type === 'bench') {
    panel(c, x, y + 14, w, 22, '#928976', '#c9b897');
    for (let i = 0; i < 6; i++) px(c, x + 5 + i * 12, y + 16, 2, 15, '#665e50');
    return;
  }
  if (type === 'stall') {
    panel(c, x, y + 16, w, h - 16, '#716563', '#bca58e');
    for (let i = 0; i < 5; i++) {
      px(c, x + i * 16, y - 3, 16, 18, i % 2 ? '#a56c64' : '#d4af8b');
      panel(c, x + 7 + i * 13, y + 26, 9, 10, ['#a3b575', '#b18f73', '#bfb498'][i % 3]);
    }
    px(c, x + 5, y + h - 11, w - 10, 3, '#d7b778');
    return;
  }
  if (type === 'suit') {
    panel(c, x, y, w, h, '#607382', '#a3b3b9');
    for (let i = 0; i < 3; i++) {
      px(c, x + 8 + i * 24, y + 13, 17, 35, '#d2caba');
      px(c, x + 11 + i * 24, y + 17, 11, 8, '#658b9e');
      px(c, x + 12 + i * 24, y + 33, 9, 10, '#ada999');
    }
    return;
  }
  if (type === 'tank' || type === 'pump' || type === 'capacitor' || type === 'exchanger') {
    panel(c, x, y + 8, w, h - 8, '#455e6b', '#829caa');
    for (let i = 0; i < 3; i++) {
      const xx = x + 8 + (i * (w - 16)) / 3;
      panel(c, xx, y + 3, (w - 22) / 3, h - 17, type === 'tank' ? '#779083' : '#8699a2', '#bfd0ce');
      for (let yy = 10; yy < h - 20; yy += 9) px(c, xx + 2, y + yy, (w - 32) / 3, 2, '#4b6571');
    }
    px(c, x + 5, y + h - 10, w - 10, 4, '#8cc1bd');
    return;
  }
  if (type === 'medpod') {
    panel(c, x, y, w, h, '#789796', '#c1d1c4');
    panel(c, x + 10, y + 9, w - 20, h - 23, '#315965', '#8dc6c8');
    px(c, x + 20, y + 17, w - 40, h - 40, '#a4c5bc');
    px(c, x + w - 14, y + 15, 6, 19, '#8be2c2');
    return;
  }
  if (type === 'scrap') {
    for (let i = 0; i < 14; i++) {
      const xx = x + hash(i, v) * w,
        yy = y + hash(i, v + 20) * h;
      panel(c, xx, yy, 8 + hash(i, 4) * 24, 5 + hash(i, 6) * 13, ['#877b74', '#667578', '#a9a190'][i % 3]);
    }
    return;
  }
  if (type === 'scaffold') {
    stroke(
      c,
      [
        [x, y + h],
        [x, y],
        [x + w, y],
        [x + w, y + h],
      ],
      '#ab9873',
      5
    );
    stroke(
      c,
      [
        [x, y],
        [x + w, y + h],
        [x + w, y],
        [x, y + h],
      ],
      '#786b52',
      3
    );
    stripes(c, x - 4, y + h - 10, w + 8, 7);
    return;
  }
  panel(c, x, y, w, h, '#526874', '#9faead');
  panel(c, x + 8, y + 9, w - 16, h * 0.4, '#233d4f', '#7193a0');
  px(c, x + 13, y + 14, w - 26, h * 0.23, type === 'fabricator' ? '#d59b68' : '#6dadaf');
  for (let i = 0; i < 6; i++) px(c, x + 9 + i * 10, y + h - 15, 4, 3, i % 2 ? '#d2c394' : '#88baa9');
  if (type === 'fabricator') {
    stripes(c, x, y + h - 8, w, 6);
    px(c, x - 4, y + 12, 8, h - 20, '#c1bda2');
    px(c, x + w - 4, y + 12, 8, h - 20, '#c1bda2');
  }
}
export function freighter(c, s, time, { wreck = false, build = 1, damage = 0 } = {}) {
  const L = s.length || 480,
    W = s.width || 170;
  c.save();
  c.translate(Math.round(s.x), Math.round(s.y));
  shape(
    c,
    [
      [0, -W * 0.23],
      [L * 0.14, -W * 0.5],
      [L * 0.89, -W * 0.5],
      [L, -W * 0.32],
      [L, W * 0.32],
      [L * 0.89, W * 0.5],
      [L * 0.14, W * 0.5],
      [0, W * 0.23],
    ],
    '#050d1acc'
  );
  if (build < 0.95) {
    for (let x = 40; x < L - 30; x += 38) {
      px(c, x, -W * 0.38, 9, W * 0.76, '#857d69');
      stroke(
        c,
        [
          [x, -W * 0.36],
          [x + 34, W * 0.36],
        ],
        '#c0ae85',
        3
      );
    }
    px(c, 20, -9, L - 20, 18, '#b6b2a0');
  }
  const hull = Math.max(0.12, build);
  c.save();
  c.beginPath();
  c.rect(0, -W, L * hull, W * 2);
  c.clip();
  shape(
    c,
    [
      [0, -W * 0.2],
      [L * 0.12, -W * 0.46],
      [L * 0.86, -W * 0.46],
      [L * 0.98, -W * 0.27],
      [L * 0.98, W * 0.27],
      [L * 0.86, W * 0.46],
      [L * 0.12, W * 0.46],
      [0, W * 0.2],
    ],
    wreck ? '#6d6c68' : s.color || '#9badb3'
  );
  shape(
    c,
    [
      [8, -W * 0.18],
      [L * 0.14, -W * 0.42],
      [L * 0.86, -W * 0.42],
      [L * 0.9, -W * 0.28],
      [L * 0.17, -W * 0.28],
      [21, -W * 0.11],
    ],
    '#d7d1b966'
  );
  px(c, L * 0.18, -W * 0.27, L * 0.65, W * 0.54, '#354b58');
  for (let x = L * 0.21; x < L * 0.78; x += 48) {
    panel(c, x, -W * 0.24, 40, W * 0.48, wreck ? '#797268' : '#697a7e', '#b1b8a8');
    for (let yy = -W * 0.18; yy < W * 0.18; yy += 12) px(c, x + 5, yy, 30, 2, '#34475166');
  }
  for (const side of [-1, 1]) {
    panel(c, L * 0.32, side * W * 0.37 - 7, L * 0.42, 14, '#475e68', '#a5b7b7');
    px(c, L * 0.33, side * W * 0.37 - 4, L * 0.39, 2, '#cbbca0');
    panel(c, L * 0.83, side * W * 0.32 - 16, L * 0.21, 32, '#667a85', '#c1c7bb');
    for (let k = 0; k < 5; k++) px(c, L * 0.9 + k * 9, side * W * 0.32 - 12, 4, 23, '#334b60');
    if (!wreck) {
      px(c, L * 1.035, side * W * 0.32 - 10, 8, 18, '#7ecde0');
      px(c, L * 1.05, side * W * 0.32 - 6, 8 + Math.sin(time * 20) * 4, 10, '#beded9');
    }
  }
  panel(c, 19, -W * 0.19, L * 0.13, W * 0.38, '#607c8a', '#c2cdca');
  px(c, 26, -W * 0.15, L * 0.075, 7, wreck ? '#372d29' : '#a6dde0');
  px(c, 26, W * 0.15 - 7, L * 0.075, 5, '#54768a');
  panel(c, L * 0.16, -14, L * 0.69, 28, '#adb2a3', '#d8d7c1');
  px(c, L * 0.21, -4, L * 0.6, 4, '#475b65');
  for (let i = 0; i < 8; i++) px(c, L * 0.19 + i * L * 0.08, -10, 2, 20, '#697a79');
  if (!wreck)
    for (let i = 0; i < 8; i++) {
      px(c, L * 0.27 + i * 26, -W * 0.44, 10, 3, '#e3c899');
      px(c, L * 0.27 + i * 26, W * 0.43, 10, 3, '#91c5c6');
    }
  // Tankers, container carriers and survey hulls retain a common industrial keel.
  const variant = (s.name || s.vessel || '').length % 3;
  if (!wreck && build > 0.85 && variant === 0) {
    for (let j = 0; j < 4; j++) {
      const x = L * 0.24 + j * L * 0.13;
      panel(c, x, -W * 0.3, L * 0.1, W * 0.6, '#a4b6b6', '#d6d7c4');
      px(c, x + 5, -W * 0.27, L * 0.1 - 10, 5, '#c3cbc0');
      for (const yy of [-W * 0.19, W * 0.16]) px(c, x, yy, L * 0.1, 5, '#6f8893');
      px(c, x + L * 0.045, -W * 0.3, 3, W * 0.6, '#c5b687');
    }
  }
  if (!wreck && build > 0.85 && variant === 1) {
    for (let j = 0; j < 5; j++)
      for (const side of [-1, 1])
        container(
          c,
          L * 0.26 + j * L * 0.115,
          side * W * 0.19,
          ['ore', 'parts', 'coolant', 'alloy', 'food'][j],
          1.12
        );
  }
  if (!wreck && build > 0.85 && variant === 2) {
    panel(c, L * 0.34, -W * 0.22, L * 0.28, W * 0.44, '#adbcb9', '#d4ddc7');
    for (let i = 0; i < 7; i++) px(c, L * 0.36 + i * L * 0.035, -W * 0.15, L * 0.018, W * 0.3, '#405d75');
    panel(c, L * 0.65, -W * 0.3, L * 0.12, W * 0.6, '#98a6a3', '#c5c5b1');
  }
  if (s.stage >= 3 && s.stage <= 6) {
    const open = s.stage === 3 ? s.progress : s.stage === 6 ? 1 - s.progress : 1,
      hatchX = L * 0.39,
      hatchW = L * 0.23;
    panel(c, hatchX, -W * 0.18, hatchW, W * 0.36, '#172f3e', '#5f818a');
    px(c, hatchX + 5, -W * 0.13, hatchW - 10, W * 0.25, '#0f2532');
    for (const side of [-1, 1])
      panel(c, hatchX, side * W * 0.18 * open - W * 0.085, hatchW, W * 0.16, '#839796', '#c9cdb7');
    if (open > 0.8) {
      const count = s.stage === 4 ? Math.max(0, 8 - s.unloaded) : Math.min(8, s.exportsLoaded || 0);
      for (let i = 0; i < count; i++)
        container(
          c,
          hatchX + 15 + (i % 4) * 22,
          -10 + Math.floor(i / 4) * 20,
          s.manifest?.[i] || 'parts',
          0.6
        );
    }
  }
  if (wreck || damage > 0)
    for (let i = 0; i < Math.ceil(18 * (wreck ? 1 : damage)); i++) {
      const x = hash(i, 7) * L * 0.7 + L * 0.2,
        y = (hash(i, 17) - 0.5) * W * 0.7;
      shape(
        c,
        [
          [x, y - 13],
          [x + 16, y - 7],
          [x + 9, y + 11],
          [x - 12, y + 5],
        ],
        '#303137'
      );
      stroke(
        c,
        [
          [x - 12, y + 5],
          [x + 9, y + 11],
          [x + 16, y - 7],
        ],
        '#a1836c',
        2
      );
    }
  c.restore();
  if (!wreck && build > 0.8) text(c, s.name || s.vessel || 'ATLAS', L * 0.55, 8, '#dedec9', 9);
  c.restore();
}
export function smallCraft(c, x, y, angle, time, kind = 'tug', scale = 1) {
  c.save();
  c.translate(Math.round(x), Math.round(y));
  c.rotate(angle);
  c.scale(scale, scale);
  const color =
    {
      tug: '#deb472',
      miner: '#b6b497',
      shuttle: '#a6c9d3',
      patrol: '#829bbc',
      convoy: '#ad94b6',
      skiff: '#d1b580',
      repair: '#8ac9c7',
    }[kind] || '#bba481';
  shape(
    c,
    [
      [-21, -10],
      [5, -15],
      [25, -5],
      [25, 5],
      [5, 15],
      [-21, 10],
    ],
    '#1d3545'
  );
  shape(
    c,
    [
      [-17, -8],
      [5, -11],
      [23, -4],
      [23, 4],
      [5, 11],
      [-17, 8],
    ],
    color
  );
  px(c, 6, -5, 10, 10, '#426d87');
  px(c, 8, -4, 7, 2, '#a3d4d4');
  px(c, -26, -12, 11, 7, '#6f7a7b');
  px(c, -26, 5, 11, 7, '#6f7a7b');
  for (const yy of [-9, 8]) {
    px(c, -30, yy - 1, 6, 3, '#a4ddd9');
    px(c, -36 - Math.sin(time * 19) * 2, yy, 7, 1, '#71aaca');
  }
  px(c, -10, -6, 7, 12, '#697f89');
  if (kind === 'miner' || kind === 'repair') {
    for (const side of [-1, 1]) {
      stroke(
        c,
        [
          [0, side * 12],
          [18, side * 22],
          [33, side * 15],
        ],
        '#b7b18d',
        4
      );
      px(c, 30, side * 15 - 3, 8, 6, '#708d93');
    }
    if (kind === 'miner')
      shape(
        c,
        [
          [23, -3],
          [41, 0],
          [23, 3],
        ],
        '#c1c7b2'
      );
  }
  if (kind === 'patrol') {
    for (const side of [-1, 1]) {
      shape(
        c,
        [
          [-20, side * 9],
          [-27, side * 28],
          [9, side * 14],
        ],
        '#8aa4b5'
      );
      px(c, -26, side * 27, 6, 2, side < 0 ? '#d29279' : '#9ecaaa');
    }
  }
  if (kind === 'shuttle' || kind === 'convoy') {
    panel(c, -14, -7, 18, 14, color, '#c6d0c5');
    for (let i = 0; i < 3; i++) px(c, -11 + i * 5, -5, 3, 8, '#3a627e');
    for (const side of [-1, 1]) panel(c, -20, side * 16 - 4, 25, 8, '#708b98', '#bbc4b6');
  }
  c.restore();
}
export function sparks(c, x, y, time, strength = 1) {
  for (let i = 0; i < 12 * strength; i++) {
    const p = (time * 3 + i * 0.19) % 1;
    px(
      c,
      x + Math.sin(i * 7.2) * p * 33,
      y + Math.cos(i * 7.2) * p * 25,
      2,
      p < 0.2 ? 5 : 2,
      i % 3 ? '#e4c991' : '#d9faf1'
    );
  }
  glow(c, x, y, 42, '#97d8dd', 0.3);
}
function noise(x, y) {
  const ix = Math.floor(x),
    iy = Math.floor(y);
  let fx = x - ix,
    fy = y - iy;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  return (
    (hash(ix, iy) * (1 - fx) + hash(ix + 1, iy) * fx) * (1 - fy) +
    (hash(ix, iy + 1) * (1 - fx) + hash(ix + 1, iy + 1) * fx) * fy
  );
}
function fbm(x, y) {
  return (
    noise(x, y) * 0.5 + noise(x * 2, y * 2) * 0.25 + noise(x * 4, y * 4) * 0.15 + noise(x * 8, y * 8) * 0.1
  );
}
export function planetTexture() {
  const size = 520,
    result = document.createElement('canvas');
  result.width = result.height = size;
  const c = result.getContext('2d'),
    p = c.createImageData(size, size);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const nx = (x - size / 2) / (size * 0.488),
        ny = (y - size / 2) / (size * 0.488),
        rr = nx * nx + ny * ny;
      if (rr > 1) continue;
      const nz = Math.sqrt(1 - rr),
        lon = Math.atan2(nx, nz) * 2.7,
        lat = Math.asin(ny) * 3.2,
        n = fbm(lon * 2.2 + 9, lat * 2.2 + 9),
        cloud = fbm(lon * 3 + fbm(lon + 18, lat + 9) * 3, lat * 3 + Math.sin(lon * 2) * 0.7 + 22),
        light = Math.max(0, Math.min(1, nx * -0.5 + ny * -0.55 + nz * 0.65)),
        cc = Math.max(0, Math.min(0.96, (cloud - 0.49) * 5.3)),
        base = n > 0.58 ? [58, 106, 116] : n > 0.53 ? [38, 109, 140] : [23, 63 + n * 30, 109 + n * 44],
        rim = Math.pow(1 - nz, 5) * 0.6,
        k = (y * size + x) * 4;
      for (let i = 0; i < 3; i++)
        p.data[k + i] =
          (base[i] * (1 - cc) + [183, 208, 206][i] * cc) * (0.07 + light * 0.93) * (1 - rim) +
          [73, 139, 192][i] * rim +
          (hash(x, y) - 0.5) * 5;
      p.data[k + 3] = 255;
    }
  c.putImageData(p, 0, 0);
  return result;
}
