import { ROOMS, FLOORS } from './data.js';
import { createGame, command, advance, metrics, roomAt, placement, inBounds, indexOf } from './simulation.js';
import { FacilityRenderer } from './renderer.js';
import { GameUI, escapeHTML as esc } from './ui.js';
import { saveGame, loadGame, hasSave, exportGame, importGame, exportDiagnostics } from './persistence.js';
import { log, flushLogs } from './diagnostics.js';
import { Ambience } from './audio.js';

let state=createGame();let speed=1,lastSpeed=1,begun=false,lastFrame=0,lastUI=0,lastAutosave=0,saveTimer,simulationAccumulator=0;
let notifiedId=state.notifications[0].id;let victoryShown=false;let failedSaveShown=false;let loggedDay=-1;
const audio=new Ambience();
const loaded=hasSave()?loadGame():null;
if(loaded?.ok){state=loaded.game;notifiedId=state.notifications[0]?.id;victoryShown=state.victory;}
const renderer=new FacilityRenderer(document.getElementById('facility'),()=>state,{
  onSelect:r=>{if(r){ui.inspect(r);log('room.inspected',{roomId:r.id,type:r.type});}else if(ui.tab==='room')ui.setTab('overview');},
  onBuild:(type,floor,x,y,rotation)=>{run({type:'build',room:type,floor,x,y,rotation});},
  onExcavate:(floor,x,y)=>{if(inBounds(x,y)&&!state.floors[floor].tiles[indexOf(x,y)])run({type:'excavate',floor,x,y},true);},
  onHover:p=>{document.getElementById('map-coordinate').textContent=inBounds(p.x,p.y)?`${FLOORS[renderer.floor].label} · ${String(p.x).padStart(2,'0')} : ${String(p.y).padStart(2,'0')}`:'30 × 26 · SURVEY GRID';updateToolHint();},
  onZoom:zoom=>document.getElementById('zoom-label').textContent=`${Math.round(zoom*100)}%`,
});
const ui=new GameUI(()=>state,renderer,handle);

function persist(show=false){if(!begun)return;const result=saveGame(state);document.getElementById('save-status').textContent=result.ok?'SAVED LOCALLY · '+new Date().toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'}):'SAVE UNAVAILABLE · EXPORT YOUR PROGRESS';if(show)ui.toast(result.ok?'Institute saved':result.error,!result.ok);else if(!result.ok&&!failedSaveShown){ui.toast(result.error,true);failedSaveShown=true;}lastAutosave=performance.now();}
function scheduleSave(){clearTimeout(saveTimer);saveTimer=setTimeout(()=>persist(),650);}
function run(action,quiet=false){const result=command(state,action);log(result.ok?'command.applied':'command.rejected',{command:action,day:state.day,...(!result.ok?{reason:result.error}:{})},result.ok?'info':'warn','simulation');if(!result.ok){if(!quiet)ui.toast(result.error,true);return result;}
  if(action.type==='build'){ui.toast(`${ROOMS[action.room].name} commissioned`,false,'Construction is underway. Escape returns to inspection.');audio.chime();}
  if(action.type==='excavate'){}else if(action.type==='hire')ui.toast('A new colleague has arrived');else if(action.type==='promote')ui.toast('Living tier upgraded');else if(action.type==='retrain')ui.toast('Retraining complete');else if(action.type==='research')ui.toast('Research program commissioned');else if(action.type==='upgrade')ui.toast('Room upgraded');
  ui.render();scheduleSave();return result;
}
function setSpeed(value){speed=value;if(speed)lastSpeed=speed;document.querySelectorAll('[data-action="speed"]').forEach(el=>el.classList.toggle('active',Number(el.dataset.speed)===speed));log('simulation.speed',{speed});}
function setTool(tool){renderer.tool=tool;renderer.surface=false;renderer.rotation=0;document.getElementById('facility').style.cursor=tool?'crosshair':'grab';updateToolHint();ui.render();}
function updateToolHint(){const el=document.getElementById('tool-hint');el.hidden=!renderer.tool;if(!renderer.tool)return;if(renderer.tool==='excavate'){el.innerHTML='<b>Excavation mode</b> · $120 per tile<small>CLICK OR DRAG FROM EXISTING SPACE · ESC TO CANCEL</small>';return;}
  const d=ROOMS[renderer.tool];let message='Click an excavated footprint to begin construction';if(renderer.hover){const valid=placement(state,renderer.tool,renderer.floor,renderer.hover.x,renderer.hover.y,renderer.rotation);message=valid.ok?'Ready to build · Click to place':valid.error;}
  el.innerHTML=`<b>${d.name}</b><small>${esc(message)}</small><small>R TO ROTATE · ESC TO CANCEL</small>`;
}
function closeIfOpen(){if(ui.modal.open)ui.closeModal();}
function confirm(title,body,action,extra=''){ui.showModal(`<div class="modal-body"><div class="modal-header"><h2>${title}</h2><button class="close-button" data-action="close-modal" aria-label="Cancel">×</button></div><p>${body}</p><div class="button-row"><button class="secondary-button" data-action="close-modal">Cancel</button><button class="primary-button gold" data-action="${action}" ${extra}>Confirm</button></div></div>`);}
async function handle(d,event){
  const a=d.action;
  if(a!=='modal-closed')log('ui.action',{action:a,tab:d.tab,id:d.id},'info','ui');
  try{switch(a){
    case 'begin':begun=true;closeIfOpen();ui.toast(loaded?.ok?'Welcome back to the institute':'Your founding team is ready',false,loaded?.ok?'Your saved timeline has been restored.':'The first research program is underway. Press ? for the field guide.');persist();break;
    case 'intro':ui.intro(begun||Boolean(loaded?.ok));break;
    case 'tab':setTool(null);ui.setTab(d.tab);break;
    case 'close-panel':document.querySelector('.side-panel').classList.remove('open');break;
    case 'build-filter':ui.buildCategory=d.filter;ui.render();break;
    case 'research-filter':ui.researchTab=d.filter;ui.render();break;
    case 'people-filter':ui.peopleTab=d.filter;ui.render();break;
    case 'build-tool':setTool(d.room);if(matchMedia('(max-width:720px)').matches)document.querySelector('.side-panel').classList.remove('open');break;
    case 'excavate':setTool(renderer.tool==='excavate'?null:'excavate');if(matchMedia('(max-width:720px)').matches)document.querySelector('.side-panel').classList.remove('open');break;
    case 'start-research':run({type:'research',id:d.id});break;
    case 'decide':run({type:'decide',id:d.id,choice:d.choice});audio.chime();break;
    case 'hire':case 'promote':case 'clearance':case 'upgrade':case 'toggle-room':run({type:a,id:d.id});break;
    case 'retrain':run({type:'retrain',id:d.id,role:d.role});break;
    case 'dismantle-confirm':confirm('Reclaim this space?','The room will be dismantled and 40% of its original construction cost returned. Occupied residences need replacement homes first.','dismantle',`data-id="${esc(d.id)}"`);break;
    case 'dismantle':if(run({type:'dismantle',id:d.id}).ok){closeIfOpen();ui.setTab('build');}break;
    case 'policy':run({type:'policy',policy:d.policy,value:d.value});break;
    case 'loan':case 'repay':run({type:a});break;
    case 'event':run({type:'event',choice:Number(d.choice)});break;
    case 'floor':if(state.floors[Number(d.floor)]?.unlocked){renderer.setFloor(Number(d.floor));setTool(null);closeIfOpen();ui.render();}break;
    case 'surface':renderer.surface=true;setTool(null);renderer.surface=true;renderer.home();closeIfOpen();ui.render();break;
    case 'section':ui.section();break;
    case 'utility':renderer.overlay=renderer.overlay==='power'?'none':'power';ui.toast(renderer.overlay==='power'?'Utility overlay enabled':'Utility overlay hidden',false,'Gold rooms supply power. Blue rooms consume it.');break;
    case 'labels':renderer.labels=!renderer.labels;document.querySelector('[data-action="labels"]').classList.toggle('active',renderer.labels);break;
    case 'home':renderer.home();ui.render();break;
    case 'zoom-in':renderer.setZoom(renderer.zoom*1.2);break;
    case 'zoom-out':renderer.setZoom(renderer.zoom/1.2);break;
    case 'speed':setSpeed(Number(d.speed));break;
    case 'save':persist(true);break;
    case 'help':ui.help();break;
    case 'settings':ui.settings(audio.enabled);break;
    case 'close-modal':ui.closeModal();break;
    case 'modal-closed':lastFrame=performance.now();break;
    case 'export':exportGame(state);ui.toast('Save exported');break;
    case 'import':document.getElementById('import-file').click();break;
    case 'diagnostics':exportDiagnostics(state);ui.toast('Diagnostic journal exported');break;
    case 'sound':await audio.toggle();ui.settings(audio.enabled);break;
    case 'restart-confirm':confirm('Write a different future?','Your current institute will be downloaded as a save file before a new 1990 timeline begins.','restart');break;
    case 'restart':exportGame(state);persist();state=createGame(Date.now()>>>0);renderer.agents.clear();renderer.setFloor(0);ui.setTab('overview');setTool(null);setSpeed(1);begun=true;victoryShown=false;notifiedId=state.notifications[0].id;closeIfOpen();persist();ui.toast('A second beginning. Welcome to 1990.');log('campaign.started',{seed:state.seed});break;
  }}catch(error){log('action.failed',{action:a,message:error.message,stack:error.stack},'error');ui.toast(error.message||'This action could not be completed.',true);}
}
document.getElementById('import-file').addEventListener('change',async event=>{const file=event.target.files[0];if(!file)return;try{const incoming=await importGame(file);if(begun){exportGame(state);persist();}state=incoming;begun=true;victoryShown=state.victory;renderer.agents.clear();renderer.setFloor(0);ui.setTab('overview');setTool(null);notifiedId=state.notifications[0]?.id;closeIfOpen();persist();ui.toast('Institute restored from imported save');}catch(error){log('save.import.failed',{message:error.message},'warn','storage');ui.toast('Could not import save: '+error.message,true);}event.target.value='';});
document.addEventListener('keydown',event=>{
  if((event.ctrlKey||event.metaKey)&&event.key.toLowerCase()==='s'){event.preventDefault();persist(true);return;}
  if(event.target.matches('input,select,textarea')||ui.modal.open)return;
  const key=event.key.toLowerCase();
  if(key===' '){event.preventDefault();setSpeed(speed?0:lastSpeed);return;}
  if(key==='escape'){setTool(null);renderer.selected=null;document.querySelector('.side-panel').classList.remove('open');return;}
  if(key==='r'&&renderer.tool&&renderer.tool!=='excavate'){renderer.rotation=renderer.rotation?0:1;updateToolHint();return;}
  const tabs={o:'overview',b:'build',r:'research',c:'people',i:'institute',j:'journal'};
  if(tabs[key]){setTool(null);ui.setTab(tabs[key]);return;}
  if(key==='e'){ui.setTab('build');setTool(renderer.tool==='excavate'?null:'excavate');}
  else if(key==='h')renderer.home();else if(key==='l')handle({action:'labels'});else if(key==='?'||key==='f1'){event.preventDefault();ui.help();}
  else if(['1','2','3'].includes(key))setSpeed({'1':1,'2':3,'3':10}[key]);
  else if(key==='+'||key==='=')renderer.setZoom(renderer.zoom*1.15);else if(key==='-')renderer.setZoom(renderer.zoom/1.15);
  else if(['arrowleft','arrowright','arrowup','arrowdown'].includes(key)){event.preventDefault();renderer.pan.x+=key==='arrowleft'?35:key==='arrowright'?-35:0;renderer.pan.y+=key==='arrowup'?35:key==='arrowdown'?-35:0;}
});
document.addEventListener('visibilitychange',()=>{log('session.visibility',{hidden:document.hidden});if(document.hidden){persist();flushLogs();}audio.suspend(document.hidden).catch(error=>log('audio.suspend.failed',{message:error.message},'warn'));lastFrame=performance.now();});
window.addEventListener('pagehide',()=>{persist();flushLogs();});
function frame(now){
  const delta=lastFrame?Math.min(.25,(now-lastFrame)/1000):0;lastFrame=now;
  const playing=begun&&!ui.modal.open&&!document.hidden;
  if(playing&&speed){simulationAccumulator+=delta*speed;while(simulationAccumulator>=.125){advance(state,.125);simulationAccumulator-=.125;}renderer.speed=speed;}else renderer.speed=0;
  renderer.render(now);
  if(now-lastUI>400){ui.render();lastUI=now;if(state.notifications[0]?.id!==notifiedId){const index=state.notifications.findIndex(n=>n.id===notifiedId);const fresh=state.notifications.slice(0,index<0?1:index);notifiedId=state.notifications[0]?.id;for(const [i,n] of fresh.entries()){log('simulation.notification',{id:n.id,day:n.day,title:n.title,kind:n.kind});if(i<2&&['breakthrough','milestone','warning'].includes(n.kind)){ui.toast(n.title,n.kind==='warning',n.body);if(n.kind==='breakthrough')audio.chime();}}}if(begun&&Math.floor(state.day)!==loggedDay){loggedDay=Math.floor(state.day);log('simulation.day',{day:loggedDay,cash:Math.round(state.cash),residents:state.people.length,rooms:state.rooms.length,program:state.activeResearch,completed:state.completed.length});}if(state.victory&&!victoryShown){victoryShown=true;persist();ui.victory();}}
  if(begun&&now-lastAutosave>20000)persist();
  requestAnimationFrame(frame);
}
log('session.started',{version:1,resumed:Boolean(loaded?.ok),seed:state.seed},'info','lifecycle');
ui.render();ui.intro(Boolean(loaded?.ok));
if(loaded&&!loaded.ok)ui.toast(loaded.error,true);if(loaded?.recovered)ui.toast('Recovered your previous save',false,'The latest save was unreadable; its backup was restored.');
requestAnimationFrame(frame);
