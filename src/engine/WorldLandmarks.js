import * as THREE from "three";

function add(g, geo, color, x, y, z) {
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: .7 }));
  m.position.set(x, y, z); g.add(m); return m;
}
const box = (w, h, d) => new THREE.BoxGeometry(w, h, d);
const cyl = (a, b, h, n) => new THREE.CylinderGeometry(a, b, h, n);
const pyramid = (r, h) => new THREE.ConeGeometry(r * Math.SQRT2, h, 4).rotateY(Math.PI / 4);

function bigBen(g) {
  add(g, box(12, 60, 12), "#c2a46e", 0, 30, 0);
  add(g, box(14, 14, 14), "#d0b47c", 0, 66, 0);
  [[0, 7.1, 0], [7.1, 0, Math.PI / 2], [0, -7.1, Math.PI], [-7.1, 0, -Math.PI / 2]].forEach(([x, z, r]) =>
    add(g, new THREE.CircleGeometry(4.5, 32), "#f4eedb", x, 66, z).rotation.y = r);
  add(g, box(11, 9, 11), "#b5975f", 0, 77.5, 0);
  add(g, pyramid(6.5, 15), "#4b5650", 0, 89.5, 0);
}
function tokyoTower(g) {
  const levels = [[40, 0], [20, 80], [10, 150], [4, 250], [1, 333]];
  levels.slice(1).forEach(([w, y], i) => {
    const [pw, py] = levels[i];
    const geo = new THREE.CylinderGeometry(w * 1.414, pw * 1.414, y - py, 4, 6, true).rotateY(Math.PI / 4);
    add(g, geo, i % 2 ? "#f2f2ee" : "#e2542a", 0, (y + py) / 2, 0).material.wireframe = true;
    add(g, cyl(w * .12, pw * .12, y - py, 8), i % 2 ? "#f2f2ee" : "#e2542a", 0, (y + py) / 2, 0);
  });
  add(g, box(32, 10, 32), "#f2f2ee", 0, 125, 0);
}
function empire(g) {
  [[60, 40, 0, 25], [44, 32, 25, 90], [34, 26, 115, 165], [24, 18, 280, 40], [12, 10, 320, 23]].forEach(([w, d, y, h]) =>
    add(g, box(w, h, d), "#cfc6b4", 0, y + h / 2, 0));
  add(g, cyl(1, 3, 40, 8), "#9aa0a6", 0, 363, 0);
  for (let x = -14; x <= 14; x += 4) add(g, box(1, 250, 27), "#5d6670", x, 155, 0);
}
function arc(g) {
  [-16, 16].forEach(x => add(g, box(13, 30, 22), "#d8ccb0", x, 15, 0));
  add(g, box(45, 16, 22), "#d8ccb0", 0, 38, 0);
  add(g, box(47, 4, 24), "#c6b99c", 0, 48, 0);
}
const LIST = [[51.50073, -.12463, bigBen], [35.65858, 139.74543, tokyoTower],
  [40.74844, -73.98566, empire], [48.87379, 2.29504, arc]];

function localPosition(lat, lon, at) {
  return [
    (lon - at.lon) * 111320 * Math.cos(at.lat * Math.PI / 180),
    -(lat - at.lat) * 110574
  ];
}
export function isWorldLandmarkNear(x, z, at, radius = 40) {
  return LIST.some(([lat, lon]) => {
    const [lx, lz] = localPosition(lat, lon, at);
    return Math.hypot(x - lx, z - lz) < radius;
  });
}
export function addWorldLandmarks(scene, at, groundHeightAt = () => 0) {
  LIST.forEach(([lat, lon, make]) => {
    const [x, z] = localPosition(lat, lon, at);
    if (Math.hypot(x, z) > 1200) return;
    const g = new THREE.Group(); make(g);
    g.position.set(x, groundHeightAt(x, z), z); scene.add(g);
  });
}
