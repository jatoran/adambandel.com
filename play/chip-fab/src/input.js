// Keyboard + mouse input. Mutates the shared `controls` state and calls into
// game/ui for actions.

import { DX, DY, clamp } from './util.js';
import { BUILDINGS } from './data.js';

export class Input {
  constructor(canvas, game, player, renderer, ui, controls) {
    this.canvas = canvas;
    this.game = game;
    this.player = player;
    this.renderer = renderer;
    this.ui = ui;
    this.controls = controls;
    this.keys = new Set();
    this.dragging = false;
    this.lastDragTile = null;
    this.lastDenyToast = 0;
    this.mouse = { x: 0, y: 0 };
    this.bind();
  }

  setGame(game, player) {
    this.game = game;
    this.player = player;
  }

  moveInput() {
    const k = this.keys;
    return {
      up: k.has('KeyW') || k.has('ArrowUp'),
      down: k.has('KeyS') || k.has('ArrowDown'),
      left: k.has('KeyA') || k.has('ArrowLeft'),
      right: k.has('KeyD') || k.has('ArrowRight'),
      mine: k.has('Space'),
    };
  }

  bind() {
    window.addEventListener('keydown', (e) => {
      if (e.repeat) { this.keys.add(e.code); return; }
      this.keys.add(e.code);
      if (e.code === 'Space') e.preventDefault();
      this.handleKey(e);
    });
    window.addEventListener('keyup', (e) => this.keys.delete(e.code));
    window.addEventListener('blur', () => this.keys.clear());

    this.canvas.addEventListener('mousemove', (e) => {
      this.mouse.x = e.clientX; this.mouse.y = e.clientY;
      this.updateHover();
      if (this.dragging) this.dragTo(this.controls.hoverTile);
    });
    this.canvas.addEventListener('mousedown', (e) => {
      if (e.button === 0) this.leftDown();
      else if (e.button === 2) this.rightClick();
    });
    window.addEventListener('mouseup', () => { this.dragging = false; this.lastDragTile = null; });
    this.canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    this.canvas.addEventListener('wheel', (e) => {
      e.preventDefault();
      this.renderer.zoom = clamp(this.renderer.zoom + (e.deltaY < 0 ? 1 : -1), 1, 5);
    }, { passive: false });
  }

  updateHover() {
    this.controls.hoverTile = this.renderer.screenToTile(this.mouse.x, this.mouse.y);
  }

  handleKey(e) {
    const c = this.controls;
    const ui = this.ui;
    switch (e.code) {
      case 'KeyR': {
        if (c.buildTool) {
          c.buildDir = (c.buildDir + 1) % 4;
        } else if (c.hoverTile) {
          const ent = this.game.entityAt(c.hoverTile.x, c.hoverTile.y);
          if (ent) this.game.rotate(ent);
        }
        break;
      }
      case 'KeyQ': {
        if (c.hoverTile) {
          const ent = this.game.entityAt(c.hoverTile.x, c.hoverTile.y);
          if (ent && this.game.unlockedBuildings.has(ent.type)) {
            c.buildTool = ent.type;
            c.buildDir = ent.dir;
            c.demolishMode = false;
            ui.refreshHotbar();
          }
        }
        break;
      }
      case 'KeyX': ui.toggleDemolish(); break;
      case 'KeyE': this.interact(); break;
      case 'KeyB': ui.togglePanel('build'); break;
      case 'KeyT': ui.togglePanel('research'); break;
      case 'KeyI': ui.togglePanel('inventory'); break;
      case 'KeyP': ui.togglePanel('stats'); break;
      case 'KeyM': ui.togglePanel('map'); break;
      case 'KeyH': ui.togglePanel('help'); break;
      case 'Escape': {
        if (c.buildTool || c.demolishMode) {
          c.buildTool = null;
          c.demolishMode = false;
          ui.refreshHotbar();
        } else {
          ui.closeAll();
        }
        break;
      }
      default: {
        // Hotbar 1..9, 0.
        const m = e.code.match(/^Digit(\d)$/);
        if (m) {
          const n = parseInt(m[1], 10);
          ui.selectHotbarIndex(n === 0 ? 9 : n - 1);
        }
      }
    }
  }

  interact() {
    // Open the machine in front of the player (or under them).
    const p = this.player;
    const fx = Math.floor(p.x + DX[p.dir]), fy = Math.floor(p.y + DY[p.dir]);
    let ent = this.game.entityAt(fx, fy);
    if (!ent) ent = this.game.entityAt(Math.floor(p.x), Math.floor(p.y));
    if (ent && ent.kind !== 'belt') this.ui.openEntity(ent);
  }

  leftDown() {
    const c = this.controls;
    const t = c.hoverTile;
    if (!t) return;
    if (c.demolishMode) {
      this.game.demolish(t.x, t.y);
      this.dragging = true;
      this.lastDragTile = { ...t };
      return;
    }
    if (c.buildTool) {
      this.tryPlace(c.buildTool, t.x, t.y, c.buildDir, true);
      this.dragging = true;
      this.lastDragTile = { ...t };
      return;
    }
    const ent = this.game.entityAt(t.x, t.y);
    if (ent && ent.kind !== 'belt') {
      this.ui.openEntity(ent);
    } else if (this.ui.openPanels.has('entity')) {
      this.ui.togglePanel('entity', false);
    }
  }

  rightClick() {
    const c = this.controls;
    if (c.buildTool || c.demolishMode) {
      c.buildTool = null;
      c.demolishMode = false;
      this.ui.refreshHotbar();
      return;
    }
    const t = c.hoverTile;
    if (t) this.game.demolish(t.x, t.y); // quick-demolish with refund
  }

  dragTo(tile) {
    if (!tile || !this.lastDragTile) return;
    if (tile.x === this.lastDragTile.x && tile.y === this.lastDragTile.y) return;
    const c = this.controls;

    if (c.demolishMode) {
      this.walkPath(this.lastDragTile, tile, (x, y) => this.game.demolish(x, y));
      this.lastDragTile = { ...tile };
      return;
    }
    if (!c.buildTool) return;
    const def = BUILDINGS[c.buildTool];

    if (def.kind === 'belt') {
      // Lay belts along the drag path, orienting each toward the next tile.
      this.walkPath(this.lastDragTile, tile, (x, y, dir, prev) => {
        if (dir !== null) {
          c.buildDir = dir;
          // Re-point the belt we came from so corners flow naturally.
          const prevEnt = this.game.entityAt(prev.x, prev.y);
          if (prevEnt && prevEnt.kind === 'belt') prevEnt.dir = dir;
        }
        this.tryPlace(c.buildTool, x, y, c.buildDir, false);
      });
    } else {
      this.walkPath(this.lastDragTile, tile, (x, y) => {
        this.tryPlace(c.buildTool, x, y, c.buildDir, false);
      });
    }
    this.lastDragTile = { ...tile };
  }

  // Step from a to b (x first, then y), calling cb(x, y, stepDir, prevTile)
  // for every tile after `a`.
  walkPath(a, b, cb) {
    let x = a.x, y = a.y;
    while (x !== b.x || y !== b.y) {
      const px = x, py = y;
      let dir = null;
      if (x !== b.x) { dir = b.x > x ? 1 : 3; x += b.x > x ? 1 : -1; }
      else { dir = b.y > y ? 2 : 0; y += b.y > y ? 1 : -1; }
      cb(x, y, dir, { x: px, y: py });
    }
  }

  tryPlace(type, x, y, dir, verbose) {
    const game = this.game;
    const def = BUILDINGS[type];
    if (!game.canPlace(type, x, y)) {
      if (verbose && def.kind === 'miner' && !game.world.oreTypeAt(x, y)) {
        game.notify('Miners must be placed on an ore deposit.');
      }
      return false;
    }
    if (!game.canAfford(def.cost)) {
      const now = performance.now();
      if (verbose && now - this.lastDenyToast > 1500) {
        this.lastDenyToast = now;
        game.notify(`Not enough resources for ${def.name}.`);
      }
      return false;
    }
    const ent = game.place(type, x, y, dir);
    return !!ent;
  }
}
