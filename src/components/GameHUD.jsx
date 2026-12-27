export default function GameHUD({ city, district, message, driving, onCityChange, onDistrictChange, cities }) {
  const current = cities.find((item) => item.name === city);
  return (
    <>
      <header className="hud-top">
        <a className="game-logo" href="#top"><span>ES</span><b>EARTH SIM</b></a>
        <div className="location-selectors">
          <select value={city} onChange={(e) => onCityChange(e.target.value)} aria-label="도시 선택">
            {cities.map((item) => <option key={item.id} value={item.name}>{item.name}</option>)}
          </select>
          <select value={district} onChange={(e) => onDistrictChange(e.target.value)} aria-label="지역 선택">
            {(current?.districts || []).map((item) => <option key={item}>{item}</option>)}
          </select>
        </div>
        <div className="world-live"><i /> WORLD LIVE</div>
      </header>
      <div className="hud-bottom">
        <div className="status-card">
          <span className="status-kicker">CURRENT AREA</span>
          <b>{city} · {district}</b>
          <small>{driving ? "차량 운전 중" : "도보 탐험 중"}</small>
        </div>
        <div className="control-card">
          <span><kbd>W A S D</kbd> 이동</span>
          <span><kbd>SHIFT</kbd> 달리기</span>
          <span><kbd>E</kbd> 차량 탑승 / 하차</span>
          <span><kbd>SPACE</kbd> 브레이크</span><span><kbd>마우스 드래그</kbd> 시점 회전</span>
        </div>
      </div>
      {message && <div className="game-toast">{message}</div>}
    </>
  );
}
