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
const isDuel=!!$('duels');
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
const signin=$('signin');
const resumeCase='zipline.returnCase';
function unlockLogin(){
  signin.disabled=false;
  signin.textContent='Войти через Steam';
}
window.addEventListener('pageshow',e=>{if(e.persisted&&!signin.hidden)unlockLogin()});
signin.onclick = async () => {
  if(signin.disabled)return;
  signin.disabled=true;
  signin.textContent='Открываем Steam…';
  try {
    const secret=random(),state=await digest(secret);
    sessionStorage.setItem(proof,secret);
    sessionStorage.setItem(pending,state);
    sessionStorage.setItem(resumeCase,isDuel?($('winter').open?'1':'duels'):'0');
    const select=ns+'/identifier_select';
    location.assign(endpoint+'?'+new URLSearchParams({
      'openid.ns':ns,'openid.mode':'checkid_setup','openid.identity':select,'openid.claimed_id':select,
      'openid.realm':new URL('./',page).href,'openid.return_to':new URL('profile.html',page).href+'?state='+state
    }));
  } catch { unlockLogin();message('Не удалось начать вход. Проверь доступ к хранилищу браузера.'); }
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
  if (callback) {
    history.replaceState(null,'',page);
  }
  const state = callback ? params.get('state') : localStorage.getItem(saved);
  if (!callback && (!state || params.has("player"))) {
    const id = params.get('player');
    if (state) { $("signin").textContent=isDuel?"Мои дуэли":"Мой профиль"; $("signin").onclick=()=>location.assign(page); }
    if (/^[1-9][0-9]{0,9}$/.test(id) && Number(id)<=4294967295) return load(String(base+BigInt(id)));
    return;
  }
  if (!/^[a-f0-9]{64}$/.test(state) || (callback && (state !== sessionStorage.getItem(pending) ||
      params.get('openid.mode') !== 'id_res'))) return message('Вход отменён или устарел. Попробуйте снова.');
  signin.disabled=true;
  signin.textContent='Проверяем вход…';
  message('Проверяем вход через Steam…');
  const db = await database();
  if (callback) {
    const secret=sessionStorage.getItem(proof);
    if(!secret||await digest(secret)!==state)throw Error('session');
    let queued = false;
    const start = parseInt(random()[0],16);
    for(let i=0;i<4;i++){
      const slot = ((start+i)%16).toString(16);
      const r = await fetch(db+'inbox/'+slot+'.json',{method:'PUT',body:JSON.stringify('state='+state+'&'+new URLSearchParams([...params].filter(([key])=>key.startsWith('openid.')))),signal:AbortSignal.timeout(9000)});
      if(r.ok){queued=true;break;}
    }
    if(!queued) throw Error();
  }
  for(let i=0;i<(callback?30:3);i++){
    if(callback||i) await wait(1100);
    const row = await get(db+'verified/'+state+'.json').catch(err=>{
      if(err.message==='401'||err.message==='403')return null;
      if(i<2) return null;
      throw err;
    });
    if(row?.expires>Date.now() && /^765[0-9]{14}$/.test(row.steam)){
      if(callback){
        localStorage.setItem(proof,sessionStorage.getItem(proof)||'');
        sessionStorage.removeItem(proof);
        sessionStorage.removeItem(pending);

      }
      localStorage.setItem(saved,state);
      if(callback){
        const back=sessionStorage.getItem(resumeCase);
        sessionStorage.removeItem(resumeCase);
        if(back==='duels'||back==='1')return location.replace('duels.html'+(back==='1'?'#winter':''));
        window.dispatchEvent(new Event('steam-ready'));
      }
      $('logout').hidden = false;
      $('signin').hidden = true;
      $('lookup').hidden = !isDuel;
      setupFriends(db,state,row);
      return load(row.steam,true);
    }
  }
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
  $('picks').innerHTML=[...groups].sort((a,b)=>b[1].length-a[1].length).slice(0,5).map(([id,list])=>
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
if(!isDuel)$('modes').onclick=e=>{if(e.target.dataset.mode){selected=Number(e.target.dataset.mode);limit=15;draw();}};
if(!isDuel)$('more').onclick=()=>{limit+=15;draw();};
async function load(steam,verified=false){
  const id=Number(BigInt(steam)-base), seq=++request;
  $('avatar').hidden=true;
  if(!isDuel){
  $('stats').hidden=false;
  $('picks').textContent='Загружаем героев…';
  for(const key of ['games','metrics','modes']) $(key).replaceChildren();
  $('more').hidden=true;
  }
  if(!verified) history.replaceState(null,'',page+'?player='+id);
  $('nickname').textContent='Игрок '+id;
  $('account').textContent='SteamID '+steam;
  $('tagline').textContent=verified?'STEAM / МОЙ ПРОФИЛЬ':'DEADLOCK / ПУБЛИЧНЫЙ ПРОФИЛЬ';
  if(isDuel)$('tagline').textContent=verified?'ZIPLINE / МОИ ДУЭЛИ':'ZIPLINE / ДУЭЛИ';
  message(isDuel?'':'Загружаем матчи…');
  try{
    const [list,info,assets]=await Promise.all([isDuel?null:get(api+id+'/match-history'),get(api+'steam?account_ids='+id).catch(()=>[]),isDuel?null:get('heroes/index.json').catch(()=>({heroes:[]}))]);
    if(seq!==request)return;
    const player=info[0];
    if(player?.personaname) $('nickname').textContent=player.personaname;
    if(/^https:\/\/avatars\.steamstatic\.com\//.test(player?.avatarfull)){
      $('avatar').src=player.avatarfull;
      $('avatar').hidden=false;
    }
    if(isDuel)return;
    heroes=Object.fromEntries(assets.heroes.map(h=>[h.id,h]));
    matches=list.filter(m=>m.account_id===id).sort((a,b)=>b.start_time-a.start_time);
    selected=0;limit=15;draw();
    $('stats').hidden=false;
    message(matches.length?'':'История пуста или недоступна в Deadlock API.');
  }catch(err){
    if(isDuel)return;
    if(seq===request) $('picks').textContent='Нет данных о героях';
    if(seq===request)message(err.message==='429'?'Лимит запросов исчерпан. Повторите позже.':'Не удалось получить историю. Проверьте ID или повторите позже.');
  }
}
$('lookup').onsubmit=e=>{
  e.preventDefault();
  const raw=$('sid').value.trim().replace(/^https?:\/\/steamcommunity\.com\/profiles\/(\d+)\/?$/,'$1');
  if(/^\d{1,17}$/.test(raw)){
    let steam=BigInt(raw);
    if(steam<=4294967295n) steam+=base;
    if(steam>base && steam<=base+4294967295n) {
      if(isDuel)return location.assign(page+'?player='+(steam-base));
      return load(String(steam));
    }
  }
  message('Введите числовой SteamID64 или ID игрока.');
};
login().catch(()=>message('Проверка Steam недоступна. Вход можно повторить.')).finally(()=>{
  if(signin.disabled&&!signin.hidden)unlockLogin();
});


function friendId(raw){
  raw=raw.trim();
  if(!/^\d{1,17}$/.test(raw))return 0;
  let id=BigInt(raw);
  if(id>base)id-=base;
  return id>0n&&id<=4294967295n?Number(id):0;
}
function setupFriends(db,key,profile){
  const area=$('friends');
  if(!area)return;
  area.hidden=false;
  const myId=friendId(profile.steam),path=db+'verified/'+key+'.json';
  const form=$('friend-form'),field=$('friend-id'),list=$('friend-list'),note=$('friend-note');
  $('my-id').textContent='Мой ID · '+myId;
  let pendingAction=false,links={},version=0;
  function render(row){
    if(row?.steam!==profile.steam||row.expires<=Date.now())throw Error();
    links=row.friends||{};
    const rows=Object.entries(links).filter(([id])=>/^u[1-9]\d{0,9}$/.test(id));
    const actions={in:[['accept','Принять'],['decline','Отклонить']],out:[['cancel','Отменить']],friend:[['remove','Удалить']]};
    list.innerHTML=[['in','Входящие'],['friend','Друзья'],['out','Отправленные']].map(([type,title])=>{
      const group=rows.filter(([,status])=>status===type);
      if(!group.length)return '';
      return '<h3>'+title+' · '+group.length+'</h3>'+group.map(([k])=>{
        const id=k.slice(1);
        return `<div class="friend-row"><a href="?player=${id}">Steam · ${id} ↗</a>`+
          actions[type].map(([action,label])=>`<button type="button" class="btn" data-action="${action}" data-id="${id}">${label}</button>`).join('')+'</div>';
      }).join('');
    }).join('');
  }
  render(profile);
  async function change(action,id){
    if(pendingAction)return;
    if(!id||id===myId){note.textContent=id?'Это твой ID.':'Введи ID игрока или SteamID64.';return}
    if(action==='send'&&links['u'+id]){
      note.textContent=({in:'Уже есть входящая заявка.',out:'Заявка уже отправлена.',friend:'Вы уже друзья.'})[links['u'+id]];return;
    }
    if(action==='remove'&&!confirm('Удалить игрока '+id+' из друзей?'))return;
    pendingAction=true;version++;form.querySelector('button').disabled=true;
    note.textContent='Сохраняем…';
    try{
      const secret=localStorage.getItem(proof);
      if(!secret||await digest(secret)!==key){note.textContent='Войди через Steam заново.';return}
      const revision=random().slice(0,16);
      const body=JSON.stringify(new URLSearchParams({state:secret,friend:action,target:String(id),revision}).toString());
      const res=await fetch(db+'inbox/'+random()[0]+'.json',{method:'PUT',body,signal:AbortSignal.timeout(9000)});
      if(!res.ok)throw Error();
      for(let i=0;i<15;i++){
        await wait(1000);
        const row=await get(path);
        if(row?.answer?.revision!==revision)continue;
        render(row);
        if(row.answer.error){
          note.textContent=row.answer.error==='limit'?'Лимит заявок. Попробуй позже.':'Статус изменился. Список обновлён.';return;
        }
        note.textContent=({send:'Заявка отправлена в Zipline.',accept:'Теперь вы друзья.',decline:'Заявка отклонена.',cancel:'Заявка отменена.',remove:'Игрок удалён из друзей.'})[action];
        if(action==='send')field.value='';
        return;
      }
      throw Error();
    }catch{note.textContent='Не удалось подтвердить действие. Проверь список через несколько секунд.'}
    finally{pendingAction=false;form.querySelector('button').disabled=false}
  }
  form.onsubmit=e=>{e.preventDefault();change('send',friendId(field.value))};
  list.onclick=e=>{const b=e.target.closest('button[data-action]');if(b)change(b.dataset.action,friendId(b.dataset.id))};
  async function refresh(){
    if(document.hidden||pendingAction)return;
    const seq=++version;
    try{
      const row=await get(path);
      if(seq===version&&JSON.stringify(row?.friends||{})!==JSON.stringify(links))render(row);
    }catch{if(seq===version)note.textContent='Друзья временно недоступны. Проверь вход через Steam.'}
  }
  setInterval(refresh,20000);
  document.addEventListener('visibilitychange',refresh);
}

// Resolve by account_id because Steam can omit accounts or return them out of order.
const steamNames=new Map();
async function nameFriends(list){
  const anchors=[...list.querySelectorAll('a[href^="?player="]')];
  const idOf=a=>a.getAttribute('href').slice(8);
  const ids=[...new Set(anchors.map(idOf).filter(id=>/^[1-9][0-9]{0,9}$/.test(id)&&!steamNames.has(id)))];
  function paint(){
    for(const a of anchors){
      const id=idOf(a),name=steamNames.get(id);
      if(name&&a.isConnected){
        const img=document.createElement('img'),label=document.createElement('span');
        img.alt='';img.loading='lazy';img.referrerPolicy='no-referrer';
        img.onerror=()=>{img.onerror=null;img.src='assets/icon.png'};
        img.src=/^https:\/\/avatars\.steamstatic\.com\//.test(name.avatar)?name.avatar:'assets/icon.png';
        label.textContent=name.nick+' ↗';
        a.replaceChildren(img,label);
        a.title='ID '+id;
      }
    }
  }
  paint();
  while(ids.length){
    const batch=ids.splice(0,40);
    try{
      const players=await get(api+'steam?account_ids='+batch.join(','));
      for(const player of players){
        const id=String(player.account_id);
        if(batch.includes(id)&&player.personaname?.trim())steamNames.set(id,{nick:player.personaname.trim(),avatar:player.avatarmedium||player.avatarfull||player.avatar});
      }
      paint();
    }catch{ /* Links by ID remain usable if Steam data is unavailable. */ }
  }
}
for(const list of [$('friend-list'),$('public-list')].filter(Boolean)){
  new MutationObserver(()=>nameFriends(list)).observe(list,{childList:true});
  nameFriends(list);
}
