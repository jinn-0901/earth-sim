import { useEffect, useRef } from "react";
import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { buildCity } from "../engine/WorldBuilder";
import { applyRealWorld } from "../engine/RealWorld";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function makeAvatar(scene) {
  const root = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: "#d4ad8c", roughness: .8 });
  const shirt = new THREE.MeshStandardMaterial({ color: "#344d58", roughness: .9 });
  const pants = new THREE.MeshStandardMaterial({ color: "#30383d", roughness: .95 });
  const add = (geo, mat, x, y, z) => { const m = new THREE.Mesh(geo, mat); m.position.set(x,y,z); m.castShadow = true; root.add(m); return m; };
  add(new THREE.CapsuleGeometry(.28,.7,5,8), shirt, 0,1.08,0);
  add(new THREE.SphereGeometry(.22,12,10), skin, 0,1.72,0);
  add(new THREE.CylinderGeometry(.23,.25,.13,10), pants,0,.62,0);
  const legs=[add(new THREE.CapsuleGeometry(.105,.56,4,7),pants,-.12,.35,0),add(new THREE.CapsuleGeometry(.105,.56,4,7),pants,.12,.35,0)];
  const arms=[add(new THREE.CapsuleGeometry(.085,.48,4,7),shirt,-.34,1.1,0),add(new THREE.CapsuleGeometry(.085,.48,4,7),shirt,.34,1.1,0)];
  legs.forEach((m,i)=>m.position.x=i? .13:-.13);
  arms.forEach((m,i)=>m.rotation.z=i?-.15:.15);
  scene.add(root); root.userData={legs,arms}; return root;
}
export default function RealCityView({ location, onStatus }) {
  const host = useRef(null), joystick = useRef(null);
  const move = useRef({x:0,y:0,fast:0});
  const { lat, lon, label } = location;
  useEffect(() => {
    const worldLocation = { lat, lon, label };
    const el=host.current; if(!el)return;
    let renderer,composer,scene,camera,avatar,raf,observer,last=0,yaw=0,pitch=.12,drag=false,px=0,py=0,disposed=false,simulation=null,realWorld=null;
    const abort=new AbortController();
    try {
      scene=new THREE.Scene(); scene.background=new THREE.Color("#35406b"); scene.fog=new THREE.FogExp2("#35406b",.0022);
      camera=new THREE.PerspectiveCamera(62,el.clientWidth/Math.max(1,el.clientHeight),.1,2400);
      renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:"high-performance",alpha:false});
      renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,1.25)); renderer.setSize(el.clientWidth,el.clientHeight);
      renderer.outputColorSpace=THREE.SRGBColorSpace; renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.08;
      renderer.shadowMap.enabled=false; renderer.shadowMap.type=THREE.PCFSoftShadowMap; el.appendChild(renderer.domElement);
      composer=new EffectComposer(renderer);
      composer.addPass(new RenderPass(scene,camera));
      composer.addPass(new UnrealBloomPass(new THREE.Vector2(el.clientWidth,el.clientHeight),.45,.4,.8));
      composer.addPass(new OutputPass());
      const hemi=new THREE.HemisphereLight(0x9db4ff,0x5a4636,1.3);scene.add(hemi);
      const sun=new THREE.DirectionalLight(0xff9f7a,0.8);sun.position.set(-180,260,110);sun.castShadow=true;
      sun.shadow.mapSize.set(2048,2048);sun.shadow.camera.left=-420;sun.shadow.camera.right=420;sun.shadow.camera.top=420;sun.shadow.camera.bottom=-420;sun.shadow.camera.far=900;sun.shadow.bias=-.00015;scene.add(sun);
      const fill=new THREE.DirectionalLight(0x6f86d6,0.4);fill.position.set(140,80,-160);scene.add(fill);
      const loading=document.createElement("div");loading.className="world-loading";loading.textContent=label+" 도시 데이터 분석 중";el.appendChild(loading);
      buildCity(scene,worldLocation,abort.signal,msg=>{loading.textContent=msg;})
        .then(result=>{
          if(disposed||!result)return;avatar=makeAvatar(scene);simulation=result.simulation;realWorld=applyRealWorld(scene,worldLocation,result,abort.signal,onStatus);
          const spawnRoad=result.roads.find(r=>r.width>=4);
          const spawn=spawnRoad?.points[Math.floor((spawnRoad.points.length-1)*.5)]||[0,0];
          avatar.position.set(spawn[0]+2,0,spawn[1]+2);
          loading.remove();
          onStatus?.(label+" · 건물 "+result.buildingCount+"개 · 도로 "+result.roadCount+"개 · "+(result.chunksLoaded ? "서울 3D 타일 "+result.chunksLoaded+"개" : result.realModelCount ? "실물 3D 모델 "+result.realModelCount+"개" : "OSM 건물 데이터"));
        }).catch(error=>{
          if(error.name==="AbortError"||disposed)return;
          loading.textContent="도시 데이터를 불러오지 못했습니다.";onStatus?.(error.message||"도시 데이터 로딩 실패");
        });
      const down=e=>{if(e.target.closest("button"))return;drag=true;px=e.clientX;py=e.clientY;};
      const moveCam=e=>{if(!drag)return;yaw-=(e.clientX-px)*.0045;pitch=clamp(pitch+(e.clientY-py)*.002,-.12,.55);px=e.clientX;py=e.clientY;};
      const up=()=>{drag=false;};
      renderer.domElement.addEventListener("pointerdown",down);renderer.domElement.addEventListener("pointermove",moveCam);window.addEventListener("pointerup",up);
      const keydown=e=>{if(e.target.tagName==="INPUT")return;if(["KeyW","ArrowUp"].includes(e.code))move.current.y=1;if(["KeyS","ArrowDown"].includes(e.code))move.current.y=-1;if(["KeyA","ArrowLeft"].includes(e.code))move.current.x=-1;if(["KeyD","ArrowRight"].includes(e.code))move.current.x=1;if(e.code.startsWith("Shift"))move.current.fast=1;};
      const keyup=e=>{if(["KeyW","ArrowUp","KeyS","ArrowDown"].includes(e.code))move.current.y=0;if(["KeyA","ArrowLeft","KeyD","ArrowRight"].includes(e.code))move.current.x=0;if(e.code.startsWith("Shift"))move.current.fast=0;};
      window.addEventListener("keydown",keydown);window.addEventListener("keyup",keyup);
      observer=new ResizeObserver(()=>{if(!el.clientWidth||!el.clientHeight)return;camera.aspect=el.clientWidth/el.clientHeight;camera.updateProjectionMatrix();renderer.setSize(el.clientWidth,el.clientHeight);composer.setSize(el.clientWidth,el.clientHeight);});observer.observe(el);
      const tick=t=>{
        raf=requestAnimationFrame(tick);const dt=last?Math.min((t-last)/1000,.04):0;last=t;simulation?.update(dt,t);
        if(avatar){
          const m=move.current,mag=Math.hypot(m.x,m.y)||1,n=mag>1?1/mag:1,speed=(m.fast?13:7.2)*dt;
          const dx=(-Math.sin(yaw)*m.y+Math.cos(yaw)*m.x)*speed*n,dz=(-Math.cos(yaw)*m.y-Math.sin(yaw)*m.x)*speed*n;
          avatar.position.x+=dx;avatar.position.z+=dz;
          if(Math.abs(m.x)+Math.abs(m.y)>.02){avatar.rotation.y=yaw;const swing=Math.sin(t*.012)*.22;avatar.userData.legs.forEach((leg,i)=>leg.rotation.x=swing*(i?1:-1));avatar.userData.arms.forEach((arm,i)=>arm.rotation.x=swing*(i?-1:1));}
          const target=new THREE.Vector3(avatar.position.x,1.45,avatar.position.z);
          const offset=new THREE.Vector3(Math.sin(yaw)*6.4,3.2+pitch*2,Math.cos(yaw)*6.4);
          camera.position.lerp(target.clone().add(offset),1-Math.exp(-7*dt));camera.lookAt(target);
        }else{camera.position.set(0,80,100);camera.lookAt(0,0,0);}
        realWorld?.update(dt,camera);
        composer.render();
      };
      raf=requestAnimationFrame(tick);
      return ()=>{
        disposed=true;abort.abort();cancelAnimationFrame(raf);observer?.disconnect();
        renderer.domElement.removeEventListener("pointerdown",down);renderer.domElement.removeEventListener("pointermove",moveCam);
        window.removeEventListener("pointerup",up);window.removeEventListener("keydown",keydown);window.removeEventListener("keyup",keyup);
        scene.traverse(o=>{o.geometry?.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>m.dispose());});
        renderer.dispose();if(el.contains(renderer.domElement))el.removeChild(renderer.domElement);loading.remove();
      };
    } catch(error){onStatus?.("3D 월드 초기화 실패");console.error(error);}
  },[lat,lon,label,onStatus]);
  const setStick=e=>{
    const r=joystick.current.getBoundingClientRect(),dx=e.clientX-(r.left+r.width/2),dy=e.clientY-(r.top+r.height/2),len=Math.hypot(dx,dy)||1,limit=38;
    move.current.x=clamp(dx/Math.max(len,limit),-1,1);move.current.y=clamp(-dy/Math.max(len,limit),-1,1);
    const knob=joystick.current.querySelector(".stick-knob");
    if(knob)knob.style.transform=`translate(calc(-50% + ${move.current.x*34}px),calc(-50% + ${-move.current.y*34}px))`;
  };
  const resetStick=()=>{move.current.x=0;move.current.y=0;const knob=joystick.current?.querySelector(".stick-knob");if(knob)knob.style.transform="translate(-50%,-50%)";};
  return <div className="real-city-host standalone-world" ref={host} aria-label="3D 도시 오픈월드">
    <div className="world-attribution">© OpenStreetMap contributors · Seoul Metro 3D Map (ODbL) · 3DMR · 날씨: Open-Meteo</div>
    <div className="touch-pad" ref={joystick} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setStick(e);}} onPointerMove={e=>{if(e.buttons)setStick(e);}} onPointerUp={resetStick} onPointerCancel={resetStick} onLostPointerCapture={resetStick}><div className="stick-ring"><div className="stick-knob"/></div></div>
    <button className="run-button" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);move.current.fast=1;}} onPointerUp={()=>move.current.fast=0} onPointerCancel={()=>move.current.fast=0} onLostPointerCapture={()=>move.current.fast=0}>달리기</button>
  </div>;
}
