import * as THREE from "three";
import { loadSeoulMap } from "./SeoulMap";

const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
  "https://overpass.private.coffee/api/interpreter"
];
async function fetchOverpass(query, signal) {
  let lastError;
  for (const endpoint of OVERPASS_ENDPOINTS) {
    if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal?.addEventListener("abort", abort, { once: true });
    const timer = setTimeout(() => controller.abort(), 18000);
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: "data=" + encodeURIComponent(query),
        signal: controller.signal
      });
      if (!response.ok) throw new Error(`지도 서버 응답 오류 (${response.status})`);
      const result = await response.json();
      if (!Array.isArray(result.elements)) throw new Error("지도 서버 데이터 형식이 올바르지 않습니다.");
      return result;
    } catch (error) {
      if (signal?.aborted) throw new DOMException("Aborted", "AbortError");
      lastError = error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
    }
  }
  throw new Error(lastError?.name === "AbortError"
    ? "지도 데이터 서버 응답 시간이 초과되었습니다. 잠시 후 다시 시도해 주세요."
    : "지도 데이터 서버에 연결하지 못했습니다. 네트워크 또는 지도 서버 상태를 확인해 주세요.");
}
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const toLocal = (p, origin) => [
  (p.lon - origin.lon) * 111320 * Math.cos(origin.lat * Math.PI / 180),
  -(p.lat - origin.lat) * 111320
];
const seeded = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};
const palettes = {
  residential: ["#c9bba6", "#d4c9b8", "#aaa99f", "#c3b8a7", "#b8b5a9"],
  apartment: ["#aaaead", "#c0b8aa", "#a5b0b0", "#c7c3b8", "#9da9aa"],
  commercial: ["#87999b", "#a9b0ae", "#c0b8a9", "#77898d", "#b8b5ac"],
  industrial: ["#858f8c", "#a3a59d", "#777f7d", "#b0aaa0"],
  civic: ["#c4bba9", "#b5b7b0", "#d0c8b9", "#aeb8b4"]
};
function category(tags) {
  const b = String(tags.building || "").toLowerCase();
  if (/industrial|warehouse|factory|hangar/.test(b)) return "industrial";
  if (/school|hospital|public|church|civic|government|university|train_station/.test(b)) return "civic";
  if (/commercial|retail|office|hotel|supermarket/.test(b)) return "commercial";
  if (/apartments|residential|dormitory|terrace/.test(b)) return "apartment";
  return "residential";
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
function shapeFrom(points) {
  const s = new THREE.Shape();
  points.forEach((p, i) => i ? s.lineTo(p[0], -p[1]) : s.moveTo(p[0], -p[1]));
  s.closePath();
  return s;
}
function polygonArea(points) {
  return Math.abs(points.reduce((sum, p, i) => {
    const q = points[(i + 1) % points.length];
    return sum + p[0] * q[1] - q[0] * p[1];
  }, 0) / 2);
}
function makeRibbon(points, width, y, material, parent) {
  if (points.length < 2) return;
  const verts = [], indices = [];
  points.forEach((p, i) => {
    const a = points[Math.max(0, i - 1)], b = points[Math.min(points.length - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
    const nx = -dz / len * width / 2, nz = dx / len * width / 2;
    verts.push(p[0] + nx, y, p[1] + nz, p[0] - nx, y, p[1] - nz);
    if (i) { const k = (i - 1) * 2; indices.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(verts, 3));
  geo.setIndex(indices); geo.computeVertexNormals();
  parent.add(new THREE.Mesh(geo, material));
}
function smoothPath(points, steps = 4) {
  if (points.length < 3) return points;
  const curve = new THREE.CatmullRomCurve3(
    points.map(p => new THREE.Vector3(p[0], 0, p[1])),
    false, "centripetal"
  );
  return curve.getPoints((points.length - 1) * steps).map(p => [p.x, p.z]);
}
function addRoad(way, origin, roads, ground) {
  const pts = smoothPath((way.geometry || []).map(p => toLocal(p, origin)));
  if (pts.length < 2) return;
  const kind = way.tags.highway || "residential";
  const widths = { motorway: 15, trunk: 13, primary: 11, secondary: 9, tertiary: 7, residential: 6.2, unclassified: 5.5, service: 4.2, living_street: 5, pedestrian: 4.5, footway: 2.1, path: 1.8, cycleway: 2.4 };
  const width = widths[kind] || 5.8;
  const pedestrian = ["footway", "path", "pedestrian", "cycleway"].includes(kind);
  const sidewalkMat = new THREE.MeshStandardMaterial({ color: "#b8b3a8", roughness: 1 });
  const roadMat = new THREE.MeshStandardMaterial({ color: pedestrian ? "#b8b19f" : "#343a3b", roughness: .94 });
  if (!pedestrian) makeRibbon(pts, width + 3.8, .04, sidewalkMat, ground);
  makeRibbon(pts, width, .09, roadMat, ground);
  if (!pedestrian && width >= 7) {
    const lineMat = new THREE.LineDashedMaterial({ color: "#d8d0b9", dashSize: 3.2, gapSize: 4.2, transparent: true, opacity: .65 });
    const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts.map(p => new THREE.Vector3(p[0], .13, p[1]))), lineMat);
    line.computeLineDistances(); ground.add(line);
  }
  if (!pedestrian) roads.push({ points: pts, width, kind });
}
// 영상 참고: 겨울 저녁, 불 켜진 창문, 1층 상가와 한글 간판
let cache;
function canvasPair() {
  return [0, 1].map(() => { const c = document.createElement("canvas"); c.width = c.height = 512; return c.getContext("2d"); });
}
function material([color, light], roughness) {
  const tex = g => {
    const t = new THREE.CanvasTexture(g.canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    return t;
  };
  return new THREE.MeshStandardMaterial({ map: tex(color), emissiveMap: tex(light), emissive: "#ffffff", emissiveIntensity: .95, roughness, side: THREE.DoubleSide });
}
// 창문 8칸 x 8층
function facade(wall, frame, glassy, seed) {
  const pair = canvasPair(), [a, e] = pair;
  a.fillStyle = wall; a.fillRect(0, 0, 512, 512); e.fillStyle = "#000"; e.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) { a.fillStyle = i % 2 ? "#ffffff12" : "#0000001c"; a.fillRect(seeded(i + seed) * 512, seeded(i * 3 + seed) * 512, 14, 4); }
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
    const X = x * 64 + (glassy ? 3 : 14), Y = y * 64 + (glassy ? 6 : 10), w = glassy ? 58 : 36, h = glassy ? 50 : 42;
    a.fillStyle = frame; a.fillRect(X - 3, Y - 3, w + 6, h + 8);
    a.fillStyle = "#202b40"; a.fillRect(X, Y, w, h);
    const r = seeded(seed + x * 17 + y * 131);
    if (r < .42) {
      e.fillStyle = r < .2 ? "#ffc56e" : r < .34 ? "#ffe9bd" : "#cfe4ff"; e.fillRect(X, Y, w, h);
      e.fillStyle = "#00000066"; e.fillRect(X, Y, w, 8 + r * 50); e.fillRect(X + w / 2 - 1, Y, 3, h);
    }
  }
  return material(pair, glassy ? .35 : .85);
}
// 1층 상가 4칸 (한 칸 6m)
// 1층 상가의 유리 진열창과 실내 조명
function storefront(seed) {
  const pair = canvasPair(), [a, e] = pair;
  a.fillStyle = "#34302e"; a.fillRect(0, 0, 512, 512);
  e.fillStyle = "#000"; e.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4; i++) {
    const x = i * 128;
    e.fillStyle = "#d9a25a"; e.fillRect(x + 10, 150, 108, 350);
    e.fillStyle = "#6b4523";
    for (let k = 0; k < 4; k++) e.fillRect(x + 18 + k * 26, 340 - seeded(k + i + seed) * 90, 18, 160);
    e.fillStyle = "#1b1410"; e.fillRect(x + 62, 150, 5, 350); e.fillRect(x + 10, 230, 108, 5);
  }
  return material(pair, .6);
}
function materials() {
  if (!cache) cache = {
    brick: [facade("#7a4536", "#2c211d", false, 1), facade("#8d5a43", "#d8cfc0", false, 2)],
    stone: [facade("#b8ae9d", "#57534c", false, 3), facade("#d3ccbd", "#6c675f", false, 4)],
    glass: [facade("#34475f", "#8fa0b3", true, 5), facade("#27333f", "#59656f", true, 6)],
    shops: [storefront(0), storefront(1), storefront(2)],
    snow: new THREE.MeshStandardMaterial({ color: "#dce4f2", roughness: .95, side: THREE.DoubleSide }),
    trim: new THREE.MeshStandardMaterial({ color: "#3a3d45", roughness: .8 })
  };
  return cache;
}
// 외곽선을 따라 벽을 세웁니다. 창문 크기는 건물 크기와 상관없이 일정합니다.
function walls(pts, from, to, offset, floorSpan, mat, parent) {
  const position = [], uv = [];
  let run = offset;
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length], u0 = run / 24;
    run += Math.hypot(b[0] - a[0], b[1] - a[1]);
    const u1 = run / 24, v = (to - from) / floorSpan;
    position.push(a[0], from, a[1], b[0], from, b[1], b[0], to, b[1], a[0], from, a[1], b[0], to, b[1], a[0], to, a[1]);
    uv.push(u0, 0, u1, 0, u1, v, u0, 0, u1, v, u0, v);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
  geo.computeVertexNormals();
  const mesh = new THREE.Mesh(geo, mat); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh);
}
function pointInPolygon(point, polygon) {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a[1] > point[1]) !== (b[1] > point[1]) &&
      point[0] < (b[0] - a[0]) * (point[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
  }
  return inside;
}
const surfaceTextureCache = new Map();
function proceduralSurface(kind, seed = 0) {
  const key = kind + ":" + seed;
  if (surfaceTextureCache.has(key)) return surfaceTextureCache.get(key);
  const canvas = document.createElement("canvas"); canvas.width = canvas.height = 256;
  const g = canvas.getContext("2d");
  const base = kind === "tile" ? "#914f3c" : kind === "wood" ? "#765b43" : "#77766f";
  g.fillStyle = base; g.fillRect(0, 0, 256, 256);
  if (kind === "tile") {
    for (let y = 0; y < 256; y += 18) {
      const shift = (Math.floor(y / 18) % 2) * 16;
      for (let x = -16 + shift; x < 256; x += 32) {
        g.fillStyle = "#d39a78"; g.fillRect(x + 1, y + 1, 29, 2);
        g.fillStyle = "#542f29"; g.fillRect(x, y + 3, 2, 15);
        g.fillStyle = "#ffffff18"; g.fillRect(x + 3, y + 4, 24, 2);
      }
    }
  } else if (kind === "wood") {
    for (let y = 0; y < 256; y += 28) {
      g.fillStyle = "#342a22"; g.fillRect(0, y, 256, 2);
      for (let x = 12; x < 256; x += 64) {
        g.fillStyle = "#c09b70"; g.fillRect(x, y + 3, 2, 22);
      }
      for (let i = 0; i < 16; i++) {
        g.fillStyle = "#ffffff0b"; g.fillRect((i * 47 + seed * 13) % 256, y + 5, 24, 1);
      }
    }
  } else {
    for (let y = 0; y < 256; y += 32) for (let x = 0; x < 256; x += 32) {
      const n = seeded(seed * 1000 + x * 7 + y * 13);
      g.fillStyle = n > .5 ? "#ffffff12" : "#00000013";
      g.fillRect(x + 1, y + 1, 30, 30);
      g.strokeStyle = "#45454155"; g.strokeRect(x, y, 32, 32);
    }
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace; tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2); tex.anisotropy = 4; surfaceTextureCache.set(key, tex);
  return tex;
}
function addArchitecturalGrammar(points, height, type, index, parent) {
  if (points.length < 3) return;
  const center = points.reduce((a, p) => [a[0] + p[0] / points.length, a[1] + p[1] / points.length], [0, 0]);
  const width = Math.max(...points.map(p => p[0])) - Math.min(...points.map(p => p[0]));
  const depth = Math.max(...points.map(p => p[1])) - Math.min(...points.map(p => p[1]));
  const rng = seeded(index + 81);
  const trim = new THREE.MeshStandardMaterial({ color: type === "commercial" ? "#4d5759" : "#716b60", roughness: .86 });
  // Roof parapets and a small service core break up otherwise featureless extruded blocks.
  if (width > 7 && depth > 7 && height > 5) {
    const parapetHeight = type === "apartment" ? .72 : .42;
    const parapetGeo = new THREE.BoxGeometry(1, parapetHeight, .2);
    const parapetMesh = new THREE.InstancedMesh(parapetGeo, trim, points.length);
    const parapetDummy = new THREE.Object3D();
    points.forEach((a,i)=>{
      const b=points[(i+1)%points.length],dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz);
      if(len<1)return;
      parapetDummy.position.set((a[0]+b[0])/2,height+parapetHeight/2,(a[1]+b[1])/2);
      parapetDummy.rotation.set(0,-Math.atan2(dz,dx),0);
      parapetDummy.scale.set(len,1,1);parapetDummy.updateMatrix();parapetMesh.setMatrixAt(i,parapetDummy.matrix);
    });
    parapetMesh.instanceMatrix.needsUpdate=true;parapetMesh.castShadow=true;parent.add(parapetMesh);
    if (rng > .28) {
      const unit = new THREE.Mesh(new THREE.BoxGeometry(Math.min(4, width * .22), .9, Math.min(3, depth * .2)),
        new THREE.MeshStandardMaterial({ color: "#777d7d", roughness: .9 }));
      unit.position.set(center[0], height + .48, center[1]); unit.castShadow = true; parent.add(unit);
    }
  }
  // Low-rise retail buildings get a shallow awning; apartment blocks get a few projecting balconies.
  if (type === "commercial" && height < 24 && width > 8) {
    const a = points[0], b = points[1], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len > 5) {
      const awning = new THREE.Mesh(new THREE.BoxGeometry(Math.min(8, len * .7), .18, 1.05),
        new THREE.MeshStandardMaterial({ color: ["#8a5141", "#526c70", "#b18b57"][index % 3], roughness: .78 }));
      awning.position.set((a[0] + b[0]) / 2, Math.min(4.2, height * .45), (a[1] + b[1]) / 2);
      awning.rotation.y = -Math.atan2(dz, dx); awning.castShadow = true; parent.add(awning);
    }
  } else if (type === "apartment" && height > 12 && width > 9) {
    const balconyMat = new THREE.MeshStandardMaterial({ color: "#9b9c97", metalness: .45, roughness: .62 });
    const count = Math.min(3, Math.max(1, Math.floor(width / 9)));
    for (let i = 0; i < count; i++) {
      const x = center[0] - width * .28 + i * width * .28;
      const balcony = new THREE.Mesh(new THREE.BoxGeometry(Math.min(2.8, width * .2), .12, .72), balconyMat);
      balcony.position.set(x, Math.min(height - 2, 4 + (i % 2) * 3), center[1] + depth * .5);
      balcony.castShadow = true; parent.add(balcony);
    }
  }
}
function addBuilding(way, origin, index, buildings, architecture) {
  let pts = (way.geometry || []).map(p => toLocal(p, origin));
  if (pts.length > 2 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < .2) pts.pop();
  if (pts.length < 3 || pts.length > 120) return;
  const area = polygonArea(pts);
  if (pts.length >= 4) pts = roundPolygonCorners(pts, Math.min(1.5, Math.sqrt(area) * .035), 4);
  if (area < 8 || area > 40000) return;
  const tags = way.tags || {}, type = category(tags), m = materials();
  if (!palettes[type]) return;

  const levels = parseFloat(tags["building:levels"]);
  const taggedHeight = parseFloat(tags.height);
  const guess = type === "commercial" ? 5 + Math.floor(seeded(index) * 10) :
    type === "apartment" ? 8 + Math.floor(seeded(index) * 10) :
    2 + Math.floor(seeded(index) * 4);
  const height = clamp(taggedHeight > 2 ? taggedHeight :
    (levels > 0 ? levels : guess) * 3.15, 3.2, 250);
  const minHeight = clamp(parseFloat(tags.min_height) || 0, 0, height - 2);
  const roofShape = String(tags["roof:shape"] || "flat").toLowerCase();
  const taggedRoofHeight = parseFloat(tags["roof:height"]);
  const roofHeight = clamp(taggedRoofHeight > 0 ? taggedRoofHeight :
    (roofShape !== "flat" ? Math.min(3.5, height * .12) : 0), 0, Math.min(12, height * .3));
  const wallTop = Math.max(minHeight + 1, height - roofHeight);
  const materialTag = String(tags["building:material"] || tags.material || "").toLowerCase();
  const isGlass = /glass|curtain_wall/.test(materialTag) || type === "commercial" || height > 45;
  const style = isGlass ? m.glass : /brick/.test(materialTag) ? m.brick :
    /stone|concrete/.test(materialTag) ? m.stone :
    seeded(index + 2) < .5 ? m.brick : m.stone;
  const facadeMat = style[index % 2].clone();
  const facadeColor = tags["building:colour"] || tags["building:color"] || tags.colour;
  if (facadeColor) {
    try { facadeMat.color.set(facadeColor); } catch (_) {}
  }

  const hasShopfront = !!(tags.shop || tags.retail || tags.amenity ||
    tags.office || tags.building === "commercial" || tags.building === "retail");
  const groundMat = hasShopfront ? m.shops[index % m.shops.length] : facadeMat;
  const roofMaterialTag = String(tags["roof:material"] || "").toLowerCase();
  const roofColor = tags["roof:colour"] || tags["roof:color"];
  const roofKind = /tile|terracotta/.test(roofMaterialTag) ? "tile" :
    /wood|timber/.test(roofMaterialTag) ? "wood" : "stone";
  const roofMat = new THREE.MeshStandardMaterial({
    map: proceduralSurface(roofKind, index % 5),
    color: roofColor || (/metal|tin/.test(roofMaterialTag) ? "#a3aaab" : "#ffffff"),
    roughness: /metal/.test(roofMaterialTag) ? .55 : .9,
    metalness: /metal/.test(roofMaterialTag) ? .38 : 0,
    bumpMap: proceduralSurface(roofKind, index % 5), bumpScale: .045,
    side: THREE.DoubleSide
  });

  const offset = Math.floor(seeded(index + 7) * 8) * 3;
  if (minHeight > 0) walls(pts, 0, minHeight, offset, 25.2, facadeMat, architecture);
  walls(pts, minHeight, wallTop, offset, 25.2, groundMat, architecture);
  if (height > wallTop) walls(pts, wallTop, height, offset, 25.2, facadeMat, architecture);

  const shape = shapeFrom(pts);
  const roofGeo = new THREE.ShapeGeometry(shape);
  roofGeo.rotateX(-Math.PI / 2);
  const roof = new THREE.Mesh(roofGeo, roofMat);
  roof.position.y = height + .035;
  architecture.add(roof);
  addArchitecturalGrammar(pts, height, type, index, architecture);
  if(index%6===0){
    const center=pts.reduce((sum,p)=>[sum[0]+p[0]/pts.length,sum[1]+p[1]/pts.length],[0,0]);
    const contact=new THREE.Mesh(new THREE.CircleGeometry(Math.min(5,Math.max(1.8,Math.sqrt(area)*.22)),12),
      new THREE.MeshBasicMaterial({color:"#171a1a",transparent:true,opacity:.1,depthWrite:false}));
    contact.rotation.x=-Math.PI/2;contact.position.set(center[0],.018,center[1]);architecture.add(contact);
  }

  // Building-part objects carry their own base elevation and can form stepped building masses.
  buildings.push(Object.assign(pts, { height, offset, glass: style === m.glass }));
}
function addPark(way, origin, parks) {
  let pts = (way.geometry || []).map(p => toLocal(p, origin));
  if (pts.length > 2 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < .2) pts.pop();
  if (pts.length < 4 || pts.length > 120 || polygonArea(pts) < 35) return;
  const tags = way.tags || {}, kind = tags.leisure || tags.landuse || tags.natural;
  const color = /forest|wood/.test(kind) ? "#536d50" : /garden/.test(kind) ? "#78906a" : "#718760";
  const shape = shapeFrom(pts), mesh = new THREE.Mesh(new THREE.ShapeGeometry(shape), new THREE.MeshStandardMaterial({ color, roughness: 1, side: THREE.DoubleSide }));
  mesh.rotation.x = -Math.PI / 2; mesh.position.y = .035; parks.add(mesh);
}
function currentSeason() {
  const month = new Date().getMonth() + 1;
  if (month >= 3 && month <= 5) return "spring";
  if (month >= 6 && month <= 8) return "summer";
  if (month >= 9 && month <= 11) return "autumn";
  return "winter";
}
function addSeasonalTrees(parent, records, maxTrees = 600) {
  const season = currentSeason();
  const branchGeo = new THREE.CylinderGeometry(.035, .085, 1, 5);
  const trunkGeo = new THREE.CylinderGeometry(.13, .22, 1, 7);
  const leafGeo = new THREE.IcosahedronGeometry(.72, 1);
  const flowerGeo = new THREE.SphereGeometry(.105, 7, 6);
  const bark = new THREE.MeshStandardMaterial({ color: "#594333", roughness: 1 });
  const leafColors = season === "spring" ? ["#b7c98a", "#d7a6ad", "#f0c9ca"] :
    season === "autumn" ? ["#b65f32", "#c58a3e", "#8e4937"] :
    season === "winter" ? ["#294536"] : ["#315c3d", "#47764a", "#66844c"];
  const leafMaterials = leafColors.map(color => new THREE.MeshStandardMaterial({ color, roughness: .94 }));
  const flowerMaterial = new THREE.MeshStandardMaterial({
    color: season === "spring" ? "#f2dce0" : "#d8a94f",
    roughness: .72, emissive: season === "spring" ? "#4c202a" : "#30200a",
    emissiveIntensity: .08
  });
  const branches = new THREE.InstancedMesh(branchGeo, bark, maxTrees * 72);
  const trunks = new THREE.InstancedMesh(trunkGeo, bark, maxTrees);
  const foliage = leafMaterials.map(m => new THREE.InstancedMesh(leafGeo, m, maxTrees * 14));
  const blossoms = new THREE.InstancedMesh(flowerGeo, flowerMaterial, maxTrees * 22);
  const dummy = new THREE.Object3D(), up = new THREE.Vector3(0, 1, 0);
  let branchCount = 0, trunkCount = 0, flowerCount = 0;
  const leafCounts = leafMaterials.map(() => 0);
  const addSegment = (a, b, radius) => {
    if (branchCount >= branches.count) return;
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
    const direction = to.clone().sub(from), length = direction.length();
    if (length < .025) return;
    dummy.position.copy(from).add(to).multiplyScalar(.5);
    dummy.quaternion.setFromUnitVectors(up, direction.normalize());
    dummy.scale.set(radius, length, radius); dummy.updateMatrix();
    branches.setMatrixAt(branchCount++, dummy.matrix);
  };
  records.slice(0, maxTrees).forEach((tree, index) => {
    const { x, z, y = 0, scale = 1 } = tree;
    const rand = n => seeded(index * 977 + n * 31 + 9);
    const height = (4.3 + rand(1) * 1.5) * scale;
    dummy.position.set(x, y + height / 2, z);
    dummy.scale.set(scale * .72, height, scale * .72);
    dummy.rotation.y = rand(2) * Math.PI; dummy.updateMatrix();
    trunks.setMatrixAt(trunkCount++, dummy.matrix);
    for (let k = 0; k < 7; k++) {
      const angle = k * Math.PI * 2 / 7 + rand(3) * .38;
      const baseY = height * (.36 + rand(k + 4) * .34);
      const spread = (1.25 + rand(k + 8) * .9) * scale;
      const tip = [x + Math.cos(angle) * spread, y + height * (.82 + rand(k + 12) * .2), z + Math.sin(angle) * spread];
      const mid = [x + Math.cos(angle) * spread * .48, y + baseY + (tip[1] - y - baseY) * .58, z + Math.sin(angle) * spread * .48];
      const curve = new THREE.CatmullRomCurve3([
        new THREE.Vector3(x, y + baseY, z),
        new THREE.Vector3(x + Math.cos(angle) * spread * .22, y + baseY + .45 * scale, z + Math.sin(angle) * spread * .22),
        new THREE.Vector3(...mid), new THREE.Vector3(...tip)
      ], false, "centripetal");
      const points = curve.getPoints(4);
      for (let j = 0; j < points.length - 1; j++) addSegment(points[j].toArray(), points[j + 1].toArray(), (.085 - j * .012) * scale);
      // Short curved twigs give the crown a branching silhouette instead of a single blob.
      for (let t = 0; t < 2; t++) {
        const sideAngle = angle + (t ? 1 : -1) * (.55 + rand(k * 5 + t) * .45);
        const twigEnd = [tip[0] + Math.cos(sideAngle) * .62 * scale, tip[1] + (.18 + rand(k + t + 19) * .35) * scale, tip[2] + Math.sin(sideAngle) * .62 * scale];
        const twigCurve = new THREE.CatmullRomCurve3([
          new THREE.Vector3(...mid), new THREE.Vector3(...tip), new THREE.Vector3(...twigEnd)
        ], false, "centripetal");
        const twigPoints = twigCurve.getPoints(3);
        for (let j = 0; j < twigPoints.length - 1; j++) addSegment(twigPoints[j].toArray(), twigPoints[j + 1].toArray(), (.042 - j * .009) * scale);
      }
      if (leafMaterials.length && (season !== "winter" || index % 4 === 0)) {
        const leafN = season === "spring" ? 3 : season === "autumn" ? 3 : 2;
        for (let n = 0; n < leafN; n++) {
          const matIndex = Math.floor(rand(k * 11 + n + 27) * foliage.length);
          const mesh = foliage[matIndex], slot = leafCounts[matIndex]++;
          if (slot >= mesh.count) continue;
          dummy.position.set(
            tip[0] + (rand(k * 13 + n + 33) - .5) * .72 * scale,
            tip[1] + (rand(k * 17 + n + 41) - .35) * .62 * scale,
            tip[2] + (rand(k * 19 + n + 47) - .5) * .72 * scale
          );
          const size = (.62 + rand(k * 23 + n + 51) * .35) * scale;
          dummy.scale.set(size * 1.05, size * .82, size); dummy.rotation.set(rand(k+n+55), rand(k+n+56)*6, rand(k+n+57)); dummy.updateMatrix();
          mesh.setMatrixAt(slot, dummy.matrix);
        }
      }
      if (season === "spring") {
        for (let n = 0; n < 3; n++) {
          if (flowerCount >= blossoms.count) break;
          dummy.position.set(
            tip[0] + (rand(k * 29 + n + 61) - .5) * .72 * scale,
            tip[1] + (rand(k * 31 + n + 67) - .35) * .55 * scale,
            tip[2] + (rand(k * 37 + n + 71) - .5) * .72 * scale
          );
          const size = (.72 + rand(k+n+73) * .45) * scale;
          dummy.scale.setScalar(size); dummy.updateMatrix(); blossoms.setMatrixAt(flowerCount++, dummy.matrix);
        }
      }
    }
  });
  branches.count = branchCount; branches.instanceMatrix.needsUpdate = true; branches.castShadow = true; parent.add(branches);
  trunks.count = trunkCount; trunks.instanceMatrix.needsUpdate = true; trunks.castShadow = true; parent.add(trunks);
  foliage.forEach((mesh, i) => { mesh.count = leafCounts[i]; mesh.instanceMatrix.needsUpdate = true; mesh.castShadow = true; parent.add(mesh); });
  blossoms.count = flowerCount; blossoms.instanceMatrix.needsUpdate = true; parent.add(blossoms);
}
function addTrees(scene, roads, parks, buildings, mobileQuality = false) {
  const treeGroup = new THREE.Group(); scene.add(treeGroup);
  const records = [];
  const blocked = p => buildings.some(poly => pointInPolygon(p, poly));
  roads.forEach((road, r) => {
    if (road.width > 11 || ["motorway", "trunk", "primary"].includes(road.kind)) return;
    road.points.forEach((p, i) => {
      if (i % (mobileQuality ? 5 : 2)) return;
      const a = road.points[Math.max(0, i - 1)], b = road.points[Math.min(road.points.length - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
      const side = r % 2 ? 1 : -1, offset = road.width / 2 + 3.8;
      const x = p[0] - dz / len * offset * side, z = p[1] + dx / len * offset * side;
      if (!blocked([x, z])) records.push({ x, z, scale: .82 + seeded(r * 100 + i) * .38, seed: r * 100 + i });
    });
  });
  addSeasonalTrees(treeGroup, records, mobileQuality ? 100 : 420);
  addPaperLanterns(treeGroup, records.filter((_,i)=>i%5===0), mobileQuality);
}

function makeCar(color, variant = 0) {
  const car = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: .3, metalness: .32, clearcoat: .85, clearcoatRoughness: .22 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: "#172832", roughness: .12, metalness: .18, clearcoat: 1 });
  const trimMat = new THREE.MeshStandardMaterial({ color: "#252b2d", roughness: .48, metalness: .62 });
  const tireMat = new THREE.MeshStandardMaterial({ color: "#141719", roughness: .96 });
  const wheelMat = new THREE.MeshStandardMaterial({ color: "#aab0b1", roughness: .28, metalness: .85 });
  const lampMat = new THREE.MeshStandardMaterial({ color: "#fff4d9", emissive: "#fff0c5", emissiveIntensity: 1.25 });
  const tailMat = new THREE.MeshStandardMaterial({ color: "#a72f2b", emissive: "#b51d18", emissiveIntensity: .55 });
  const add = (geo, mat, x, y, z, rx=0, ry=0, rz=0) => {
    const m = new THREE.Mesh(geo, mat); m.position.set(x,y,z); m.rotation.set(rx,ry,rz); m.castShadow = true; car.add(m); return m;
  };
  add(new THREE.BoxGeometry(2.02,.48,4.65),bodyMat,0,.72,0);
  add(new THREE.BoxGeometry(1.94,.22,1.22),bodyMat,0,.98,1.56);
  add(new THREE.BoxGeometry(1.94,.2,1.05),bodyMat,0,.98,-1.72);
  add(new THREE.BoxGeometry(1.68,.78,2.18),glassMat,0,1.35,-.12);
  add(new THREE.BoxGeometry(1.74,.09,2.05),bodyMat,0,1.77,-.12);
  add(new THREE.BoxGeometry(1.7,.1,2.28),trimMat,0,1.06,-.12);
  add(new THREE.BoxGeometry(1.74,.07,.08),trimMat,0,1.42,1.0);
  add(new THREE.BoxGeometry(1.74,.07,.08),trimMat,0,1.42,-1.22);
  add(new THREE.BoxGeometry(1.18,.24,.075),trimMat,0,.69,2.34);
  add(new THREE.BoxGeometry(1.52,.055,.045),lampMat,0,.99,2.345);
  add(new THREE.BoxGeometry(1.68,.055,.045),tailMat,0,.98,-2.345);
  add(new THREE.BoxGeometry(.48,.14,.035),new THREE.MeshStandardMaterial({color:"#e7e7e0",roughness:.6}),0,.56,2.39);
  [-1,1].forEach(side=>{
    add(new THREE.BoxGeometry(.18,.12,.22),bodyMat,side*.91,1.27,.72);
    [-1.36,1.36].forEach(z=>{
      add(new THREE.CylinderGeometry(.37,.37,.19,16),tireMat,side*.99,.39,z,0,0,Math.PI/2);
      add(new THREE.CylinderGeometry(.19,.19,.198,12),wheelMat,side*1.0,.39,z,0,0,Math.PI/2);
    });
  });
  add(new THREE.BoxGeometry(1.8,.09,.08),trimMat,0,.46,2.3);
  add(new THREE.BoxGeometry(1.82,.09,.08),trimMat,0,.46,-2.3);
  car.userData.vehicleType = variant ? "Korean SUV" : "Korean sedan";
  return car;
}
function makeCityBus(color = "#174c82") {
  const bus = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: .34, metalness: .16, clearcoat: .55 });
  const dark = new THREE.MeshStandardMaterial({ color: "#20282c", roughness: .5, metalness: .35 });
  const glass = new THREE.MeshPhysicalMaterial({ color: "#243a46", roughness: .14, metalness: .18, clearcoat: 1 });
  const tire = new THREE.MeshStandardMaterial({ color: "#15191b", roughness: .95 });
  const alloy = new THREE.MeshStandardMaterial({ color: "#aeb5b6", metalness: .82, roughness: .3 });
  const led = new THREE.MeshStandardMaterial({ color: "#fff1c9", emissive: "#ffe7ae", emissiveIntensity: 1.1 });
  const red = new THREE.MeshStandardMaterial({ color: "#a72d28", emissive: "#a51b18", emissiveIntensity: .5 });
  const add = (geo,mat,x,y,z,rx=0,ry=0,rz=0) => { const m=new THREE.Mesh(geo,mat);m.position.set(x,y,z);m.rotation.set(rx,ry,rz);m.castShadow=true;bus.add(m);return m; };
  add(new THREE.BoxGeometry(2.48,2.72,9.6),bodyMat,0,1.82,0);
  add(new THREE.BoxGeometry(2.34,1.02,.075),glass,0,2.48,4.84);
  add(new THREE.BoxGeometry(2.36,.72,.08),glass,0,2.53,-4.84);
  add(new THREE.BoxGeometry(2.3,.12,9.3),dark,0,.52,0);
  add(new THREE.BoxGeometry(2.18,.24,9.4),bodyMat,0,3.22,0);
  for (const side of [-1,1]) {
    for (let i=0;i<7;i++) add(new THREE.BoxGeometry(.055,.92,.96),glass,side*1.247,2.48,3.55-i*1.08);
    add(new THREE.BoxGeometry(.07,1.78,.86),dark,side*1.255,1.55,-2.85);
    for (const axle of [-3.25,3.15]) {
      add(new THREE.CylinderGeometry(.49,.49,.2,16),tire,side*1.22,.52,axle,0,0,Math.PI/2);
      add(new THREE.CylinderGeometry(.25,.25,.205,12),alloy,side*1.23,.52,axle,0,0,Math.PI/2);
    }
  }
  add(new THREE.BoxGeometry(1.3,.26,.045),dark,0,3.05,4.91);
  add(new THREE.BoxGeometry(1.48,.08,.06),led,0,1.15,4.91);
  add(new THREE.BoxGeometry(1.5,.08,.06),red,0,1.12,-4.91);
  add(new THREE.BoxGeometry(1.9,.08,.1),dark,0,.72,4.9);
  add(new THREE.BoxGeometry(1.7,.08,.1),dark,0,.72,-4.9);
  add(new THREE.BoxGeometry(1.65,.16,1.3),dark,0,3.38,-.4);
  bus.userData.vehicleType = "Korean low-floor city bus";
  return bus;
}
function addStreetLife(scene, roads, groundHeightAt = () => 0, mobileQuality = false) {
  const life = new THREE.Group(); scene.add(life);
  const cars = [], people = [];
  const carColors = ["#d9d9d3","#a64f3e","#344b59","#c7c9c6","#e5e4dc","#303c42","#9d9b91"];
  const busColors = ["#174c82","#2f8b58","#1c5b9a"];
  const candidates = roads.filter(r => r.width >= 4.5 && r.points.length > 3);
  candidates.forEach((road, index) => {
    if (road.kind === "motorway" || road.kind === "trunk") return;
    const isBus = road.width >= 6.2 && index % (mobileQuality ? 27 : 9) === 0;
    if (!isBus && index % (mobileQuality ? 12 : 3) !== 0) return;
    const vehicle = isBus ? makeCityBus(busColors[Math.floor(index / 9) % busColors.length]) : makeCar(carColors[index % carColors.length], index % 4 === 0 ? 1 : 0);
    const route = road.points;
    const segment = Math.min(route.length - 2, Math.floor(seeded(index + 19) * (route.length - 1)));
    vehicle.position.set(route[segment][0], groundHeightAt(route[segment][0], route[segment][1]) + (isBus ? 0 : .12), route[segment][1]);
    life.add(vehicle);
    cars.push({ mesh: vehicle, route, segment, t: seeded(index + 43), speed: (isBus ? 3.1 : 4.2) + seeded(index + 67) * (isBus ? 1.2 : 2.4), direction: index % 2 ? 1 : -1 });
  });
  const skinMats = ["#bd9477","#d3ad8d","#8d654d"].map(color=>new THREE.MeshStandardMaterial({color,roughness:.9}));
  const coatMats = ["#596e70","#9b6d52","#555c68","#8b8a70"].map(color=>new THREE.MeshStandardMaterial({color,roughness:.94}));
  const makePerson = (i) => {
    const g=new THREE.Group(), coat=coatMats[i%coatMats.length], skin=skinMats[i%skinMats.length];
    const torso=new THREE.Mesh(new THREE.CapsuleGeometry(.19,.55,4,7),coat);torso.position.y=.88;torso.castShadow=true;g.add(torso);
    const head=new THREE.Mesh(new THREE.SphereGeometry(.14,10,8),skin);head.position.y=1.38;head.castShadow=true;g.add(head);
    for(let side=-1;side<=1;side+=2){
      const leg=new THREE.Mesh(new THREE.CapsuleGeometry(.065,.38,3,6),coat);leg.position.set(side*.09,.32,0);g.add(leg);
    }
    return g;
  };
  candidates.forEach((road, ri) => {
    if (ri % 2) return;
    road.points.forEach((p, i) => {
      if (i % (mobileQuality ? 25 : 11) !== 0 || people.length >= (mobileQuality ? 28 : 95)) return;
      const a=road.points[Math.max(0,i-1)],b=road.points[Math.min(road.points.length-1,i+1)];
      const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1;
      const side=(i+ri)%2?1:-1,off=road.width/2+2.5;
      const person=makePerson(people.length);
      const px=p[0]-dz/len*off*side,pz=p[1]+dx/len*off*side;
      person.position.set(px,groundHeightAt(px,pz),pz);
      person.rotation.y=Math.atan2(dx,dz);
      life.add(person);
      people.push({mesh:person,phase:seeded(i+ri*19)*Math.PI*2,origin:person.position.clone(),walk:1.2+seeded(i+ri)*.5});
    });
  });
  const lamps = new THREE.Group();
  const poleMat=new THREE.MeshStandardMaterial({color:"#424a47",metalness:.55,roughness:.55});
  const lampMat=new THREE.MeshStandardMaterial({color:"#f4e5bd",emissive:"#e8d39c",emissiveIntensity:.02});
  lampMat.userData.nightGlow = true;
  candidates.forEach((road,ri)=>{
    if(ri%(mobileQuality ? 8 : 4)!==0)return;
    road.points.forEach((p,i)=>{
      if(i%(mobileQuality ? 14 : 9)!==0)return;
      const a=road.points[Math.max(0,i-1)],b=road.points[Math.min(road.points.length-1,i+1)];
      const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1;
      const side=ri%2?1:-1,off=road.width/2+3.4;
      const x=p[0]-dz/len*off*side,z=p[1]+dx/len*off*side,gy=groundHeightAt(x,z);
      const pole=new THREE.Mesh(new THREE.CylinderGeometry(.045,.07,5.4,7),poleMat);pole.position.set(x,gy+2.7,z);pole.castShadow=true;lamps.add(pole);
      const arm=new THREE.Mesh(new THREE.BoxGeometry(.8,.07,.07),poleMat);arm.position.set(x+side*.34,gy+5.2,z);lamps.add(arm);
      const light=new THREE.Mesh(new THREE.BoxGeometry(.42,.12,.2),lampMat);light.position.set(x+side*.68,gy+5.1,z);lamps.add(light);
      if (ri % (mobileQuality ? 16 : 8) === 0 && i % (mobileQuality ? 28 : 18) === 0) {
        const pool = new THREE.PointLight(0xffd9a1, 0, 16, 2);
        pool.position.set(x+side*.68, gy+4.9, z);
        pool.userData.nightOnly = true; pool.userData.nightIntensity = 2.1;
        lamps.add(pool);
      }
    });
  });
  life.add(lamps);
  return {
    update(dt,time) {
      cars.forEach(car=>{
        car.t += dt*car.speed/Math.max(1,car.route.length*2);
        if(car.t>=1){car.t=0;car.segment=(car.segment+1)%Math.max(1,car.route.length-1);}
        const a=car.route[car.segment],b=car.route[(car.segment+1)%car.route.length];
        if(!a||!b)return;
        const t=car.direction===1?car.t:1-car.t;
        const cx=a[0]+(b[0]-a[0])*t,cz=a[1]+(b[1]-a[1])*t;
        car.mesh.position.set(cx,groundHeightAt(cx,cz)+.12,cz);
        car.mesh.rotation.y=Math.atan2(b[0]-a[0],b[1]-a[1])+(car.direction<0?Math.PI:0);
      });
      people.forEach(p=>{
        p.mesh.position.x=p.origin.x+Math.sin(time*.00035+p.phase)*.32;
        p.mesh.position.z=p.origin.z+Math.cos(time*.00035+p.phase)*.32;
        p.mesh.rotation.y=Math.sin(time*.00035+p.phase)*.45;
      });
    }
  };
}



function addRailTransit(scene, elements, origin, groundHeightAt = () => 0) {
  const routes = (elements || []).filter(e =>
    e.type === "way" && ["subway","rail","light_rail","tram"].includes(e.tags?.railway) &&
    e.tags?.tunnel !== "yes" && e.tags?.covered !== "yes" && (e.geometry || []).length > 3
  ).slice(0, 8);
  const group = new THREE.Group(); scene.add(group);
  const trains = [];
  const railMaterial = new THREE.LineBasicMaterial({ color: "#555d60", transparent: true, opacity: .9 });
  routes.forEach((way, index) => {
    const points = way.geometry.map(p => toLocal(p, origin));
    if (points.length < 4) return;
    const bridge = way.tags?.bridge === "yes";
    const railY = points.map(p => groundHeightAt(p[0],p[1]) + (bridge ? 5.2 : .18));
    [ -0.72, 0.72 ].forEach(offset => {
      const railPoints = points.map((p,i) => {
        const a=points[Math.max(0,i-1)],b=points[Math.min(points.length-1,i+1)];
        const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1;
        return new THREE.Vector3(p[0]-dz/len*offset,railY[i],p[1]+dx/len*offset);
      });
      const line = new THREE.Line(new THREE.BufferGeometry().setFromPoints(railPoints),railMaterial);
      group.add(line);
    });
    if (index % 2 === 0 && points.length > 8) {
      const train = new THREE.Group();
      const body = new THREE.Mesh(new THREE.BoxGeometry(2.75,3.05,18),new THREE.MeshStandardMaterial({color:"#d5d9d8",roughness:.34,metalness:.28,clearcoat:.5}));
      body.position.y=1.9;body.castShadow=true;train.add(body);
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.79,.32,17.8),new THREE.MeshStandardMaterial({color:index%4===0?"#176b9c":"#247b68",roughness:.5,metalness:.12}));
      stripe.position.y=1.28;train.add(stripe);
      const glass = new THREE.MeshStandardMaterial({color:"#20343e",roughness:.16,metalness:.2,clearcoat:1});
      for(const side of [-1,1]) for(let n=0;n<6;n++){
        const window=new THREE.Mesh(new THREE.BoxGeometry(.045,1.02,1.72),glass);
        window.position.set(side*1.38,2.08,6.7-n*2.42);train.add(window);
      }
      const frontGlass=new THREE.Mesh(new THREE.BoxGeometry(2.1,1.02,.06),glass);
      frontGlass.position.set(0,2.55,9.04);train.add(frontGlass);
      const headlight=new THREE.Mesh(new THREE.BoxGeometry(.28,.16,.05),new THREE.MeshStandardMaterial({color:"#fff1ce",emissive:"#ffe4a9",emissiveIntensity:1.2}));
      headlight.position.set(-.88,.95,9.05);train.add(headlight);
      const headlight2=headlight.clone();headlight2.position.x=.88;train.add(headlight2);
      group.add(train);
      trains.push({mesh:train,points,segment:Math.floor(seeded(index+11)*(points.length-1)),t:seeded(index+21),speed:9+seeded(index+31)*4,bridge});
    }
  });
  return {
    count: trains.length,
    update(dt) {
      trains.forEach(train=>{
        train.t += dt*train.speed/Math.max(1,train.points.length*2.4);
        if(train.t>=1){train.t=0;train.segment=(train.segment+1)%(train.points.length-1);}
        const a=train.points[train.segment],b=train.points[train.segment+1];if(!a||!b)return;
        const x=a[0]+(b[0]-a[0])*train.t,z=a[1]+(b[1]-a[1])*train.t;
        train.mesh.position.set(x,groundHeightAt(x,z)+(train.bridge?5.2:.18),z);
        train.mesh.rotation.y=Math.atan2(b[0]-a[0],b[1]-a[1]);
      });
    }
  };
}

function addOSMStreetObjects(scene,elements,origin,groundHeightAt=()=>0){
  const objects={tree:[],lamp:[],signal:[]};
  for(const e of elements){
    if(e.type!=="node"||!Number.isFinite(e.lat)||!Number.isFinite(e.lon))continue;
    const tags=e.tags||{};let kind=null;
    if(tags.natural==="tree")kind="tree";
    else if(tags.highway==="street_lamp")kind="lamp";
    else if(tags.highway==="traffic_signals")kind="signal";
    if(!kind||objects[kind].length>=({tree:1000,lamp:650,signal:350}[kind]))continue;
    const [x,z]=toLocal({lat:e.lat,lon:e.lon},origin);
    objects[kind].push({x,z,y:groundHeightAt(x,z)});
  }
  const dummy=new THREE.Object3D(),group=new THREE.Group();scene.add(group);
  const add=(items,geometry,material,place)=>{if(!items.length)return;const mesh=new THREE.InstancedMesh(geometry,material,items.length);items.forEach((p,i)=>{place(p,dummy);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});mesh.instanceMatrix.needsUpdate=true;group.add(mesh);};
  const trunkMat=new THREE.MeshStandardMaterial({color:"#65513e",roughness:1});
  const leafMat=new THREE.MeshStandardMaterial({color:"#52764d",roughness:1});
  add(objects.tree,new THREE.CylinderGeometry(.12,.18,2.1,6),trunkMat,(p,d)=>d.position.set(p.x,p.y+1.05,p.z));
  add(objects.tree,new THREE.IcosahedronGeometry(1.05,1),leafMat,(p,d)=>{d.position.set(p.x,p.y+2.65,p.z);d.scale.set(1.05,1.3,1.05);});
  const poleMat=new THREE.MeshStandardMaterial({color:"#424a47",metalness:.5,roughness:.6});
  const lampMat=new THREE.MeshStandardMaterial({color:"#f4e5bd",emissive:"#e8d39c",emissiveIntensity:.6});
  add(objects.lamp,new THREE.CylinderGeometry(.045,.07,5.2,7),poleMat,(p,d)=>d.position.set(p.x,p.y+2.6,p.z));
  add(objects.lamp,new THREE.BoxGeometry(.95,.07,.07),poleMat,(p,d)=>d.position.set(p.x+.42,p.y+5.05,p.z));
  add(objects.lamp,new THREE.BoxGeometry(.48,.14,.24),lampMat,(p,d)=>d.position.set(p.x+.82,p.y+4.95,p.z));
  const signalMat=new THREE.MeshStandardMaterial({color:"#343b3d",roughness:.7});
  add(objects.signal,new THREE.CylinderGeometry(.045,.065,3.1,6),poleMat,(p,d)=>d.position.set(p.x,p.y+1.55,p.z));
  add(objects.signal,new THREE.BoxGeometry(.38,.82,.3),signalMat,(p,d)=>d.position.set(p.x,p.y+2.9,p.z));
  return {treeCount:objects.tree.length,lampCount:objects.lamp.length,signalCount:objects.signal.length};
}

function addTransitFeatures(scene,elements,origin,groundHeightAt=()=>0){
  const features=[];
  for(const element of elements){
    const tags=element.tags||{};let kind=null,point=null;
    if(element.type==="node"){
      if(tags.railway==="subway_entrance")kind="subway";
      else if(tags.railway==="station"||tags.public_transport==="station")kind="station";
      else if(tags.highway==="bus_stop"||tags.amenity==="bus_station")kind="bus";
      if(kind)point=toLocal({lat:element.lat,lon:element.lon},origin);
    }else if(element.type==="way"&&(tags.railway==="station"||tags.railway==="halt"||tags.building==="train_station")){
      const geometry=element.geometry||[];
      if(geometry.length){const center=geometry.reduce((sum,p)=>({lat:sum.lat+p.lat/geometry.length,lon:sum.lon+p.lon/geometry.length}),{lat:0,lon:0});point=toLocal(center,origin);kind="station";}
    }
    if(kind&&point&&!features.some(f=>f.kind===kind&&Math.hypot(f.x-point[0],f.z-point[1])<18))features.push({kind,x:point[0],z:point[1]});
  }
  if(!features.length)return 0;
  const group=new THREE.Group();scene.add(group);const dummy=new THREE.Object3D();
  const add=(items,geometry,material,place)=>{if(!items.length)return;const mesh=new THREE.InstancedMesh(geometry,material,items.length);items.forEach((f,i)=>{place(f,groundHeightAt(f.x,f.z),dummy);dummy.updateMatrix();mesh.setMatrixAt(i,dummy.matrix);});mesh.instanceMatrix.needsUpdate=true;group.add(mesh);};
  const subway=features.filter(f=>f.kind==="subway"),stations=features.filter(f=>f.kind==="station"),buses=features.filter(f=>f.kind==="bus");
  const glass=new THREE.MeshPhysicalMaterial({color:"#819ba2",roughness:.24,metalness:.12,transparent:true,opacity:.55});
  const roof=new THREE.MeshStandardMaterial({color:"#46545a",metalness:.25,roughness:.6});
  const sign=new THREE.MeshStandardMaterial({color:"#24604f",emissive:"#153c30",emissiveIntensity:.2});
  const shelter=new THREE.MeshPhysicalMaterial({color:"#9aafb1",roughness:.3,transparent:true,opacity:.5});
  add(subway,new THREE.BoxGeometry(2.8,1.65,2.1),glass,(f,y,d)=>d.position.set(f.x,y+.85,f.z));
  add(subway,new THREE.BoxGeometry(3.05,.16,2.35),roof,(f,y,d)=>d.position.set(f.x,y+1.72,f.z));
  add(subway,new THREE.BoxGeometry(1.25,.34,.08),sign,(f,y,d)=>d.position.set(f.x,y+2.02,f.z+1.05));
  add(stations,new THREE.BoxGeometry(3.8,2.5,3.2),glass,(f,y,d)=>d.position.set(f.x,y+1.25,f.z));
  add(stations,new THREE.BoxGeometry(4.1,.2,3.5),roof,(f,y,d)=>d.position.set(f.x,y+2.6,f.z));
  add(buses,new THREE.BoxGeometry(2.5,1.8,.12),shelter,(f,y,d)=>d.position.set(f.x,y+.95,f.z));
  add(buses,new THREE.BoxGeometry(2.8,.14,1.2),roof,(f,y,d)=>d.position.set(f.x,y+1.9,f.z));
  return features.length;
}

function addKoiToPond(scene, polygon, mobileQuality, seed) {
  if (polygon.length < 4 || polygonArea(polygon) < 24) return null;
  const minX=Math.min(...polygon.map(p=>p[0])),maxX=Math.max(...polygon.map(p=>p[0]));
  const minZ=Math.min(...polygon.map(p=>p[1])),maxZ=Math.max(...polygon.map(p=>p[1]));
  const center=[polygon.reduce((s,p)=>s+p[0],0)/polygon.length,polygon.reduce((s,p)=>s+p[1],0)/polygon.length];
  const fishCount=mobileQuality?2:4, group=new THREE.Group();scene.add(group);
  const bodyGeo=new THREE.SphereGeometry(1,10,8);
  const white=new THREE.MeshStandardMaterial({color:"#f4eee0",roughness:.32});
  const orange=new THREE.MeshStandardMaterial({color:"#d66b35",roughness:.38});
  const black=new THREE.MeshStandardMaterial({color:"#242b2c",roughness:.4});
  const fish=[];
  for(let i=0;i<fishCount;i++){
    const root=new THREE.Group();
    const body=new THREE.Mesh(bodyGeo,white);body.scale.set(.62,.2,.25);root.add(body);
    const patch=new THREE.Mesh(bodyGeo,i%3===0?black:orange);patch.scale.set(.25,.205,.252);patch.position.x=.18;root.add(patch);
    const tail=new THREE.Mesh(new THREE.ConeGeometry(.18,.36,5),white);tail.rotation.z=Math.PI/2;tail.position.x=-.48;root.add(tail);
    const fin=new THREE.Mesh(new THREE.ConeGeometry(.1,.24,5),orange);fin.rotation.z=-Math.PI/2;fin.position.set(-.12,.12,0);root.add(fin);
    group.add(root);
    fish.push({root,phase:i*2.4,radius:.22+((i+seed)%4)*.12,speed:.22+((i+seed)%3)*.08});
  }
  return {
    update(dt,time){
      fish.forEach(f=>{
        const a=time*.0002*f.speed+f.phase;
        let x=center[0]+Math.cos(a)*(maxX-minX)*f.radius;
        let z=center[1]+Math.sin(a*1.17)*(maxZ-minZ)*f.radius;
        if(!pointInPolygon([x,z],polygon)){x=center[0]+Math.cos(a)*2;z=center[1]+Math.sin(a)*2;}
        f.root.position.set(x,.13+Math.sin(time*.002+f.phase)*.035,z);
        f.root.rotation.y=-Math.atan2(Math.cos(a*1.17),-Math.sin(a));
      });
    }
  };
}
function addPaperLanterns(parent, records, mobileQuality) {
  const count=Math.min(records.length, mobileQuality?5:12);
  if(!count)return;
  const wood=new THREE.MeshStandardMaterial({color:"#40352b",roughness:.9});
  const paper=new THREE.MeshPhysicalMaterial({color:"#f3dfb9",roughness:.82,transmission:.58,thickness:.12,transparent:true,opacity:.88,emissive:"#9a6330",emissiveIntensity:.12,side:THREE.DoubleSide});
  const glow=new THREE.MeshBasicMaterial({color:"#ffd99b"});
  for(let i=0;i<count;i++){
    const p=records[Math.floor(i*records.length/count)];
    const root=new THREE.Group();root.position.set(p.x,p.y,p.z);
    const post=new THREE.Mesh(new THREE.CylinderGeometry(.045,.065,1.25,6),wood);post.position.y=.62;root.add(post);
    const body=new THREE.Mesh(new THREE.CylinderGeometry(.34,.34,.66,8,1,true),paper);body.position.y=1.52;root.add(body);
    const top=new THREE.Mesh(new THREE.ConeGeometry(.43,.2,8),wood);top.position.y=1.98;root.add(top);
    const cap=new THREE.Mesh(new THREE.CylinderGeometry(.08,.08,.12,6),wood);cap.position.y=2.12;root.add(cap);
    const inner=new THREE.Mesh(new THREE.SphereGeometry(.13,8,6),glow);inner.position.y=1.52;root.add(inner);
    if(i<(mobileQuality?2:5)){const light=new THREE.PointLight(0xffc77f,.5,7,2);light.position.y=1.5;light.userData.nightOnly=true;light.userData.nightIntensity=1.1;root.add(light);}
    parent.add(root);
  }
}
export async function buildCity(scene, location, signal, status) {
  const mobileQuality = window.matchMedia?.('(max-width: 760px), (pointer: coarse)').matches ?? false;
  const latSpan = .0032, lonSpan = .0038 / Math.max(.25, Math.cos(location.lat * Math.PI / 180));
  const bbox = [location.lat - latSpan, location.lon - lonSpan, location.lat + latSpan, location.lon + lonSpan].join(",");
  const query = `[out:json][timeout:25];(way["building"](${bbox});way["building:part"](${bbox});way["highway"](${bbox});way["leisure"~"park|garden|playground|pitch|recreation_ground"](${bbox});way["landuse"~"grass|meadow|forest|orchard|village_green|farmland"](${bbox});way["natural"~"wood|scrub|grassland|water"](${bbox});way["waterway"~"river|stream|canal|riverbank"](${bbox});way["water"](${bbox});way["railway"~"station|halt|tram_stop|subway|rail|light_rail|tram"](${bbox});node["railway"~"subway_entrance|station|halt"](${bbox});node["natural"="tree"](${bbox});node["public_transport"="station"](${bbox});node["highway"~"street_lamp|bus_stop|traffic_signals"](${bbox});node["amenity"="bus_station"](${bbox}););out body geom;`;
  const isSeoul = location.lat >= 36.86 && location.lat <= 38.32 && location.lon >= 126.23 && location.lon <= 127.86;
  let data;
  let seoulMap = null;
  if (isSeoul) {
    const [mapResult, osmResult] = await Promise.allSettled([
      loadSeoulMap(scene, location, signal, status, { mobileQuality }),
      fetchOverpass(query, signal)
    ]);
    if (signal.aborted) return null;
    if (mapResult.status === "fulfilled") seoulMap = mapResult.value;
    if (osmResult.status === "fulfilled") data = osmResult.value;
    if (seoulMap) {
      const roadsData = (data?.elements || []).filter(w => w.tags?.highway);
      const k = Math.cos(location.lat * Math.PI / 180);
      const near = w => Math.min(...(w.geometry || []).map(p =>
        ((p.lon - location.lon) * k) ** 2 + (p.lat - location.lat) ** 2));
      const byNear = list => [...list].sort((a, b) => near(a) - near(b));
      const widths = { motorway: 15, trunk: 13, primary: 11, secondary: 9, tertiary: 7, residential: 6.2, unclassified: 5.5, service: 4.2, living_street: 5, pedestrian: 4.5, footway: 2.1, path: 1.8, cycleway: 2.4 };
      const roads = byNear(roadsData).slice(0, mobileQuality ? 280 : 850).map(w => ({
        points: (w.geometry || []).map(p => toLocal(p, location)),
        width: widths[w.tags.highway] || 5.8,
        kind: w.tags.highway
      })).filter(r => r.points.length >= 2 && !["footway", "path", "pedestrian", "cycleway"].includes(r.kind));
      const transitCount=addTransitFeatures(scene,data?.elements||[],location,seoulMap.groundHeightAt);
      const trafficSimulation = addStreetLife(scene, roads, seoulMap.groundHeightAt, mobileQuality);
      const railSimulation = addRailTransit(scene,data?.elements||[],location,seoulMap.groundHeightAt);
      const simulation = { update(dt,time) { trafficSimulation.update(dt,time); railSimulation.update(dt); } };
      return { ...seoulMap, mobileQuality, roads, simulation, transitCount: transitCount + railSimulation.count, roadCount: roads.length };
    }
  }
  if (!data) {
    data = await fetchOverpass(query, signal);
  }
  if (signal.aborted) return null;
  status?.("도시 형태와 건축물 구성 중");
  const ways = (data.elements || []).filter(element => element.type === "way"), roadsData = ways.filter(w => w.tags?.highway);
  const k = Math.cos(location.lat * Math.PI / 180);
  const near = w => Math.min(...(w.geometry || []).map(p =>
    ((p.lon - location.lon) * k) ** 2 + (p.lat - location.lat) ** 2));
  const byNear = list => [...list].sort((a, b) => near(a) - near(b));
  const partWays = ways.filter(w => w.tags?.["building:part"] && w.tags["building:part"] !== "no");
  const partCenters = partWays.map(w => {
    const pts = (w.geometry || []).map(p => toLocal(p, location));
    return pts.length ? [pts.reduce((s, p) => s + p[0], 0) / pts.length,
      pts.reduce((s, p) => s + p[1], 0) / pts.length] : null;
  }).filter(Boolean);
  const buildingOutlines = ways.filter(w => w.tags?.building && !w.tags?.["building:part"]);
  // If detailed parts exist inside an outline, render those instead of stacking a duplicate parent shell.
  const parentOutlines = buildingOutlines.filter(w => {
    const polygon = (w.geometry || []).map(p => toLocal(p, location));
    return !partCenters.some(center => pointInPolygon(center, polygon));
  });
  const buildingData = [...partWays, ...parentOutlines];
  const ground = new THREE.Group(), parks = new THREE.Group(), architecture = new THREE.Group();
  scene.add(ground, parks, architecture);
  const roads = [], buildings = [];
  byNear(roadsData).slice(0, mobileQuality ? 280 : 850).forEach(w => addRoad(w, location, roads, ground));
  ways.filter(w => w.tags?.leisure || w.tags?.landuse || w.tags?.natural === "wood").slice(0, mobileQuality ? 40 : 120).forEach(w => addPark(w, location, parks));
  byNear(buildingData).slice(0, mobileQuality ? 320 : 1000).forEach((w, i) => addBuilding(w, location, i, buildings, architecture));
  const mappedObjects=addOSMStreetObjects(scene,data.elements||[],location);
  if(mappedObjects.treeCount<50)addTrees(scene, roads, parks, buildings, mobileQuality);
  const transitCount=addTransitFeatures(scene,data.elements||[],location);
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(2000, 2000),
    new THREE.MeshStandardMaterial({ color: "#aeb6c4", roughness: 1 })
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -.05;
  ground.add(floor);
  const terrainInfo = { hasElevation: false };
  const trafficSimulation = addStreetLife(scene, roads, undefined, mobileQuality);
  const railSimulation = addRailTransit(scene,data.elements||[],location);
  const simulation = { update(dt,time) { trafficSimulation.update(dt,time); railSimulation.update(dt); } };
  const water = ways.filter(w => w.tags?.natural === "water" || w.tags?.water || w.tags?.waterway);
  const koiSimulations=[];
  water.slice(0, mobileQuality ? 5 : 24).forEach((w, waterIndex) => {
    const pts = (w.geometry || []).map(p => toLocal(p, location));
    if (pts.length < 3) return;
    const koi=addKoiToPond(scene,pts,mobileQuality,waterIndex);
    if(koi)koiSimulations.push(koi);
    const waterMaterial = new THREE.MeshPhysicalMaterial({
      color: "#477f91", roughness: .12, metalness: .08, clearcoat: 1,
      clearcoatRoughness: .08, transmission: mobileQuality ? .12 : .34,
      thickness: .8, ior: 1.333, transparent: true, opacity: .94,
      side: THREE.DoubleSide
    });
    waterMaterial.userData.animatedWater = true;
    waterMaterial.onBeforeCompile = shader => {
      shader.uniforms.uTime = { value: 0 };
      shader.vertexShader = "uniform float uTime;\\n" + shader.vertexShader;
      shader.vertexShader = shader.vertexShader.replace("#include <begin_vertex>", `
        #include <begin_vertex>
        transformed.z += sin(position.x * .075 + uTime * 1.2) * .055 + cos(position.y * .12 - uTime * .8) * .03;
      `);
      shader.fragmentShader = "uniform float uTime;\\n" + shader.fragmentShader;
      shader.fragmentShader = shader.fragmentShader.replace("#include <color_fragment>", `
        #include <color_fragment>
        float glint = sin(vViewPosition.x * .13 + uTime) * cos(vViewPosition.y * .16 - uTime * 1.2);
        float caustic = sin(vViewPosition.x * .22 + uTime * 1.8) * sin(vViewPosition.y * .19 - uTime * 1.3);
        diffuseColor.rgb *= .95 + glint * .045 + abs(caustic) * .035;
      `);
      waterMaterial.userData.waterShader = shader;
    };
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shapeFrom(pts)), waterMaterial);
    mesh.rotation.x = -Math.PI / 2; mesh.position.y = .035; scene.add(mesh);
    scene.userData.waterMaterials ||= []; scene.userData.waterMaterials.push(waterMaterial);
  });
  const baseUpdate=simulation.update;
  simulation.update=(dt,time)=>{baseUpdate(dt,time);koiSimulations.forEach(k=>k.update(dt,time));};
  return { roads, buildings, simulation, terrainInfo, transitCount, buildingCount: Math.min(buildingData.length, 1000), roadCount: roads.length, parkCount: parks.children.length, ground, parks, architecture };
}
