import { useCallback, useEffect, useState } from "react";
import RealCityView from "./components/RealCityView";
import { CITIES } from "./data/world";

export default function App() {
  const [city, setCity] = useState("서울");
  const [district, setDistrict] = useState("성수동");
  const [apiKey, setApiKey] = useState(() => window.localStorage.getItem("earth-sim-google-key") || "");
  const [draftKey, setDraftKey] = useState("");
  const [message, setMessage] = useState("");
  const [setupOpen, setSetupOpen] = useState(!window.localStorage.getItem("earth-sim-google-key"));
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
    if (!key) return;
    window.localStorage.setItem("earth-sim-google-key", key);
    setApiKey(key);
    setSetupOpen(false);
    setMessage("실사 3D 도시를 불러오는 중입니다.");
  };

  const resetKey = () => {
    window.localStorage.removeItem("earth-sim-google-key");
    setApiKey("");
    setDraftKey("");
    setSetupOpen(true);
  };

  return (
    <main className="game-shell">
      {apiKey && <RealCityView apiKey={apiKey} city={city} district={district} onStatus={handleStatus} />}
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
        {apiKey && <button className="settings-button" onClick={() => setSetupOpen(true)}>지도 설정</button>}
      </div>

      {!apiKey && !setupOpen && <button className="settings-button" onClick={() => setSetupOpen(true)}>실사 지도 설정</button>}

      {setupOpen && <section className="setup-overlay">
        <div className="setup-panel">
          <span className="setup-eyebrow">EARTH SIM · PHOTOREALISTIC WORLD</span>
          <h1>실제 도시를 그대로 탐험하기</h1>
          <p>기존의 가상 건물 대신 위성 촬영 기반의 실사 3D 도시 데이터를 불러오도록 렌더링 방식을 전환했어.</p>
          <label htmlFor="google-key">Google Maps Platform API 키</label>
          <input id="google-key" type="password" value={draftKey} onChange={(e) => setDraftKey(e.target.value)} placeholder="API 키 입력" autoComplete="off" />
          <button className="activate-button" onClick={activate}>실사 3D 도시 시작</button>
          <p className="setup-note">키는 이 기기의 브라우저에만 저장되며 GitHub 저장소에는 올라가지 않아. 사용하려면 Maps Tile API의 3D Tiles가 활성화된 키가 필요하고, 도메인 제한 및 Google 계정의 이용 조건을 확인해야 해.</p>
          <a href="https://developers.google.com/maps/documentation/tile/3d-tiles" target="_blank" rel="noreferrer">3D Tiles 공식 문서 보기 ↗</a>
          {apiKey && <button className="cancel-button" onClick={() => setSetupOpen(false)}>현재 지도 계속 보기</button>}
        </div>
      </section>}

      {apiKey && <div className="real-controls">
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
