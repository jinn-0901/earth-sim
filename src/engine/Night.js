import * as THREE from "three";

function glowTex() {
  const c = document.createElement("canvas"); c.width = c.height = 128;
  const g = c.getContext("2d"), r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, "#ffffff"); r.addColorStop(.35, "#ffffff66"); r.addColorStop(1, "#ffffff00");
  g.fillStyle = r; g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}
const inside = (x, z, p) => p.reduce((hit, a, i) => {
  const b = p[(i + 1) % p.length];
  return (a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] ? !hit : hit;
}, false);
function instanced(parent, geo, mat, list) {
  if (!list.length) return;
  const mesh = new THREE.InstancedMesh(geo, mat, list.length), o = new THREE.Object3D();
  list.forEach((it, i) => {
    o.position.set(it.x, it.y, it.z); o.rotation.set(0, it.r || 0, 0);
    o.scale.set(it.sx || 1, 1, it.sz || 1); o.updateMatrix(); mesh.setMatrixAt(i, o.matrix);
  });
  mesh.computeBoundingSphere(); parent.add(mesh);
}

export function createNight(scene, city, location) {
  const lights = new THREE.Group(), tex = glowTex();
  scene.add(lights);

  const dome = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, transparent: true, depthWrite: false, fog: false,
    uniforms: { alpha: { value: 0 } },
    vertexShader: "varying vec3 d;void main(){d=normalize(position);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}",
    fragmentShader: `uniform float alpha;varying vec3 d;
      void main(){float h=max(d.y,0.);
      vec3 c=mix(vec3(.23,.14,.17),vec3(.035,.06,.16),smoothstep(0.,.25,h));
      c=mix(c,vec3(.008,.012,.045),smoothstep(.25,.9,h));
      float s=fract(sin(dot(floor(d*260.),vec3(12.9,78.2,37.7)))*43758.5);
      c+=step(.9975,s)*smoothstep(.12,.4,h)*.8;
      gl_FragColor=vec4(c,alpha);
      #include <colorspace_fragment>
      }`
  }));
  dome.renderOrder = -1; dome.frustumCulled = false; scene.add(dome);

  const add = (color, opacity) => new THREE.MeshBasicMaterial({
    color, map: tex, transparent: true, opacity, depthWrite: false, blending: THREE.AdditiveBlending
  });

  const poles = [], heads = [], pools = [], halos = [];
  (city.roads || []).forEach(road => {
    if (road.width < 4) return;
    road.points.slice(1).forEach((b, i) => {
      const a = road.points[i], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      for (let d = 10; d < len && poles.length < 400; d += 22) {
        const off = road.width / 2 + .6;
        const x = a[0] + dx * d / len + dz / len * off, z = a[1] + dz * d / len - dx / len * off;
        poles.push({ x, y: 2.8, z }); heads.push({ x, y: 5.7, z });
        pools.push({ x, y: .12, z }); halos.push(x, 5.7, z);
      }
    });
  });
  instanced(scene, new THREE.CylinderGeometry(.07, .1, 5.6, 6),
    new THREE.MeshStandardMaterial({ color: "#555b66" }), poles);
  instanced(lights, new THREE.SphereGeometry(.22, 8, 6), new THREE.MeshBasicMaterial({ color: "#fff0c8" }), heads);
  instanced(lights, new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2), add("#ffb45c", .55), pools);
  const haloGeo = new THREE.BufferGeometry();
  haloGeo.setAttribute("position", new THREE.Float32BufferAttribute(halos, 3));
  lights.add(new THREE.Points(haloGeo, new THREE.PointsMaterial({
    map: tex, color: "#ffc978", size: 3, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending
  })));

  const spill = [], units = [], beacons = [];
  (city.buildings || []).forEach((p, n) => {
    p.forEach((a, i) => {
      const b = p[(i + 1) % p.length], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      if (len < 5 || (n + i) % 2) return;
      let nx = -dz / len, nz = dx / len;
      const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
      if (inside(mx + nx * .3, mz + nz * .3, p)) { nx = -nx; nz = -nz; }
      spill.push({ x: mx + nx * 1.5, y: .15, z: mz + nz * 1.5, r: Math.atan2(-dz, dx), sx: len, sz: 4 });
    });
    if (!p.height) return;
    const x = p.reduce((s, q) => s + q[0], 0) / p.length, z = p.reduce((s, q) => s + q[1], 0) / p.length;
    if (!inside(x, z, p)) return;
    units.push({ x, y: p.height + .8, z, r: n, sx: 1 + n % 3 * .5 });
    if (p.height > 45) beacons.push({ x, y: p.height + 2, z });
  });
  instanced(lights, new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), add("#ff9f4a", .4), spill);
  instanced(scene, new THREE.BoxGeometry(2.2, 1.5, 1.8),
    new THREE.MeshStandardMaterial({ color: "#8d929b" }), units);
  instanced(lights, new THREE.SphereGeometry(.45, 8, 6), new THREE.MeshBasicMaterial({ color: "#ff3b30" }), beacons);

  const floors = [];
  scene.traverse(o => {
    if (o.geometry?.type === "PlaneGeometry" && o.geometry.parameters.width > 500 && o.material?.color)
      floors.push({ material: o.material, day: o.material.color.clone() });
  });
  const paved = new THREE.Color("#4a4c58"), horizon = new THREE.Color("#3b2430");

  return function update(camera) {
    const now = new Date();
    const hour = (now.getUTCHours() + now.getUTCMinutes() / 60 + location.lon / 15 + 24) % 24;
    const dark = 1 - THREE.MathUtils.smoothstep(Math.sin((hour - 6) / 12 * Math.PI), -.2, .2);
    lights.visible = dome.visible = dark > .05;
    dome.material.uniforms.alpha.value = dark;
    dome.position.copy(camera.position);
    floors.forEach(f => f.material.color.lerpColors(f.day, paved, dark));
    if (scene.fog) scene.fog.color.lerp(horizon, dark);
  };
}
