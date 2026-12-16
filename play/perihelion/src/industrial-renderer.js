import {
  TILE,
  COLS,
  ROWS,
  WIDTH,
  HEIGHT,
  SECTORS,
  DOCKS,
  DRYDOCKS,
  EXPANSIONS,
  AIRLOCKS,
  STOPS,
  center,
} from './megaworld.js';
import { crew } from './pixel-art.js';
import {
  px,
  shape,
  stroke,
  text,
  glow,
  panel,
  stripes,
  container,
  machine,
  freighter,
  smallCraft,
  sparks,
  planetTexture,
  hash,
} from './industrial-art.js';
import { SHIP_PHASES } from './industrial-sim.js';

const CHUNK = 512,
  clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const COLORS = {
  concourse: '#3a5059',
  port: '#3c4a51',
  factory: '#4c4a48',
  yard: '#3e4c56',
  salvage: '#434747',
  warehouse: '#414d51',
  reactor: '#35495a',
  coolant: '#354f58',
  garden: '#3b514b',
  habitat: '#4d475a',
  market: '#544b4e',
  waste: '#414e49',
  science: '#43495c',
  medical: '#455d5d',
  observatory: '#344d5b',
  airlock: '#46525b',
  control: '#3a5058',
  hangar: '#3d4b59',
  expansion: '#484c4d',
};
export class IndustrialRenderer {
  constructor(canvas, sim) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d', { alpha: false });
    this.sim = sim;
    this.camera = { x: 7890, y: 3630, zoom: 0.72, targetZoom: 0.72 };
    this.follow = null;
    this.selected = null;
    this.overlay = 'none';
    this.overview = false;
    this.cache = new Map();
    this.revision = -1;
    this.planet = planetTexture();
    this.destination = null;
    this.width = 0;
    this.height = 0;
    this.resize();
  }
  resize() {
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = this.width;
    this.canvas.height = this.height;
    this.ctx.imageSmoothingEnabled = false;
    this.centerX = (this.width - (this.width > 1050 ? 300 : 0)) / 2;
    this.centerY = this.height / 2 + 28;
    this.fitZoom = Math.min(
      (this.width - (this.width > 1050 ? 350 : 40)) / 10600,
      (this.height - 190) / 6900
    );
    if (this.overview) this.camera.targetZoom = this.fitZoom;
  }
  visible(x, y, w = 0, h = 0) {
    return (
      x + w > this.bounds.left && x < this.bounds.right && y + h > this.bounds.top && y < this.bounds.bottom
    );
  }
  screenToWorld(x, y) {
    return {
      x: (x - this.centerX) / this.camera.zoom + this.camera.x,
      y: (y - this.centerY) / this.camera.zoom + this.camera.y,
    };
  }
  worldToScreen(x, y) {
    return {
      x: (x - this.camera.x) * this.camera.zoom + this.centerX,
      y: (y - this.camera.y) * this.camera.zoom + this.centerY,
    };
  }
  focus(point, zoom = 0.95) {
    this.follow = null;
    this.overview = false;
    this.camera.x = point.x;
    this.camera.y = point.y;
    this.camera.targetZoom = zoom;
  }
  overviewMode() {
    this.follow = null;
    this.overview = true;
    this.camera.x = 5960;
    this.camera.y = 3960;
    this.camera.targetZoom = this.fitZoom;
  }
  followPlayer() {
    this.follow = 'player';
    this.overview = false;
    this.camera.targetZoom = 1.7;
  }
  background(time) {
    const c = this.ctx,
      w = this.width,
      h = this.height;
    c.fillStyle = '#080f1b';
    c.fillRect(0, 0, w, h);
    const nebula = c.createRadialGradient(w * 0.13, h * 0.7, 0, w * 0.13, h * 0.7, w * 0.85);
    nebula.addColorStop(0, '#32344066');
    nebula.addColorStop(0.55, '#16273933');
    nebula.addColorStop(1, '#080f1b00');
    c.fillStyle = nebula;
    c.fillRect(0, 0, w, h);
    for (let i = 0; i < 380; i++) {
      const x = (((hash(i, 12) * w - this.camera.x * 0.012) % w) + w) % w,
        y = (((hash(i, 13) * h - this.camera.y * 0.012) % h) + h) % h;
      px(c, x, y, i % 37 === 0 ? 2 : 1, 1, ['#8c9ba4', '#718798', '#b1b6b4', '#4b667b'][i % 4]);
    }
    const r = Math.max(w * 0.36, h * 0.62),
      x = w * 0.92 - this.camera.x * 0.013,
      y = h * 0.7 - this.camera.y * 0.008;
    glow(c, x, y, r * 1.07, '#245574', 0.18);
    c.save();
    c.translate(x, y);
    c.rotate(-0.35);
    c.globalAlpha = 0.91;
    c.drawImage(this.planet, -r, -r, r * 2, r * 2);
    c.restore();
  }
  makeChunk(cx, cy) {
    const key = `${cx}:${cy}`;
    if (this.cache.has(key)) {
      const cached = this.cache.get(key);
      this.cache.delete(key);
      this.cache.set(key, cached);
      return cached;
    }
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = CHUNK + 64;
    const c = canvas.getContext('2d');
    c.translate(32 - cx * CHUNK, 32 - cy * CHUNK);
    const w = this.sim.world;
    const minX = cx * 32 - 2,
      minY = cy * 32 - 2,
      maxX = minX + 36,
      maxY = minY + 36;
    for (let y = minY; y < maxY; y++)
      for (let x = minX; x < maxX; x++)
        if (w.hasFloor(x, y)) {
          px(c, x * 16 - 12, y * 16 - 14, 40, 49, '#040b1599');
          px(c, x * 16 - 7, y * 16 - 10, 30, 38, '#273947');
        }
    for (let y = minY; y < maxY; y++)
      for (let x = minX; x < maxX; x++) {
        if (!w.hasFloor(x, y)) continue;
        const s = w.roomAt(x * 16, y * 16),
          color = COLORS[s.kind] || '#354853',
          xx = x * 16,
          yy = y * 16,
          h = hash(x, y);
        px(c, xx, yy, 16, 16, color);
        if ((x + y) % 2) px(c, xx + 1, yy + 1, 15, 15, '#d1cec205');
        px(c, xx, yy, 16, 1, '#091b2b35');
        if (x % 4 === 0) {
          px(c, xx, yy, 1, 16, '#9aaaa613');
          if (y % 4 === 0) px(c, xx + 2, yy + 2, 2, 2, '#acb7b533');
        }
        if (h > 0.9) px(c, xx + 5, yy + 6, 7, 1, '#182a3733');
        if (!w.hasFloor(x, y - 1)) {
          px(c, xx - 2, yy - 12, 20, 16, '#1a3344');
          px(c, xx - 2, yy - 13, 20, 4, '#9eaaae');
          px(c, xx, yy - 7, 16, 5, '#486674');
          px(
            c,
            xx + 2,
            yy - 6,
            12,
            2,
            x % 9 < 5 && ['garden', 'habitat', 'observatory', 'concourse'].includes(s.kind)
              ? '#c8c899'
              : '#8ab6bd'
          );
          px(c, xx, yy + 4, 16, 7, '#07172544');
        }
        if (!w.hasFloor(x, y + 1)) {
          px(c, xx, yy + 13, 16, 4, '#8c9b9c');
          px(c, xx, yy + 17, 16, 8, '#293c4b');
          px(c, xx + 2, yy + 19, 12, 2, '#58717e');
          if (x % 8 === 0) px(c, xx + 4, yy + 20, 4, 2, '#d8bd82');
        }
        if (!w.hasFloor(x - 1, y)) {
          px(c, xx - 8, yy, 9, 16, '#758994');
          px(c, xx - 7, yy, 2, 16, '#adbbba');
          px(c, xx + 1, yy, 4, 16, '#061b2a35');
        }
        if (!w.hasFloor(x + 1, y)) {
          px(c, xx + 14, yy, 9, 16, '#213c4b');
          px(c, xx + 16, yy, 3, 16, '#7b939a');
        }
      }
    for (const s of w.rooms) {
      if (
        s.x + s.w < cx * CHUNK - 40 ||
        s.x > (cx + 1) * CHUNK + 40 ||
        s.y + s.h < cy * CHUNK - 40 ||
        s.y > (cy + 1) * CHUNK + 40
      )
        continue;
      const mx = s.x + s.w / 2,
        my = s.y + s.h / 2;
      stroke(
        c,
        [
          [s.x + 22, my - 48],
          [s.x + s.w - 22, my - 48],
        ],
        s.color + '50',
        2
      );
      stroke(
        c,
        [
          [s.x + 22, my + 48],
          [s.x + s.w - 22, my + 48],
        ],
        s.color + '50',
        2
      );
      for (let xx = s.x + 80; xx < s.x + s.w - 40; xx += 128) {
        px(c, xx, my - 2, 24, 2, '#b4c3ba50');
        shape(
          c,
          [
            [xx + 30, my - 4],
            [xx + 36, my],
            [xx + 30, my + 4],
          ],
          '#b4c3ba55'
        );
      }
      const ix = w.rooms.indexOf(s);
      text(c, String(ix + 1).padStart(2, '0'), s.x + 70, s.y + s.h - 34, s.color + '40', 46, 'left');
      text(c, s.name.toUpperCase(), s.x + s.w / 2, s.y + 32, s.color, 15);
      text(c, `${s.kind.toUpperCase()} / MERIDIAN DECK`, s.x + s.w / 2, s.y + 49, '#a0b4b1', 7);
      for (let xx = s.x + 40; xx < s.x + s.w - 40; xx += 192) {
        px(c, xx, s.y + 9, 48, 4, '#bfc4b1');
        px(c, xx, s.y + 12, 48, 1, s.color);
        px(c, xx, s.y + s.h - 14, 48, 3, '#a1b7b8');
      }
      if (['port', 'yard', 'factory', 'warehouse', 'salvage', 'hangar'].includes(s.kind)) {
        for (let yy = s.y + 80; yy < s.y + s.h - 40; yy += 160) {
          stripes(c, s.x + 24, yy, 7, 48);
          stripes(c, s.x + s.w - 30, yy, 7, 48);
        }
      }
      if (s.kind === 'observatory') {
        px(c, s.x - 16, s.y + 32, 8, s.h - 64, '#58839b');
        for (let yy = s.y + 40; yy < s.y + s.h - 40; yy += 48) px(c, s.x - 20, yy, 18, 4, '#a9bbbc');
      }
    }
    // Utilities travel along actual floor routes; exposed pipes are inset from pedestrian lanes.
    for (const e of this.sim.freight.edges) {
      const p = e.path;
      stroke(
        c,
        p.map((p) => [p.x, p.y + 22]),
        '#172c39',
        12
      );
      stroke(
        c,
        p.map((p) => [p.x, p.y + 22]),
        e.type === 'pipe' ? '#79b4b1' : '#657273',
        6
      );
      stroke(
        c,
        p.map((p) => [p.x, p.y + 22]),
        e.type === 'rail' ? '#c3ba91' : '#bac0b1',
        1
      );
    }
    for (const d of w.props) {
      if (
        d.x + d.w + 32 < cx * CHUNK ||
        d.x - 32 > (cx + 1) * CHUNK ||
        d.y + d.h + 32 < cy * CHUNK ||
        d.y - 48 > (cy + 1) * CHUNK
      )
        continue;
      machine(c, d);
    }
    for (const a of AIRLOCKS) {
      panel(c, a.x - 25, a.y - 28, 50, 52, '#607682', '#c4cab7');
      stripes(c, a.x - 26, a.y + 23, 52, 7);
      text(c, 'EVA', a.x, a.y - 33, '#d9d5b3', 10);
      px(c, a.x - 17, a.y - 13, 34, 4, '#78c5bd');
    }
    for (const s of STOPS) {
      panel(c, s.x - 38, s.y - 28, 76, 20, '#3a5b67', '#a0c5c0');
      text(c, 'TRAM', s.x, s.y - 14, '#dce0c6', 10);
      px(c, s.x - 38, s.y - 5, 76, 3, '#e6c589');
      stroke(
        c,
        [
          [s.x - 45, s.y + 27],
          [s.x + 45, s.y + 27],
        ],
        '#b3bfad',
        2
      );
    }
    this.cache.set(key, canvas);
    if (this.cache.size > 140) this.cache.delete(this.cache.keys().next().value);
    return canvas;
  }
  drawDeck() {
    const c = this.ctx,
      w = this.sim.world;
    if (this.revision !== w.revision) {
      this.cache.clear();
      this.revision = w.revision;
      this.atlasBase = null;
    }
    if (this.camera.zoom < 0.24) {
      this.drawAtlasGeometry(c);
      return;
    }
    const x0 = Math.floor(this.bounds.left / CHUNK),
      x1 = Math.floor(this.bounds.right / CHUNK),
      y0 = Math.floor(this.bounds.top / CHUNK),
      y1 = Math.floor(this.bounds.bottom / CHUNK);
    for (let y = Math.max(0, y0); y <= Math.min(Math.ceil(HEIGHT / CHUNK), y1); y++)
      for (let x = Math.max(0, x0); x <= Math.min(Math.ceil(WIDTH / CHUNK), x1); x++) {
        // Transparent margins avoid clipped walls while chunk interiors are non-overlapping.
        const img = this.makeChunk(x, y);
        c.drawImage(img, 32, 32, CHUNK, CHUNK, x * CHUNK, y * CHUNK, CHUNK, CHUNK);
      }
  }
  drawAtlasGeometry(c) {
    if (!this.atlasBase) {
      const a = document.createElement('canvas');
      a.width = COLS * 2;
      a.height = ROWS * 2;
      const ctx = a.getContext('2d');
      const w = this.sim.world;
      for (let y = 0; y < ROWS; y++)
        for (let x = 0; x < COLS; x++)
          if (w.floor[y * COLS + x]) {
            ctx.fillStyle = COLORS[w.roomAt(x * 16, y * 16).kind] || '#476272';
            ctx.fillRect(x * 2, y * 2, 2, 2);
          }
      this.atlasBase = a;
    }
    c.drawImage(this.atlasBase, 0, 0, WIDTH, HEIGHT);
    for (const s of this.sim.world.rooms) {
      stroke(
        c,
        [
          [s.x, s.y],
          [s.x + s.w, s.y],
          [s.x + s.w, s.y + s.h],
          [s.x, s.y + s.h],
          [s.x, s.y],
        ],
        s.color + '99',
        7
      );
      for (const d of this.sim.world.props.filter((d) => d.sector === s.id))
        px(c, d.x, d.y, d.w, d.h, s.color + '33');
    }
  }
  exterior(time) {
    const c = this.ctx;
    // Rigid solar trusses and heat rejection wings make the outline recognisable at every zoom.
    for (let i = 0; i < 8; i++) {
      const x = 2390 + i * 242,
        y = 650 + (i % 2) * 70;
      if (!this.visible(x, y, 200, 650)) continue;
      stroke(
        c,
        [
          [x + 100, y],
          [x + 100, 2130],
        ],
        '#617484',
        12
      );
      for (let j = 0; j < 7; j++) {
        panel(c, x, y + j * 70, 196, 60, this.sim.grid.solar < 1 && i < 3 ? '#28303b' : '#253f67', '#73899b');
        for (let k = 0; k < 12; k++) px(c, x + 6 + k * 16, y + j * 70 + 5, 1, 47, '#839ea147');
        px(c, x + 5, y + j * 70 + 30, 185, 1, '#8b9b9655');
      }
    }
    for (let wing = 0; wing < 2; wing++)
      for (let i = 0; i < 8; i++) {
        const x = 1900 - i * 114,
          y = 2250 + wing * 360;
        if (!this.visible(x, y, 105, 280)) continue;
        panel(c, x, y, 104, 266, '#344753', '#839093');
        const heat = this.sim.grid.heat;
        for (let j = 0; j < 18; j++)
          px(c, x + 7, y + 8 + j * 14, 90, 7, heat > 80 ? '#b27658' : heat > 55 ? '#84695b' : '#566d72');
        stroke(
          c,
          [
            [x + 52, y + 260],
            [3440, y + 260],
          ],
          '#738c91',
          5
        );
      }
    for (let i = 0; i < 26; i++) {
      const x = 9950 + hash(i, 4) * 1700,
        y = 6540 + hash(i, 5) * 1500,
        r = 18 + hash(i, 7) * 58;
      if (!this.visible(x - r, y - r, r * 2, r * 2)) continue;
      const pts = Array.from({ length: 9 }, (_, k) => [
        x + Math.cos((k / 9) * Math.PI * 2) * r * (0.75 + hash(k, i) * 0.3),
        y + Math.sin((k / 9) * Math.PI * 2) * r * (0.75 + hash(k, i) * 0.3),
      ]);
      shape(c, pts, '#57565a');
      shape(
        c,
        pts.map(([xx, yy]) => [xx - 4, yy - 5]),
        '#77736e'
      );
      for (let j = 0; j < 5; j++)
        px(c, x + (hash(i, j) - 0.5) * r, y + (hash(j, i) - 0.5) * r, 8, 5, '#4c5158');
    }
    // Navigation light chains delineate outbound and inbound lanes.
    for (let lane = 0; lane < 3; lane++) {
      const y = 3150 + lane * 500;
      for (let i = 0; i < 17; i++) {
        const x = 8520 + i * 180;
        if (this.visible(x, y, 30, 20)) {
          px(c, x, y, 12, 2, (Math.floor(time * 2) + i) % 5 === 0 ? '#cce1d0' : '#486c78');
          shape(
            c,
            [
              [x, y + 10],
              [x + 7, y + 14],
              [x, y + 18],
            ],
            '#547781'
          );
        }
      }
    }
  }
  docks(time) {
    const c = this.ctx;
    for (const d of DOCKS) {
      if (!this.visible(d.entry.x - 80, d.y - 170, 1250, 340)) continue;
      const s = this.sim.ships.find((s) => s.dockId === d.id),
        p =
          s && s.stage >= 2 && s.stage <= 6
            ? s.stage === 2
              ? s.progress
              : s.stage === 6
                ? 1 - s.progress
                : 1
            : 0;
      for (const side of [-1, 1]) {
        const y = d.y + side * 150;
        panel(c, d.entry.x - 24, y - 13, 520, 26, '#485f6b', '#9eadaf');
        stripes(c, d.entry.x + 28, y - 10, 120, 6);
        stroke(
          c,
          [
            [d.entry.x + 370, y],
            [d.entry.x + 370 + p * 300, y - side * p * 55],
          ],
          '#b5ab8d',
          10
        );
        panel(c, d.entry.x + 355 + p * 300, y - side * p * 55 - 10, 30, 22, '#716d60', '#e0c68f');
        px(c, d.entry.x + 350, y + side * 18, 18, 3, p === 1 ? '#8cccae' : '#d09c67');
      }
      text(c, d.name, d.entry.x + 70, d.y - 182, '#d1bd96', 14);
      text(
        c,
        s ? SHIP_PHASES[s.stage].toUpperCase() : 'AWAITING CLEARANCE',
        d.entry.x + 70,
        d.y - 164,
        '#8ca7b4',
        8
      );
      if (s && s.stage >= 3 && s.stage <= 5) {
        panel(c, d.entry.x, d.y - 23, s.x - d.entry.x + 36, 46, '#778890', '#b8c5c4');
        px(c, d.entry.x + 10, d.y - 3, s.x - d.entry.x + 10, 5, '#e1cf9a');
      }
    }
    for (const s of this.sim.ships) {
      if (!this.visible(s.x - 120, s.y - 250, s.length + 300, 500)) continue;
      freighter(c, s, time);
      const d = DOCKS.find((d) => d.id === s.dockId);
      if (s.stage < 3) {
        for (const side of [-1, 1]) {
          smallCraft(c, s.x + s.length * 0.25, s.y + side * (s.width / 2 + 46), Math.PI, time, 'tug', 1.1);
          if (s.stage === 1)
            stroke(
              c,
              [
                [s.x + s.length * 0.25, s.y + (side * s.width) / 2],
                [s.x + s.length * 0.25, s.y + side * (s.width / 2 + 32)],
              ],
              '#8ecbdc',
              3
            );
        }
      }
      if (s.stage === 4) {
        const p = s.cargoTimer / 4,
          xx = s.x + s.length * 0.4 + (d.entry.x - s.x - s.length * 0.4) * p,
          yy = s.y + Math.sin(p * Math.PI) * -85;
        stroke(
          c,
          [
            [d.entry.x, s.y - 150],
            [xx, s.y - 150],
            [xx, yy],
          ],
          '#d5b16e',
          8
        );
        if (s.manifest.length)
          container(c, xx, yy, s.manifest[Math.min(s.manifest.length - 1, s.unloaded)], 1.3);
      }
      if (s.stage === 5) {
        stroke(
          c,
          [
            [d.entry.x, d.y + 25],
            [s.x + 30, d.y + 45],
            [s.x + 80, d.y + 35],
          ],
          '#86b8b5',
          5
        );
        if (this.camera.zoom > 0.3)
          text(
            c,
            `${Math.round(s.fuel * 100)}% FUEL`,
            s.x + s.length * 0.5,
            s.y + s.width * 0.7,
            '#a5cbb9',
            9
          );
      }
      if (s.loadingCargo?.until > time) {
        const p = 1 - (s.loadingCargo.until - time) / 2,
          xx = d.entry.x + (s.x + s.length * 0.45 - d.entry.x) * p,
          yy = s.y - Math.sin(p * Math.PI) * 80;
        stroke(
          c,
          [
            [d.entry.x, s.y - 150],
            [xx, s.y - 150],
            [xx, yy],
          ],
          '#bba47e',
          7
        );
        container(c, xx, yy, s.loadingCargo.commodity, 1.2);
      }
      if (this.camera.zoom > 0.25) text(c, s.name, s.x + s.length / 2, s.y - s.width * 0.65, '#c7d0c8', 10);
    }
  }
  shipyards(time) {
    const c = this.ctx;
    for (const y of this.sim.yards) {
      if (!this.visible(y.x - 170, y.y - 310, 1050, 620)) continue;
      const L = y.length || 560,
        W = y.width || 204;
      panel(c, y.x - 50, y.y - 255, 740, 510, '#253947', '#587384');
      px(c, y.x - 32, y.y - 234, 704, 462, '#142b3b');
      for (let i = 0; i < 8; i++) px(c, y.x - 22 + i * 96, y.y - 228, 2, 450, '#5f77873c');
      stripes(c, y.x - 42, y.y - 255, 725, 9);
      stripes(c, y.x - 42, y.y + 240, 725, 9);
      for (const side of [-1, 1]) {
        panel(c, y.x - 80, y.y + side * 242 - 12, 820, 24, '#5e7380', '#a9b7bd');
        for (let i = 0; i < 9; i++) px(c, y.x + i * 75, y.y + side * 248, 16, 4, '#d2b886');
      }
      if (y.idle) {
        text(c, 'ATLAS / BAY AVAILABLE', y.x + 260, y.y, '#7faaa7', 16);
        continue;
      }
      const build = y.kind === 'construction' ? (y.stage + y.progress) / 4 : 1,
        damage = y.kind === 'repair' ? Math.max(0, 1 - (y.stage + y.progress) / 4) : 0;
      const shipX =
        y.x +
        (y.stage === 5
          ? y.progress * y.progress * 1800
          : y.kind === 'repair' && y.stage === 0
            ? (1 - y.progress) * (1 - y.progress) * 1600
            : 0);
      if (y.kind === 'repair' && y.stage === 0)
        for (const side of [-1, 1]) smallCraft(c, shipX + 180, y.y + side * 155, Math.PI, time, 'tug', 1.1);
      freighter(
        c,
        {
          x: shipX,
          y: y.y,
          length: L,
          width: W,
          color: y.kind === 'repair' ? '#879da4' : '#c3baa1',
          name: y.vessel,
        },
        time,
        { build: Math.min(1, build), damage }
      );
      if (y.stage < 5) {
        const gx = y.x + 40 + ((time * 18) % 500);
        panel(c, gx - 10, y.y - 245, 20, 490, '#8d968d', '#d0c6a7');
        panel(c, gx - 24, y.y - 36, 48, 62, '#6d7e80', '#e0c59a');
        stroke(
          c,
          [
            [gx, y.y - 35],
            [gx + 30, y.y - 82],
          ],
          '#baae8e',
          7
        );
        if (y.stage > 0 && y.stage < 4 && !y.blocked) {
          sparks(c, gx + 30, y.y - 80, time);
          if (y.stage === 2) {
            panel(c, y.x + 480, y.y + 120, 74, 48, '#85999e', '#ccd2c2');
            stroke(
              c,
              [
                [gx, y.y + 80],
                [y.x + 515, y.y + 122],
              ],
              '#b4ab8e',
              3
            );
          }
        }
      }
      text(c, `${y.name} / ${y.vessel}`, y.x + 280, y.y - 280, '#d4c6a3', 14);
      text(
        c,
        (y.blocked || this.sim.yardPhase(y)).toUpperCase(),
        y.x + 280,
        y.y + 281,
        y.blocked ? '#e0ad78' : '#98bcb6',
        11
      );
      px(c, y.x + 180, y.y + 292, 200, 4, '#314b5b');
      px(c, y.x + 180, y.y + 292, 200 * y.progress, 4, '#b8c4a1');
    }
  }
  salvage(time) {
    const s = this.sim.salvage,
      c = this.ctx;
    if (!this.visible(s.x - 160, s.y - 280, 1100, 620)) return;
    panel(c, s.x - 50, s.y - 240, 700, 480, '#303e46', '#8d9896');
    stripes(c, s.x - 48, s.y - 239, 695, 12);
    stripes(c, s.x - 48, s.y + 225, 695, 12);
    const x = s.stage === 0 ? s.x + 1400 * (1 - s.progress) : s.x + 40,
      cut = s.stage === 4 ? 1 - s.progress : s.stage === 5 ? 0.08 : 1;
    c.save();
    c.beginPath();
    c.rect(x - 30, s.y - 170, 560 * cut + 35, 340);
    c.clip();
    freighter(c, { x, y: s.y, length: 500, width: 185, color: '#787974' }, time, { wreck: true });
    c.restore();
    if (s.stage === 0) {
      smallCraft(c, x - 80, s.y, Math.PI, time, 'tug', 1.4);
      stroke(
        c,
        [
          [x - 58, s.y],
          [x + 5, s.y],
        ],
        '#b9baaa',
        3
      );
    } else if (s.stage === 1) {
      for (let i = 0; i < 3; i++) {
        const xx = x + 180 + Math.cos(time * 0.8 + i * 2) * 220,
          yy = s.y + Math.sin(time * 0.8 + i * 2) * 140;
        smallCraft(c, xx, yy, time, 'repair', 0.6);
        stroke(
          c,
          [
            [xx, yy],
            [x + 180, s.y],
          ],
          '#78b8b34a',
          1
        );
      }
    } else if (s.stage === 2) {
      glow(c, x + 280, s.y, 170, s.hazard === 'reactor' ? '#78d3b3' : '#b897cc', 0.32);
      panel(c, x + 270, s.y + 90, 65, 58, '#6e8885', '#bdd2b4');
      text(c, 'CONTAINMENT', x + 280, s.y - 130, '#dfc49b', 12);
    } else if (s.stage === 4) {
      const cx = x + 500 * cut;
      stroke(
        c,
        [
          [cx, s.y - 200],
          [cx, s.y + 200],
        ],
        '#ecbc88',
        3
      );
      sparks(c, cx, s.y, time, 2);
    }
    for (let i = 0; i < (s.stage > 3 ? 12 : 5); i++) {
      const xx = s.x + 50 + i * 42,
        yy = s.y + 170;
      container(c, xx, yy, i % 3 ? 'ore' : 'parts', 0.8);
    }
    text(c, `BREAKERS / WRECK ${String(s.serial).padStart(3, '0')}`, s.x + 290, s.y - 266, '#d6c198', 14);
    text(c, this.sim.salvagePhase().toUpperCase(), s.x + 290, s.y + 263, '#bfc7b2', 11);
  }
  expansion(time) {
    const expansions = this.sim.world.expansions || EXPANSIONS;
    const c = this.ctx,
      b = this.sim.construction;
    for (let i = 0; i < expansions.length; i++) {
      const s = expansions[i];
      if (
        i < b.index ||
        this.sim.world.activeModules.includes(i) ||
        !this.visible(s.x - 100, s.y - 100, s.w + 200, s.h + 200)
      )
        continue;
      if (i > b.index) {
        c.save();
        c.setLineDash([24, 24]);
        stroke(
          c,
          [
            [s.x, s.y],
            [s.x + s.w, s.y],
            [s.x + s.w, s.y + s.h],
            [s.x, s.y + s.h],
            [s.x, s.y],
          ],
          '#7c91845c',
          3
        );
        c.restore();
        text(c, `FUTURE / ${s.name.toUpperCase()}`, s.x + s.w / 2, s.y + s.h / 2, '#81978e', 18);
        continue;
      }
      const y = s.y + (b.stage === 0 ? (1 - b.progress) * -1000 : 0);
      if (b.stage < 3) {
        for (let yy = 0; yy < s.h; yy += 64) {
          stroke(
            c,
            [
              [s.x, y + yy],
              [s.x + s.w, y + yy],
            ],
            '#84958d',
            9
          );
          for (let xx = 0; xx < s.w; xx += 64)
            stroke(
              c,
              [
                [s.x + xx, y],
                [s.x + xx, y + s.h],
              ],
              '#677a7d',
              7
            );
        }
        if (b.stage === 2) px(c, s.x, y, s.w * b.progress, s.h, '#54626c');
      } else {
        panel(c, s.x, y, s.w, s.h, '#4e5c62', '#a8b7ac');
        for (let xx = 0; xx < s.w; xx += 64) px(c, s.x + xx, y, 2, s.h, '#708078');
      }
      if (b.stage === 0) {
        for (const xx of [s.x - 60, s.x + s.w + 60])
          smallCraft(c, xx, y + s.h / 2, Math.PI / 2, time, 'tug', 1.6);
      } else {
        const xx = s.x + ((time * 42) % s.w);
        panel(c, xx, y - 30, 17, s.h + 60, '#baaa82', '#dec99b');
        if (b.stage < 4) sparks(c, xx, y + s.h * 0.6, time);
        if (b.stage === 4) {
          glow(c, s.x + s.w / 2, y + s.h / 2, s.w * 0.6, '#92d5c7', 0.16);
          text(c, `${Math.round(b.progress * 100)} kPa`, s.x + s.w / 2, y + s.h / 2, '#c6dfbe', 32);
        }
      }
      text(c, s.name.toUpperCase(), s.x + s.w / 2, y - 44, '#dac598', 22);
      text(
        c,
        (b.blocked || this.sim.constructionPhase()).toUpperCase(),
        s.x + s.w / 2,
        y + s.h + 54,
        '#a4b6ad',
        14
      );
    }
  }
  cargo(time, network = this.sim.freight) {
    const c = this.ctx,
      sim = this.sim;
    for (const e of network.edges) {
      if (this.overlay === 'freight') {
        c.save();
        c.setLineDash([18, 12]);
        c.lineDashOffset = -time * 30;
        stroke(
          c,
          e.path.map((p) => [p.x, p.y + 22]),
          e.closedUntil > sim.time ? '#f08068' : '#d3b770',
          3
        );
        c.restore();
      }
    }
    for (const node of network.nodes.values()) {
      if (!this.visible(node.x - 60, node.y - 10, 120, 90)) continue;
      panel(c, node.x - 27, node.y + 5, 54, 41, '#213846', '#769595');
      px(c, node.x - 21, node.y + 10, 42, 25, '#0d2636');
      const lift = network.boxes.find((b) => b.node === node.id && b.state === 'lifting');
      const depth = lift ? Math.sin((lift.wait / 2.5) * Math.PI) * 9 : 0;
      panel(c, node.x - 19, node.y + 15 + depth, 38, 22, '#637e82', '#b1bca8');
      stripes(c, node.x - 26, node.y + 43, 52, 5);
      px(c, node.x + 30, node.y + 12, 6, 19, '#3a5662');
      px(c, node.x + 31, node.y + 14, 4, 3, lift ? '#d7bf8b' : '#8bc5b4');
    }
    const stacks = new Map();
    for (const b of network.boxes) {
      if (b.state === 'consumed') continue;
      let x = b.x,
        y = b.y;
      if (b.state === 'stored') {
        const index = stacks.get(b.node) || 0;
        stacks.set(b.node, index + 1);
        if (index > 48) continue;
        const node = network.nodes.get(b.node);
        x = node.x - 140 + (index % 9) * 32;
        y = node.y + 70 + Math.floor(index / 9) * 23;
      } else if (b.state === 'queued') {
        const index = stacks.get(`q${b.node}`) || 0;
        stacks.set(`q${b.node}`, index + 1);
        x += (index % 8) * 32 - 110;
        y += 30 + Math.floor(index / 8) * 24;
      } else y += 22;
      if (!this.visible(x - 20, y - 20, 40, 40)) continue;
      if (b.state === 'moving') {
        px(c, x - 19, y - 7, 38, 20, '#162e3f');
        px(c, x - 19, y + 9, 7, 3, '#91b2b9');
        px(c, x + 12, y + 9, 7, 3, '#91b2b9');
      }
      container(c, x, y, b.commodity, b.state === 'lifting' ? 1 + b.wait * 0.06 : 1);
    }
  }
  systems(time) {
    const c = this.ctx,
      g = this.sim.grid;
    for (const d of this.sim.world.props) {
      if (!this.visible(d.x - 20, d.y - 20, d.w + 40, d.h + 40)) continue;
      if (d.type === 'core') {
        const on = g.reactors[d.core];
        glow(c, d.x + d.w / 2, d.y + d.h / 2, 110, on ? '#83c8d8' : '#db975e', on ? 0.24 : 0.08);
        px(c, d.x + d.w / 2 - 6, d.y + 44, 12, 45, on ? '#a4e5d8' : '#384959');
      }
      if (d.type === 'fabricator' && this.sim.foundry.reserved) {
        const x = d.x + 8 + ((time * 18) % 55);
        px(c, x, d.y + 16, 10, 20, '#bfd2c2');
        if (Math.sin(time * 12 + d.x) > 0) sparks(c, x, d.y + 30, time, 0.3);
      }
      if (d.type === 'growbed') {
        glow(c, d.x + d.w / 2, d.y + 14, 62, '#b7d898', 0.08);
      }
      if (d.type === 'pump' || d.type === 'exchanger') {
        for (let i = 0; i < 4; i++)
          px(
            c,
            d.x + 8 + i * 16,
            d.y + d.h - 9,
            3,
            3,
            (Math.floor(time * 3) + i) % 4 === 0 ? '#c5d7bb' : '#5f9694'
          );
      }
    }
    for (const m of this.sim.maintenance.machines) {
      if (m.condition < 0.5 && this.visible(m.x - 50, m.y - 90, 100, 100)) {
        px(c, m.x - 12, m.y - 77, 24, 3, '#493d35');
        px(c, m.x - 12, m.y - 77, 24 * m.condition, 3, '#d9ad79');
        if (Math.sin(time * 3) > 0) text(c, '!', m.x + 20, m.y - 69, '#e5b683', 11);
        if (m.workerId && m.progress > 0) sparks(c, m.x, m.y - 30, time, 0.4);
      }
    }
    for (const b of this.sim.world.bulkheads.values()) {
      panel(c, b.x, b.y, b.w, b.h, '#8f786a', '#d4b386');
      stripes(c, b.x, b.y, b.w, 7);
      stripes(c, b.x, b.y + b.h - 7, b.w, 7);
      px(c, b.x - 3, b.y + b.h / 2, 4, 8, Math.sin(time * 5) > 0 ? '#efbd85' : '#997361');
    }
    if (g.loadShed) {
      c.fillStyle = '#070f2330';
      c.fillRect(
        this.bounds.left,
        this.bounds.top,
        this.bounds.right - this.bounds.left,
        this.bounds.bottom - this.bounds.top
      );
    }
    for (const s of this.sim.world.rooms) {
      if (!this.visible(s.x, s.y, s.w, s.h)) continue;
      if (this.overlay === 'power') {
        c.fillStyle = g.loadShed ? '#d28d6420' : '#69b7c31c';
        c.fillRect(s.x, s.y, s.w, s.h);
        text(c, `${Math.round(g.efficiency * 100)}% BUS`, s.x + s.w / 2, s.y + s.h / 2, s.color, 22);
      }
      if (this.overlay === 'pressure') {
        c.fillStyle = '#91c7ad18';
        c.fillRect(s.x, s.y, s.w, s.h);
        text(c, `${Math.round(g.pressure)} kPa`, s.x + s.w / 2, s.y + s.h / 2, '#cce1be', 22);
      }
    }
  }
  emergencies(time) {
    const c = this.ctx;
    for (const i of this.sim.incidents) {
      if (!this.visible(i.x - 240, i.y - 200, 480, 400) || i.state === 'resolved') continue;
      const repaired = i.progress;
      if (i.kind === 'fire') {
        for (let k = 0; k < 24; k++) {
          const x = i.x + (hash(k, 3) - 0.5) * 125,
            y = i.y + (hash(k, 5) - 0.5) * 60 - Math.sin(time * 9 + k) * 12;
          px(c, x, y, 5 + hash(k, 8) * 10, 15, '#e6a36e');
          px(c, x + 3, y + 8, 4, 8, '#ffe0a0');
        }
        if (i.state === 'repairing')
          for (let k = 0; k < 45 * repaired; k++)
            px(c, i.x + (hash(k, 3) - 0.5) * 170, i.y + (hash(k, 9) - 0.5) * 100, 15, 10, '#c3d3c2c0');
      }
      if (i.kind === 'leak') {
        for (let k = 0; k < 16; k++) {
          const p = (time * 0.8 + k * 0.07) % 1;
          px(c, i.x - p * 170, i.y - 30 + p * 70, 15 * p, 4, '#9fcede66');
        }
        panel(c, i.x - 58, i.y - 35, 12, 96, '#97776a', '#e4b183');
        stripes(c, i.x - 59, i.y - 36, 12, 96);
      }
      if (i.kind === 'reactor') glow(c, i.x, i.y, 180, '#d98e5a', 0.2 + Math.sin(time * 4) * 0.08);
      if (i.kind === 'debris') {
        for (let k = 0; k < 12; k++)
          panel(c, i.x + (hash(k, 11) - 0.5) * 250, i.y + (hash(k, 9) - 0.5) * 200, 15, 8, '#7f8a8b');
        if (i.state === 'repairing') sparks(c, i.x, i.y, time);
      }
      if (i.kind === 'disabled') {
        smallCraft(c, i.x + repaired * 350, i.y, time * 0.04, time, 'shuttle', 2.8);
        if (i.state === 'repairing') {
          smallCraft(c, i.x - 70 + repaired * 350, i.y, Math.PI, time, 'tug', 1.3);
          stroke(
            c,
            [
              [i.x - 40 + repaired * 350, i.y],
              [i.x + repaired * 350, i.y],
            ],
            '#c6c4a9',
            3
          );
        }
      }
      c.save();
      c.setLineDash([7, 6]);
      c.lineDashOffset = time * 8;
      stroke(
        c,
        [
          [i.x - 115, i.y - 95],
          [i.x + 115, i.y - 95],
          [i.x + 115, i.y + 80],
          [i.x - 115, i.y + 80],
          [i.x - 115, i.y - 95],
        ],
        '#e2a37b',
        2
      );
      c.restore();
      text(c, `${i.kind.toUpperCase()} / ${i.state.toUpperCase()}`, i.x, i.y - 108, '#f0bd87', 11);
      px(c, i.x - 65, i.y + 91, 130, 4, '#5a514b');
      px(c, i.x - 65, i.y + 91, 130 * repaired, 4, '#9accb0');
    }
    for (const r of this.sim.responders)
      if (this.visible(r.x - 35, r.y - 35, 70, 70)) {
        smallCraft(c, r.x, r.y, r.angle, time, 'repair', 0.85);
        if (r.phase === 'working') sparks(c, r.x + 16, r.y, time, 0.5);
      }
  }
  characters(time) {
    const c = this.ctx,
      p = this.sim.player;
    const list = this.sim.npcs.filter((n) => this.visible(n.x - 20, n.y - 35, 40, 50));
    if (p.mode === 'walk' && !p.transit) list.push(p);
    list.sort((a, b) => a.y - b.y);
    if (this.camera.zoom > 0.32) {
      for (const n of list) {
        crew(c, n, time);
        if (n.id === this.selected || n.id === this.follow) {
          text(c, n.name, n.x, n.y - 43, '#d8d7b8', 8);
          stroke(
            c,
            [
              [n.x - 10, n.y + 5],
              [n.x + 10, n.y + 5],
            ],
            '#e7c997',
            2
          );
        }
      }
    } else {
      for (const n of list) px(c, n.x - 3, n.y - 3, 6, 6, n.isPlayer ? '#ffe4a2' : n.color);
    }
    if (p.mode === 'eva') {
      crew(c, { ...p, color: '#c9cdc3', species: 'synth' }, time);
      glow(c, p.x, p.y - 10, 26, '#b3d7d8', 0.2);
    }
    if (p.mode === 'skiff')
      smallCraft(
        c,
        p.x,
        p.y,
        p.direction === 2 ? 0 : p.direction === 3 ? Math.PI : p.direction === 0 ? -Math.PI / 2 : Math.PI / 2,
        time,
        'skiff',
        1.4
      );
    if (p.transit) {
      panel(c, p.x - 38, p.y - 20, 76, 40, '#a4bebc', '#d5dcc8');
      for (let i = 0; i < 4; i++) px(c, p.x - 28 + i * 15, p.y - 12, 10, 13, '#365c74');
      px(c, p.x - 32, p.y + 8, 64, 3, '#d9b77f');
    }
    if (p.tool) sparks(c, p.x + 15, p.y - 5, time);
    if (this.camera.zoom > 0.35) {
      const action = this.sim.availableAction();
      if (action && !action.disabled) {
        text(c, '[ E ]', p.x, p.y - 49, '#e9d29e', 10);
      }
    }
    if (this.destination && this.sim.player.path.length) {
      const d = this.destination;
      stroke(
        c,
        [
          [d.x - 9, d.y],
          [d.x + 9, d.y],
        ],
        '#cfdbb9',
        1
      );
      stroke(
        c,
        [
          [d.x, d.y - 9],
          [d.x, d.y + 9],
        ],
        '#cfdbb9',
        1
      );
    }
  }
  render(dt) {
    const p = this.sim.player,
      follow =
        this.follow === 'player'
          ? p
          : this.sim.npcs.find((n) => n.id === this.follow) ||
            this.sim.ships.find((s) => s.id === this.follow);
    if (follow) {
      if (
        Math.hypot(follow.x - this.camera.x, follow.y - this.camera.y) >
        (Math.min(this.width, this.height) / this.camera.zoom) * 0.4
      ) {
        this.camera.x = follow.x;
        this.camera.y = follow.y;
      }
      this.camera.x += (follow.x - this.camera.x) * Math.min(1, dt * 7);
      this.camera.y += (follow.y - this.camera.y) * Math.min(1, dt * 7);
    }
    this.camera.zoom += (this.camera.targetZoom - this.camera.zoom) * Math.min(1, dt * 8);
    const c = this.ctx,
      t = this.sim.time;
    this.bounds = {
      left: this.camera.x - this.centerX / this.camera.zoom - 100,
      right: this.camera.x + (this.width - this.centerX) / this.camera.zoom + 100,
      top: this.camera.y - this.centerY / this.camera.zoom - 100,
      bottom: this.camera.y + (this.height - this.centerY) / this.camera.zoom + 100,
    };
    this.background(t);
    c.save();
    c.translate(this.centerX, this.centerY);
    c.scale(this.camera.zoom, this.camera.zoom);
    c.translate(-this.camera.x, -this.camera.y);
    this.exterior(t);
    this.drawDeck();
    this.expansion(t);
    this.systems(t);
    this.docks(t);
    this.shipyards(t);
    this.salvage(t);
    this.cargo(t);
    for (const a of this.sim.traffic)
      if (this.visible(a.x - 60, a.y - 60, 120, 120)) {
        smallCraft(
          c,
          a.x,
          a.y,
          a.angle,
          t,
          a.kind,
          a.kind === 'convoy' ? 1.4 : a.kind === 'shuttle' ? 0.9 : 0.65
        );
        if (a.loaded) container(c, a.x - 16, a.y, 'ore', 0.5);
      }
    this.characters(t);
    this.emergencies(t);
    if (this.camera.zoom < 0.24)
      for (const s of this.sim.world.rooms) {
        text(
          c,
          s.name.toUpperCase(),
          s.x + s.w / 2,
          s.y + s.h / 2,
          s.color,
          Math.min(74, 10 / this.camera.zoom)
        );
      }
    c.restore();
  }
  drawMap(canvas) {
    const c = canvas.getContext('2d');
    c.clearRect(0, 0, canvas.width, canvas.height);
    const scale = Math.min(canvas.width / 11000, canvas.height / 7600);
    c.save();
    c.translate(5, 5);
    c.scale(scale, scale);
    c.translate(-900, -450);
    this.drawAtlasGeometry(c);
    for (const ship of this.sim.ships) px(c, ship.x, ship.y - 55, ship.length, 110, ship.color);
    for (const i of this.sim.incidents)
      if (i.state !== 'resolved') {
        px(c, i.x - 50, i.y - 50, 100, 100, '#f0a574');
      }
    const p = this.sim.player;
    glow(c, p.x, p.y, 170, '#f5d795', 0.6);
    px(c, p.x - 35, p.y - 35, 70, 70, '#f5d795');
    const b = this.bounds;
    if (b)
      stroke(
        c,
        [
          [b.left, b.top],
          [b.right, b.top],
          [b.right, b.bottom],
          [b.left, b.bottom],
          [b.left, b.top],
        ],
        '#b9cdc17a',
        12
      );
    c.restore();
  }
}
