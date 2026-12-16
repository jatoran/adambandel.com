import { GRID, ROOMS, ROLES } from './data.js';
import { dimensions, roomAt, findPath, placement, indexOf, inBounds } from './simulation.js';
import { drawProp, drawPerson, drawTree, drawRock } from './art.js';

const TW=32, TH=16;
export const iso = (x,y) => ({x:(x-y)*TW/2,y:(x+y)*TH/2});
const tileNoise = (x,y,seed=0) => (((x*73856093)^(y*19349663)^(seed*83492791))>>>0)%1000/1000;
function poly(c,points,fill,stroke) { c.beginPath();points.forEach((p,i)=>i?c.lineTo(Math.round(p[0]),Math.round(p[1])):c.moveTo(Math.round(p[0]),Math.round(p[1])));c.closePath();if(fill){c.fillStyle=fill;c.fill();}if(stroke){c.strokeStyle=stroke;c.lineWidth=1;c.stroke();} }
function diamond(c,x,y,fill,stroke) {poly(c,[[x,y-8],[x+16,y],[x,y+8],[x-16,y]],fill,stroke);}
function shade(hex,amount) {const n=parseInt(hex.slice(1),16);return `rgb(${Math.min(255,Math.max(0,(n>>16)+amount))},${Math.min(255,Math.max(0,((n>>8)&255)+amount))},${Math.min(255,Math.max(0,(n&255)+amount))})`;}
const layouts = {
  lab:[['desk',1,1],['desk',3,1],['microscope',1,2],['bench',3,2],['plant',4,0],['server',0,0]],
  workshop:[['bench',0,1],['bench',2,1],['robot',2,2],['bookcase',0,0],['lamp',3,0]],
  generator:[['reactor',0,0],['reactor',2,1],['terminal',0,2]],
  cooling:[['cooler',0,0],['cooler',2,1],['tank',0,2]],
  housing:[['bed',0,0],['bed',2,0],['bed',4,0],['sofa',0,2],['table',2,2],['plant',4,2],['bookcase',3,0]],
  commons:[['table',1,1],['table',3,1],['sofa',0,0],['plant',3,0],['bookcase',0,2]],
  garden:[['tree',0,0],['tree',2,1],['plant',0,2],['plant',2,2],['sofa',1,2]],
  core:[['terminal',0,0],['elevator',1,1],['terminal',0,2]],
  academy:[['bookcase',0,0],['bookcase',2,0],['desk',0,2],['desk',2,2],['plant',3,0]],
  server:[['server',0,0],['server',2,0],['server',0,2],['server',2,2],['terminal',1,3]],
  cleanroom:[['tank',1,0],['tank',3,0],['bench',1,2],['microscope',3,2],['terminal',0,3]],
  robotics:[['robot',1,1],['robot',3,2],['desk',0,0],['bench',0,2]],
  neural:[['crystal',2,2],['server',0,0],['server',4,0],['server',0,3],['server',4,3],['terminal',2,4]],
  security:[['terminal',0,0],['desk',2,1],['server',0,2]],
  fusion:[['reactor',1,1],['reactor',3,2],['cooler',0,2],['terminal',2,0]],
};

export class FacilityRenderer {
  constructor(canvas,getState,callbacks={}) {
    this.canvas=canvas;this.ctx=canvas.getContext('2d',{alpha:false});this.getState=getState;this.callbacks=callbacks;
    this.floor=0;this.zoom=1.3;this.pan={x:0,y:0};this.hover=null;this.selected=null;this.tool=null;this.rotation=0;this.overlay='none';this.labels=true;this.surface=false;this.agents=new Map();this.lastTime=0;this.tick=0;this.speed=1;
    this.drag=null;this.pointerDown=false;this.moved=false;this.lastExcavated='';
    this.resizeObserver=new ResizeObserver(()=>this.resize());this.resizeObserver.observe(canvas);
    canvas.addEventListener('contextmenu',e=>e.preventDefault());
    canvas.addEventListener('pointerdown',e=>this.pointerStart(e));
    canvas.addEventListener('pointermove',e=>this.pointerMove(e));
    canvas.addEventListener('pointerup',e=>this.pointerEnd(e));
    canvas.addEventListener('pointercancel',()=>{this.drag=null;this.pointerDown=false;});
    canvas.addEventListener('pointerleave',()=>{if(!this.pointerDown)this.hover=null;});
    canvas.addEventListener('wheel',e=>{e.preventDefault();this.setZoom(this.zoom*(e.deltaY<0?1.1:1/1.1),e.offsetX,e.offsetY);},{passive:false});
    this.resize();
  }
  resize(){const r=this.canvas.getBoundingClientRect();this.canvas.width=Math.round(r.width);this.canvas.height=Math.round(r.height);this.ctx.imageSmoothingEnabled=false;if(!this.initialized&&r.width>0){this.home();this.initialized=true;}}
  home(){this.zoom=Math.min((this.canvas.width-60)/920,(this.canvas.height-155)/550);this.zoom=Math.max(.38,Math.min(1.8,this.zoom));this.pan={x:0,y:10};}
  setZoom(value,x=this.canvas.width/2,y=this.canvas.height/2){const old=this.zoom;const before=this.origin();const wx=(x-before.x)/old,wy=(y-before.y)/old;this.zoom=Math.max(.45,Math.min(3,value));const after=this.origin();this.pan.x+=x-(after.x+wx*this.zoom);this.pan.y+=y-(after.y+wy*this.zoom);this.callbacks.onZoom?.(this.zoom);}
  origin(){return{x:this.canvas.width/2-32*this.zoom+this.pan.x,y:this.canvas.height/2-211*this.zoom+this.pan.y};}
  toScreen(x,y){const p=iso(x,y),o=this.origin();return{x:o.x+p.x*this.zoom,y:o.y+p.y*this.zoom};}
  toGrid(x,y){const o=this.origin();const xx=(x-o.x)/this.zoom;const yy=(y-o.y)/this.zoom;return{x:Math.floor(xx/32+yy/16+.5),y:Math.floor(yy/16-xx/32+.5)};}
  setFloor(floor){this.floor=floor;this.surface=false;this.hover=null;this.selected=null;this.home();}
  pointerStart(e){this.hover=this.toGrid(e.offsetX,e.offsetY);this.canvas.setPointerCapture(e.pointerId);this.pointerDown=true;this.moved=false;this.drag={x:e.offsetX,y:e.offsetY,px:this.pan.x,py:this.pan.y,button:e.button};if(e.button===0&&this.tool==='excavate')this.excavate();}
  pointerMove(e){this.hover=this.toGrid(e.offsetX,e.offsetY);if(this.pointerDown&&this.drag){const dx=e.offsetX-this.drag.x,dy=e.offsetY-this.drag.y;if(Math.abs(dx)+Math.abs(dy)>5)this.moved=true;if(this.drag.button!==0||(!this.tool&&this.moved)){this.pan.x=this.drag.px+dx;this.pan.y=this.drag.py+dy;}else if(this.tool==='excavate')this.excavate();}this.callbacks.onHover?.(this.hover);}
  pointerEnd(e){this.hover=this.toGrid(e.offsetX,e.offsetY);if(e.button===0&&!this.moved&&!this.surface){if(this.tool&&this.tool!=='excavate')this.callbacks.onBuild?.(this.tool,this.floor,this.hover.x,this.hover.y,this.rotation);else if(this.tool==='excavate')this.excavate();else{const r=roomAt(this.getState(),this.floor,this.hover.x,this.hover.y);this.selected=r?.id||null;this.callbacks.onSelect?.(r);}}this.pointerDown=false;this.drag=null;this.lastExcavated='';}
  excavate(){if(!this.hover||this.surface)return;const key=`${this.hover.x},${this.hover.y}`;if(key!==this.lastExcavated){this.lastExcavated=key;this.callbacks.onExcavate?.(this.floor,this.hover.x,this.hover.y);}}
  updateAgents(time,delta){
    const s=this.getState();const rooms=s.rooms.filter(r=>r.floor===this.floor&&r.progress>=1&&r.enabled);const core=rooms.find(r=>r.type==='core');if(!core)return[];
    const floorRooms=s.rooms.filter(r=>r.type==='lab'&&r.progress>=1);const result=[];
    const population=s.completed.includes('robotics')?[...s.people,{id:'assistant-1',role:'assistant',seed:71},{id:'assistant-2',role:'assistant',seed:26}]:s.people;
    for(let i=0;i<population.length;i++){
      const p=population[i];const assignedFloor=p.role==='assistant'?this.floor:floorRooms.length?floorRooms[i%floorRooms.length].floor:0;if(assignedFloor!==this.floor)continue;
      const key=`${p.id}:${this.floor}`;let a=this.agents.get(key);
      if(!a){a={x:core.x+(i%2),y:core.y+(i%3),path:[],next:0,rest:i*.31,direction:'S'};this.agents.set(key,a);}
      const movement=delta*this.speed*1.25;
      a.rest-=movement;
      if(a.path.length){const next=a.path[0];const dx=next.x-a.x,dy=next.y-a.y;const distance=Math.hypot(dx,dy);a.direction=dx>0?'E':dy>0?'S':dx<0?'W':'N';if(distance<movement+.025){a.x=next.x;a.y=next.y;a.path.shift();if(!a.path.length)a.rest=3+(p.seed%8);}else{a.x+=dx/distance*movement;a.y+=dy/distance*movement;}}
      else if(a.rest<=0){
        const isBreak=(Math.floor(s.day*3)+i)%5===0;const types=isBreak?['commons','garden','housing']:p.role==='scientist'?['lab','server','neural']:p.role==='engineer'?['workshop','robotics','cleanroom']:p.role==='scholar'?['academy','commons']:['generator','cooling','workshop'];
        const destinations=rooms.filter(r=>types.includes(r.type));const room=destinations[(p.seed+a.next++)%Math.max(1,destinations.length)]||core;const d=dimensions(room);
        const to={x:room.x+(p.seed+a.next)%d.w,y:room.y+(Math.floor(p.seed/7)+a.next)%d.h};
        a.path=findPath(s,this.floor,{x:Math.round(a.x),y:Math.round(a.y)},to);a.rest=3;
      }
      result.push({p,a});
    }
    return result;
  }
  render(time){
    const c=this.ctx;const s=this.getState();const delta=Math.min(.06,(time-this.lastTime)/1000||0);this.lastTime=time;this.tick+=delta*this.speed;const animTime=this.tick*1000;
    c.fillStyle='#111f24';c.fillRect(0,0,this.canvas.width,this.canvas.height);
    // Quiet surveying-grid background.
    c.fillStyle='#223138';for(let x=16;x<this.canvas.width;x+=32)for(let y=16;y<this.canvas.height;y+=32)c.fillRect(x,y,1,1);
    const o=this.origin();c.save();c.translate(Math.round(o.x),Math.round(o.y));c.scale(this.zoom,this.zoom);c.imageSmoothingEnabled=false;
    if(this.surface){this.renderSurface(c,animTime);c.restore();this.drawCompass(c);return;}
    const f=s.floors[this.floor];const roomMap=new Map();for(const r of s.rooms.filter(r=>r.floor===this.floor)){const d=dimensions(r);for(let y=r.y;y<r.y+d.h;y++)for(let x=r.x;x<r.x+d.w;x++)roomMap.set(indexOf(x,y),r);}
    // The entire mountain is a tangible slab, with a layered cut face.
    const corners=[iso(-.5,-.5),iso(GRID.width-.5,-.5),iso(GRID.width-.5,GRID.height-.5),iso(-.5,GRID.height-.5)];
    for(let layer=3;layer>=0;layer--){const depth=15+layer*5;poly(c,[[corners[1].x,corners[1].y],[corners[2].x,corners[2].y],[corners[2].x,corners[2].y+depth],[corners[1].x,corners[1].y+depth]],['#31413e','#2b3837','#253233','#1d292c'][layer]);poly(c,[[corners[2].x,corners[2].y],[corners[3].x,corners[3].y],[corners[3].x,corners[3].y+depth],[corners[2].x,corners[2].y+depth]],['#243534','#22302f','#1c292b','#172326'][layer]);}
    for(let sum=0;sum<GRID.width+GRID.height;sum++)for(let x=0;x<GRID.width;x++){
      const y=sum-x;if(y<0||y>=GRID.height)continue;const p=iso(x,y),n=tileNoise(x,y,this.floor);const dug=f.tiles[indexOf(x,y)];const r=roomMap.get(indexOf(x,y));
      let fill=dug?(r?ROOMS[r.type].floor:'#707875'):(n>.7?'#3f4e46':n>.3?'#394940':'#35453e');
      if(r&&r.progress<1)fill='#857961';if(r&&!r.enabled)fill='#4b5b58';
      if(this.overlay==='power'&&r)fill=ROOMS[r.type].power<0?'#8c9a55':'#527d88';
      if(this.overlay==='living'&&r)fill=ROOMS[r.type].category==='Living'?'#9c8e65':'#536b69';
      diamond(c,p.x,p.y,shade(fill,n>.6?3:0),dug?'#182d2e20':'#243a3330');
      if(!dug){if(n>.83){c.fillStyle='#60705a';c.fillRect(p.x-3,p.y-1,4,1);c.fillStyle='#283c35';c.fillRect(p.x+4,p.y+2,3,1);}if(n<.015){c.fillStyle='#ab9562';c.fillRect(p.x,p.y-2,2,2);}}
      else if(!r&&(x%4===0||y%5===0)){poly(c,[[p.x-9,p.y],[p.x,p.y+4],[p.x+9,p.y]],null,'#83928a33');}
    }
    // Low rear walls and props are depth-sorted with walking residents.
    const objects=[];
    for(let y=0;y<GRID.height;y++)for(let x=0;x<GRID.width;x++){
      if(f.tiles[indexOf(x,y)]){
        // Retaining faces expose the mountain where excavation meets untouched rock.
        const p=iso(x,y);
        if(y>0&&!f.tiles[indexOf(x,y-1)])objects.push({depth:x+y-.65,draw:()=>{poly(c,[[p.x,p.y-8],[p.x+16,p.y],[p.x+16,p.y-16],[p.x,p.y-24]],'#5a6352');poly(c,[[p.x,p.y-24],[p.x+16,p.y-16]],null,'#889078');poly(c,[[p.x+2,p.y-16],[p.x+13,p.y-11]],null,'#384b40');}});
        if(x>0&&!f.tiles[indexOf(x-1,y)])objects.push({depth:x+y-.65,draw:()=>{poly(c,[[p.x-16,p.y],[p.x,p.y-8],[p.x,p.y-24],[p.x-16,p.y-16]],'#424f43');poly(c,[[p.x-16,p.y-16],[p.x,p.y-24]],null,'#737e62');}});
      }else if(tileNoise(x,y,3)>.9){const p=iso(x,y);objects.push({depth:x+y+.05,draw:()=>drawRock(c,p.x,p.y,x+y)});}
    }
    for(const r of s.rooms.filter(r=>r.floor===this.floor)){
      const d=dimensions(r);const def=ROOMS[r.type];
      for(let x=r.x;x<r.x+d.w;x++)objects.push({depth:x+r.y-.5,draw:()=>this.wall(c,x,r.y,'y',def.color,r)});
      for(let y=r.y;y<r.y+d.h;y++)objects.push({depth:r.x+y-.5,draw:()=>this.wall(c,r.x,y,'x',def.color,r)});
      if(r.progress<1){for(let a=0;a<d.w;a++)objects.push({depth:r.x+a+r.y+d.h-1,draw:()=>{const p=iso(r.x+a,r.y+d.h-1);poly(c,[[p.x-12,p.y-2],[p.x,p.y+4],[p.x,p.y+7],[p.x-12,p.y+1]],a%2?'#ded2a0':'#6d6250');}});const p=iso(r.x+d.w/2-.5,r.y+d.h/2-.5);objects.push({depth:r.x+r.y+d.w/2+d.h/2,draw:()=>{drawProp(c,'bench',p.x,p.y,0,animTime);c.fillStyle='#1d3435';c.fillRect(p.x-20,p.y-30,40,4);c.fillStyle='#e6bd78';c.fillRect(p.x-20,p.y-30,Math.round(40*r.progress),4);}});continue;}
      for(const [kind,px,py] of layouts[r.type]||[]){const gx=r.x+(r.rotation?py:px),gy=r.y+(r.rotation?px:py);if(gx>=r.x+d.w||gy>=r.y+d.h)continue;const p=iso(gx,gy);objects.push({depth:gx+gy+.15,draw:()=>{c.globalAlpha=r.enabled?1:.45;if(kind==='tree')drawTree(c,p.x,p.y,px);else drawProp(c,kind,p.x,p.y,r.x+px,r.enabled?animTime:0);c.globalAlpha=1;}});}
      // Front threshold edges keep rooms distinct without hiding their interiors.
      const a=iso(r.x-.5,r.y+d.h-.5),b=iso(r.x+d.w-.5,r.y+d.h-.5),cc=iso(r.x+d.w-.5,r.y-.5);
      poly(c,[[a.x,a.y],[b.x,b.y],[cc.x,cc.y]],null,shade(def.color,-15));
    }
    for(const {p,a} of this.updateAgents(time,delta)){const pos=iso(a.x,a.y);objects.push({depth:a.x+a.y+.3,draw:()=>{if(p.role==='assistant'){c.save();c.translate(Math.round(pos.x),Math.round(pos.y));c.scale(.55,.55);drawProp(c,'robot',0,0,p.seed,animTime);c.restore();}else drawPerson(c,pos.x,pos.y,{...p,moving:a.path.length>0,direction:a.direction},animTime);}});}
    const founder=iso(13,12);objects.push({depth:25.4,draw:()=>{c.strokeStyle='#dbb371';c.lineWidth=1;c.beginPath();c.moveTo(founder.x+4,founder.y-7);c.lineTo(founder.x+10,founder.y-3);c.lineTo(founder.x+15,founder.y-14);c.stroke();drawPerson(c,founder.x,founder.y,{role:'founder',seed:13,moving:false},animTime);}});
    objects.sort((a,b)=>a.depth-b.depth).forEach(o=>o.draw());
    // Corridor lights produce small pools of illumination, without blurring the pixel art.
    for(const [x,y] of [[12,5],[15,9],[12,15],[19,12],[8,11],[24,19]])if(f.tiles[indexOf(x,y)]&&!roomMap.has(indexOf(x,y))){const p=iso(x,y);drawProp(c,'lamp',p.x,p.y,0,animTime);}
    const selected=s.rooms.find(r=>r.id===this.selected);if(selected&&selected.floor===this.floor)this.outline(c,selected,'#f1d18a',2);
    if(this.hover&&inBounds(this.hover.x,this.hover.y)){
      if(this.tool&&this.tool!=='excavate'){
        const valid=placement(s,this.tool,this.floor,this.hover.x,this.hover.y,this.rotation);const def=ROOMS[this.tool];const w=this.rotation?def.h:def.w,h=this.rotation?def.w:def.h;
        for(let yy=0;yy<h;yy++)for(let xx=0;xx<w;xx++){const p=iso(this.hover.x+xx,this.hover.y+yy);diamond(c,p.x,p.y,valid.ok?'#a6d7b266':'#d6907966',valid.ok?'#c4e3bd':'#efb5a0');}
        const p=iso(this.hover.x+(w-1)/2,this.hover.y+(h-1)/2);c.globalAlpha=.7;drawProp(c,def.icon,p.x,p.y,0,animTime);c.globalAlpha=1;
      }else{const p=iso(this.hover.x,this.hover.y);diamond(c,p.x,p.y,this.tool?'#e2c28344':'#e7dec522',this.tool?'#e2c283':'#b7c8b780');}
    }
    c.restore();
    if(this.labels&&this.zoom>.65){for(const r of s.rooms.filter(r=>r.floor===this.floor)){const d=dimensions(r);const p=this.toScreen(r.x+(d.w-1)/2,r.y+d.h-.12);this.label(c,p.x,p.y+10,ROOMS[r.type].short,r.id===this.selected);}}
    this.drawCompass(c);
  }
  wall(c,x,y,side,color,r){const p=iso(x,y);const height=r.type==='garden'?5:r.type==='core'?13:15;const a=side==='y'?[p.x,p.y-8]:[p.x-16,p.y];const b=side==='y'?[p.x+16,p.y]:[p.x,p.y-8];poly(c,[[a[0],a[1]],[b[0],b[1]],[b[0],b[1]-height],[a[0],a[1]-height]],shade(color,side==='y'?-25:-45));poly(c,[[a[0],a[1]-height],[b[0],b[1]-height],[b[0],b[1]-height-2],[a[0],a[1]-height-2]],shade(color,15));if(r.type!=='garden'&&((side==='y'&&x%2===0)||(side==='x'&&y%2===0))){poly(c,[[a[0]+3,a[1]-height+4],[b[0]-3,b[1]-height+4],[b[0]-3,b[1]-height+9],[a[0]+3,a[1]-height+9]],'#c5e1ce');}}
  outline(c,r,color){const d=dimensions(r);const ps=[iso(r.x-.5,r.y-.5),iso(r.x+d.w-.5,r.y-.5),iso(r.x+d.w-.5,r.y+d.h-.5),iso(r.x-.5,r.y+d.h-.5)];poly(c,ps.map(p=>[p.x,p.y]),'#e9cf8c12',color);}
  label(c,x,y,text,selected){c.font='600 9px "Courier New", monospace';const w=c.measureText(text).width;c.fillStyle=selected?'#e0c58f':'#172a2bec';c.fillRect(Math.round(x-w/2-5),Math.round(y-8),Math.round(w+10),13);c.fillStyle=selected?'#213634':'#b9c6b6';c.fillText(text,Math.round(x-w/2),Math.round(y+1));}
  drawCompass(c){const x=42,y=this.canvas.height-72;c.strokeStyle='#52645f';c.lineWidth=1;c.beginPath();c.moveTo(x-15,y+7);c.lineTo(x+15,y-7);c.moveTo(x-15,y-7);c.lineTo(x+15,y+7);c.stroke();poly(c,[[x+8,y-7],[x+16,y-8],[x+13,y-1]],'#adc3b1');c.fillStyle='#829c90';c.font='10px monospace';c.fillText('N',x+18,y-8);c.fillStyle='#56716b';c.fillText('25 m',x-12,y+31);c.fillRect(x-15,y+17,33,1);c.fillRect(x-15,y+15,1,5);c.fillRect(x+17,y+15,1,5);}
  renderSurface(c,time){
    for(let sum=0;sum<GRID.width+GRID.height;sum++)for(let x=0;x<GRID.width;x++){const y=sum-x;if(y<0||y>=GRID.height)continue;const p=iso(x,y),noise=tileNoise(x,y);const path=Math.abs(x-14)<2||Math.abs(y-13)<2;diamond(c,p.x,p.y,path?'#a59c82':noise>.5?'#557454':'#506e51',path?'#8c927144':null);}
    for(let sum=0;sum<GRID.width+GRID.height;sum++)for(let x=0;x<GRID.width;x++){const y=sum-x;if(y<0||y>=GRID.height)continue;const p=iso(x,y);if((x<5||x>24||y<4||y>22)&&tileNoise(x,y)>.66)drawTree(c,p.x,p.y,x+y);}
    const building=(x,y,w,h,height)=>{const a=iso(x,y),b=iso(x+w,y),d=iso(x,y+h),e=iso(x+w,y+h);poly(c,[[b.x,b.y],[e.x,e.y],[e.x,e.y-height],[b.x,b.y-height]],'#9d9d82');poly(c,[[d.x,d.y],[e.x,e.y],[e.x,e.y-height],[d.x,d.y-height]],'#737f70');poly(c,[[a.x,a.y-height],[b.x,b.y-height],[e.x,e.y-height],[d.x,d.y-height]],'#bec3a6','#d9d3ad');for(let j=0;j<h;j++){const p=iso(x+w,y+j+.3);poly(c,[[p.x-1,p.y-22],[p.x-12,p.y-16],[p.x-12,p.y-7],[p.x-1,p.y-13]],'#79a3a0');}for(let i=0;i<w;i++){const p=iso(x+i+.3,y+h);poly(c,[[p.x,p.y-23],[p.x+10,p.y-18],[p.x+10,p.y-9],[p.x,p.y-14]],'#9bbdae');}};
    building(6,6,6,4,36);building(17,6,7,4,32);building(7,17,5,5,30);building(17,17,6,4,38);
    for(const [x,y] of [[7,7],[10,7],[18,7],[21,7]]){const p=iso(x,y);drawProp(c,'solar',p.x,p.y-35,0,time);}
    const e=iso(14,10);drawProp(c,'elevator',e.x,e.y,0,time);
    for(let i=0;i<12;i++){const p=iso(13+(i%3),5+(i*2)%18);drawPerson(c,p.x,p.y,{seed:i,role:i%2?'scientist':'engineer',moving:false},time);}
    const p=iso(14,13);diamond(c,p.x,p.y,'#c7c0a0');drawProp(c,'plant',p.x,p.y);
  }
}

export function makeIcon(kind,size=52){const canvas=document.createElement('canvas');canvas.width=size;canvas.height=size;const c=canvas.getContext('2d');c.imageSmoothingEnabled=false;c.translate(size/2,size*.8);c.scale(1.3,1.3);drawProp(c,kind,0,0,0,0);return canvas.toDataURL();}
