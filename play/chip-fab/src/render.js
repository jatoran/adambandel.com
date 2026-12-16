// Canvas renderer: camera, chunked terrain cache, entities, belt items,
// player, build ghost, minimap.

import { TILE, WORLD_W, WORLD_H } from './config.js';
import { DX, DY, clamp } from './util.js';
import { BUILDINGS, ITEMS, ORES, RECIPES } from './data.js';
import { T_GRASS, T_GRASS2, T_DIRT, T_ROCK } from './world.js';
import { outputTile } from './systems.js';

const CHUNK = 32; // tiles per cached terrain chunk

export class Renderer {
  constructor(canvas, game, player, sprites) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.game = game;
    this.player = player;
    this.S = sprites;
    this.zoom = 3;
    this.camX = 0;
    this.camY = 0;
    this.chunks = new Map();
    this.arrows = makeArrows();
    this.time = 0;
  }

  setGame(game, player) {
    this.game = game;
    this.player = player;
    this.chunks.clear();
  }

  screenToTile(sx, sy) {
    return {
      x: Math.floor((sx / this.zoom + this.camX) / TILE),
      y: Math.floor((sy / this.zoom + this.camY) / TILE),
    };
  }

  // ------------------------------------------------------- Terrain chunks

  chunkCanvas(cx, cy) {
    const key = cy * 64 + cx;
    let c = this.chunks.get(key);
    if (!c) {
      c = document.createElement('canvas');
      c.width = CHUNK * TILE; c.height = CHUNK * TILE;
      this.drawChunk(c, cx, cy);
      this.chunks.set(key, c);
    }
    return c;
  }

  drawChunk(c, cx, cy) {
    const ctx = c.getContext('2d');
    const w = this.game.world;
    const S = this.S;
    for (let ty = 0; ty < CHUNK; ty++) {
      for (let tx = 0; tx < CHUNK; tx++) {
        const x = cx * CHUNK + tx, y = cy * CHUNK + ty;
        if (x >= WORLD_W || y >= WORLD_H) continue;
        const t = w.terrainAt(x, y);
        const spr =
          t === T_ROCK ? S.terrain.rock :
          t === T_DIRT ? S.terrain.dirt :
          t === T_GRASS2 ? S.terrain.grass2 : S.terrain.grass;
        ctx.drawImage(spr, tx * TILE, ty * TILE);
        const ore = w.oreTypeAt(x, y);
        if (ore) ctx.drawImage(S.ore[ore], tx * TILE, ty * TILE);
      }
    }
  }

  invalidateTile(idx) {
    const x = idx % WORLD_W, y = Math.floor(idx / WORLD_W);
    this.chunks.delete(Math.floor(y / CHUNK) * 64 + Math.floor(x / CHUNK));
  }

  // ---------------------------------------------------------- Main render

  // state: {hoverTile, buildTool, buildDir, demolishMode, selected}
  render(state, dt) {
    this.time += dt;
    const { ctx, canvas, game, S } = this;
    const z = this.zoom;

    // Ore depletion invalidates cached chunks.
    if (game.oreDirty && game.oreDirty.length) {
      for (const idx of game.oreDirty) this.invalidateTile(idx);
      game.oreDirty.length = 0;
    }

    // Camera follows player, clamped to world.
    const viewW = canvas.width / z, viewH = canvas.height / z;
    this.camX = clamp(this.player.x * TILE - viewW / 2, 0, WORLD_W * TILE - viewW);
    this.camY = clamp(this.player.y * TILE - viewH / 2, 0, WORLD_H * TILE - viewH);

    ctx.imageSmoothingEnabled = false;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#101218';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(z, 0, 0, z, -this.camX * z, -this.camY * z);

    // Visible range.
    const tx0 = Math.floor(this.camX / TILE), ty0 = Math.floor(this.camY / TILE);
    const tx1 = Math.ceil((this.camX + viewW) / TILE), ty1 = Math.ceil((this.camY + viewH) / TILE);

    // Terrain chunks.
    const cx0 = Math.floor(tx0 / CHUNK), cy0 = Math.floor(ty0 / CHUNK);
    const cx1 = Math.floor((tx1 - 1) / CHUNK), cy1 = Math.floor((ty1 - 1) / CHUNK);
    for (let cy = cy0; cy <= cy1; cy++) {
      for (let cx = cx0; cx <= cx1; cx++) {
        if (cx < 0 || cy < 0 || cx * CHUNK >= WORLD_W || cy * CHUNK >= WORLD_H) continue;
        ctx.drawImage(this.chunkCanvas(cx, cy), cx * CHUNK * TILE, cy * CHUNK * TILE);
      }
    }

    const visible = (e) => e.x + e.w > tx0 && e.x < tx1 && e.y + e.h > ty0 && e.y < ty1;
    const beltFrame = Math.floor(this.time * 10) % 4;

    // Floor layer: belts, tunnels, splitters.
    for (const e of game.entities) {
      if (!visible(e)) continue;
      const px = e.x * TILE, py = e.y * TILE;
      if (e.kind === 'belt') {
        ctx.drawImage(S.belts[e.type][e.dir][beltFrame], px, py);
      } else if (e.kind === 'tunnel') {
        this.drawRotated(S.buildings.tunnel, px, py, e.dir, e.role === 'out' ? 2 : 0);
        if (!e.linkPos) this.drawIcon('blocked', px, py);
      } else if (e.kind === 'splitter') {
        this.drawRotated(S.buildings.splitter, px, py, e.dir, 1); // art faces North
      }
    }

    // Items on belts.
    for (const e of game.entities) {
      if (!visible(e)) continue;
      if ((e.kind === 'belt' || (e.kind === 'tunnel' && e.role === 'out') || e.kind === 'splitter') && e.item) {
        const pos = beltItemPos(e);
        ctx.drawImage(S.items[e.item.id], Math.round(pos.x * TILE - 4), Math.round(pos.y * TILE - 4));
      }
    }

    // Building layer.
    for (const e of game.entities) {
      if (!visible(e)) continue;
      if (e.kind === 'belt' || e.kind === 'tunnel' || e.kind === 'splitter') continue;
      this.drawBuilding(e);
    }

    // Player.
    this.drawPlayer();

    // Build ghost / demolish highlight / selection.
    this.drawOverlays(state);

    ctx.setTransform(1, 0, 0, 1, 0, 0);
  }

  drawRotated(spr, px, py, dir, extraTurns = 0) {
    const { ctx } = this;
    const turns = ((dir - 1 + extraTurns) % 4 + 4) % 4; // art faces East
    if (turns === 0) { ctx.drawImage(spr, px, py); return; }
    ctx.save();
    ctx.translate(px + spr.width / 2, py + spr.height / 2);
    ctx.rotate(turns * Math.PI / 2);
    ctx.drawImage(spr, -spr.width / 2, -spr.height / 2);
    ctx.restore();
  }

  drawBuilding(e) {
    const { ctx, S, game } = this;
    const px = e.x * TILE, py = e.y * TILE;
    const def = BUILDINGS[e.type];
    let spr = S.buildings[e.type];

    // Animated "lit" variants.
    const blink = Math.floor(this.time * 4) % 2 === 0;
    if (e.type === 'coal_gen' && e.burnLeft > 0 && blink) spr = S.buildings.coal_gen_lit;
    if (e.type === 'data_center' && (e.racks.rack + e.racks.ai_rack) > 0 && blink) spr = S.buildings.data_center_lit;
    if (e.type === 'litho' && e.crafting && blink) spr = S.buildings.litho_lit;
    if (!spr) return;

    ctx.drawImage(spr, px, py);

    // Output item badge so machines are identifiable at a glance.
    if (e.kind === 'machine' && e.recipe) {
      const outId = primaryOutput(e.recipe);
      if (outId && S.items[outId]) {
        ctx.fillStyle = 'rgba(20,21,31,0.75)';
        ctx.fillRect(px + 1, py + 1, 9, 9);
        ctx.drawImage(S.items[outId], px + 1, py + 1);
      }
    }

    // Output direction arrow for producers.
    if (e.kind === 'miner' || e.kind === 'machine') {
      const out = outputTile(e);
      const ax = out.x * TILE + 8 - DX[e.dir] * 11;
      const ay = out.y * TILE + 8 - DY[e.dir] * 11;
      this.ctx.drawImage(this.arrows[e.dir], ax - 4, ay - 4);
    }

    // Crafting progress bar.
    if ((e.kind === 'machine' && e.crafting) || (e.kind === 'miner' && e.progress > 0)) {
      const w = e.w * TILE - 4;
      ctx.fillStyle = '#14151f';
      ctx.fillRect(px + 2, py + e.h * TILE - 3, w, 2);
      ctx.fillStyle = '#7ae060';
      ctx.fillRect(px + 2, py + e.h * TILE - 3, Math.floor(w * Math.min(e.progress, 1)), 2);
    }

    // Status icons.
    if (e.kind === 'machine') {
      if (!e.recipe) this.drawIcon('noRecipe', px, py);
      else if (game.power.sat < 0.6) this.drawIcon('noPower', px, py);
      else if (isOutputBlocked(e)) this.drawIcon('blocked', px, py);
    } else if (e.kind === 'miner') {
      if (!game.world.oreTypeAt(e.x, e.y)) this.drawIcon('noOre', px, py);
      else if (game.power.sat < 0.6) this.drawIcon('noPower', px, py);
    } else if (e.kind === 'generator' && def.burnTime > 0 && e.fuel === 0 && e.burnLeft <= 0) {
      this.drawIcon('blocked', px, py);
    }
  }

  drawIcon(name, px, py) {
    // Blink so icons read as alerts.
    if (Math.floor(this.time * 2) % 2 === 0) {
      this.ctx.drawImage(this.S.icons[name], px + TILE - 9, py + 1);
    }
  }

  drawPlayer() {
    const { ctx, S } = this;
    const p = this.player;
    const frames = S.player[p.dir];
    let frame = 0;
    if (p.moving) frame = 1 + (Math.floor(p.animTime * 8) % 2);
    const px = Math.round(p.x * TILE - 8), py = Math.round(p.y * TILE - 12);
    // Soft shadow.
    ctx.fillStyle = 'rgba(0,0,0,0.3)';
    ctx.fillRect(px + 4, py + 14, 8, 2);
    ctx.drawImage(frames[frame], px, py);

    // Hand-mining progress.
    if (p.mineTarget && p.mineProgress > 0) {
      const t = p.mineTarget;
      ctx.fillStyle = '#14151f';
      ctx.fillRect(t.x * TILE + 2, t.y * TILE - 3, TILE - 4, 3);
      ctx.fillStyle = '#ffd040';
      ctx.fillRect(t.x * TILE + 3, t.y * TILE - 2, Math.floor((TILE - 6) * p.mineProgress), 1);
    }
  }

  drawOverlays(state) {
    const { ctx, game, S } = this;
    const t = state.hoverTile;
    if (!t) return;

    if (state.buildTool && !state.demolishMode) {
      const def = BUILDINGS[state.buildTool];
      const ok = game.canPlace(state.buildTool, t.x, t.y) && game.canAfford(def.cost);
      ctx.globalAlpha = 0.6;
      const spr = def.kind === 'belt'
        ? S.belts[state.buildTool][state.buildDir][0]
        : S.buildings[state.buildTool];
      if (spr) {
        if (def.kind === 'splitter') this.drawRotated(spr, t.x * TILE, t.y * TILE, state.buildDir, 1);
        else if (def.kind === 'tunnel') this.drawRotated(spr, t.x * TILE, t.y * TILE, state.buildDir, 0);
        else ctx.drawImage(spr, t.x * TILE, t.y * TILE);
      }
      ctx.globalAlpha = 0.35;
      ctx.fillStyle = ok ? '#40ff70' : '#ff4040';
      ctx.fillRect(t.x * TILE, t.y * TILE, def.w * TILE, def.h * TILE);
      ctx.globalAlpha = 1;
      // Direction arrow on the ghost.
      if (def.kind !== 'chest' && def.kind !== 'generator') {
        const fake = { x: t.x, y: t.y, w: def.w, h: def.h, dir: state.buildDir };
        const out = outputTile(fake);
        this.ctx.drawImage(this.arrows[state.buildDir],
          out.x * TILE + 4 - DX[state.buildDir] * 11,
          out.y * TILE + 4 - DY[state.buildDir] * 11);
      }
    } else if (state.demolishMode) {
      const e = game.entityAt(t.x, t.y);
      ctx.globalAlpha = 0.4;
      ctx.fillStyle = '#ff3030';
      if (e) ctx.fillRect(e.x * TILE, e.y * TILE, e.w * TILE, e.h * TILE);
      else ctx.fillRect(t.x * TILE, t.y * TILE, TILE, TILE);
      ctx.globalAlpha = 1;
    } else {
      // Hover outline.
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1;
      ctx.strokeRect(t.x * TILE + 0.5, t.y * TILE + 0.5, TILE - 1, TILE - 1);
    }

    if (state.selected) {
      const e = state.selected;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1;
      ctx.strokeRect(e.x * TILE + 0.5, e.y * TILE + 0.5, e.w * TILE - 1, e.h * TILE - 1);
    }
  }

  // -------------------------------------------------------------- Minimap

  renderMinimap(mapCanvas) {
    const ctx = mapCanvas.getContext('2d');
    const w = this.game.world;
    const img = ctx.createImageData(WORLD_W, WORLD_H);
    const data = img.data;
    const colors = {
      [T_GRASS]: [0x42, 0x60, 0x3a], [T_GRASS2]: [0x3c, 0x58, 0x36],
      [T_DIRT]: [0x6e, 0x5a, 0x40], [T_ROCK]: [0x4e, 0x55, 0x60],
    };
    const oreColors = {};
    for (const ore of ORES) {
      const hex = ITEMS[ore].color;
      oreColors[ore] = [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
    }
    for (let y = 0; y < WORLD_H; y++) {
      for (let x = 0; x < WORLD_W; x++) {
        const i = (y * WORLD_W + x) * 4;
        const ore = w.oreTypeAt(x, y);
        const c = ore ? oreColors[ore] : colors[w.terrainAt(x, y)];
        data[i] = c[0]; data[i + 1] = c[1]; data[i + 2] = c[2]; data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // Buildings.
    ctx.fillStyle = '#e8ecf4';
    for (const e of this.game.entities) {
      if (e.kind === 'belt') continue;
      ctx.fillRect(e.x, e.y, e.w, e.h);
    }
    // Player.
    ctx.fillStyle = '#ffd040';
    ctx.fillRect(Math.floor(this.player.x) - 1, Math.floor(this.player.y) - 1, 3, 3);
    // Viewport.
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.strokeRect(
      this.camX / TILE, this.camY / TILE,
      this.canvas.width / this.zoom / TILE, this.canvas.height / this.zoom / TILE,
    );
  }
}

// Item position (in tile units) on a belt-like entity, honoring corners.
function beltItemPos(e) {
  const cx = e.x + 0.5, cy = e.y + 0.5;
  const it = e.item;
  const f = it.f ?? e.dir;
  if (it.p < 0.5) {
    return { x: cx + DX[f] * (it.p - 0.5), y: cy + DY[f] * (it.p - 0.5) };
  }
  const d = e.kind === 'splitter' ? f : e.dir;
  return { x: cx + DX[d] * (it.p - 0.5), y: cy + DY[d] * (it.p - 0.5) };
}

function primaryOutput(recipeId) {
  const r = RECIPES[recipeId];
  return r ? Object.keys(r.out)[0] : null;
}

function isOutputBlocked(e) {
  let total = 0;
  for (const v of Object.values(e.outBuf || {})) total += v;
  return total >= 10;
}

// Small white directional arrows (8x8), index = direction.
function makeArrows() {
  const mk = (rot) => {
    const c = document.createElement('canvas');
    c.width = 8; c.height = 8;
    const ctx = c.getContext('2d');
    ctx.translate(4, 4);
    ctx.rotate(rot);
    ctx.fillStyle = 'rgba(20,21,31,0.8)';
    ctx.fillRect(-2, -3, 5, 6);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(-1, -2, 1, 4);
    ctx.fillRect(0, -1, 1, 2);
    ctx.fillRect(1, 0, 1, 1);
    return c;
  };
  // Art points East at rot 0.
  return [mk(-Math.PI / 2), mk(0), mk(Math.PI / 2), mk(Math.PI)];
}
