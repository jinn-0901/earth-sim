import {useEffect,useRef} from "react";
import * as THREE from "three";

const API="https://overpass-api.de/api/interpreter";
const ELEVATION_API="https://api.open-meteo.com/v1/elevation";
const ROAD={motorway:[13,"#454a4b"],trunk:[11,"#505657"],primary:[9,"#595f60"],secondary:[7,"#666b6b"],tertiary:[6,"#737777"],residential:[5,"#7d817f"],unclassified:[4.5,"#7d817f"],service:[3.5,"#888b87"],footway:[2.1,"#c8c1b2"],pedestrian:[4,"#c8c1b2"],path:[1.8,"#b9b19f"]};
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const xy=(p,o)=>[(p.lon-o[0])*111320*Math.cos(o[1]*Math.PI/180),-(p.lat-o[1])*111320];

function buildingMaterial(i,tags){
 const kind=String(tags.building||"yes").toLowerCase(),material=String(tags["building:material"]||"").toLowerCase();
 const palettes={
  house:["#d8c6a8","#c9b59b","#e0d2bd","#bcae9a","#d4c0ad","#c7c9bd"],
  apartments:["#c4c4bd","#aaaeb0","#c9b9a5","#b7c3c1","#d0c9bd","#aeb8bd"],
  commercial:["#aeb8b8","#c5b9a7","#8f9fa1","#c9c8bd","#b6aaa0","#d0c8b8"],
  industrial:["#9da6a2","#b1b4ac","#858f8d","#c0b8a8"],
  civic:["#d1c6ad","#b9b4a8","#c6c8c1","#aeb8b2"]
 };
 const category=/apartments|residential|dormitory|terrace/.test(kind)?"apartments":/industrial|warehouse|factory|hangar/.test(kind)?"industrial":/school|hospital|public|church|civic|government|university/.test(kind)?"civic":/commercial|retail|office|hotel|supermarket/.test(kind)?"commercial":"house";
 const palette=palettes[category],tone=tags["building:colour"]||tags.colour;
 const materialColor=material.includes("brick")?"#a97861":material.includes("concrete")?"#b9b8b2":material.includes("wood")?"#a98664":material.includes("glass")?"#82999a":material.includes("stone")?"#b7b0a2":null;
 const color=tone&&/^#[0-9a-f]{3,8}$/i.test(tone)?tone:(materialColor||palette[(i*7+Math.floor(i/3))%palette.length]);
 return new THREE.MeshStandardMaterial({color,roughness:category==="commercial"?.68:.9,metalness:category==="commercial"?.08:.015,side:THREE.DoubleSide});
}
function ribbon(scene,pts,width,y,color,terrain=null){
 if(pts.length<2)return;
 const v=[],idx=[];
 pts.forEach((p,i)=>{const a=pts[Math.max(0,i-1)],b=pts[Math.min(pts.length-1,i+1)],dx=b[0]-a[0],dz=b[1]-a[1],l=Math.hypot(dx,dz)||1,nx=-dz/l*width/2,nz=dx/l*width/2;
  const gy=terrain?terrain.heightAt(p[0],p[1]):0;v.push(p[0]+nx,gy+y,p[1]+nz,p[0]-nx,gy+y,p[1]-nz);if(i){const k=(i-1)*2;idx.push(k,k+2,k+1,k+1,k+2,k+3);}
 });
 const g=new THREE.BufferGeometry();g.setAttribute("position",new THREE.Float32BufferAttribute(v,3));g.setIndex(idx);g.computeVertexNormals();
 scene.add(new THREE.Mesh(g,new THREE.MeshStandardMaterial({color,roughness:.96,side:THREE.DoubleSide})));
}
function addRoad(scene,w,o,paths,terrain){
 const pts=(w.geometry||[]).map(p=>xy(p,o));if(pts.length<2)return;
 const kind=w.tags?.highway||"residential",[width,color]=ROAD[kind]||ROAD.residential;
 const foot=["footway","path","pedestrian"].includes(kind);
 if(!foot)ribbon(scene,pts,width+3.2,.22,"#c9c4b8",terrain);
 ribbon(scene,pts,width+(foot?0:1.2),.27,foot?"#c9c2b3":"#b8b2a5",terrain);
 ribbon(scene,pts,width,.32,foot?"#c9c2b3":color,terrain);
 if(!foot&&width>=6){
  const center=pts.map(p=>new THREE.Vector3(p[0],terrain.heightAt(p[0],p[1])+.36,p[1]));
  const line=new THREE.Line(new THREE.BufferGeometry().setFromPoints(center),new THREE.LineDashedMaterial({color:"#eee5cc",dashSize:3.5,gapSize:4,transparent:true,opacity:.8}));
  line.computeLineDistances();scene.add(line);
 }
 if(!foot)paths.push(pts);
}
function pointInPolygon(p,poly){
 let inside=false;
 for(let i=0,j=poly.length-1;i<poly.length;j=i++){
  const a=poly[i],b=poly[j];
  if(((a[1]>p[1])!==(b[1]>p[1]))&&(p[0]<(b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1])+a[0]))inside=!inside;
 }
 return inside;
}
function distanceToSegment(p,a,b){
 const dx=b[0]-a[0],dz=b[1]-a[1],den=dx*dx+dz*dz||1;
 const t=clamp(((p[0]-a[0])*dx+(p[1]-a[1])*dz)/den,0,1);
 return Math.hypot(p[0]-(a[0]+dx*t),p[1]-(a[1]+dz*t));
}
function clearOfBuildings(p,obstacles,clearance=1.8){
 for(const poly of obstacles){
  if(pointInPolygon(p,poly))return false;
  for(let i=0;i<poly.length;i++)if(distanceToSegment(p,poly[i],poly[(i+1)%poly.length])<clearance)return false;
 }
 return true;
}
function findSpawn(paths,obstacles){
 const candidates=[],directions=[[1,0],[-1,0],[0,1],[0,-1],[.707,.707],[-.707,.707],[.707,-.707],[-.707,-.707]];
 for(const path of paths)for(let i=1;i<path.length;i++){
  const a=path[i-1],b=path[i],len=Math.hypot(b[0]-a[0],b[1]-a[1]);if(len<.1)continue;
  const steps=Math.max(1,Math.ceil(len/3));
  for(let j=0;j<=steps;j++){
   const t=j/steps,p=[a[0]+(b[0]-a[0])*t,a[1]+(b[1]-a[1])*t];
   if(!clearOfBuildings(p,obstacles))continue;
   const exits=directions.filter(d=>clearOfBuildings([p[0]+d[0]*4,p[1]+d[1]*4],obstacles)).length;
   if(exits)candidates.push({p,exits,distance:Math.hypot(p[0],p[1])});
  }
 }
 candidates.sort((a,b)=>b.exits-a.exits||a.distance-b.distance);
 return candidates[0]?.p||[0,0];
}
function addBuilding(scene,w,o,i,obstacles,terrain){
 let pts=(w.geometry||[]).map(p=>xy(p,o));
 if(pts.length>1&&Math.hypot(pts[0][0]-pts[pts.length-1][0],pts[0][1]-pts[pts.length-1][1])<.2)pts=pts.slice(0,-1);
 if(pts.length<4||pts.length>60)return;
 const area=pts.reduce((s,p,j)=>{const q=pts[(j+1)%pts.length];return s+p[0]*q[1]-q[0]*p[1];},0)/2;
 if(!Number.isFinite(area)||Math.abs(area)<12||Math.abs(area)>30000)return;
 obstacles.push(pts);
 const tags=w.tags||{},kind=String(tags.building||"yes").toLowerCase(),levels=Number(tags["building:levels"]),tagHeight=parseFloat(tags.height);
 const category=/apartments|residential|dormitory|terrace/.test(kind)?"apartments":/industrial|warehouse|factory|hangar/.test(kind)?"industrial":/school|hospital|public|church|civic|government|university/.test(kind)?"civic":/commercial|retail|office|hotel|supermarket/.test(kind)?"commercial":"house";
 const fallbackLevels=category==="house"?1+(i%2):category==="apartments"?4+(i%7):category==="industrial"?1+(i%2):category==="civic"?2+(i%4):2+(i%5);
 const height=clamp(Number.isFinite(tagHeight)&&tagHeight>3?tagHeight:(Number.isFinite(levels)&&levels>0?clamp(levels,1,30)*3.05:fallbackLevels*3.05),category==="house"?3.5:4,90);
 const shape=new THREE.Shape();pts.forEach((p,j)=>j?shape.lineTo(p[0],-p[1]):shape.moveTo(p[0],-p[1]));shape.closePath();
 const wallGeo=new THREE.ExtrudeGeometry(shape,{depth:height,bevelEnabled:false,curveSegments:1});
 wallGeo.rotateX(-Math.PI/2);wallGeo.computeVertexNormals();
 const center=pts.reduce((a,p)=>[a[0]+p[0]/pts.length,a[1]+p[1]/pts.length],[0,0]);
 const baseY=terrain.heightAt(center[0],center[1]);const wall=new THREE.Mesh(wallGeo,buildingMaterial(i,tags));wall.position.y=baseY+.025;scene.add(wall);
 const roofColor=tags["roof:colour"]||tags["building:colour"]||["#77766e","#8b8175","#696e6b","#9a9284","#9b6654"][(i*3)%5];
 const roofGeo=new THREE.ShapeGeometry(shape);roofGeo.rotateX(-Math.PI/2);
 const roof=new THREE.Mesh(roofGeo,new THREE.MeshStandardMaterial({color:roofColor,roughness:.96,side:THREE.DoubleSide}));
 roof.position.y=baseY+height+.035;scene.add(roof);
 const bounds=pts.reduce((b,p)=>({minX:Math.min(b.minX,p[0]),maxX:Math.max(b.maxX,p[0]),minZ:Math.min(b.minZ,p[1]),maxZ:Math.max(b.maxZ,p[1])}),{minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity});
 const bw=bounds.maxX-bounds.minX,bz=bounds.maxZ-bounds.minZ;
 let front=null;for(let e=0;e<pts.length;e++){const a=pts[e],b=pts[(e+1)%pts.length],len=Math.hypot(b[0]-a[0],b[1]-a[1]);if(!front||len>front.len)front={a,b,len};}
 if(front&&front.len>3.5){const dx=front.b[0]-front.a[0],dz=front.b[1]-front.a[1],nx=-dz/front.len,nz=dx/front.len,mx=(front.a[0]+front.b[0])/2,mz=(front.a[1]+front.b[1])/2,angle=Math.atan2(nx,nz),doorMat=new THREE.MeshStandardMaterial({color:category==="commercial"?"#52676a":"#59483a",roughness:.55}),door=new THREE.Mesh(new THREE.BoxGeometry(1.05,2.25,.12),doorMat),frameDoor=new THREE.Mesh(new THREE.BoxGeometry(1.28,2.42,.09),new THREE.MeshStandardMaterial({color:"#d0c7b6",roughness:.9}));door.position.set(mx-nx*.12,baseY+1.15,mz-nz*.12);frameDoor.position.set(mx-nx*.07,baseY+1.21,mz-nz*.07);door.rotation.y=angle;frameDoor.rotation.y=angle;scene.add(frameDoor,door);}
 if(category==="house"&&height<9&&Math.min(bw,bz)>5){
  const ridge=new THREE.Mesh(new THREE.ConeGeometry(1,1,4),new THREE.MeshStandardMaterial({color:tags["roof:colour"]||["#76594a","#8a6250","#686b61","#9b765d"][i%4],roughness:.92}));
  ridge.rotation.y=Math.PI/4;ridge.scale.set(bw*.56,Math.max(2.2,Math.min(bw,bz)*.34),bz*.56);ridge.position.set((bounds.minX+bounds.maxX)/2,baseY+height+ridge.scale.y*.38,(bounds.minZ+bounds.maxZ)/2);scene.add(ridge);
  if(i%3===0){const chimney=new THREE.Mesh(new THREE.BoxGeometry(.65,1.8,.65),new THREE.MeshStandardMaterial({color:"#986b58",roughness:1}));chimney.position.set(bounds.maxX-bw*.22,baseY+height+.8,bounds.minZ+bz*.24);scene.add(chimney);}
 }else if(category==="industrial"){
  const count=Math.max(1,Math.min(4,Math.floor(bw/12)));
  for(let k=0;k<count;k++){const unit=new THREE.Mesh(new THREE.BoxGeometry(2.8,.9,2.2),new THREE.MeshStandardMaterial({color:"#777f7b",roughness:.85}));unit.position.set(bounds.minX+bw*(k+1)/(count+1),baseY+height+.48,bounds.minZ+bz*.5);scene.add(unit);}
 }else if(category==="commercial"||category==="civic"){
  const unit=new THREE.Mesh(new THREE.BoxGeometry(Math.min(5,bw*.24),1.2,Math.min(4,bz*.22)),new THREE.MeshStandardMaterial({color:"#737c7b",roughness:.82}));unit.position.set(bounds.minX+bw*.68,baseY+height+.62,bounds.minZ+bz*.62);scene.add(unit);
 }
 const glassColors=["#344f59","#536b70","#728286","#425c66","#899797"];
 const glass=new THREE.MeshStandardMaterial({color:glassColors[(i*7)%glassColors.length],roughness:.24,metalness:.18,side:THREE.DoubleSide});
 const frame=new THREE.MeshStandardMaterial({color:String(tags["building:material"]||"").includes("brick")?"#8d8174":"#d0c9bd",roughness:.8});
 const floors=Math.max(1,Math.min(24,Math.floor((height-.5)/3.05)));
 const windowGeo=new THREE.PlaneGeometry(1,1),sillGeo=new THREE.BoxGeometry(1,.075,.075);
 let windowCount=0;
 const placements=[];
 for(let edge=0;edge<pts.length;edge++){
  const p=pts[edge],q=pts[(edge+1)%pts.length],dx=q[0]-p[0],dz=q[1]-p[1],len=Math.hypot(dx,dz);
  if(len<5)continue;
  let nx=-dz/len,nz=dx/len;const mx=(p[0]+q[0])/2,mz=(p[1]+q[1])/2;
  if(nx*(center[0]-mx)+nz*(center[1]-mz)>0){nx=-nx;nz=-nz;}
  const angle=Math.atan2(nx,nz),count=Math.min(9,Math.max(1,Math.floor(len/4.8)));
  for(let floor=0;floor<floors;floor++){
   const y=baseY+.75+floor*3.05,windowH=floor===0?1.65:1.3;
   for(let win=0;win<count;win++){
    const t=(win+.5)/count,x=p[0]+dx*t+nx*.055,z=p[1]+dz*t+nz*.055;
    const ww=Math.min(1.65,len/count*.52);
    placements.push({x,y:y+(floor===0?.15:.25),z,angle,w:ww,h:windowH});
    windowCount++;
   }
  }
 }
 if(windowCount){
  const windows=new THREE.InstancedMesh(windowGeo,glass,windowCount),sills=new THREE.InstancedMesh(sillGeo,frame,windowCount),dummy=new THREE.Object3D();
  placements.forEach((v,n)=>{
   dummy.position.set(v.x,v.y,v.z);dummy.rotation.set(0,v.angle,0);dummy.scale.set(v.w,v.h,1);dummy.updateMatrix();windows.setMatrixAt(n,dummy.matrix);
   dummy.position.set(v.x,v.y-v.h/2-.04,v.z);dummy.scale.set(v.w+.12,1,1);dummy.updateMatrix();sills.setMatrixAt(n,dummy.matrix);
  });
  windows.instanceMatrix.needsUpdate=true;sills.instanceMatrix.needsUpdate=true;scene.add(windows,sills);
  if(category==="apartments"||category==="commercial"){
   const balconyMat=new THREE.MeshStandardMaterial({color:"#777e7b",roughness:.72,metalness:.18}),balconyGeo=new THREE.BoxGeometry(1,.12,.62),railGeo=new THREE.BoxGeometry(1,.48,.055);
   const selected=placements.filter((v,n)=>n%3===0&&v.y<baseY+height-2),balconies=new THREE.InstancedMesh(balconyGeo,balconyMat,selected.length),rails=new THREE.InstancedMesh(railGeo,frame,selected.length);
   selected.forEach((v,n)=>{dummy.position.set(v.x+Math.sin(v.angle)*.42,v.y-v.h*.15,v.z+Math.cos(v.angle)*.42);dummy.rotation.set(0,v.angle,0);dummy.scale.set(v.w*.92,1,1);dummy.updateMatrix();balconies.setMatrixAt(n,dummy.matrix);dummy.position.set(v.x+Math.sin(v.angle)*.72,v.y+.15,v.z+Math.cos(v.angle)*.72);dummy.scale.set(v.w*.92,1,1);dummy.updateMatrix();rails.setMatrixAt(n,dummy.matrix);});
   if(selected.length){balconies.instanceMatrix.needsUpdate=true;rails.instanceMatrix.needsUpdate=true;scene.add(balconies,rails);}
  }
 }
}


function addLandcover(scene,w,o,terrain,index){
 const tags=w.tags||{},kind=tags.leisure||tags.landuse||tags.natural||"";
 const colors={park:"#718b5e",garden:"#789264",grass:"#81936a",meadow:"#91a477",forest:"#496c4c",wood:"#4d704f",scrub:"#71835b",village_green:"#7d9569",pitch:"#668b69",playground:"#b1a17c",recreation_ground:"#82966b",farmland:"#9a9a6d",orchard:"#82935d"};
 const color=colors[kind];if(!color)return;
 let pts=(w.geometry||[]).map(p=>xy(p,o));
 if(pts.length>1&&Math.hypot(pts[0][0]-pts[pts.length-1][0],pts[0][1]-pts[pts.length-1][1])<.2)pts=pts.slice(0,-1);
 if(pts.length<4||pts.length>100)return;
 const area=Math.abs(pts.reduce((sum,p,i)=>{const q=pts[(i+1)%pts.length];return sum+p[0]*q[1]-q[0]*p[1];},0)/2);
 if(area<30||area>180000)return;
 const shape=new THREE.Shape();pts.forEach((p,i)=>i?shape.lineTo(p[0],-p[1]):shape.moveTo(p[0],-p[1]));shape.closePath();
 const center=pts.reduce((a,p)=>[a[0]+p[0]/pts.length,a[1]+p[1]/pts.length],[0,0]);
 const mesh=new THREE.Mesh(new THREE.ShapeGeometry(shape),new THREE.MeshStandardMaterial({color,roughness:1,side:THREE.DoubleSide}));
 mesh.rotation.x=-Math.PI/2;mesh.position.y=terrain.heightAt(center[0],center[1])+.045;scene.add(mesh);
 if(["forest","wood","orchard","park","garden","village_green"].includes(kind)){
  const bounds=pts.reduce((b,p)=>({minX:Math.min(b.minX,p[0]),maxX:Math.max(b.maxX,p[0]),minZ:Math.min(b.minZ,p[1]),maxZ:Math.max(b.maxZ,p[1])}),{minX:Infinity,maxX:-Infinity,minZ:Infinity,maxZ:-Infinity});
  const count=Math.min(110,Math.max(5,Math.floor(area/(kind==="forest"||kind==="wood"?85:180))));
  const trunkMat=new THREE.MeshStandardMaterial({color:"#65513c",roughness:1});
  const leafMats=["#496d4e","#5d7954","#72845b"].map(c=>new THREE.MeshStandardMaterial({color:c,roughness:1}));
  const positions=[];
  for(let n=0;n<count*4&&positions.length<count;n++){
   const seed=(index+1)*7919+n*104729,rx=((Math.sin(seed*12.9898)*43758.5453)%1+1)%1,rz=((Math.sin(seed*78.233)*19341.123)%1+1)%1;
   const p=[bounds.minX+rx*(bounds.maxX-bounds.minX),bounds.minZ+rz*(bounds.maxZ-bounds.minZ)];
   if(pointInPolygon(p,pts)&&!positions.some(q=>Math.hypot(q[0]-p[0],q[1]-p[1])<4.2))positions.push(p);
  }
  const trunks=new THREE.InstancedMesh(new THREE.CylinderGeometry(.12,.18,2.2,7),trunkMat,positions.length),counts=leafMats.map((_,i)=>positions.filter((p,n)=>n%3===i).length),crowns=leafMats.map((m,i)=>new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1.12,1),m,counts[i])),counters=[0,0,0],dummy=new THREE.Object3D();
  positions.forEach((p,n)=>{const y=terrain.heightAt(p[0],p[1]),scale=.78+(n%4)*.09;dummy.position.set(p[0],y+1.1*scale,p[1]);dummy.scale.setScalar(scale);dummy.updateMatrix();trunks.setMatrixAt(n,dummy.matrix);dummy.position.y=y+2.65*scale;dummy.updateMatrix();const ci=n%3;crowns[ci].setMatrixAt(counters[ci]++,dummy.matrix);});
  trunks.instanceMatrix.needsUpdate=true;scene.add(trunks);crowns.forEach(m=>{m.instanceMatrix.needsUpdate=true;if(m.count)scene.add(m);});
 }
 if(["park","garden","playground","recreation_ground"].includes(kind)){
  const benchMat=new THREE.MeshStandardMaterial({color:"#80654b",roughness:.9}),metal=new THREE.MeshStandardMaterial({color:"#4e5955",roughness:.7});
  for(let n=0;n<Math.min(4,Math.max(1,Math.floor(area/900)));n++){
   const p=pts[Math.floor((n+.5)*pts.length/Math.min(4,Math.max(1,Math.floor(area/900))))],y=terrain.heightAt(p[0],p[1]);
   const bench=new THREE.Group(),seat=new THREE.Mesh(new THREE.BoxGeometry(1.7,.12,.48),benchMat),back=new THREE.Mesh(new THREE.BoxGeometry(1.7,.55,.1),benchMat),leg1=new THREE.Mesh(new THREE.BoxGeometry(.1,.48,.1),metal),leg2=leg1.clone();
   seat.position.y=.52;back.position.set(0,.82,-.19);leg1.position.set(-.62,.25,0);leg2.position.set(.62,.25,0);bench.add(seat,back,leg1,leg2);bench.position.set(p[0],y,p[1]);bench.rotation.y=n*1.17;scene.add(bench);
  }
 }
}

function addStreetFurniture(scene,paths,obstacles,terrain){
 const treeGeo=new THREE.CylinderGeometry(.13,.19,2.4,7),crownGeo=new THREE.IcosahedronGeometry(1.15,1);
 const trunkMat=new THREE.MeshStandardMaterial({color:"#66503c",roughness:1});
 const crowns=["#527451","#657f58","#78865d","#496d58"].map(color=>new THREE.MeshStandardMaterial({color,roughness:1}));
 const treePositions=[],lampPositions=[];
 paths.forEach((path,index)=>{
  if(path.length<2)return;
  const width=5;
  let travelled=0,next=22+(index%4)*4;
  for(let j=1;j<path.length;j++){
   const a=path[j-1],b=path[j],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
   if(len<.1)continue;
   while(travelled+len>=next){
    const t=(next-travelled)/len,mx=a[0]+dx*t,mz=a[1]+dz*t,nx=-dz/len,nz=dx/len;
    for(const side of [-1,1]){
     const x=mx+nx*side*(width/2+3.8),z=mz+nz*side*(width/2+3.8);
     if(obstacles.some(poly=>pointInPolygon([x,z],poly)))continue;
     if(treePositions.some(p=>Math.hypot(p.x-x,p.z-z)<13))continue;
     treePositions.push({x,z,scale:.8+((treePositions.length*17)%5)*.09,color:treePositions.length%crowns.length});
     if(treePositions.length>=90)break;
    }
    if(treePositions.length>=90)break;
    if(treePositions.length%3===0)lampPositions.push({x:mx+nx*(width/2+2.4),z:mz+nz*(width/2+2.4),angle:Math.atan2(nx,nz)});
    next+=24;
   }
   travelled+=len;
   if(treePositions.length>=90)break;
  }
 });
 if(treePositions.length){
  const trunks=new THREE.InstancedMesh(treeGeo,trunkMat,treePositions.length),leaves=crowns.map(mat=>new THREE.InstancedMesh(crownGeo,mat,treePositions.filter(p=>p.color===crowns.indexOf(mat)).length));
  const counters=crowns.map(()=>0),dummy=new THREE.Object3D();
  treePositions.forEach(p=>{
   dummy.position.set(p.x,terrain.heightAt(p.x,p.z)+1.2*p.scale,p.z);dummy.scale.setScalar(p.scale);dummy.updateMatrix();trunks.setMatrixAt(counters.reduce((a,b)=>a+b,0),dummy.matrix);
   const ci=p.color,idx=counters[ci]++;dummy.position.set(p.x,terrain.heightAt(p.x,p.z)+2.9*p.scale,p.z);dummy.updateMatrix();leaves[ci].setMatrixAt(idx,dummy.matrix);
  });
  trunks.instanceMatrix.needsUpdate=true;scene.add(trunks);
  leaves.forEach(mesh=>{mesh.instanceMatrix.needsUpdate=true;if(mesh.count)scene.add(mesh);});
 }
 const poleGeo=new THREE.CylinderGeometry(.055,.085,4.6,6),armGeo=new THREE.BoxGeometry(.75,.07,.07),lampGeo=new THREE.BoxGeometry(.32,.13,.24);
 const metal=new THREE.MeshStandardMaterial({color:"#48504b",roughness:.75}),lampMat=new THREE.MeshStandardMaterial({color:"#f4dca7",emissive:"#d5ad69",emissiveIntensity:.18});
 const poles=new THREE.InstancedMesh(poleGeo,metal,Math.min(45,lampPositions.length)),arms=new THREE.InstancedMesh(armGeo,metal,Math.min(45,lampPositions.length)),lamps=new THREE.InstancedMesh(lampGeo,lampMat,Math.min(45,lampPositions.length)),dummy=new THREE.Object3D();
 lampPositions.slice(0,45).forEach((p,i)=>{
  dummy.position.set(p.x,terrain.heightAt(p.x,p.z)+2.3,p.z);dummy.updateMatrix();poles.setMatrixAt(i,dummy.matrix);
  dummy.position.set(p.x+.32,terrain.heightAt(p.x,p.z)+4.48,p.z);dummy.rotation.y=p.angle;dummy.updateMatrix();arms.setMatrixAt(i,dummy.matrix);
  dummy.position.set(p.x+.62,terrain.heightAt(p.x,p.z)+4.42,p.z);dummy.updateMatrix();lamps.setMatrixAt(i,dummy.matrix);
 });
 if(lampPositions.length){poles.instanceMatrix.needsUpdate=true;arms.instanceMatrix.needsUpdate=true;lamps.instanceMatrix.needsUpdate=true;scene.add(poles,arms,lamps);}
}
function createTraffic(scene,paths,terrain){
 const traffic=[],bodyMats=["#d7d5ca","#426c80","#b65e45","#c2a34f","#4c5554","#e4e1d6"].map(color=>new THREE.MeshStandardMaterial({color,roughness:.48,metalness:.08}));
 const glass=new THREE.MeshStandardMaterial({color:"#58717a",roughness:.24,metalness:.12}),rubber=new THREE.MeshStandardMaterial({color:"#202322",roughness:.95}),light=new THREE.MeshStandardMaterial({color:"#f5e8c5",emissive:"#d8bd7c",emissiveIntensity:.3});
 const bodyGeo=new THREE.BoxGeometry(1.85,.62,3.65),cabinGeo=new THREE.BoxGeometry(1.48,.72,1.85),wheelGeo=new THREE.CylinderGeometry(.32,.32,.2,12);
 const candidates=paths.filter(p=>p.length>1&&p.reduce((n,v,i)=>i?n+Math.hypot(v[0]-p[i-1][0],v[1]-p[i-1][1]):n,0)>55);
 if(!candidates.length)return traffic;
 for(let i=0;i<Math.min(6,candidates.length);i++){
  const path=candidates[(i*3)%candidates.length],group=new THREE.Group(),body=new THREE.Mesh(bodyGeo,bodyMats[i%bodyMats.length]),cabin=new THREE.Mesh(cabinGeo,glass);
  body.position.y=.72;cabin.position.set(0,1.34,-.18);group.add(body,cabin);
  for(const side of [-1,1])for(const end of [-1,1]){
   const wheel=new THREE.Mesh(wheelGeo,rubber);wheel.rotation.z=Math.PI/2;wheel.position.set(side*.91,.35,end*1.18);group.add(wheel);
  }
  const lamps=new THREE.Mesh(new THREE.BoxGeometry(1.5,.13,.07),light);lamps.position.set(0,.83,1.84);group.add(lamps);
  scene.add(group);
  const lengths=[],total=path.reduce((sum,p,j)=>{if(!j){lengths.push(0);return sum;}const d=Math.hypot(p[0]-path[j-1][0],p[1]-path[j-1][1]);lengths.push(d);return sum+d;},0);
  traffic.push({group,path,lengths,total,terrain,distance:(i/Math.max(1,Math.min(6,candidates.length)))*total,speed:5.5+(i%3)*1.4});
 }
 return traffic;
}
function updateTraffic(traffic,dt){
 traffic.forEach(car=>{
  car.distance=(car.distance+car.speed*dt)%car.total;
  let d=car.distance,seg=1;
  while(seg<car.lengths.length-1&&d>car.lengths[seg]){d-=car.lengths[seg];seg++;}
  const a=car.path[seg-1],b=car.path[seg],len=car.lengths[seg]||1,t=clamp(d/len,0,1);
  const x=a[0]+(b[0]-a[0])*t,z=a[1]+(b[1]-a[1])*t;car.group.position.set(x,car.terrain.heightAt(x,z),z);
  car.group.rotation.y=Math.atan2(b[0]-a[0],b[1]-a[1]);
 });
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
function addCyclist(scene){
 const root=new THREE.Group();
 const frameMat=new THREE.MeshStandardMaterial({color:"#e8e9e3",metalness:.62,roughness:.32});
 const dark=new THREE.MeshStandardMaterial({color:"#202629",roughness:.82});
 const rubber=new THREE.MeshStandardMaterial({color:"#171a1b",roughness:.96});
 const metal=new THREE.MeshStandardMaterial({color:"#aab2b2",metalness:.8,roughness:.24});
 const cloth=new THREE.MeshStandardMaterial({color:"#b7a184",roughness:.94});
 const shirt=new THREE.MeshStandardMaterial({color:"#596b69",roughness:.88});
 const skin=new THREE.MeshStandardMaterial({color:"#c99575",roughness:.9});
 const wheelGeo=new THREE.TorusGeometry(.43,.045,8,28);
 const wheels=[];
 for(const z of [.72,-.72]){
  const wheel=new THREE.Group();wheel.position.set(0,.48,z);
  const tire=new THREE.Mesh(wheelGeo,rubber);wheel.add(tire);
  const rim=new THREE.Mesh(new THREE.TorusGeometry(.36,.018,6,28),metal);wheel.add(rim);
  const hub=new THREE.Mesh(new THREE.CylinderGeometry(.055,.055,.11,12),metal);hub.rotation.x=Math.PI/2;wheel.add(hub);
  for(let i=0;i<12;i++){const a=i*Math.PI/6,line=new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0,0,0),new THREE.Vector3(Math.cos(a)*.35,Math.sin(a)*.35,0)]);wheel.add(new THREE.Line(line,new THREE.LineBasicMaterial({color:"#9ba3a2"})));}
  root.add(wheel);wheels.push(wheel);
 }
 const rod=(a,b,r=.035,mat=frameMat)=>{const va=new THREE.Vector3(...a),vb=new THREE.Vector3(...b),d=vb.clone().sub(va),m=new THREE.Mesh(new THREE.CylinderGeometry(r,r,d.length(),8),mat);m.position.copy(va.add(vb).multiplyScalar(.5));m.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0),d.normalize());root.add(m);return m;};
 const rear=[0,.48,.72],front=[0,.48,-.72],crank=[0,.38,0],seat=[0,.98,.39],head=[0,.96,-.48];
 rod(rear,seat);rod(seat,crank);rod(crank,rear);rod(seat,head);rod(head,front);rod(crank,front);
 rod([0,.42,.02],[0,.26,.02],.045,metal);
 const seatMesh=new THREE.Mesh(new THREE.BoxGeometry(.34,.075,.17),dark);seatMesh.position.set(0,1,.4);root.add(seatMesh);
 rod(head,[0,1.14,-.52],.045,metal);
 const handle=new THREE.Mesh(new THREE.CylinderGeometry(.035,.035,.58,8),dark);handle.rotation.z=Math.PI/2;handle.position.set(0,1.12,-.52);root.add(handle);
 const basket=new THREE.Mesh(new THREE.BoxGeometry(.48,.25,.36),new THREE.MeshStandardMaterial({color:"#a8aaa2",metalness:.42,roughness:.55,wireframe:true}));basket.position.set(0,1.0,-.91);root.add(basket);
 const body=new THREE.Mesh(new THREE.CapsuleGeometry(.22,.46,5,10),shirt);body.position.set(0,1.42,.28);body.rotation.x=-.32;root.add(body);
 const neck=new THREE.Mesh(new THREE.CylinderGeometry(.065,.07,.14,8),skin);neck.position.set(0,1.69,.15);root.add(neck);
 const headMesh=new THREE.Mesh(new THREE.SphereGeometry(.16,14,12),skin);headMesh.position.set(0,1.83,.1);root.add(headMesh);
 const hair=new THREE.Mesh(new THREE.SphereGeometry(.164,14,10,0,Math.PI*2,0,Math.PI*.55),dark);hair.position.set(0,1.87,.11);root.add(hair);
 const arms=[],legs=[];
 for(const side of [-1,1]){
  const arm=rod([side*.18,1.53,.12],[side*.29,1.1,-.5],.065,shirt);arms.push(arm);
  const hand=new THREE.Mesh(new THREE.SphereGeometry(.075,8,8),skin);hand.position.set(side*.29,1.1,-.5);root.add(hand);
  const thigh=rod([side*.12,.91,.34],[side*.16,.62,.03],.09,cloth);
  const shin=rod([side*.16,.62,.03],[side*.16,.38,-.1],.07,cloth);legs.push(thigh,shin);
  const shoe=new THREE.Mesh(new THREE.BoxGeometry(.16,.1,.28),dark);shoe.position.set(side*.16,.32,-.1);root.add(shoe);
 }
 root.userData={wheels,arms,legs};
 scene.add(root);return root;
}
async function loadTerrain(scene,origin,latSpan,lonSpan,signal){
 const rows=13,cols=13,latitudes=[],longitudes=[];
 for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){latitudes.push(origin[1]+latSpan-r/(rows-1)*latSpan*2);longitudes.push(origin[0]-lonSpan+c/(cols-1)*lonSpan*2);}
 const params=new URLSearchParams({latitude:latitudes.join(","),longitude:longitudes.join(",")});
 const response=await fetch(ELEVATION_API+"?"+params.toString(),{signal});if(!response.ok)throw Error("Elevation request failed");
 const values=(await response.json()).elevation;if(!Array.isArray(values)||values.length!==169||values.some(v=>!Number.isFinite(v)))throw Error("Invalid elevation grid");
 const minX=-lonSpan*111320*Math.cos(origin[1]*Math.PI/180),maxX=-minX,minZ=-latSpan*111320,maxZ=-minZ,base=values[40],scale=.82;
 const terrain={heightForElevation:e=>(e-base)*scale,heightAt(x,z){
  const u=clamp((x-minX)/(maxX-minX)*12,0,12),v=clamp((z-minZ)/(maxZ-minZ)*12,0,12),x0=Math.floor(u),z0=Math.floor(v),x1=Math.min(12,x0+1),z1=Math.min(12,z0+1),tx=u-x0,tz=v-z0;
  const a=values[z0*13+x0]*(1-tx)+values[z0*13+x1]*tx,b=values[z1*13+x0]*(1-tx)+values[z1*13+x1]*tx;return (a*(1-tz)+b*tz-base)*scale;
 }};
 const n=56,positions=[],indices=[],colors=[];
 for(let r=0;r<=n;r++)for(let c=0;c<=n;c++){const x=minX+(maxX-minX)*c/n,z=minZ+(maxZ-minZ)*r/n,y=terrain.heightAt(x,z),shade=clamp(.68+y/260,.45,.9);positions.push(x,y,z);colors.push(.38*shade,.48*shade,.29*shade);if(r<n&&c<n){const a=r*(n+1)+c,b=a+1,d=(r+1)*(n+1)+c,e=d+1;indices.push(a,d,b,b,d,e);}}
 const geo=new THREE.BufferGeometry();geo.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));geo.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));geo.setIndex(indices);geo.computeVertexNormals();
 const canvas=document.createElement("canvas");canvas.width=canvas.height=256;const ctx=canvas.getContext("2d");ctx.fillStyle="#77836a";ctx.fillRect(0,0,256,256);let seed=9381;for(let k=0;k<5200;k++){seed=(seed*1664525+1013904223)>>>0;const x=seed%256;seed=(seed*1664525+1013904223)>>>0;const y=seed%256;ctx.globalAlpha=.04+(seed%20)/180;ctx.fillStyle=seed%3?"#d0c6a0":"#384b36";ctx.fillRect(x,y,1+(seed%3),1+(seed%3));}ctx.globalAlpha=1;const groundTexture=new THREE.CanvasTexture(canvas);groundTexture.wrapS=groundTexture.wrapT=THREE.RepeatWrapping;groundTexture.repeat.set(24,24);groundTexture.colorSpace=THREE.SRGBColorSpace;
 scene.add(new THREE.Mesh(geo,new THREE.MeshStandardMaterial({map:groundTexture,vertexColors:true,roughness:1,side:THREE.DoubleSide})));
 const floor=new THREE.Mesh(new THREE.PlaneGeometry(1500,1500),new THREE.MeshStandardMaterial({color:"#aeb19b",roughness:1}));floor.rotation.x=-Math.PI/2;floor.position.y=Math.min(...values.map(terrain.heightForElevation))-5;scene.add(floor);return terrain;
}
function addWater(scene,w,o,terrain){
 const pts=(w.geometry||[]).map(p=>xy(p,o));if(pts.length<2)return;const tags=w.tags||{},closed=pts.length>3&&Math.hypot(pts[0][0]-pts[pts.length-1][0],pts[0][1]-pts[pts.length-1][1])<2;
 const mat=new THREE.MeshStandardMaterial({color:"#438da5",roughness:.22,metalness:.12,transparent:true,opacity:.94,side:THREE.DoubleSide});
 if(closed&&(tags.natural==="water"||tags.water||tags.landuse==="reservoir"||tags.waterway==="riverbank")){
  const ring=pts.slice(0,-1);if(ring.length<3)return;const shape=new THREE.Shape();ring.forEach((p,i)=>i?shape.lineTo(p[0],-p[1]):shape.moveTo(p[0],-p[1]));shape.closePath();
  const geo=new THREE.ShapeGeometry(shape);geo.rotateX(-Math.PI/2);const level=ring.reduce((sum,p)=>sum+terrain.heightAt(p[0],p[1]),0)/ring.length;const mesh=new THREE.Mesh(geo,mat);mesh.position.y=level+.18;scene.add(mesh);return;
 }
 if(["river","stream","canal"].includes(tags.waterway)){const width=tags.waterway==="stream"?3.5:tags.waterway==="canal"?8:13;const level=pts.reduce((sum,p)=>sum+terrain.heightAt(p[0],p[1]),0)/pts.length;ribbon(scene,pts,width,level+.2,"#438da5");}
}
function addCoastline(scene,w,o,terrain,latSpan,lonSpan){
 const all=(w.geometry||[]).map(p=>xy(p,o));if(all.length<2)return;
 const maxX=lonSpan*111320*Math.cos(o[1]*Math.PI/180),maxZ=latSpan*111320,inside=p=>Math.abs(p[0])<maxX+180&&Math.abs(p[1])<maxZ+180;
 const first=all.findIndex(inside);if(first<0)return;let last=first;while(last+1<all.length&&inside(all[last+1]))last++;
 const coast=all.slice(Math.max(0,first-1),Math.min(all.length,last+2));if(coast.length<2)return;
 const offset=coast.map((p,i)=>{const a=coast[Math.max(0,i-1)],b=coast[Math.min(coast.length-1,i+1)],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1;return [p[0]-dz/len*1800,p[1]+dx/len*1800];});
 const shape=new THREE.Shape();coast.forEach((p,i)=>i?shape.lineTo(p[0],-p[1]):shape.moveTo(p[0],-p[1]));offset.slice().reverse().forEach(p=>shape.lineTo(p[0],-p[1]));shape.closePath();
 const geo=new THREE.ShapeGeometry(shape);geo.rotateX(-Math.PI/2);const sea=new THREE.Mesh(geo,new THREE.MeshStandardMaterial({color:"#397f9b",roughness:.25,metalness:.12,side:THREE.DoubleSide}));sea.position.y=terrain.heightForElevation(0)+.12;scene.add(sea);
}
export default function RealCityView({location,onStatus}){
 const host=useRef(null),move=useRef({x:0,y:0}),joystick=useRef(null);
 useEffect(()=>{
  const el=host.current;if(!el)return;
  let renderer,scene,camera,player,raf,observer,disposed=false,last=0,yaw=0,pitch=.12,drag=false,px=0,py=0,worldTime=9.2;
  const abort=new AbortController(),origin=[location.lon,location.lat],paths=[],npcs=[],obstacles=[];let traffic=[],terrainData={heightAt:()=>0};
  const stopZoom=e=>{if(e.cancelable)e.preventDefault();};
  const stopPinch=e=>{if(e.cancelable)e.preventDefault();};
  document.addEventListener("touchmove",stopZoom,{passive:false});
  document.addEventListener("gesturestart",stopPinch,{passive:false});
  document.addEventListener("gesturechange",stopPinch,{passive:false});
  try{
   scene=new THREE.Scene();scene.background=new THREE.Color("#a9c4d2");scene.fog=new THREE.Fog("#a9c4d2",220,620);
   camera=new THREE.PerspectiveCamera(66,Math.max(.1,el.clientWidth/el.clientHeight),.1,1000);
   renderer=new THREE.WebGLRenderer({antialias:true,powerPreference:"high-performance"});renderer.setPixelRatio(Math.min(devicePixelRatio||1,1.5));renderer.setSize(el.clientWidth,el.clientHeight);renderer.outputColorSpace=THREE.SRGBColorSpace;renderer.toneMapping=THREE.ACESFilmicToneMapping;renderer.toneMappingExposure=1.08;renderer.shadowMap.enabled=true;renderer.shadowMap.type=THREE.PCFSoftShadowMap;el.appendChild(renderer.domElement);
   const ambient=new THREE.HemisphereLight(0xf4f8ff,0x777b65,1.45);scene.add(ambient);const sun=new THREE.DirectionalLight(0xfff0d8,3.0);sun.position.set(-80,120,60);sun.castShadow=true;sun.shadow.mapSize.set(2048,2048);sun.shadow.camera.left=-480;sun.shadow.camera.right=480;sun.shadow.camera.top=480;sun.shadow.camera.bottom=-480;sun.shadow.camera.near=1;sun.shadow.camera.far=900;sun.shadow.bias=-0.00018;sun.shadow.normalBias=.035;sun.shadow.radius=3;scene.add(sun);
   
   const status=document.createElement("div");status.className="world-loading";status.textContent=location.label+" 주변 도로와 건물 불러오는 중";el.appendChild(status);
   
   
   const lat=.0032,lon=.0038/Math.max(.25,Math.cos(origin[1]*Math.PI/180)),bbox=[origin[1]-lat,origin[0]-lon,origin[1]+lat,origin[0]+lon].join(",");
   const query=`[out:json][timeout:25];(way["building"](${bbox});way["highway"](${bbox});way["natural"="water"](${bbox});way["water"](${bbox});way["landuse"="reservoir"](${bbox});way["waterway"~"river|stream|canal|riverbank"](${bbox});way["natural"="coastline"](${bbox});way["leisure"~"park|garden|playground|pitch|recreation_ground"](${bbox});way["landuse"~"grass|meadow|forest|orchard|village_green|farmland"](${bbox});way["natural"~"wood|scrub|grassland"](${bbox}););out body geom;`;
   fetch(API,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:"data="+encodeURIComponent(query),signal:abort.signal})
    .then(r=>{if(!r.ok)throw Error("도시 데이터 서버 오류");return r.json();})
    .then(async data=>{
     if(disposed)return;const ways=data.elements||[],roads=ways.filter(w=>w.tags?.highway),buildings=ways.filter(w=>w.tags?.building);
     let terrain;
     try{terrain=await loadTerrain(scene,origin,lat,lon,abort.signal);}
     catch(error){if(error.name==="AbortError")return;console.warn("Terrain unavailable; using flat ground",error);terrain={heightAt:()=>0,heightForElevation:()=>0};const fallback=new THREE.Mesh(new THREE.PlaneGeometry(1000,1000),new THREE.MeshStandardMaterial({color:"#aeb19b",roughness:1}));fallback.rotation.x=-Math.PI/2;fallback.position.y=-.08;scene.add(fallback);}
     if(disposed)return;terrainData=terrain;
     const water=ways.filter(w=>w.tags?.natural==="water"||w.tags?.water||w.tags?.landuse==="reservoir"||["riverbank","river","stream","canal"].includes(w.tags?.waterway));
     const green=ways.filter(w=>w.tags?.leisure||["grass","meadow","forest","orchard","village_green","farmland"].includes(w.tags?.landuse)||["wood","scrub","grassland"].includes(w.tags?.natural));
     green.slice(0,100).forEach((w,i)=>addLandcover(scene,w,origin,terrain,i));
     roads.slice(0,320).forEach(w=>addRoad(scene,w,origin,paths,terrain));
     water.slice(0,80).forEach(w=>addWater(scene,w,origin,terrain));
     ways.filter(w=>w.tags?.natural==="coastline").slice(0,12).forEach(w=>addCoastline(scene,w,origin,terrain,lat,lon));
     buildings.slice(0,260).forEach((w,i)=>addBuilding(scene,w,origin,i,obstacles,terrain));
     addStreetFurniture(scene,paths,obstacles,terrain);traffic=createTraffic(scene,paths,terrain);
     player=person(scene,0,true);
     const spawn=findSpawn(paths,obstacles);player.position.set(spawn[0],terrain.heightAt(spawn[0],spawn[1])-.02,spawn[1]);
     for(let i=0;i<Math.min(28,paths.length*2);i++){
      const path=paths[(i*5)%paths.length];if(path.length<2)continue;
      const p=path[Math.floor(path.length*.4)],npc=person(scene,i+1),nx=p[0]+(i%2?2.7:-2.7);npc.position.set(nx,terrain.heightAt(nx,p[1])+.22,p[1]);npc.userData.path=path;npc.userData.idx=Math.min(path.length-1,Math.floor(path.length*.4)+1);npc.userData.terrain=terrain;npcs.push(npc);
     }
     scene.traverse(object=>{if(object.isMesh||object.isInstancedMesh){object.castShadow=true;object.receiveShadow=true;}});
     status.remove();onStatus(location.label+" · 건물 "+Math.min(buildings.length,260)+"개 · 공원 "+green.length+"곳 · 실시간 그림자 적용");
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
     worldTime=(worldTime+dt*.035)%24;const daylight=Math.max(.16,Math.sin((worldTime-6)/12*Math.PI)),night=daylight<.28,sky=night?"#17283c":daylight<.55?"#bd9c88":"#a9c4d2";scene.background.set(sky);scene.fog.color.set(sky);sun.intensity=.22+daylight*2.35;ambient.intensity=.48+daylight*1.45;sun.position.set(Math.cos(worldTime/24*Math.PI*2)*120,Math.max(18,daylight*150),Math.sin(worldTime/24*Math.PI*2)*100);const m=move.current,forward=m.y,side=m.x,mag=Math.hypot(forward,side)||1,norm=mag>1?1/mag:1,speed=(m.fast?10.5:6.2)*dt,dx=(-Math.sin(yaw)*forward+Math.cos(yaw)*side)*speed*norm,dz=(-Math.cos(yaw)*forward-Math.sin(yaw)*side)*speed*norm;
     const nextX=player.position.x+dx,nextZ=player.position.z+dz,blocked=(x,z)=>obstacles.some(poly=>pointInPolygon([x,z],poly));
     if(!blocked(nextX,nextZ)){player.position.x=nextX;player.position.z=nextZ;}else{if(!blocked(nextX,player.position.z))player.position.x=nextX;if(!blocked(player.position.x,nextZ))player.position.z=nextZ;}player.position.y=terrainData.heightAt(player.position.x,player.position.z)-.02;if(Math.abs(forward)+Math.abs(side)>.05){player.rotation.y=yaw;const sw=Math.sin(t*.013)*.12;player.userData.legs.forEach((l,i)=>l.rotation.x=sw*(i%2?1:-1));player.userData.arms.forEach((a,i)=>a.rotation.x=sw*(i%2?-1:1));}
     updateTraffic(traffic,dt);
     npcs.forEach((n,i)=>{const path=n.userData.path,idx=n.userData.idx,target=path[idx];if(!target)return;const prev=path[Math.max(0,idx-1)],next=path[Math.min(path.length-1,idx+1)],tx=next[0]-prev[0],tz=next[1]-prev[1],tl=Math.hypot(tx,tz)||1,side=n.userData.side||1,targetX=target[0]-tz/tl*side*4.1,targetZ=target[1]+tx/tl*side*4.1,vx=targetX-n.position.x,vz=targetZ-n.position.z,d=Math.hypot(vx,vz);if(d<1.6){n.userData.idx=(idx+1)%path.length;return;}n.position.x+=vx/d*.55*dt;n.position.z+=vz/d*.55*dt;n.position.y=n.userData.terrain.heightAt(n.position.x,n.position.z)+.22;n.rotation.y=Math.atan2(-vx,-vz);const sw=Math.sin(t*.004+i)*.2;n.userData.legs.forEach((l,j)=>l.rotation.x=sw*(j?1:-1));});
     const target=new THREE.Vector3(player.position.x,player.position.y+1.45,player.position.z),offset=new THREE.Vector3(Math.sin(yaw)*5.4,2.8+pitch*2,Math.cos(yaw)*5.4);camera.position.lerp(target.clone().add(offset),1-Math.exp(-8*dt));camera.lookAt(target);
    }else{camera.position.set(0,30,45);camera.lookAt(0,0,0);}
    renderer.render(scene,camera);
   };raf=requestAnimationFrame(tick);
   return ()=>{disposed=true;abort.abort();document.removeEventListener("touchmove",stopZoom);document.removeEventListener("gesturestart",stopPinch);document.removeEventListener("gesturechange",stopPinch);cancelAnimationFrame(raf);observer?.disconnect();window.removeEventListener("pointerup",up);window.removeEventListener("keydown",keydown);window.removeEventListener("keyup",keyup);renderer.domElement.removeEventListener("pointerdown",down);renderer.domElement.removeEventListener("pointermove",moveCam);scene.traverse(o=>{o.geometry?.dispose();if(o.material)(Array.isArray(o.material)?o.material:[o.material]).forEach(m=>{m.map?.dispose();m.dispose();});});renderer.dispose();if(el.contains(renderer.domElement))el.removeChild(renderer.domElement);status.remove();};
  }catch(e){onStatus("3D 화면 초기화 실패");console.error(e);}
 },[location.lat,location.lon,location.label,onStatus]);
 const setStick=e=>{const r=joystick.current.getBoundingClientRect(),cx=r.left+r.width/2,cy=r.top+r.height/2,dx=e.clientX-cx,dy=e.clientY-cy,limit=38,len=Math.hypot(dx,dy)||1;move.current.x=clamp(dx/Math.max(len,limit),-1,1);move.current.y=clamp(-dy/Math.max(len,limit),-1,1);const knob=joystick.current.querySelector(".stick-knob");if(knob)knob.style.transform=`translate(calc(-50% + ${move.current.x*34}px),calc(-50% - ${move.current.y*34}px))`;};
 const resetStick=()=>{move.current.x=0;move.current.y=0;const knob=joystick.current?.querySelector(".stick-knob");if(knob)knob.style.transform="translate(-50%,-50%)";};
 return <div className="real-city-host standalone-world" ref={host} aria-label="전 세계 3D 도시 시뮬레이션">
  <div className="world-attribution">지형: Copernicus DEM GLO-90 · Open-Meteo | 지도: © OpenStreetMap</div>
  <div className="touch-pad" ref={joystick} onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);setStick(e);}} onPointerMove={e=>{if(e.buttons)setStick(e);}} onPointerUp={resetStick} onPointerCancel={resetStick} onLostPointerCapture={resetStick}><div className="stick-ring"><div className="stick-knob"/></div></div>
  <button className="run-button" onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);move.current.fast=1;}} onPointerUp={()=>move.current.fast=0} onPointerCancel={()=>move.current.fast=0} onLostPointerCapture={()=>move.current.fast=0}>달리기</button>
 </div>;
}
