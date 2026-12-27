import * as THREE from "three";

async function fetchWeather({ lat, lon }, signal) {
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current=temperature_2m,weather_code,cloud_cover,snow_depth&daily=sunrise,sunset&timezone=auto`;
  const r = await fetch(url, { signal });
  if (!r.ok) throw new Error("날씨를 불러오지 못했습니다.");
  return r.json();
}

async function fetchShops({ lat, lon }, signal) {
  const a = `(around:500,${lat},${lon})`;
  const q = `[out:json][timeout:30];(node["shop"]["name"]${a};node["amenity"~"^(restaurant|cafe|fast_food|bar|pub|pharmacy|bank|clinic)$"]["name"]${a};);out;`;
  const r = await fetch("https://overpass-api.de/api/interpreter", { method: "POST", body: new URLSearchParams({ data: q }), signal });
  if (!r.ok) throw new Error("가게 정보를 불러오지 못했습니다.");
  return (await r.json()).elements;
}

const inside = ([x, z], poly) => poly.reduce((hit, a, i) => {
  const b = poly[(i + 1) % poly.length];
  return (a[1] > z) !== (b[1] > z) && x < (b[0] - a[0]) * (z - a[1]) / (b[1] - a[1]) + a[0] ? !hit : hit;
}, false);

function sign(text) {
  const c = document.createElement("canvas"); c.width = 512; c.height = 112;
  const g = c.getContext("2d");
  g.fillStyle = "#1b2428e8"; g.fillRect(7, 15, 498, 82);
  g.strokeStyle = "#c7bda6aa"; g.lineWidth = 2; g.strokeRect(8, 16, 496, 80);
  g.fillStyle = "#e8e4d9"; g.font = "500 43px 'Noto Sans KR', sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, 256, 57, 470);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(4, .88), new THREE.MeshBasicMaterial({ map }));
}

function placeShops(scene, location, shops, buildings) {
  const used = new Map();
  shops.slice(0, 300).forEach(s => {
    const x = (s.lon - location.lon) * 111320 * Math.cos(location.lat * Math.PI / 180);
    const z = -(s.lat - location.lat) * 111320;
    let best;
    buildings.forEach(poly => poly.forEach((a, i) => {
      const b = poly[(i + 1) % poly.length], dx = b[0] - a[0], dz = b[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 4) return;
      const t = Math.max(2 / len, Math.min(1 - 2 / len, ((x - a[0]) * dx + (z - a[1]) * dz) / (len * len)));
      const px = a[0] + dx * t, pz = a[1] + dz * t, d = Math.hypot(x - px, z - pz);
      if (d < 20 && (!best || d < best.d)) best = { d, px, pz, nx: -dz / len, nz: dx / len, poly };
    }));
    if (!best) return;
    let { px, pz, nx, nz, poly } = best;
    if (inside([px + nx * .5, pz + nz * .5], poly)) { nx = -nx; nz = -nz; }
    const key = `${Math.round(px / 4)},${Math.round(pz / 4)}`, n = used.get(key) || 0;
    used.set(key, n + 1);
    const m = sign(s.tags.name);
    m.position.set(px + nx * .45, 3.4 + n, pz + nz * .45);
    m.rotation.y = Math.atan2(nx, nz);
    scene.add(m);
  });
}

export function applyRealWorld(scene, location, city, signal, onStatus) {
  const count = 3000, pos = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) pos.set([Math.random() * 80 - 40, Math.random() * 30, Math.random() * 80 - 40], i * 3);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  const drops = new THREE.Points(geo, new THREE.PointsMaterial({ color: "#fff", size: .12, transparent: true, opacity: .8 }));
  drops.visible = false; drops.frustumCulled = false; scene.add(drops);
  let fall = 2;

  const refresh = () => fetchWeather(location, signal).then(w => {
    const c = w.current, now = Date.parse(c.time);
    const rise = Date.parse(w.daily.sunrise[0]), set = Date.parse(w.daily.sunset[0]);
    const twilight = Math.min(Math.abs(now - rise), Math.abs(now - set)) < 45 * 60000;
    const phase = twilight ? "dusk" : now > rise && now < set ? "day" : "night";
    const code = c.weather_code;
    const snow = (code >= 71 && code <= 77) || code === 85 || code === 86;
    const rain = (code >= 51 && code <= 67) || (code >= 80 && code <= 82) || code >= 95;
    const fog = code === 45 || code === 48;

    let sky = { day: "#8ec5f0", dusk: "#6a5a8c", night: "#101830" }[phase];
    if (phase !== "night" && (c.cloud_cover > 70 || rain || snow || fog)) sky = "#8d97a6";
    scene.background.set(sky); scene.fog.color.set(sky);
    scene.fog.density = fog ? .012 : rain || snow ? .0045 : .0018;

    const light = { day: [2, 2.2], dusk: [1.3, .8], night: [.8, .2] }[phase];
    scene.traverse(o => {
      if (o.isHemisphereLight) o.intensity = light[0];
      if (o.isDirectionalLight) o.intensity = light[1] * (c.cloud_cover > 70 ? .4 : 1);
      if (o.material?.emissiveMap) o.material.emissiveIntensity = phase === "day" ? .12 : .95;
    });
    city.architecture.traverse(o => {
      if (o.material?.color?.getHexString() === "dce4f2") o.userData.roof = true;
      if (o.userData.roof) o.material.color.set(snow || c.snow_depth > 0 ? "#dce4f2" : "#6d7075");
    });

    drops.visible = rain || snow;
    drops.material.size = snow ? .14 : .06;
    drops.material.color.set(snow ? "#ffffff" : "#a9c8ee");
    fall = snow ? 2 : 18;
    onStatus?.(`현지 ${c.time.slice(11)} · ${c.temperature_2m}°C · ${snow ? "눈" : rain ? "비" : fog ? "안개" : c.cloud_cover > 70 ? "흐림" : "맑음"}`);
  }).catch(e => { if (!signal.aborted) onStatus?.(e.message); });

  refresh();
  const timer = setInterval(refresh, 10 * 60000);
  signal.addEventListener("abort", () => clearInterval(timer));

  fetchShops(location, signal)
    .then(shops => { if (!signal.aborted) placeShops(scene, location, shops, city.buildings); })
    .catch(e => { if (!signal.aborted) onStatus?.(e.message); });

  let waterClock = 0;
  return {
    update(dt, camera) {
      waterClock += dt;
      (scene.userData.waterMaterials || []).forEach(material => {
        if (material.userData?.waterShader) material.userData.waterShader.uniforms.uTime.value = waterClock;
      });
      if (!drops.visible) return;
      for (let i = 1; i < pos.length; i += 3) { pos[i] -= fall * dt; if (pos[i] < 0) pos[i] += 30; }
      geo.attributes.position.needsUpdate = true;
      drops.position.set(camera.position.x, 0, camera.position.z);
    }
  };
}
