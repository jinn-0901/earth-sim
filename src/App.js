import { useCallback, useEffect, useState } from "react";
import RealCityView from "./components/RealCityView";

export default function App(){
 const [location,setLocation]=useState({label:"서울 성수동",lat:37.5446,lon:127.0562});
 const [query,setQuery]=useState("");
 const [message,setMessage]=useState("");
 const [searching,setSearching]=useState(false);
 const handleStatus=useCallback(value=>setMessage(value),[]);
 useEffect(()=>{if(!message)return undefined;const timer=window.setTimeout(()=>setMessage(""),5000);return()=>window.clearTimeout(timer);},[message]);
 const search=async e=>{
  e.preventDefault();const term=query.trim();if(!term)return;
  setSearching(true);
  try{
   const response=await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q="+encodeURIComponent(term),{headers:{"Accept-Language":"ko"}});
   if(!response.ok)throw new Error("장소 검색에 실패했습니다.");
   const results=await response.json();if(!results.length)throw new Error("검색 결과가 없습니다. 다른 장소 이름으로 검색해 주세요.");
   const result=results[0],lat=Number(result.lat),lon=Number(result.lon);
   if(!Number.isFinite(lat)||!Number.isFinite(lon))throw new Error("위치 좌표를 확인할 수 없습니다.");
   setLocation({label:result.name||term,lat,lon});setMessage((result.display_name||term).split(",").slice(0,3).join(", "));
  }catch(error){setMessage(error.message||"장소 검색 오류");}
  finally{setSearching(false);}
 };
 return <main className="game-shell">
  <RealCityView location={location} onStatus={handleStatus}/>
  <header className="real-world-top">
   <a className="real-logo" href="#top" aria-label="Earth Sim 홈"><span>ES</span><b>EARTH SIM</b><small>WORLD SIMULATION</small></a>
   <form className="world-search" onSubmit={search}>
    <input aria-label="전 세계 장소 검색" value={query} onChange={e=>setQuery(e.target.value)} placeholder="전 세계 장소 검색 (예: 부산 해운대, Rome)" />
    <button type="submit" disabled={searching}>{searching?"검색 중":"이동"}</button>
   </form>
  </header>
  <section className="real-controls" aria-label="조작 방법">
   <b>EARTH SIM · OPEN WORLD</b>
   <span><kbd>W A S D</kbd> 이동</span><span><kbd>SHIFT</kbd> 달리기</span><span><kbd>드래그</kbd> 시점 회전</span>
  </section>
  {message&&<div className="real-toast">{message}</div>}
 </main>;
}
