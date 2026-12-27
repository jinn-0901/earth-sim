import { useEffect, useRef } from "react";

const COORDS = {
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

export default function RealCityView({ apiKey, ionToken, city, district, onStatus }) {
  const hostRef = useRef(null);
  const viewerRef = useRef(null);
  const keysRef = useRef({});
  const locationRef = useRef({ city, district });

  useEffect(() => { locationRef.current = { city, district }; }, [city, district]);

  useEffect(() => {
    let cancelled = false;
    let viewer;
    let tileset;
    let raf = 0;
    let previous = 0;

    const boot = async () => {
      const Cesium = window.Cesium;
      if (!Cesium) {
        onStatus("3D 지도 엔진을 불러오지 못했습니다. 페이지를 새로고침해 주세요.");
        return;
      }
      try {
        Cesium.Ion.defaultAccessToken = ionToken;
        viewer = new Cesium.Viewer(hostRef.current, {
          animation: false, timeline: false, baseLayerPicker: false,
          geocoder: false, homeButton: false, sceneModePicker: false,
          navigationHelpButton: false, fullscreenButton: false,
          infoBox: false, selectionIndicator: false, baseLayer: false,
          terrainProvider: new Cesium.EllipsoidTerrainProvider(),
          globe: false, geocoder: Cesium.IonGeocodeProviderType.GOOGLE,
          requestRenderMode: false, maximumRenderTimeChange: Infinity
        });
        viewerRef.current = viewer;
        viewer.scene.globe.show = false;
        viewer.scene.backgroundColor = Cesium.Color.fromCssColorString("#aebbc4");
        viewer.scene.screenSpaceCameraController.enableCollisionDetection = false;
        viewer.scene.screenSpaceCameraController.minimumZoomDistance = 1;
        viewer.scene.screenSpaceCameraController.maximumZoomDistance = 1200;
        const [lon, lat] = COORDS[city]?.[district] || COORDS["서울"]["성수동"];
        viewer.camera.setView({
          destination: Cesium.Cartesian3.fromDegrees(lon, lat, 115),
          orientation: { heading: Cesium.Math.toRadians(15), pitch: Cesium.Math.toRadians(-12), roll: 0 }
        });
        tileset = await Cesium.createGooglePhotorealistic3DTileset(
          { key: apiKey, onlyUsingWithGoogleGeocoder: true },
          { showCreditsOnScreen: true }
        );
        if (cancelled) { tileset.destroy(); viewer.destroy(); return; }
        viewer.scene.primitives.add(tileset);
        onStatus(city + " " + district + " 실사 3D 도시 로딩 완료");

        const tick = (now) => {
          if (cancelled || !viewer || viewer.isDestroyed()) return;
          const dt = previous ? Math.min((now - previous) / 1000, 0.05) : 0;
          previous = now;
          const camera = viewer.camera;
          const speed = (keysRef.current.ShiftLeft || keysRef.current.ShiftRight ? 24 : 9) * dt;
          if (keysRef.current.KeyW || keysRef.current.ArrowUp) camera.moveForward(speed);
          if (keysRef.current.KeyS || keysRef.current.ArrowDown) camera.moveBackward(speed);
          if (keysRef.current.KeyA || keysRef.current.ArrowLeft) camera.moveLeft(speed);
          if (keysRef.current.KeyD || keysRef.current.ArrowRight) camera.moveRight(speed);
          if (keysRef.current.KeyQ) camera.lookLeft(1.0 * dt);
          if (keysRef.current.KeyE) camera.lookRight(1.0 * dt);
          raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
      } catch (error) {
        console.error(error);
        onStatus("실사 3D 지도를 불러오지 못했습니다. API 키와 사용 설정을 확인해 주세요.");
      }
    };

    const down = (event) => {
      if (["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"].includes(event.code)) event.preventDefault();
      keysRef.current[event.code] = true;
    };
    const up = (event) => { keysRef.current[event.code] = false; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    boot();

    return () => {
      cancelled = true;
      cancelAnimationFrame(raf);
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      if (viewer && !viewer.isDestroyed()) viewer.destroy();
      viewerRef.current = null;
    };
  }, [apiKey, ionToken, onStatus]);

  useEffect(() => {
    const viewer = viewerRef.current;
    const Cesium = window.Cesium;
    if (!viewer || !Cesium) return;
    const [lon, lat] = COORDS[city]?.[district] || COORDS["서울"]["성수동"];
    viewer.camera.flyTo({
      destination: Cesium.Cartesian3.fromDegrees(lon, lat, 115),
      orientation: { heading: Cesium.Math.toRadians(15), pitch: Cesium.Math.toRadians(-12), roll: 0 },
      duration: 2.2
    });
  }, [city, district]);

  return <div className="real-city-host" ref={hostRef} aria-label="실사 3D 도시 탐험 화면" />;
}
