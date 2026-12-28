import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { SSAOPass } from "three/examples/jsm/postprocessing/SSAOPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

const V = THREE.Vector3, UP = new V(0, 1, 0);
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: .8, ...extra });
const inside = (x, z, p) => p.reduce((hit, a, i) => {
  const b = p[(i + 1) % p.length];
  return (a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] ? !hit : hit;
}, false);
function instances(scene, geometry, material, records) {
  if (!records.length || !geometry) return;
  const mesh = new THREE.InstancedMesh(geometry, material, records.length), dummy = new THREE.Object3D();
  records.forEach((p, i) => {
    dummy.position.set(p.x, p.y, p.z); dummy.rotation.y = p.r || 0;
    dummy.scale.set(p.sx || 1, p.sy || 1, 1); dummy.updateMatrix(); mesh.setMatrixAt(i, dummy.matrix);
  });
  mesh.castShadow = mesh.receiveShadow = true; mesh.computeBoundingSphere(); scene.add(mesh);
}
function detailBuildings(scene, buildings) {
  const trim = [], mullions = [], lanterns = [], roof = [];
  (buildings || []).forEach(p => {
    if (!Array.isArray(p) || p.length < 3) return;
    const h = p.height || 9; let run = p.offset || 0;
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz), start = run;
      run += len; if (len < 2) return;
      let nx = -dz / len, nz = dx / len;
      if (inside((a[0] + b[0]) / 2 + nx * .3, (a[1] + b[1]) / 2 + nz * .3, p)) { nx = -nx; nz = -nz; }
      const r = Math.atan2(-dz, dx);
      for (let s = Math.ceil((start - 1.5) / 3) * 3 + 1.5; s < run; s += 3) {
        const d = s - start; if (d < 1 || d > len - 1) continue;
        const x = a[0] + dx * d / len + nx * .1, z = a[1] + dz * d / len + nz * .1;
        if (p.glass) mullions.push({ x, y: h / 2, z, r, sy: Math.max(1, h - 4) });
        else if (trim.length < 12000) for (let y = 5.6; y < Math.min(h - 1, 36) && trim.length < 12000; y += 3.15)
          trim.push({ x, y, z, r });
        if (lanterns.length < 350 && Math.abs(d % 6 - 3) < 1.5) lanterns.push({ x: x + nx * .5, y: 3, z: z + nz * .5 });
      }
    });
    if (h < 10 && p.length <= 8) {
      const cx = p.reduce((s, q) => s + q[0], 0) / p.length, cz = p.reduce((s, q) => s + q[1], 0) / p.length;
      p.forEach((a, i) => { const b = p[(i + 1) % p.length]; roof.push(a[0], h + .3, a[1], b[0], h + .3, b[1], cx, h + 2.4, cz); });
    }
  });
  instances(scene, new THREE.BoxGeometry(1.9, .14, .28), mat("#d9d2c4"), trim);
  instances(scene, new THREE.BoxGeometry(.1, 1, .2), mat("#9aa7b5", { metalness: .7, roughness: .3 }), mullions);
  instances(scene, new THREE.SphereGeometry(.22, 10, 8), mat("#ffe2b0", { emissive: "#ff8a30", emissiveIntensity: .8 }), lanterns);
  if (roof.length) {
    const canvas = document.createElement("canvas"); canvas.width = canvas.height = 128;
    const g = canvas.getContext("2d"); g.fillStyle = "#4a515c"; g.fillRect(0, 0, 128, 128); g.fillStyle = "#1d2128";
    for (let x = 0; x < 128; x += 16) g.fillRect(x, 0, 5, 128);
    for (let y = 0; y < 128; y += 32) g.fillRect(0, y, 128, 3);
    const tex = new THREE.CanvasTexture(canvas); tex.wrapS = tex.wrapT = THREE.RepeatWrapping; tex.colorSpace = THREE.SRGBColorSpace;
    const uv = []; for (let i = 0; i < roof.length; i += 3) uv.push(roof[i] / 3, roof[i + 2] / 3);
    const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(roof, 3));
    geo.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); geo.computeVertexNormals();
    const mesh = new THREE.Mesh(geo, mat("#fff", { map: tex, bumpMap: tex, side: THREE.DoubleSide })); mesh.castShadow = true; scene.add(mesh);
  }
}
function plantTrees(scene, roads, mobile) {
  const nodes = [{ p: new V() }], targets = Array.from({ length: 180 }, () => new V().randomDirection().multiplyScalar(Math.cbrt(Math.random()) * 2).add(new V(0, 4, 0)));
  for (let y = .35; y < 2.3; y += .35) nodes.push({ p: new V(0, y, 0), parent: nodes.at(-1) });
  for (let step = 0; step < 35; step++) {
    const pull = new Map();
    targets.forEach(t => { let best, d = 2; nodes.forEach(n => { const l = n.p.distanceTo(t); if (l < d) { d = l; best = n; } }); if (best) pull.set(best, (pull.get(best) || new V()).add(t.clone().sub(best.p).normalize())); });
    pull.forEach((dir, n) => nodes.push({ p: n.p.clone().addScaledVector(dir.normalize(), .3), parent: n }));
    for (let i = targets.length - 1; i >= 0; i--) if (nodes.some(n => n.p.distanceTo(targets[i]) < .45)) targets.splice(i, 1);
  }
  const barkParts = nodes.filter(n => n.parent).map(n => {
    const d = n.p.clone().sub(n.parent.p), radius = Math.max(.02, .18 - n.p.y * .032), geo = new THREE.CylinderGeometry(radius * .85, radius, d.length() * 1.1, 5);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize()));
    const c = n.p.clone().add(n.parent.p).multiplyScalar(.5); return geo.translate(c.x, c.y, c.z);
  });
  const bark = mergeGeometries(barkParts); barkParts.forEach(g => g.dispose());
  const leafParts = nodes.filter(n => n.p.y > 2.6).flatMap(n => Array.from({ length: 5 }, () => new THREE.CircleGeometry(.13, 5)
    .rotateX(Math.random() * 6).rotateY(Math.random() * 6).translate(n.p.x + (Math.random() - .5) * .5, n.p.y + (Math.random() - .5) * .5, n.p.z + (Math.random() - .5) * .5)));
  const leaves = mergeGeometries(leafParts); leafParts.forEach(g => g.dispose());
  const spots = [], cap = mobile ? 72 : 280;
  roads.forEach(road => road.points.slice(1).forEach((b, i) => {
    if (road.width < 4 || spots.length >= cap) return;
    const a = road.points[i], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
    for (let d = 6; d < len && spots.length < cap; d += mobile ? 24 : 14) {
      const off = road.width / 2 + 1.2; spots.push({ x: a[0] + dx * d / len - dz / len * off, y: 0, z: a[1] + dz * d / len + dx / len * off, r: Math.random() * 6 });
    }
  }));
  instances(scene, bark, mat("#4b3628"), spots);
  const month = new Date().getMonth(), color = month === 11 || month < 2 ? "#c6a36b" : month < 4 ? "#d8a5b0" : month < 9 ? "#4f8a45" : "#d9822b";
  instances(scene, leaves, mat(color, { side: THREE.DoubleSide }), spots);
}
export function createRealism(scene, renderer, camera, city, mobile) {
  city.architecture?.traverse(o => { const m = o.material; if (m?.map && m.emissiveMap) { m.bumpMap = m.map; m.bumpScale = 2; m.needsUpdate = true; } });
  detailBuildings(scene, city.buildings || []); plantTrees(scene, city.roads || [], mobile);
  const sun = scene.getObjectByName("world-sun");
  if (sun) { renderer.shadowMap.enabled = !mobile; renderer.shadowMap.type = THREE.PCFSoftShadowMap; sun.castShadow = true;
    sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048); sun.shadow.bias = -.0004;
    Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 500 }); sun.shadow.camera.updateProjectionMatrix(); scene.add(sun.target); }
  const size = renderer.getSize(new THREE.Vector2()), now = new THREE.Vector2(), composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  if (!mobile) { const ao = new SSAOPass(scene, camera, size.x, size.y); ao.kernelRadius = .8; ao.minDistance = .00002; ao.maxDistance = .001; composer.addPass(ao); }
  composer.addPass(new UnrealBloomPass(size.clone(), mobile ? .16 : .28, .35, .94));
  composer.addPass(new ShaderPass({ uniforms: { tDiffuse: { value: null } },
    vertexShader: "varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: "uniform sampler2D tDiffuse;varying vec2 v;void main(){vec4 c=texture2D(tDiffuse,v);c.rgb*=1.-.18*smoothstep(.35,.8,distance(v,vec2(.5)));gl_FragColor=c;}" }));
  composer.addPass(new OutputPass());
  return { render(focus) { if (sun) { sun.position.set(focus.x - 90, 130, focus.z + 55); sun.target.position.copy(focus); }
    renderer.getSize(now); if (!now.equals(size)) { size.copy(now); composer.setSize(size.x, size.y); } composer.render(); }, dispose() { composer.dispose(); } };
}
