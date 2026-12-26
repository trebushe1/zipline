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
let data=null,db='',logos=new Map(),closeChat=()=>{};
function badge(name,live){
  const pair=logos.get(name);
  const dark=live||document.documentElement.dataset.theme==='dark';
  const src=(dark?pair?.dark:pair?.light)||pair?.light||pair?.dark;
  const fallback='<span class="zip-mark" role="img" aria-label="Нет эмблемы команды" title="Нет эмблемы команды"></span>';
  if(!src?.startsWith('/commons/images/')||/default|placeholder|unknown|no[_-]?logo/i.test(src))return fallback;
  return `<span class="emblem"><img alt="" title="${esc(name)}" loading="lazy" referrerpolicy="no-referrer" src="https://liquipedia.net${esc(src)}">${fallback}</span>`;
}
$('board').addEventListener('error',e=>{if(e.target.matches('img'))e.target.hidden=true;},true);
new MutationObserver(()=>render()).observe(document.documentElement,{attributes:true,attributeFilter:['data-theme']});
function links(m){
  if(m.status==='pending')return '';
  const urls=(m.links||[]).filter(safe);
  return urls.map((url,i)=>{
    const label=i?(/youtube/i.test(url)?'YouTube ↗':'Эфир '+(i+1)):m.status==='done'?'▶ Запись':m.status==='live'?'▶ Смотреть':'Трансляция ↗';
    const inline=!!m.room||twitch.test(url);
    return `<a href="${esc(url)}" ${inline?'data-player="true"':''} target="_blank" rel="noopener">${label}</a>`;
  }).join('') || (safe(m.page)?`<a href="${esc(m.page)}" target="_blank" rel="noopener">Турнир ↗</a>`:'');
}
function card(m,stale){
  const live=m.status==='live',done=m.status==='done';
  const score=m.status==='pending'?'—':m.scores.every(Boolean)?m.scores.join(' : '):'VS';
  const team=i=>{
    const winner=done&&Number(m.scores[i])>Number(m.scores[1-i]);
    const name=m.teams[i];
    return `<div class="es-team${winner?' winner':''}"><span>${esc(name==='TBD'?'Не определена':name)}</span>${badge(name,live)}</div>`;
  };
  const details=esc(m.detail).replace(/Day (\d+)/g,'День $1').replace('Playoffs','Плей-офф').replace('Grand Final','Гранд-финал').replace('Group Stage','Групповой этап');
  return `<article data-room="${esc(m.room)}" class="series ${live?'feature':''}">
    <div class="when"><strong>${live&&!stale?'● LIVE':time.format(m.start*1000)}</strong><small>${m.status==='pending'?'Ждём итоговый счёт':done?'Матч закончен':live?'Старт '+time.format(m.start*1000):!done&&Date.now()>m.start*1000?'Ждём статус':''}</small></div>
    <div class="matchup">${team(0)}<strong>${esc(score)}</strong>${team(1)}</div>
    <div class="event">${safe(m.page)?`<a href="${esc(m.page)}" target="_blank" rel="noopener">${esc(m.event)}</a>`:esc(m.event)}<small>${details}</small></div>
    <div class="streams">${live?'<button class="btn radar-btn">Мини-карта</button>':''}${links(m)}</div></article>`;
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
  const matches=data.matches.filter(m=>(['done','pending'].includes(m.status))===done&&(!$('league').value||m.event===$('league').value)&&m.teams.some(t=>t.toLowerCase().includes(filter)));
  const live=matches.filter(m=>m.status==='live').sort((a,b)=>(b.verified||0)-(a.verified||0));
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
function isFinal(m){
  if(m.status==='done')return true;
  const format=/\b(?:bo\s*|best\s+of\s+)(\d{1,2})\b/i.exec(m.detail||'');
  if(!format||!Array.isArray(m.scores)||m.scores.length!==2||!m.scores.every(x=>/^\d+$/.test(String(x))))return false;
  const n=Number(format[1]),[a,b]=m.scores.map(Number);
  if(!n||a+b>n)return false;
  return n%2===0?a+b===n:Math.max(a,b)===(n+1)/2;
}
function finishRadar(m){
  radarActive?.close();radarActive=null;
  location.hash='results';
  const notice=document.createElement('dialog');
  notice.style.cssText='max-width:90vw;padding:26px;background:#101b20;color:#fff4d8;border:1px solid #728982;border-radius:12px;text-align:center';
  const title=document.createElement('strong'),score=document.createElement('h2'),ok=document.createElement('button');
  title.textContent=m.status==='done'?'Матч закончен':'Эфир завершён · ждём итоговый счёт';
  score.textContent=m.teams[0]+'  '+(m.status==='done'?m.scores.join(' : '):' — ')+'  '+m.teams[1];
  ok.className='btn';ok.textContent='К результатам';ok.onclick=()=>notice.close();
  notice.onclose=()=>notice.remove();
  notice.append(title,score,ok);document.body.append(notice);notice.showModal();
}
function update(value){
  if(!value?.matches?.length||!value.updated||value.updated<=data?.updated)return;
  const finals=new Map((data?.matches||[]).filter(m=>m.status==='done').map(m=>[m.room,m]));
  for(const m of value.matches){
    if(m.status!=='done'&&finals.has(m.room)){Object.assign(m,finals.get(m.room));continue;}
    if(m.status!=='done'&&isFinal(m)){
      m.status='done';m.links=(m.links||[]).filter(link=>/twitch\.tv\/videos\//.test(link));
      delete m.map;
    }
  }
  data=value;
  // Fetch the shared snapshot before the user opens a live series.
  if(db)for(const m of data.matches){
    const game=m.map?.game;
    if(m.status!=='live'||!game)continue;
    fetch(db+'/live/objectives/'+game+'.json',{cache:'no-store'}).then(r=>r.json()).then(snap=>{
      if(!snap?.states||String(snap.game)!==String(game))return;
      const key='zipline-buildings:'+game,old=JSON.parse(localStorage.getItem(key));
      const rows=new Map((old?.data||[]).map(r=>[r[0],r]));
      for(const [id,alive] of Object.entries(snap.states)){
        const row=rows.get(id);
        if(typeof alive==='boolean'&&row?.[1]!==false)rows.set(id,[id,alive,row?.[2],row?.[3]]);
      }
      localStorage.setItem(key,JSON.stringify({time:Date.now(),data:[...rows.values()]}));
    }).catch(()=>{});
  }
  if(watch.open && watch.dataset.channel){
    const onAir=data.matches.find(m=>m.status==='live'&&m.links?.includes(watch.dataset.channel));
    const previous=data.matches.find(m=>m.room===watch.dataset.room);
    if(!onAir && previous?.status==='done'){
      watch.querySelector('strong').textContent='Матч закончен · '+previous.teams.join(' — ')+' · '+previous.scores.join(' : ');
      watch.querySelector('section').textContent='Матч закончен';watch.dataset.channel='';
    }
    if(onAir&&onAir.room!==watch.dataset.room){
      closeChat();
      watch.dataset.room=onAir.room;
      watch.querySelector('strong').textContent=onAir.teams.join('  —  ');
      closeChat=startChat(onAir.room);
    }
  }
  showRadar();
  logos=new Map((value.logos||[]).map(l=>[l.name,l]));
  const prior=$('league').value;
  $('league').replaceChildren(new Option('Все турниры',''));
  for(const name of [...new Set(data.matches.map(m=>m.event))].sort())$('league').add(new Option(name,name));
  $('league').value=prior;
  if($('league').selectedIndex<0)$('league').selectedIndex=0;
  render();
}
const watch=$('watch');
$('board').onclick=e=>{
  const feature=e.target.closest('.feature');
  if(feature&&!e.target.closest('a')){
    location.hash='live/'+feature.dataset.room;
    return;
  }
  const link=e.target.closest('[data-player]');
  if(!link||e.ctrlKey||e.metaKey)return;
  e.preventDefault();
  const channel=link.href.match(twitch)?.[1];
  const video=watch.querySelector("section");
  if(channel && innerWidth>=460){
  const player=document.createElement('iframe');
  player.allow='autoplay; fullscreen';player.allowFullscreen=true;
  player.title='Трансляция Deadlock';
  const key=channel.startsWith('videos/')?'video=v'+channel.slice(7):'channel='+channel;
  player.src='https://player.twitch.tv/?'+key+'&parent='+location.hostname+'&autoplay=true&muted=true';
  video.replaceChildren(player);
  }else video.textContent='Открой трансляцию по ссылке ниже. Чат останется здесь.';
  const room=link.closest('article').dataset.room;
  const match=data.matches.find(m=>m.room===room);
  watch.querySelector('strong').textContent=match?.teams.join('  —  ')||'Deadlock';
  watch.dataset.channel=channel&&!channel.startsWith('videos/')?link.href:'';
  watch.dataset.room=room;
  closeChat=startChat(room);
  watch.querySelector('a').href=link.href;watch.showModal();
};
watch.querySelector('button').onclick=()=>watch.close();
watch.onclose=()=>{closeChat();watch.querySelector('section').replaceChildren();};
$('search').oninput=$('league').onchange=render;
window.addEventListener('hashchange',()=>{showRadar();$('league').value='';$('search').value='';render();});
render();
async function connect(){
  const cfg=await fetch('patches/realtime.json').then(r=>r.json());
  db=cfg.realtimeUrl;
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

function startChat(room){
  const chat=$('chat'), log=$('messages'), login=$('chatLogin');
  const form=chat.querySelector('form'),input=form.querySelector('input'),out=chat.querySelector('output');
  const button=form.querySelector('button');
  chat.hidden=!db||!/^[a-f0-9]{24}$/.test(room);
  if(chat.hidden)return ()=>{};
  let closed=false, rows={},pending='',timeout,secret='',last='',version=0;
  input.value='';input.readOnly=false;button.disabled=false;out.textContent='';log.textContent='Подключение…';
  const url=db+'/live/matchChats/'+room+'.json';
  async function session(){
    const seq=++version;
    let state,proof;
    try{state=localStorage.getItem('zipline.steam');proof=localStorage.getItem('zipline.proof');}catch{return;}
    secret='';form.hidden=true;login.hidden=false;
    if(!proof||!/^[a-f0-9]{64}$/.test(state))return;
    try{
      const row=await fetch(db+'/steamLogin/verified/'+state+'.json',{cache:'no-store'}).then(r=>r.json());
      if(!closed&&seq===version&&row?.steam&&row.expires>Date.now()){
        secret=proof;login.hidden=true;form.hidden=false;
      }
    }catch{}
  }
  session();
  window.addEventListener('storage',session);
  function paint(){
    if(closed)return;
    if(pending&&rows[pending]){
      clearTimeout(timeout);pending='';input.readOnly=false;button.disabled=false;input.value='';out.textContent='';
    }
    const items=Object.entries(rows).filter(([,m])=>m?.at>Date.now()/1000-180).sort((a,b)=>a[1].at-b[1].at).slice(-100);
    const signature=items.map(([id])=>id).join(',')||'empty';
    if(last===signature)return;
    last=signature;
    const down=log.scrollHeight-log.scrollTop-log.clientHeight<60;
    log.innerHTML=items.map(([,m])=>`<p><time>${time.format(m.at*1000)}</time> <a href="profile.html?player=${Number(m.player)}" target="_blank" rel="noopener"><bdi>${esc(m.name)}</bdi></a> <bdi>${esc(m.text)}</bdi></p>`).join('')||'<small>Пока тихо. Начни обсуждение матча.</small>';
    if(down)log.scrollTop=log.scrollHeight;
  }
  const stream=new EventSource(url);
  stream.addEventListener('put',event=>{
    const v=JSON.parse(event.data);
    if(v.path==='/')rows=v.data||{};
    else if(v.data)rows[v.path.slice(1)]=v.data;
    else delete rows[v.path.slice(1)];
    paint();
  });
  stream.onerror=()=>{if(!closed&&!pending)out.textContent='Восстанавливаем соединение…';};
  stream.onopen=()=>{if(!closed&&!pending)out.textContent='';};
  const timer=setInterval(paint,3000);
  form.onsubmit=async e=>{
    e.preventDefault();
    const text=input.value.trim();
    if(!secret||!text||pending)return;
    const key=Array.from(crypto.getRandomValues(new Uint8Array(10)),b=>b.toString(16).padStart(2,'0')).join('');
    pending=key;input.readOnly=true;button.disabled=true;out.textContent='Отправляем…';
    const body=JSON.stringify(new URLSearchParams({state:secret,chat:room,key,text}).toString());
    const fail=()=>{
      if(closed||pending!==key)return;
      pending='';input.readOnly=false;button.disabled=false;out.textContent='Нет подтверждения. Проверь вход и попробуй ещё раз.';
    };
    timeout=setTimeout(fail,15000);
    try{
      for(let i=0;i<3&&!closed;i++){
        const slot=crypto.getRandomValues(new Uint8Array(1))[0]%16;
        const r=await fetch(db+'/steamLogin/inbox/'+slot.toString(16)+'.json',{method:'PUT',body,signal:AbortSignal.timeout(7000)});
        if(r.ok)return;
      }
      fail();
    }catch{fail();}
  };
  return ()=>{closed=true;stream.close();clearInterval(timer);clearTimeout(timeout);form.onsubmit=null;window.removeEventListener('storage',session);log.replaceChildren();};
}

let radarModule=null, radarActive=null;
async function showRadar(){
  const room=location.hash.match(/^#live\/([a-f0-9]{24})$/)?.[1];
  if(!room||!data){
    if(radarActive){
      const current=data?.matches.find(m=>m.room===radarActive.room);
      if(current?.status==='live'){radarActive.hide();radarActive.update(current);}
      else{radarActive.close();radarActive=null;}
    }
    return;
  }
  const match=data.matches.find(m=>m.room===room);
  if(match&&match.status!=='live'){finishRadar(match);return;}
  if(!match){if(radarActive)radarActive.update(null);return;}
  if(radarActive?.room===room){radarActive.update(match);radarActive.show();return;}
  radarActive?.close();radarActive=null;
  radarModule??=import('./radar.js?v=10');
  const mod=await radarModule;
  if(location.hash==='#live/'+room&&!radarActive?.room&&data.matches.find(m=>m.room===room)?.status==='live')radarActive=mod.openRadar(data.matches.find(m=>m.room===room),db);
}
