import { createGame, command, advance, placement, studioPlacement } from './simulation.js';
import { metrics, campusMetrics } from './metrics.js';
import { campusById } from './model.js';
import { DAY_SECONDS, DISTRICTS, STUDIO_ROOMS, OBJECTIVES, number, money } from './catalog.js';
import { AtlasRenderer } from './renderer.js';
import { GameUI, esc } from './ui.js';
import { loadGame, saveGame, exportGame, importGame, exportDiagnostics, hasLegacySave } from './persistence.js';
import { log, flushLogs } from '../diagnostics.js';
import { Ambience } from '../audio.js';

const loaded=loadGame();let state=loaded.ok?loaded.game:createGame();
let begun=false,speed=1,lastSpeed=1,lastFrame=0,lastUI=0,lastSave=0,lastLoggedMonth=-1,saveTimer;
let seenJournal=state.journal[0]?.id,seenAchievements=new Set(state.achieved),saveWarning=false;
const sound=new Ambience();
const renderer=new AtlasRenderer(document.getElementById('world-canvas'),()=>state,{
  buildStudio:(room,x,y)=>run({type:'build-studio',room,x,y}),
  build:(campus,district,floor,x,y)=>run({type:'build',campus,district,floor,x,y}),
  inspect:d=>{ui.inspect(d);log('v2.district.inspected',{id:d.id,campus:renderer.campusId});},
  inspectStudio:r=>ui.toast(STUDIO_ROOMS[r.type].name,STUDIO_ROOMS[r.type].description),
  site:site=>{ui.selectedSite=site;ui.setTab('campuses');},
  deck:()=>{ui.render();},
  empty:()=>{if(ui.tab==='district')ui.setTab('overview');},
  hover:()=>updateHint(),camera:()=>ui.render(),
});
if(state.campuses.length)renderer.setView('campus',state.campuses[0].id);
const ui=new GameUI(()=>state,renderer,handle);

function persist(show=false){if(!begun)return;const result=saveGame(state);lastSave=performance.now();document.getElementById('save-status').textContent=result.ok?'SAVED LOCALLY · '+new Date().toLocaleTimeString('en-US',{hour:'2-digit',minute:'2-digit'}):'SAVE UNAVAILABLE · EXPORT YOUR TIMELINE';if(show)ui.toast(result.ok?'Timeline saved':result.error,'',!result.ok);else if(!result.ok&&!saveWarning){ui.toast(result.error,'',true);saveWarning=true;}return result;}
function deferSave(){clearTimeout(saveTimer);saveTimer=setTimeout(()=>persist(),700);}
function run(action){const result=command(state,action);log(result.ok?'v2.command.applied':'v2.command.rejected',{day:state.day,command:action,reason:result.error},result.ok?'info':'warn','simulation');if(!result.ok){ui.toast(result.error,'',true);return result;}
  if(['build','build-studio','launch','research','establish','blueprint'].includes(action.type))sound.chime();
  if(action.type==='build')ui.toast(DISTRICTS[action.district].name+' commissioned',`${DISTRICTS[action.district].days} game days to completion. Escape cancels placement.`);
  if(action.type==='build-studio')ui.toast(STUDIO_ROOMS[action.room].name+' fitted out','Hire colleagues or place another room.');
  if(action.type==='upgrade')ui.toast('District density upgraded');
  if(action.type==='recruit')ui.toast(number(action.count)+' residents invited');
  if(action.type==='commission')ui.toast('Commission accepted','The work starts immediately. Use the time controls to advance.');
  ui.render();updateHint();deferSave();return result;
}
function tool(type){renderer.tool=type;document.getElementById('world-canvas').style.cursor=type?'crosshair':'grab';updateHint();ui.render();}
function updateHint(){const el=document.getElementById('placement-hint');el.hidden=!renderer.tool;document.querySelector('.vision-caption').hidden=Boolean(renderer.tool);if(!renderer.tool)return;
  const studio=renderer.mode==='studio',def=studio?STUDIO_ROOMS[renderer.tool]:DISTRICTS[renderer.tool];if(!def){el.hidden=true;return;}let message=studio?'Click an empty footprint on the founding floor.':'Click a district parcel. Roads and utility connections are provided.';
  if(renderer.hover){const p=studio?renderer.hover:renderer.plotAt(renderer.hover);const result=studio?studioPlacement(state,renderer.tool,p.x,p.y):placement(state,renderer.campusId,renderer.tool,renderer.floor,p.x,p.y);message=result.ok?`Ready to build · ${money(def.cost)}`:result.error;}
  el.innerHTML=`<strong>${def.name}</strong><small>${esc(message)}</small><small>ESC TO CANCEL · RIGHT DRAG TO PAN</small>`;
}
function setSpeed(value){speed=value;if(speed)lastSpeed=speed;document.querySelectorAll('[data-action="speed"]').forEach(el=>el.classList.toggle('active',Number(el.dataset.speed)===speed));log('v2.clock.speed',{speed});}
function selectCampus(id){const c=campusById(state,id);if(!c)return;renderer.setView('campus',id);ui.setTab('overview');tool(null);}
function confirm(title,body,action,attrs=''){ui.show(`<div class="modal-body"><div class="modal-heading"><h2>${title}</h2><button data-action="close-modal" aria-label="Cancel">×</button></div><p>${body}</p><div class="button-row"><button class="secondary" data-action="close-modal">Cancel</button><button class="primary" data-action="${action}" ${attrs}>Confirm</button></div></div>`);}
function currentCampus(){return ui.campus();}
async function handle(d,event){
  if(d.action!=='modal-closed')log('v2.ui.action',{action:d.action,tab:d.tab,id:d.id,campus:renderer.campusId},'info','ui');
  const c=currentCampus();
  try{switch(d.action){
    case 'begin':begun=true;ui.close();if(!loaded.ok)ui.setTab('enterprise');persist();break;
    case 'intro':ui.intro(begun||loaded.ok,hasLegacySave());break;
    case 'tab':tool(null);if(d.tab==='campuses')renderer.setView('world');if(d.tab==='build'&&['world','section'].includes(renderer.mode))renderer.setView(state.campuses.length?'campus':'studio',c?.id);ui.setTab(d.tab);break;
    case 'close-panel':document.querySelector('.management').classList.remove('open');break;
    case 'commission':run({type:'commission',sector:d.sector});break;
    case 'launch':run({type:'launch',sector:d.sector});break;
    case 'expand-venture':run({type:'expand-venture',id:d.id});break;
    case 'focus':run({type:'focus',value:d.value});break;
    case 'hire':run({type:'hire',role:d.role});break;
    case 'studio-automation':run({type:'studio-automation'});break;
    case 'studio-tool':if(renderer.mode!=='studio')renderer.setView('studio');tool(d.room);if(innerWidth<=740)document.querySelector('.management').classList.remove('open');break;
    case 'district-tool':if(!c)break;if(renderer.mode!=='campus')renderer.setView('campus',c.id);tool(d.district);if(innerWidth<=740)document.querySelector('.management').classList.remove('open');break;
    case 'build-filter':ui.category=d.value;ui.render();break;
    case 'research-filter':ui.researchFilter=d.value;ui.render();break;
    case 'site-select':ui.selectedSite=d.value;ui.render();break;
    case 'establish':{const name=document.getElementById('campus-name')?.value;const result=run({type:'establish',site:d.site,name});if(result.ok){selectCampus(result.campusId);ui.setTab('build');}break;}
    case 'select-campus':selectCampus(d.campus);break;
    case 'campus-select':if(d.value==='studio'){renderer.setView('studio');tool(null);ui.render();}else selectCampus(d.value);break;
    case 'view':if(['campus','section'].includes(d.view)&&!c)break;renderer.setView(d.view,c?.id);tool(null);ui.render();break;
    case 'deck':if(c){renderer.floor=Number(d.floor);renderer.selected=null;tool(null);ui.render();}break;
    case 'new-deck':if(c&&run({type:'new-deck',campus:c.id}).ok){renderer.mode='campus';renderer.campusId=c.id;renderer.floor=c.decks-1;renderer.home();ui.render();}break;
    case 'upgrade':case 'toggle-district':if(c)run({type:d.action,campus:c.id,id:d.id});break;
    case 'dismantle-confirm':confirm('Dismantle this district?','Its land will be reclaimed and 35% of its original construction cost recovered. Occupied housing requires replacement homes.','dismantle',`data-id="${esc(d.id)}"`);break;
    case 'dismantle':if(c&&run({type:'dismantle',campus:c.id,id:d.id}).ok){ui.close();ui.setTab('build');}break;
    case 'campus-policy':if(c)run({type:'campus-policy',campus:c.id,policy:d.policy,value:d.value});break;
    case 'recruit':if(c)run({type:'recruit',campus:c.id,count:Number(d.count)});break;
    case 'rename-dialog':if(c)ui.show(`<div class="modal-body"><div class="modal-heading"><h2>Name your institution</h2><button data-action="close-modal" aria-label="Cancel">×</button></div><label class="input-label">CAMPUS NAME<input id="rename-campus" maxlength="48" value="${esc(c.name)}" aria-label="Campus name"></label><div class="button-row">${buttonSafe('Save name','rename')}</div></div>`);break;
    case 'rename':if(c&&run({type:'rename',campus:c.id,name:document.getElementById('rename-campus').value}).ok)ui.close();break;
    case 'transfer-dialog':if(c)ui.show(`<div class="modal-body"><div class="modal-heading"><h2>Relocate a resident cohort</h2><button data-action="close-modal" aria-label="Cancel">×</button></div><p>Move residents from ${esc(c.name)} to another campus. Relocation costs $20 per person and requires completed homes at the destination.</p><label class="input-label">DESTINATION<select id="transfer-campus">${state.campuses.filter(to=>to.id!==c.id).map(to=>`<option value="${to.id}">${esc(to.name)} · ${number(campusMetrics(state,to).housing-to.residents)} available homes</option>`).join('')}</select></label><label class="input-label">RESIDENTS<input id="transfer-count" type="number" min="1" max="${c.residents-20}" value="100" aria-label="Residents to transfer"></label><div class="button-row">${buttonSafe('Relocate cohort','transfer')}</div></div>`);break;
    case 'transfer':if(c&&run({type:'transfer',from:c.id,to:document.getElementById('transfer-campus').value,count:Number(document.getElementById('transfer-count').value)}).ok){ui.close();ui.toast('Resident cohort relocated');}break;
    case 'director-toggle':if(c)run({type:'delegation',campus:c.id,key:'enabled',value:!c.delegation.enabled});break;
    case 'director-flag':if(c)run({type:'delegation',campus:c.id,key:d.key,value:!c.delegation[d.key]});break;
    case 'director-select':if(c)run({type:'delegation',campus:c.id,key:d.key,value:Number(d.value)});break;
    case 'director-blueprint':if(c)run({type:'delegation',campus:c.id,key:'blueprint',value:d.value});break;
    case 'apply-blueprint':if(c)run({type:'blueprint',campus:c.id,blueprint:d.blueprint,floor:renderer.floor});break;
    case 'save-blueprint-dialog':ui.show(`<div class="modal-body"><div class="modal-heading"><h2>A repeatable institution.</h2><button data-action="close-modal" aria-label="Cancel">×</button></div><p>Save this deck's district positions as a plan you can repeat at other campuses.</p><label class="input-label">BLUEPRINT NAME<input id="blueprint-name" maxlength="40" placeholder="My research district" aria-label="Blueprint name"></label><div class="button-row">${buttonSafe('Save this plan','save-blueprint')}</div></div>`);break;
    case 'save-blueprint':if(c&&run({type:'save-blueprint',campus:c.id,floor:renderer.floor,name:document.getElementById('blueprint-name').value}).ok){ui.close();ui.toast('Blueprint added to your library');}break;
    case 'research':run({type:'research',id:d.id});break;
    case 'research-automation':run({type:'research-automation'});break;
    case 'decide':run({type:'decide',id:d.id,choice:d.choice});break;
    case 'objective':run({type:'objective',value:d.value});break;
    case 'invest':run({type:'invest',sector:d.sector,amount:Number(d.amount)});break;
    case 'divest':run({type:'divest',sector:d.sector});break;
    case 'home':renderer.home();ui.render();break;
    case 'zoom-in':renderer.setZoom(renderer.zoom*1.18);break;
    case 'zoom-out':renderer.setZoom(renderer.zoom/1.18);break;
    case 'speed':setSpeed(Number(d.speed));break;
    case 'help':ui.help();break;
    case 'settings':ui.settings(sound.enabled);break;
    case 'save':persist(true);break;
    case 'close-modal':ui.close();break;
    case 'modal-closed':lastFrame=performance.now();break;
    case 'export':exportGame(state);ui.toast('Timeline exported');break;
    case 'import':document.getElementById('import-file').click();break;
    case 'diagnostics':exportDiagnostics(state);ui.toast('Diagnostic journal exported');break;
    case 'sound':await sound.toggle();ui.settings(sound.enabled);break;
    case 'restart-confirm':confirm('Start from zero again?','Your current timeline will be exported first. The new game begins in January 1990 with no money, staff, or campus.','restart');break;
    case 'restart':exportGame(state);persist();state=createGame(Date.now()>>>0);seenJournal=state.journal[0].id;seenAchievements=new Set();renderer.setView('studio',null);renderer.cache.clear();tool(null);begun=true;setSpeed(1);ui.close();ui.setTab('enterprise');persist();break;
  }}catch(error){log('v2.ui.failed',{action:d.action,message:error.message,stack:error.stack},'error');ui.toast(error.message||'This action could not be completed.','',true);}
}
function buttonSafe(text,action){return `<button class="primary" data-action="${action}">${text}</button>`;}
ui.modal.addEventListener('cancel',event=>{if(!begun)event.preventDefault();});
document.getElementById('import-file').addEventListener('change',async event=>{const file=event.target.files[0];if(!file)return;try{const imported=await importGame(file);if(begun){exportGame(state);persist();}state=imported;begun=true;seenJournal=state.journal[0]?.id;seenAchievements=new Set(state.achieved);renderer.cache.clear();renderer.setView(state.campuses.length?'campus':'studio',state.campuses[0]?.id||null);ui.close();ui.setTab('overview');persist();ui.toast('Timeline restored');}catch(error){log('v2.import.failed',{message:error.message},'warn');ui.toast('Import rejected',error.message,true);}event.target.value='';});
document.addEventListener('keydown',event=>{const key=event.key.toLowerCase();if((event.ctrlKey||event.metaKey)&&key==='s'){event.preventDefault();persist(true);return;}if(ui.modal.open||event.target.matches('input,select,textarea'))return;
  if(key===' '){event.preventDefault();setSpeed(speed?0:lastSpeed);return;}if(key==='escape'){tool(null);document.querySelector('.management').classList.remove('open');return;}
  const tabs={o:'overview',b:'build',r:'research',e:'enterprise',c:'campuses',i:'education',d:'directors',j:'journal'};
  if(tabs[key])handle({action:'tab',tab:tabs[key]});else if(key==='w')handle({action:'view',view:'world'});else if(key==='h')handle({action:'home'});else if(key==='?'||key==='f1'){event.preventDefault();ui.help();}else if(['1','2','3'].includes(key))setSpeed({'1':1,'2':12,'3':60}[key]);else if(key==='+'||key==='=')renderer.setZoom(renderer.zoom*1.15);else if(key==='-')renderer.setZoom(renderer.zoom/1.15);else if(key.startsWith('arrow')){event.preventDefault();renderer.pan.x+=key==='arrowleft'?30:key==='arrowright'?-30:0;renderer.pan.y+=key==='arrowup'?30:key==='arrowdown'?-30:0;}
});
document.addEventListener('visibilitychange',()=>{log('v2.visibility',{hidden:document.hidden});if(document.hidden){persist();flushLogs();}sound.suspend(document.hidden).catch(error=>log('v2.audio.failed',{message:error.message},'warn'));lastFrame=performance.now();});
window.addEventListener('pagehide',()=>{persist();flushLogs();});
function frame(now){const delta=lastFrame?Math.min(.2,(now-lastFrame)/1000):0;lastFrame=now;const playing=begun&&!ui.modal.open&&!document.hidden;
  if(playing&&speed)advance(state,delta*speed/DAY_SECONDS);renderer.speed=playing?speed:0;renderer.render(now);
  if(now-lastUI>=450){ui.render();lastUI=now;
    if(state.journal[0]?.id!==seenJournal){const index=state.journal.findIndex(n=>n.id===seenJournal),fresh=state.journal.slice(0,index<0?1:index);seenJournal=state.journal[0]?.id;for(const [i,n]of fresh.entries()){log('v2.simulation.event',{id:n.id,day:n.day,kind:n.kind,title:n.title});if(i<2&&['breakthrough','milestone','warning','campus','achievement'].includes(n.kind))ui.toast(n.title,n.body,n.kind==='warning');}}
    const month=Math.floor(state.day/30);if(begun&&month!==lastLoggedMonth){lastLoggedMonth=month;const m=metrics(state);log('v2.simulation.month',{day:Math.floor(state.day),cash:Math.round(state.cash),people:m.people,campuses:state.campuses.length,net:Math.round(m.net),divergence:state.world.divergence,automated:state.stats.automated});}
    if(state.achieved.includes(state.objective)&&!seenAchievements.has(state.objective)){seenAchievements.add(state.objective);persist();const m=metrics(state);ui.show(`<div class="modal-body"><div class="modal-heading"><div><div class="eyebrow">INSTITUTIONAL OBJECTIVE ACHIEVED</div><h2>${OBJECTIVES[state.objective].name}</h2></div><button data-action="close-modal" aria-label="Continue">×</button></div><p>You arrived with no capital. Your institutions now house ${number(m.people)} residents, educate ${number(m.learners)} learners, and operate across ${state.campuses.length} campuses.</p><p>The timeline continues. Choose another ambition or keep developing your civilization.</p><div class="button-row"><button class="primary" data-action="close-modal">Continue shaping the future ↗</button><button class="secondary" data-action="export">Export this timeline</button></div></div>`);}
  }
  if(begun&&now-lastSave>20000)persist();requestAnimationFrame(frame);
}
log('v2.session.started',{resumed:loaded.ok,day:state.day,version:2},'info','lifecycle');
ui.render();ui.intro(loaded.ok,hasLegacySave());if(loaded.recovered)ui.toast('Previous timeline recovered','The latest save was damaged; its valid backup was restored.');if(loaded.error&&!loaded.ok)ui.toast('Saved timeline could not be read',loaded.error,true);
requestAnimationFrame(frame);
