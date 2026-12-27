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
const palette=["#aaa69d","#c1b9ad","#9fa7a5","#c9c2b5","#b1aaa0"];
function xy(p,o){return [(p.lon-o[0])*111320*Math.cos(o[1]*Math.PI/180),-(p.lat-o[1])*111320];}
function makeFacade(){
 const c=document.createElement("canvas");c.width=128;c.height=256;const x=c.getContext("2d");
 x.fillStyle="#aaa99f";x.fillRect(0,0,128,256);
 for(let y=8;y<256;y+=27)for(let a=6;a<128;a+=22){x.fillStyle="#42545a";x.fillRect(a,y,13,17);x.fillStyle="#d0c9ba";x.fillRect(a-2,y+17,17,3);}
 const t=new THREE.CanvasTexture(c);t.colorSpace=THREE.SRGBColorSpace;t.wrapS=THREE.RepeatWrapping;t.wrapT=THREE.RepeatWrapping;return t;
}
function addBuilding(scene,w,o,i,materials){
 const pts=(w.geometry||[]).map(p=>xy(p,o));if(pts.length<4||pts.length>35)return;
 const s=new THREE.Shape();pts.forEach((p,n)=>n?s.lineTo(p[0],p[1]):s.moveTo(p[0],p[1]));s.closePath();
 const tags=w.tags||{},lv=Number(tags["building:levels"]),h=Number.parseFloat(tags.height);
 const floors=Number.isFinite(lv)&&lv>0?Math.min(lv,22):2+i%6;
 const height=Number.isFinite(h)&&h>3?Math.min(h,75):floors*3.1;
 const g=new THREE.ExtrudeGeometry(s,{depth:height,bevelEnabled:false,curveSegments:1});
 g.rotateX(-Math.PI/2);
 const wall=new THREE.Mesh(g,materials[i%materials.length]);wall.position.y=.08;wall.castShadow=false;wall.receiveShadow=true;scene.add(wall);
 const roofG=new THREE.ShapeGeometry(s);roofG.rotateX(-Math.PI/2);
 const roof=new THREE.Mesh(roofG,materials[5]);roof.position.y=height+.08;scene.add(roof);
}
function addRoad(scene,w,o){
 const pts=(w.geometry||[]).map(p=>xy(p,o));if(pts.length<2)return;
 const width=({motorway:13,trunk:11,primary:9,secondary:7,tertiary:6,residential:4.5,service:3})[w.tags?.highway]||4;
 const positions=[],indices=[];
 pts.forEach((p,i)=>{const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)],dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz)||1,nx=-dz/l*width/2,nz=dx/l*width/2;positions.push(p[0]+nx,.025,p[1]+nz,p[0]-nx,.025,p[1]-nz);if(i){const q=(i-1)*2;indices.push(q,q+1,q+2,q+1,q+3,q+2);}});
 const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));g.setIndex(indices);g.computeVertexNormals();
 scene.add(new THREE.Mesh(g,new THREE.MeshStandardMaterial({color:"#45494a",roughness:1,side:THREE.DoubleSide})));
}
function makeAvatar(scene){
 const root=new THREE.Group();
 const body=new THREE.Mesh(new THREE.CapsuleGeometry(.32,.75,4,8),new THREE.MeshStandardMaterial({color:"#303b3c",roughness:.9}));body.position.y=1.25;root.add(body);
 const head=new THREE.Mesh(new THREE.SphereGeometry(.2,12,10),new THREE.MeshStandardMaterial({color:"#b68f78"}));head.position.y=2;root.add(head);
 const legs=new THREE.Mesh(new THREE.BoxGeometry(.48,.65,.28),new THREE.MeshStandardMaterial({color:"#252b2d"}));legs.position.y=.45;root.add(legs);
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
   scene=new THREE.Scene();scene.background=new THREE.Color("#aeb9bb");scene.fog=new THREE.Fog("#aeb9bb",120,390);
   camera=new THREE.PerspectiveCamera(68,el.clientWidth/el.clientHeight,.1,900);
   renderer=new THREE.WebGLRenderer({antialias:false,alpha:false,powerPreference:"low-power"});
   renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1));renderer.setSize(el.clientWidth,el.clientHeight);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.shadowMap.enabled=false;el.appendChild(renderer.domElement);
   scene.add(new THREE.HemisphereLight(0xe4edf0,0x6e6a61,2));
   const sun=new THREE.DirectionalLight(0xffe8c9,1.7);sun.position.set(-80,120,60);scene.add(sun);
   const ground=new THREE.Mesh(new THREE.PlaneGeometry(900,900),new THREE.MeshStandardMaterial({color:"#777d78",roughness:1}));ground.rotation.x=-Math.PI/2;ground.position.y=-.08;scene.add(ground);
   const status=document.createElement("div");status.className="world-loading";status.textContent="도시 데이터 불러오는 중";el.appendChild(status);
   const mats=palette.map(color=>new THREE.MeshStandardMaterial({color,map:makeFacade(),roughness:.94}));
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
     const target=new THREE.Vector3(avatar.position.x,1.35,avatar.position.z),offset=new THREE.Vector3(Math.sin(yaw)*6,2.8+pitch*2,Math.cos(yaw)*6);
     camera.position.lerp(target.clone().add(offset),1-Math.exp(-5*dt));camera.lookAt(target);
    }else{camera.position.set(0,34,52);camera.lookAt(0,0,0);}
    renderer.render(scene,camera);
   };raf=requestAnimationFrame(tick);
   return ()=>{disposed=true;controller.abort();cancelAnimationFrame(raf);observer?.disconnect();window.removeEventListener("keydown",down);window.removeEventListener("keyup",up);window.removeEventListener("blur",blur);renderer.domElement.removeEventListener("pointerdown",pd);renderer.domElement.removeEventListener("pointermove",pm);renderer.domElement.removeEventListener("pointerup",pu);renderer.domElement.removeEventListener("pointercancel",pu);scene.traverse(o=>{o.geometry?.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{m.map?.dispose();m.dispose();});});renderer.dispose();if(el.contains(renderer.domElement))el.removeChild(renderer.domElement);status.remove();};
  }catch(error){onStatus("3D 화면 초기화 실패");console.error(error);return undefined;}
 },[city,district,onStatus]);
 return <div className="real-city-host standalone-world" ref={host} aria-label="3D 도시 시뮬레이션"/>;
}
