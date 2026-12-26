// Same switch as on the other pages; the inline script in <head> already set data-theme.
function applyTheme(theme, animate) {
  const root = document.documentElement;
  if (animate) {
    root.classList.add("theme-anim");
    setTimeout(() => root.classList.remove("theme-anim"), 350);
  }
  root.dataset.theme = theme;
  $("theme-toggle").setAttribute("aria-checked", theme === "dark");
  document.querySelector('meta[name="theme-color"]').content = theme === "dark" ? "#0c0d0c" : "#ebebe9";
}

function initTheme() {
  applyTheme(document.documentElement.dataset.theme || "light", false);
  $("theme-toggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    try { localStorage.setItem("theme", next); } catch {}
    applyTheme(next, true);
  });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    let saved = null;
    try { saved = localStorage.getItem("theme"); } catch {}
    if (!saved) applyTheme(e.matches ? "dark" : "light", true);
  });
}
const $ = id => document.getElementById(id);
initTheme();
const date=new Intl.DateTimeFormat('ru-RU',{weekday:'short',day:'numeric',month:'long'});
const time=new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'});
$('zone').textContent=time.resolvedOptions().timeZone;
const esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const twitch=/^https:\/\/www\.twitch\.tv\/(videos\/\d+|[\w]+)$/;
const safe=u=>/^https:\/\/(?:www\.)?(?:twitch\.tv|youtube\.com|youtu\.be|liquipedia\.net|kick\.com)\//.test(u);
let data=null;
function links(m){
  const urls=(m.links||[]).filter(safe);
  return urls.map((url,i)=>{
    const label=i?(/youtube/i.test(url)?'YouTube ↗':'Эфир '+(i+1)):m.status==='done'?'▶ Запись':m.status==='live'?'▶ Смотреть':'Трансляция ↗';
    const inline=twitch.test(url)&&m.status!=='next';
    return `<a href="${esc(url)}" ${inline?'data-player="true"':''} target="_blank" rel="noopener">${label}</a>`;
  }).join('') || (safe(m.page)?`<a href="${esc(m.page)}" target="_blank" rel="noopener">Турнир ↗</a>`:'');
}
function card(m,stale){
  const live=m.status==='live',done=m.status==='done';
  const score=m.scores.every(Boolean)?m.scores.join(' : '):'VS';
  const team=i=>{
    const winner=done&&Number(m.scores[i])>Number(m.scores[1-i]);
    const name=m.teams[i];
    return `<div class="es-team${winner?' winner':''}"><span>${esc(name==='TBD'?'Не определена':name)}</span><b>${esc(name==='TBD'?'?':name.slice(0,2).toUpperCase())}</b></div>`;
  };
  const details=esc(m.detail).replace(/Day (\d+)/g,'День $1').replace('Playoffs','Плей-офф').replace('Grand Final','Гранд-финал').replace('Group Stage','Групповой этап');
  return `<article class="series ${live?'feature':''}">
    <div class="when"><strong>${live&&!stale?'● LIVE':time.format(m.start*1000)}</strong><small>${live?'Старт '+time.format(m.start*1000):!done&&Date.now()>m.start*1000?'Ждём статус':''}</small></div>
    <div class="matchup">${team(0)}<strong>${esc(score)}</strong>${team(1)}</div>
    <div class="event">${safe(m.page)?`<a href="${esc(m.page)}" target="_blank" rel="noopener">${esc(m.event)}</a>`:esc(m.event)}<small>${details}</small></div>
    <div class="streams">${links(m)}</div></article>`;
}
function render(){
  const done=location.hash==='#results';
  $('scheduleTab').setAttribute('aria-current',done?'false':'page');
  $('resultsTab').setAttribute('aria-current',done?'page':'false');
  if(!data)return;
  const age=Math.max(0,Math.floor(Date.now()/1000-data.updated));
  const stale=age>200;
  $('health').textContent=(stale?'Данные устарели · ':'Обновлено в ')+time.format(data.updated*1000)+(stale?' · '+Math.floor(age/60)+' мин назад':'');
  $('health').classList.toggle('old',stale);
  const filter=$('search').value.toLowerCase().trim();
  const matches=data.matches.filter(m=>(m.status==='done')===done&&(!$('league').value||m.event===$('league').value)&&m.teams.some(t=>t.toLowerCase().includes(filter)));
  const live=matches.filter(m=>m.status==='live');
  const rest=matches.filter(m=>m.status!=='live').sort((a,b)=>done?b.start-a.start:a.start-b.start);
  let html='';
  if(!done){
    html='<h2>'+(stale?'Последние данные об эфирах':'Сейчас в эфире')+'</h2>';
    html+=live.map(m=>card(m,stale)).join('')||'<div class="vacant">Нет подтверждённых эфиров по этому фильтру.</div>';
  }
  html+='<h2>'+(done?'Завершённые матчи':'Ближайшие матчи')+'</h2>';
  let prev='';
  for(const m of rest){
    const day=date.format(m.start*1000);
    if(day!==prev)html+='<h3>'+esc(day)+'</h3>';
    prev=day;
    html+=card(m,stale);
  }
  if(!rest.length)html+='<div class="vacant">Матчей не найдено.</div>';
  if($('board').innerHTML!==html)$('board').innerHTML=html;
}
function update(value){
  if(!value?.matches?.length||!value.updated||value.updated<=data?.updated)return;
  data=value;
  const prior=$('league').value;
  $('league').replaceChildren(new Option('Все турниры',''));
  for(const name of [...new Set(data.matches.map(m=>m.event))].sort())$('league').add(new Option(name,name));
  $('league').value=prior;
  if($('league').selectedIndex<0)$('league').selectedIndex=0;
  render();
}
const watch=$('watch');
$('board').onclick=e=>{
  const link=e.target.closest('[data-player]');
  if(!link||e.ctrlKey||e.metaKey||innerWidth<460)return;
  e.preventDefault();
  const channel=link.href.match(twitch)?.[1];
  if(!channel)return;
  const player=document.createElement('iframe');
  player.allow='autoplay; fullscreen';player.allowFullscreen=true;
  player.title='Трансляция Deadlock';
  const key=channel.startsWith('videos/')?'video=v'+channel.slice(7):'channel='+channel;
  player.src='https://player.twitch.tv/?'+key+'&parent='+location.hostname+'&autoplay=true&muted=true';
  watch.querySelector('section').replaceChildren(player);
  watch.querySelector('strong').textContent=link.closest('article').querySelector('.event a')?.textContent||'Deadlock';
  watch.querySelector('a').href=link.href;watch.showModal();
};
watch.querySelector('button').onclick=()=>watch.close();
watch.onclose=()=>watch.querySelector('section').replaceChildren();
$('search').oninput=$('league').onchange=render;
window.addEventListener('hashchange',()=>{$('league').value='';$('search').value='';render();});
render();
async function connect(){
  const cfg=await fetch('patches/realtime.json').then(r=>r.json());
  const endpoint=cfg.realtimeUrl+'/live/esports.json';
  async function refresh(){
    try{update(await fetch(endpoint,{cache:'no-store'}).then(r=>r.json()));}catch{}
    if(!data)$('health').textContent='Расписание пока недоступно. Повторяем подключение…';
  }
  if(window.EventSource){
    const events=new EventSource(endpoint);
    events.addEventListener('put',e=>{const v=JSON.parse(e.data);if(v.path==='/')update(v.data);else refresh();});
  }
  await refresh();
  setInterval(refresh,60000);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});
}
fetch('esports.json').then(r=>r.json()).then(update).catch(()=>{});
connect().catch(()=>{if(!data)$('health').textContent='Не удалось подключиться к расписанию.';});
setInterval(render,30000);
