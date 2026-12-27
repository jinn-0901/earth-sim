import { useCallback, useEffect, useState } from "react";
import RealCityView from "./components/RealCityView";
import { CITIES } from "./data/world";

export default function App() {
  const [city, setCity] = useState("서울");
  const [district, setDistrict] = useState("성수동");
  const [message, setMessage] = useState("");
  const current = CITIES.find((item) => item.name === city);

  const handleStatus = useCallback((value) => setMessage(value), []);

  useEffect(() => {
    if (!message) return undefined;
    const timer = window.setTimeout(() => setMessage(""), 4500);
    return () => window.clearTimeout(timer);
  }, [message]);

  return (
    <main className="game-shell">
      <RealCityView city={city} district={district} onStatus={handleStatus} />
      <header className="real-world-top">
        <a className="real-logo" href="#top" aria-label="Earth Sim 홈">
          <span>ES</span><b>EARTH SIM</b><small>OPEN WORLD</small>
        </a>
        <div className="real-location">
          <select aria-label="도시 선택" value={city} onChange={(e) => {
            const next = CITIES.find((item) => item.name === e.target.value);
            setCity(e.target.value);
            setDistrict(next?.districts[0] || "");
          }}>
            {CITIES.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
          </select>
          <select aria-label="지역 선택" value={district} onChange={(e) => setDistrict(e.target.value)}>
            {(current?.districts || []).map((item) => <option key={item}>{item}</option>)}
          </select>
        </div>
      </header>

      <section className="real-controls" aria-label="조작 방법">
        <b>도시 탐험</b>
        <span><kbd>W A S D</kbd> 이동</span>
        <span><kbd>SHIFT</kbd> 빠르게</span>
        <span><kbd>Q / E</kbd> 회전</span>
        <span><kbd>마우스 드래그</kbd> 시점</span>
      </section>
      <div className="map-attribution">Map data © OpenStreetMap contributors · OpenFreeMap</div>
      {message && <div className="real-toast">{message}</div>}
    </main>
  );
}
