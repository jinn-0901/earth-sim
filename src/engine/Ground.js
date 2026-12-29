import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";

const url = id => `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${id}/${id}_diff_1k.jpg`;
const loader = new THREE.TextureLoader();
const load = id => loader.loadAsync(url(id)).then(t => {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}).catch(() => { console.warn("질감 로딩 실패:", id); return null; });

// 월드 좌표로 사진을 입힘 (UV가 없어도 적용)
function patch(m, key, tex, uv, code) {
  m.onBeforeCompile = shader => {
    shader.uniforms.photo = { value: tex };
    shader.vertexShader = "varying vec3 vW;\n" + shader.vertexShader.replace("#include <project_vertex>",
      "vec4 wp=vec4(transformed,1.);\n#ifdef USE_INSTANCING\nwp=instanceMatrix*wp;\n#endif\nvW=(modelMatrix*wp).xyz;\n#include <project_vertex>");
    shader.fragmentShader = "uniform sampler2D photo;varying vec3 vW;\n" + shader.fragmentShader.replace(
      "#include <map_fragment>", `#include <map_fragment>\nvec3 p=texture2D(photo,${uv}).rgb;\n${code}`);
  };
  m.customProgramCacheKey = () => key;
  m.needsUpdate = true;
}

export async function textureGround(scene, renderer) {
  if (renderer) {
    const pmrem = new THREE.PMREMGenerator(renderer);
    scene.environment = pmrem.fromScene(new RoomEnvironment(), .04).texture;
    scene.environmentIntensity = .3;
    pmrem.dispose();
  }
  const [asphalt, paving, brick, concrete] = await Promise.all(
    ["asphalt_02", "concrete_pavement", "red_brick_03", "concrete_wall_008"].map(load));
  const done = new Set(), hsl = {};
  scene.traverse(o => {
    const m = o.material;
    if (!o.isMesh || !m?.isMeshStandardMaterial || m.transparent || done.has(m)) return;
    done.add(m);
    if (m.map && m.emissiveMap) {          // 건물 외벽
      const isBrick = done.size % 2;
      const tex = isBrick ? brick : concrete;
      if (tex) patch(m, "wall" + isBrick, tex, "vec2(vW.x+vW.z,vW.y)/2.5",
        "float wall=smoothstep(.12,.4,dot(diffuseColor.rgb,vec3(.33)));\n" +
        "diffuseColor.rgb*=mix(vec3(1.),p/max(dot(p,vec3(.33)),.2)*(.55+dot(p,vec3(.33))),wall);");
      return;
    }
    if (m.map) return;
    o.geometry.computeBoundingBox();
    const size = o.geometry.boundingBox.getSize(new THREE.Vector3());
    const flat = size.y < .5 || (o.geometry.type === "PlaneGeometry" && size.x > 50);
    m.color.getHSL(hsl);
    if (!flat || hsl.s > .25 || hsl.l > .75 || size.x + size.z < 8) return;   // 차선은 제외
    const road = hsl.l < .25;
    const tex = road ? asphalt : paving;
    if (!tex) return;
    m.color.set("#ffffff"); m.roughness = road ? .85 : .95;
    patch(m, road ? "road" : "walk", tex, road ? "vW.xz/3." : "vW.xz/2.",
      `diffuseColor.rgb=p*${road ? ".85" : "1.1"};`);
  });
}
