import {passiveInfo} from './passives.js?v=1';
import {heroGrid} from './hero-grid.js';
import {roster,places,sprite,perform} from './arena.js?v=10';
import {matchup,stack,describe} from './power.js?v=3';

const $=id=>document.getElementById(id);
const base=76561197960265728n;
const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
const wait=ms=>new Promise(r=>setTimeout(r,ms));
const fmt=n=>Number(n.toFixed(2)).toLocaleString('ru');
const names=new Map();
const responses={
  matched:'Матч найден',drafted:'Выбор принят',invalid:'Выбор недоступен',
  queued:'Ищем соперника…',left:'Поиск отменён.',closed:'Поиск уже завершён.',
  searching:'Один из игроков уже в поиске матча.',
  selected:'Герой выбран.',sent:'Вызов отправлен. У соперника пять минут на ответ.',declined:'Вызов отклонён.',
  cancelled:'Вызов отменён.',expired:'Этот вызов уже закрыт.',pending:'У тебя уже есть исходящий вызов.',
  limit:'Лимит прямых дуэлей с этим игроком исчерпан. Поиск матча доступен.',busy:'Дождись завершения предыдущего боя.',
  incoming:'Соперник уже вызвал тебя. Проверь входящие.',wait:'Между вызовами должно пройти 15 секунд.',
  fought:'Бой завершён. Рейтинг обновлён.',retry:'Повтори действие через несколько секунд.'
};
async function read(path){
  const res=await fetch(path,{cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!res.ok)throw Error('offline');
  return res.json();
}
function action(text,verb,other,id=''){
  return `<button class="btn" data-duel="${verb}" data-other="${other}" data-id="${id}">${text}</button>`;
}
function player(id){
  return `<a href="?player=${id}" data-fighter="${id}">Игрок ${id}</a>`;
}
async function portraits(box){
  const links=[...box.querySelectorAll('[data-fighter]')];
  const missing=[...new Set(links.map(a=>a.dataset.fighter).filter(id=>!names.has(id)))];
  if(missing.length)try{
    for(const obj of await read('https://api.deadlock-api.com/v1/players/steam?account_ids='+missing.join(','))){
      names.set(String(obj.account_id),obj);
    }
  }catch{}
  for(const a of links){
    const who=names.get(a.dataset.fighter);
    if(!who||!a.isConnected)continue;
    a.textContent=who.personaname||a.textContent;
    if(box!==dialog&&/^https:\/\/avatars\.steamstatic\.com\//.test(who.avatarmedium)){
      const img=document.createElement('img');img.src=who.avatarmedium;img.alt='';a.prepend(img);
    }
  }
}

let generation=0,animation=0,interval,visibleBattle;
const box=$('duels'),dialog=$('duel-arena');
dialog.onclose=()=>{animation++};
async function replay(battle,me){
  const seq=++animation;
  const all=await roster;
  if(seq!==animation)return;
  const heroes=battle.players.map((uid,i)=>all.find(h=>h.id===battle.heroes?.[i])||all[uid%all.length]);
  dialog.innerHTML=`<div class="duel-row"><strong>ZIPLINE / ${places[battle.arena??0]}</strong><button class="btn" data-close>Закрыть</button></div>
    <div class="arena-hud">${battle.players.map((id,i)=>`<section class="fighter">${player(id)}<small>${heroes[i]?.name||'Герой'}</small></section>`).join('')}</div>
    <div class="duel-stage"><canvas width="384" height="204" aria-label="Бой героев"></canvas>
      ${heroes.map(()=>'<div class="hp-tag"><b>100 HP</b><div><i></i></div></div>').join('')}
    </div>
    <div class="duel-row"><div class="duel-log" role="status">Бой начинается</div>
      <button class="btn" data-skip>К результату</button></div>`;
  const fighters=dialog.querySelectorAll('.fighter');
  const log=dialog.querySelector('.duel-log'),skip=dialog.querySelector('[data-skip]');
  dialog.querySelector('[data-close]').onclick=()=>dialog.close();
  dialog.showModal();
  portraits(dialog);
  const actors=await Promise.all(heroes.map(sprite));
  if(seq!==animation||!dialog.open)return;
  skip.onclick=perform(dialog.querySelector('canvas'),battle,actors,dialog.querySelectorAll('.hp-tag'),
    (i,damage)=>{log.textContent='Удар '+i+' · −'+damage+' HP'+(battle.events?.['h'+i]?' · '+battle.events['h'+i]:'')},()=>{
      for(const i of [0,1]){
        const delta=battle.after[i]-battle.before[i],result=document.createElement('strong');
        result.textContent=battle.after[i]+' MMR ('+(delta>0?'+':'')+delta+')';
        fighters[i].append(result);
      }
      fighters[battle.winner].classList.add('champion');
      log.textContent=battle.players[battle.winner]===me?'Победа':'Поражение';
      skip.hidden=true;
    });
}

export async function showDuels(profile,items){
  const gen=++generation;
  clearInterval(interval);
  const panel=$('match-search'),toggle=$('match-toggle'),state=$('match-state');
  panel.hidden=true;
  let ticket=null;
  toggle.disabled=true;
  $('hero-picker').close();
  if(dialog.open)dialog.close();
  visibleBattle=null;
  box.hidden=false;
  box.innerHTML='<small>Загружаем рейтинг…</small>';
  const key=localStorage.getItem('zipline.steam'),secret=localStorage.getItem('zipline.proof');
  let db,me=0,pending=false,refreshing=false,previous='',lastInvite='';
  try{
    db=(await read('patches/realtime.json')).realtimeUrl;
    if(/^[a-f0-9]{64}$/.test(key)&&/^[a-f0-9]{64}$/.test(secret)){
      const session=await read(db+'/steamLogin/verified/'+key+'.json').catch(()=>null);
      if(session?.steam&&session.expires>Date.now())me=Number(BigInt(session.steam)-base);
    }
  }catch{if(gen===generation)box.textContent='Рейтинг временно недоступен';return}
  if(gen!==generation)return;
  const url=id=>db+'/live/duels/u'+id+'.json';
  box.innerHTML=`<div class="duel-row"><b id="rating"></b><span id="duel-launch"></span></div>
    <div id="duel-notice" role="status"></div><div id="duel-inbox"></div>
    <details><summary>Правила дуэлей</summary>
      <p>Поиск подбирает соперника в пределах 500 MMR. На запреты даётся 20 секунд, затем 40 на выбор. Нажми на портрет, прочитай эффект и подтверди решение. В поиске при встрече разных типов одна пассивка с вероятностью 38% отменяет другую. Если оба запрета готовы, выбор начинается сразу. Пропущенный выбор заменяется случайным доступным героем. Оставь профиль открытым. Прямые вызовы доступны отдельно без ограничения разницы рейтинга.</p>
      <p>Оба начинают со 100 HP. При принятии вызова сервер сравнивает экипировку, ранги, связки и контрпредметы. Шанс победы от 1% до 99%. Анимация показывает уже рассчитанный бой.</p>
      <p>Победа +25 MMR, поражение −25 до ближайшей достигнутой тысячи. Старт с нуля. По прямому вызову можно сыграть до трёх боёв с одним соперником за последние 24 часа. В поиске матча число встреч не ограничено. Бои из поиска не расходуют лимит прямых дуэлей. Вызов действует 5 минут.</p>
    </details>`;
  const notice=$('duel-notice');
  const picker=$('hero-picker'),grid=$('hero-grid');
  const all=await roster;
  if(gen!==generation)return;
  const editable=me===profile;

  toggle.onclick=()=>submit(ticket?'leave':'join',me,ticket?.id);
  function paintSearch(self,now){
    ticket=self.search?.until>now?self.search:null;
    panel.hidden=!editable&&!ticket;
    const busy=self.busy>now,invited=self.out?.until>now;
    toggle.disabled=pending||(!ticket&&(busy||invited));
    toggle.textContent=ticket?'Отменить поиск':'Поиск матча';
    panel.classList.toggle('waiting',!!ticket);
    const rating=self.mmr||0;
    state.textContent=ticket?'Ищем соперника… '+Math.max(0,rating-500)+'–'+(rating+500)+' MMR':
      busy?'Бой идёт':invited?'Отправлен прямой вызов':'До 500 MMR разницы';
  }
  let draft=null,lastPoll=0,candidate=null;
  picker.oncancel=e=>e.preventDefault();
  const buttons=heroGrid(grid,all,h=>{
    if(!draft||pending)return;
    const action=phase();
    if(!action)return;
    candidate={hero:h,action,id:draft.id};
    renderDraft();
  });
  const confirmHero=$('draft-confirm');
  confirmHero.onclick=()=>{
    if(!candidate||pending||candidate.action!==phase()||candidate.id!==draft?.id)return;
    const {action,hero,id}=candidate;
    candidate=null;
    submit(action,hero.id,id);
  };
  function phase(){
    if(!draft||Date.now()>=draft.until)return null;
    const banning=Object.keys(draft.bans||{}).length<2;
    if(banning&&Date.now()>=draft.banUntil)return null;
    if(banning)return draft.bans?.['u'+me]?null:'ban';
    return draft.picks?.['u'+me]?null:'pick';
  }
  function renderDraft(){
    if(!draft)return;
    const now=Date.now(),bans=Object.values(draft.bans||{}),mine=draft.picks?.['u'+me];
    const banning=bans.length<2;
    const left=Math.max(0,Math.ceil((draft.until-now)/1000));
    const action=phase();
    const name=id=>all.find(h=>h.id===id)?.name;
    if(candidate&&(candidate.action!==action||candidate.id!==draft.id||bans.includes(candidate.hero.id)))candidate=null;
    $('draft-card').hidden=!candidate;
    if(candidate){
      const info=passiveInfo(candidate.hero.id);
      $('draft-name').textContent=candidate.hero.name+' · '+info.name+' · '+info.school;
      $('draft-effect').textContent=info.effect;
      confirmHero.textContent=banning?'Запретить':'Выбрать';
    }
    $('draft-time').textContent=(banning?Math.max(0,Math.ceil((draft.banUntil-now)/1000)):left)+' с';
    $('draft-title').textContent=!left?'Подготовка боя':banning?'Запрет героя':'Выбор героя';
    $('draft-info').textContent=!left?'Время истекло. Ждём результат…':pending?'Подтверждаем…':banning?
      now>=draft.banUntil?'Подтверждаем оба запрета…':(action?'Запрети одного героя для обоих':'Ждём запрета соперника'):
      mine?'Твой герой — '+name(mine)+'. Ждём соперника…':'Выбери героя для этого боя. По истечении времени — случайный выбор.';
    const rival=draft.players.find(uid=>Number(uid)!==Number(me));
    const banName=uid=>name(draft.bans?.['u'+uid])||'—';
    $('draft-bans').textContent='Твой бан · '+banName(me)+'  /  Бан соперника · '+banName(rival);
    buttons.forEach((b,i)=>{
      const id=all[i].id,banned=bans.includes(id);
      b.disabled=pending||!action||banned;
      b.classList.toggle('banned',banned);
      b.setAttribute('aria-pressed',String((candidate?.hero.id??mine)===id));
    });
    if(!picker.open){
      document.getElementById('patrol-picker')?.close();
      if(dialog.open)dialog.close();
      picker.showModal();picker.scrollTop=0;
    }
  }
  const byKey=new Map(items.map(item=>[item.key,item]));
  async function loadGear(id){
    const row=await read(db+'/live/itemCases/'+id+'.json');
    return (row?[row,...Object.values(row.extras||{})]:[]).filter(it=>it.slot>=40&&it.slot<52)
      .map(it=>stack(describe(byKey.get(it.item)),it.copies));
  }
  async function preview(){
    const nodes=[...box.querySelectorAll('[data-chance]')];
    if(!nodes.length)return;
    const self=await loadGear(me);
    await Promise.all(nodes.map(async n=>{
      const rival=await loadGear(n.dataset.chance);
      if(n.isConnected)n.textContent='Шанс по экипировке · '+fmt(matchup(self,rival).percent)+'%';
    }));
  }
  async function refresh(){
    if(gen!==generation||refreshing||pending)return;
    if(document.hidden&&!ticket&&!draft)return;
    refreshing=true;
    try{
      const [target,mine]=await Promise.all([read(url(profile)),me&&me!==profile?read(url(me)):null]);
      if(gen!==generation||pending)return;

      const self=(me===profile?target:mine)||{};
      const now=Date.now();
      draft=self.draft||null;
      if(me)paintSearch(self,now);
      if(draft){toggle.disabled=true;state.textContent='Матч найден';renderDraft();return}
      if(picker.open)picker.close();
      if(ticket&&ticket.until-now<=25000){
        submit('renew',me,ticket.id);
        return;
      }
      if(document.hidden){previous='';return}
      const incoming=Object.values(self.in||{}).filter(x=>x.until>now);
      const out=self.out?.until>now?self.out:null;
      const last=self.last;
      $('rating').textContent='PvP · '+(target?.mmr||0)+' MMR　'+(target?.wins||0)+' В / '+(target?.losses||0)+' П';
      const fingerprint=JSON.stringify([ticket?.id,incoming,out,last?.id,self.declined,Math.floor(now/30000)]);
      if(fingerprint===previous)return;
      previous=fingerprint;
      if(lastInvite&&self.declined===lastInvite){notice.textContent='Соперник отклонил вызов.'}
      lastInvite=out?.id;
      const canChallenge=me&&me!==profile&&!ticket&&!out&&!incoming.some(x=>x.sender===profile);
      $('duel-launch').innerHTML=canChallenge?`<small data-chance="${profile}"></small> `+action('Вызвать на дуэль','send',profile):
        !me?'Войдите через Steam для дуэлей':'';
      const rows=incoming.map(x=>`<div class="duel-row">${player(x.sender)}<small data-chance="${x.sender}"></small>
        ${action('Принять','accept',x.sender,x.id)}${action('Отклонить','decline',x.sender,x.id)}</div>`);
      if(out)rows.push(`<div class="duel-row">Ждём ответа ${player(out.to)} ${action('Отменить','cancel',out.to,out.id)}</div>`);
      if(last){
        const i=last.players.indexOf(me);
        rows.push(`<div class="duel-row">Последний бой · ${i===last.winner?'Победа':'Поражение'} ${player(last.players[1-i])} ${action('Смотреть бой','watch',0)}</div>`);
        visibleBattle=last;
        const seen='zipline.duel.'+me;
        if(localStorage.getItem(seen)!==last.id&&!dialog.open){
          localStorage.setItem(seen,last.id);
          if(now-last.at<90000)replay(last,me);
        }
      }
      $('duel-inbox').innerHTML=rows.join('');
      portraits(box);preview().catch(()=>{});
    }catch{if(gen===generation){notice.textContent='Рейтинг недоступен. Повторяем подключение…';state.textContent='Проверяем связь…'}}
    finally{refreshing=false}
  }
  box.onclick=async e=>{
    const button=e.target.closest('[data-duel]');
    if(!button||!me||pending||gen!==generation)return;
    const {duel,other,id}=button.dataset;
    if(duel==='watch'){if(visibleBattle)replay(visibleBattle,me);return}
    await submit(duel,other,id);
  };
  async function submit(duel,other,id){
    if(pending||gen!==generation||!me)return;
    pending=true;renderDraft();toggle.disabled=true;
    const queueAction=['join','leave','renew'].includes(duel);
    if(duel==='join')state.textContent='Запускаем поиск…';
    if(duel==='leave')state.textContent='Отменяем поиск…';
    box.querySelectorAll('button').forEach(b=>b.disabled=true);
    if(duel!=='renew')notice.textContent='Подтверждаем…';
    try{
      const request=token();
      const query=new URLSearchParams({state:secret,duel,other,id:id||token(),request});
      // A simultaneous click can occupy the same write-once inbox slot.
      const slots=[...new Set(request.slice(0,4))];
      for(const slot of slots){
        const res=await fetch(db+'/steamLogin/inbox/'+slot+'.json',{method:'PUT',body:JSON.stringify(query.toString()),signal:AbortSignal.timeout(9000)});
        if(res.ok)break;
        if(![401,403].includes(res.status)||slot===slots.at(-1))throw Error();
      }
      for(let i=0;i<20;i++){
        await wait(1000);
        if(gen!==generation)return;
        const answer=await read(db+'/steamLogin/verified/'+key+'/duelAnswer.json');
        if(answer?.request===request){notice.textContent=answer.status==='queued'?'':responses[answer.status]||'Действие недоступно.';return}
      }
      throw Error();
    }catch{if(gen===generation)notice.textContent=queueAction?'Проверяем состояние поиска…':'Не удалось подтвердить действие. Проверь статус вызова.'}
    finally{pending=false;previous='';if(gen===generation){renderDraft();box.querySelectorAll('button').forEach(b=>b.disabled=false);refresh()}}
  };
  interval=setInterval(()=>{
    if(draft)renderDraft();
    if(Date.now()-lastPoll>=(draft||ticket?1000:me?5000:30000)){
      lastPoll=Date.now();refresh();
    }
  },500);
  refresh();
}
