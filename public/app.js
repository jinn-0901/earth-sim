import * as maplibregl from 'https://unpkg.com/maplibre-gl@6.23.1/dist/maplibre-gl.mjs';

const cities = [
  {name:'서울', country:'대한민국', coords:[126.978,37.5665], population:146, zoom:13},
  {name:'도쿄', country:'일본', coords:[139.6917,35.6895], population:182, zoom:12.5},
  {name:'뉴욕', country:'미국', coords:[-74.006,40.7128], population:164, zoom:12.5},
  {name:'런던', country:'영국', coords:[-0.1276,51.5072], population:138, zoom:12.5},
  {name:'파리', country:'프랑스', coords:[2.3522,48.8566], population:112, zoom:13},
  {name:'싱가포르', country:'싱가포르', coords:[103.8198,1.3521], population:96, zoom:12},
  {name:'시드니', country:'호주', coords:[151.2093,-33.8688], population:86, zoom:12},
  {name:'상파울루', country:'브라질', coords:[-46.6333,-23.5505], population:100, zoom:11.5}
];
const firstNames = ['서준','하윤','도윤','지우','민서','예준','서연','시우','지민','수아','현우','유진','민준','채원','준호','소연','이안','나윤','태오','은우','Emma','Liam','Olivia','Noah','Mia','Lucas','Amelia','Ethan','Sofia','Leo','Ava','Oliver','Isabella','Mason','Ella','James'];
const lastNames = ['김','이','박','최','정','강','조','윤','장','임','한','오','송','유','문','Brown','Wilson','Taylor','Martin','Lee','Clark','Hall','Young','King'];
const jobs = ['도시 계획가','교사','요리사','프로그래머','간호사','디자이너','정원사','사진작가','연구원','서점 직원','건축가','학생','음악가','기자','수리 기술자'];
const personalities = ['차분하고 관찰력이 좋은','호기심이 많고 활발한','신중하고 책임감 있는','사교적이고 낙천적인','조용하지만 창의적인','현실적이고 꼼꼼한','독립적이고 자유로운'];
const hobbies = ['사진 촬영','산책','요리','독서','자전거 타기','그림 그리기','음악 감상','식물 가꾸기','수영','새로운 장소 탐방'];
const goals = ['작은 카페를 여는 것','새로운 언어를 배우는 것','지역 사회에 도움이 되는 것','자신만의 작품을 완성하는 것','가족과 더 많은 시간을 보내는 것','새로운 분야를 공부하는 것','안정적인 생활을 만드는 것'];
const activities = ['출근하는 중','카페에서 쉬는 중','업무를 보는 중','친구를 만나러 가는 중','집에서 휴식 중','산책하는 중','장을 보는 중','공부하는 중'];
const icons = ['↗','☕','▤','♧','⌂','⌁','◇','▣'];
const $ = (id) => document.getElementById(id);
const savedChats = JSON.parse(localStorage.getItem('earthsim-chats') || '{}');
let selectedNpc = null, selectedMarker = null, speed = 1, paused = false, simMinutes = 872, day = 1, toastTimer;
const markers = [], cityMarkers = [];

function hash(n){let x=Math.sin(n*127.1+311.7)*43758.5453;return x-Math.floor(x)}
function makeNpc(id, cityIndex, index){
  const city=cities[cityIndex], h=(n)=>hash(id*19+n*7+cityIndex*31);
  const first=firstNames[Math.floor(h(1)*firstNames.length)], last=lastNames[Math.floor(h(2)*lastNames.length)];
  const angle=h(3)*Math.PI*2, radius=.012+Math.sqrt(h(4))*.075;
  const lat=city.coords[1]+Math.cos(angle)*radius, lon=city.coords[0]+Math.sin(angle)*radius/Math.max(.25,Math.cos(city.coords[1]*Math.PI/180));
  const job=jobs[Math.floor(h(5)*jobs.length)], personality=personalities[Math.floor(h(6)*personalities.length)], hobby=hobbies[Math.floor(h(7)*hobbies.length)];
  return {id,name:`${first} ${last}`,age:18+Math.floor(h(8)*48),job,personality,hobby,goal:goals[Math.floor(h(9)*goals.length)],city:city.name,country:city.country,coords:[lon,Math.max(-84,Math.min(84,lat))],activity:activities[Math.floor(h(10)*activities.length)],active:h(11)>.28,seed:id,bio:`${personality} 사람입니다. ${city.name}에서 ${job} 일을 하며 지내고, 여가 시간에는 ${hobby}을(를) 즐깁니다.`};
}
const npcs=[]; let id=1;
cities.forEach((city,ci)=>{for(let i=0;i<city.population;i++)npcs.push(makeNpc(id++,ci,i));});

const map = new maplibregl.Map({container:'map',style:'https://tiles.openfreemap.org/styles/liberty',center:[15,22],zoom:1.55,minZoom:1.2,maxZoom:19,projection:{type:'globe'},attributionControl:false,renderWorldCopies:false,canvasContextAttributes:{antialias:true}});
map.addControl(new maplibregl.NavigationControl({showCompass:true,showZoom:false,visualizePitch:true}),'top-right');
map.on('style.load',()=>{map.setProjection({type:'globe'});});
map.on('load',()=>{
  const style=map.getStyle(); let labelLayer=style.layers.find(l=>l.type==='symbol'&&l.layout?.['text-field'])?.id;
  map.addSource('earthsim-buildings',{type:'vector',url:'https://tiles.openfreemap.org/planet'});
  map.addLayer({id:'earthsim-3d-buildings',source:'earthsim-buildings','source-layer':'building',type:'fill-extrusion',minzoom:14,filter:['!=',['get','hide_3d'],true],paint:{'fill-extrusion-color':['interpolate',['linear'],['get','render_height'],0,'#667783',80,'#8a9ba7',250,'#b5c2cc'],'fill-extrusion-height':['interpolate',['linear'],['zoom'],14,0,15,['get','render_height']],'fill-extrusion-base':['get','render_min_height'],'fill-extrusion-opacity':.78}},labelLayer);
  createMarkers(); updateCoords();
});
map.on('move',updateCoords);
function createMarkers(){
  cities.forEach((city,i)=>{const el=document.createElement('button');el.className='city-marker';el.textContent=city.name;el.addEventListener('click',()=>flyToCity(i));const marker=new maplibregl.Marker({element:el,anchor:'bottom'}).setLngLat(city.coords).addTo(map);cityMarkers.push(marker);});
  npcs.forEach(npc=>{const el=document.createElement('button');el.className='npc-marker';el.title=`${npc.name} · ${npc.job}`;el.setAttribute('aria-label',`${npc.name} 프로필 열기`);el.addEventListener('click',e=>{e.stopPropagation();selectNpc(npc,el);});const marker=new maplibregl.Marker({element:el}).setLngLat(npc.coords).addTo(map);markers.push({npc,marker,el});});
  renderCityList();
}
function renderCityList(){ $('cityList').innerHTML=cities.map((c,i)=>`<button class="city-item" data-city="${i}"><span class="city-name"><i class="city-dot"></i>${c.name}<span>${c.country}</span></span><span>${c.population}</span></button>`).join('');document.querySelectorAll('[data-city]').forEach(b=>b.addEventListener('click',()=>flyToCity(Number(b.dataset.city)))); }
function flyToCity(i){const c=cities[i];map.flyTo({center:c.coords,zoom:c.zoom,pitch:52,bearing:-18,duration:1800,essential:true});$('currentLocation').textContent=`${c.name}, ${c.country}`;document.querySelectorAll('.city-item').forEach((el,j)=>el.classList.toggle('active',i===j));showToast(`${c.name} 지역으로 이동합니다.`);}
function updateCoords(){const c=map.getCenter();$('coordinates').textContent=`${Math.abs(c.lat).toFixed(3)}° ${c.lat>=0?'N':'S'} · ${Math.abs(c.lng).toFixed(3)}° ${c.lng>=0?'E':'W'}`;if(map.getZoom()<3)$('currentLocation').textContent='지구 전체';}
function selectNpc(npc,el){selectedNpc=npc;if(selectedMarker)selectedMarker.classList.remove('selected');selectedMarker=el;el.classList.add('selected');$('emptyProfile').classList.add('hidden');$('profileContent').classList.remove('hidden');$('rightPanel').classList.add('open');$('npcAvatar').textContent=npc.name.split(' ').map(x=>x[0]).slice(0,2).join('');$('npcName').textContent=npc.name;$('npcSubtitle').textContent=`${npc.job} · ${npc.city}, ${npc.country}`;$('npcBio').textContent=npc.bio;$('npcAge').textContent=`${npc.age}세`;$('npcPersonality').textContent=npc.personality.replace('하고 ','');$('npcHobby').textContent=npc.hobby;$('npcState').textContent=npc.active?'활동 중':'휴식 중';$('npcActivity').textContent=npc.activity;$('npcActivityDetail').textContent=`${npc.city}에서 하루를 보내고 있어요.`;$('activityIcon').textContent=icons[activities.indexOf(npc.activity)]||'⌂';$('npcGoal').textContent=npc.goal;$('npcTime').textContent=formatTime(simMinutes);renderChat();}
function renderChat(){const log=$('chatLog'),history=savedChats[selectedNpc.id]||[];log.innerHTML='';if(!history.length){const s=document.createElement('div');s.className='chat-system';s.textContent='대화를 시작해 보세요. 이 인물은 자신만의 성격과 설정을 가지고 있습니다.';log.append(s);}else history.forEach(m=>appendMessage(m.role==='user'?'user':'npc',m.content));log.scrollTop=log.scrollHeight;}
function appendMessage(role,text){const el=document.createElement('div');el.className=`chat-message ${role}`;el.textContent=text;$('chatLog').append(el);$('chatLog').scrollTop=$('chatLog').scrollHeight;}
$('chatForm').addEventListener('submit',async e=>{
  e.preventDefault();
  const message=$('chatInput').value.trim();
  if(!message||!selectedNpc)return;
  $('chatInput').value='';
  const history=savedChats[selectedNpc.id]||[];
  history.push({role:'user',content:message});
  savedChats[selectedNpc.id]=history;
  appendMessage('user',message);
  const pending=document.createElement('div');
  pending.className='chat-message npc';
  pending.textContent='생각하는 중…';
  $('chatLog').append(pending);
  await new Promise(resolve=>setTimeout(resolve,450+Math.random()*550));
  pending.remove();
  const reply=localReply(selectedNpc,message,history);
  appendMessage('npc',reply);
  history.push({role:'assistant',content:reply});
  savedChats[selectedNpc.id]=history.slice(-30);
  try{localStorage.setItem('earthsim-chats',JSON.stringify(savedChats));}catch{}
  $('aiMode').textContent='LOCAL SIM';
});

function localReply(npc,message,history=[]){
  const m=message.toLowerCase();
  if(/안녕|반가|처음/.test(m))return `안녕하세요. 저는 ${npc.name}이에요. ${npc.city}에서 ${npc.job} 일을 하며 지내고 있어요. 당신은 오늘 어떤 하루를 보내고 있나요?`;
  if(/몇 살|나이/.test(m))return `저는 ${npc.age}살이에요. ${npc.city}에서 생활한 지도 꽤 됐죠.`;
  if(/직업|일|회사|학교/.test(m))return `저는 ${npc.city}에서 ${npc.job} 일을 하고 있어요. ${npc.personality} 성격이라 제 방식대로 하루를 보내는 편이에요.`;
  if(/취미|좋아|관심/.test(m))return `쉬는 날에는 ${npc.hobby}을(를) 즐겨요. 바쁜 날에도 그 시간을 조금씩 가지려고 해요.`;
  if(/가족|친구|관계/.test(m))return `주변 사람들과의 관계는 제게 중요해요. 특히 ${npc.goal}을(를) 이루는 과정에서 함께하는 사람이 있다는 게 큰 힘이 되죠.`;
  if(/목표|꿈|미래/.test(m))return `요즘 제 목표는 ${npc.goal}이에요. 아직 모든 게 계획대로 되진 않지만 조금씩 해보려고요.`;
  if(/어디|사는|살아/.test(m))return `저는 ${npc.country} ${npc.city}에서 지내고 있어요. 이 도시의 분위기와 ${npc.hobby}을(를) 즐길 수 있는 장소를 좋아해요.`;
  if(/고마워|감사/.test(m))return `별말씀을요. 이렇게 이야기 나눌 수 있어서 좋네요. 또 궁금한 게 있으면 편하게 물어봐요.`;
  const followups=[
    `그 이야기는 조금 더 생각해 볼 만하네요. 저는 평소 ${npc.hobby}을(를) 하면서 생각을 정리하곤 해요.`,
    `흥미로운 질문이에요. 제 성격이 ${npc.personality} 편이라 그런지, 그런 부분을 천천히 살펴보는 걸 좋아해요.`,
    `요즘 제 일상은 ${npc.activity} 같은 일들로 채워져 있어요. 그런 경험과 연결해서 생각해 볼 수 있을 것 같아요.`,
    `아직 확실한 답은 모르겠지만, 제 목표인 '${npc.goal}'과도 연결되는 이야기 같아요.`
  ];
  return followups[(history.length+message.length+npc.seed)%followups.length];
}
$('closeProfile').addEventListener('click',()=>{$('rightPanel').classList.remove('open');});
$('showPeople').addEventListener('change',e=>markers.forEach(m=>m.marker.getElement().style.display=e.target.checked?'':'none'));
$('showCities').addEventListener('change',e=>cityMarkers.forEach(m=>m.getElement().style.display=e.target.checked?'':'none'));
$('zoomIn').onclick=()=>map.zoomTo(Math.min(19,map.getZoom()+1),{duration:350});$('zoomOut').onclick=()=>map.zoomTo(Math.max(1.2,map.getZoom()-1),{duration:350});$('resetView').onclick=()=>{map.flyTo({center:[15,22],zoom:1.55,pitch:0,bearing:0,duration:1200});$('currentLocation').textContent='지구 전체';};
$('globeButton').onclick=()=>{map.setProjection({type:'globe'});$('globeButton').classList.add('active');$('flatButton').classList.remove('active');};$('flatButton').onclick=()=>{map.setProjection({type:'mercator'});$('flatButton').classList.add('active');$('globeButton').classList.remove('active');};
$('placeSearch').addEventListener('keydown',e=>{if(e.key!=='Enter')return;const q=e.target.value.trim().toLowerCase();const ci=cities.findIndex(c=>(c.name+c.country).toLowerCase().includes(q));if(ci>=0){flyToCity(ci);return;}const npc=npcs.find(n=>n.name.toLowerCase().includes(q)||n.job.toLowerCase().includes(q));if(npc){const m=markers.find(x=>x.npc.id===npc.id);map.flyTo({center:npc.coords,zoom:15,duration:1300});selectNpc(npc,m?.el);return;}showToast('검색 결과가 없습니다.');});
$('timeSlider').addEventListener('input',e=>{simMinutes=Number(e.target.value);updateTimeUI();});
document.querySelectorAll('.speed-button').forEach(b=>b.addEventListener('click',()=>{speed=Number(b.dataset.speed);document.querySelectorAll('.speed-button').forEach(x=>x.classList.toggle('selected',x===b));}));
$('pauseTime').onclick=()=>{paused=!paused;$('pauseTime').textContent=paused?'▶':'Ⅱ';$('pauseTime').title=paused?'재생':'일시정지';};
function formatTime(min){const h=Math.floor(min/60),m=min%60;return `${String(h).padStart(2,'0')}:${String(m).padStart(2,'0')}`;}
function updateTimeUI(){const t=formatTime(simMinutes);$('simTime').textContent=t;$('worldClock').textContent=`${t}:00 UTC`;$('timeSlider').value=simMinutes;$('dayLabel').textContent=`DAY ${String(day).padStart(3,'0')}`;}
setInterval(()=>{if(paused)return;simMinutes+=speed;if(simMinutes>=1440){simMinutes=0;day++;}updateTimeUI();if(Math.random()<.12){const n=npcs[Math.floor(Math.random()*npcs.length)];n.active=simMinutes>360&&simMinutes<1380?Math.random()>.23:Math.random()>.75;n.activity=activities[Math.floor(Math.random()*activities.length)];if(selectedNpc?.id===n.id)selectNpc(n,selectedMarker);$('activeCount').textContent=npcs.filter(x=>x.active).length;}},1000);
$('helpButton').onclick=()=> $('helpModal').classList.remove('hidden');$('closeHelp').onclick=$('gotIt').onclick=()=> $('helpModal').classList.add('hidden');
function showToast(msg){const t=$('toast');t.textContent=msg;t.classList.add('show');clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.classList.remove('show'),2200);}
$('activeCount').textContent=npcs.filter(x=>x.active).length;$('restCount').textContent=npcs.filter(x=>!x.active).length;updateTimeUI();
