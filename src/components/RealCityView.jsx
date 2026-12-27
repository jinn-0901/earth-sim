import { useEffect, useRef } from "react";
import * as THREE from "three";

const PLACES={
 "서울":{"성수동":[127.0562,37.5446],"홍대":[126.9236,37.5563],"강남":[127.0276,37.4979],"북촌":[126.985,37.5826]},
 "도쿄":{"시부야":[139.7006,35.6595],"신주쿠":[139.7005,35.6938],"아사쿠사":[139.7967,35.7148],"시모키타자와":[139.668,35.6617]},
 "뉴욕":{"맨해튼":[-73.9857,40.7484],"브루클린":[-73.9442,40.6782],"소호":[-73.999,40.7233],"퀸스":[-73.7949,40.7282]},
 "런던":{"소호":[-.1337,51.5137],"캠든":[-.1426,51.539],"쇼디치":[-.078,51.5265],"웨스트민스터":[-.1276,51.4975]},
 "파리":{"마레":[2.3622,48.858],"몽마르트르":[2.3429,48.8867],"라탱 지구":[2.347,48.85],"생제르맹":[2.3333,48.8539]},
 "싱가포르":{"마리나베이":[103.86,1.2834],"차이나타운":[103.8438,1.2834],"티옹바루":[103.827,1.2862],"오차드":[103.8318,1.3048]}
};
const API="https://overpass-api.de/api/interpreter";
const palette=["#b7a38b","#c6b9a5","#8f9b9d","#b77f68","#d0c8b8","#89959a","#b4b0a5","#c0a18b"];
const roadStyle={motorway:{width:13,color:"#34393b"},trunk:{width:11,color:"#3b4041"},primary:{width:9,color:"#414546"},secondary:{width:7,color:"#484b49"},tertiary:{width:6,color:"#50514d"},residential:{width:5,color:"#555650"},unclassified:{width:4.5,color:"#555650"},service:{width:3.5,color:"#5a5a54"},living_street:{width:4,color:"#62615a"}};
function xy(p,o){return [(p.lon-o[0])*111320*Math.cos(o[1]*Math.PI/180),-(p.lat-o[1])*111320];}
function makeFacade(seed=0){
 const c=document.createElement("canvas");c.width=192;c.height=384;const x=c.getContext("2d");
 const walls=["#b9aa94","#c7c0b2","#9ca9aa","#b47f69","#d0c9b9","#8d999c","#b5b0a5","#c0a18b"];
 const glass=["#536a70","#405b64","#657b7d","#4b6068","#718184"];
 x.fillStyle=walls[seed%walls.length];x.fillRect(0,0,c.width,c.height);
 const style=seed%4;
 for(let y=12;y<384;y+=style===0?34:style===1?42:30){
  x.fillStyle="rgba(50,47,42,.22)";x.fillRect(0,y-5,192,3);
  for(let a=10;a<184;a+=style===2?29:25){
   const w=style===1?17:15,h=style===3?22:19;
   x.fillStyle=glass[(seed+Math.floor(a/20)+Math.floor(y/30))%glass.length];x.fillRect(a,y,w,h);
   x.fillStyle="rgba(230,226,207,.45)";x.fillRect(a+1,y+1,2,h-2);
   x.fillStyle="rgba(35,39,38,.38)";x.fillRect(a-1,y+h,w+2,3);
   if(style===2){x.fillStyle="rgba(210,205,190,.8)";x.fillRect(a-3,y+h+2,w+6,2);}
  }
 }
 const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=THREE.RepeatWrapping;t.wrapT=THREE.RepeatWrapping;return t;
}
function addBuilding(scene,w,o,i,materials){
 const pts=(w.geometry||[]).map(p=>xy(p,o));if(pts.length<4||pts.length>45)return;
 const s=new THREE.Shape();pts.forEach((p,n)=>n?s.lineTo(p[0],p[1]):s.moveTo(p[0],p[1]));s.closePath();
 const tags=w.tags||{},lv=Number(tags["building:levels"]),h=Number.parseFloat(String(tags.height||"").replace(/[m']/g,""));
 const floors=Number.isFinite(lv)&&lv>0?Math.min(lv,28):2+i%7;
 const height=Number.isFinite(h)&&h>3?Math.min(h,90):floors*3.05;
 const facadeIndex=(i*7+pts.length)%palette.length;
 const facadeColor=tags.colour||tags["building:colour"];
 const wallMaterial=materials[facadeIndex].clone();
 if(facadeColor && /^#[0-9a-f]{3,8}$/i.test(facadeColor)) wallMaterial.color.set(facadeColor);
 const g=new THREE.ExtrudeGeometry(s,{depth:height,bevelEnabled:false,curveSegments:1});
 g.rotateX(-Math.PI/2);
 const wall=new THREE.Mesh(g,wallMaterial);wall.position.y=.08;wall.castShadow=false;wall.receiveShadow=true;scene.add(wall);
 const roofG=new THREE.ShapeGeometry(s);roofG.rotateX(-Math.PI/2);
 const roofColor=(tags["roof:colour"]&&/^#[0-9a-f]{3,8}$/i.test(tags["roof:colour"]))?tags["roof:colour"]:["#77766d","#8b8172","#6d7473","#9a8d7d"][i%4];
 const roof=new THREE.Mesh(roofG,new THREE.MeshStandardMaterial({color:roofColor,roughness:.96}));
 roof.position.y=height+.08;scene.add(roof);
}
function addRibbon(scene,points,width,y,material){
 if(points.length<2)return;
 const verts=[],idx=[];
 points.forEach((p,i)=>{const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1,nx=-dz/len*width/2,nz=dx/len*width/2;
  verts.push(p[0]+nx,y,p[1]+nz,p[0]-nx,y,p[1]-nz);
  if(i){const k=(i-1)*2;idx.push(k,k+1,k+2,k+1,k+3,k+2);}
 });
 const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(verts,3));g.setIndex(idx);g.computeVertexNormals();
 scene.add(new THREE.Mesh(g,material));
}
function addRoad(scene,w,o){
 const pts=(w.geometry||[]).map(p=>xy(p,o));if(pts.length<2)return;
 const kind=w.tags?.highway||"residential",style=roadStyle[kind]||roadStyle.residential,width=style.width;
 const sidewalk=new THREE.MeshStandardMaterial({color:"#aaa69b",roughness:1,side:THREE.DoubleSide});
 const asphalt=new THREE.MeshStandardMaterial({color:style.color,roughness:1,side:THREE.DoubleSide});
 addRibbon(scene,pts,width+3.2,.012,sidewalk);
 addRibbon(scene,pts,width,.035,asphalt);
 if(width>=6){
  const center=pts.map(p=>new THREE.Vector3(p[0],.052,p[1]));
  const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(center),new THREE.LineDashedMaterial({color:"#d8c99a",dashSize:3.2,gapSize:2.4,transparent:true,opacity:.78}));
  line.computeLineDistances();scene.add(line);
 } else if(width>=4.5){
  const edgeMaterial=new THREE.LineBasicMaterial({color:"#d0c9b8",transparent:true,opacity:.35});
  [-1,1].forEach(side=>{
   const edge=pts.map((p,i)=>{const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1;return new THREE.Vector3(p[0]+(-dz/len)*(width/2-.25)*side,.052,p[1]+(dx/len)*(width/2-.25)*side);});
   scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(edge),edgeMaterial));
  });
 }
}
function makeAvatar(scene){
 const root=new THREE.Group();
 const body=new THREE.Mesh(new THREE.CapsuleGeometry(.27,.5,4,8),new THREE.MeshStandardMaterial({color:"#303b3c",roughness:.9}));body.position.y=1.03;root.add(body);
 const head=new THREE.Mesh(new THREE.SphereGeometry(.16,12,10),new THREE.MeshStandardMaterial({color:"#b68f78"}));head.position.y=1.68;root.add(head);
 const legs=new THREE.Mesh(new THREE.BoxGeometry(.4,.48,.24),new THREE.MeshStandardMaterial({color:"#252b2d"}));legs.position.y=.25;root.add(legs);
 root.traverse(o=>{if(o.isMesh)o.castShadow=false;});scene.add(root);return root;
}
export default function RealCityView({city,district,onStatus}){
 const host=useRef(null),loc=useRef({city,district});
 useEffect(()=>{loc.current={city,district};},[city,district]);
 useEffect(()=>{
  const el=host.current;if(!el)return;
  let renderer,scene,camera,avatar,raf,observer,disposed=false,controller=new AbortController(),last=0,yaw=0,pitch=.12;
  const keys={};const origin=PLACES[city]?.[district]||PLACES["서울"]["성수동"];
  try{
   scene=new THREE.Scene();scene.background=new THREE.Color("#b8c5c9");scene.fog=new THREE.Fog("#b8c5c9",150,440);
   camera=new THREE.PerspectiveCamera(68,el.clientWidth/el.clientHeight,.1,900);
   renderer=new THREE.WebGLRenderer({antialias:false,alpha:false,powerPreference:"low-power"});
   renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1));renderer.setSize(el.clientWidth,el.clientHeight);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.shadowMap.enabled=false;el.appendChild(renderer.domElement);
   scene.add(new THREE.HemisphereLight(0xe4edf0,0x6e6a61,2));
   const sun=new THREE.DirectionalLight(0xffe8c9,1.7);sun.position.set(-80,120,60);scene.add(sun);
   const ground=new THREE.Mesh(new THREE.PlaneGeometry(900,900),new THREE.MeshStandardMaterial({color:"#85877d",roughness:1}));ground.rotation.x=-Math.PI/2;ground.position.y=-.08;scene.add(ground);
   const status=document.createElement("div");status.className="world-loading";status.textContent="도시 데이터 불러오는 중";el.appendChild(status);
   const mats=palette.map((color,index)=>new THREE.MeshStandardMaterial({color,map:makeFacade(index),roughness:.9}));
   mats.push(new THREE.MeshStandardMaterial({color:"#77766f",roughness:1}));
   const lat=.0028,lon=.0032/Math.max(.3,Math.cos(origin[1]*Math.PI/180)),bbox=[origin[1]-lat,origin[0]-lon,origin[1]+lat,origin[0]+lon].join(",");
   const q=`[out:json][timeout:18];(way["building"](${bbox});way["highway"](${bbox}););out body geom;`;
   fetch(API,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:"data="+encodeURIComponent(q),signal:controller.signal})
   .then(r=>{if(!r.ok)throw Error("지도 데이터 서버 응답 오류");return r.json();})
   .then(data=>{if(disposed)return;const ways=data.elements||[],roads=ways.filter(w=>w.tags?.highway),buildings=ways.filter(w=>w.tags?.building);
    roads.slice(0,220).forEach(w=>addRoad(scene,w,origin));
    buildings.slice(0,110).forEach((w,i)=>addBuilding(scene,w,origin,i,mats));
    avatar=makeAvatar(scene);status.remove();onStatus("3D 도시 공간 구성 완료");
   }).catch(e=>{if(!disposed&&e.name!=="AbortError"){status.textContent="도시 데이터를 불러오지 못했습니다.";onStatus("도시 데이터 요청 실패");}});
   const down=e=>{if(["INPUT","SELECT","TEXTAREA"].includes(e.target.tagName))return;keys[e.code]=true;if(["Space","ArrowUp","ArrowDown","ArrowLeft","ArrowRight"].includes(e.code))e.preventDefault();};
   const up=e=>{keys[e.code]=false;},blur=()=>Object.keys(keys).forEach(k=>keys[k]=false);
   let drag=false,px=0,py=0;
   const pd=e=>{drag=true;px=e.clientX;py=e.clientY;renderer.domElement.setPointerCapture?.(e.pointerId);};
   const pm=e=>{if(!drag)return;yaw-=(e.clientX-px)*.004;pitch=THREE.MathUtils.clamp(pitch+(e.clientY-py)*.002,-.1,.65);px=e.clientX;py=e.clientY;};
   const pu=()=>drag=false;
   renderer.domElement.addEventListener("pointerdown",pd);renderer.domElement.addEventListener("pointermove",pm);renderer.domElement.addEventListener("pointerup",pu);renderer.domElement.addEventListener("pointercancel",pu);
   window.addEventListener("keydown",down);window.addEventListener("keyup",up);window.addEventListener("blur",blur);
   const resize=()=>{if(!el.clientWidth||!el.clientHeight)return;camera.aspect=el.clientWidth/el.clientHeight;camera.updateProjectionMatrix();renderer.setSize(el.clientWidth,el.clientHeight);};
   observer=new ResizeObserver(resize);observer.observe(el);
   const tick=t=>{raf=requestAnimationFrame(tick);const dt=last?Math.min((t-last)/1000,.04):0;last=t;
    if(avatar){const f=(keys.KeyW||keys.ArrowUp?1:0)-(keys.KeyS||keys.ArrowDown?1:0),s=(keys.KeyD?1:0)-(keys.KeyA?1:0),speed=(keys.ShiftLeft||keys.ShiftRight?9:4)*dt;
     avatar.position.x-=Math.sin(yaw)*f*speed;avatar.position.z-=Math.cos(yaw)*f*speed;avatar.position.x+=Math.cos(yaw)*s*speed;avatar.position.z-=Math.sin(yaw)*s*speed;
     if(keys.KeyQ)yaw+=1.4*dt;if(keys.KeyE)yaw-=1.4*dt;avatar.rotation.y=yaw;
     const target=new THREE.Vector3(avatar.position.x,1.1,avatar.position.z),offset=new THREE.Vector3(Math.sin(yaw)*5.5,2.35+pitch*2,Math.cos(yaw)*5.5);
     camera.position.lerp(target.clone().add(offset),1-Math.exp(-5*dt));camera.lookAt(target);
    }else{camera.position.set(0,34,52);camera.lookAt(0,0,0);}
    renderer.render(scene,camera);
   };raf=requestAnimationFrame(tick);
   return ()=>{disposed=true;controller.abort();cancelAnimationFrame(raf);observer?.disconnect();window.removeEventListener("keydown",down);window.removeEventListener("keyup",up);window.removeEventListener("blur",blur);renderer.domElement.removeEventListener("pointerdown",pd);renderer.domElement.removeEventListener("pointermove",pm);renderer.domElement.removeEventListener("pointerup",pu);renderer.domElement.removeEventListener("pointercancel",pu);scene.traverse(o=>{o.geometry?.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{m.map?.dispose();m.dispose();});});renderer.dispose();if(el.contains(renderer.domElement))el.removeChild(renderer.domElement);status.remove();};
  }catch(error){onStatus("3D 화면 초기화 실패");console.error(error);return undefined;}
 },[city,district,onStatus]);
 return <div className="real-city-host standalone-world" ref={host} aria-label="3D 도시 시뮬레이션"/>;
}
