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
function addBuilding(way, origin, index, buildings, architecture) {
  let pts = (way.geometry || []).map(p => toLocal(p, origin));
  if (pts.length > 2 && Math.hypot(pts[0][0] - pts.at(-1)[0], pts[0][1] - pts.at(-1)[1]) < .2) pts.pop();
  if (pts.length < 4 || pts.length > 80) return;
  const area = polygonArea(pts);
  if (area < 14 || area > 18000) return;
  const tags = way.tags || {}, type = category(tags);
  const bounds = pts.reduce((b, p) => ({
    minX: Math.min(b.minX, p[0]), maxX: Math.max(b.maxX, p[0]),
    minZ: Math.min(b.minZ, p[1]), maxZ: Math.max(b.maxZ, p[1])
  }), { minX: Infinity, maxX: -Infinity, minZ: Infinity, maxZ: -Infinity });
  const width = bounds.maxX - bounds.minX, depth = bounds.maxZ - bounds.minZ;
  const levelsTag = Number(tags["building:levels"]), taggedHeight = parseFloat(tags.height);
  const defaultLevels = type === "residential" ? 1 + Math.floor(seeded(index) * 2)
    : type === "apartment" ? 4 + Math.floor(seeded(index + 3) * 10)
    : type === "industrial" ? 1 + Math.floor(seeded(index + 4) * 2)
    : type === "civic" ? 2 + Math.floor(seeded(index + 8) * 4)
    : 2 + Math.floor(seeded(index + 5) * 7);
  const floors = clamp(Number.isFinite(levelsTag) && levelsTag > 0 ? levelsTag : defaultLevels, 1, 32);
  const height = clamp(Number.isFinite(taggedHeight) && taggedHeight > 3 ? taggedHeight : floors * 3.15, 3.4, 105);
  const base = type === "commercial" ? .3 : .12;
  const colorTag = tags["building:colour"] || tags.colour;
  const color = colorTag && /^#[0-9a-f]{3,8}$/i.test(colorTag) ? colorTag : palettes[type][Math.floor(seeded(index + 1) * palettes[type].length)];
  const wallMat = new THREE.MeshStandardMaterial({ color, roughness: type === "commercial" ? .56 : .82, metalness: type === "commercial" ? .16 : .025 });
  const shape = shapeFrom(pts);
  const wallGeo = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 1 });
  wallGeo.rotateX(-Math.PI / 2);
  const wall = new THREE.Mesh(wallGeo, wallMat);
  wall.position.y = base; wall.castShadow = true; wall.receiveShadow = true; architecture.add(wall);

  const roofColor = tags["roof:colour"] || (type === "residential" ? "#71685c" : "#626b6b");
  const roofMat = new THREE.MeshStandardMaterial({ color: roofColor, roughness: .9, side: THREE.DoubleSide });
  const roofGeo = new THREE.ShapeGeometry(shape); roofGeo.rotateX(-Math.PI / 2);
  const roof = new THREE.Mesh(roofGeo, roofMat); roof.position.y = height + base + .035; roof.receiveShadow = true; architecture.add(roof);

  const center = pts.reduce((v, p) => [v[0] + p[0] / pts.length, v[1] + p[1] / pts.length], [0, 0]);
  const detail = new THREE.Group(); architecture.add(detail);
  const trimColor = type === "industrial" ? "#737b78" : "#e0dbcf";
  const trimMat = new THREE.MeshStandardMaterial({ color: trimColor, roughness: .72, metalness: .08 });
  const darkTrim = new THREE.MeshStandardMaterial({ color: "#555d5d", roughness: .7, metalness: .12 });
  const glassColor = type === "commercial" ? "#344f5b" : type === "apartment" ? "#526c70" : "#617174";
  const glass = new THREE.MeshPhysicalMaterial({ color: glassColor, roughness: .19, metalness: .2, clearcoat: 1, clearcoatRoughness: .12 });
  const frameMat = new THREE.MeshStandardMaterial({ color: type === "commercial" ? "#687879" : "#ded8ca", roughness: .65, metalness: .1 });
  const windowGeo = new THREE.BoxGeometry(1, 1, .1);
  const frameGeo = new THREE.BoxGeometry(1.14, 1.18, .13);
  const windows = [], frames = [];
  const floorCount = Math.max(1, Math.min(30, Math.floor((height - .35) / 3.15)));
  const isGlassTower = type === "commercial" && height > 18;
  const spacing = type === "industrial" ? 5.8 : type === "commercial" ? 2.8 : type === "apartment" ? 3.35 : 4.1;
  for (let edge = 0; edge < pts.length; edge++) {
    const a = pts[edge], b = pts[(edge + 1) % pts.length];
    const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    if (len < 4) continue;
    const count = Math.max(1, Math.min(24, Math.floor(len / spacing)));
    const angle = Math.atan2(-dx, dz);
    const nx = -dz / len, nz = dx / len;
    for (let floor = 0; floor < floorCount; floor++) {
      const y = base + 1.05 + floor * 3.15;
      for (let j = 0; j < count; j++) {
        const t = (j + .5) / count, x = a[0] + dx * t, z = a[1] + dz * t;
        const ww = Math.min(type === "commercial" ? 2.2 : 1.7, len / count * .58);
        const wh = type === "industrial" ? 1.2 : floor === 0 ? 1.75 : 1.48;
        const balcony = type === "apartment" && floors >= 4 && floor > 0 && seeded(index * 97 + edge * 23 + j * 7 + floor) > .57;
        windows.push({ x, y, z, angle, w: ww, h: wh });
        if (balcony) {
          const rail = new THREE.Mesh(new THREE.BoxGeometry(ww * .92, .055, .48), frameMat);
          rail.position.set(x + nx * .48, y - .58, z + nz * .48); rail.rotation.y = angle; detail.add(rail);
          const slab = new THREE.Mesh(new THREE.BoxGeometry(ww * 1.02, .09, .62), darkTrim);
          slab.position.set(x + nx * .31, y - .84, z + nz * .31); slab.rotation.y = angle; slab.castShadow = true; detail.add(slab);
          for (let post = -1; post <= 1; post++) {
            const upright = new THREE.Mesh(new THREE.BoxGeometry(.045, .34, .045), frameMat);
            upright.position.set(x + nx * .48 + Math.cos(angle) * post * ww * .38, y - .72, z + nz * .48 + Math.sin(angle) * post * ww * .38);
            detail.add(upright);
          }
        }
      }
    }
    // Subtle vertical facade piers create real wall depth and break the flat-box appearance.
    if (type !== "industrial" && len > 8) {
      const pierCount = Math.max(2, Math.floor(len / (type === "commercial" ? 7.5 : 10)));
      for (let p = 0; p <= pierCount; p++) {
        const t = p / pierCount, x = a[0] + dx * t, z = a[1] + dz * t;
        const pier = new THREE.Mesh(new THREE.BoxGeometry(.16, height, .22), trimMat);
        pier.position.set(x + nx * .07, base + height / 2, z + nz * .07);
        pier.rotation.y = angle; pier.castShadow = true; detail.add(pier);
      }
    }
    // Horizontal slab edges and shadow reveals separate storeys.
    if (floors > 1 && type !== "industrial") {
      const band = new THREE.Mesh(new THREE.BoxGeometry(len, .11, .19), trimMat);
      band.position.set((a[0] + b[0]) / 2 + nx * .035, base + height - .12, (a[1] + b[1]) / 2 + nz * .035);
      band.rotation.y = angle; detail.add(band);
      for (let floor = 1; floor < floorCount; floor++) {
        const sill = new THREE.Mesh(new THREE.BoxGeometry(len, .065, .13), darkTrim);
        sill.position.set((a[0] + b[0]) / 2 + nx * .055, base + floor * 3.15, (a[1] + b[1]) / 2 + nz * .055);
        sill.rotation.y = angle; detail.add(sill);
      }
    }
  }
  if (windows.length) {
    const winMesh = new THREE.InstancedMesh(windowGeo, glass, windows.length);
    const frameMesh = new THREE.InstancedMesh(frameGeo, frameMat, windows.length);
    const dummy = new THREE.Object3D();
    windows.forEach((w, i) => {
      dummy.position.set(w.x, w.y, w.z); dummy.rotation.set(0, w.angle, 0); dummy.scale.set(w.w, w.h, 1); dummy.updateMatrix(); winMesh.setMatrixAt(i, dummy.matrix);
      dummy.position.set(w.x, w.y, w.z); dummy.scale.set(w.w + .12, w.h + .12, 1); dummy.updateMatrix(); frameMesh.setMatrixAt(i, dummy.matrix);
    });
    winMesh.instanceMatrix.needsUpdate = true; frameMesh.instanceMatrix.needsUpdate = true;
    architecture.add(frameMesh, winMesh);
  }

  // Roof parapets, mechanical equipment and occasional pitched roofs.
  const roofGroup = new THREE.Group(); roofGroup.position.y = height + base; architecture.add(roofGroup);
  const parapet = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: .42, bevelEnabled: false }), trimMat);
  parapet.rotateX(-Math.PI / 2); roofGroup.add(parapet);
  if (type === "residential" && height < 9 && Math.min(width, depth) > 5) {
    const ridge = new THREE.Mesh(new THREE.ConeGeometry(Math.max(width, depth) * .43, Math.min(width, depth) * .34, 4),
      new THREE.MeshStandardMaterial({ color: roofColor, roughness: .96 }));
    ridge.rotation.y = Math.PI / 4;
    ridge.scale.set(1, 1, Math.min(1, Math.max(.35, depth / Math.max(width, depth))));
    ridge.position.set(center[0], height + base + Math.min(width, depth) * .13, center[1]);
    architecture.add(ridge);
  } else {
    const hvacCount = type === "industrial" ? 5 : type === "commercial" ? 4 : 1 + Math.floor(seeded(index + 10) * 3);
    for (let k = 0; k < hvacCount; k++) {
      const sx = Math.max(.8, Math.min(3.2, width * .13)), sz = Math.max(.8, Math.min(2.8, depth * .13));
      const unit = new THREE.Mesh(new THREE.BoxGeometry(sx, .75 + seeded(index + k) * .55, sz), darkTrim);
      unit.position.set(bounds.minX + width * (.25 + seeded(index + k * 2) * .5), height + base + .4, bounds.minZ + depth * (.25 + seeded(index + k * 3) * .5));
      unit.castShadow = true; architecture.add(unit);
    }
  }
  // A heavier ground-floor plinth gives larger buildings a convincing street-level base.
  if (floors >= 3 && type !== "industrial") {
    const plinth = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 1.05, bevelEnabled: false }), darkTrim);
    plinth.rotateX(-Math.PI / 2); plinth.position.y = base; plinth.castShadow = true; architecture.add(plinth);
  }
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
