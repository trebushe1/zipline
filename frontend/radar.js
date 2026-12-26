// One non-aggregating query per open radar. Align the event tables by name
// with explicit types so the broadcast can be consumed before it ends.
const tables={
  CCitadelPlayerPawn:{id:'entity_index',controller:'m_hController',team:'m_iTeamNum',hp:'m_iHealth',maxhp:'m_iMaxHealth',cx:'CBodyComponent__m_cellX',cy:'CBodyComponent__m_cellY',vx:'CBodyComponent__m_vecX',vy:'CBodyComponent__m_vecY'},
  CCitadelPlayerController:{id:'entity_index',hero:'m_PlayerDataGlobal__m_nHeroID',name:'m_iszPlayerName',kills:'m_PlayerDataGlobal__m_iPlayerKills',deaths:'m_PlayerDataGlobal__m_iDeaths',assists:'m_PlayerDataGlobal__m_iPlayerAssists',souls:'m_PlayerDataGlobal__m_iGoldNetWorth'},
  HeroKilledEvent:{id:'entindex_scorer',actor:'entindex_attacker',victim:'entindex_victim'},
  BossKilledEvent:{id:'entity_killer',victim:'entity_killed',mask:'objective_mask_change',team:'objective_team'},
  RejuvStatusEvent:{id:'player_pawn',team:'killing_team'},
  CCitadelItemPickupIdol:{id:'m_hOwnerEntity',actor:'m_hTargetPlayer'},
  CNPC_MidBoss:{id:'entity_index'}
};
const cols=[...new Set(Object.values(tables).flatMap(t=>Object.keys(t)))];
export const query=Object.entries(tables).map(([table,fields],n)=>{
  const values=cols.map(k=>fields[k]?`"${fields[k]}"`:'NULL');
  return `SELECT tick,${n} AS kind,${values.map((s,i)=>s+' AS '+cols[i]).join(',')} FROM ${table}`;
}).join(' UNION ALL ');

const el=id=>document.getElementById(id);
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const key=s=>s.toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^the/,'');
const index=fetch('heroes/index.json').then(r=>r.json()).then(d=>d.heroes).catch(()=>[]);
const objective=['Ядро','Страж','Страж','Страж','Страж','Ходок','Ходок','Ходок','Ходок','Покровитель','Святилище','Святилище','Страж базы','Страж базы','Страж базы','Страж базы'];
const ref=n=>Number(n)&32767;
const pct=v=>Math.max(1.5,Math.min(98.5,50+v*50/10752))+'%';
export function openRadar(initial,db){
  const dialog=el('radar'), status=el('r-state'),map=el('r-markers'), log=el('r-log');
  const sides=[...dialog.querySelectorAll('.lineup')];
  let match=initial, heroes=[],game=null,stream=null,last=0,dead=false,dirty=true,urn=null;
  const pawns=new Map(), people=new Map(), bosses=new Set(), pins=new Map(),events=[];
  const hero=id=>heroes.find(h=>h.id===id);
  const icon=h=>h?.icon?`<img alt="" src="heroes/icons/${encodeURIComponent(h.icon)}">`:'';
  const player=id=>people.get(ref(pawns.get(ref(id))?.controller)&16383)||people.get(ref(id));
  function actor(id){
    const p=player(id);
    return p?icon(hero(p.hero))+' '+esc(p.name||hero(p.hero)?.name):'';
  }
  function record(r){
    if(r.kind===0){pawns.set(r.id,r);last=Date.now();dirty=true;return;}
    if(r.kind===1){if(r.hero>0)people.set(r.id,r);dirty=true;return;}
    if(r.kind===6){bosses.add(r.id);return;}
    if(r.kind===5){
      const owner=ref(r.id);
      if(owner===urn)return;
      urn=owner;
      if(!owner||owner===32767||!player(owner))return;
    }
    const uid=[r.kind,r.tick,r.victim,r.id].join('-');
    if(events.some(e=>e.uid===uid))return;
    events.unshift({...r,uid});
    events.sort((a,b)=>b.tick-a.tick);
    events.splice(40);dirty=true;
  }
  function eventText(r){
    if(r.kind===2)return (actor(r.id)||actor(r.actor)||'Источник неизвестен')+' ⚔ '+(actor(r.victim)||'Герой');
    if(r.kind===3){
      const target=bosses.has(ref(r.victim))?'Мидбосс':objective[r.mask]||'Объект';
      return (actor(r.id)||({2:'Сапфир',3:'Янтарь'}[r.team]||'Команда'))+' → '+target;
    }
    if(r.kind===4)return (actor(r.id)||'Мидбосс')+' · Омоложение';
    if(r.kind===5)return actor(r.id)+' · Подобрал урну';
    return '';
  }
  function draw(){
    const stale=last&&Date.now()-last>12000;
    if(stale&&stream){status.textContent='Поток задерживается. Ожидаем новые координаты.';map.hidden=true;}
    if(!dirty||dead)return;
    dirty=false;
    const lineup=[[],[]],seen=new Set();
    for(const pawn of pawns.values()){
      const p=people.get(ref(pawn.controller)&16383);
      if(!p||![2,3].includes(pawn.team))continue;
      const h=hero(p.hero)||{name:"Герой "+p.hero};

      const side=pawn.team-2;
      if(seen.has(p.hero))continue;
      seen.add(p.hero);
      lineup[side].push({p,h,pawn});
      let pin=pins.get(p.hero);
      if(!pin){
        pin=document.createElement('span');pin.className='pin side'+side;
        pin.innerHTML=icon(h);map.append(pin);pins.set(p.hero,pin);
      }
      pin.title=p.name+' · '+h.name+' · '+pawn.hp+' HP';
      pin.hidden=pawn.hp<=0||![pawn.cx,pawn.cy,pawn.vx,pawn.vy].every(Number.isFinite);
      pin.style.left=pct((pawn.cx-64)*512+pawn.vx);
      pin.style.top=pct(-((pawn.cy-64)*512+pawn.vy));
    }
    if(last&&!stale&&stream&&seen.size){
      map.hidden=false;
      status.textContent='● Наблюдение Valve · '+seen.size+' героев · статистика карты';
    }
    for(let i=0;i<2;i++){
      const side=match.map?.side==='sapphire'?1-i:i;
      const rows=lineup[side].sort((a,b)=>a.p.id-b.p.id);
      const picks=match.map?.picks?.[i]||[];
      const roster=match.rosters?.[i]||[];
      const title=rows.length&& !match.map?.side ? ['Янтарь','Сапфир'][side]:match.teams[i];
      let body='<strong>'+esc(title)+'</strong>';
      if(rows.length){
        const total=k=>rows.reduce((sum,r)=>sum+Number(r.p[k]||0),0);
        body+=`<div class="radar-total"><b>${total('kills')} ⚔</b> ${total('souls').toLocaleString('ru-RU')} душ</div><small>У / С / П · души</small>`;
        for(const {p,h,pawn} of rows){
          body+=`<div class="member">${icon(h)}<div><b>${esc(p.name)}</b><small>${esc(h.name)} · ${Math.max(0,Number(pawn.hp))} HP</small>
          <meter min="0" max="${Math.max(1,Number(pawn.maxhp))}" value="${Math.max(0,Number(pawn.hp))}"></meter>
          <small>${Number(p.kills)} / ${Number(p.deaths)} / ${Number(p.assists)} · ${Number(p.souls).toLocaleString('ru-RU')}</small></div></div>`;
        }
      }else{
        body+=picks.map((n,j)=>`<div class="member">${icon(heroes.find(h=>key(h.name)===key(n)))}<div>${esc(match.map?.players?.[i]?.[j]||n)}${match.map?.players?.[i]?.[j]?`<small>${esc(n)}</small>`:''}</div></div>`).join('')||'<p>Ждём выбор героев</p>';
        if(roster.length&&!match.map?.players)body+='<small>Заявка на турнир</small><p>'+roster.map(esc).join(' · ')+'</p>';
      }
      if(sides[i].innerHTML!==body)sides[i].innerHTML=body;
    }
    const html=events.map(r=>'<div>'+eventText(r)+'</div>').join('')||'<small>Пока нет событий из игры</small>';
    if(log.innerHTML!==html)log.innerHTML=html;
  }
  let retry;
  function stop(){
    clearTimeout(retry);stream?.close();stream=null;map.hidden=true;
  }
  let discovered=null,base=initial;
  function update(m){
    base=m;
    if(m?.status==="live"&&!m.map?.game&&discovered?.map?.game&&Date.now()/1000-discovered.updated<165&&JSON.stringify(m.scores)===JSON.stringify(discovered.scores))m={...m,map:discovered.map};
    if(dead)return;
    if(!m||m.status!=='live'){
      stop();status.textContent='Серия больше не отмечена как активная.';
      if(!m)return;
    }
    match=m;
    el('r-event').textContent=m.event+(m.map?.number?' · Карта '+m.map.number:'')+' · Счёт серии';
    el('r-title').textContent=m.teams[0]+'  '+(m.scores.every(Boolean)?m.scores.join(' : '):' — ')+'  '+m.teams[1];
    dirty=true;
    const next=m.status==='live'?m.map?.game:null;
    if(next!==game){
      stop();game=next;last=0;urn=null;
      for(const set of [pawns,people,bosses,pins])set.clear();
      events.length=0;map.replaceChildren();
      if(game){
        status.textContent='Подключение к наблюдению Valve…';
        const s=new EventSource('https://api.deadlock-api.com/v1/matches/demo/live/query?'+new URLSearchParams({match_id:game,query}));
        stream=s;
        s.onmessage=e=>{if(stream===s)record(JSON.parse(e.data));};
        s.addEventListener('status',()=>{if(stream===s)status.textContent='Ждём открытия трансляции Valve…';});
        const finish=()=>{if(stream===s){stop();status.textContent='Поток Valve недоступен или завершён. Показаны последние данные.';}};
        s.addEventListener('end',finish);s.onerror=()=>{if(stream!==s)return;finish();retry=setTimeout(()=>{if(!dead&&game&&match.status==="live"){game=null;update(match);}},60000);};
      }
    }
    if(!game&&m.status==='live')status.textContent='Ждём данные игры · сверяем игроков и драфт с трансляциями Valve';
    draw();
  }
  let lookup;
  if(db&&/^[a-f0-9]{24}$/.test(initial.room)){
    lookup=new EventSource(db+'/live/radar/'+initial.room+'.json');
    lookup.addEventListener('put',e=>{
      if(dead)return;
      discovered=JSON.parse(e.data).data;
      update(base);
    });
  }
  const timer=setInterval(draw,250);
  index.then(list=>{if(!dead){heroes=list;dirty=true;}});
  function close(){
    dead=true;lookup?.close();stop();clearInterval(timer);map.replaceChildren();dialog.onclose=null;dialog.close();
  }
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.onclose=()=>{close();location.hash='schedule';};
  dialog.showModal();update(initial);
  return {room:initial.room,update,close};
}
