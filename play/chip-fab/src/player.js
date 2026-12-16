// Player character: movement, facing, hand-mining. (No DOM; input is passed in.)

import { PLAYER_SPEED, HAND_MINE_TIME, HAND_MINE_RANGE, SPAWN_X, SPAWN_Y } from './config.js';
import { clamp } from './util.js';

export class Player {
  constructor() {
    this.x = SPAWN_X + 0.5;  // tile coords (center of tile)
    this.y = SPAWN_Y + 0.5;
    this.dir = 2;            // 0 N, 1 E, 2 S, 3 W (for sprite facing)
    this.moving = false;
    this.animTime = 0;
    this.mineProgress = 0;   // 0..1 while hand-mining
    this.mineTarget = null;  // {x, y} tile being mined
  }

  // input: {up, down, left, right, mine} booleans.
  update(game, input, dt) {
    let vx = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    let vy = (input.down ? 1 : 0) - (input.up ? 1 : 0);

    this.moving = vx !== 0 || vy !== 0;
    if (this.moving) {
      if (vx !== 0 && vy !== 0) { vx *= Math.SQRT1_2; vy *= Math.SQRT1_2; }
      // Facing favors the dominant axis.
      if (Math.abs(vx) >= Math.abs(vy)) this.dir = vx > 0 ? 1 : 3;
      else this.dir = vy > 0 ? 2 : 0;

      const world = game.world;
      const nx = this.x + vx * PLAYER_SPEED * dt;
      const ny = this.y + vy * PLAYER_SPEED * dt;
      // Axis-separated collision against rock terrain only.
      if (world.isWalkable(Math.floor(nx), Math.floor(this.y))) this.x = nx;
      if (world.isWalkable(Math.floor(this.x), Math.floor(ny))) this.y = ny;
      this.x = clamp(this.x, 0.5, world.w - 0.5);
      this.y = clamp(this.y, 0.5, world.h - 0.5);
      this.animTime += dt;
    } else {
      this.animTime = 0;
    }

    this.updateMining(game, input, dt);
  }

  updateMining(game, input, dt) {
    if (!input.mine) {
      this.mineProgress = 0;
      this.mineTarget = null;
      return;
    }
    const target = this.findOreTile(game);
    if (!target) {
      this.mineProgress = 0;
      this.mineTarget = null;
      return;
    }
    if (!this.mineTarget || this.mineTarget.x !== target.x || this.mineTarget.y !== target.y) {
      this.mineTarget = target;
      this.mineProgress = 0;
    }
    this.mineProgress += dt / HAND_MINE_TIME;
    if (this.mineProgress >= 1) {
      this.mineProgress -= 1;
      const oreType = game.world.oreTypeAt(target.x, target.y);
      if (oreType && game.mineWorldOre(target.x, target.y, 1) > 0) {
        game.addToInventory(oreType, 1);
        game.recordProduction(oreType, 1);
      }
    }
  }

  // Nearest ore tile within reach (ignores tiles covered by buildings).
  findOreTile(game) {
    const cx = Math.floor(this.x), cy = Math.floor(this.y);
    let best = null, bestD = HAND_MINE_RANGE * HAND_MINE_RANGE;
    for (let y = cy - 2; y <= cy + 2; y++) {
      for (let x = cx - 2; x <= cx + 2; x++) {
        if (!game.world.oreTypeAt(x, y)) continue;
        if (game.entityAt(x, y)) continue;
        const dx = x + 0.5 - this.x, dy = y + 0.5 - this.y;
        const d = dx * dx + dy * dy;
        if (d < bestD) { bestD = d; best = { x, y }; }
      }
    }
    return best;
  }
}
