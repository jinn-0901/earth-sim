import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { SSAOPass } from "three/examples/jsm/postprocessing/SSAOPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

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
  const trim = [], mullions = [], lanterns = [];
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

  });
  instances(scene, new THREE.BoxGeometry(1.9, .14, .28), mat("#d9d2c4"), trim);
  instances(scene, new THREE.BoxGeometry(.1, 1, .2), mat("#9aa7b5", { metalness: .7, roughness: .3 }), mullions);
  instances(scene, new THREE.SphereGeometry(.22, 10, 8), mat("#ffe2b0", { emissive: "#ff8a30", emissiveIntensity: .8 }), lanterns);

}
export function createRealism(scene, renderer, camera, city, mobile) {
  city.architecture?.traverse(o => { const m = o.material; if (m?.map && m.emissiveMap) { m.bumpMap = m.map; m.bumpScale = 2; m.needsUpdate = true; } });
  detailBuildings(scene, city.buildings || []);
  const sun = scene.getObjectByName("world-sun");
  if (sun) { renderer.shadowMap.enabled = !mobile; renderer.shadowMap.type = THREE.PCFSoftShadowMap; sun.castShadow = true;
    sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048); sun.shadow.bias = -.0004;
    Object.assign(sun.shadow.camera, { left: -70, right: 70, top: 70, bottom: -70, near: 1, far: 500 }); sun.shadow.camera.updateProjectionMatrix(); scene.add(sun.target); }
  const size = renderer.getSize(new THREE.Vector2()), now = new THREE.Vector2(), composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  if (!mobile) { const ao = new SSAOPass(scene, camera, size.x, size.y); ao.kernelRadius = .8; ao.minDistance = .00002; ao.maxDistance = .001; composer.addPass(ao); }
  composer.addPass(new UnrealBloomPass(size.clone(), .15, .3, .95));
  composer.addPass(new OutputPass());
  return { render(focus) { if (sun) { sun.position.set(focus.x - 90, 130, focus.z + 55); sun.target.position.copy(focus); }
    renderer.getSize(now); if (!now.equals(size)) { size.copy(now); composer.setSize(size.x, size.y); } composer.render(); }, dispose() { composer.dispose(); } };
}
