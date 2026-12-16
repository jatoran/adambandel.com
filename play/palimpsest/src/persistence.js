import { validateSave } from './simulation.js';
import { log, flushLogs, getLogs } from './diagnostics.js';
const KEY = 'palimpsest.save.v1';
const BACKUP = 'palimpsest.backup.v1';
export function hasSave() { try { return Boolean(localStorage.getItem(KEY) || localStorage.getItem(BACKUP)); } catch { return false; } }
export function saveGame(state) {
  try {
    const payload = JSON.stringify({ savedAt: new Date().toISOString(), game: state });
    const old = localStorage.getItem(KEY);
    if (old) localStorage.setItem(BACKUP, old);
    localStorage.setItem(KEY, payload);
    log('save.complete', { day: state.day, bytes: payload.length }); flushLogs();
    return { ok: true };
  } catch (e) { log('save.failed', { message: e.message }, 'warn', 'storage'); return { ok: false, error: 'Browser storage is unavailable or full. Export a save to keep your progress.' }; }
}
export function loadGame() {
  let error = null;
  for (const key of [KEY,BACKUP]) {
    try {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const payload = JSON.parse(raw); const game = validateSave(payload.game);
      log('save.loaded', { day: game.day, backup: key===BACKUP });
      return { ok: true, game, recovered: key===BACKUP };
    } catch(e) { error = e.message; log('save.load.failed',{key,message:e.message},'warn','storage'); }
  }
  return { ok: false, error: error ? `Saved data could not be read: ${error}` : 'No saved institute found.' };
}
function download(name, content) {
  const blob = new Blob([content],{type:'application/json'}); const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
}
export function exportGame(state) {
  download(`palimpsest-day-${Math.floor(state.day)+1}.json`,JSON.stringify({savedAt:new Date().toISOString(),game:state},null,2));
  log('save.exported',{day:state.day});
}
export async function importGame(file) {
  if(!file || file.size>5*1024*1024) throw new Error('Choose a save file smaller than 5 MB.');
  const data = JSON.parse(await file.text()); const game=validateSave(data.game);
  log('save.imported',{day:game.day,bytes:file.size}); return game;
}
export function exportDiagnostics(state) {
  log('diagnostics.exported'); flushLogs();
  download('palimpsest-diagnostics.json',JSON.stringify({version:1,exportedAt:new Date().toISOString(),summary:{day:state.day,rooms:state.rooms.length,residents:state.people.length,completed:state.completed},journal:getLogs()},null,2));
}
