import { GRID, DISTRICTS, STUDIO_ROOMS, SITES, number } from './catalog.js';
import { districtAt, campusById, plotValid } from './model.js';
import { placement, studioPlacement } from './simulation.js';
import { drawDistrict, drawArcology, drawMiniPerson } from './city-art.js';
import { drawProp, drawPerson, drawTree } from '../art.js';

export const iso = (x, y) => ({ x: (x - y) * 16, y: (x + y) * 8 });
const polygon = (c, points, color, stroke) => { c.beginPath(); points.forEach((p, i) => i ? c.lineTo(Math.round(p[0]), Math.round(p[1])) : c.moveTo(Math.round(p[0]), Math.round(p[1]))); c.closePath(); if (color) { c.fillStyle = color; c.fill(); } if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.stroke(); } };
const tile = (c, x, y, color, stroke) => polygon(c, [[x,y-8],[x+16,y],[x,y+8],[x-16,y]], color, stroke);
const noise = (x, y) => (((x * 73856093) ^ (y * 19349663)) >>> 0) % 100 / 100;

export class AtlasRenderer {
  constructor(canvas, getState, callbacks = {}) {
    this.canvas = canvas; this.ctx = canvas.getContext('2d', { alpha: false }); this.getState = getState; this.callbacks = callbacks;
    this.mode = 'studio'; this.campusId = null; this.floor = 0; this.selected = null; this.tool = null; this.zoom = 1; this.pan = { x: 0, y: 0 }; this.hover = null; this.labels = true;
    this.clock = 0; this.lastTime = 0; this.speed = 1; this.cache = new Map(); this.hitboxes = []; this.drag = null; this.lastMode = '';
    new ResizeObserver(() => this.resize()).observe(canvas);
    canvas.addEventListener('contextmenu', e => e.preventDefault());
    canvas.addEventListener('pointerdown', e => { canvas.setPointerCapture(e.pointerId); this.drag = { x: e.offsetX, y: e.offsetY, px: this.pan.x, py: this.pan.y, button: e.button, moved: false }; this.hover = this.toGrid(e.offsetX, e.offsetY); });
    canvas.addEventListener('pointermove', e => { this.mouse = { x: e.offsetX, y: e.offsetY }; this.hover = this.toGrid(e.offsetX, e.offsetY); if (this.drag) { const dx = e.offsetX - this.drag.x, dy = e.offsetY - this.drag.y; if (Math.abs(dx) + Math.abs(dy) > 5) this.drag.moved = true; if (this.drag.moved && (!this.tool || this.drag.button !== 0)) { this.pan.x = this.drag.px + dx; this.pan.y = this.drag.py + dy; } } this.callbacks.hover?.(this.hover); });
    canvas.addEventListener('pointerup', e => { if (this.drag && !this.drag.moved && e.button === 0) this.click(e.offsetX, e.offsetY); this.drag = null; });
    canvas.addEventListener('pointercancel', () => this.drag = null);
    canvas.addEventListener('wheel', e => { e.preventDefault(); this.setZoom(this.zoom * (e.deltaY < 0 ? 1.1 : 1/1.1)); }, { passive: false });
    this.resize();
  }
  resize() { const box = this.canvas.getBoundingClientRect(); this.canvas.width = Math.max(1, Math.round(box.width)); this.canvas.height = Math.max(1, Math.round(box.height)); this.ctx.imageSmoothingEnabled = false; if (!this.initialized && box.width > 10) { this.home(); this.initialized = true; } }
  home() { const width = this.canvas.width, height = this.canvas.height; this.zoom = this.mode === 'studio' ? Math.min(width / 550, (height - 130) / 340) : Math.min((width - 75) / 810, (height - 150) / 565); this.zoom = Math.max(.43, Math.min(2.8, this.zoom)); this.pan = { x: 0, y: this.mode === 'studio' ? 40 : 75 }; }
  setZoom(value) { this.zoom = Math.max(.4, Math.min(3.5, value)); this.callbacks.camera?.(); }
  setView(mode, campusId = this.campusId) { this.mode = mode; this.campusId = campusId; this.floor = 0; this.tool = null; this.selected = null; this.home(); }
  origin() { const center = this.mode === 'studio' ? iso(5.5, 4.5) : iso(11.5,11.5); return { x: this.canvas.width/2 - center.x*this.zoom + this.pan.x, y: this.canvas.height/2 - center.y*this.zoom + this.pan.y }; }
  screen(x,y) { const p=iso(x,y),o=this.origin(); return {x:o.x+p.x*this.zoom,y:o.y+p.y*this.zoom}; }
  toGrid(x,y) { const o=this.origin(),xx=(x-o.x)/this.zoom,yy=(y-o.y)/this.zoom;return{x:Math.floor(xx/32+yy/16+.5),y:Math.floor(yy/16-xx/32+.5)}; }
  plotAt(p) { return {x:Math.floor(p.x/4)*4+1,y:Math.floor(p.y/4)*4+1}; }
  click(x,y) {
    const s=this.getState();
    if(this.mode==='world') { const hit=[...this.hitboxes].reverse().find(h=>Math.hypot(x-h.x,y-h.y)<h.r);if(hit)this.callbacks.site?.(hit.site);return; }
    if(this.mode==='section') { const hit=this.hitboxes.find(h=>x>h.x&&x<h.x+h.w&&y>h.y&&y<h.y+h.h);if(hit){this.mode='campus';this.floor=hit.floor;this.home();this.callbacks.deck?.(hit.floor);}return; }
    const p=this.toGrid(x,y);
    if(this.tool){if(this.mode==='studio')this.callbacks.buildStudio?.(this.tool,p.x,p.y);else{const at=this.plotAt(p);this.callbacks.build?.(this.campusId,this.tool,this.floor,at.x,at.y);}return;}
    if(this.mode==='studio'){const r=s.studio.rooms.find(r=>p.x>=r.x&&p.x<r.x+3&&p.y>=r.y&&p.y<r.y+2);if(r)this.callbacks.inspectStudio?.(r);return;}
    const campus=campusById(s,this.campusId);if(!campus)return;
    const d=districtAt(campus,this.floor,p.x,p.y)||[...this.hitboxes].reverse().find(h=>x>=h.x&&x<=h.x+h.w&&y>=h.y&&y<=h.y+h.h)?.district;
    if(d){this.selected=d.id;this.callbacks.inspect?.(d);}else{this.selected=null;this.callbacks.empty?.();}
  }
  sprite(d,time) {
    const phase=Math.floor(time/1000)%2,progress=Math.floor(d.progress*12)/12;
    const key=`${d.type}:${d.level}:${progress}:${phase}:${Number(d.id.split('-').at(-1))%5}`;
    if(!this.cache.has(key)){const sprite=document.createElement('canvas');sprite.width=144;sprite.height=192;drawDistrict(sprite.getContext('2d'),d.type,72,156,{level:d.level,progress,seed:Number(d.id.split('-').at(-1))%5,time:phase*1100});if(this.cache.size>=360)this.cache.delete(this.cache.keys().next().value);this.cache.set(key,sprite);}
    return this.cache.get(key);
  }
  render(time) {
    const delta=Math.min(.06,(time-this.lastTime)/1000||0);this.lastTime=time;this.clock+=delta*Math.min(2,Math.max(0,this.speed));const c=this.ctx,s=this.getState();
    c.fillStyle='#101f25';c.fillRect(0,0,this.canvas.width,this.canvas.height);c.fillStyle='#2a3a3e';for(let y=20;y<this.canvas.height;y+=36)for(let x=20;x<this.canvas.width;x+=36)c.fillRect(x,y,1,1);this.hitboxes=[];
    if(this.mode==='world'){this.renderWorld(c,s);return;}if(this.mode==='section'){this.renderSection(c,s);return;}
    const o=this.origin();c.save();c.translate(Math.round(o.x),Math.round(o.y));c.scale(this.zoom,this.zoom);c.imageSmoothingEnabled=false;
    if(this.mode==='studio')this.renderStudio(c,s);else this.renderCampus(c,s);
    c.restore();
    c.fillStyle='#93a995';c.font='10px Consolas,monospace';c.fillText(this.mode==='studio'?'FOUNDING WORKSPACE · 12 × 10':'DISTRICT PLAN · 36 PARCELS PER DECK',23,this.canvas.height-23);
    c.fillStyle='#59736a';c.fillText('DRAG TO PAN / SCROLL TO ZOOM',23,this.canvas.height-8);
  }
  renderStudio(c,s) {
    const corners=[iso(-.5,-.5),iso(11.5,-.5),iso(11.5,9.5),iso(-.5,9.5)];
    polygon(c,[[corners[1].x,corners[1].y],[corners[2].x,corners[2].y],[corners[3].x,corners[3].y],[corners[3].x,corners[3].y+12],[corners[2].x,corners[2].y+12],[corners[1].x,corners[1].y+12]],'#2a423d');
    for(let y=0;y<10;y++)for(let x=0;x<12;x++){const p=iso(x,y);const r=s.studio.rooms.find(r=>x>=r.x&&x<r.x+3&&y>=r.y&&y<r.y+2);tile(c,p.x,p.y,r?STUDIO_ROOMS[r.type].color:'#62746a','#1b383133');}
    const objects=[];
    for(let x=0;x<12;x++){const p=iso(x,0);polygon(c,[[p.x,p.y-8],[p.x+16,p.y],[p.x+16,p.y-24],[p.x,p.y-32]],'#a7b4a0');polygon(c,[[p.x+3,p.y-25],[p.x+13,p.y-20],[p.x+13,p.y-10],[p.x+3,p.y-15]],'#83b4a3');}
    for(let y=0;y<10;y++){const p=iso(0,y);polygon(c,[[p.x-16,p.y],[p.x,p.y-8],[p.x,p.y-32],[p.x-16,p.y-24]],'#7c9283');}
    objects.push({depth:2,draw:()=>{const p=iso(1,1);drawProp(c,'terminal',p.x,p.y,0,this.clock*1000);drawPerson(c,p.x-6,p.y+6,{role:'founder',seed:13,moving:false},this.clock*1000);}});
    for(const r of s.studio.rooms){const p=iso(r.x+1,r.y+.5),def=STUDIO_ROOMS[r.type];objects.push({depth:r.x+r.y+2,draw:()=>{drawProp(c,def.icon,p.x-16,p.y,1,this.clock*1000);drawProp(c,def.icon,p.x+16,p.y,2,this.clock*1000);}});}
    for(const [x,y]of[[0,8],[10,0],[11,9]]){const p=iso(x,y);objects.push({depth:x+y,draw:()=>drawProp(c,'plant',p.x,p.y,0,0)});}
    for(let i=0;i<s.studio.crew.length;i++){const p=s.studio.crew[i],room=s.studio.rooms[i%Math.max(1,s.studio.rooms.length)];if(room){const x=room.x+(i%3),y=room.y+1,pos=iso(x,y);objects.push({depth:x+y+.1,draw:()=>drawPerson(c,pos.x,pos.y,{...p,role:p.role==='science'?'scientist':p.role==='creative'?'engineer':'technician',moving:false},this.clock*1000)});}}
    objects.sort((a,b)=>a.depth-b.depth).forEach(o=>o.draw());
    if(this.tool&&this.hover){const valid=studioPlacement(s,this.tool,this.hover.x,this.hover.y),def=STUDIO_ROOMS[this.tool];if(def)for(let y=0;y<def.h;y++)for(let x=0;x<def.w;x++){const p=iso(this.hover.x+x,this.hover.y+y);tile(c,p.x,p.y,valid.ok?'#c1e0b788':'#e0ac8a88',valid.ok?'#d5edc1':'#efbca1');}}
    if(!s.studio.rooms.length){c.fillStyle='#d6d3b8';c.font='10px Consolas,monospace';c.textAlign='center';const p=iso(7,5);c.fillText('A BORROWED DESK.',p.x,p.y);c.fillStyle='#b1bba4';c.font='7px Consolas,monospace';c.fillText('A DIFFERENT FUTURE.',p.x,p.y+13);c.textAlign='left';}
  }
  renderCampus(c,s) {
    const campus=campusById(s,this.campusId);if(!campus)return;
    const a=iso(-.5,-.5),b=iso(23.5,-.5),d=iso(23.5,23.5),e=iso(-.5,23.5);
    for(let i=3;i>=0;i--){const depth=12+i*4;polygon(c,[[b.x,b.y],[d.x,d.y],[d.x,d.y+depth],[b.x,b.y+depth]],['#3d5752','#304843','#2b3e3d','#203333'][i]);polygon(c,[[e.x,e.y],[d.x,d.y],[d.x,d.y+depth],[e.x,e.y+depth]],['#304842','#2d413d','#203535','#182d30'][i]);}
    for(let y=0;y<GRID;y++)for(let x=0;x<GRID;x++){const p=iso(x,y);const road=x%4===0||y%4===0;tile(c,p.x,p.y,road?'#344d4d':noise(x,y)>.5?'#50655a':'#4c6257',road?'#6a887221':'#243c3622');if(road&&(x+y)%3===0)tile(c,p.x,p.y,'#566d5d22');}
    const districts=campus.districts.filter(d=>d.floor===this.floor).sort((a,b)=>a.x+a.y-b.x-b.y);
    for(let y=1;y<GRID;y+=4)for(let x=1;x<GRID;x+=4){if(districtAt(campus,this.floor,x,y))continue;const p=iso(x+1,y+1);polygon(c,[[p.x,p.y-22],[p.x+43,p.y],[p.x,p.y+22],[p.x-43,p.y]],null,'#768b674a');c.fillStyle='#7b9364';c.fillRect(p.x-2,p.y,5,1);c.fillRect(p.x,p.y-2,1,5);}
    for(const district of districts){const p=iso(district.x+1,district.y+1);const sprite=this.sprite(district,this.clock*1000);c.globalAlpha=district.enabled?1:.45;c.drawImage(sprite,Math.round(p.x-72),Math.round(p.y-156));c.globalAlpha=1;const screen=this.screen(district.x+1,district.y+1);this.hitboxes.push({x:screen.x-43*this.zoom,y:screen.y-100*this.zoom,w:86*this.zoom,h:125*this.zoom,district});
      if(district.id===this.selected){polygon(c,[[p.x,p.y-24],[p.x+47,p.y],[p.x,p.y+24],[p.x-47,p.y]],'#e4cb8915','#f1d39a');}
      if(district.progress<1){c.fillStyle='#112b2e';c.fillRect(p.x-22,p.y+13,44,3);c.fillStyle='#e1bd81';c.fillRect(p.x-22,p.y+13,44*district.progress,3);}
    }
    const pedestrians=Math.min(55,Math.floor(campus.residents/160)+8);
    for(let i=0;i<pedestrians;i++){const lane=(i%6)*4,phase=(this.clock*(.42+(i%3)*.1)+i*3.1)%24;const p=i%2?iso(lane,phase):iso(phase,lane);drawMiniPerson(c,p.x,p.y,i,this.clock*1000);}
    for(let i=0;i<5;i++){const x=(this.clock*(1+i*.12)+i*5)%24,p=iso(x,12);c.fillStyle=i%2?'#e4bc74':'#a9caba';c.fillRect(Math.round(p.x-3),Math.round(p.y-3),7,3);c.fillStyle='#22373e';c.fillRect(Math.round(p.x-2),Math.round(p.y),2,1);}
    if(this.hover&&this.tool){const at=this.plotAt(this.hover);if(plotValid(at.x,at.y)){const p=iso(at.x+1,at.y+1),valid=placement(s,campus.id,this.tool,this.floor,at.x,at.y);polygon(c,[[p.x,p.y-24],[p.x+48,p.y],[p.x,p.y+24],[p.x-48,p.y]],valid.ok?'#b2d5b055':'#dfa08455',valid.ok?'#cae1ba':'#e8b096');c.globalAlpha=.65;const ghost={id:'ghost-1',type:this.tool,level:1,progress:1};c.drawImage(this.sprite(ghost,0),p.x-72,p.y-156);c.globalAlpha=1;}}
    if(this.labels){for(const district of districts){if(district.id!==this.selected&&district.progress>=1&&district.type!=='headquarters')continue;const p=iso(district.x+1,district.y+1);c.font='7px Consolas,monospace';const text=DISTRICTS[district.type].name.toUpperCase(),width=c.measureText(text).width;c.fillStyle='#152d2ff2';c.fillRect(p.x-width/2-4,p.y+26,width+8,11);c.fillStyle=district.id===this.selected?'#efce93':'#b8cbb5';c.fillText(text,p.x-width/2,p.y+34);}}
  }
  renderSection(c,s) {
    const campus=campusById(s,this.campusId);if(!campus)return;
    const width=this.canvas.width,height=this.canvas.height;
    const scale=Math.min((width-50)/300,(height-320)/215);
    c.save();c.translate(width*.46,height*.69);c.scale(scale,scale);drawArcology(c,0,0,{levels:campus.decks,seed:4,time:Math.floor(this.clock)*1000,population:campus.residents});c.restore();
    const x=Math.min(width-195,width*.69),top=Math.max(160,height*.24);
    c.fillStyle='#dcc28e';c.font='22px Georgia,serif';c.fillText(number(campus.residents)+' residents',40,height-78);c.font='11px Consolas,monospace';c.fillStyle='#9eb3a4';c.fillText(`${campus.decks} STRUCTURAL DECKS · ${campus.districts.length} DISTRICTS`,40,height-52);
    for(let floor=campus.decks-1;floor>=0;floor--){const yy=top+(campus.decks-1-floor)*34;c.fillStyle=floor===this.floor?'#3c5140':'#213938';c.fillRect(x,yy,175,28);c.strokeStyle='#5a71605a';c.strokeRect(x,yy,175,28);c.fillStyle='#c3d2b9';c.font='10px Consolas,monospace';c.fillText(`DECK ${String(floor+1).padStart(2,'0')}`,x+12,yy+18);c.fillStyle='#829b8c';c.fillText(`${campus.districts.filter(d=>d.floor===floor).length} districts`,x+86,yy+18);this.hitboxes.push({x,y:yy,w:175,h:28,floor});}
  }
  renderWorld(c,s) {
    const width=this.canvas.width,height=this.canvas.height;const area={x:width*.06,y:height*.18,w:width*.88,h:height*.67};
    const project=(x,y)=>[area.x+x*area.w,area.y+y*area.h];
    const continents=[[[.06,.12],[.18,.03],[.31,.12],[.35,.24],[.28,.37],[.25,.49],[.16,.41],[.12,.29],[.04,.23]],[[.25,.48],[.39,.53],[.40,.67],[.32,.91],[.27,.85],[.29,.66]],[[.43,.17],[.55,.08],[.65,.16],[.69,.06],[.84,.12],[.95,.28],[.84,.42],[.76,.51],[.68,.45],[.63,.34],[.55,.32],[.48,.29]],[[.46,.35],[.62,.36],[.68,.53],[.61,.73],[.54,.77],[.46,.60],[.43,.47]],[[.78,.70],[.89,.65],[.98,.74],[.96,.88],[.84,.91],[.78,.81]]];
    for(const points of continents){polygon(c,points.map(p=>project(...p)),'#2f4941','#66856555');}
    c.strokeStyle='#68886625';c.lineWidth=1;for(let i=0;i<8;i++){c.beginPath();c.moveTo(area.x,area.y+i*area.h/7);c.lineTo(area.x+area.w,area.y+i*area.h/7);c.stroke();}
    const active=SITES.filter(site=>s.campuses.some(c=>c.site===site.id));for(let i=0;i<active.length;i++)for(let j=i+1;j<active.length;j++){const a=project(active[i].x,active[i].y),b=project(active[j].x,active[j].y);c.setLineDash([4,7]);c.strokeStyle='#b9ce963b';c.beginPath();c.moveTo(...a);c.lineTo(...b);c.stroke();c.setLineDash([]);}
    for(const site of SITES){const campus=s.campuses.find(c=>c.site===site.id),p=project(site.x,site.y);this.hitboxes.push({x:p[0],y:p[1],r:36,site:site.id});if(campus){c.save();c.translate(p[0],p[1]);c.scale(.3,.3);drawArcology(c,0,0,{levels:Math.max(3,campus.decks),seed:site.id.length,time:1000});c.restore();}else{c.strokeStyle='#93ac85';c.strokeRect(p[0]-6,p[1]-6,12,12);c.fillStyle='#b1c5a0';c.fillRect(p[0]-3,p[1],6,1);c.fillRect(p[0],p[1]-3,1,6);}c.font='10px Consolas,monospace';c.fillStyle=campus?'#ddcd9c':'#9ab19f';c.textAlign='center';c.fillText(campus?campus.name:site.name,p[0],p[1]+30);if(campus){c.fillStyle='#9fc9b1';c.font='9px Consolas,monospace';c.fillText(number(campus.residents)+' residents',p[0],p[1]+45);}c.textAlign='left';}
    c.font='10px Consolas,monospace';c.fillStyle='#8ea893';c.fillText('SELECT A REGION TO ESTABLISH OR INSPECT A CAMPUS',28,height-28);
  }
}
