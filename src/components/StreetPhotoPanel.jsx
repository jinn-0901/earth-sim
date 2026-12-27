import {useEffect,useState} from "react";

const API="https://api.openstreetcam.org/1.0/list/nearby-photos/";
function photoUrl(p,thumbnail=false){
 const value=thumbnail?(p.fileurlTh||p.fileurlLTh||p.fileurlProc||p.fileurl||p.fileUrl||p.filepath||p.path):(p.fileurlProc||p.fileurl||p.fileUrl||p.filepath||p.path||p.fileurlTh||p.fileurlLTh);
 if(!value)return "";
 if(value.startsWith("http://")||value.startsWith("https://"))return value;
 const path=String(value);return "https://api.openstreetcam.org/"+(path.startsWith("/")?path.slice(1):path);
}
function extractPhotos(json){
 const rows=json?.result?.data||json?.data||json?.result||[];
 return (Array.isArray(rows)?rows:[]).map((p)=>({...p,image:photoUrl(p),thumbnail:photoUrl(p,true)})).filter(p=>p.image&&p.status!=="deleted"&&p.visibility!=="private");
}
export default function StreetPhotoPanel({location,onClose}){
 const [photos,setPhotos]=useState([]),[selected,setSelected]=useState(0),[loading,setLoading]=useState(true),[error,setError]=useState("");
 useEffect(()=>{
  const controller=new AbortController();
  const load=async()=>{
   setLoading(true);setError("");setPhotos([]);setSelected(0);
   try{
    const body=new URLSearchParams({lat:String(location.lat),lng:String(location.lon),radius:"500"});
    const response=await fetch(API,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:body.toString(),signal:controller.signal});
    if(!response.ok)throw new Error("거리 사진 서버에 연결하지 못했어.");
    const json=await response.json();
    if(json?.status?.apiCode&&Number(json.status.apiCode)!==600)throw new Error(json.status.apiMessage||"공개 사진을 불러오지 못했어.");
    const list=extractPhotos(json).slice(0,40);
    if(!list.length)throw new Error("이 주변에는 등록된 공개 거리 사진이 없어. 다른 장소를 검색해 봐.");
    setPhotos(list);
   }catch(e){if(e.name!=="AbortError")setError(e.message||"사진을 불러오지 못했어.");}
   finally{if(!controller.signal.aborted)setLoading(false);}
  };
  load();return()=>controller.abort();
 },[location.lat,location.lon]);
 const current=photos[selected];
 const date=current?.shotDate||current?.dateAdded||current?.dateProcessed||"촬영일 정보 없음";
 const heading=Number(current?.heading);
 const headingText=Number.isFinite(heading)?Math.round(heading)+"° 방향":"방향 정보 없음";
 const title=location.label||"선택한 장소";
 return <div className="street-photo-backdrop" role="presentation" onPointerDown={e=>{if(e.target===e.currentTarget)onClose();}}>
  <section className="street-photo-panel" role="dialog" aria-modal="true" aria-label="실제 거리 사진">
   <header className="street-photo-head"><div><b>실제 거리 사진</b><small>{title} 주변 · KartaView 공개 촬영 자료</small></div><button onClick={onClose} aria-label="닫기">×</button></header>
   {loading?<div className="street-photo-state">주변에 등록된 실제 거리 사진을 찾는 중…</div>:error?<div className="street-photo-state">{error}</div>:<>
    <div className="street-photo-view">
     <img src={current.image} alt={title+" 주변 실제 거리 사진"} />
     <button className="street-photo-prev" disabled={selected===0} onClick={()=>setSelected(v=>Math.max(0,v-1))}>‹</button>
     <button className="street-photo-next" disabled={selected===photos.length-1} onClick={()=>setSelected(v=>Math.min(photos.length-1,v+1))}>›</button>
    </div>
    <div className="street-photo-meta"><span>{selected+1} / {photos.length}</span><span>{date}</span><span>{headingText}</span></div>
    <div className="street-photo-strip">{photos.map((p,i)=><button key={p.id||p.filepath||i} className={i===selected?"active":""} onClick={()=>setSelected(i)}><img src={p.thumbnail} alt={"거리 사진 "+(i+1)}/></button>)}</div>
    <footer className="street-photo-credit">사진 제공: KartaView 커뮤니티 · CC BY-SA 4.0. 촬영자: {current.username||current.userName||current.user?.username||"커뮤니티 기여자"} · 촬영 시각: {date}. <a href="https://kartaview.org/" target="_blank" rel="noreferrer">KartaView</a></footer>
   </>}
  </section>
 </div>;
}
