import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

const loader = new GLTFLoader();
const cache = {};
let country = "kr";
export function setCountry({ lat, lon }) {
  country = lat > 33 && lat < 39 && lon > 124 && lon < 131 ? "kr"
    : lat > 30 && lat < 46 && lon >= 129 && lon < 146 ? "jp"
    : lat > 49 && lat < 61 && lon > -11 && lon < 2 ? "uk"
    : lat > 24 && lat < 50 && lon > -125 && lon < -66 ? "us" : "";
}
const load = name => cache[name] ||= loader
  .loadAsync(`${process.env.PUBLIC_URL}/models/cars/${name}.glb`)
  .then(g => g.scene);

// 임시 차량을 GLB 모델로 교체 (실패하면 그대로 둠). 길이 4.4m
export function upgradeBus(group) {
  load(country ? `${country}/bus` : "bus").then(src => {
    const model = src.clone(true), bounds = new THREE.Box3().setFromObject(model), size = bounds.getSize(new THREE.Vector3());
    const k = 10.5 / Math.max(size.x, size.z), pivot = new THREE.Group();
    model.scale.setScalar(k); model.position.y = -bounds.min.y * k; pivot.add(model);
    if (size.x > size.z) pivot.rotation.y = Math.PI / 2;
    group.clear(); group.scale.setScalar(1); group.add(pivot);
  }).catch(e => console.warn("버스 모델 로딩 실패", e));
}
export function upgradeCar(group, i) {
  const type = ["sedan", "suv", "taxi", "van"][i % 4];
  load(type === "taxi" && country ? `${country}/taxi` : type).then(src => {
    const model = src.clone(true);
    const bounds = new THREE.Box3().setFromObject(model);
    const size = bounds.getSize(new THREE.Vector3());
    const k = 4.4 / Math.max(size.x, size.z);
    model.scale.setScalar(k);
    model.position.y = -bounds.min.y * k;
    group.clear(); group.scale.setScalar(1); group.add(model);
  }).catch(e => console.warn("차량 모델 로딩 실패", e));
}

// 주차 차량과 정류장을 가장 가까운 도로 방향에 맞춤
export function snapToRoads(scene, roads) {
  scene.traverse(o => {
    if (!o.userData.snap) return;
    let best;
    roads.forEach(r => r.points.slice(1).forEach((b, i) => {
      const a = r.points[i], dx = b[0] - a[0], dz = b[1] - a[1];
      const t = THREE.MathUtils.clamp(((o.position.x - a[0]) * dx + (o.position.z - a[1]) * dz) / (dx * dx + dz * dz || 1), 0, 1);
      const x = a[0] + dx * t, z = a[1] + dz * t;
      const d = Math.hypot(o.position.x - x, o.position.z - z);
      if (!best || d < best.d) best = { d, x, z, dx, dz, width: r.width };
    }));
    if (!best || best.d > 25) return;
    const len = Math.hypot(best.dx, best.dz) || 1;
    let nx = -best.dz / len, nz = best.dx / len;
    if ((o.position.x - best.x) * nx + (o.position.z - best.z) * nz < 0) { nx = -nx; nz = -nz; }
    const off = best.width / 2 + (o.userData.snap === "car" ? -1.1 : 1.8);
    o.position.x = best.x + nx * off; o.position.z = best.z + nz * off;
    o.rotation.y = o.userData.snap === "car"
      ? Math.atan2(best.dx, best.dz) : Math.atan2(-nx, -nz);
  });
}
