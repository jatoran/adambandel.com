// Per-tick simulation systems: power grid, machines, item transport. (No DOM.)

import { INPUT_BUF_CAP, OUTPUT_BUF_CAP, CHEST_CAP, FUEL_CAP } from './config.js';
import { DX, DY } from './util.js';
import { BUILDINGS, RECIPES } from './data.js';

// ------------------------------------------------------------------ Power --

function machineWantsToRun(game, ent) {
  switch (ent.kind) {
    case 'miner':
      return !!game.world.oreTypeAt(ent.x, ent.y) && outBufTotal(ent) < OUTPUT_BUF_CAP;
    case 'machine': {
      if (!ent.recipe) return false;
      if (ent.crafting) return true;
      return canStartCraft(ent);
    }
    case 'datacenter':
      return true;
    default:
      return false;
  }
}

function dcPowerDemand(ent) {
  const def = BUILDINGS.data_center;
  return def.power + ent.racks.rack * def.rackPower + ent.racks.ai_rack * def.aiRackPower;
}

export function tickPower(game, dt) {
  let supply = 0;
  let demand = 0;
  const genMult = game.mult.genOutput;
  const useMult = game.mult.powerUse;

  for (const ent of game.entities) {
    const def = BUILDINGS[ent.type];
    if (ent.kind === 'generator') {
      if (def.burnTime === 0 || ent.burnLeft > 0 || ent.fuel > 0) {
        supply += def.powerGen * genMult;
      }
    } else if (ent.kind === 'datacenter') {
      demand += dcPowerDemand(ent) * useMult;
    } else if (def.power && machineWantsToRun(game, ent)) {
      demand += def.power * useMult;
    }
  }

  const sat = demand > 0 ? Math.min(1, supply / demand) : 1;
  game.power = { supply, demand, sat };

  // Burn fuel only while something draws power.
  if (demand > 0) {
    for (const ent of game.entities) {
      if (ent.kind !== 'generator') continue;
      const def = BUILDINGS[ent.type];
      if (def.burnTime === 0) continue;
      if (ent.burnLeft <= 0 && ent.fuel > 0) {
        ent.fuel -= 1;
        ent.burnLeft = def.burnTime;
      }
      if (ent.burnLeft > 0) ent.burnLeft -= dt;
    }
  }

  // Compute generation from data centers.
  let rate = 0;
  for (const ent of game.entities) {
    if (ent.kind !== 'datacenter') continue;
    rate += (ent.racks.rack * 1 + ent.racks.ai_rack * 10);
  }
  rate *= game.mult.computeRate * sat;
  game.computeRate = rate;
  game.compute += rate * dt;
  game.totalCompute += rate * dt;
}

// --------------------------------------------------------------- Machines --

function outBufTotal(ent) {
  let n = 0;
  for (const v of Object.values(ent.outBuf)) n += v;
  return n;
}

function canStartCraft(ent) {
  const r = RECIPES[ent.recipe];
  for (const [id, n] of Object.entries(r.in)) {
    if ((ent.inBuf[id] || 0) < n) return false;
  }
  for (const [id, n] of Object.entries(r.out)) {
    if ((ent.outBuf[id] || 0) + n > OUTPUT_BUF_CAP) return false;
  }
  return true;
}

export function tickMachines(game, dt) {
  const sat = game.power.sat;
  for (const ent of game.entities) {
    if (ent.kind === 'miner') {
      const def = BUILDINGS[ent.type];
      const oreType = game.world.oreTypeAt(ent.x, ent.y);
      if (!oreType) continue;
      if (outBufTotal(ent) >= OUTPUT_BUF_CAP) continue;
      ent.progress += (dt / def.mineTime) * game.mult.minerSpeed * sat;
      while (ent.progress >= 1) {
        ent.progress -= 1;
        const got = game.mineWorldOre(ent.x, ent.y, 1);
        if (got > 0) {
          ent.outBuf[oreType] = (ent.outBuf[oreType] || 0) + 1;
          game.recordProduction(oreType, 1);
        }
        if (!game.world.oreTypeAt(ent.x, ent.y) || outBufTotal(ent) >= OUTPUT_BUF_CAP) {
          ent.progress = 0;
          break;
        }
      }
    } else if (ent.kind === 'machine') {
      if (!ent.recipe) continue;
      const r = RECIPES[ent.recipe];
      if (!ent.crafting) {
        if (canStartCraft(ent)) {
          for (const [id, n] of Object.entries(r.in)) {
            ent.inBuf[id] -= n;
            if (ent.inBuf[id] <= 0) delete ent.inBuf[id];
          }
          ent.crafting = true;
          ent.progress = 0;
        }
      }
      if (ent.crafting) {
        ent.progress += (dt / r.time) * game.mult.machineSpeed * sat;
        if (ent.progress >= 1) {
          for (const [id, n] of Object.entries(r.out)) {
            ent.outBuf[id] = (ent.outBuf[id] || 0) + n;
            game.recordProduction(id, n);
          }
          ent.crafting = false;
          ent.progress = 0;
        }
      }
    }
  }

  // Ejection pass: producers push one item per tick out of their front.
  for (const ent of game.entities) {
    if ((ent.kind === 'miner' || ent.kind === 'machine') && ent.outBuf) {
      ejectOutput(game, ent);
    }
  }
}

// Front tile of a (square) footprint in the facing direction.
export function outputTile(ent) {
  const half = Math.floor(ent.w / 2);
  switch (ent.dir) {
    case 0: return { x: ent.x + half, y: ent.y - 1 };
    case 1: return { x: ent.x + ent.w, y: ent.y + half };
    case 2: return { x: ent.x + half, y: ent.y + ent.h };
    case 3: return { x: ent.x - 1, y: ent.y + half };
  }
}

function ejectOutput(game, ent) {
  let itemId = null;
  for (const [id, n] of Object.entries(ent.outBuf)) {
    if (n > 0) { itemId = id; break; }
  }
  if (!itemId) return;
  const { x, y } = outputTile(ent);
  const target = game.entityAt(x, y);
  if (!target || target === ent) return;
  if (tryGiveItem(game, target, itemId, ent.dir)) {
    ent.outBuf[itemId] -= 1;
    if (ent.outBuf[itemId] <= 0) delete ent.outBuf[itemId];
  }
}

// Can `target` take one `itemId`? If yes, insert it and return true.
// fromDir = the item's direction of travel (kept for corner rendering).
export function tryGiveItem(game, target, itemId, fromDir) {
  switch (target.kind) {
    case 'belt':
      if (target.item) return false;
      target.item = { id: itemId, p: 0, f: fromDir ?? target.dir };
      return true;
    case 'splitter':
      if (target.item) return false;
      target.item = { id: itemId, p: 0, f: fromDir ?? target.dir };
      return true;
    case 'tunnel': {
      if (target.role !== 'in' || !target.linkPos) return false;
      const minGap = 1 / Math.max(1, target.span);
      const last = target.queue[target.queue.length - 1];
      if (target.queue.length >= target.span + 1) return false;
      if (last && last.p < minGap) return false;
      target.queue.push({ id: itemId, p: 0 });
      return true;
    }
    case 'machine': {
      if (!target.recipe) return false;
      const r = RECIPES[target.recipe];
      if (!r.in[itemId]) return false;
      if ((target.inBuf[itemId] || 0) >= INPUT_BUF_CAP) return false;
      target.inBuf[itemId] = (target.inBuf[itemId] || 0) + 1;
      return true;
    }
    case 'generator': {
      const def = BUILDINGS[target.type];
      if (def.burnTime === 0 || itemId !== 'coal') return false;
      if (target.fuel >= FUEL_CAP) return false;
      target.fuel += 1;
      return true;
    }
    case 'chest': {
      let total = 0;
      for (const v of Object.values(target.inv)) total += v;
      if (total >= CHEST_CAP) return false;
      target.inv[itemId] = (target.inv[itemId] || 0) + 1;
      return true;
    }
    case 'datacenter': {
      if (itemId !== 'rack' && itemId !== 'ai_rack') return false;
      const used = target.racks.rack + target.racks.ai_rack;
      if (used >= game.dcSlots()) return false;
      target.racks[itemId] += 1;
      return true;
    }
    default:
      return false;
  }
}

// -------------------------------------------------------------- Transport --

function beltSpeed(ent) {
  return BUILDINGS[ent.type].speed || 2;
}

// Move a belt-carried item that reached the tile edge into whatever is next.
function transferForward(game, ent, dir) {
  const nx = ent.x + DX[dir], ny = ent.y + DY[dir];
  const target = game.entityAt(nx, ny);
  if (!target || target === ent) return false;
  if (target.kind === 'belt' && !target.item) {
    const overflow = Math.min(Math.max(ent.item.p - 1, 0), 0.25);
    target.item = { id: ent.item.id, p: overflow, f: dir };
    ent.item = null;
    return true;
  }
  if (target.kind !== 'belt' && tryGiveItem(game, target, ent.item.id, dir)) {
    ent.item = null;
    return true;
  }
  return false;
}

export function tickTransport(game, dt) {
  for (const ent of game.entities) {
    if (ent.kind === 'belt') {
      if (!ent.item) continue;
      ent.item.p += beltSpeed(ent) * dt;
      if (ent.item.p >= 1) {
        if (!transferForward(game, ent, ent.dir)) ent.item.p = 1;
      }
    } else if (ent.kind === 'splitter') {
      if (!ent.item) continue;
      ent.item.p += 2 * dt;
      if (ent.item.p < 1) continue;
      // Round-robin among forward, right, left.
      const order = [ent.dir, (ent.dir + 1) % 4, (ent.dir + 3) % 4];
      for (let k = 0; k < 3; k++) {
        const slot = (ent.outIndex + k) % 3;
        if (transferForward(game, ent, order[slot])) {
          ent.outIndex = (slot + 1) % 3;
          break;
        }
      }
      if (ent.item) ent.item.p = 1;
    } else if (ent.kind === 'tunnel' && ent.role === 'in' && ent.linkPos) {
      const speed = beltSpeed(ent) / Math.max(1, ent.span);
      const minGap = 1 / Math.max(1, ent.span);
      for (let i = 0; i < ent.queue.length; i++) {
        const it = ent.queue[i];
        it.p += speed * dt;
        const limit = i === 0 ? 1 : ent.queue[i - 1].p - minGap;
        if (it.p > limit) it.p = limit;
      }
      // Head item pops out at the exit.
      if (ent.queue.length && ent.queue[0].p >= 1) {
        const exit = game.entityAt(ent.linkPos.x, ent.linkPos.y);
        if (exit && exit.kind === 'tunnel' && !exit.item) {
          exit.item = { id: ent.queue[0].id, p: 0, f: exit.dir };
          ent.queue.shift();
        }
      }
    } else if (ent.kind === 'tunnel' && ent.role === 'out') {
      if (!ent.item) continue;
      ent.item.p += beltSpeed(ent) * dt;
      if (ent.item.p >= 1) {
        if (!transferForward(game, ent, ent.dir)) ent.item.p = 1;
      }
    }
  }
}
