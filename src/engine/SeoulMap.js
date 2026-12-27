import * as THREE from "three";

const DATASET = "https://huggingface.co/datasets/ddangkong/dusk-sky-seoul-map/resolve/main";
const LAYER_COLORS = [
  "#303638", "#a7a49d", "#888780", "#5f7955", "#47758a", "#aaa69d",
  "#e4e1d9", "#d4b64f", "#c4ad7c", "#777a79", "#85847d", "#c9b17e",
  "#3d7775", "#e5e2d9", "#353535", "#725d47", "#e2dfd5", "#e2dfd5",
  "#e2dfd5", "#8d8b83", "#50694c", "#77766f", "#7f8958", "#a29b8e",
  "#9a5e50", "#8d8374", "#b3a17e", "#8c8981", "#89847f", "#925e51",
  "#89877f", "#b2a48f", "#88867f", "#77766f"
];
const textureCache = new Map();
const materialCache = new Map();

function reader(buffer) {
  const view = new DataView(buffer);
  let offset = 0;
  const need = bytes => {
    if (offset + bytes > view.byteLength) throw new Error("Seoul 3D tile is truncated");
  };
  return {
    get offset() { return offset; },
    i32() { need(4); const v = view.getInt32(offset, true); offset += 4; return v; },
    u16() { need(2); const v = view.getUint16(offset, true); offset += 2; return v; },
    u8() { need(1); return view.getUint8(offset++); },
    f32() { need(4); const v = view.getFloat32(offset, true); offset += 4; return v; }
  };
}

function parseChunk(buffer, ix, iz) {
  const r = reader(buffer);
  r.i32();
  const layerCount = r.i32();
  if (layerCount < 0 || layerCount > 128) throw new Error("Invalid ground layer count");
  const layers = [];
  for (let l = 0; l < layerCount; l++) {
    const material = r.u8();
    const vertexCount = r.i32(), indexCount = r.i32();
    if (vertexCount < 0 || vertexCount > 3000000 || indexCount < 0 || indexCount > 9000000) throw new Error("Invalid ground mesh size");
    const positions = new Float32Array(vertexCount * 3);
    const uvs = new Float32Array(vertexCount * 2);
    const indices = new Uint32Array(indexCount);
    for (let i = 0; i < positions.length; i++) positions[i] = r.f32();
    for (let i = 0; i < uvs.length; i++) uvs[i] = r.f32();
    for (let i = 0; i < indexCount; i++) indices[i] = Math.max(0, r.i32());
    layers.push({ material, positions, uvs, indices });
  }
  const buildingCount = r.i32();
  if (buildingCount < 0 || buildingCount > 50000) throw new Error("Invalid building count");
  const buildings = [];
  for (let i = 0; i < buildingCount; i++) {
    r.i32();
    const id = r.i32(), type = r.u8(), variant = r.u8(), landmark = r.u8(), ringCount = r.u8();
    const height = r.f32(), minHeight = r.f32(), baseY = r.f32(), bottomY = r.f32();
    const rings = [];
    for (let j = 0; j < ringCount; j++) {
      const count = r.u16();
      if (count > 20000) throw new Error("Invalid building ring");
      const ring = [];
      for (let k = 0; k < count; k++) ring.push([r.f32(), r.f32()]);
      rings.push(ring);
    }
    const roofCount = r.u16(), roofIndices = [];
    for (let j = 0; j < roofCount; j++) roofIndices.push(r.u16());
    if (rings[0]?.length >= 3 && height > 0) buildings.push({ id, type, variant, landmark, height, minHeight, baseY, bottomY, rings, roofIndices });
  }
  const propCount = r.i32();
  if (propCount < 0 || propCount > 200000) throw new Error("Invalid prop count");
  const props = [];
  for (let i = 0; i < propCount; i++) {
    props.push({ type: r.u8(), x: r.f32(), y: r.f32(), z: r.f32(), angle: r.f32(), scale: r.f32() });
  }
  return { ix, iz, layers, buildings, props };
}

async function fetchChunk(ix, iz, signal) {
  const url = `${DATASET}/${ix}/c_${ix}_${iz}.bin.gz`;
  const response = await fetch(url, { signal });
  if (!response.ok) return null;
  if (typeof DecompressionStream === "undefined") throw new Error("이 브라우저는 gzip 압축 해제를 지원하지 않습니다.");
  const compressed = await response.arrayBuffer();
  const stream = new Blob([compressed]).stream().pipeThrough(new DecompressionStream("gzip"));
  const buffer = await new Response(stream).arrayBuffer();
  return parseChunk(buffer, ix, iz);
}

function worldPoint(tile, x, z, originEast, originNorth) {
  return [tile.ix * 500 + x - originEast, -(tile.iz * 500 + z - originNorth)];
}

function groundHeightAtOrigin(chunks, targetEast, targetNorth) {
  let bestDistance = Infinity, bestHeight = 0;
  for (const tile of chunks) for (const layer of tile.layers) {
    const p = layer.positions;
    for (let i = 0; i < p.length; i += 3) {
      const east = tile.ix * 500 + p[i], north = tile.iz * 500 + p[i + 2];
      const d = (east - targetEast) ** 2 + (north - targetNorth) ** 2;
      if (d < bestDistance) { bestDistance = d; bestHeight = p[i + 1]; }
    }
  }
  return bestHeight;
}


function createGroundSampler(chunks, east, north, groundOffset) {
  const cellSize = 20, cells = new Map();
  for (const tile of chunks) for (const layer of tile.layers) {
    const p = layer.positions;
    for (let i = 0; i < p.length; i += 3) {
      const x = tile.ix * 500 + p[i] - east;
      const z = -(tile.iz * 500 + p[i + 2] - north);
      const key = Math.floor(x / cellSize) + "," + Math.floor(z / cellSize);
      const entry = cells.get(key) || [0, 0];
      entry[0] += p[i + 1] - groundOffset; entry[1]++;
      cells.set(key, entry);
    }
  }
  return (x, z) => {
    const gx = Math.floor(x / cellSize), gz = Math.floor(z / cellSize);
    let best = null, bestD = Infinity;
    for (let radius = 0; radius <= 3 && !best; radius++) {
      for (let dx = -radius; dx <= radius; dx++) for (let dz = -radius; dz <= radius; dz++) {
        const entry = cells.get((gx + dx) + "," + (gz + dz));
        if (!entry) continue;
        const d = dx * dx + dz * dz;
        if (d < bestD) { bestD = d; best = entry; }
      }
    }
    return best ? best[0] / best[1] : 0;
  };
}

function groundMaterial(id) {
  if (!materialCache.has(id)) {
    materialCache.set(id, new THREE.MeshStandardMaterial({
      color: LAYER_COLORS[id] || "#888780",
      roughness: id === 4 ? .35 : .96,
      metalness: id === 4 ? .08 : 0,
      side: THREE.DoubleSide
    }));
  }
  return materialCache.get(id);
}

function facadeTexture(type, variant) {
  const key = type + ":" + variant;
  if (textureCache.has(key)) return textureCache.get(key);
  const canvas = document.createElement("canvas");
  canvas.width = 512; canvas.height = 512;
  const g = canvas.getContext("2d");
  const seed = (n) => { const x = Math.sin(n * 127.1 + variant * 311.7) * 43758.5453; return x - Math.floor(x); };

  if (type === 2) {
    g.fillStyle = ["#914d3d", "#a45a45", "#7d4237", "#99513e"][variant % 4];
    g.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 25) {
      g.fillStyle = "#d0a18b"; g.fillRect(0, y, 512, 2);
      const shift = (Math.floor(y / 25) % 2) * 30;
      for (let x = -30 + shift; x < 512; x += 60) {
        g.fillStyle = "#d0a18b"; g.fillRect(x, y, 2, 25);
        g.fillStyle = seed(x + y) > .5 ? "#ffffff0b" : "#0000000b";
        g.fillRect(x + 3, y + 3, 54, 18);
      }
    }
    const cols = variant % 3 === 0 ? 4 : 5;
    for (let row = 0; row < 4; row++) for (let col = 0; col < cols; col++) {
      const x = 20 + col * (472 / cols), y = 26 + row * 120;
      const w = cols === 4 ? 76 : 58, h = 66;
      g.fillStyle = "#332f2b"; g.fillRect(x - 5, y - 5, w + 10, h + 10);
      g.fillStyle = "#283b49"; g.fillRect(x, y, w, h);
      g.fillStyle = "#b4a28d"; g.fillRect(x + w / 2 - 2, y, 4, h);
      g.fillRect(x, y + h / 2 - 2, w, 4);
    }
  } else if (type === 1 || type === 0) {
    g.fillStyle = type === 1 ? "#536575" : "#777c7c"; g.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 82) for (let x = 0; x < 512; x += 64) {
      const shade = Math.floor(28 + seed(x + y) * 55);
      g.fillStyle = `rgb(${shade},${shade + 12},${shade + 22})`; g.fillRect(x + 3, y + 3, 58, 76);
      g.fillStyle = "#202d38"; g.fillRect(x + 3, y + 3, 58, 3);
      g.fillStyle = "#b8c5c9"; g.fillRect(x + 31, y + 3, 2, 76);
    }
  } else if (type === 3) {
    g.fillStyle = ["#aaa9a0", "#b9b4a9", "#999f9e"][variant % 3]; g.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 96) for (let x = 0; x < 512; x += 86) {
      g.fillStyle = "#d1d0c7"; g.fillRect(x + 4, y + 4, 78, 88);
      g.fillStyle = "#314453"; g.fillRect(x + 11, y + 12, 64, 67);
      g.fillStyle = "#9eaaa9"; g.fillRect(x + 40, y + 12, 3, 67);
      g.fillRect(x + 11, y + 43, 64, 3);
    }
  } else {
    g.fillStyle = "#c3bcae"; g.fillRect(0, 0, 512, 512);
    for (let y = 0; y < 512; y += 112) {
      g.fillStyle = "#918b80"; g.fillRect(0, y, 512, 4);
      for (let x = 20; x < 512; x += 100) {
        g.fillStyle = "#394956"; g.fillRect(x, y + 18, 70, 76);
        g.fillStyle = "#d5cdbf"; g.fillRect(x + 33, y + 18, 4, 76);
      }
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  textureCache.set(key, texture);
  return texture;
}

function createBuilding(tile, building, originEast, originNorth, groundOffset, parent, footprints) {
  const ring = building.rings[0];
  if (!ring || ring.length < 3 || ring.length > 1000) return;
  const points = ring.map(([x, z]) => worldPoint(tile, x, z, originEast, originNorth));
  footprints.push(points);
  const bottom = building.baseY - groundOffset;
  const top = building.baseY + building.height - groundOffset;
  const height = top - bottom;
  if (!Number.isFinite(height) || height < 1 || height > 500) return;

  const positions = [], uvs = [], indices = [];
  let run = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u0 = run / 8, u1 = (run + length) / 8;
    const v0 = 0, v1 = height / 6;
    const n = positions.length / 3;
    positions.push(a[0], bottom, a[1], b[0], bottom, b[1], b[0], top, b[1], a[0], top, a[1]);
    uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
    run += length;
  }
  const wallGeometry = new THREE.BufferGeometry();
  wallGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  wallGeometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  wallGeometry.setIndex(indices);
  wallGeometry.computeVertexNormals();
  const wallType = building.type === 2 ? 2 : building.type;
  const wallMaterial = new THREE.MeshStandardMaterial({
    map: facadeTexture(wallType, building.variant),
    color: "#ffffff",
    roughness: wallType === 1 || wallType === 0 ? .48 : .88,
    metalness: wallType === 1 ? .12 : 0,
    side: THREE.DoubleSide
  });
  const walls = new THREE.Mesh(wallGeometry, wallMaterial);
  walls.castShadow = true; walls.receiveShadow = true;
  parent.add(walls);

  const roofPositions = [];
  points.forEach(p => roofPositions.push(p[0], top + .025, p[1]));
  const roofGeometry = new THREE.BufferGeometry();
  roofGeometry.setAttribute("position", new THREE.Float32BufferAttribute(roofPositions, 3));
  const roofIndices = building.roofIndices.filter(i => i < points.length);
  if (roofIndices.length >= 3) roofGeometry.setIndex(roofIndices);
  else {
    const shape = new THREE.Shape();
    points.forEach((p, i) => i ? shape.lineTo(p[0], -p[1]) : shape.moveTo(p[0], -p[1]));
    shape.closePath();
    const fallback = new THREE.ShapeGeometry(shape);
    fallback.rotateX(-Math.PI / 2);
    fallback.translate(0, top + .025, 0);
    parent.add(new THREE.Mesh(fallback, new THREE.MeshStandardMaterial({ color: building.type === 2 ? "#5b5148" : "#777b7b", roughness: .95, side: THREE.DoubleSide })));
    return;
  }
  roofGeometry.computeVertexNormals();
  parent.add(new THREE.Mesh(roofGeometry, new THREE.MeshStandardMaterial({
    color: building.type === 2 ? "#554c43" : building.type === 1 ? "#46545d" : "#777b7b",
    roughness: .92, side: THREE.DoubleSide
  })));
}

function daelimWarehouseTexture() {
  if (textureCache.has("daelim-warehouse")) return textureCache.get("daelim-warehouse");
  const canvas = document.createElement("canvas");
  canvas.width = 1024; canvas.height = 512;
  const g = canvas.getContext("2d");
  g.fillStyle = "#934b3b"; g.fillRect(0, 0, 1024, 512);
  for (let y = 0; y < 512; y += 24) {
    g.fillStyle = "#d0a18b"; g.fillRect(0, y, 1024, 2);
    const shift = (Math.floor(y / 24) % 2) * 32;
    for (let x = -32 + shift; x < 1024; x += 64) {
      g.fillStyle = "#d0a18b"; g.fillRect(x, y, 2, 24);
      g.fillStyle = (Math.floor(x / 64 + y / 24) % 3 === 0) ? "#0000000d" : "#ffffff08";
      g.fillRect(x + 3, y + 3, 58, 18);
    }
  }
  // Large factory-style steel windows and glazed loading bays, based on Seongsu warehouse references.
  for (let row = 0; row < 2; row++) for (let col = 0; col < 4; col++) {
    const x = 42 + col * 238, y = 44 + row * 188, w = 190, h = 132;
    g.fillStyle = "#262c2c"; g.fillRect(x - 9, y - 9, w + 18, h + 18);
    g.fillStyle = "#71828a"; g.fillRect(x, y, w, h);
    g.fillStyle = "#293b46"; g.fillRect(x + 5, y + 5, w - 10, h - 10);
    g.fillStyle = "#a9b3b3";
    for (let k = 1; k < 5; k++) g.fillRect(x + k * w / 5 - 2, y, 4, h);
    for (let k = 1; k < 3; k++) g.fillRect(x, y + k * h / 3 - 2, w, 4);
    g.fillStyle = "#ffffff20"; g.fillRect(x + 8, y + 8, 20, h - 16);
  }
  g.fillStyle = "#242a2b"; g.fillRect(820, 28, 150, 320);
  g.fillStyle = "#f2e8d5"; g.font = "bold 58px sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("대림", 895, 125); g.fillText("창고", 895, 205);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 8;
  textureCache.set("daelim-warehouse", texture);
  return texture;
}

function pointInRing(point, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const a = ring[i], b = ring[j];
    if ((a[1] > point[1]) !== (b[1] > point[1]) &&
      point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}

function createDaelimWarehouse(tile, building, originEast, originNorth, groundOffset, parent, footprints) {
  const ring = building.rings[0];
  const points = ring.map(([x, z]) => worldPoint(tile, x, z, originEast, originNorth));
  if (points.length < 4) return false;
  footprints.push(points);
  const bottom = building.baseY - groundOffset;
  const top = building.baseY + Math.max(6.5, Math.min(10, building.height || 8)) - groundOffset;
  const positions = [], uvs = [], indices = [];
  let run = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = positions.length / 3;
    positions.push(a[0], bottom, a[1], b[0], bottom, b[1], b[0], top, b[1], a[0], top, a[1]);
    uvs.push(run / 16, 0, (run + length) / 16, 0, (run + length) / 16, (top - bottom) / 8, run / 16, (top - bottom) / 8);
    indices.push(n, n + 1, n + 2, n, n + 2, n + 3);
    run += length;
  }
  const wallGeometry = new THREE.BufferGeometry();
  wallGeometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  wallGeometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  wallGeometry.setIndex(indices); wallGeometry.computeVertexNormals();
  const walls = new THREE.Mesh(wallGeometry, new THREE.MeshStandardMaterial({
    map: daelimWarehouseTexture(), roughness: .9, side: THREE.DoubleSide
  }));
  walls.castShadow = true; walls.receiveShadow = true; parent.add(walls);

  // Build a real gabled warehouse roof from the measured building footprint.
  let axis = [1, 0], longest = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i], b = points[(i + 1) % points.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len > longest) { longest = len; axis = [dx / len, dz / len]; }
  }
  const side = [-axis[1], axis[0]];
  const projected = points.map(p => [p[0] * axis[0] + p[1] * axis[1], p[0] * side[0] + p[1] * side[1]]);
  const minU = Math.min(...projected.map(p => p[0])) - .45, maxU = Math.max(...projected.map(p => p[0])) + .45;
  const minV = Math.min(...projected.map(p => p[1])) - .45, maxV = Math.max(...projected.map(p => p[1])) + .45;
  const midV = (minV + maxV) / 2, rise = Math.max(1.1, Math.min(2.8, (maxV - minV) * .13));
  const center = [points.reduce((sum,p)=>sum+p[0],0)/points.length, points.reduce((sum,p)=>sum+p[1],0)/points.length];
  const at = (u,v,y) => {
    const cu = center[0]*axis[0] + center[1]*axis[1];
    const cv = center[0]*side[0] + center[1]*side[1];
    const du = u-cu, dv = v-cv;
    return [center[0] + axis[0]*du + side[0]*dv, y, center[1] + axis[1]*du + side[1]*dv];
  };
  const roofVerts = [
    ...at(minU,minV,top), ...at(maxU,minV,top), ...at(maxU,midV,top+rise), ...at(minU,midV,top+rise),
    ...at(minU,midV,top+rise), ...at(maxU,midV,top+rise), ...at(maxU,maxV,top), ...at(minU,maxV,top)
  ];
  const roofGeometry = new THREE.BufferGeometry();
  roofGeometry.setAttribute("position", new THREE.Float32BufferAttribute(roofVerts,3));
  roofGeometry.setIndex([0,1,2,0,2,3,4,5,6,4,6,7]); roofGeometry.computeVertexNormals();
  const roof = new THREE.Mesh(roofGeometry, new THREE.MeshStandardMaterial({
    color: "#454a4b", roughness: .72, metalness: .18, side: THREE.DoubleSide
  }));
  roof.castShadow = true; parent.add(roof);
  const ridge = new THREE.Mesh(new THREE.BoxGeometry(maxU-minU+.3,.12,.16), new THREE.MeshStandardMaterial({color:"#303638",metalness:.35,roughness:.65}));
  ridge.position.set(...at((minU+maxU)/2,midV,top+rise+.02));
  ridge.rotation.y = -Math.atan2(axis[1],axis[0]);
  parent.add(ridge);
  return true;
}

function createProps(tile, props, originEast, originNorth, groundOffset, parent) {
  const records = props.map(p => {
    const [x, z] = worldPoint(tile, p.x, p.z, originEast, originNorth);
    return { type:p.type, x, z, y:p.y-groundOffset, angle:-p.angle, scale:Math.max(.45,Math.min(2.8,p.scale||1)) };
  });
  const dummy = new THREE.Object3D();
  const add = (items, geometry, material, transform) => {
    if (!items.length) return;
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    items.forEach((item,i)=>{transform(item,dummy);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});
    mesh.count=items.length;mesh.instanceMatrix.needsUpdate=true;mesh.frustumCulled=true;parent.add(mesh);
  };
  const trees=records.filter(p=>p.type===0||p.type===7);
  const lamps=records.filter(p=>p.type===1),signals=records.filter(p=>p.type===2);
  const shelters=records.filter(p=>p.type===3),subways=records.filter(p=>p.type===4);
  const cars=records.filter(p=>p.type===5),poles=records.filter(p=>p.type===6);
  const trunkGeo=new THREE.CylinderGeometry(.12,.19,2.2,6),trunkMat=new THREE.MeshStandardMaterial({color:"#65513e",roughness:1});
  const crownGeo=new THREE.IcosahedronGeometry(1,1);
  const crownMats=["#426647","#58794d","#71845a"].map(color=>new THREE.MeshStandardMaterial({color,roughness:1}));
  add(trees,trunkGeo,trunkMat,(p,d)=>{const s=p.scale*(p.type===7?1.35:1);d.position.set(p.x,p.y+1.1*s,p.z);d.rotation.y=p.angle;d.scale.set(s,s,s);});
  crownMats.forEach((mat,v)=>add(trees.filter((_,i)=>i%3===v),crownGeo,mat,(p,d)=>{const s=p.scale*(p.type===7?1.45:1);d.position.set(p.x,p.y+2.75*s,p.z);d.rotation.set(.12,p.angle,.08);d.scale.set(s*1.15,s*1.25,s*1.1);}));
  const poleGeo=new THREE.CylinderGeometry(.045,.075,5.2,7),poleMat=new THREE.MeshStandardMaterial({color:"#424a47",metalness:.55,roughness:.58});
  const armGeo=new THREE.BoxGeometry(1.05,.075,.075),headGeo=new THREE.BoxGeometry(.52,.16,.28);
  const headMat=new THREE.MeshStandardMaterial({color:"#f4e5bd",emissive:"#e8d39c",emissiveIntensity:.65});
  add(lamps,poleGeo,poleMat,(p,d)=>{d.position.set(p.x,p.y+2.6*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  add(lamps,armGeo,poleMat,(p,d)=>{d.position.set(p.x+Math.sin(p.angle)*.48*p.scale,p.y+5.05*p.scale,p.z+Math.cos(p.angle)*.48*p.scale);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  add(lamps,headGeo,headMat,(p,d)=>{d.position.set(p.x+Math.sin(p.angle)*.95*p.scale,p.y+4.92*p.scale,p.z+Math.cos(p.angle)*.95*p.scale);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  const signalBox=new THREE.BoxGeometry(.38,.82,.3),signalMat=new THREE.MeshStandardMaterial({color:"#343b3d",roughness:.7});
  add(signals,new THREE.CylinderGeometry(.045,.065,3.1,6),poleMat,(p,d)=>{d.position.set(p.x,p.y+1.55*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  add(signals,signalBox,signalMat,(p,d)=>{d.position.set(p.x,p.y+2.9*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  const glass=new THREE.MeshPhysicalMaterial({color:"#91aab0",roughness:.25,metalness:.12,transparent:true,opacity:.42,side:THREE.DoubleSide});
  const roof=new THREE.MeshStandardMaterial({color:"#59666a",metalness:.3,roughness:.55});
  add(shelters,new THREE.BoxGeometry(2.8,1.65,.09),glass,(p,d)=>{d.position.set(p.x,p.y+1.05*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  add(shelters,new THREE.BoxGeometry(3.05,.12,1.15),roof,(p,d)=>{d.position.set(p.x,p.y+1.95*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  const stationGlass=new THREE.MeshPhysicalMaterial({color:"#829ba3",roughness:.22,metalness:.16,transparent:true,opacity:.58});
  const stationRoof=new THREE.MeshStandardMaterial({color:"#4c585d",metalness:.35,roughness:.55});
  const signMat=new THREE.MeshStandardMaterial({color:"#285b50",emissive:"#17382f",emissiveIntensity:.25});
  add(subways,new THREE.BoxGeometry(3.1,1.8,2.25),stationGlass,(p,d)=>{d.position.set(p.x,p.y+.92*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  add(subways,new THREE.BoxGeometry(3.35,.18,2.5),stationRoof,(p,d)=>{d.position.set(p.x,p.y+1.88*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  add(subways,new THREE.BoxGeometry(1.35,.34,.08),signMat,(p,d)=>{d.position.set(p.x,p.y+2.2*p.scale,p.z+1.1*p.scale);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  add(cars,new THREE.BoxGeometry(1.75,.78,3.4),new THREE.MeshStandardMaterial({color:"#87969a",roughness:.55,metalness:.12}),(p,d)=>{d.position.set(p.x,p.y+.43*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  add(poles,poleGeo,poleMat,(p,d)=>{d.position.set(p.x,p.y+2.6*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
}
export async function loadSeoulMap(scene, location, signal, status) {
  const east = (location.lon - 126.978) * 88237.4;
  const north = (location.lat - 37.5665) * 110574;
  const centerX = Math.floor(east / 500), centerZ = Math.floor(north / 500);
  status?.("서울 3D 지형·건물 데이터 불러오는 중");
  const coords=[];
  for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++)coords.push({ix:centerX+dx,iz:centerZ+dz,d:(centerX+dx+.5)**2+(centerZ+dz+.5)**2});
  coords.sort((a,b)=>a.d-b.d);
  const chunks=[];
  for(const c of coords.slice(0,4)){if(signal.aborted)return null;try{const tile=await fetchChunk(c.ix,c.iz,signal);if(tile)chunks.push(tile);}catch(error){if(error.name==="AbortError")throw error;}}
  if(signal.aborted)return null;
  if (!chunks.length) return null;

  const groundOffset = groundHeightAtOrigin(chunks, east, north);
  const groundHeightAt = createGroundSampler(chunks, east, north, groundOffset);
  const ground = new THREE.Group(), parks = new THREE.Group(), architecture = new THREE.Group();
  scene.add(ground, parks, architecture);

  for (const tile of chunks) {
    for (const layer of tile.layers) {
      const positions = new Float32Array(layer.positions.length);
      for (let i = 0; i < layer.positions.length; i += 3) {
        positions[i] = tile.ix * 500 + layer.positions[i] - east;
        positions[i + 1] = layer.positions[i + 1] - groundOffset;
        positions[i + 2] = -(tile.iz * 500 + layer.positions[i + 2] - north);
      }
      const geometry = new THREE.BufferGeometry();
      geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
      geometry.setAttribute("uv", new THREE.BufferAttribute(layer.uvs, 2));
      geometry.setIndex(new THREE.BufferAttribute(layer.indices, 1));
      geometry.computeVertexNormals();
      const mesh = new THREE.Mesh(geometry, groundMaterial(layer.material));
      mesh.receiveShadow = true; ground.add(mesh);
    }
  }

  const footprints = [];
  const allBuildings = chunks.flatMap(tile => tile.buildings.map(building => ({ tile, building })));
  allBuildings.sort((a, b) => {
    const center = item => {
      const p = item.building.rings[0];
      const x = p.reduce((sum, v) => sum + v[0], 0) / p.length + item.tile.ix * 500 - east;
      const z = -(p.reduce((sum, v) => sum + v[1], 0) / p.length + item.tile.iz * 500 - north);
      return x * x + z * z;
    };
    return center(a) - center(b);
  });
  const daelimEast = (127.05613015244 - 126.978) * 88237.4;
  const daelimNorth = (37.541581348805 - 37.5665) * 110574;
  let daelimTarget = null, daelimDistance = Infinity;
  if (Math.hypot(east - daelimEast, north - daelimNorth) < 700) {
    for (const item of allBuildings) {
      const ring = item.building.rings[0];
      const poly = ring.map(([x,z]) => [item.tile.ix*500+x-daelimEast, -(item.tile.iz*500+z-daelimNorth)]);
      if (pointInRing([0,0], poly)) { daelimTarget = item; daelimDistance = 0; break; }
      const cx = poly.reduce((sum,p)=>sum+p[0],0)/poly.length;
      const cz = poly.reduce((sum,p)=>sum+p[1],0)/poly.length;
      const d = Math.hypot(cx,cz);
      if (d < daelimDistance) { daelimDistance = d; daelimTarget = item; }
    }
    if (daelimDistance > 65) daelimTarget = null;
  }
  for (const item of allBuildings.slice(0, 800)) {
    if (item === daelimTarget) createDaelimWarehouse(item.tile, item.building, east, north, groundOffset, architecture, footprints);
    else createBuilding(item.tile, item.building, east, north, groundOffset, architecture, footprints);
  }
  const allProps=chunks.flatMap(tile=>tile.props.map(prop=>{const [x,z]=worldPoint(tile,prop.x,prop.z,east,north);return {tile,prop,distance:x*x+z*z};})).sort((a,b)=>a.distance-b.distance).slice(0,2200);
  const propsByTile=new Map();
  allProps.forEach(({tile,prop})=>{if(!propsByTile.has(tile))propsByTile.set(tile,[]);propsByTile.get(tile).push(prop);});
  for(const [tile,props] of propsByTile)createProps(tile,props,east,north,groundOffset,parks);
  return {
    ground, parks, architecture, buildings: footprints, groundHeightAt,
    buildingCount: footprints.length, roadCount: 0, parkCount: 0,
    realModelCount: 0, terrainInfo: { hasElevation: true },
    chunksLoaded: chunks.length
  };
}
