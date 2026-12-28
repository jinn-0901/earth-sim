import * as THREE from "three";

const night = new THREE.Color("#3a4a78");
const dusk = new THREE.Color("#f0b38a");
const day = new THREE.Color("#a9d4f5");

export function createLighting(scene, renderer, location) {
  const sky = new THREE.Color();
  let last = -Infinity;
  renderer.domElement.style.filter = "none";

  return function update(time) {
    // 대략적인 현지 태양시 (경도 기준)
    const now = new Date();
    const hour = (now.getUTCHours() + now.getUTCMinutes() / 60 + location.lon / 15 + 24) % 24;
    const height = Math.sin((hour - 6) / 12 * Math.PI);
    const light = THREE.MathUtils.smoothstep(height, -.15, .35);
    if (light < .5) sky.lerpColors(night, dusk, light * 2);
    else sky.lerpColors(dusk, day, light * 2 - 1);

    scene.background = sky;
    scene.fog?.color.copy(sky);
    if (scene.fog?.isFogExp2) scene.fog.density = .0009;
    renderer.toneMappingExposure = 1.1;

    const refreshWindows = time - last > 2000;
    if (refreshWindows) last = time;
    scene.traverse(o => {
      if (o.isSky || o.name === "real-atmosphere-sky") o.visible = false;
      if (o.isHemisphereLight) {
        o.color.set("#dcebff"); o.groundColor.set("#a89880");
        o.intensity = 1.2 + light * 1.1;
      }
      if (o.isDirectionalLight) {
        const sun = o.name === "world-sun";
        o.color.set(light < .5 ? "#ffc09a" : "#fff4e2");
        o.intensity = sun ? .4 + light * 2.4 : .5 + light * .3;
      }
      if (refreshWindows && o.material?.emissiveMap)
        o.material.emissiveIntensity = THREE.MathUtils.lerp(.95, .08, light);
    });
  };
}
