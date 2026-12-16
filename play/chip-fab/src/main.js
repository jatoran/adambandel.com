// Bootstrap and main loop.

import { TICK_DT, AUTOSAVE_INTERVAL, OFFLINE_CAP_HOURS, SAVE_KEY } from './config.js';
import { fmt } from './util.js';
import { Game } from './game.js';
import { Player } from './player.js';
import { buildSpriteStore, validateMaps } from './sprites.js';
import { Renderer } from './render.js';
import { UI } from './ui.js';
import { Input } from './input.js';
import { setupEndgame } from './devtools.js';

const problems = validateMaps();
if (problems.length) console.warn('Sprite map problems:', problems);

const canvas = document.getElementById('game');
function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
window.addEventListener('resize', resize);
resize();

const sprites = buildSpriteStore();

// ------------------------------------------------------------- Load/new ---

let game, player;

function loadOrNew() {
  player = new Player();
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      game = Game.deserialize(data);
      if (data.player) {
        player.x = data.player.x;
        player.y = data.player.y;
        player.dir = data.player.dir;
      }
      applyOfflineGains(data);
      game.notify('Game loaded.');
      return;
    }
  } catch (err) {
    console.error('Failed to load save:', err);
  }
  game = new Game();
  game.notify('Welcome to Chip Fab! Press H for help.');
}

function applyOfflineGains(data) {
  if (!data.savedAt) return;
  const elapsed = Math.min((Date.now() - data.savedAt) / 1000, OFFLINE_CAP_HOURS * 3600);
  if (elapsed < 10) return;
  // Estimate offline compute at full power.
  let rate = 0;
  for (const e of game.entities) {
    if (e.kind === 'datacenter') rate += e.racks.rack + e.racks.ai_rack * 10;
  }
  rate *= game.mult.computeRate;
  if (rate <= 0) return;
  const gained = rate * elapsed;
  game.compute += gained;
  game.totalCompute += gained;
  game.notify(`While you were away: +${fmt(gained)} compute.`);
}

loadOrNew();

// ----------------------------------------------------------------- Wiring --

const controls = {
  hoverTile: null,
  buildTool: null,
  buildDir: 1,
  demolishMode: false,
  selected: null,
};

const renderer = new Renderer(canvas, game, player, sprites);
const ui = new UI(game, sprites, controls, renderer);
const input = new Input(canvas, game, player, renderer, ui, controls);

function save() {
  try {
    localStorage.setItem(SAVE_KEY, JSON.stringify(game.serialize(player)));
  } catch (err) {
    console.error('Save failed:', err);
    game.notify('Save failed (storage unavailable).');
  }
}

ui.onSave = () => { save(); ui.toast('Saved.'); };
ui.onExport = async () => {
  try {
    await navigator.clipboard.writeText(JSON.stringify(game.serialize(player)));
    ui.toast('Save copied to clipboard.');
  } catch {
    ui.toast('Clipboard unavailable.');
  }
};
ui.onEndgame = () => {
  if (!confirm('Skip to endgame? This unlocks all research, grants resources and upgrades, and builds a demo megafactory near spawn (anything standing there is refunded).')) return;
  setupEndgame(game, player);
  renderer.chunks.clear();     // terrain/ore changed wholesale
  ui.togglePanel('help', false);
  ui.rebuildHotbar();
  ui.refreshOpenPanels();
  save();
};

ui.onReset = () => {
  if (!confirm('Start a new game? Your current save will be erased.')) return;
  localStorage.removeItem(SAVE_KEY);
  window.removeEventListener('beforeunload', save);
  location.reload();
};

window.addEventListener('beforeunload', save);

// -------------------------------------------------------------- Main loop --

// Debug/testing handle (also handy in the browser console).
window.chipfab = {
  get game() { return game; },
  get player() { return player; },
  renderer, ui, input, controls,
};

let last = performance.now();
let acc = 0;
let autosaveClock = 0;

function frame(now) {
  let dt = (now - last) / 1000;
  last = now;
  if (dt > 0.25) dt = 0.25; // tab was hidden; don't spiral

  // Fixed-step simulation.
  acc += dt;
  while (acc >= TICK_DT) {
    game.tick(TICK_DT);
    acc -= TICK_DT;
  }

  // Per-frame player movement (only when no panel is grabbing the keyboard —
  // panels don't capture keys, so always).
  player.update(game, input.moveInput(), dt);

  input.updateHover();
  renderer.render(controls, dt);
  ui.tick(dt);

  autosaveClock += dt;
  if (autosaveClock >= AUTOSAVE_INTERVAL) {
    autosaveClock = 0;
    save();
  }

  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);
