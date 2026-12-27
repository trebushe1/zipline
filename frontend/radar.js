// One non-aggregating query per open radar. Align the event tables by name
// with explicit types so the broadcast can be consumed before it ends.
const tables={
  CCitadelPlayerPawn:{id:'entity_index',controller:'m_hController',team:'m_iTeamNum',hp:'m_iHealth',maxhp:'m_iMaxHealth',cx:'CBodyComponent__m_cellX',cy:'CBodyComponent__m_cellY',vx:'CBodyComponent__m_vecX',vy:'CBodyComponent__m_vecY'},
  CCitadelPlayerController:{id:'entity_index',team:'m_iTeamNum',hero:'m_PlayerDataGlobal__m_nHeroID',name:'m_iszPlayerName',kills:'m_PlayerDataGlobal__m_iPlayerKills',deaths:'m_PlayerDataGlobal__m_iDeaths',assists:'m_PlayerDataGlobal__m_iPlayerAssists',souls:'m_PlayerDataGlobal__m_iGoldNetWorth',items:'m_PlayerDataGlobal__m_vecUpgrades'},
  HeroKilledEvent:{id:'entindex_scorer',actor:'entindex_attacker',victim:'entindex_victim'},
  BossKilledEvent:{id:'entity_killer',victim:'entity_killed',mask:'objective_mask_change',team:'objective_team'},
  RejuvStatusEvent:{id:'player_pawn',team:'killing_team'},
  CCitadelItemPickupIdol:{id:'m_hOwnerEntity',actor:'m_hTargetPlayer'},
  CNPC_MidBoss:{id:'entity_index'},
  CCitadelGameRulesProxy:{started:'m_pGameRules__m_flGameStartTime',paused:'m_pGameRules__m_nTotalPausedTicks',pauseStart:'m_pGameRules__m_nPauseStartTick',frozen:'m_pGameRules__m_bGamePaused',bans:'m_pGameRules__m_vecBannedHeroes'},
  BannedHeroesEvent:{excluded:'banned_hero_ids'}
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
const shop=fetch('items/radar.json').then(r=>r.json()).catch(()=>({}));
const objective=['Ядро','Страж','Страж','Страж','Страж','Ходок','Ходок','Ходок','Ходок','Покровитель','Святилище','Святилище','Страж базы','Страж базы','Страж базы','Страж базы'];
const ref=n=>Number(n)&32767;
const pct=v=>Math.max(1.5,Math.min(98.5,50+v*50/10752))+'%';
// The Steam watch list gives a snapshot for listed games. For unlisted
// broadcasts also read the team objective bits over the spectator feed.
function structures(root,game,db){
  const api='https://api.deadlock-api.com/v1/matches';
  const slots=[
    [1,22,57,'Guardian','♜'],[3,50,59,'Guardian','♜'],[4,78,57,'Guardian','♜'],
    [5,27,68,'Walker','◆'],[7,50,71,'Walker','◆'],[8,73,68,'Walker','◆'],
    [10,44,84,'Святилище','✦'],[11,56,84,'Святилище','✦']
  ];
  const layer=document.createElement('div'),legend=document.createElement('div');
  layer.style.cssText='position:absolute;inset:0;pointer-events:none;z-index:1';
  legend.style.cssText='padding:8px 0;color:#bad0c6;font-size:12px;line-height:1.6;text-align:center';
  root.prepend(layer);root.after(legend);
  let closed=false,retry,attempt=0;const confirmed=new Set();
  const nodes=new Map(),broken=new Set(),pending=[];
  const storageKey='zipline-buildings:'+game;
  let shared;
  function persist(){
    try{
      const data=[...confirmed].map(k=>[k,!broken.has(k),nodes.get(k)?.style.left,nodes.get(k)?.style.top]);
      localStorage.setItem(storageKey,JSON.stringify({time:Date.now(),data}));
    }catch{}
  }
  const sides=['Hidden King','Archmother'],colors=['#ffbd52','#7be0ff'];
  const patrons=sides.map((name,side)=>{
    const node=document.createElement('span');
    node.setAttribute('role','img');
    node.style.cssText='position:absolute;left:50%;top:'+(side?7:93)+'%;transform:translate(-50%,-50%);pointer-events:auto;font:bold 12px monospace;border:1px solid;border-radius:6px;padding:3px 5px;background:#101820ef;color:'+colors[side];
    node.textContent='♛ …';node.title=name+' · Патрон · ждём данные';
    node.setAttribute('aria-label',node.title);
    layer.append(node);
    return node;
  });
  function showPatrons(data){
    patrons.forEach((node,side)=>{
      const p=data?.['t'+side];
      if(!p||!Number.isFinite(p.hp)||!(p.maximum>0))return;
      const weak=p.phase==='03',dead=weak&&p.hp===0;
      const state=dead?'разрушен':weak?'ослаблен':p.hp===0?'смена фазы':p.phase==='00'?'первая фаза':'переход';
      const percent=Math.min(100,Math.ceil(100*p.hp/p.maximum));
      node.title=sides[side]+' · Патрон · '+state+' · '+p.hp+' / '+p.maximum+' HP';
      node.setAttribute('aria-label',node.title);
      node.textContent=dead?'♛ ×':(weak?'♛ II ':'♛ ')+percent+'%';
      node.style.color=dead?'#b2b9bc':colors[side];
      node.style.background='linear-gradient(to right,'+colors[side]+'40 '+percent+'%,transparent '+percent+'%),#101820';
    });
  }
  function summary(){
    legend.textContent='♜ Guardian　◆ Walker　✦ Святилище　♛ Патрон · II ослаблен　× Разрушено'+
      (confirmed.size<16?' · '+(attempt>1?'Подтверждено '+confirmed.size+' из 16':'Загружаем постройки…'):'');
  }
  summary();
  function mark(side,bit,alive){
    const slot=slots.find(s=>s[0]===bit);
    if(!slot||![0,1].includes(side))return;
    const id=side+':'+bit;
    const changed=alive!==null&&(!confirmed.has(id)||(!alive&&!broken.has(id)));
    if(alive!==null&&!confirmed.has(id)){confirmed.add(id);summary();}
    if(alive===false)broken.add(id);
    if(broken.has(id))alive=false;
    let node=nodes.get(id);
    if(!node){
      node=document.createElement('span');
      const x=side?100-slot[1]:slot[1],y=side?100-slot[2]:slot[2];
      node.style.cssText='position:absolute;transform:translate(-50%,-50%);display:grid;place-items:center;pointer-events:auto;font:bold clamp(10px,1vw,15px)/1 sans-serif;width:4.7%;aspect-ratio:1;border:1px solid '+colors[side]+';border-radius:'+(bit>=10?'50%':'25%')+';background:#101820ef;box-shadow:0 1px 5px #000;left:'+x+'%;top:'+y+'%';
      node.setAttribute('role','img');
      layer.append(node);nodes.set(id,node);summary();
    }
    const label=sides[side]+' · '+slot[3]+' · '+(slot[1]===50?'центр':(side?100-slot[1]:slot[1])<50?'слева':'справа')+' · '+(alive===null?'загрузка':alive?'стоит':'разрушено');
    if(node.title===label)return;
    node.title=label;node.setAttribute('aria-label',label);
    node.style.color=alive?colors[side]:'#b2b9bc';
    node.style.borderStyle=alive?'solid':'dashed';
    node.style.opacity=alive===null?'.6':alive?'1':'.85';
    node.textContent=alive===false?'×':slot[4];if(changed)persist();
  }
  function apply(side,bits){
    if(!Number.isInteger(bits)||bits<0)return;
    for(const [bit] of slots)mark(side,bit,!!(bits&(1<<bit)));
  }
  async function snapshot(){
    if(closed)return;
    attempt++;
    try{
      const data=await fetch(api+'/active').then(r=>r.json());
      const m=data.find(r=>String(r.match_id)===String(game));
      if(closed)return;
      if(m)for(let i=0;i<2;i++)apply(i,m.team_stats?.find(t=>t.team===i)?.objectives_mask??m['objectives_mask_team'+i]);
    }catch{}
    if(!closed){summary();retry=setTimeout(snapshot,60000);}
  }
  // Draw the map key immediately. Only telemetry can confirm or cross out a site.
  for(let side=0;side<2;side++)for(const [bit] of slots)mark(side,bit,null);
  try{
    const cache=JSON.parse(localStorage.getItem(storageKey));
    if(cache&&Date.now()-cache.time<14400000)for(const [id,alive,x,y] of cache.data){
      const n=nodes.get(id);
      if(!n)continue;
      if(x&&y){n.style.left=x;n.style.top=y;}
      mark(...id.split(':').map(Number),alive);
    }
  }catch{}
  if(db){
    shared=new EventSource(db+'/live/objectives/'+game+'.json');
    shared.addEventListener('put',e=>{
      if(closed)return;
      const snap=JSON.parse(e.data).data;
      if(!snap||Number(snap.game)!==Number(game))return;
      showPatrons(snap.patrons);
      for(const [id,alive] of Object.entries(snap.states||{})){
        if(nodes.has(id)&&typeof alive==='boolean')mark(...id.split(':').map(Number),alive);
      }
    });
  }
  const fields={entity_index:'entity_index',team:'m_iTeamNum',hp:'m_iHealth',cx:'CBodyComponent__m_cellX',cy:'CBodyComponent__m_cellY',vx:'CBodyComponent__m_vecX',vy:'CBodyComponent__m_vecY'};
  const select=Object.entries(fields).map(([k,v])=>'"'+v+'" AS '+k).join(',');
  const sources=['CNPC_TrooperBoss','CNPC_Boss_Tier2','CCitadel_Destroyable_Building'];
  const parts=sources.map((name,i)=>'SELECT tick,'+i+' AS category,'+select+' FROM '+name);
  const maskQuery='SELECT tick, objective_mask_team0 AS amber, objective_mask_team1 AS sapphire FROM ObjectiveMaskEvent';
  const teamQuery='SELECT tick, "m_iTeamNum" AS team, "m_nBossesAlive" AS bits FROM CCitadelTeam';
  const locations=new Map(),connections=new Set(),timers=new Set();
  let playhead=-1;
  function receive(r){
    if(Number.isInteger(r.amber))apply(0,r.amber);
    if(Number.isInteger(r.sapphire))apply(1,r.sapphire);
    if(![2,3].includes(r.team))return;
    const side=r.team-2;
    if(r.bits>255)apply(side,r.bits);
    if(!Number.isFinite(r.hp)||![0,1,2].includes(r.category))return;
    const key=r.category+':'+r.entity_index;
    let bit=locations.get(key);
    if(bit==null){
      if(r.category<2&&[1,4,6].includes(r.lane)){
        bit=({1:1,4:3,6:4})[r.lane]+4*r.category;
        locations.set(key,bit);mark(side,bit,r.hp>0);return;
      }
      if(![r.cx,r.cy].every(Number.isFinite))return;
      if(!Number.isFinite(r.vx))r.vx=256;
      if(!Number.isFinite(r.vy))r.vy=256;
      const x=parseFloat(pct((r.cx-64)*512+r.vx)),y=parseFloat(pct(-((r.cy-64)*512+r.vy)));
      const localX=side?100-x:x,localY=side?100-y:y;
      if(r.category===2&&(localY<68||Math.abs(localX-50)>22))return;
      bit=r.category===2?(localX<50?10:11):(localX<39?1:localX>61?4:3)+4*r.category;
      locations.set(key,bit);
      const n=nodes.get(side+':'+bit);
      n.style.left=x+'%';n.style.top=y+'%';
    }
    mark(side,bit,r.hp>0);
  }
  function connect(sql,split=false){
    if(closed)return;
    const src=new EventSource(api+'/demo/live/query?'+new URLSearchParams({match_id:game,query:sql}));
    connections.add(src);
    function finish(restart){
      if(!connections.delete(src))return;
      src.close();
      if(restart&&!closed){
        const id=setTimeout(()=>{timers.delete(id);connect(sql,split);},30000);
        timers.add(id);
      }
    }
    src.onmessage=e=>{
      if(closed||!connections.has(src))return;
      const r=JSON.parse(e.data);
      if(r.error){
        const invalid=r.status===400||/invalid query|schema error/i.test(String(r.error));
        finish(!invalid);
        if(invalid&&split)parts.forEach(q=>connect(q));
        if(invalid&&parts.includes(sql)){
          const i=parts.indexOf(sql);
          connect('SELECT tick,'+i+' AS category,entity_index,"m_iTeamNum" AS team,"m_iHealth" AS hp,'+
            (i<2?'"m_iLane" AS lane':'"CBodyComponent__m_cellX" AS cx,"CBodyComponent__m_cellY" AS cy')+' FROM '+sources[i]);
        }

        return;
      }
      if(playhead<0||!Number.isFinite(r.tick)||r.tick<=playhead)receive(r);
      else if(pending.length<4096)pending.push(r);
    };
    src.onerror=()=>finish(true);
    src.addEventListener('end',()=>finish(false));
  }
  snapshot();connect(parts.join(' UNION ALL '),true);connect(maskQuery);connect(teamQuery);
  return {
    advance(t){
      playhead=t;
      for(let i=0;i<pending.length;){
        if(pending[i].tick<=t)receive(pending.splice(i,1)[0]);else i++;
      }
    },
    destroyed(r){
      const bit=locations.get('0:'+ref(r.victim))??locations.get('1:'+ref(r.victim))??locations.get('2:'+ref(r.victim))??r.mask;
      mark(r.team>=2?r.team-2:r.team,bit,false);
    },
    close(){closed=true;shared?.close();persist();clearTimeout(retry);for(const id of timers)clearTimeout(id);for(const c of connections)c.close();connections.clear();layer.remove();legend.remove();}
  };
}

export function openRadar(initial,db){
  const dialog=el('radar'), status=el('r-state'),map=el('r-markers'), log=el('r-log');
  const colors=['#ffbd52','#7be0ff'],factions=['Hidden King','Archmother'];
  const sideAt=i=>match.map?.side==='sapphire'?1-i:i;
  const sides=[...dialog.querySelectorAll('.lineup')];
  let buildings=null;
  let match=initial, heroes=[],game=null,stream=null,last=0,dead=false,dirty=true,urn=null;
  const latest=new Map(),fallen=new Map();
  const pawns=new Map(), people=new Map(), bosses=new Set(), pins=new Map(),events=[];
  let inventory={};
  shop.then(items=>{inventory=items;dirty=true;});
  function build(items){
    if(!Array.isArray(items))return '';
    const cells=items.map(raw=>{
      if(!/^[a-f0-9]{16}$/i.test(raw))return '';
      const id=parseInt(raw.slice(0,8).match(/../g).reverse().join(''),16);
      if(!id)return '';
      const item=inventory[id];
      if(!item)return '<span title="Предмет '+id+'">?</span>';
      const label=esc((item.name?.ru||item.name?.en||item.name)+' · '+item.cost+' душ');
      const path=item.thumb?'thumbs/'+encodeURIComponent(item.thumb):'icons/'+encodeURIComponent(item.icon);
      return `<img class="gear-${esc(item.slot)}" title="${label}" alt="${label}" src="items/${path}">`;
    }).join('');
    return '<div class="gear">'+(cells||'<small>Нет предметов</small>')+'</div>';
  }
  const hero=id=>heroes.find(h=>h.id===id);
  const icon=h=>h?.icon?`<img alt="" src="heroes/icons/${encodeURIComponent(h.icon)}">`:'';
  const player=id=>people.get(ref(pawns.get(ref(id))?.controller)&16383)||people.get(ref(id));
  function actor(id){
    const p=player(id);
    return p?icon(hero(p.hero))+' '+esc(p.name||hero(p.hero)?.name):'';
  }
  let rules, tick=0, bans=[], samples=[], rendered=-1;
  const copy=el('copy-game');
  copy.onclick=async()=>{
    try{await navigator.clipboard.writeText(String(game));copy.textContent='Скопировано ✓';}
    catch{window.prompt('Номер игры',String(game));}
    setTimeout(()=>{if(!dead)copy.textContent='Копировать ID · '+game;},1500);
  };
  const timeStr=t=>Math.floor(t/60)+':'+String(t%60).padStart(2,'0');
  function seconds(t){
    if(!rules?.started)return null;
    const end=rules.frozen&&rules.pausestart?Math.min(t,rules.pausestart):t;
    return Math.max(0,Math.floor((end-(rules.paused||0))/64-rules.started));
  }
  function scoreboard(lineup){
    const teams=match.map?.side==='sapphire'?[lineup[1],lineup[0]]:lineup;
    const labels=match.map?.side?match.teams:factions;
    const pics=teams.map((rows,i)=>rows.length?rows.map(r=>r.h):(match.map?.picks?.[i]||[]).map(n=>heroes.find(h=>key(h.name)===key(n))));
    const faces=list=>list.map(h=>'<span title="'+esc(h?.name)+'">'+icon(h)+'</span>').join('');
    const draft=pics.some(p=>p.length)?'<div>Пики '+faces(pics[0])+' <em>·</em> '+faces(pics[1])+'</div>':'';
    const blocked=bans.length?bans.map(hero):(match.map?.banned||[]).map(n=>heroes.find(h=>key(h.name)===key(n))).filter(Boolean);
    const html=draft+(blocked.length?'<div class="bans">Баны '+faces(blocked)+'</div>':'');
    if(el('draft').innerHTML!==html)el('draft').innerHTML=html;
    const t=seconds(tick);
    if(teams.some(side=>side.length!==6))return;
    el('lead').hidden=false;
    const sum=k=>teams.map(side=>side.reduce((v,r)=>v+Number(r.p[k]||0),0));
    const [a,b]=sum('kills'),[l,r]=sum('souls'),delta=l-r;
    el('clock').innerHTML='<b>'+a+'</b><strong>'+(t===null?'—':timeStr(t))+(rules?.frozen?' · Пауза':'')+'</strong><b>'+b+'</b>';
    [...el('clock').querySelectorAll('b')].forEach((b,i)=>b.style.color=colors[sideAt(i)]);
    el('diff').style.color=delta?colors[sideAt(delta>0?0:1)]:'';
    el('diff').textContent=delta?labels[delta>0?0:1]+'  +'+Math.abs(delta).toLocaleString('ru-RU')+' душ':'Равенство по душам';
    if(t===null||t===rendered)return;
    rendered=t;
    if(!samples.length||t>samples.at(-1)[0])samples.push([t,delta]);
    const start=samples[0][0],max=Math.max(500,...samples.map(p=>Math.abs(p[1])));
    const points=samples.map(([s,v])=>[(s-start)*480/Math.max(30,t-start),31-v*29/max]);
    const d='M0 31 L'+points.map(p=>p.join(' ')).join(' L')+' V31 Z';
    el('trend').innerHTML='<defs><linearGradient id="split" x2="0" y2="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(0 30.5)"><stop stop-color="'+colors[sideAt(0)]+'" /><stop offset="1" stop-color="'+colors[sideAt(1)]+'" /></linearGradient></defs><path d="'+d+'" fill="url(#split)"/><path d="M0 31H480" stroke="#698086"/>';
    el('range').textContent='Преимущество по душам · с '+timeStr(start)+' по '+timeStr(t);
  }

  // Play all spectator events on one 64 Hz clock. Network chunks can contain
  // several seconds of movement, so retain every sample between UI redraws.
  const packets=new Map(), tracks=new Map();
  let cursor=null,head=0,frame=0,previousFrame=0,arrival=0,buffer=128,primed=false;
  function enqueue(r){
    if(!Number.isFinite(r.tick)){record(r);return;}
    const now=performance.now();
    if(r.tick>head&&arrival){
      const gap=(now-arrival)*.064;
      if(gap>64)buffer=Math.min(256,Math.max(buffer,gap+16));
    }
    if(r.tick>head){head=r.tick;arrival=now;}
    if(cursor===null)cursor=r.tick;
    if(r.tick<=cursor){record(r);return;}
    if(!packets.has(r.tick))packets.set(r.tick,[]);
    packets.get(r.tick).push(r);
    if(r.kind===0){
      if(!tracks.has(r.id))tracks.set(r.id,[]);
      const q=tracks.get(r.id);
      if(!q.length||q[q.length-1].tick<r.tick)q.push(r);
    }
    // Bound the backlog in a background tab or on initial catch-up.
    if(head-cursor>640)advance(head-buffer);
  }
  function advance(to){
    cursor=to;buildings?.advance(to);
    for(const t of [...packets.keys()].filter(t=>t<=to).sort((a,b)=>a-b)){
      for(const row of packets.get(t))record(row);
      packets.delete(t);
    }
    for(const [id,q] of tracks){
      while(q.length&&q[0].tick<=to)q.shift();
      if(!q.length)tracks.delete(id);
    }
  }
  function animate(now){
    if(dead||!stream)return;
    frame=requestAnimationFrame(animate);
    const dt=previousFrame?Math.min(100,now-previousFrame):0;
    previousFrame=now;
    if(cursor===null)return;
    const ahead=head-cursor;
    if(!primed&&ahead<buffer&&now-arrival<2200)return;
    primed=true;
    buffer=Math.max(128,buffer-dt*.002);
    const speed=Math.max(.82,Math.min(1.25,1+(ahead-buffer)/640));
    advance(Math.min(head,cursor+dt*.064*speed));
    for(const [id,p] of people){
      const pin=pins.get(p.hero),a=latest.get(id);
      if(!pin||!a)continue;
      const x=(a.cx-64)*512+a.vx,y=(a.cy-64)*512+a.vy;
      pin.hidden=!(a.hp>0)||a.tick<=(fallen.get(id)??-1)||!Number.isFinite(x+y);
      if(pin.hidden)continue;
      const b=tracks.get(a.id)?.[0];
      let dx=0,dy=0;
      if(b&&b.controller===a.controller&&b.hp>0&&b.tick>a.tick&&b.tick-a.tick<=160){
        const vx=(b.cx-64)*512+b.vx-x,vy=(b.cy-64)*512+b.vy-y;
        // Never glide across a teleport, a death or a different entity.
        if(Math.hypot(vx,vy)<Math.min(3200,240+55*(b.tick-a.tick))){
          const f=Math.max(0,Math.min(1,(cursor-a.tick)/(b.tick-a.tick)));
          dx=vx*f;dy=vy*f;
        }
      }
      pin.style.left=pct(x+dx);
      pin.style.top=pct(-y-dy);
    }
    if(cursor>=head&&now-arrival>500)primed=false;
  }
  function record(r){
    tick=Math.max(tick,r.tick||0);
    if(r.kind===7||r.kind===8){
      if(r.kind===7&&r.tick>=(rules?.tick??0))rules=r;
      if(r.bans?.length||r.excluded?.length)bans=r.bans||r.excluded;
      dirty=true;return;
    }
    if(r.kind===0){
      const id=ref(r.controller)&16383;
      const previous=pawns.get(r.id);
      if(id>0&&id<16383&&[2,3].includes(r.team)){
        if((latest.get(id)?.tick??-1)<=r.tick)latest.set(id,r);
        pawns.set(r.id,r);
      }else if(previous){
        const owner=ref(previous.controller)&16383;
        if(latest.get(owner)?.id===r.id)fallen.set(owner,r.tick);
      }
      last=Date.now();dirty=true;return;
    }
    if(r.kind===1){if(r.hero>0&&r.tick>=(people.get(r.id)?.tick??0))people.set(r.id,r);dirty=true;return;}
    if(r.kind===3&&!bosses.has(ref(r.victim)))buildings?.destroyed(r);
    if(r.kind===6){bosses.add(r.id);return;}
    if(r.kind===5){
      const owner=ref(r.id);
      if(owner===urn)return;
      urn=owner;
      if(!owner||owner===32767||!player(owner))return;
    }
    if(r.kind===2){
      const victim=player(r.victim);
      if(victim)fallen.set(victim.id,r.tick);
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
      return (actor(r.id)||({2:'Hidden King',3:'Archmother'}[r.team]||'Команда'))+' → '+target;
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
    for(const p of people.values()){
      const state=latest.get(p.id);
      const team=state?.team??p.team;
      if(![2,3].includes(team))continue;
      const pawn=state&&state.tick>(fallen.get(p.id)??-1)?state:{team,hp:0,maxhp:state?.maxhp||1};
      const h=hero(p.hero)||{name:"Герой "+p.hero};

      const side=pawn.team-2;
      if(seen.has(p.hero))continue;
      seen.add(p.hero);
      lineup[side].push({p,h,pawn});
      let pin=pins.get(p.hero);
      if(!pin){
        pin=document.createElement('span');pin.style.transition='none';pin.style.zIndex='2';pin.className='pin side'+side;
        pin.innerHTML=icon(h);map.append(pin);pins.set(p.hero,pin);
      }
      if(!pin.firstChild&&h.icon)pin.innerHTML=icon(h);
      pin.title=p.name+' · '+h.name+' · '+pawn.hp+' HP';
      if(!pin.style.left)pin.hidden=true;
    }
    if(last&&!stale&&stream&&seen.size){
      map.hidden=false;
      status.textContent='● Наблюдение Valve · '+seen.size+' героев · статистика карты';
    }
    scoreboard(lineup);
    for(let i=0;i<2;i++){
      const side=sideAt(i);
      const rows=lineup[side].sort((a,b)=>a.p.id-b.p.id);
      const picks=match.map?.picks?.[i]||[];
      const roster=match.rosters?.[i]||[];
      const title=rows.length&& !match.map?.side ? factions[side]:match.teams[i];
      let body='<strong style="color:'+colors[side]+'">'+esc(title)+'</strong>'+(match.map?.side?'<small>'+factions[side]+'</small>':'');
      if(rows.length){
        const total=k=>rows.reduce((sum,r)=>sum+Number(r.p[k]||0),0);
        body+=`<div class="radar-total" style="border-color:${colors[side]};background:${colors[side]}15"><b>${total('kills')} ⚔</b> ${total('souls').toLocaleString('ru-RU')} душ</div><small>У / С / П · души</small>`;
        for(const {p,h,pawn} of rows){
          body+=`<div class="member${pawn.hp<=0?' knocked':''}" data-player-id="${Number(p.id)}">${icon(h)}<div><b>${esc(p.name)}</b><small>${esc(h.name)} · ${Math.max(0,Number(pawn.hp))} HP</small>
          <meter min="0" max="${Math.max(1,Number(pawn.maxhp))}" value="${Math.max(0,Number(pawn.hp))}"></meter>
          <small>${Number(p.kills)} / ${Number(p.deaths)} / ${Number(p.assists)} · ${Number(p.souls).toLocaleString('ru-RU')}</small>${build(p.items)}</div></div>`;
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
  function save(){
    if(!game||!people.size)return;
    try{
      sessionStorage.setItem('zipline-match:'+game,JSON.stringify({
        saved:Date.now(),tick,rules,bans,samples,events,people:[...people],pawns:[...pawns],latest:[...latest],
        fallen:[...fallen],bosses:[...bosses]
      }));
    }catch{}
  }
  function restore(){
    try{
      const data=JSON.parse(sessionStorage.getItem('zipline-match:'+game));
      if(!data||Date.now()-data.saved>14400000)return;
      tick=data.tick;rules=data.rules;bans=data.bans;samples=data.samples;
      events.push(...data.events);
      for(const [target,rows] of [[people,data.people],[pawns,data.pawns],[latest,data.latest],[fallen,data.fallen]]){
        for(const [k,v] of rows)target.set(k,v);
      }
      for(const id of data.bosses)bosses.add(id);
    }catch{}
  }
  let retry;
  function stop(){
    save();buildings?.close();buildings=null;
    cancelAnimationFrame(frame);packets.clear();tracks.clear();
    cursor=null;head=previousFrame=arrival=0;buffer=128;primed=false;
    clearTimeout(retry);stream?.close();stream=null;map.hidden=true;
  }
  let discovered=null,base=initial;
  function update(m){
    base=m;
    if(m?.status==="live"&&!m.map?.game&&discovered?.map?.game&&Date.now()/1000-discovered.updated<165&&JSON.stringify(m.scores)===JSON.stringify(discovered.scores))m={...m,map:{...m.map,...discovered.map}};
    if(dead)return;
    if(!m||m.status!=='live'){
      stop();status.textContent='Серия больше не отмечена как активная.';
      if(!m)return;
    }
    if(game&&m.status==='live'&&!m.map?.game&&JSON.stringify(m.scores)===JSON.stringify(match.scores)&&match.map?.game)
      m={...m,map:match.map};
    match=m;
    el('r-event').textContent=m.event+(m.map?.number?' · Карта '+m.map.number:'')+' · Счёт серии';
    el('r-title').textContent=m.teams[0]+'  '+(m.scores.every(Boolean)?m.scores.join(' : '):' — ')+'  '+m.teams[1];
    dirty=true;
    const next=m.status==='live'?m.map?.game:null;
    if(next!==game){
      stop();game=next;
      rules=null;tick=0;bans=[];samples=[];rendered=-1;
      el('lead').hidden=true;copy.hidden=!game;copy.textContent='Копировать ID · '+game;
      last=0;urn=null;
      for(const set of [pawns,people,bosses,pins,fallen,latest])set.clear();
      events.length=0;map.replaceChildren();
      if(game){
        restore();
        status.textContent='Подключение к наблюдению Valve…';
        const s=new EventSource('https://api.deadlock-api.com/v1/matches/demo/live/query?'+new URLSearchParams({match_id:game,query}));
        buildings=structures(el('r-map'),game,db);
        stream=s;frame=requestAnimationFrame(animate);
        s.onmessage=e=>{if(stream===s)enqueue(JSON.parse(e.data));};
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
  const checkpoint=setInterval(save,5000);
  window.addEventListener('pagehide',save);
  const timer=setInterval(draw,250);
  index.then(list=>{if(!dead){heroes=list;dirty=true;}});
  function close(){
    dead=true;clearInterval(checkpoint);window.removeEventListener("pagehide",save);lookup?.close();stop();clearInterval(timer);map.replaceChildren();dialog.onclose=null;dialog.close();
  }
  dialog.querySelector('button').onclick=()=>dialog.close();
  dialog.onclose=()=>{save();if(location.hash==='#live/'+initial.room)location.hash='schedule';};
  dialog.showModal();update(initial);
  return {room:initial.room,update,close,hide(){if(dialog.open)dialog.close();},show(){if(!dead&&!dialog.open)dialog.showModal();}};
}
