// Global game constants.

export const TILE = 16;            // logical pixels per tile
export const WORLD_W = 256;        // tiles
export const WORLD_H = 256;
export const TICK_RATE = 30;       // simulation ticks per second
export const TICK_DT = 1 / TICK_RATE;

export const SPAWN_X = 128;
export const SPAWN_Y = 128;

export const PLAYER_SPEED = 5.2;   // tiles per second
export const HAND_MINE_TIME = 0.8; // seconds per ore
export const HAND_MINE_RANGE = 1.6; // tiles

export const INPUT_BUF_CAP = 8;    // per-ingredient machine input cap
export const OUTPUT_BUF_CAP = 10;  // per-item machine output cap
export const CHEST_CAP = 400;      // total items per chest
export const FUEL_CAP = 20;        // coal per generator
export const TUNNEL_MAX_SPAN = 6;  // tiles between underground belt ends

export const AUTOSAVE_INTERVAL = 30; // seconds
export const OFFLINE_CAP_HOURS = 8;  // max hours of offline compute

export const SAVE_KEY = 'chipfab_save_v1';
