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

function sign(text, compact = false) {
  const c = document.createElement("canvas"); c.width = compact ? 256 : 512; c.height = compact ? 56 : 112;
  const g = c.getContext("2d");
  const scale = compact ? .5 : 1;
  g.scale(scale, scale);
  g.fillStyle = "#1b2428e8"; g.fillRect(7, 15, 498, 82);
  g.strokeStyle = "#c7bda6aa"; g.lineWidth = 2; g.strokeRect(8, 16, 496, 80);
  g.fillStyle = "#e8e4d9"; g.font = "500 43px 'Noto Sans KR', sans-serif";
  g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(text, 256, 57, 470);
  const map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(compact ? 2 : 4, compact ? .44 : .88), new THREE.MeshBasicMaterial({ map }));
}

function placeShops(scene, location, shops, buildings, mobileQuality = false) {
  const used = new Map();
  shops.slice(0, mobileQuality ? 55 : 300).forEach(s => {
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
    const m = sign(s.tags.name, mobileQuality);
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

    let skyColor = { day: "#8eb6cf", dusk: "#6a5364", night: "#101a25" }[phase];
    if (phase !== "night" && (c.cloud_cover > 70 || rain || snow || fog)) skyColor = "#89949d";
    scene.background.set(skyColor); scene.fog.color.set(skyColor);
    scene.fog.density = fog ? .009 : rain || snow ? .0038 : .00125;

    const sunrise = Date.parse(w.daily.sunrise[0]), sunset = Date.parse(w.daily.sunset[0]);
    const dayLength = Math.max(1, sunset - sunrise);
    const daylight = Math.max(0, Math.min(1, (now - sunrise) / dayLength));
    const elevation = phase === "night"
      ? (now < sunrise ? -Math.min(18, (sunrise - now) / 60000 * .18) : -Math.min(18, (now - sunset) / 60000 * .18))
      : phase === "dusk" ? 2 + Math.sin(daylight * Math.PI) * 8 : 8 + Math.sin(daylight * Math.PI) * 67;
    const azimuth = -Math.PI * .78 + daylight * Math.PI * 1.55;
    const sunDirection = new THREE.Vector3(
      Math.cos(azimuth) * Math.cos(THREE.MathUtils.degToRad(elevation)),
      Math.sin(THREE.MathUtils.degToRad(elevation)),
      Math.sin(azimuth) * Math.cos(THREE.MathUtils.degToRad(elevation))
    ).normalize();
    const skyDome = scene.userData.worldSky;
    if (skyDome) {
      skyDome.material.uniforms.sunPosition.value.copy(sunDirection);
      skyDome.material.uniforms.turbidity.value = fog ? 10 : c.cloud_cover > 75 ? 7 : rain ? 8 : 3.2;
      skyDome.material.uniforms.rayleigh.value = phase === "dusk" ? 3.2 : 2.4;
      skyDome.material.uniforms.mieCoefficient.value = fog ? .012 : rain ? .008 : .0045;
    }
    const sunLight = scene.userData.worldSun;
    if (sunLight) {
      sunLight.position.copy(sunDirection).multiplyScalar(320);
      sunLight.intensity = phase === "night" ? 0 : phase === "dusk" ? .72 : (c.cloud_cover > 75 ? 1.05 : 2.15);
    }
    if (scene.userData.worldStars) scene.userData.worldStars.visible = phase === "night" && c.cloud_cover < 55;
    const light = { day: [1.5, 1], dusk: [1.0, .62], night: [.72, .22] }[phase];
    scene.traverse(o => {
      if (o.isHemisphereLight) o.intensity = light[0];
      if (o.isDirectionalLight && o.name !== "world-sun") o.intensity = light[1] * (c.cloud_cover > 70 ? .45 : 1);
      const materials = Array.isArray(o.material) ? o.material : o.material ? [o.material] : [];
      materials.forEach(m => {
        if (m.emissiveMap) m.emissiveIntensity = phase === "day" ? .04 : phase === "dusk" ? .32 : .62;
        if (m.userData?.nightGlow) m.emissiveIntensity = phase === "night" ? 1.8 : phase === "dusk" ? .65 : .02;
        if (m.userData?.waterShader) m.userData.waterShader.uniforms.uTime.value = now / 1000;
      });
      if (o.isPointLight && o.userData.nightOnly) o.intensity = phase === "night" ? o.userData.nightIntensity * .62 : phase === "dusk" ? o.userData.nightIntensity * .3 : 0;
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
    .then(shops => { if (!signal.aborted) placeShops(scene, location, shops, city.buildings, city.mobileQuality); })
    .catch(e => { if (!signal.aborted) onStatus?.(e.message); });

  let waterClock = 0;
  return {
    update(dt, camera) {
      waterClock += dt;
      (scene.userData.koiAnimations || []).forEach(animation => animation.update(dt, waterClock * 1000));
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
