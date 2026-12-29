import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

const V = THREE.Vector3, UP = new V(0, 1, 0);
let seed = 1;
let latitude = 37;
export const setLatitude = lat => { latitude = lat; };
const rnd = (a = 0, b = 1) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); };

// 가지가 갈라질수록 가늘어지는 느티나무형 가로수
function treeGeometry(variant, leafCount) {
  seed = 11 + variant * 97;
  const wood = [], tips = [];
  const grow = (from, dir, len, r, depth) => {
    const to = from.clone().addScaledVector(dir, len);
    const g = new THREE.CylinderGeometry(r * .65, r, len, depth > 2 ? 8 : 4, 1, true);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir));
    const mid = from.clone().add(to).multiplyScalar(.5);
    wood.push(g.translate(mid.x, mid.y, mid.z));
    if (depth < 3) tips.push(to);
    if (depth === 0) return;
    for (let i = 0; i < 3; i++) {
      const a = i * 2.09 + rnd(-.5, .5);
      const d = dir.clone().multiplyScalar(.9)
        .add(new V(Math.cos(a) * .75, rnd(.05, .45), Math.sin(a) * .75)).normalize();
      grow(to, d, len * rnd(.68, .82), r * .6, depth - 1);
    }
  };
  grow(new V(), UP.clone(), 2.3, .19, 4);
  const leaves = [];
  for (let i = 0; i < leafCount; i++) {
    const t = tips[Math.floor(rnd() * tips.length)];
    leaves.push(new THREE.PlaneGeometry(.22, .14)
      .rotateX(rnd(-1.2, 1.2)).rotateY(rnd(0, 6.28))
      .translate(t.x + rnd(-.35, .35), t.y + rnd(-.3, .3), t.z + rnd(-.35, .35)));
  }
  return { wood: mergeGeometries(wood), leaves: leaves.length ? mergeGeometries(leaves) : null };
}

export function plantTrees(parent, records) {
  if (!records.length) return;
  const mobile = window.matchMedia?.("(pointer: coarse)").matches;
  let month = new Date().getMonth() + 1;
  if (latitude < 0) month = (month + 5) % 12 + 1;
  const season = Math.abs(latitude) < 23.5 ? "summer"
    : month >= 3 && month <= 5 ? "spring" : month >= 6 && month <= 8 ? "summer"
    : month >= 9 && month <= 11 ? "autumn" : "winter";
  const count = { spring: 700, summer: 1300, autumn: 900, winter: 0 }[season] * (mobile ? .5 : 1);
  const colors = { spring: ["#9cc36b"], summer: ["#3f7a38"], autumn: ["#d99a2b", "#b8502a"], winter: [] }[season];
  const bark = new THREE.MeshStandardMaterial({ color: "#5a4a3d", roughness: 1 });
  const o = new THREE.Object3D();
  [0, 1, 2].forEach(v => {
    const list = records.filter((_, i) => i % 3 === v);
    if (!list.length) return;
    const { wood, leaves } = treeGeometry(v, count);
    const meshes = [new THREE.InstancedMesh(wood, bark, list.length)];
    if (leaves) meshes.push(new THREE.InstancedMesh(leaves, new THREE.MeshStandardMaterial({
      color: colors[v % colors.length], side: THREE.DoubleSide, roughness: .9
    }), list.length));
    list.forEach((p, i) => {
      o.position.set(p.x, p.y || 0, p.z); o.rotation.set(0, i * 2.4, 0);
      o.scale.setScalar(.85 + (i * 37 % 10) / 35); o.updateMatrix();
      meshes.forEach(m => m.setMatrixAt(i, o.matrix));
    });
    meshes.forEach(m => { m.castShadow = !mobile; m.computeBoundingSphere(); parent.add(m); });
  });
}

const phys = (color, extra) => new THREE.MeshPhysicalMaterial({ color, ...extra });
const M = {
  glass: phys("#1c2b36", { metalness: .6, roughness: .08 }),
  tire: phys("#141517", { roughness: .95 }),
  alloy: phys("#c3c8cc", { metalness: .9, roughness: .25 }),
  trim: phys("#202326", { roughness: .6 }),
  head: phys("#fff6dd", { emissive: "#fff0c0", emissiveIntensity: .8 }),
  tail: phys("#b3201a", { emissive: "#c01810", emissiveIntensity: .6 })
};
const cache = new Map();

// 옆모습을 그려 폭 방향으로 밀어낸 둥근 차체 (앞 = +z)
function profile(points, width, bevel = .08) {
  const s = new THREE.Shape(points.map(([z, y]) => new THREE.Vector2(z, y)));
  return new THREE.ExtrudeGeometry(s, {
    depth: width - bevel * 2, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 3
  }).translate(0, 0, -(width - bevel * 2) / 2).rotateY(-Math.PI / 2);
}
function build(parts) {
  const groups = new Map();
  parts.forEach(([geo, mat]) => {
    if (!groups.has(mat)) groups.set(mat, []);
    groups.get(mat).push(geo.index ? geo.toNonIndexed() : geo);
  });
  const root = new THREE.Group();
  groups.forEach((list, mat) => {
    const m = new THREE.Mesh(mergeGeometries(list), mat); m.castShadow = true; root.add(m);
  });
  return root;
}
const box = (w, h, d, x, y, z) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
function wheels(parts, half, radius, axles) {
  [-half, half].forEach(x => axles.forEach(z => {
    const disc = (r, w) => new THREE.CylinderGeometry(r, r, w, 20).rotateZ(Math.PI / 2).translate(x, radius, z);
    parts.push([disc(radius, .24), M.tire], [disc(radius * .62, .26), M.alloy], [disc(radius * .16, .28), M.trim]);
  }));
}

export function makeCar(color, variant = 0) {
  const key = `car${color}${variant}`;
  if (!cache.has(key)) {
    const paint = phys(color, { metalness: .5, roughness: .28, clearcoat: 1, clearcoatRoughness: .08 });
    const roof = variant ? 1.78 : 1.52, back = variant ? -2.0 : -1.25;
    const parts = [
      [profile([[-2.3, .42], [2.2, .42], [2.35, .7], [2.15, .92], [1.0, 1.05], [-1.5, 1.08], [-2.3, .98]], 1.9), paint],
      [profile([[back - .25, 1.02], [1.05, 1.0], [.35, roof - .06], [back + .2, roof - .06]], 1.72, .05), M.glass],
      [profile([[back + .15, roof - .08], [.45, roof - .08], [.25, roof + .04], [back + .3, roof + .04]], 1.66, .05), paint],
      [box(1.92, .2, 4.3, 0, .45, 0), M.trim],
      [box(.09, roof - 1.05, .1, .86, (roof + 1) / 2, -.35), paint],
      [box(.09, roof - 1.05, .1, -.86, (roof + 1) / 2, -.35), paint]
    ];
    [-.62, .62].forEach(x => parts.push(
      [box(.46, .11, .08, x, .78, 2.4), M.head], [box(.5, .12, .08, x, .86, -2.36), M.tail],
      [box(.2, .13, .24, x * 1.66, 1.13, .85), paint]));
    wheels(parts, .84, .36, [-1.45, 1.45]);
    cache.set(key, build(parts));
  }
  const c = cache.get(key).clone(); c.scale.setScalar(.82); return c;
}

export function makeCityBus(color = "#1f5fa8") {
  const key = `bus${color}`;
  if (!cache.has(key)) {
    const paint = phys(color, { metalness: .3, roughness: .35, clearcoat: .8 });
    const white = phys("#e9ecee", { roughness: .4, clearcoat: .6 });
    const parts = [
      [profile([[-5.2, .5], [5.2, .5], [5.3, 1.3], [5.15, 3.05], [4.8, 3.2], [-5.2, 3.2]], 2.5, .12), paint],
      [box(2.3, .22, 9.6, 0, 3.4, -.2), white],
      [box(2.3, 1.45, .08, 0, 2.15, 5.36), M.glass],
      [box(2.1, .9, .08, 0, 2.4, -5.34), M.glass],
      [box(2.53, .12, 10.2, 0, 1.45, 0), white],
      [box(1.5, .3, .1, 0, 3.0, 5.3), M.trim]
    ];
    for (let i = 0; i < 7; i++) [-1.27, 1.27].forEach(x =>
      parts.push([box(.05, .95, 1.2, x, 2.3, 3.9 - i * 1.35), M.glass]));
    [4.0, -.4].forEach(z => parts.push([box(.06, 1.9, 1.0, -1.28, 1.5, z), M.glass]));
    [-.85, .85].forEach(x => parts.push(
      [box(.4, .14, .08, x, .95, 5.38), M.head], [box(.25, .35, .08, x, 1.2, -5.34), M.tail]));
    wheels(parts, 1.18, .5, [-3.3, 3.4]);
    cache.set(key, build(parts));
  }
  const c = cache.get(key).clone(); c.scale.setScalar(.85); return c;
}
export function makeShelter() {
  const steel = phys("#3b4248", { metalness: .7, roughness: .35 });
  const pane = phys("#bfe0ee", { transparent: true, opacity: .28, roughness: .05, depthWrite: false });
  const wood = phys("#a9744a", { roughness: .7 });
  const sign = phys("#1769c2", { emissive: "#1769c2", emissiveIntensity: .35 });
  return build([
    [box(3.6, .1, 1.5, 0, 2.55, 0), steel],
    [box(.08, 2.5, .08, -1.7, 1.25, -.6), steel],
    [box(.08, 2.5, .08, 1.7, 1.25, -.6), steel],
    [box(3.3, 1.8, .03, 0, 1.35, -.62), pane],
    [box(.03, 1.8, 1.0, -1.7, 1.35, -.1), pane],
    [box(2.2, .08, .4, 0, .5, -.35), wood],
    [box(.08, .46, .3, -.9, .25, -.35), steel],
    [box(.08, .46, .3, .9, .25, -.35), steel],
    [box(.07, 2.8, .07, 2.15, 1.4, .5), steel],
    [box(.5, .6, .06, 2.15, 2.6, .5), sign]
  ]);
}
