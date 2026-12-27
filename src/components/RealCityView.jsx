import { useEffect, useRef } from "react";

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
      zoom: 17.1,
      pitch: 62,
      bearing: -18,
      maxPitch: 75,
      minZoom: 13,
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

    map.on("load", () => {
      // Liberty already contains OSM-based 3D buildings in most covered areas.
      // Add an extrusion layer when the style exposes the OpenMapTiles building source.
      const style = map.getStyle();
      if (style.sources?.openmaptiles && !map.getLayer("earth-sim-3d-buildings")) {
        const labelLayer = style.layers.find((layer) => layer.type === "symbol" && layer.layout?.["text-field"]);
        map.addLayer({
          id: "earth-sim-3d-buildings",
          source: "openmaptiles",
          "source-layer": "building",
          type: "fill-extrusion",
          minzoom: 14,
          filter: ["!=", ["get", "hide_3d"], true],
          paint: {
            "fill-extrusion-color": [
              "interpolate", ["linear"], ["coalesce", ["get", "render_height"], 0],
              0, "#aeb5b4", 45, "#c5c8c2", 120, "#d4d0c6"
            ],
            "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 14, 0, 15.5, ["coalesce", ["get", "render_height"], 0]],
            "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
            "fill-extrusion-opacity": 0.94
          }
        }, labelLayer?.id);
      }
      onStatus(initialLocation.city + " " + initialLocation.district + " 지도 로딩 완료");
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
      const distance = (fast ? 520 : 210) * dt;
      if (keys.KeyW || keys.ArrowUp) map.panBy([0, distance], { duration: 0 });
      if (keys.KeyS || keys.ArrowDown) map.panBy([0, -distance], { duration: 0 });
      if (keys.KeyA || keys.ArrowLeft) map.panBy([distance, 0], { duration: 0 });
      if (keys.KeyD || keys.ArrowRight) map.panBy([-distance, 0], { duration: 0 });
      if (keys.KeyQ) map.rotateTo(map.getBearing() - 55 * dt, { duration: 0 });
      if (keys.KeyE) map.rotateTo(map.getBearing() + 55 * dt, { duration: 0 });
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
    map.flyTo({
      center: [longitude, latitude],
      zoom: 17.1,
      pitch: 62,
      bearing: -18,
      duration: 1800,
      essential: true
    });
  }, [city, district]);

  return <div className="real-city-host" ref={hostRef} aria-label="3D 도시 지도 탐험 화면" />;
}
