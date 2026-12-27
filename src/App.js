import {useCallback,useEffect,useState} from "react";
import RealCityView from "./components/RealCityView";
import StreetPhotoPanel from "./components/StreetPhotoPanel";
import "./App.css";
export default function App(){
 const [location,setLocation]=useState({label:"서울 성수동",lat:37.5446,lon:127.0562});
 const [query,setQuery]=useState(""),[message,setMessage]=useState(""),[searching,setSearching]=useState(false),[streetOpen,setStreetOpen]=useState(false);
 const handleStatus=useCallback(v=>setMessage(v),[]);
 useEffect(()=>{if(!message)return;const id=setTimeout(()=>setMessage(""),4500);return()=>clearTimeout(id);},[message]);
 const search=async e=>{e.preventDefault();const term=query.trim();if(!term)return;setSearching(true);
  try{const r=await fetch("https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q="+encodeURIComponent(term),{headers:{"Accept-Language":"ko"}});
   if(!r.ok)throw Error("장소 검색 서버에 연결하지 못했습니다.");const data=await r.json();if(!data.length)throw Error("검색 결과가 없습니다.");
   const p=data[0],lat=Number(p.lat),lon=Number(p.lon);if(!Number.isFinite(lat)||!Number.isFinite(lon))throw Error("위치를 확인하지 못했습니다.");
   setLocation({label:p.name||term,lat,lon});setStreetOpen(false);setMessage((p.display_name||term).split(",").slice(0,3).join(", "));
  }catch(err){setMessage(err.message||"검색 실패");}finally{setSearching(false);}
 };
 return <main className="game-shell"><RealCityView key={location.lat+":"+location.lon} location={location} onStatus={handleStatus}/>
  <header className="real-world-top"><a className="real-logo" href="#top"><span>ES</span><b>EARTH SIM</b><small>WORLD SIMULATION</small></a>
   <form className="world-search" onSubmit={search}><input aria-label="전 세계 장소 검색" value={query} onChange={e=>setQuery(e.target.value)} placeholder="전 세계 장소 검색 (예: 부산 해운대, Rome)"/><button type="submit" disabled={searching}>{searching?"검색 중":"이동"}</button></form>
   <button className="street-open-button" onClick={()=>setStreetOpen(true)}>실제 거리 사진</button>
  </header>
  <section className="real-controls"><b>EARTH SIM · OPEN WORLD</b><span>화면 왼쪽 조이스틱 이동</span><span>화면 드래그 시점 회전</span></section>
  {message&&<div className="real-toast">{message}</div>}
  {streetOpen&&<StreetPhotoPanel location={location} onClose={()=>setStreetOpen(false)}/>}
 </main>;
}
