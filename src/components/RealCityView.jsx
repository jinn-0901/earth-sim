import { useEffect, useRef } from "react";
import * as THREE from "three";

const LOCATIONS = {
  "서울": {
    "성수동": [127.0562, 37.5446], "홍대": [126.9236, 37.5563], "강남": [127.0276, 37.4979], "북촌": [126.9850, 37.5826]
  },
  "도쿄": {
    "시부야": [139.7006, 35.6595], "신주쿠": [139.7005, 35.6938], "아사쿠사": [139.7967, 35.7148], "시모키타자와": [139.6680, 35.6617]
  },
  "뉴욕": {
    "맨해튼": [-73.9857, 40.7484], "브루클린": [-73.9442, 40.6782], "소호": [-73.9990, 40.7233], "퀸스": [-73.7949, 40.7282]
  },
  "런던": {
    "소호": [-0.1337, 51.5137], "캠든": [-0.1426, 51.5390], "쇼디치": [-0.0780, 51.5265], "웨스트민스터": [-0.1276, 51.4975]
  },
  "파리": {
    "마레": [2.3622, 48.8580], "몽마르트르": [2.3429, 48.8867], "라탱 지구": [2.3470, 48.8500], "생제르맹": [2.3333, 48.8539]
  },
  "싱가포르": {
    "마리나베이": [103.8600, 1.2834], "차이나타운": [103.8438, 1.2834], "티옹바루": [103.8270, 1.2862], "오차드": [103.8318, 1.3048]
  }
};

const OVERPASS = "https://overpass-api.de/api/interpreter";
const hash = (value) => {
  let result = 0;
  for (let i = 0; i < String(value).length; i += 1) result = (result * 31 + String(value).charCodeAt(i)) | 0;
  return Math.abs(result);
};
const metersBetween = (a, b) => {
  const rad = Math.PI / 180;
  const x = (b[0] - a[0]) * rad * Math.cos((a[1] + b[1]) * rad / 2);
  const y = (b[1] - a[1]) * rad;
  return Math.sqrt(x * x + y * y) * 6371000;
};

function addBuildingModels(scene, elements, origin) {
  const originMercator = window.maplibregl.MercatorCoordinate.fromLngLat({ lng: origin[0], lat: origin[1] });
  const meterScale = originMercator.meterInMercatorCoordinateUnits();
  const palette = ["#b9b4aa", "#c9c3b8", "#aaa9a3", "#d0c9bb", "#9faaa8", "#c1b6a8", "#b5b9b3"];
  const glass = new THREE.MeshStandardMaterial({ color: "#53656a", roughness: 0.32, metalness: 0.28 });
  const roofMaterial = new THREE.MeshStandardMaterial({ color: "#8b8981", roughness: 0.92 });
  const edgeMaterial = new THREE.LineBasicMaterial({ color: "#77766f", transparent: true, opacity: 0.55 });
  const group = new THREE.Group();
  group.userData.origin = origin;

  elements.slice(0, 320).forEach((item) => {
    const points = item.geometry;
    if (!points || points.length < 4) return;
    const coords = points.map((point) => {
      const mercator = window.maplibregl.MercatorCoordinate.fromLngLat({ lng: point.lon, lat: point.lat });
      return [(mercator.x - originMercator.x) / meterScale, -(mercator.y - originMercator.y) / meterScale];
    });
    const shape = new THREE.Shape();
    coords.forEach(([x, y], index) => {
      if (index === 0) shape.moveTo(x, y);
      else shape.lineTo(x, y);
    });
    shape.closePath();

    const tags = item.tags || {};
    const levels = Number.parseFloat(tags["building:levels"]);
    const explicitHeight = Number.parseFloat(String(tags.height || "").replace(/[m']/g, ""));
    const floors = Number.isFinite(levels) && levels > 0 ? Math.min(levels, 45) : 2 + (hash(item.id) % 7);
    const height = Number.isFinite(explicitHeight) && explicitHeight > 2 ? Math.min(explicitHeight, 180) : floors * 3.15;
    const color = palette[hash(item.id) % palette.length];
    const wallMaterial = new THREE.MeshStandardMaterial({ color, roughness: 0.88, metalness: 0.02 });
    const geometry = new THREE.ExtrudeGeometry(shape, { depth: height, bevelEnabled: false, curveSegments: 1 });
    geometry.computeVertexNormals();
    const building = new THREE.Mesh(geometry, wallMaterial);
    building.castShadow = true;
    building.receiveShadow = true;
    group.add(building);

    const roof = new THREE.Mesh(new THREE.ShapeGeometry(shape), roofMaterial);
    roof.position.z = height + 0.025;
    group.add(roof);

    const windows = new THREE.Group();
    const floorCount = Math.max(1, Math.min(Math.floor(height / 3.1), 14));
    for (let i = 0; i < coords.length - 1; i += 1) {
      const a = coords[i];
      const b = coords[i + 1];
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const length = Math.hypot(dx, dy);
      if (length < 4) continue;
      const columns = Math.max(1, Math.min(8, Math.floor(length / 2.5)));
      const angle = Math.atan2(dy, dx);
      const nx = Math.sin(angle);
      const ny = -Math.cos(angle);
      for (let floor = 0; floor < floorCount; floor += 1) {
        for (let col = 0; col < columns; col += 1) {
          const t = (col + 0.5) / columns;
          const windowMesh = new THREE.Mesh(
            new THREE.BoxGeometry(Math.min(1.15, length / columns * 0.55), 0.075, 1.05),
            glass
          );
          windowMesh.position.set(
            a[0] + dx * t + nx * 0.045,
            a[1] + dy * t + ny * 0.045,
            1.55 + floor * 3.1
          );
          windowMesh.rotation.z = angle;
          windows.add(windowMesh);
        }
      }
    }
    group.add(windows);

    const outline = new THREE.LineSegments(new THREE.EdgesGeometry(geometry, 28), edgeMaterial);
    group.add(outline);
  });

  scene.add(group);
  return group;
}

export default function RealCityView({ city, district, onStatus }) {
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const keysRef = useRef({});
  const initialLocationRef = useRef({ city, district });

  useEffect(() => {
    const maplibre = window.maplibregl;
    if (!maplibre || !hostRef.current) {
      onStatus("지도 엔진을 불러오지 못했습니다. 새로고침해 주세요.");
      return undefined;
    }

    const initialLocation = initialLocationRef.current;
    const [longitude, latitude] = LOCATIONS[initialLocation.city]?.[initialLocation.district] || LOCATIONS["서울"]["성수동"];
    const map = new maplibre.Map({
      container: hostRef.current,
      style: "https://tiles.openfreemap.org/styles/liberty",
      center: [longitude, latitude],
      zoom: 17.4,
      pitch: 66,
      bearing: -18,
      maxPitch: 78,
      minZoom: 15,
      maxZoom: 20,
      antialias: true,
      attributionControl: false,
      dragRotate: true,
      touchPitch: true,
      cooperativeGestures: false
    });
    mapRef.current = map;
    map.addControl(new maplibre.NavigationControl({ showCompass: true, showZoom: true, visualizePitch: true }), "bottom-right");
    map.addControl(new maplibre.ScaleControl({ maxWidth: 100, unit: "metric" }), "bottom-left");
    map.addControl(new maplibre.AttributionControl({ compact: true }), "bottom-right");

    let buildingScene;
    let buildingRenderer;
    let buildingCamera;
    let buildingLayer;
    let currentGroup;
    let fallbackExtrusions = [];
    let lastLoadedCenter = null;
    let loading = false;
    let refreshTimer;

    const loadBuildings = async () => {
      const center = map.getCenter();
      const current = [center.lng, center.lat];
      if (loading || (lastLoadedCenter && metersBetween(lastLoadedCenter, current) < 190)) return;
      loading = true;
      const bounds = map.getBounds();
      const south = Math.max(bounds.getSouth(), center.lat - 0.0045);
      const north = Math.min(bounds.getNorth(), center.lat + 0.0045);
      const west = Math.max(bounds.getWest(), center.lng - 0.0055);
      const east = Math.min(bounds.getEast(), center.lng + 0.0055);
      const bbox = [south, west, north, east].join(",");
      const query = `[out:json][timeout:20];way["building"](${bbox});out body geom;`;
      try {
        const response = await fetch(OVERPASS, {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
          body: "data=" + encodeURIComponent(query)
        });
        if (!response.ok) throw new Error("건물 지도 데이터 응답 오류");
        const data = await response.json();
        if (!buildingScene || !buildingLayer) return;
        fallbackExtrusions.forEach((layerId) => { if (map.getLayer(layerId)) map.removeLayer(layerId); });
        fallbackExtrusions = [];
        if (currentGroup) {
          buildingScene.remove(currentGroup);
          currentGroup.traverse((object) => {
            if (object.geometry) object.geometry.dispose();
            if (object.material && !Array.isArray(object.material)) object.material.dispose();
          });
        }
        currentGroup = addBuildingModels(buildingScene, data.elements || [], current);
        lastLoadedCenter = current;
        map.triggerRepaint();
        onStatus(`실제 도로망에 맞춘 건물 모델 ${Math.min((data.elements || []).length, 320)}개 로딩`);
      } catch (error) {
        console.warn("Building model data:", error);
        onStatus("건물 모델 데이터를 불러오지 못했습니다. 도로 지도는 계속 표시됩니다.");
      } finally {
        loading = false;
      }
    };

    map.on("load", () => {
      const style = map.getStyle();
      fallbackExtrusions = style.layers.filter((layer) => layer.type === "fill-extrusion").map((layer) => layer.id);
      const firstSymbol = style.layers.find((layer) => layer.type === "symbol");
      buildingLayer = {
        id: "earth-sim-building-models",
        type: "custom",
        renderingMode: "3d",
        onAdd: (activeMap, gl) => {
          buildingScene = new THREE.Scene();
          buildingScene.add(new THREE.AmbientLight(0xffffff, 1.45));
          const sun = new THREE.DirectionalLight(0xfff1d9, 2.1);
          sun.position.set(-120, -180, 260);
          buildingScene.add(sun);
          buildingCamera = new THREE.Camera();
          buildingRenderer = new THREE.WebGLRenderer({ canvas: activeMap.getCanvas(), context: gl, antialias: true });
          buildingRenderer.autoClear = false;
          buildingRenderer.outputColorSpace = THREE.SRGBColorSpace;
        },
        render: (gl, matrix) => {
          if (!buildingRenderer || !buildingCamera) return;
          const center = map.getCenter();
          const origin = currentGroup?.userData.origin || [center.lng, center.lat];
          const mercator = maplibre.MercatorCoordinate.fromLngLat({ lng: origin[0], lat: origin[1] });
          const scale = mercator.meterInMercatorCoordinateUnits();
          const model = new THREE.Matrix4()
            .makeTranslation(mercator.x, mercator.y, mercator.z)
            .multiply(new THREE.Matrix4().makeScale(scale, -scale, scale))
            .multiply(new THREE.Matrix4().makeRotationX(Math.PI / 2));
          buildingCamera.projectionMatrix = new THREE.Matrix4().fromArray(matrix).multiply(model);
          buildingRenderer.resetState();
          buildingRenderer.render(buildingScene, buildingCamera);
          buildingRenderer.resetState();
        },
        onRemove: () => {
          if (buildingRenderer) buildingRenderer.dispose();
          buildingScene = null;
          buildingRenderer = null;
        }
      };
      map.addLayer(buildingLayer, firstSymbol?.id);
      onStatus("실제 도로 지도 로딩 완료 · 건물 모델 생성 중");
      loadBuildings();
    });

    map.on("moveend", () => {
      window.clearTimeout(refreshTimer);
      refreshTimer = window.setTimeout(loadBuildings, 500);
    });
    map.on("error", (event) => {
      if (event?.error) console.warn("Map tile error:", event.error.message);
    });

    let frame = 0;
    let last = 0;
    const animate = (now) => {
      const dt = last ? Math.min((now - last) / 1000, 0.05) : 0;
      last = now;
      const keys = keysRef.current;
      const fast = keys.ShiftLeft || keys.ShiftRight;
      const distance = (fast ? 440 : 170) * dt;
      if (keys.KeyW || keys.ArrowUp) map.panBy([0, distance], { duration: 0 });
      if (keys.KeyS || keys.ArrowDown) map.panBy([0, -distance], { duration: 0 });
      if (keys.KeyA || keys.ArrowLeft) map.panBy([distance, 0], { duration: 0 });
      if (keys.KeyD || keys.ArrowRight) map.panBy([-distance, 0], { duration: 0 });
      if (keys.KeyQ) map.rotateTo(map.getBearing() - 48 * dt, { duration: 0 });
      if (keys.KeyE) map.rotateTo(map.getBearing() + 48 * dt, { duration: 0 });
      frame = requestAnimationFrame(animate);
    };
    frame = requestAnimationFrame(animate);

    const isTyping = (target) => target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT", "BUTTON"].includes(target.tagName));
    const keyDown = (event) => {
      if (isTyping(event.target)) return;
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) event.preventDefault();
      if (["KeyW", "KeyA", "KeyS", "KeyD", "KeyQ", "KeyE", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "ShiftLeft", "ShiftRight"].includes(event.code)) {
        keysRef.current[event.code] = true;
      }
    };
    const keyUp = (event) => { keysRef.current[event.code] = false; };
    const clearKeys = () => { keysRef.current = {}; };
    window.addEventListener("keydown", keyDown);
    window.addEventListener("keyup", keyUp);
    window.addEventListener("blur", clearKeys);

    return () => {
      window.clearTimeout(refreshTimer);
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", keyDown);
      window.removeEventListener("keyup", keyUp);
      window.removeEventListener("blur", clearKeys);
      map.remove();
      mapRef.current = null;
    };
  }, [onStatus]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const [longitude, latitude] = LOCATIONS[city]?.[district] || LOCATIONS["서울"]["성수동"];
    map.flyTo({ center: [longitude, latitude], zoom: 17.4, pitch: 66, bearing: -18, duration: 1800, essential: true });
  }, [city, district]);

  return <div className="real-city-host" ref={hostRef} aria-label="실제 도로 지도 기반 3D 도시 모델" />;
}
