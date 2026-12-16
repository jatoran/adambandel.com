import { validateSave } from './validation.js';
import { log, flushLogs, getLogs } from '../diagnostics.js';
const KEY='palimpsest.save.v2', BACKUP='palimpsest.backup.v2';
export function loadGame(){
  let error=null;
  for(const key of [KEY,BACKUP])try{const raw=localStorage.getItem(key);if(!raw)continue;const game=validateSave(JSON.parse(raw).game);log('v2.save.loaded',{day:game.day,backup:key===BACKUP});return{ok:true,game,recovered:key===BACKUP};}catch(e){error=e.message;log('v2.save.load.failed',{message:e.message,key},'warn');}
  return{ok:false,error};
}
export function saveGame(game){
  try{const old=localStorage.getItem(KEY);if(old){try{validateSave(JSON.parse(old).game);localStorage.setItem(BACKUP,old);}catch{/* Preserve the last valid backup when the primary is damaged. */}}
    localStorage.setItem(KEY,JSON.stringify({savedAt:new Date().toISOString(),game}));log('v2.save.complete',{day:game.day,campuses:game.campuses.length});flushLogs();return{ok:true};
  }catch(e){log('v2.save.failed',{message:e.message},'warn');return{ok:false,error:'Browser storage is unavailable. Export your institute to preserve progress.'};}
}
export function download(name,data){const blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'});const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
export function exportGame(game){download(`palimpsest-civilization-day-${Math.floor(game.day)}.json`,{savedAt:new Date().toISOString(),game});log('v2.save.exported',{day:game.day});}
export async function importGame(file){if(!file||file.size>8*1024*1024)throw new Error('Use a save file smaller than 8 MB.');const game=validateSave(JSON.parse(await file.text()).game);log('v2.save.imported',{day:game.day});return game;}
export function exportDiagnostics(game){download('palimpsest-diagnostics-v2.json',{version:2,day:game.day,campuses:game.campuses.length,journal:getLogs()});}
export function hasLegacySave(){try{return Boolean(localStorage.getItem('palimpsest.save.v1'));}catch{return false;}}
