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
const base = 76561197960265728n;
const api = 'https://api.deadlock-api.com/v1/players/';
const endpoint = 'https://steamcommunity.com/openid/login';
const ns = 'http://specs.openid.net/auth/2.0';
const url = new URL(location.href);
const page = url.origin + url.pathname;
const saved = 'zipline.steam';
const proof = 'zipline.proof';
const digest = async secret => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret))),b=>b.toString(16).padStart(2,'0')).join('');
const pending = 'zipline.pending';
const message = text => $('notice').textContent = text;
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b=>b.toString(16).padStart(2,'0')).join('');
const wait = ms => new Promise(resolve=>setTimeout(resolve,ms));
async function get(path) {
  const r = await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(16000)});
  if (!r.ok) throw Error(String(r.status));
  return r.json();
}
async function database(){
  const cfg = await get('patches/realtime.json');
  if (!cfg.realtimeUrl) throw Error('offline');
  return cfg.realtimeUrl+'/steamLogin/';
}
$('signin').onclick = async () => {
  try {
    const db = await database();
    if (!(await get(db+'verified/status.json'))?.expires) throw Error();
    const secret = random();
    const state = await digest(secret);
    sessionStorage.setItem(proof,secret);
    sessionStorage.setItem(pending,state);
    const select = ns+'/identifier_select';
    location.assign(endpoint+'?'+new URLSearchParams({
      'openid.ns':ns,'openid.mode':'checkid_setup','openid.identity':select,'openid.claimed_id':select,
      'openid.realm':new URL('./',page).href,'openid.return_to':page+'?state='+state
    }));
  } catch { message('Проверка Steam временно недоступна. Можно открыть профиль по ID.'); }
};
$('logout').onclick = () => {
  localStorage.removeItem(saved);
  localStorage.removeItem(proof);
  sessionStorage.removeItem(pending);
  location.replace(page);
};
async function login() {
  const params = url.searchParams;
  const callback = params.has('state') || params.has('openid.mode');
  if (callback) history.replaceState(null,'',page);
  const state = callback ? params.get('state') : localStorage.getItem(saved);
  if (!callback && (!state || params.has("player"))) {
    const id = params.get('player');
    if (state) { $("signin").textContent="Мой профиль"; $("signin").onclick=()=>location.assign(page); }
    if (/^[1-9][0-9]{0,9}$/.test(id) && Number(id)<=4294967295) return load(String(base+BigInt(id)));
    return;
  }
  if (!/^[a-f0-9]{64}$/.test(state) || (callback && (state !== sessionStorage.getItem(pending) ||
      params.get('openid.mode') !== 'id_res'))) return message('Вход отменён или устарел. Попробуйте снова.');
  message('Проверяем вход через Steam…');
  const db = await database();
  if (callback) {
    sessionStorage.removeItem(pending);
    let queued = false;
    const start = parseInt(random()[0],16);
    for(let i=0;i<4;i++){
      const slot = ((start+i)%16).toString(16);
      const r = await fetch(db+'inbox/'+slot+'.json',{method:'PUT',body:JSON.stringify('state='+state+'&'+new URLSearchParams([...params].filter(([key])=>key.startsWith('openid.')))),signal:AbortSignal.timeout(9000)});
      if(r.ok){queued=true;break;}
    }
    if(!queued) throw Error();
  }
  for(let i=0;i<(callback?20:1);i++){
    if(callback) await wait(1200);
    const row = await get(db+'verified/'+state+'.json').catch(err=>{
      if(err.message==='401'||err.message==='403') return null;
      throw err;
    });
    if(row?.expires>0 && /^765[0-9]{14}$/.test(row.steam)){
      if(callback){
        localStorage.setItem(proof,sessionStorage.getItem(proof)||'');
        sessionStorage.removeItem(proof);
      }
      localStorage.setItem(saved,state);
      $('logout').hidden = false;
      $('signin').hidden = true;
      $('lookup').hidden = true;
      return load(row.steam,true);
    }
  }
  localStorage.removeItem(saved);
  message('Steam не подтвердил вход или сессия истекла. Войдите ещё раз.');
}
const modes = ['Все','Рейтинговые','Обычные','Street Brawl','Другие'];
function mode(m){
  if(m.game_mode===4) return 3;
  if(m.game_mode!==1) return 4;
  if(m.match_mode===4 || m.ranked_calibration_match===1 || m.ranked_delta!=null) return 1;
  return m.match_mode===1?2:4;
}
function outcome(m){
  // Older entries use zero for an unknown individual outcome. Fall back to the winning team.
  return m.player_match_outcome || ([0,1].includes(m.match_result)?(m.match_result===m.player_team?1:2):0);
}
const pct = rows => {
  const wins = rows.filter(m=>outcome(m)===1).length;
  const losses = rows.filter(m=>outcome(m)===2).length;
  return [wins,losses,wins+losses?(100*wins/(wins+losses)).toFixed(1)+'%':'—'];
};
const escape = s => String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
let matches=[], heroes={}, selected=0, limit=15, request=0;
function hero(id){
  const h=heroes[id];
  return '<img alt="" src="'+(h?.icon?'heroes/icons/'+encodeURIComponent(h.icon):'assets/icon.png')+'"><div><b>'+escape(h?.name||'Герой '+Number(id))+'</b>';
}
function draw(){
  const rows=matches.filter(m=>!selected||mode(m)===selected);
  $('modes').innerHTML=modes.map((name,i)=>`<button class="btn" aria-pressed="${selected===i}" data-mode="${i}">${name} · ${i?matches.filter(m=>mode(m)===i).length:matches.length}</button>`).join('');
  const [w,l,wr]=pct(rows);
  const sum=k=>rows.reduce((s,m)=>s+Number(m[k]||0),0);
  const kills=sum('player_kills'), deaths=sum('player_deaths'), assists=sum('player_assists');
  const metric=(label,value,detail)=>`<div class="metric"><small>${label}</small><strong>${value}</strong><span>${detail}</span></div>`;
  $('metrics').innerHTML=metric('Матчи',rows.length,'Победы '+w+' · Поражения '+l)+metric('Винрейт',wr,(rows.length-w-l)+' без результата')+
    metric('KDA',rows.length?((kills+assists)/Math.max(deaths,1)).toFixed(2):'—',kills+' / '+deaths+' / '+assists)+
    metric('В игре',(sum('match_duration_s')/3600).toFixed(1)+' ч',rows.length?Math.round(sum('match_duration_s')/60/rows.length)+' мин за матч':'—');
  const groups=new Map();
  for(const m of rows){
    if(!groups.has(m.hero_id)) groups.set(m.hero_id,[]);
    groups.get(m.hero_id).push(m);
  }
  $('picks').innerHTML=[...groups].sort((a,b)=>b[1].length-a[1].length).slice(0,6).map(([id,list])=>
    `<div class="pick">${hero(id)}<small>Матчей · ${list.length}</small></div><b>${pct(list)[2]}</b></div>`).join('')||'Пока нет данных';
  $('games').innerHTML=rows.slice(0,limit).map(m=>{
    const result=outcome(m), duration=Number(m.match_duration_s);
    const score=mode(m)===3 && m.brawl_score_team0!=null?' · '+Number(m['brawl_score_team'+m.player_team])+' : '+Number(m['brawl_score_team'+(1-m.player_team)]):'';
    return `<div class="match">${hero(m.hero_id)}<small>${new Date(m.start_time*1000).toLocaleDateString('ru-RU')} · #${Number(m.match_id)}</small></div>
      <div><b class="${result===1?'win':result===2?'loss':''}">${result===1?'Победа':result===2?'Поражение':'Без зачёта'}${score}</b><small>${modes[mode(m)]}</small></div>
      <div>${Number(m.player_kills)} / ${Number(m.player_deaths)} / ${Number(m.player_assists)}<small>${Math.floor(duration/60)}:${String(duration%60).padStart(2,'0')} · ${(m.net_worth/1000).toFixed(1)} тыс. душ</small></div></div>`;
  }).join('')||'В доступной истории нет матчей этого режима.';
  $('more').hidden=limit>=rows.length;
}
$('modes').onclick=e=>{if(e.target.dataset.mode){selected=Number(e.target.dataset.mode);limit=15;draw();}};
$('more').onclick=()=>{limit+=15;draw();};
async function load(steam,verified=false){
  const id=Number(BigInt(steam)-base), seq=++request;
  $('stats').hidden=$('avatar').hidden=true;
  if(!verified) history.replaceState(null,'',page+'?player='+id);
  $('nickname').textContent='Игрок '+id;
  $('account').textContent='SteamID '+steam;
  $('tagline').textContent=verified?'STEAM / МОЙ ПРОФИЛЬ':'DEADLOCK / ПУБЛИЧНЫЙ ПРОФИЛЬ';
  message('Загружаем матчи…');
  try{
    const [list,info,assets]=await Promise.all([get(api+id+'/match-history'),get(api+'steam?account_ids='+id).catch(()=>[]),get('heroes/index.json').catch(()=>({heroes:[]}))]);
    if(seq!==request)return;
    const player=info[0];
    if(player?.personaname) $('nickname').textContent=player.personaname;
    if(/^https:\/\/avatars\.steamstatic\.com\//.test(player?.avatarfull)){
      $('avatar').src=player.avatarfull;
      $('avatar').hidden=false;
    }
    heroes=Object.fromEntries(assets.heroes.map(h=>[h.id,h]));
    matches=list.filter(m=>m.account_id===id).sort((a,b)=>b.start_time-a.start_time);
    selected=0;limit=15;draw();
    $('stats').hidden=false;
    renderAwards(id,verified,seq).catch(()=>{if(seq===request) $('awards').textContent='Витрина временно недоступна.';});
    message(matches.length?'':'История пуста или недоступна в Deadlock API.');
  }catch(err){
    if(seq===request)message(err.message==='429'?'Лимит запросов исчерпан. Повторите позже.':'Не удалось получить историю. Проверьте ID или повторите позже.');
  }
}
$('lookup').onsubmit=e=>{
  e.preventDefault();
  const raw=$('sid').value.trim().replace(/^https?:\/\/steamcommunity\.com\/profiles\/(\d+)\/?$/,'$1');
  if(/^\d{1,17}$/.test(raw)){
    let steam=BigInt(raw);
    if(steam<=4294967295n) steam+=base;
    if(steam>base && steam<=base+4294967295n) return load(String(steam));
  }
  message('Введите числовой SteamID64 или ID игрока.');
};
login().catch(()=>message('Проверка входа недоступна. Повторите попытку позже.'));

const rewards={globe:'Снежный шар',small:'Чашка',medium:'Музыкальная шкатулка',large:'Эльф'};
const roster=[6,15,11,17,13,1,20,12,4,31,8,52,18,10,50,2,19,3,35,25,7,27];
const trophy=$('trophy');
async function openReward(key){
  if(!Object.hasOwn(rewards,key))return;
  trophy.innerHTML=`<div class="cmp"><div class="cmp-head"><strong>${rewards[key]}</strong><button class="cmp-close" aria-label="Закрыть">×</button></div>
    <figure class="cmp-pane"><figcaption>Модель из игры<button class="link-btn" data-glass hidden>Убрать стекло</button><button class="btn" data-png="reward" disabled>Скачать PNG</button></figcaption>
    <div class="cmp-stage"><canvas data-src="awards/${key}.glb"></canvas><span role="status">Загрузка модели…</span></div></figure></div>`;
  trophy.querySelector('.cmp-close').onclick=()=>trophy.close();
  trophy.showModal();
  const status=trophy.querySelector('[role=status]');
  try{
    const {mount}=await import('./patch-viewer.js');
    if(trophy.open && status.isConnected)mount(trophy,key,message);
  }catch{status.textContent='Не удалось открыть 3D. Проверьте поддержку WebGL.';}
}
function rewardButton(key){
  return `<button class="prize" data-prize="${key}"><img src="awards/${key}.png" alt=""><b>${rewards[key]} ↗ 3D</b></button>`;
}
function badge(id,detail=''){
  return `<span class="skin">${hero(id)}<small>${detail}</small></div></span>`;
}
async function renderAwards(id,owner,seq){
  const area=$('awards');
  $('hideout').hidden=true;
  $('hideout').replaceChildren();
  area.innerHTML='<h2>Зимние события</h2>Загружаем витрину…';
  const winter=matches.filter(m=>m.start_time>=Date.UTC(2024,11,18)/1000 && m.start_time<Date.UTC(2025,0,1)/1000);
  const db=await database();
  const path=db.replace(/steamLogin\/$/,'live/eventAwards/')+id+'.json';
  const [col,events]=await Promise.all([
    get(path).then(v=>v||{}).catch(()=>null),
    get('https://api.deadlock-api.com/v1/matches/metadata?account_ids='+id+'&only_filtered_players=true&min_unix_timestamp=1764547200&max_unix_timestamp=1769904000&extra_player_columns=earned_holiday_award_2025&limit=1000').catch(()=>null)
  ]);
  if(seq!==request)return;
  const earned=new Map();
  for(const match of events||[])for(const p of match.players||[]){
    if(p.account_id===id && p.earned_holiday_award_2025===true)earned.set(p.hero_id,Number(match.match_id));
  }
  const skins=roster.filter(k=>col?.skins?.includes(k));
  const models=Object.keys(rewards).filter(k=>col?.awards?.includes(k));
  const gift=models.filter(k=>k!=='globe');
  const played=[...new Set(winter.map(m=>m.hero_id))];
  const hasGlobe=models.includes('globe');
  area.innerHTML=`<h2>Зимние события</h2><div class="winter-grid">
    <article class="panel season"><small>ЗИМА 2024 · ${hasGlobe||skins.length?'ОТМЕТИЛ ИГРОК':'ИСТОРИЯ МАТЧЕЙ'}</small>
    <div class="winter-row">${hasGlobe||winter.length||skins.length?rewardButton('globe'):''}
    <div><b>${hasGlobe?'Шар в коллекции':winter.length?'Матчей 18–31 декабря · '+winter.length:'Нет отметки о награде'}</b>
    ${!hasGlobe && (winter.length||skins.length)?'<p>Шар показан как символ события. Владение не подтверждено.</p>':''}
    ${skins.length?'<p>Зимние скины по данным игрока</p>':winter.length?'<p>Герои в матчах. Сведения о скинах недоступны.</p>':'<p>Игра не публикует список скинов за 2024 год.</p>'}</div></div>
    <div class="skins">${(skins.length?skins:played).map(k=>badge(k)).join('')}</div></article>
    <article class="panel season"><small>ЗИМА 2025 · DEADLOCK API</small>
    <b>${earned.size?'Героев с наградой · '+earned.size:events?'Нет подтверждённых наград':'История наград недоступна'}</b>
    <p>Отметки о награде в доступных матчах за декабрь и январь.</p>
    <div class="skins">${[...earned].map(([k,num])=>badge(k,'Матч #'+num)).join('')}</div></article>
    ${gift.length?`<article class="panel season gifts"><small>ЗИМА 2026 · ОТМЕТИЛ ИГРОК</small><div class="skins">${gift.map(rewardButton).join('')}</div></article>`:''}</div>
    ${!col?'<p>Не удалось загрузить отметки игрока.</p>':''}
    ${owner && col?`<details class="season panel"><summary>Редактировать мою витрину</summary>
      <p>Отметь свои награды. После сохранения их увидят все посетители профиля. Чтобы убрать отметки, сними флажки и сохрани.</p>
      <form><fieldset><legend>Зима 2024 · Скины</legend>${roster.map(k=>`<label><input type="checkbox" name="skins" value="${k}" ${skins.includes(k)?'checked':''}>${escape(heroes[k]?.name||k)}</label>`).join('')}</fieldset>
      <fieldset><legend>Украшения убежища</legend>${Object.keys(rewards).map(k=>`<label><input type="checkbox" name="awards" value="${k}" ${models.includes(k)?'checked':''}>${k==='globe'?'2024':'2026'} · ${rewards[k]}</label>`).join('')}</fieldset>
      <button class="btn">Сохранить публично</button> <output></output></form></details>`:''}`;
  area.onclick=e=>{const b=e.target.closest('[data-prize]');if(b)openReward(b.dataset.prize);};
  const form=area.querySelector('form');
  const counts=new Map();
  for(const m of matches) counts.set(m.hero_id,(counts.get(m.hero_id)||0)+1);
  const favorite=[...counts].sort((a,b)=>b[1]-a[1]).find(([k])=>heroes[k]?.file)?.[0]||6;
  const room=$('hideout');
  room.hidden=false;
  room.innerHTML=`<h2>Личное убежище</h2><button class="btn" id="enter-room">Открыть в 3D →</button><div id="room-stage"></div>`;
  let layout=col?.room;
  const enter=$('enter-room');
  enter.onclick=async()=>{
    const stage=$('room-stage');
    enter.disabled=true;
    stage.textContent='Готовим комнату…';
    try{
      const {buildRoom}=await import('./room.js');
      if(!stage.isConnected || seq!==request)return;
      const dispose=buildRoom(stage,{id,heroes,favorite,models,rewards,layout,earned,counts,
        matches:matches.length,wins:pct(matches)[0],name:$('nickname').textContent,
        viewPrize:openReward,save:form?async next=>{
          const revision=await publish(models,skins,next);
          layout=next;
          return revision;
        }:null});
      enter.textContent='Закрыть убежище';
      const observer=new MutationObserver(()=>{if(!stage.isConnected){dispose();observer.disconnect();}});
      observer.observe(room,{childList:true});
      const start=enter.onclick;
      enter.onclick=()=>{
        observer.disconnect();dispose();stage.replaceChildren();
        enter.textContent='Открыть в 3D →';enter.onclick=start;
      };
    }catch(err){console.error(err);stage.textContent='Не удалось открыть комнату. Проверьте поддержку WebGL.';}
    finally{enter.disabled=false;}
  };
  if(url.searchParams.get('room')==='1'){enter.click();room.scrollIntoView();}
  async function publish(awards,chosen,next){
    const secret=localStorage.getItem(proof);
    if(!secret || await digest(secret)!==localStorage.getItem(saved))
      throw Error('Для редактирования выйди и снова войди через Steam.');
    const revision=random().slice(0,16);
    const query=new URLSearchParams({state:secret,awards:awards.join(','),skins:chosen.join(','),revision});
    if(next)query.set('room',next);
    for(let i=0;i<3;i++){
      const response=await fetch(db+'inbox/'+random()[0]+'.json',{method:'PUT',body:JSON.stringify(query.toString()),signal:AbortSignal.timeout(9000)});
      if(response.ok)break;
      if(i===2)throw Error('Очередь занята. Попробуй снова.');
    }
    for(let i=0;i<12;i++){
      await wait(1200);
      if((await get(path))?.revision===revision)return revision;
    }
    throw Error('Не удалось подтвердить сохранение. Обнови страницу.');
  }
  if(!form)return;
  form.onsubmit=async e=>{
    e.preventDefault();
    const output=form.querySelector('output'), button=form.querySelector('button');
    const data=new FormData(form), chosen=data.getAll('awards');
    let next=layout;
    if(layout){
      const [color,h,items]=layout.split(':');
      const slots=items.split(',').map(k=>chosen.includes(k)?k:'-');
      for(const k of chosen)if(!models.includes(k)&&slots.includes('-'))slots[slots.indexOf('-')]=k;
      next=[color,h,slots.join(',')].join(':');
    }
    button.disabled=true;output.textContent='Сохраняем…';
    try{
      await publish(chosen,data.getAll('skins'),next);
      await renderAwards(id,true,seq);
      area.insertAdjacentHTML('beforeend','<p role="status">Витрина обновлена.</p>');
    }catch(err){output.textContent=err.message;}
    finally{button.disabled=false;}
  };
}
