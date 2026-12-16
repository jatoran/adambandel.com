import { FacilityRenderer, iso } from '../../src/renderer.js';
import { drawProp, drawPerson } from '../../src/art.js';
import { ROOMS } from '../../src/data.js';

const W=1920, H=1080, LENGTH=52.5, FPS=30;
const canvas=document.querySelector('#trailer'), ctx=canvas.getContext('2d',{alpha:false});
const gameCanvas=document.querySelector('#game');
const states=await fetch('./states.json').then(r=>{if(!r.ok)throw new Error('Trailer scenes unavailable.');return r.json();});
let state=states.initial;
const renderer=new FacilityRenderer(gameCanvas,()=>state);
renderer.labels=false;renderer.speed=1.5;renderer.drawCompass=()=>{};
const C={bg:'#101f24',paper:'#e9e9d7',mint:'#abd0b4',gold:'#e6c18a',muted:'#93aa9c'};
const serif='Georgia, serif',mono='Consolas, monospace',sans='Segoe UI, sans-serif';
const clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
const ease=v=>{v=clamp(v);return v*v*(3-2*v);};
const lerp=(a,b,t)=>a+(b-a)*t;
let currentShot=-1;
const shots=[
  {start:0,end:5,name:'Arrival'},
  {start:5,end:10,name:'The public face'},
  {start:10,end:15,name:'The founder'},
  {start:15,end:22.5,name:'Construction'},
  {start:22.5,end:30,name:'A place to belong'},
  {start:30,end:37.5,name:'Research'},
  {start:37.5,end:45,name:'Independent intelligence'},
  {start:45,end:52.5,name:'Palimpsest'},
];
function spaced(text,x,y,size=18,color=C.muted,spacing=4,align='left'){
  ctx.font=`${size}px ${mono}`;ctx.fillStyle=color;
  const total=[...text].reduce((sum,ch)=>sum+ctx.measureText(ch).width+spacing,0)-spacing;
  let cursor=align==='center'?x-total/2:align==='right'?x-total:x;
  for(const ch of text){ctx.fillText(ch,cursor,y);cursor+=ctx.measureText(ch).width+spacing;}
}
function text(value,x,y,size=72,color=C.paper,font=serif){ctx.font=`${size}px ${font}`;ctx.fillStyle=color;ctx.fillText(value,x,y);}
function line(x,y,w,color=C.gold){ctx.fillStyle=color;ctx.fillRect(x,y,w,2);}
function background(t){ctx.fillStyle=C.bg;ctx.fillRect(0,0,W,H);ctx.fillStyle='#2c423a';for(let x=24;x<W;x+=40)for(let y=24;y<H;y+=40){ctx.globalAlpha=.35+Math.sin(x*.01+y*.008+t*.4)*.12;ctx.fillRect(x,y,1,1);}ctx.globalAlpha=1;}
function camera(x,y,z,cx=1100,cy=575){renderer.zoom=z;const p=iso(x,y);renderer.pan.x=cx/2-480+32*z-p.x*z;renderer.pan.y=cy/2-270+211*z-p.y*z;}
function world(t,which,floor,x,y,z,cx=1100,cy=575,surface=false){state=states[which];renderer.floor=floor;renderer.surface=surface;camera(x,y,z,cx,cy);renderer.lastTime=t*1000-1000/FPS;renderer.render(t*1000);ctx.imageSmoothingEnabled=false;ctx.drawImage(gameCanvas,0,0,W,H);}
function veil(direction='left',strength=.86){const g=ctx.createLinearGradient(direction==='left'?0:W,0,direction==='left'?W*.78:W*.22,0);g.addColorStop(0,`rgba(9,22,26,${strength})`);g.addColorStop(.48,`rgba(9,22,26,${strength*.75})`);g.addColorStop(1,'rgba(9,22,26,0)');ctx.fillStyle=g;ctx.fillRect(0,0,W,H);}
function letterbox(){ctx.fillStyle='#0a171a';ctx.fillRect(0,0,W,58);ctx.fillRect(0,H-58,W,58);}
function furniture(kind,x,y,scale=3){ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);drawProp(ctx,kind,0,0,0,Date.now());ctx.restore();}
function caption(eyebrow,lines,sub,t,{x=110,y=572,size=72}={}){const alpha=ease(t/.7);const offset=(1-alpha)*18;ctx.save();ctx.globalAlpha=alpha;spaced(eyebrow,x,y-size-32+offset,16,C.gold,3);line(x,y-size-12+offset,56);lines.forEach((value,i)=>text(value,x,y+i*(size+9)+offset,size));if(sub)text(sub,x,y+lines.length*(size+9)+29+offset,23,C.muted,sans);ctx.restore();}
function frameIndex(t){return Math.min(shots.length-1,shots.findIndex(s=>t>=s.start&&t<s.end));}
function plateCard(x,y,w,h,field,title,kind,progress,t){ctx.fillStyle='#172c2ef0';ctx.fillRect(x,y,w,h);ctx.strokeStyle='#607462';ctx.lineWidth=1;ctx.strokeRect(x+.5,y+.5,w,h);line(x,y,64);spaced(field,x+28,y+36,12,C.muted,2);text(title,x+28,y+85,30);furniture(kind,x+w-48,y+87,1.8);ctx.fillStyle='#0c1f22';ctx.fillRect(x+28,y+h-41,w-56,4);ctx.fillStyle=C.mint;ctx.fillRect(x+28,y+h-41,(w-56)*progress,4);spaced(progress>=1?'BREAKTHROUGH':'EXPERIMENTS UNDERWAY',x+28,y+h-17,10,progress>=1?C.gold:C.muted,1.5);}
function timecode(t){return `${String(Math.floor(t/60)).padStart(2,'0')}:${String(Math.floor(t%60)).padStart(2,'0')}:${String(Math.floor(t%1*FPS)).padStart(2,'0')}`;}

function render(t){
  t=clamp(t,0,LENGTH-.00001);let shot=frameIndex(t);if(shot<0)shot=7;
  if(shot!==currentShot){currentShot=shot;renderer.agents.clear();renderer.hover=null;renderer.tool=null;renderer.selected=null;}
  const s=shots[shot],local=t-s.start,p=local/(s.end-s.start),q=ease(p);
  background(t);
  if(shot===0){
    const reveal=ease(local/1.2);ctx.globalAlpha=reveal;
    spaced('A SECOND BEGINNING',960,276,20,C.gold,6,'center');
    ctx.textAlign='center';text(local<1.1?'2026':'1990',960,594,238,C.paper,serif);ctx.textAlign='left';
    line(846,645,228,'#5d7162');spaced('YOU REMEMBER THE FUTURE.',960,725,21,C.mint,4,'center');
    spaced('THE WORLD HAS NOT BUILT IT YET.',960,775,17,C.muted,3,'center');ctx.globalAlpha=1;
    if(local>.68&&local<1.13){ctx.fillStyle='#aec5b224';for(let i=0;i<9;i++)ctx.fillRect(600,350+i*35,700,3);}
  }
  if(shot===1){
    world(t,'initial',0,14,13,lerp(1.04,1.2,q),1180,570,true);veil('left',.9);
    caption('NORTH RIDGE CAMPUS · 1990',['Thirty-six','years ahead.'],'An intelligence in your mind. A world still to build.',local,{y:470,size:83});
  }
  if(shot===2){
    world(t,'initial',0,13.5,11.5,lerp(3.5,3.9,q),1320,565);veil('left',.94);
    caption('FOUNDER INTERFACE · ONLINE',['Knowledge','is the beginning.'],'Turn future designs into working machinery.',local,{y:465,size:77});
    ctx.save();ctx.globalAlpha=ease((local-1.3)/.7);line(115,810,410,'#506c5f');spaced('NEURAL UPLINK',115,849,13,C.mint,3);spaced('2026 → 1990',525,849,13,C.gold,2,'right');ctx.restore();
  }
  if(shot===3){
    const original=states.mature.rooms;const foundingIds=new Set(states.initial.rooms.map(r=>r.id));
    let count=0;const staged=[];
    for(const r of original){if(r.floor!==0||foundingIds.has(r.id)){staged.push(r);continue;}const build=clamp((local-.25-count*.32)/1.15);count++;if(build>0)staged.push({...r,progress:build});}
    states.mature.rooms=staged;world(t,'mature',0,14,12,lerp(1.65,1.34,q),1100,570);states.mature.rooms=original;
    const g=ctx.createLinearGradient(0,100,0,450);g.addColorStop(0,'#0b1c22f0');g.addColorStop(1,'#0b1c2200');ctx.fillStyle=g;ctx.fillRect(0,58,W,430);
    caption('CONSTRUCTION AUTHORIZED',['Build beneath the surface.'],'Four underground levels. Every room has a purpose.',local,{x:110,y:208,size:67});
    ctx.fillStyle='#152b29ed';ctx.fillRect(122,844,377,106);spaced('ACTIVE CONSTRUCTION',148,875,12,C.gold,2);text(String(8+Math.min(count,Math.floor(local/.42))).padStart(2,'0'),148,924,36,C.paper,mono);text('rooms taking shape',215,919,20,C.muted,sans);
  }
  if(shot===4){
    world(t,'frontier',0,lerp(8,13,p),15,2.8,1230,580);veil('left',.92);
    caption('A PLACE TO BELONG',['Give your people','a life here.'],'Comfortable homes. An academy for the next generation.',local,{y:446,size:73});
    const alpha=ease((local-1)/.8);ctx.save();ctx.globalAlpha=alpha;
    const residents=[{role:'scientist',seed:87,label:'SCIENTISTS',x:165},{role:'engineer',seed:44,label:'ENGINEERS',x:325},{role:'technician',seed:19,label:'TECHNICIANS',x:485}];
    for(const person of residents){ctx.save();ctx.translate(person.x,849);ctx.scale(3,3);drawPerson(ctx,0,0,{...person,moving:false},t*1000);ctx.restore();spaced(person.label,person.x,888,10,C.muted,1.3,'center');}ctx.restore();
  }
  if(shot===5){
    world(t,'mature',0,lerp(15,17,q),lerp(10,13,q),2.9,1270,570);veil('left',.9);
    caption('RESEARCH PROGRAMS',['Build the next','breakthrough.'],'License discoveries to fund the next program.',local,{y:389,size:74});
    const cards=[['MICROELECTRONICS','Silicon spring','microscope'],['EMBODIED INTELLIGENCE','The tireless generation','robot'],['NEURAL ARCHITECTURE','A mind of its own','server']];
    for(let i=0;i<cards.length;i++){const a=ease((local-.6-i*.55)/.7);ctx.save();ctx.globalAlpha=a;const [field,title,kind]=cards[i];plateCard(115+i*556,740+(1-a)*25,526,190,field,title,kind,clamp((local-i*.8)/3),t);ctx.restore();}
  }
  if(shot===6){
    world(t,'frontier',3,17,13,lerp(2.7,1.68,q),1285,565);veil('left',.91);
    caption('B04 · THE FRONTIER',['An institution','beyond its founder.'],'Create intelligence that can discover without you.',local,{y:427,size:75});
    const alpha=ease((local-2.0)/.8);ctx.save();ctx.globalAlpha=alpha;line(116,808,370,'#5e7766');spaced('INDEPENDENT SCIENCE',116,849,15,C.mint,2.5);ctx.fillStyle=C.mint;ctx.beginPath();ctx.arc(509,844,5,0,Math.PI*2);ctx.fill();ctx.restore();
  }
  if(shot===7){
    world(t,'frontier',3,15,13,lerp(1.4,1.22,q),960,640);
    ctx.fillStyle='#091a1edf';ctx.fillRect(0,0,W,H);
    const alpha=ease(local/1);ctx.save();ctx.globalAlpha=alpha;
    spaced('A RESEARCH ARCOLOGY BUILDER',960,271,17,C.mint,6,'center');
    ctx.textAlign='center';text('PALIMPSEST',960,511,135,C.paper,serif);ctx.textAlign='left';
    line(835,568,250,C.gold);ctx.textAlign='center';text('The future has a foundation.',960,650,41,C.gold,serif);ctx.textAlign='left';
    spaced('START IN 1990. BUILD BEYOND 2026.',960,794,16,C.muted,4,'center');
    spaced('ORIGINAL PIXEL ART  /  A COMPLETE SINGLE-PLAYER CAMPAIGN',960,845,12,C.muted,2,'center');ctx.restore();
  }
  // A brief dip between scenes leaves the machinery visible for nearly the entire cut.
  if(shot>0&&shot<7){const transition=1-ease(local/.26);if(transition>0){ctx.fillStyle=`rgba(8,19,23,${transition})`;ctx.fillRect(0,0,W,H);}}
  if(t<.75||t>LENGTH-1.3){const fade=t<.75?1-ease(t/.75):ease((t-(LENGTH-1.3))/1.3);ctx.fillStyle=`rgba(6,14,17,${fade})`;ctx.fillRect(0,0,W,H);}
  letterbox();
  if(shot>0&&shot<7){spaced('PALIMPSEST',108,34,12,C.muted,4);spaced('IN-ENGINE FOOTAGE',1812,34,10,C.muted,3,'right');}
  const progress=t/LENGTH;ctx.fillStyle='#4c6755';ctx.fillRect(0,H-2,W*progress,2);
  return {shot:s.name,time:t};
}

async function record(){
  const stream=canvas.captureStream(FPS);
  const mime=['video/webm;codecs=vp9','video/webm;codecs=vp8'].find(type=>MediaRecorder.isTypeSupported(type));
  if(!mime)throw new Error('Browser video encoding is unavailable.');
  const recorder=new MediaRecorder(stream,{mimeType:mime,videoBitsPerSecond:14000000});
  const chunks=[];recorder.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};
  const complete=new Promise((resolve,reject)=>{recorder.onerror=e=>reject(e.error||new Error('Recording failed'));recorder.onstop=resolve;});
  currentShot=-1;renderer.agents.clear();renderer.tick=0;renderer.lastTime=0;render(0);
  recorder.start(1000);
  window.trailerRecording={status:'recording',duration:LENGTH,mime,startedAt:new Date().toISOString()};
  await new Promise(resolve=>{const start=performance.now();const tick=now=>{const t=(now-start)/1000;render(Math.min(t,LENGTH-.001));window.trailerRecording.time=t;if(t<LENGTH)requestAnimationFrame(tick);else resolve();};requestAnimationFrame(tick);});
  recorder.stop();await complete;stream.getTracks().forEach(track=>track.stop());
  const blob=new Blob(chunks,{type:mime});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='palimpsest-trailer-picture.webm';a.click();
  window.trailerRecording={status:'complete',bytes:blob.size,duration:LENGTH,mime};
  setTimeout(()=>URL.revokeObjectURL(url),30000);
  return window.trailerRecording;
}
window.trailer={render,record,length:LENGTH,shots};
window.trailerReady=true;
render(19);
