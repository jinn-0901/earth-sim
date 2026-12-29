import * as THREE from "three";
import { plantTrees, makeShelter, makeCar } from "./Models";
import { upgradeCar } from "./Vehicles";
import { onLandmark } from "./Landmarks";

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
const roofTextureCache = new Map();
function roofTexture(kind, variant = 0) {
  const key=kind+":"+variant;
  if(roofTextureCache.has(key))return roofTextureCache.get(key);
  const canvas=document.createElement("canvas");canvas.width=canvas.height=256;
  const g=canvas.getContext("2d");
  if(kind==="tile"){
    g.fillStyle="#8c5140";g.fillRect(0,0,256,256);
    for(let y=0;y<256;y+=18){const shift=(Math.floor(y/18)%2)*16;for(let x=-16+shift;x<256;x+=32){g.fillStyle="#d09a78";g.fillRect(x+1,y+1,29,2);g.fillStyle="#4b302b";g.fillRect(x,y+3,2,15);g.fillStyle="#ffffff20";g.fillRect(x+3,y+4,23,2);}}
  }else{
    g.fillStyle=kind==="wood"?"#765b43":"#77766f";g.fillRect(0,0,256,256);
    for(let y=0;y<256;y+=32)for(let x=0;x<256;x+=32){const n=((x*17+y*31+variant*19)%97)/97;g.fillStyle=n>.5?"#ffffff15":"#00000017";g.fillRect(x+1,y+1,30,30);g.strokeStyle="#45454155";g.strokeRect(x,y,32,32);}
  }
  const tex=new THREE.CanvasTexture(canvas);tex.colorSpace=THREE.SRGBColorSpace;tex.wrapS=tex.wrapT=THREE.RepeatWrapping;tex.repeat.set(2,2);tex.anisotropy=4;roofTextureCache.set(key,tex);return tex;
}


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
  const payload = await response.arrayBuffer();
  const bytes = new Uint8Array(payload);
  // Some CDNs transparently decompress HTTP responses even when the asset URL ends in .gz.
  const isGzip = bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b;
  let buffer = payload;
  if (isGzip) {
    if (typeof DecompressionStream === "undefined") throw new Error("이 브라우저는 gzip 압축 해제를 지원하지 않습니다.");
    const stream = new Blob([payload]).stream().pipeThrough(new DecompressionStream("gzip"));
    buffer = await new Response(stream).arrayBuffer();
  }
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


function addKoiFromWaterLayer(scene, positions, indices, mobileQuality) {
  if(!indices||indices.length<3)return;
  const fishCount=mobileQuality?2:4,group=new THREE.Group();scene.add(group);
  const bodyGeo=new THREE.SphereGeometry(1,9,7);
  const white=new THREE.MeshStandardMaterial({color:"#eee9d9",roughness:.34});
  const orange=new THREE.MeshStandardMaterial({color:"#d66b35",roughness:.4});
  const black=new THREE.MeshStandardMaterial({color:"#252b2d",roughness:.42});
  const fish=[];
  for(let i=0;i<fishCount;i++){
    const tri=(i* Math.max(1,Math.floor(indices.length/3/fishCount)))%Math.max(1,Math.floor(indices.length/3));
    const ids=[indices[tri*3],indices[tri*3+1],indices[tri*3+2]];
    const cx=(positions[ids[0]*3]+positions[ids[1]*3]+positions[ids[2]*3])/3;
    const cy=(positions[ids[0]*3+1]+positions[ids[1]*3+1]+positions[ids[2]*3+1])/3;
    const cz=(positions[ids[0]*3+2]+positions[ids[1]*3+2]+positions[ids[2]*3+2])/3;
    const root=new THREE.Group(),body=new THREE.Mesh(bodyGeo,white);
    body.scale.set(.58,.18,.23);root.add(body);
    const patch=new THREE.Mesh(bodyGeo,i%2?orange:black);patch.scale.set(.22,.185,.232);patch.position.x=.16;root.add(patch);
    const tail=new THREE.Mesh(new THREE.ConeGeometry(.15,.32,5),white);tail.rotation.z=Math.PI/2;tail.position.x=-.46;root.add(tail);
    group.add(root);fish.push({root,cx,cy,cz,phase:i*2.1});
  }
  const animation={update(dt,time){fish.forEach(f=>{const a=time*.00025+f.phase;f.root.position.set(f.cx+Math.cos(a)*.65,f.cy+.13+Math.sin(a*2)*.025,f.cz+Math.sin(a*1.3)*.65);f.root.rotation.y=-Math.atan2(Math.cos(a*1.3),-Math.sin(a));});}};
  scene.userData.koiAnimations||=[];scene.userData.koiAnimations.push(animation);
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

function makeWaterMaterial(baseColor = "#47758a") {
  const material = new THREE.MeshPhysicalMaterial({
    color:baseColor,roughness:.13,metalness:.08,clearcoat:1,clearcoatRoughness:.08,
    transmission:.22,thickness:.75,ior:1.333,side:THREE.DoubleSide
  });
  material.userData.animatedWater = true;
  material.onBeforeCompile = shader => {
    shader.uniforms.uTime = { value: 0 };
    shader.vertexShader = "uniform float uTime;\\n" + shader.vertexShader;
    shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", `
      #include <begin_vertex>
      float waveA = sin(position.x * 0.075 + position.z * 0.035 + uTime * 1.15);
      float waveB = cos(position.z * 0.11 - position.x * 0.025 - uTime * 0.82);
      transformed.y += waveA * 0.055 + waveB * 0.032;
    `);
    shader.fragmentShader = "uniform float uTime;\\n" + shader.fragmentShader;
    shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", `
      #include <color_fragment>
      float ripple = sin(vViewPosition.x * 0.12 + uTime * 1.4) * cos(vViewPosition.y * 0.16 - uTime);
      float caustic = sin(vViewPosition.x * .21 + uTime * 1.7) * sin(vViewPosition.y * .18 - uTime * 1.25);
      diffuseColor.rgb *= 0.95 + ripple * 0.035 + abs(caustic) * .035;
    `);
    material.userData.waterShader = shader;
  };
  return material;
}

function groundMaterial(id) {
  if (!materialCache.has(id)) {
    materialCache.set(id, id === 4 ? makeWaterMaterial(LAYER_COLORS[id]) : new THREE.MeshStandardMaterial({
      color: LAYER_COLORS[id] || "#888780",
      roughness: .96, metalness: 0, side: THREE.DoubleSide
    }));
  }
  return materialCache.get(id);
}

const emissiveTextureCache = new Map();
function drawFacade(type, variant, light) {
  const c = document.createElement("canvas"); c.width = c.height = 512;
  const g = c.getContext("2d");
  const style = type === 1 ? 2 : type === 2 ? 1 : type === 0 ? 0 : variant % 2 ? 1 : 3;
  const wall = [["#eeeae2", "#e3ddd0"], ["#a8634c", "#bd8466"], ["#aebfca", "#8fa3b1"], ["#d8d0bf", "#c4bfb5"]][style][variant % 2];
  const rect = (color, x, y, w, h) => { if (!light) { g.fillStyle = color; g.fillRect(x, y, w, h); } };
  g.fillStyle = light ? "#000" : wall; g.fillRect(0, 0, 512, 512);
  if (style === 1) for (let y = 0; y < 512; y += 16)
    for (let x = (y / 16) % 2 * -20; x < 512; x += 40) rect((x + y) % 3 ? "#00000014" : "#ffffff14", x + 1, y + 1, 38, 14);
  const cols = [3, 4, 6, 3][style], w = 512 / cols, h = 512 / 5;
  for (let y = 0; y < 5; y++) {
    for (let x = 0; x < cols; x++) {
      const pad = [8, 30, 2, 40][style], X = x * w + pad, Y = y * h + [14, 22, 4, 20][style];
      const ww = w - pad * 2, wh = [62, 62, 86, 68][style];
      const lit = Math.abs(Math.sin((x * 17 + y * 41 + variant * 7) * 12.9)) < .22;
      if (light) { if (lit) { g.fillStyle = "#d9ad74"; g.fillRect(X + 3, Y + 3, ww - 6, wh - 6); } continue; }
      if (style === 1 || style === 3) rect("#f2eee4", X - 6, Y - 8, ww + 12, wh + 14);
      const sky = g.createLinearGradient(X, Y, X + ww, Y + wh);
      sky.addColorStop(0, "#b9d3e3"); sky.addColorStop(.45, "#6f8a9e"); sky.addColorStop(1, "#43586a");
      g.fillStyle = sky; g.fillRect(X, Y, ww, wh); rect("#e9ecee", X + ww / 2 - 2, Y, 4, wh);
      if (style === 0) { rect("#00000030", x * w, y * h + 92, w, 10); rect("#f8f8f6", x * w + 4, y * h + 54, w - 8, 5); for (let i = 8; i < w - 6; i += 12) rect("#f8f8f6aa", x * w + i, y * h + 58, 3, 34); }
      if (style === 1 || style === 3) rect("#00000040", X - 6, Y + wh + 6, ww + 12, 7);
    }
    if (style === 2) rect("#dfe6ea", 0, y * h + 92, 512, 10);
    if (style === 3) rect("#00000020", 0, y * h, 512, 5);
  }
  if (style === 0) [0, 508].forEach(x => rect("#8f9aa3", x, 0, 4, 512));
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t;
}\nfunction cached(map, type, variant, light) {
  const key = type + ":" + variant;
  if (!map.has(key)) map.set(key, drawFacade(type, variant, light));
  return map.get(key);
}
function facadeEmissiveTexture(type, variant) { return cached(emissiveTextureCache, type, variant, true); }
function facadeTexture(type, variant) { return cached(textureCache, type, variant, false); }

function addRoofDetails(points, top, parent, type) {
  if (points.length < 3) return;
  const outline = new THREE.BufferGeometry();
  const outlinePositions = [];
  points.forEach(p => outlinePositions.push(p[0], top + .08, p[1]));
  outline.setAttribute("position", new THREE.Float32BufferAttribute(outlinePositions, 3));
  const trim = new THREE.LineLoop(outline, new THREE.LineBasicMaterial({
    color: type === 2 ? "#403a35" : "#4b5354",
    transparent: true, opacity: .72
  }));
  parent.add(trim);

  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  let cx = 0, cz = 0;
  points.forEach(p => {
    minX = Math.min(minX, p[0]); maxX = Math.max(maxX, p[0]);
    minZ = Math.min(minZ, p[1]); maxZ = Math.max(maxZ, p[1]);
    cx += p[0]; cz += p[1];
  });
  cx /= points.length; cz /= points.length;
  const width = maxX - minX, depth = maxZ - minZ;
  if (Math.min(width, depth) < 7 || width * depth < 85) return;

  const equipmentMaterial = new THREE.MeshStandardMaterial({ color: "#777f80", roughness: .86, metalness: .12 });
  const equipmentDark = new THREE.MeshStandardMaterial({ color: "#41494b", roughness: .8, metalness: .2 });
  const unitW = Math.min(2.8, width * .2), unitD = Math.min(2.2, depth * .2);
  const unit = new THREE.Mesh(new THREE.BoxGeometry(unitW, .9, unitD), equipmentMaterial);
  unit.position.set(cx, top + .53, cz);
  unit.castShadow = true; unit.receiveShadow = true;
  parent.add(unit);
  const vent = new THREE.Mesh(new THREE.BoxGeometry(unitW * .78, .18, .08), equipmentDark);
  vent.position.set(cx, top + .62, cz + unitD / 2 + .045);
  parent.add(vent);
}

function addDetailedFacade(points, bottom, top, type, variant, parent) {
  if (type === 1 || points.length < 3) return;
  const groups = [[], [], []];
  const addQuad = (group, a, b, c, d) => {
    const base = groups[group].length / 3;
    groups[group].push(...a, ...b, ...c, ...d);
    groups[group + 0].indices ??= [];
    groups[group + 0].indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
  };
  const center = points.reduce((sum, p) => [sum[0] + p[0] / points.length, sum[1] + p[1] / points.length], [0, 0]);
  const height = top - bottom;
  const floorHeight = type === 2 ? 3.25 : type === 3 ? 2.85 : 3.05;
  const floors = Math.max(1, Math.min(32, Math.floor(height / floorHeight)));
  const pane = new THREE.MeshStandardMaterial({ color: type === 2 ? "#263b43" : "#304a56", roughness: .38, metalness: .08, side: THREE.DoubleSide });
  const frame = new THREE.MeshStandardMaterial({ color: type === 2 ? "#b58b75" : "#c4c4bc", roughness: .82, side: THREE.DoubleSide });
  const balcony = new THREE.MeshStandardMaterial({ color: "#687579", roughness: .58, metalness: .35, side: THREE.DoubleSide });

  for (let edge = 0; edge < points.length; edge++) {
    const a = points[edge], b = points[(edge + 1) % points.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
    if (length < 3.5) continue;
    const tx = dx / length, tz = dz / length;
    let nx = -tz, nz = tx;
    const mx = (a[0] + b[0]) * .5 - center[0], mz = (a[1] + b[1]) * .5 - center[1];
    if (nx * mx + nz * mz < 0) { nx = -nx; nz = -nz; }
    const columns = Math.max(1, Math.min(12, Math.floor(length / 3.05)));
    const cell = length / columns;
    const windowW = Math.min(1.42, cell * .58);
    const windowH = Math.min(1.34, floorHeight * .48);
    const point = (u, y, depth = .055) => [a[0] + tx * u + nx * depth, y, a[1] + tz * u + nz * depth];
    for (let row = 0; row < floors; row++) {
      const y0 = bottom + row * floorHeight + floorHeight * .3;
      if (y0 + windowH > top - .18) continue;
      for (let col = 0; col < columns; col++) {
        const u = cell * (col + .5), half = windowW * .5;
        const left = u - half, right = u + half, low = y0, high = y0 + windowH;
        const q = (l, y, r, yy, depth = .06) => [
          point(l, y, depth), point(r, y, depth), point(r, yy, depth), point(l, yy, depth)
        ];
        const paneQuad = q(left, low, right, high, .075);
        addQuad(0, ...paneQuad);
        const t = .075, frameDepth = .095;
        addQuad(1, ...q(left - t, low - t, right + t, low, frameDepth));
        addQuad(1, ...q(left - t, high, right + t, high + t, frameDepth));
        addQuad(1, ...q(left - t, low, left, high, frameDepth));
        addQuad(1, ...q(right, low, right + t, high, frameDepth));

        if (type === 0 && (row + col + variant) % 4 === 0 && windowW > .8) {
          const balconyDepth = .62, railY = low + .92;
          const p1 = point(left - .12, low - .08, .12), p2 = point(right + .12, low - .08, .12);
          const p3 = point(right + .12, low - .08, balconyDepth), p4 = point(left - .12, low - .08, balconyDepth);
          addQuad(2, p1, p2, p3, p4);
          const front1 = point(left - .12, railY, balconyDepth), front2 = point(right + .12, railY, balconyDepth);
          const top1 = point(left - .12, railY + .055, balconyDepth), top2 = point(right + .12, railY + .055, balconyDepth);
          addQuad(2, front1, front2, top2, top1);
          for (let post = 0; post <= 4; post++) {
            const uPost = left - .12 + (windowW + .24) * post / 4;
            const pBottom = point(uPost, low - .02, balconyDepth);
            const pTop = point(uPost, railY, balconyDepth);
            const pTop2 = point(uPost + .035, railY, balconyDepth);
            const pBottom2 = point(uPost + .035, low - .02, balconyDepth);
            addQuad(2, pBottom, pBottom2, pTop2, pTop);
          }
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  const allPositions = [];
  let indexOffset = 0;
  groups.forEach((vertices, materialIndex) => {
    const indices = vertices.indices || [];
    if (!indices.length) return;
    for (let start = 0; start < vertices.length; start += 8192) allPositions.push(...vertices.slice(start, start + 8192));
    geometry.addGroup(indexOffset, indices.length, materialIndex);
    indexOffset += indices.length;
  });
  const allIndices = [];
  let vertexOffset = 0;
  groups.forEach(vertices => {
    const indices = vertices.indices || [];
    if (!indices.length) return;
    indices.forEach(index => allIndices.push(index + vertexOffset));
    vertexOffset += vertices.length / 3;
  });
  if (!allIndices.length) return;
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(allPositions, 3));
  geometry.setIndex(allIndices);
  geometry.computeVertexNormals();
  const details = new THREE.Mesh(geometry, [pane, frame, balcony]);
  details.castShadow = false;
  details.receiveShadow = false;
  parent.add(details);
}

function roundPolygonCorners(points, radius = 1.15, segments = 4) {
  if (points.length < 4) return points;
  const rounded = [];
  for (let i = 0; i < points.length; i++) {
    const prev = points[(i - 1 + points.length) % points.length];
    const curr = points[i];
    const next = points[(i + 1) % points.length];
    const toPrev = [prev[0] - curr[0], prev[1] - curr[1]];
    const toNext = [next[0] - curr[0], next[1] - curr[1]];
    const lenPrev = Math.hypot(...toPrev), lenNext = Math.hypot(...toNext);
    if (lenPrev < .05 || lenNext < .05) { rounded.push(curr); continue; }
    const r = Math.min(radius, lenPrev * .22, lenNext * .22);
    const start = [curr[0] + toPrev[0] / lenPrev * r, curr[1] + toPrev[1] / lenPrev * r];
    const end = [curr[0] + toNext[0] / lenNext * r, curr[1] + toNext[1] / lenNext * r];
    for (let step = 0; step <= segments; step++) {
      const t = step / segments, u = 1 - t;
      rounded.push([
        u * u * start[0] + 2 * u * t * curr[0] + t * t * end[0],
        u * u * start[1] + 2 * u * t * curr[1] + t * t * end[1]
      ]);
    }
  }
  return rounded;
}
function createBuilding(tile, building, originEast, originNorth, groundOffset, parent, footprints, detailed = false, mobileQuality = false, location) {
  const ring = building.rings[0];
  if (!ring || ring.length < 3 || ring.length > 1000) return;
  const footprintPoints = ring.map(([x, z]) => worldPoint(tile, x, z, originEast, originNorth));
  const center = footprintPoints.reduce((sum, p) => [sum[0] + p[0] / footprintPoints.length, sum[1] + p[1] / footprintPoints.length], [0, 0]);
  if (onLandmark(center[0], center[1], location)) return;
  footprints.push(footprintPoints);
  const footprintArea = Math.abs(footprintPoints.reduce((sum,p,i)=>{
    const q=footprintPoints[(i+1)%footprintPoints.length];return sum+p[0]*q[1]-q[0]*p[1];
  },0)/2);
  const points = footprintPoints.length >= 4
    ? roundPolygonCorners(footprintPoints, Math.min(1.5, Math.sqrt(footprintArea) * .035), 4)
    : footprintPoints;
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
    emissiveMap: facadeEmissiveTexture(wallType, building.variant),
    emissive: "#ffe0ad", emissiveIntensity: .08,
    color: "#ffffff",
    roughness: wallType === 1 || wallType === 0 ? .48 : .88,
    metalness: wallType === 1 ? .12 : 0,
    side: THREE.DoubleSide
  });
  const walls = new THREE.Mesh(wallGeometry, wallMaterial);
  walls.castShadow = !mobileQuality; walls.receiveShadow = !mobileQuality;
  parent.add(walls);
  if (detailed) {
    addDetailedFacade(points, bottom, top, wallType, building.variant, parent);
    const railMat=new THREE.MeshStandardMaterial({color:building.type===2?"#55483f":"#747b7a",roughness:.86});
    const railGeo=new THREE.BoxGeometry(1,.34,.18),rail=new THREE.InstancedMesh(railGeo,railMat,points.length),dummy=new THREE.Object3D();
    points.forEach((a,i)=>{const b=points[(i+1)%points.length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);if(len<1)return;dummy.position.set((a[0]+b[0])/2,top+.17,(a[1]+b[1])/2);dummy.rotation.y=-Math.atan2(dz,dx);dummy.scale.set(len,1,1);dummy.updateMatrix();rail.setMatrixAt(i,dummy.matrix);});
    rail.instanceMatrix.needsUpdate=true;rail.castShadow=!mobileQuality;parent.add(rail);
  }

  const roofShape = new THREE.Shape();
  points.forEach((p,i)=>i?roofShape.lineTo(p[0],-p[1]):roofShape.moveTo(p[0],-p[1]));
  roofShape.closePath();
  const roofGeometry = new THREE.ShapeGeometry(roofShape, 2);
  roofGeometry.rotateX(-Math.PI / 2);
  roofGeometry.translate(0, top + .025, 0);
  const roofPositions = roofGeometry.attributes.position;
  const roofUvs = roofGeometry.attributes.uv;
  for(let i=0;i<roofPositions.count;i++){
    roofUvs.setXY(i,roofPositions.getX(i)/12,roofPositions.getZ(i)/12);
  }
  roofUvs.needsUpdate=true;
  const roofKind=building.type===2?"tile":building.type===3?"wood":"stone";
  parent.add(new THREE.Mesh(roofGeometry, new THREE.MeshStandardMaterial({
    map:roofTexture(roofKind,building.variant),
    color:building.type===1?"#87959b":"#ffffff",
    roughness:.9,bumpMap:roofTexture(roofKind,building.variant),bumpScale:.035,
    side:THREE.DoubleSide
  })));
  addRoofDetails(points, top, parent, building.type);
  if(detailed){
    const center=points.reduce((sum,p)=>[sum[0]+p[0]/points.length,sum[1]+p[1]/points.length],[0,0]);
    const ao=new THREE.Mesh(new THREE.CircleGeometry(Math.min(5,Math.max(2,Math.sqrt(points.length)*.8)),16),
      new THREE.MeshBasicMaterial({color:"#171a1a",transparent:true,opacity:.12,depthWrite:false}));
    ao.rotation.x=-Math.PI/2;ao.position.set(center[0],bottom+.025,center[1]);parent.add(ao);
  }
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

function createProps(tile, props, originEast, originNorth, groundOffset, parent, options = {}) {
  const records = props.map(p => {
    const [x, z] = worldPoint(tile, p.x, p.z, originEast, originNorth);
    return { type:p.type, x, z, y:p.y-groundOffset, angle:-p.angle, scale:Math.max(.45,Math.min(2.8,p.scale||1)) };
  });
  const dummy = new THREE.Object3D();
  const add = (items, geometry, material, transform) => {
    if (!items.length) return;
    const mesh = new THREE.InstancedMesh(geometry, material, items.length);
    items.forEach((item,i)=>{transform(item,dummy);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});
    mesh.count=items.length;mesh.instanceMatrix.needsUpdate=true;mesh.frustumCulled=true;
    mesh.castShadow = true;
    mesh.receiveShadow = true; parent.add(mesh);
  };
  const trees=records.filter(p=>p.type===0||p.type===7).slice(0,options.mobileQuality?85:260);
  const lamps=records.filter(p=>p.type===1),signals=records.filter(p=>p.type===2);
  const shelters=records.filter(p=>p.type===3),subways=records.filter(p=>p.type===4);
  const cars=records.filter(p=>p.type===5).slice(0,options.mobileQuality?24:100),poles=records.filter(p=>p.type===6);
  plantTrees(parent, trees);
  const poleGeo=new THREE.CylinderGeometry(.045,.075,5.2,7),poleMat=new THREE.MeshStandardMaterial({color:"#424a47",metalness:.55,roughness:.58});
  const armGeo=new THREE.BoxGeometry(1.05,.075,.075),headGeo=new THREE.BoxGeometry(.52,.16,.28);
  const headMat=new THREE.MeshStandardMaterial({color:"#f4e5bd",emissive:"#e8d39c",emissiveIntensity:.02});
  headMat.userData.nightGlow = true;
  add(lamps,poleGeo,poleMat,(p,d)=>{d.position.set(p.x,p.y+2.6*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  add(lamps,armGeo,poleMat,(p,d)=>{d.position.set(p.x+Math.sin(p.angle)*.48*p.scale,p.y+5.05*p.scale,p.z+Math.cos(p.angle)*.48*p.scale);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  add(lamps,headGeo,headMat,(p,d)=>{d.position.set(p.x+Math.sin(p.angle)*.95*p.scale,p.y+4.92*p.scale,p.z+Math.cos(p.angle)*.95*p.scale);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  lamps.slice(0, 14).forEach(p => {
    const glow = new THREE.PointLight(0xffd7a0, 0, 13, 2);
    glow.position.set(p.x + Math.sin(p.angle) * .95 * p.scale, p.y + 4.8 * p.scale, p.z + Math.cos(p.angle) * .95 * p.scale);
    glow.userData.nightOnly = true; glow.userData.nightIntensity = 1.55;
    parent.add(glow);
  });
  const signalBox=new THREE.BoxGeometry(.38,.82,.3),signalMat=new THREE.MeshStandardMaterial({color:"#343b3d",roughness:.7});
  add(signals,new THREE.CylinderGeometry(.045,.065,3.1,6),poleMat,(p,d)=>{d.position.set(p.x,p.y+1.55*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  add(signals,signalBox,signalMat,(p,d)=>{d.position.set(p.x,p.y+2.9*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  shelters.forEach(p=>{
    const model=makeShelter();
    model.position.set(p.x,p.y,p.z);
    model.rotation.y=p.angle;
    model.userData.snap = "shelter";
    parent.add(model);
  });
  const stationGlass=new THREE.MeshPhysicalMaterial({color:"#829ba3",roughness:.22,metalness:.16,transparent:true,opacity:.58});
  const stationRoof=new THREE.MeshStandardMaterial({color:"#4c585d",metalness:.35,roughness:.55});
  const signMat=new THREE.MeshStandardMaterial({color:"#285b50",emissive:"#17382f",emissiveIntensity:.25});
  add(subways,new THREE.BoxGeometry(3.1,1.8,2.25),stationGlass,(p,d)=>{d.position.set(p.x,p.y+.92*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  add(subways,new THREE.BoxGeometry(3.35,.18,2.5),stationRoof,(p,d)=>{d.position.set(p.x,p.y+1.88*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  add(subways,new THREE.BoxGeometry(1.35,.34,.08),signMat,(p,d)=>{d.position.set(p.x,p.y+2.2*p.scale,p.z+1.1*p.scale);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  cars.forEach((p, i) => {
    const car = makeCar("#8b949a", 0);
    car.position.set(p.x, p.y, p.z); car.rotation.y = p.angle;
    car.userData.snap = "car"; upgradeCar(car, i); parent.add(car);
  });
  add(poles,poleGeo,poleMat,(p,d)=>{d.position.set(p.x,p.y+2.6*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
  add(poles,poleGeo,poleMat,(p,d)=>{d.position.set(p.x,p.y+2.6*p.scale,p.z);d.rotation.y=p.angle;d.scale.setScalar(p.scale);});
}
export async function loadSeoulMap(scene, location, signal, status, options = {}) {
  const mobileQuality = Boolean(options.mobileQuality);
  const east = (location.lon - 126.978) * 88237.4;
  const north = (location.lat - 37.5665) * 110574;
  const centerX = Math.floor(east / 500), centerZ = Math.floor(north / 500);
  status?.("서울 3D 지형·건물 데이터 불러오는 중");
  const coords=[];
  for(let dz=-1;dz<=1;dz++)for(let dx=-1;dx<=1;dx++){
    const ix=centerX+dx, iz=centerZ+dz;
    coords.push({ix,iz,d:(ix*500+250-east)**2+(iz*500+250-north)**2});
  }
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
      const surfaceMaterial = groundMaterial(layer.material);
      const mesh = new THREE.Mesh(geometry, surfaceMaterial);
      mesh.receiveShadow = true; ground.add(mesh);
      if(layer.material===4) addKoiFromWaterLayer(scene,positions,layer.indices,mobileQuality);
      if (surfaceMaterial.userData.animatedWater) {
        scene.userData.waterMaterials ||= [];
        scene.userData.waterMaterials.push(surfaceMaterial);
      }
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
  let detailedBuildingCount = 0;
  for (const item of allBuildings.slice(0, mobileQuality ? 260 : 800)) {
    if (item === daelimTarget) {
      createDaelimWarehouse(item.tile, item.building, east, north, groundOffset, architecture, footprints);
      continue;
    }
    const ring = item.building.rings[0];
    const cx = ring.reduce((sum, p) => sum + p[0], 0) / ring.length + item.tile.ix * 500 - east;
    const cz = -(ring.reduce((sum, p) => sum + p[1], 0) / ring.length + item.tile.iz * 500 - north);
    const closeEnough = cx * cx + cz * cz < 165 * 165;
    const detailed = closeEnough && detailedBuildingCount < (mobileQuality ? 12 : 140) && item.building.height >= 5.5;
    if (detailed) detailedBuildingCount++;
    createBuilding(item.tile, item.building, east, north, groundOffset, architecture, footprints, detailed, mobileQuality, location);
  }
  const allProps=chunks.flatMap(tile=>tile.props.map(prop=>{const [x,z]=worldPoint(tile,prop.x,prop.z,east,north);return {tile,prop,distance:x*x+z*z};})).sort((a,b)=>a.distance-b.distance).slice(0,mobileQuality ? 650 : 2200);
  const propsByTile=new Map();
  allProps.forEach(({tile,prop})=>{if(!propsByTile.has(tile))propsByTile.set(tile,[]);propsByTile.get(tile).push(prop);});
  for(const [tile,props] of propsByTile)createProps(tile,props,east,north,groundOffset,parks,{mobileQuality});
  return {
    ground, parks, architecture, buildings: footprints, groundHeightAt,
    buildingCount: footprints.length, roadCount: 0, parkCount: 0,
    realModelCount: 0, terrainInfo: { hasElevation: true },
    chunksLoaded: chunks.length, mobileQuality
  };
}
