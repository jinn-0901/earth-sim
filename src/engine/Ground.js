import * as THREE from "three";

// 단색 바닥에 월드 좌표 기준 질감을 입힘: 어두운 면은 아스팔트, 밝은 면은 보도블록
export function textureGround(scene) {
  const done = new Set(), hsl = {};
  scene.traverse(o => {
    const m = o.material;
    if (!o.isMesh || !m?.isMeshStandardMaterial || m.map || m.transparent || done.has(m)) return;
    o.geometry.computeBoundingBox();
    const size = o.geometry.boundingBox.getSize(new THREE.Vector3());
    const flat = size.y < .5 || (o.geometry.type === "PlaneGeometry" && size.x > 50);
    m.color.getHSL(hsl);
    if (!flat || hsl.s > .25 || size.x + size.z + size.y < 8) return;
    done.add(m);
    const paving = hsl.l > .3;
    m.onBeforeCompile = shader => {
      shader.vertexShader = "varying vec3 vGround;\n" + shader.vertexShader.replace(
        "#include <project_vertex>",
        "vec4 gp = vec4(transformed,1.);\n#ifdef USE_INSTANCING\ngp = instanceMatrix*gp;\n#endif\nvGround=(modelMatrix*gp).xyz;\n#include <project_vertex>");
      shader.fragmentShader = `varying vec3 vGround;
        float gh(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
        float gn(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
          return mix(mix(gh(i),gh(i+vec2(1,0)),f.x),mix(gh(i+vec2(0,1)),gh(i+1.),f.x),f.y);}
      ` + shader.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
        vec2 w=vGround.xz;
        float fade=1.-smoothstep(12.,60.,length(vViewPosition));
        float shade=.82+.3*gn(w*.35)+(gn(w*14.)-.5)*.55*fade;
        ${paving ? `vec2 c=fract(w/vec2(.6,.3)+vec2(step(1.,mod(w.y/.3,2.))*.5,0.));
        shade*=1.-.22*fade*(1.-step(.04,c.x)*step(.08,c.y));
        shade+=(gh(floor(w/vec2(.6,.3)))-.5)*.14;` : `shade+=step(.93,gh(floor(w*30.)))*.45*fade;`}
        diffuseColor.rgb*=shade;`);
    };
    m.customProgramCacheKey = () => "ground" + paving;
    m.needsUpdate = true;
  });
}
