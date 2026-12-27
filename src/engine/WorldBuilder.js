import * as THREE from "three";

const OVERPASS = "https://overpass-api.de/api/interpreter";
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
function addRoad(way, origin, roads, ground) {
  const pts = (way.geometry || []).map(p => toLocal(p, origin));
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
function storefront(seed) {
  const pair = canvasPair(), [a, e] = pair;
  const names = ["카페 온", "24시 편의점", "김밥천국", "서울약국", "치킨 & 맥주", "꽃집 봄", "분식", "베이커리"];
  const colors = ["#1f8a5b", "#d9480f", "#1864ab", "#c2255c", "#f2f2f2"];
  a.fillStyle = "#34302e"; a.fillRect(0, 0, 512, 512); e.fillStyle = "#000"; e.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 4; i++) {
    const x = i * 128, c = colors[(i + seed) % colors.length];
    [a, e].forEach(g => {
      g.fillStyle = c; g.fillRect(x + 4, 20, 120, 100);
      g.fillStyle = c === "#f2f2f2" ? "#222" : "#fff"; g.textAlign = "center"; g.textBaseline = "middle";
      g.font = "bold 40px sans-serif"; g.fillText(names[(i + seed * 3) % names.length], x + 64, 72, 110);
    });
    e.fillStyle = "#d9a25a"; e.fillRect(x + 10, 150, 108, 350);
    e.fillStyle = "#6b4523"; for (let k = 0; k < 4; k++) e.fillRect(x + 18 + k * 26, 340 - seeded(k + i + seed) * 90, 18, 160);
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
function addBuilding(way, origin, index, buildings, architecture) {
  const pts = (way.geometry || []).map(p => toLocal(p, origin));
  if (pts.length > 2 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < .2) pts.pop();
  if (pts.length < 3 || pts.length > 120) return;
  const area = polygonArea(pts);
  if (area < 14 || area > 40000) return;
  const tags = way.tags || {}, type = category(tags), m = materials();
  if (!palettes[type]) return;
  const levels = parseFloat(tags["building:levels"]), tagged = parseFloat(tags.height);
  const guess = type === "commercial" ? 5 + Math.floor(seeded(index) * 10) : type === "apartment" ? 8 + Math.floor(seeded(index) * 10) : 2 + Math.floor(seeded(index) * 4);
  const height = clamp(tagged > 3 ? tagged : (levels > 0 ? levels : guess) * 3.15, 4.5, 250);
  const style = height > 30 || type === "commercial" ? m.glass : seeded(index + 2) < .5 ? m.brick : m.stone;
  const ground = Math.min(4, height), offset = Math.floor(seeded(index + 7) * 8) * 3;
  walls(pts, 0, ground, offset, ground, m.shops[index % 3], architecture);
  if (height > ground) walls(pts, ground, height, offset, 25.2, style[index % 2], architecture);
  const shape = shapeFrom(pts);
  const roofGeo = new THREE.ShapeGeometry(shape); roofGeo.rotateX(-Math.PI / 2);
  const roof = new THREE.Mesh(roofGeo, m.snow); roof.position.y = height + .05; architecture.add(roof);
  // 1층 위 처마와 옥상 설비로 입체감을 줍니다.
  pts.forEach((a, i) => {
    const b = pts[(i + 1) % pts.length], len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    [[ground, .25, .7], [height + .3, .6, .35]].forEach(([y, h, d]) => {
      const box = new THREE.Mesh(new THREE.BoxGeometry(len, h, d), m.trim);
      box.position.set((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2);
      box.rotation.y = Math.atan2(a[1] - b[1], b[0] - a[0]);
      architecture.add(box);
    });
  });
  buildings.push(pts);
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
function addTrees(scene, roads, parks, buildings) {
  const treeGroup = new THREE.Group(); scene.add(treeGroup);
  const trunkGeo = new THREE.CylinderGeometry(.13, .2, 2.1, 6);
  const leafGeo = new THREE.IcosahedronGeometry(1.15, 1);
  const trunkMat = new THREE.MeshStandardMaterial({ color: "#65513e", roughness: 1 });
  const leafMats = ["#496d4c", "#587b50", "#71845a", "#3f6849"].map(color => new THREE.MeshStandardMaterial({ color, roughness: 1 }));
  const trunks = new THREE.InstancedMesh(trunkGeo, trunkMat, 600);
  const crowns = leafMats.map(m => new THREE.InstancedMesh(leafGeo, m, 150));
  const dummy = new THREE.Object3D(); let ti = 0, ci = [0, 0, 0, 0];
  const blocked = p => buildings.some(poly => pointInPolygon(p, poly));
  const pointInPolygon = (p, poly) => {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0] - a[0]) * (p[1] - a[1]) / (b[1] - a[1]) + a[0]) inside = !inside;
    }
    return inside;
  };
  const place = (x, z, scale, variant) => {
    if (ti >= 600 || blocked([x, z])) return;
    const h = 2.1 * scale;
    dummy.position.set(x, h / 2, z); dummy.scale.setScalar(scale); dummy.updateMatrix(); trunks.setMatrixAt(ti++, dummy.matrix);
    const mesh = crowns[variant], n = ci[variant]++;
    if (n < 150) { dummy.position.set(x, h + 1.05 * scale, z); dummy.scale.set(scale, scale * (1.05 + seeded(ti) * .3), scale); dummy.updateMatrix(); mesh.setMatrixAt(n, dummy.matrix); }
  };
  roads.forEach((road, r) => {
    if (road.width > 11 || ["motorway", "trunk", "primary"].includes(road.kind)) return;
    road.points.forEach((p, i) => {
      if (i % 2) return;
      const a = road.points[Math.max(0, i - 1)], b = road.points[Math.min(road.points.length - 1, i + 1)];
      const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
      const side = r % 2 ? 1 : -1, offset = road.width / 2 + 3.8;
      place(p[0] - dz / len * offset * side, p[1] + dx / len * offset * side, .8 + seeded(r * 100 + i) * .45, (r + i) % 4);
    });
  });
  trunks.count = ti; trunks.instanceMatrix.needsUpdate = true; treeGroup.add(trunks);
  crowns.forEach((m, i) => { m.count = ci[i]; m.instanceMatrix.needsUpdate = true; treeGroup.add(m); });
}

async function addTerrain(scene, location, signal) {
  const rows = 9, cols = 9, span = 0.018;
  const points = [];
  for (let z = 0; z < rows; z++) for (let x = 0; x < cols; x++) {
    const lat = location.lat + (0.5 - z / (rows - 1)) * span;
    const lon = location.lon + (x / (cols - 1) - 0.5) * span / Math.max(.25, Math.cos(location.lat * Math.PI / 180));
    points.push(lat.toFixed(5) + "," + lon.toFixed(5));
  }
  let heights = null;
  try {
    const url = "https://api.opentopodata.org/v1/srtm30m?locations=" + points.join("|");
    const response = await fetch(url, { signal });
    if (response.ok) {
      const data = await response.json();
      if (data.results?.length === points.length) heights = data.results.map(v => Number.isFinite(v.elevation) ? v.elevation : null);
    }
  } catch (e) {
    if (e.name === "AbortError") throw e;
  }
  const valid = (heights || []).filter(Number.isFinite);
  const base = valid.length ? valid.reduce((a, b) => a + b, 0) / valid.length : 25;
  const min = valid.length ? Math.min(...valid) : base;
  const max = valid.length ? Math.max(...valid) : base;
  const width = 4200, depth = 4200, segments = 112;
  const values = heights || points.map((_, i) => {
    const x = i % cols, z = Math.floor(i / cols), edge = Math.min(x, z, cols - 1 - x, rows - 1 - z);
    return base + Math.max(0, 3 - edge) * 2.4;
  });
  const sample = (gx, gz) => {
    const x = clamp(gx, 0, cols - 1), z = clamp(gz, 0, rows - 1);
    const x0 = Math.floor(x), z0 = Math.floor(z), x1 = Math.min(cols - 1, x0 + 1), z1 = Math.min(rows - 1, z0 + 1);
    const tx = x - x0, tz = z - z0;
    const at = (xx, zz) => Number.isFinite(values[zz * cols + xx]) ? values[zz * cols + xx] : base;
    const a = at(x0,z0) * (1-tx) + at(x1,z0) * tx;
    const b = at(x0,z1) * (1-tx) + at(x1,z1) * tx;
    return (a * (1-tz) + b * tz) - base;
  };
  const geo = new THREE.PlaneGeometry(width, depth, segments, segments);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const gx = (pos.getX(i) / width + .5) * (cols - 1);
    const gz = (pos.getZ(i) / depth + .5) * (rows - 1);
    pos.setY(i, sample(gx, gz));
  }
  geo.computeVertexNormals();
  const terrainMat = new THREE.MeshStandardMaterial({ color: "#78816c", roughness: 1, metalness: 0 });
  const terrain = new THREE.Mesh(geo, terrainMat);
  terrain.position.y = -0.18;
  terrain.receiveShadow = true;
  scene.add(terrain);
  const geology = new THREE.Group();
  const colors = ["#68775f", "#7d866e", "#8b8a73"];
  for (let i = 0; i < 3; i++) {
    const contour = new THREE.Mesh(
      new THREE.PlaneGeometry(width * (1 - i * .12), depth * (1 - i * .12), 56, 56),
      new THREE.MeshStandardMaterial({ color: colors[i], roughness: 1, transparent: true, opacity: .12, wireframe: false })
    );
    contour.rotation.x = -Math.PI / 2;
    contour.position.y = -1.5 - i * .35;
    geology.add(contour);
  }
  scene.add(geology);
  return { terrain, elevationRange: max - min, hasElevation: Boolean(heights) };
}
function makeCar(color) {
  const car = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({ color, roughness: .38, metalness: .24 });
  const glassMat = new THREE.MeshPhysicalMaterial({ color: "#263b43", roughness: .16, metalness: .22, clearcoat: 1 });
  const tireMat = new THREE.MeshStandardMaterial({ color: "#171a1b", roughness: .98 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.05,.68,4.15), bodyMat);
  body.position.y=.72; body.castShadow=true; car.add(body);
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.68,.78,2.15), glassMat);
  cabin.position.set(0,1.36,-.12); cabin.castShadow=true; car.add(cabin);
  const bumperMat = new THREE.MeshStandardMaterial({color:"#aeb4b2",metalness:.65,roughness:.38});
  [-1,1].forEach(side=>{
    [-1.35,1.35].forEach(z=>{
      const wheel=new THREE.Mesh(new THREE.CylinderGeometry(.39,.39,.2,12),tireMat);
      wheel.rotation.z=Math.PI/2;wheel.position.set(side*.99,.39,z);car.add(wheel);
    });
  });
  const headMat = new THREE.MeshStandardMaterial({color:"#fff0c8",emissive:"#ffe3a0",emissiveIntensity:1.2});
  [-.68,.68].forEach(x=>{
    const lamp=new THREE.Mesh(new THREE.BoxGeometry(.38,.18,.08),headMat);
    lamp.position.set(x,.83,2.1);car.add(lamp);
  });
  const bumper=new THREE.Mesh(new THREE.BoxGeometry(1.9,.16,.12),bumperMat);bumper.position.set(0,.48,2.12);car.add(bumper);
  return car;
}
function addStreetLife(scene, roads) {
  const life = new THREE.Group(); scene.add(life);
  const cars = [], people = [];
  const carColors = ["#b9b8ad","#a64f3e","#344b59","#d1b46d","#e0e0d8","#3e5149"];
  const candidates = roads.filter(r => r.width >= 4.5 && r.points.length > 3);
  candidates.forEach((road, index) => {
    if (index % 3 !== 0 || road.kind === "motorway") return;
    const car = makeCar(carColors[index % carColors.length]);
    const route = road.points;
    const segment = Math.min(route.length - 2, Math.floor(seeded(index + 19) * (route.length - 1)));
    car.position.set(route[segment][0], .12, route[segment][1]);
    life.add(car);
    cars.push({ mesh: car, route, segment, t: seeded(index + 43), speed: 2.4 + seeded(index + 67) * 2.1, direction: index % 2 ? 1 : -1 });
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
      if (i % 11 !== 0 || people.length >= 95) return;
      const a=road.points[Math.max(0,i-1)],b=road.points[Math.min(road.points.length-1,i+1)];
      const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1;
      const side=(i+ri)%2?1:-1,off=road.width/2+2.5;
      const person=makePerson(people.length);
      person.position.set(p[0]-dz/len*off*side,0,p[1]+dx/len*off*side);
      person.rotation.y=Math.atan2(dx,dz);
      life.add(person);
      people.push({mesh:person,phase:seeded(i+ri*19)*Math.PI*2,origin:person.position.clone(),walk:1.2+seeded(i+ri)*.5});
    });
  });
  const lamps = new THREE.Group();
  const poleMat=new THREE.MeshStandardMaterial({color:"#424a47",metalness:.55,roughness:.55});
  const lampMat=new THREE.MeshStandardMaterial({color:"#f4e5bd",emissive:"#e8d39c",emissiveIntensity:.55});
  candidates.forEach((road,ri)=>{
    if(ri%4!==0)return;
    road.points.forEach((p,i)=>{
      if(i%9!==0)return;
      const a=road.points[Math.max(0,i-1)],b=road.points[Math.min(road.points.length-1,i+1)];
      const dx=b[0]-a[0],dz=b[1]-a[1],len=Math.hypot(dx,dz)||1;
      const side=ri%2?1:-1,off=road.width/2+3.4;
      const x=p[0]-dz/len*off*side,z=p[1]+dx/len*off*side;
      const pole=new THREE.Mesh(new THREE.CylinderGeometry(.045,.07,5.4,7),poleMat);pole.position.set(x,2.7,z);pole.castShadow=true;lamps.add(pole);
      const arm=new THREE.Mesh(new THREE.BoxGeometry(.8,.07,.07),poleMat);arm.position.set(x+side*.34,5.2,z);lamps.add(arm);
      const light=new THREE.Mesh(new THREE.BoxGeometry(.42,.12,.2),lampMat);light.position.set(x+side*.68,5.1,z);lamps.add(light);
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
        car.mesh.position.set(a[0]+(b[0]-a[0])*t,.12,a[1]+(b[1]-a[1])*t);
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

export async function buildCity(scene, location, signal, status) {
  const latSpan = .0062, lonSpan = .0072 / Math.max(.25, Math.cos(location.lat * Math.PI / 180));
  const bbox = [location.lat - latSpan, location.lon - lonSpan, location.lat + latSpan, location.lon + lonSpan].join(",");
  const query = `[out:json][timeout:45];(way["building"](${bbox});way["highway"](${bbox});way["leisure"~"park|garden|playground|pitch|recreation_ground"](${bbox});way["landuse"~"grass|meadow|forest|orchard|village_green|farmland"](${bbox});way["natural"~"wood|scrub|grassland|water"](${bbox});way["waterway"~"river|stream|canal|riverbank"](${bbox});way["water"](${bbox}););out body geom;`;
  const response = await fetch(OVERPASS, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: "data=" + encodeURIComponent(query), signal });
  if (!response.ok) throw new Error("지도 데이터 서버에 연결하지 못했습니다.");
  const data = await response.json();
  if (signal.aborted) return null;
  status?.("도시 형태와 건축물 구성 중");
  const ways = data.elements || [], roadsData = ways.filter(w => w.tags?.highway), buildingData = ways.filter(w => w.tags?.building);
  const ground = new THREE.Group(), parks = new THREE.Group(), architecture = new THREE.Group();
  scene.add(ground, parks, architecture);
  const roads = [], buildings = [];
  roadsData.slice(0, 850).forEach(w => addRoad(w, location, roads, ground));
  ways.filter(w => w.tags?.leisure || w.tags?.landuse || w.tags?.natural === "wood").slice(0, 120).forEach(w => addPark(w, location, parks));
  buildingData.slice(0, 1000).forEach((w, i) => addBuilding(w, location, i, buildings, architecture));
  addTrees(scene, roads, parks, buildings);
  const terrainInfo = await addTerrain(scene, location, signal);
  if (signal.aborted) return null;
  const simulation = addStreetLife(scene, roads);
  const water = ways.filter(w => w.tags?.natural === "water" || w.tags?.water || w.tags?.waterway);
  water.slice(0, 100).forEach(w => {
    const pts = (w.geometry || []).map(p => toLocal(p, location));
    if (pts.length < 3) return;
    const mesh = new THREE.Mesh(new THREE.ShapeGeometry(shapeFrom(pts)), new THREE.MeshPhysicalMaterial({ color: "#477f91", roughness: .22, metalness: .12, transparent: true, opacity: .94, side: THREE.DoubleSide }));
    mesh.rotation.x = -Math.PI / 2; mesh.position.y = .035; scene.add(mesh);
  });
  return { roads, buildings, simulation, terrainInfo, buildingCount: Math.min(buildingData.length, 1000), roadCount: roads.length, parkCount: parks.children.length, ground, parks, architecture };
}
