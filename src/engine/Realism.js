import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { SSAOPass } from "three/examples/jsm/postprocessing/SSAOPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";

export function createRealism(scene, renderer, camera, city, mobile) {
  city.architecture?.traverse(o => { const m = o.material; if (m?.map && m.emissiveMap) { m.bumpMap = m.map; m.bumpScale = 2; m.needsUpdate = true; } });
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
