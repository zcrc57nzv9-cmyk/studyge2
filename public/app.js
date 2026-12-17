/* GeoWorld MVP. Map data and search are provided by OpenStreetMap services. */
const map = L.map('map', {worldCopyJump:true, zoomControl:true}).setView([22,5],2);
const tileLayers = {
  standard: L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'}),
  physical: L.tileLayer('https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',{maxZoom:17,attribution:'© OpenTopoMap (CC-BY-SA)'}),
  humanitarian: L.tileLayer('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors, HOT'})
};
let currentLayer='standard'; tileLayers.standard.addTo(map);
let riverLayer=null, borderLayer=null, quizQuestions=[], questionIndex=0, quizScore=0, quizKind='capital';
const $=id=>document.getElementById(id);
const titleMap={standard:'Политическая карта мира',physical:'Физическая карта мира',humanitarian:'Подробная карта мира'};
document.querySelectorAll('.layer').forEach(btn=>btn.addEventListener('click',()=>{
  Object.values(tileLayers).forEach(layer=>map.removeLayer(layer));
  currentLayer=btn.dataset.layer;tileLayers[currentLayer].addTo(map);
  document.querySelectorAll('.layer').forEach(b=>b.classList.toggle('active',b===btn));
  $('mapTitle').textContent=titleMap[currentLayer];
}));
$('worldBtn').onclick=()=>map.setView([22,5],2);

function renderDetails(title,type,description,rows=[]){
  $('details').innerHTML=`<span class="eyebrow">${escapeHtml(type||'ГЕОГРАФИЧЕСКИЙ ОБЪЕКТ')}</span><h2>${escapeHtml(title)}</h2><p>${escapeHtml(description||'Дополнительное описание для этого объекта пока не найдено.')}</p>`+
    rows.map(([k,v])=>`<div class="fact"><span>${escapeHtml(k)}</span><b>${escapeHtml(v)}</b></div>`).join('');
}
function escapeHtml(s){return String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
async function lookup(q){
  const url='https://nominatim.openstreetmap.org/search?format=jsonv2&addressdetails=1&namedetails=1&limit=5&q='+encodeURIComponent(q);
  const response=await fetch(url,{headers:{'Accept-Language':'ru'}});
  if(!response.ok)throw new Error('Сервис поиска временно недоступен.');
  return response.json();
}
async function search(){
  const q=$('search').value.trim();if(!q)return;
  $('searchStatus').textContent='Ищем объект…';
  try{
    const results=await lookup(q);
    if(!results.length){$('searchStatus').textContent='Ничего не найдено. Попробуй другое название.';return;}
    const r=results[0],lat=+r.lat,lon=+r.lon;
    map.setView([lat,lon],Math.max(7,map.getZoom()));
    L.popup().setLatLng([lat,lon]).setContent(`<b>${escapeHtml(r.name||q)}</b><br>${escapeHtml(r.type||r.class||'Объект')}`).openOn(map);
    const address=r.address||{};
    renderDetails(r.name||q,translateType(r.type||r.class),r.display_name,[
      ['Тип объекта',translateType(r.type||r.class)],
      ...(address.country?[['Страна',address.country]]:[]),
      ['Координаты',`${lat.toFixed(4)}, ${lon.toFixed(4)}`]
    ]);
    $('searchStatus').textContent='Объект найден на карте.';
  }catch(e){$('searchStatus').textContent=e.message||'Ошибка поиска.';}
}
function translateType(t){const d={country:'Страна',city:'Город',town:'Город',village:'Населённый пункт',river:'Река',strait:'Пролив',lake:'Озеро',island:'Остров',sea:'Море',ocean:'Океан',administrative:'Административная территория',mountain:'Гора',bay:'Залив',waterway:'Водный объект'};return d[t]||'Географический объект';}
$('searchBtn').onclick=search;$('search').addEventListener('keydown',e=>{if(e.key==='Enter')search();});

map.on('click',async e=>{
  try{
    const url=`https://nominatim.openstreetmap.org/reverse?format=jsonv2&lat=${e.latlng.lat}&lon=${e.latlng.lng}&zoom=${Math.max(3,Math.min(map.getZoom(),16))}&addressdetails=1`;
    const r=await fetch(url,{headers:{'Accept-Language':'ru'}});if(!r.ok)throw new Error();
    const d=await r.json(),a=d.address||{};
    const name=d.name||a.city||a.town||a.village||a.country||'Точка на карте';
    const rows=[['Координаты',`${e.latlng.lat.toFixed(4)}, ${e.latlng.lng.toFixed(4)}`]];
    if(a.country)rows.unshift(['Страна',a.country]);
    if(a.state)rows.push(['Регион',a.state]);
    renderDetails(name,translateType(d.type||d.class),d.display_name,rows);
  }catch(_){renderDetails('Точка на карте','Координаты','Для этой точки сервис не вернул подробную информацию.',[['Широта',e.latlng.lat.toFixed(4)],['Долгота',e.latlng.lng.toFixed(4)]]);}
});

// Overpass API: loads waterways visible in the current map viewport when requested.
$('rivers').addEventListener('change',async e=>{
  if(!e.target.checked){if(riverLayer)map.removeLayer(riverLayer);riverLayer=null;return;}
  $('searchStatus').textContent='Загружаем реки в видимой области…';
  try{await loadRivers();$('searchStatus').textContent='Водные объекты загружены для текущей области.';}
  catch(err){e.target.checked=false;$('searchStatus').textContent='Не удалось загрузить реки. Попробуй позже или приблизь карту.';}
});
async function loadRivers(){
  if(riverLayer)map.removeLayer(riverLayer);
  const b=map.getBounds(),bbox=[b.getSouth(),b.getWest(),b.getNorth(),b.getEast()].join(',');
  const query=`[out:json][timeout:25];(way["waterway"~"river|canal|stream"](${bbox}););out geom;`;
  const res=await fetch('https://overpass-api.de/api/interpreter',{method:'POST',body:'data='+encodeURIComponent(query)});
  if(!res.ok)throw new Error('Overpass unavailable');
  const data=await res.json(),features=[];
  for(const el of data.elements||[]){if(el.geometry?.length>1)features.push({type:'Feature',properties:{name:el.tags?.name||'Водный объект',kind:el.tags?.waterway||'waterway'},geometry:{type:'LineString',coordinates:el.geometry.map(p=>[p.lon,p.lat])}});}
  riverLayer=L.geoJSON({type:'FeatureCollection',features},{style:{color:'#648c9a',weight:2.5,opacity:.85},onEachFeature:(f,l)=>l.on('click',()=>renderDetails(f.properties.name,'Река или водный путь','Географический водный объект из открытых данных OpenStreetMap.',[['Категория',f.properties.kind]]))}).addTo(map);
}
map.on('moveend',()=>{if($('rivers').checked)loadRivers().catch(()=>{});});

// Optional boundary overlay, queried for administrative boundary ways in current view.
$('borders').addEventListener('change',async e=>{
  if(!e.target.checked){if(borderLayer)map.removeLayer(borderLayer);borderLayer=null;return;}
  $('searchStatus').textContent='Загружаем границы…';
  try{await loadBorders();$('searchStatus').textContent='Границы загружены.';}catch(_){e.target.checked=false;$('searchStatus').textContent='Не удалось загрузить границы.';}
});
async function loadBorders(){
  if(borderLayer)map.removeLayer(borderLayer);
  const b=map.getBounds(),bbox=[b.getSouth(),b.getWest(),b.getNorth(),b.getEast()].join(',');
  const q=`[out:json][timeout:25];(way["boundary"="administrative"]["admin_level"~"2|3"](${bbox}););out geom;`;
  const res=await fetch('https://overpass-api.de/api/interpreter',{method:'POST',body:'data='+encodeURIComponent(q)});
  if(!res.ok)throw new Error();
  const data=await res.json(),features=[];
  for(const el of data.elements||[]){if(el.geometry?.length>2)features.push({type:'Feature',properties:{name:el.tags?.name||'Граница'},geometry:{type:'LineString',coordinates:el.geometry.map(p=>[p.lon,p.lat])}});}
  borderLayer=L.geoJSON({type:'FeatureCollection',features},{style:{color:'#a27643',weight:1.3,dashArray:'4 4',opacity:.8},onEachFeature:(f,l)=>l.on('click',()=>renderDetails(f.properties.name,'Административная граница','Линия границы из открытых картографических данных.'))}).addTo(map);
}
$('borders').checked=false;

// Country learning data from REST Countries API, cached for this browser session.
let countries=[];
async function getCountries(){
  if(countries.length)return countries;
  const res=await fetch('https://restcountries.com/v3.1/all?fields=name,capital,flags,translations,cca2,region');
  if(!res.ok)throw new Error('Не удалось загрузить список стран.');
  const data=await res.json();
  countries=data.filter(c=>c.name?.common&&c.capital?.[0]).map(c=>({
    name:c.translations?.rus?.common||c.name.common,
    capital:c.capital[0],
    flag:c.flags?.svg||c.flags?.png||'',
    region:c.region||'',
    code:c.cca2
  })).sort((a,b)=>a.name.localeCompare(b.name,'ru'));
  return countries;
}
function shuffle(a){return [...a].sort(()=>Math.random()-.5);}
function beginQuiz(kind='capital'){
  quizKind=kind;questionIndex=0;quizScore=0;
  $('quizContent').innerHTML='<p class="muted">Загружаем учебные данные…</p>';
  getCountries().then(data=>{
    if(data.length<4)throw new Error('Недостаточно данных для викторины.');
    const pool=shuffle(data).slice(0,12);
    quizQuestions=pool.map(country=>{
      const wrong=shuffle(data.filter(c=>c.code!==country.code)).slice(0,3);
      const opts=shuffle([country,...wrong]);
      let prompt=kind==='capital'?`Какова столица страны «${country.name}»?`:kind==='flag'?`Какой стране принадлежит этот флаг? <img class="flag-question" src="${country.flag}" alt="Флаг" />`:`На каком континенте расположена страна «${country.name}»?`;
      let correct=kind==='capital'?country.capital:kind==='flag'?country.name:country.region;
      let options=kind==='capital'?shuffle([country.capital,...shuffle(data.filter(c=>c.code!==country.code).map(c=>c.capital)).slice(0,3)]):kind==='flag'?opts.map(c=>c.name):shuffle([country.region,...['Africa','Americas','Asia','Europe','Oceania'].filter(x=>x!==country.region).slice(0,3)]);
      return {prompt,correct,options,country};
    });
    showQuestion();
  }).catch(err=>{$('quizContent').textContent=err.message;});
}
function showQuestion(){
  if(questionIndex>=quizQuestions.length){$('quizContent').innerHTML=`<p class="eyebrow">ТРЕНИРОВКА ЗАВЕРШЕНА</p><h3>Результат: ${quizScore} из ${quizQuestions.length}</h3><p class="result">Продолжай исследовать мир и возвращайся к тренировкам.</p><button class="gold-btn" onclick="beginQuiz('${quizKind}')">Пройти ещё раз</button>`;return;}
  const q=quizQuestions[questionIndex];
  $('quizContent').innerHTML=`<p class="eyebrow">ВОПРОС ${questionIndex+1} ИЗ ${quizQuestions.length} · ОЧКИ ${quizScore}</p><div class="quiz-question">${q.prompt}</div>${q.options.map((v,i)=>`<button class="answer" data-i="${i}">${escapeHtml(v)}</button>`).join('')}<div id="quizFeedback"></div>`;
  document.querySelectorAll('.answer').forEach(btn=>btn.onclick=()=>answer(Number(btn.dataset.i)));
}
function answer(i){
  const q=quizQuestions[questionIndex],chosen=q.options[i];
  document.querySelectorAll('.answer').forEach((b,j)=>{b.disabled=true;if(q.options[j]===q.correct)b.classList.add('good');if(j===i&&chosen!==q.correct)b.classList.add('bad');});
  const ok=chosen===q.correct;if(ok)quizScore++;
  $('quizFeedback').innerHTML=`<p class="result">${ok?'Верно!':'Правильный ответ: '+escapeHtml(q.correct)}</p><button class="gold-btn" id="nextQuestion">${questionIndex===quizQuestions.length-1?'Показать результат':'Следующий вопрос'}</button>`;
  $('nextQuestion').onclick=()=>{questionIndex++;showQuestion();};
}
document.querySelectorAll('[data-quiz]').forEach(b=>b.addEventListener('click',()=>beginQuiz(b.dataset.quiz)));
document.querySelectorAll('.nav').forEach(b=>b.addEventListener('click',()=>{
  document.querySelectorAll('.nav').forEach(n=>n.classList.toggle('active',n===b));
  if(b.dataset.view==='quiz')beginQuiz('capital');
  if(b.dataset.view==='learn')beginQuiz('country');
  if(b.dataset.view==='atlas')map.setView([22,5],2);
}));
$('startDefault').onclick=()=>beginQuiz('capital');
