import { useEffect, useRef } from "react";
import * as THREE from "three";
import { Sky } from "three/addons/objects/Sky.js";
import { buildCity } from "../engine/WorldBuilder";
import { snapToRoads, setCountry } from "../engine/Vehicles";
import { addWorldLandmarks } from "../engine/WorldLandmarks";
import { textureGround } from "../engine/Ground";
import { addLandmarks } from "../engine/Landmarks";
import { applyRealWorld } from "../engine/RealWorld";
import { createRealism } from "../engine/Realism";
import { createLighting } from "../engine/Lighting";
import { createNight } from "../engine/Night";

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
function makeAvatar(scene) {
  const root = new THREE.Group();
  const mat = color => new THREE.MeshStandardMaterial({ color, roughness: .85 });
  const skin = mat("#d9a982"), coat = mat("#5b4b3a"), pants = mat("#2f3947");
  const hair = mat("#1d1612"), shoe = mat("#e8e6e0");
  const add = (parent, geo, m, x, y, z) => {
    const mesh = new THREE.Mesh(geo, m); mesh.position.set(x, y, z);
    mesh.castShadow = true; parent.add(mesh); return mesh;
  };
  const pivot = (x, y) => { const g = new THREE.Group(); g.position.set(x, y, 0); root.add(g); return g; };

  add(root, new THREE.CylinderGeometry(.25, .21, .66, 14), coat, 0, 1.17, 0).scale.z = .65;
  add(root, new THREE.SphereGeometry(.25, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2), coat, 0, 1.5, 0).scale.set(1, .4, .65);
  add(root, new THREE.CylinderGeometry(.065, .07, .1, 10), skin, 0, 1.62, 0);
  add(root, new THREE.SphereGeometry(.15, 18, 14), skin, 0, 1.78, 0).scale.y = 1.15;
  add(root, new THREE.SphereGeometry(.162, 18, 10, 0, Math.PI * 2, 0, Math.PI * .52), hair, 0, 1.81, 0).scale.y = 1.1;

  const legs = [-.11, .11].map(x => {
    const g = pivot(x, .86);
    add(g, new THREE.CylinderGeometry(.095, .07, .78, 10), pants, 0, -.39, 0);
    add(g, new THREE.BoxGeometry(.14, .09, .27), shoe, 0, -.81, .04);
    return g;
  });
  const arms = [-.31, .31].map(x => {
    const g = pivot(x, 1.45);
    add(g, new THREE.CylinderGeometry(.075, .055, .58, 10), coat, 0, -.29, 0);
    add(g, new THREE.SphereGeometry(.055, 10, 8), skin, 0, -.62, 0);
    g.rotation.z = x < 0 ? -.08 : .08;
    return g;
  });
  scene.add(root); root.userData = { legs, arms }; return root;
}
function addCinematicAtmosphere(scene, mobileQuality) {
  const month=new Date().getMonth()+1,season=month>=3&&month<=5?"spring":month>=9&&month<=11?"autumn":null;
  if(!season)return;
  const count=mobileQuality?55:150,positions=new Float32Array(count*3),velocities=[];
  for(let i=0;i<count;i++){positions[i*3]=Math.random()*76-38;positions[i*3+1]=Math.random()*20+2;positions[i*3+2]=Math.random()*76-38;velocities.push([Math.random()*.5-.25,.45+Math.random()*.6,Math.random()*.5-.25]);}
  const geometry=new THREE.BufferGeometry();geometry.setAttribute("position",new THREE.BufferAttribute(positions,3));
  const material=new THREE.PointsMaterial({color:season==="spring"?"#f2cbd4":"#c77a3d",size:season==="spring" ? .19 : .24,transparent:true,opacity:.78,depthWrite:false,sizeAttenuation:true});
  const particles=new THREE.Points(geometry,material);particles.frustumCulled=false;scene.add(particles);scene.userData.fallingParticles={geometry,positions,velocities,count};
}
function updateCinematicAtmosphere(scene,dt,time) {
  const particles=scene.userData.fallingParticles;if(!particles)return;
  for(let i=0;i<particles.count;i++){const k=i*3,v=particles.velocities[i];particles.positions[k]+=v[0]*dt+Math.sin(time*.001+i)*.12*dt;particles.positions[k+1]-=v[1]*dt;particles.positions[k+2]+=v[2]*dt;if(particles.positions[k+1]<.2){particles.positions[k]=Math.sin(i*17.1)*36;particles.positions[k+1]=18+(i%7);particles.positions[k+2]=Math.cos(i*13.7)*36;}}
  particles.geometry.attributes.position.needsUpdate=true;
}
export default function RealCityView({ location, onStatus }) {
  const host = useRef(null), joystick = useRef(null);
  const move = useRef({x:0,y:0,fast:0});
  const { lat, lon, label } = location;
  useEffect(() => {
    const worldLocation = { lat, lon, label };
    setCountry(worldLocation);
    const el=host.current; if(!el)return;
    let renderer,scene,camera,avatar,raf,observer,last=0,yaw=0,pitch=.12,drag=false,px=0,py=0,disposed=false,simulation=null,realWorld=null,realism=null,groundHeightAt=null,updateLighting=null,night=null;
    const abort=new AbortController();
    const mobileQuality = window.matchMedia?.('(max-width: 760px), (pointer: coarse)').matches ?? false;
    try {
      scene=new THREE.Scene(); scene.background=new THREE.Color("#b9c8ce"); scene.fog=new THREE.FogExp2("#b9c8ce",mobileQuality ? .0024 : .00135);
      camera=new THREE.PerspectiveCamera(mobileQuality ? 64 : 62,el.clientWidth/Math.max(1,el.clientHeight),.1,mobileQuality ? 680 : 5200);
      if(camera.far<450){camera.far=450;camera.updateProjectionMatrix();}
      renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:"high-performance",alpha:false,depth:true,stencil:false});
      renderer.setPixelRatio(Math.min(window.devicePixelRatio||1,mobileQuality ? 1 : 1.75)); renderer.setSize(el.clientWidth,el.clientHeight);
      renderer.outputColorSpace=THREE.SRGBColorSpace; renderer.toneMapping=THREE.ACESFilmicToneMapping; renderer.toneMappingExposure=1.0;
      renderer.shadowMap.enabled=!mobileQuality; renderer.shadowMap.type=mobileQuality ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
      renderer.domElement.style.filter="none"; el.appendChild(renderer.domElement);
      updateLighting=createLighting(scene,renderer,worldLocation);
      const sky = new Sky();
      sky.name = "real-atmosphere-sky"; sky.scale.setScalar(4200);
      sky.material.uniforms.turbidity.value = 3.2;
      sky.material.uniforms.rayleigh.value = 2.4;
      sky.material.uniforms.mieCoefficient.value = .0045;
      sky.material.uniforms.mieDirectionalG.value = .82;
      scene.add(sky);
      const starPositions = new Float32Array(900 * 3);
      for (let i = 0; i < 900; i++) {
        const azimuth = Math.random() * Math.PI * 2, elevation = .08 + Math.random() * 1.42, radius = 3900;
        starPositions[i * 3] = Math.cos(azimuth) * Math.cos(elevation) * radius;
        starPositions[i * 3 + 1] = Math.sin(elevation) * radius;
        starPositions[i * 3 + 2] = Math.sin(azimuth) * Math.cos(elevation) * radius;
      }
      const starGeometry = new THREE.BufferGeometry();
      starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
      const stars = new THREE.Points(starGeometry, new THREE.PointsMaterial({ color: "#dce8ff", size: 2.2, sizeAttenuation: false, transparent: true, opacity: .72, depthWrite: false }));
      stars.name = "night-sky-stars"; stars.visible = false; scene.add(stars);
      const hemi=new THREE.HemisphereLight(0xd7e2e5,0x514b43,1.5);scene.add(hemi);
      const sun=new THREE.DirectionalLight(0xfff0d8,2.1);sun.name="world-sun";sun.position.set(-180,260,110);sun.castShadow=true;
      sun.shadow.mapSize.set(mobileQuality ? 512 : 1024,mobileQuality ? 512 : 1024);sun.shadow.camera.left=-145;sun.shadow.camera.right=145;sun.shadow.camera.top=145;sun.shadow.camera.bottom=-145;sun.shadow.camera.near=.5;sun.shadow.camera.far=520;sun.shadow.bias=-.00012;sun.shadow.normalBias=.035;sun.shadow.radius=mobileQuality?2:5;sun.shadow.camera.updateProjectionMatrix();scene.add(sun);
      const fill=new THREE.DirectionalLight(0xc0d0d4,0.3);fill.position.set(140,80,-160);scene.add(fill);
      scene.userData.worldSky = sky; scene.userData.worldStars = stars; scene.userData.worldSun = sun;
      addCinematicAtmosphere(scene,mobileQuality);
      const loading=document.createElement("div");loading.className="world-loading";loading.textContent=label+" 도시 데이터 분석 중";el.appendChild(loading);
      buildCity(scene,worldLocation,abort.signal,msg=>{loading.textContent=msg;})
        .then(async result=>{
          if(disposed||!result)return;
          addWorldLandmarks(scene, worldLocation, result.groundHeightAt);
          snapToRoads(scene, result.roads);
          addLandmarks(scene, worldLocation, result.groundHeightAt);
          avatar=makeAvatar(scene);simulation=result.simulation;groundHeightAt=result.groundHeightAt||null;realWorld=applyRealWorld(scene,worldLocation,result,abort.signal,onStatus);
          const spawnRoad=result.roads.find(r=>r.width>=4);
          const spawn=spawnRoad?.points[Math.floor((spawnRoad.points.length-1)*.5)]||[0,0];
          avatar.position.set(spawn[0]+2,result.groundHeightAt?result.groundHeightAt(spawn[0]+2,spawn[1]+2):0,spawn[1]+2);
          realism=createRealism(scene,renderer,camera,result,mobileQuality);
          night=createNight(scene,result,worldLocation);
          await textureGround(scene, renderer);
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
      observer=new ResizeObserver(()=>{if(!el.clientWidth||!el.clientHeight)return;camera.aspect=el.clientWidth/el.clientHeight;camera.updateProjectionMatrix();renderer.setSize(el.clientWidth,el.clientHeight);});observer.observe(el);
      const tick=t=>{
        raf=requestAnimationFrame(tick);const dt=last?Math.min((t-last)/1000,.04):0;last=t;simulation?.update(dt,t);updateCinematicAtmosphere(scene,dt,t);
        if(avatar){
          const m=move.current,mag=Math.hypot(m.x,m.y)||1,n=mag>1?1/mag:1,speed=(m.fast?13:7.2)*dt;
          const dx=(-Math.sin(yaw)*m.y+Math.cos(yaw)*m.x)*speed*n,dz=(-Math.cos(yaw)*m.y-Math.sin(yaw)*m.x)*speed*n;
          avatar.position.x+=dx;avatar.position.z+=dz;
          if(groundHeightAt)avatar.position.y=groundHeightAt(avatar.position.x,avatar.position.z);
          if(Math.abs(m.x)+Math.abs(m.y)>.02){avatar.rotation.y=yaw;const swing=Math.sin(t*.012)*.22;avatar.userData.legs.forEach((leg,i)=>leg.rotation.x=swing*(i?1:-1));avatar.userData.arms.forEach((arm,i)=>arm.rotation.x=swing*(i?-1:1));}
          // Keep the avatar in frame: camera stays behind the player,
          // while the look target is only a short distance into the street.
          const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
          const cameraDistance = mobileQuality ? 9.5 : 8.2;
          const cameraHeight = mobileQuality ? 5.1 : 4.3;
          const desiredCamera = new THREE.Vector3(
            avatar.position.x - forward.x * cameraDistance,
            avatar.position.y + cameraHeight + pitch * 2,
            avatar.position.z - forward.z * cameraDistance
          );
          const target = new THREE.Vector3(
            avatar.position.x + forward.x * (mobileQuality ? 2.6 : 2.2),
            avatar.position.y + 1.15,
            avatar.position.z + forward.z * (mobileQuality ? 2.6 : 2.2)
          );
          camera.position.lerp(desiredCamera, 1 - Math.exp(-6.5 * dt));
          camera.lookAt(target);
        }else{camera.position.set(0,80,100);camera.lookAt(0,0,0);}
        realWorld?.update(dt,camera);
        updateLighting?.(t);
        night?.(camera);
        if(realism && avatar) realism.render(avatar.position); else renderer.render(scene,camera);
      };
      raf=requestAnimationFrame(tick);
      return ()=>{
        disposed=true;abort.abort();cancelAnimationFrame(raf);observer?.disconnect();realism?.dispose();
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
