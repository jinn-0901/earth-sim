import {useEffect,useRef} from "react";
import * as THREE from "three";

const API="https://overpass-api.de/api/interpreter";
const ROAD={motorway:[13,"#454a4b"],trunk:[11,"#505657"],primary:[9,"#595f60"],secondary:[7,"#666b6b"],tertiary:[6,"#737777"],residential:[5,"#7d817f"],unclassified:[4.5,"#7d817f"],service:[3.5,"#888b87"],footway:[2.1,"#c8c1b2"],pedestrian:[4,"#c8c1b2"],path:[1.8,"#b9b19f"]};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const xy=(p,o)=>[(p.lon-o[0])*111320*Math.cos(o[1]*Math.PI/180),-(p.lat-o[1])*111320];

function buildingMaterial(i,tags){
 const palette=["#c9c5bc","#b9b8b2","#d0c8bb","#b7bdbb","#b9aaa0","#c8c1b5","#aeb8b6","#d1c9bb","#b8ada0","#d5d0c6"];
 const tone=tags["building:colour"]||tags.colour;
 const color=tone&&/^#[0-9a-f]{3,8}$/i.test(tone)?tone:palette[(i*7+Math.floor(i/3))%palette.length];
 return new THREE.MeshStandardMaterial({color,roughness:.9,metalness:.015,side:THREE.DoubleSide});
}
function ribbon(scene,pts,width,y,color){
 if(pts.length<2)return;
 const v=[],idx=[];
 pts.forEach((p,i)=>{const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)],dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz)||1,nx=-dz/l*width/2,nz=dx/l*width/2;
  v.push(p[0]+nx,y,p[1]+nz,p[0]-nx,y,p[1]-nz);if(i){const k=(i-1)*2;idx.push(k,k+2,k+1,k+1,k+2,k+3);}
 });
 const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(v,3));g.setIndex(idx);g.computeVertexNormals();
 scene.add(new THREE.Mesh(g,new THREE.MeshBasicMaterial({color,side:THREE.DoubleSide})));
}
function addRoad(scene,w,o,paths){
 const pts=(w.geometry||[]).map(p=>xy(p,o));if(pts.length<2)return;
 const kind=w.tags?.highway||"residential",[width,color]=ROAD[kind]||ROAD.residential;
 const foot=["footway","path","pedestrian"].includes(kind);
 ribbon(scene,pts,width+(foot?0:2.1),.012,foot?"#c9c2b3":"#b8b2a5");
 ribbon(scene,pts,width,.03,color);
 if(!foot&&width>=6){
  const center=pts.map(p=>new THREE.Vector3(p[0],.05,p[1]));
  const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(center),new THREE.LineDashedMaterial({color:"#eee5cc",dashSize:3,gapSize:4,transparent:true,opacity:.75}));
  line.computeLineDistances();scene.add(line);
 }
 if(!foot)paths.push(pts);
}
function addBuilding(scene,w,o,i,creditBox,signal){
 let pts=(w.geometry||[]).map(p=>xy(p,o));
 if(pts.length>1&&Math.hypot(pts[0][0]-pts[pts.length-1][0],pts[0][1]-pts[pts.length-1][1])<.2)pts=pts.slice(0,-1);
 if(pts.length<4||pts.length>50)return;
 const area=pts.reduce((s,p,j)=>{const q=pts[(j+1)%pts.length];return s+p[0]*q[1]-q[0]*p[1];},0)/2;
 if(!Number.isFinite(area)||Math.abs(area)<12||Math.abs(area)>30000)return;
 const shape=new THREE.Shape();pts.forEach((p,j)=>j?shape.lineTo(p[0],p[1]):shape.moveTo(p[0],p[1]));shape.closePath();
 const tags=w.tags||{},levels=Number(tags["building:levels"]),tagHeight=parseFloat(tags.height);
 const height=clamp(Number.isFinite(tagHeight)&&tagHeight>3?tagHeight:(Number.isFinite(levels)&&levels>0?clamp(levels,1,18)*3.1:(2+(i%3))*3.05),5,62);
 const wallGeo=new THREE.ExtrudeGeometry(shape,{depth:height,bevelEnabled:false,curveSegments:1});
 wallGeo.rotateX(-Math.PI/2);wallGeo.computeVertexNormals();
 const wall=new THREE.Mesh(wallGeo,buildingMaterial(i,tags));wall.position.y=.03;scene.add(wall);
 const roofGeo=new THREE.ShapeGeometry(shape);roofGeo.rotateX(-Math.PI/2);
 const roof=new THREE.Mesh(roofGeo,new THREE.MeshStandardMaterial({color:"#aaa69d",roughness:.96,side:THREE.DoubleSide}));
 roof.position.y=height+.04;scene.add(roof);
 addCommonsFacade(scene,w,pts,height,i,creditBox,signal);
 const cx=pts.reduce((s,p)=>s+p[0],0)/pts.length,cz=pts.reduce((s,p)=>s+p[1],0)/pts.length;
 const glass=new THREE.MeshStandardMaterial({color:["#60777b","#788b8d","#52656a","#929b96","#566c72","#a5aaa2"][(i*3)%6],roughness:.48,metalness:.08,side:THREE.DoubleSide});
 const floors=Math.max(1,Math.min(18,Math.floor((height-.8)/3.15)));
 for(let edge=0;edge<pts.length;edge++){
  const p=pts[edge],q=pts[(edge+1)%pts.length],dx=q[0]-p[0],dz=q[1]-p[1],len=Math.hypot(dx,dz);
  if(len<4)continue;
  let nx=-dz/len,nz=dx/len;
  const mx=(p[0]+q[0])/2,mz=(p[1]+q[1])/2;
  if(nx*(cx-mx)+nz*(cz-mz)>0){nx=-nx;nz=-nz;}
  const angle=Math.atan2(-nz,nx),count=Math.min(12,Math.max(1,Math.floor(len/3.8)));
  for(let floor=0;floor<floors;floor++){
   const yy=1.05+floor*3.15;
   for(let win=0;win<count;win++){
    const t=(win+.5)/count,wx=p[0]+dx*t+nx*.065,wz=p[1]+dz*t+nz*.065;
    const pane=new THREE.Mesh(new THREE.BoxGeometry(Math.min(1.55,len/count*.62),1.35,.09),glass);
    pane.position.set(wx,yy,wz);pane.rotation.y=angle;scene.add(pane);
   }
  }
 }
}
async function addCommonsFacade(scene,w,pts,height,i,creditBox,signal){
 const raw=w.tags?.wikimedia_commons;
 if(!raw)return;
 const file=raw.startsWith("File:")?raw:raw.startsWith("Category:")?null:"File:"+raw;
 if(!file)return;
 try{
  const api="https://commons.wikimedia.org/w/api.php?action=query&titles="+encodeURIComponent(file)+"&prop=imageinfo&iiprop=url|extmetadata&iiurlwidth=1200&format=json&origin=*";
  const response=await fetch(api,{signal});if(!response.ok)return;
  const json=await response.json(),page=Object.values(json.query?.pages||{})[0],info=page?.imageinfo?.[0];
  if(!info?.thumburl)return;
  const edge=pts.map((p,j)=>({p,q:pts[(j+1)%pts.length],len:Math.hypot(pts[(j+1)%pts.length][0]-p[0],pts[(j+1)%pts.length][1]-p[1])})).sort((a,b)=>b.len-a.len)[0];
  if(!edge||edge.len<3)return;
  const dx=edge.q[0]-edge.p[0],dz=edge.q[1]-edge.p[1],len=edge.len;
  const mx=(edge.p[0]+edge.q[0])/2,mz=(edge.p[1]+edge.q[1])/2,cx=pts.reduce((s,p)=>s+p[0],0)/pts.length,cz=pts.reduce((s,p)=>s+p[1],0)/pts.length;
  let nx=-dz/len,nz=dx/len;if(nx*(cx-mx)+nz*(cz-mz)>0){nx=-nx;nz=-nz;}
  const image=new Image();image.crossOrigin="anonymous";
  image.onload=()=>{
   if(signal.aborted)return;
   const texture=new THREE.Texture(image);texture.colorSpace=THREE.SRGBColorSpace;texture.needsUpdate=true;
   const aspect=image.naturalWidth/Math.max(1,image.naturalHeight),h=Math.min(height*.68,11),width=Math.min(len*.78,h*aspect);
   const plane=new THREE.Mesh(new THREE.PlaneGeometry(width,h),new THREE.MeshBasicMaterial({map:texture,side:THREE.DoubleSide}));
   plane.position.set(mx+nx*.085,Math.max(h/2+.3,height*.48),mz+nz*.085);
   plane.rotation.y=Math.atan2(nx,nz);plane.userData.photoFacade=true;scene.add(plane);
   const meta=info.extmetadata||{},artist=(meta.Artist?.value||"사진 제공자").replace(/<[^>]*>/g,"").slice(0,90),license=meta.LicenseShortName?.value||"라이선스 정보";
   const title=(meta.ObjectName?.value||page.title||"건물 사진").replace(/<[^>]*>/g,"").slice(0,70);
   const line=document.createElement("div");line.textContent=title+" · "+artist+" · "+license;
   line.style.cssText="font:11px/1.35 system-ui,sans-serif;color:#fff;background:#17201fd9;padding:5px 8px;border-radius:6px;margin-top:4px";
   creditBox.appendChild(line);
  };
  image.src=info.thumburl;
 }catch(e){if(e.name!=="AbortError")console.warn("Commons photo unavailable",e);}
}
function person(scene,i,player=false){
 const g=new THREE.Group(),skin=new THREE.MeshStandardMaterial({color:["#d2a17f","#b77d5d","#e0b99a","#8b604b"][i%4]}),shirt=new THREE.MeshStandardMaterial({color:player?"#47796e":["#47738a","#a16d53","#b4a06b","#586c59","#82718b","#ded8c8"][i%6]}),pants=new THREE.MeshStandardMaterial({color:["#303c45","#48423b","#35443b","#56515b"][i%4]});
 const add=(geo,mat,x,y,z)=>{const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);g.add(m);return m;};
 add(new THREE.CapsuleGeometry(.22,.48,4,8),shirt,0,1.08,0);
 add(new THREE.CylinderGeometry(.065,.07,.12,8),skin,0,1.43,0);
 add(new THREE.SphereGeometry(.145,12,10),skin,0,1.62,0);
 const arms=[],legs=[];
 for(const s of [-1,1]){
  const a=add(new THREE.CapsuleGeometry(.06,.34,3,6),shirt,s*.27,1.07,0);arms.push(a);
  const l=add(new THREE.CapsuleGeometry(.075,.4,3,6),pants,s*.11,.48,0);legs.push(l);
  add(new THREE.BoxGeometry(.13,.09,.22),new THREE.MeshStandardMaterial({color:"#343331"}),s*.11,.12,-.03);
 }
 g.userData={arms,legs};scene.add(g);return g;
}
export default function RealCityView({location,onStatus}){
 const host=useRef(null),move=useRef({x:0,y:0}),joystick=useRef(null);
 useEffect(()=>{
  const el=host.current;if(!el)return;
  let renderer,scene,camera,player,raf,observer,disposed=false,last=0,yaw=0,pitch=.12,drag=false,px=0,py=0;
  const abort=new AbortController(),origin=[location.lon,location.lat],paths=[],npcs=[];
  const stopZoom=e=>{if(e.cancelable)e.preventDefault();};
  const stopPinch=e=>{if(e.cancelable)e.preventDefault();};
  document.addEventListener("touchmove",stopZoom,{passive:false});
  document.addEventListener("gesturestart",stopPinch,{passive:false});
  document.addEventListener("gesturechange",stopPinch,{passive:false});
  try{
   scene=new THREE.Scene();scene.background=new THREE.Color("#b9d0dc");scene.fog=new THREE.Fog("#b9d0dc",220,620);
   camera=new THREE.PerspectiveCamera(66,Math.max(.1,el.clientWidth/el.clientHeight),.1,1000);
   renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:"low-power"});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.25));renderer.setSize(el.clientWidth,el.clientHeight);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.12;el.appendChild(renderer.domElement);
   scene.add(new THREE.HemisphereLight(0xf4f8ff,0x81796b,2.5));const sun=new THREE.DirectionalLight(0xfff4df,2.6);sun.position.set(-80,120,60);scene.add(sun);
   const ground=new THREE.Mesh(new THREE.PlaneGeometry(1000,1000),new THREE.MeshBasicMaterial({color:"#aaa795"}));ground.rotation.x=-Math.PI/2;ground.position.y=-.08;scene.add(ground);
   const status=document.createElement("div");status.className="world-loading";status.textContent=location.label+" 주변 도로와 건물 불러오는 중";el.appendChild(status);\n   const photoCredit=document.createElement("div");photoCredit.style.cssText="position:absolute;left:10px;bottom:10px;z-index:4;max-width:80%;pointer-events:none;";el.appendChild(photoCredit);
   
   const lat=.0032,lon=.0038/Math.max(.25,Math.cos(origin[1]*Math.PI/180)),bbox=[origin[1]-lat,origin[0]-lon,origin[1]+lat,origin[0]+lon].join(",");
   const query=`[out:json][timeout:25];(way["building"](${bbox});way["highway"](${bbox}););out body geom;`;
   fetch(API,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:"data="+encodeURIComponent(query),signal:abort.signal})
    .then(r=>{if(!r.ok)throw Error("도시 데이터 서버 오류");return r.json();})
    .then(data=>{
     if(disposed)return;const ways=data.elements||[],roads=ways.filter(w=>w.tags?.highway),buildings=ways.filter(w=>w.tags?.building);
     roads.slice(0,220).forEach(w=>addRoad(scene,w,origin,paths));buildings.slice(0,130).forEach((w,i)=>addBuilding(scene,w,origin,i,photoCredit,abort.signal));
     player=person(scene,0,true);
     const nearest=paths.flat().sort((a,b)=>Math.hypot(a[0],a[1])-Math.hypot(b[0],b[1]))[0]||[0,0];player.position.set(nearest[0],0,nearest[1]);
     for(let i=0;i<Math.min(12,paths.length);i++){
      const path=paths[(i*5)%paths.length];if(path.length<2)continue;
      const p=path[Math.floor(path.length*.4)],npc=person(scene,i+1);npc.position.set(p[0]+(i%2?2.7:-2.7),0,p[1]);npc.userData.path=path;npc.userData.idx=Math.min(path.length-1,Math.floor(path.length*.4)+1);npcs.push(npc);
     }
     status.remove();onStatus(location.label+" 이동 완료 · 건물 "+buildings.length+"개");
    }).catch(err=>{if(!disposed&&err.name!=="AbortError"){status.textContent="이 지역의 3D 데이터를 불러오지 못했습니다.";onStatus("도시 데이터 불러오기 실패");}});
   const down=e=>{if(["INPUT","BUTTON"].includes(e.target.tagName))return;drag=true;px=e.clientX;py=e.clientY;};
   const moveCam=e=>{if(!drag)return;yaw-=(e.clientX-px)*.004;pitch=clamp(pitch+(e.clientY-py)*.002,-.12,.55);px=e.clientX;py=e.clientY;};
   const up=()=>drag=false;renderer.domElement.addEventListener("pointerdown",down);renderer.domElement.addEventListener("pointermove",moveCam);window.addEventListener("pointerup",up);
   const keydown=e=>{if(e.target.tagName==="INPUT")return;const k=e.code;if(["KeyW","ArrowUp"].includes(k))move.current.y=1;if(["KeyS","ArrowDown"].includes(k))move.current.y=-1;if(["KeyA","ArrowLeft"].includes(k))move.current.x=-1;if(["KeyD","ArrowRight"].includes(k))move.current.x=1;if(k==="ShiftLeft"||k==="ShiftRight")move.current.fast=1;};
   const keyup=e=>{if(["KeyW","ArrowUp","KeyS","ArrowDown"].includes(e.code))move.current.y=0;if(["KeyA","ArrowLeft","KeyD","ArrowRight"].includes(e.code))move.current.x=0;if(e.code==="ShiftLeft"||e.code==="ShiftRight")move.current.fast=0;};
   window.addEventListener("keydown",keydown);window.addEventListener("keyup",keyup);
   observer=new ResizeObserver(()=>{if(!el.clientWidth||!el.clientHeight)return;camera.aspect=el.clientWidth/el.clientHeight;camera.updateProjectionMatrix();renderer.setSize(el.clientWidth,el.clientHeight);});observer.observe(el);
   const tick=t=>{raf=requestAnimationFrame(tick);const dt=last?Math.min((t-last)/1000,.035):0;last=t;
    if(player){
     const m=move.current,forward=m.y,side=m.x,speed=(m.fast?7:3.5)*dt,dx=-Math.sin(yaw)*forward*speed+Math.cos(yaw)*side*speed,dz=-Math.cos(yaw)*forward*speed-Math.sin(yaw)*side*speed;
     player.position.x+=dx;player.position.z+=dz;if(Math.abs(forward)+Math.abs(side)>.05){player.rotation.y=yaw;const sw=Math.sin(t*.013)*.45;player.userData.legs.forEach((l,i)=>l.rotation.x=sw*(i?1:-1));player.userData.arms.forEach((a,i)=>a.rotation.x=-sw*(i?1:-1));}
     npcs.forEach((n,i)=>{const path=n.userData.path,idx=n.userData.idx,target=path[idx];if(!target)return;const vx=target[0]-n.position.x,vz=target[1]-n.position.z,d=Math.hypot(vx,vz);if(d<1.6){n.userData.idx=(idx+1)%path.length;return;}n.position.x+=vx/d*.55*dt;n.position.z+=vz/d*.55*dt;n.rotation.y=Math.atan2(-vx,-vz);const sw=Math.sin(t*.004+i)*.2;n.userData.legs.forEach((l,j)=>l.rotation.x=sw*(j?1:-1));});
     const target=new THREE.Vector3(player.position.x,1.25,player.position.z),offset=new THREE.Vector3(Math.sin(yaw)*5.4,2.25+pitch*2,Math.cos(yaw)*5.4);camera.position.lerp(target.clone().add(offset),1-Math.exp(-6*dt));camera.lookAt(target);
    }else{camera.position.set(0,30,45);camera.lookAt(0,0,0);}
    renderer.render(scene,camera);
   };raf=requestAnimationFrame(tick);
   return ()=>{disposed=true;abort.abort();document.removeEventListener("touchmove",stopZoom);document.removeEventListener("gesturestart",stopPinch);document.removeEventListener("gesturechange",stopPinch);cancelAnimationFrame(raf);observer?.disconnect();window.removeEventListener("pointerup",up);window.removeEventListener("keydown",keydown);window.removeEventListener("keyup",keyup);renderer.domElement.removeEventListener("pointerdown",down);renderer.domElement.removeEventListener("pointermove",moveCam);scene.traverse(o=>{o.geometry?.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{m.map?.dispose();m.dispose();});});renderer.dispose();if(el.contains(renderer.domElement))el.removeChild(renderer.domElement);status.remove();photoCredit.remove();};
  }catch(e){onStatus("3D 화면 초기화 실패");console.error(e);}
 },[location.lat,location.lon,location.label,onStatus]);
 const setStick=e=>{const r=joystick.current.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2,dx=e.clientX-cx,dy=e.clientY-cy,limit=38,len=Math.hypot(dx,dy)||1;move.current.x=clamp(dx/Math.max(len,limit),-1,1);move.current.y=clamp(-dy/Math.max(len,limit),-1,1);};
 const resetStick=()=>{move.current.x=0;move.current.y=0;};
 return <div className="real-city-host standalone-world" ref={host} aria-label="전 세계 3D 도시 시뮬레이션">
  <div className="touch-pad" ref={joystick} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setStick(e);}} onPointerMove={e=>{if(e.buttons)setStick(e);}} onPointerUp={resetStick} onPointerCancel={resetStick} onLostPointerCapture={resetStick}><div className="stick-ring"><div className="stick-knob"/></div></div>
  <button className="run-button" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);move.current.fast=1;}} onPointerUp={()=>move.current.fast=0} onPointerCancel={()=>move.current.fast=0} onLostPointerCapture={()=>move.current.fast=0}>달리기</button>
 </div>;
}
