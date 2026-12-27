import { useCallback, useMemo, useState } from "react";
import GameView from "./components/GameView";
import GameHUD from "./components/GameHUD";
import { CITIES } from "./data/world";

export default function App() {
  const [city, setCity] = useState("서울");
  const [district, setDistrict] = useState("성수동");
  const [message, setMessage] = useState("");
  const [driving, setDriving] = useState(false);
  const districts = useMemo(() => CITIES.find((item) => item.name === city)?.districts || [], [city]);

  const handleCityChange = (name) => {
    setCity(name);
    const next = CITIES.find((item) => item.name === name);
    setDistrict(next?.districts[0] || "");
  };

  const handleStatus = useCallback((status) => {
    if (status.message) {
      setMessage(status.message);
      window.clearTimeout(window.__earthSimToast);
      window.__earthSimToast = window.setTimeout(() => setMessage(""), 2200);
    }
    if (typeof status.driving === "boolean") setDriving(status.driving);
  }, []);

  const handleWorldReady = useCallback((world) => {
    const originalToggle = world.toggleVehicle.bind(world);
    world.toggleVehicle = () => {
      originalToggle();
      setDriving(world.isDriving);
    };
  }, []);

  return (
    <main className="game-shell" id="top">
      <GameView city={city} district={district} onStatus={handleStatus} onWorldReady={handleWorldReady} />
      <div className="game-shade" />
      <GameHUD city={city} district={district} message={message} driving={driving} onCityChange={handleCityChange} onDistrictChange={setDistrict} cities={CITIES} />
      <div className="intro-label"><span>OPEN WORLD SIMULATION</span><b>도시를 걷고, 발견하고, 살아가는 세계</b></div>
      <div className="mini-map">
        <div className="mini-map-grid" />
        <span className="mini-player">▲</span>
        <small>LOCAL MAP</small>
      </div>
      <div className="build-version">EARTH SIM · PLAYABLE PROTOTYPE 0.2</div>
    </main>
  );
}
