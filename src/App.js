import { useCallback, useEffect, useState } from "react";
import RealCityView from "./components/RealCityView";
import { CITIES } from "./data/world";

export default function App() {
  const [city, setCity] = useState("서울");
  const [district, setDistrict] = useState("성수동");
  const [apiKey, setApiKey] = useState(() => window.localStorage.getItem("earth-sim-google-key") || "");
  const [ionToken, setIonToken] = useState(() => window.localStorage.getItem("earth-sim-ion-token") || "");
  const [draftKey, setDraftKey] = useState("");
  const [draftIonToken, setDraftIonToken] = useState("");
  const [message, setMessage] = useState("");
  const [setupOpen, setSetupOpen] = useState(!window.localStorage.getItem("earth-sim-google-key") || !window.localStorage.getItem("earth-sim-ion-token"));
  const current = CITIES.find((item) => item.name === city);

  const handleStatus = useCallback((value) => {
    setMessage(value);
  }, []);

  useEffect(() => {
    if (!message) return undefined;
    const timer = window.setTimeout(() => setMessage(""), 5000);
    return () => window.clearTimeout(timer);
  }, [message]);

  const activate = (event) => {
    event.preventDefault();
    const key = draftKey.trim();
    const token = draftIonToken.trim();
    if (!key || !token) return;
    window.localStorage.setItem("earth-sim-google-key", key);
    window.localStorage.setItem("earth-sim-ion-token", token);
    setApiKey(key);
    setIonToken(token);
    setSetupOpen(false);
    setMessage("실사 3D 도시를 불러오는 중입니다.");
  };

  const resetKey = () => {
    window.localStorage.removeItem("earth-sim-google-key");
    window.localStorage.removeItem("earth-sim-ion-token");
    setApiKey("");
    setIonToken("");
    setDraftKey("");
    setDraftIonToken("");
    setSetupOpen(true);
  };

  return (
    <main className="game-shell">
      {apiKey && ionToken && <RealCityView apiKey={apiKey} ionToken={ionToken} city={city} district={district} onStatus={handleStatus} />}
      <div className="real-world-top">
        <a className="real-logo" href="#top"><span>ES</span><b>EARTH SIM</b><small>REAL WORLD</small></a>
        {apiKey && <div className="real-location">
          <select value={city} onChange={(e) => { const next = CITIES.find((item) => item.name === e.target.value); setCity(e.target.value); setDistrict(next?.districts[0] || ""); }}>
            {CITIES.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
          </select>
          <select value={district} onChange={(e) => setDistrict(e.target.value)}>
            {(current?.districts || []).map((item) => <option key={item}>{item}</option>)}
          </select>
        </div>}
        {apiKey && ionToken && <button className="settings-button" onClick={() => { setDraftKey(apiKey); setDraftIonToken(ionToken); setSetupOpen(true); }}>지도 설정</button>}
      </div>

      {!apiKey && !setupOpen && <button className="settings-button" onClick={() => setSetupOpen(true)}>실사 지도 설정</button>}

      {setupOpen && <section className="setup-overlay">
        <div className="setup-panel">
          <span className="setup-eyebrow">EARTH SIM · PHOTOREALISTIC WORLD</span>
          <h1>실제 도시를 그대로 탐험하기</h1>
          <p>기존의 가상 건물 대신 위성 촬영 기반의 실사 3D 도시 데이터를 불러오도록 렌더링 방식을 전환했어.</p>
          <label htmlFor="google-key">Google Maps Platform API 키</label>
          <input id="google-key" type="password" value={draftKey} onChange={(e) => setDraftKey(e.target.value)} placeholder="Google API 키" autoComplete="off" />
          <label htmlFor="ion-token" className="second-key-label">Cesium ion Access Token</label>
          <input id="ion-token" type="password" value={draftIonToken} onChange={(e) => setDraftIonToken(e.target.value)} placeholder="Cesium ion 토큰" autoComplete="off" />
          <button className="activate-button" onClick={activate}>실사 3D 도시 시작</button>
          <p className="setup-note">두 키는 이 기기의 브라우저에만 저장되며 GitHub 저장소에는 올라가지 않아. Google 키는 웹사이트 주소 제한을 설정해야 하고, Google·Cesium 계정의 이용 조건 및 요금 정책을 계정 소유자가 확인해야 해.</p>
          <a href="https://developers.google.com/maps/documentation/tile/3d-tiles" target="_blank" rel="noreferrer">Google 3D Tiles 문서 ↗</a>
          <span className="token-separator"> · </span>
          <a href="https://cesium.com/ion/" target="_blank" rel="noreferrer">Cesium ion ↗</a>
          {apiKey && <button className="cancel-button" onClick={() => setSetupOpen(false)}>현재 지도 계속 보기</button>}
        </div>
      </section>}

      {apiKey && ionToken && <div className="real-controls">
        <b>실사 도시 탐험</b>
        <span><kbd>W A S D</kbd> 이동</span>
        <span><kbd>SHIFT</kbd> 빠르게</span>
        <span><kbd>Q / E</kbd> 시선 회전</span>
        <span><kbd>마우스 드래그</kbd> 카메라 조작</span>
      </div>}
      {message && <div className="real-toast">{message}</div>}
      <div className="real-credit">Photorealistic 3D Tiles · Google Maps Platform</div>
    </main>
  );
}
