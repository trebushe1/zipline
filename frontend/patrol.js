import {heroGrid} from './hero-grid.js';
const read=async url=>{
  const res=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(8000)});
  if(!res.ok)throw Error();
  return res.json();
};
async function init(){
  const key=localStorage.getItem('zipline.steam'),secret=localStorage.getItem('zipline.proof');
  if(!/^[a-f0-9]{64}$/.test(key)||!/^[a-f0-9]{64}$/.test(secret))return;
  const db=(await read('patches/realtime.json')).realtimeUrl;
  const session=await read(db+'/steamLogin/verified/'+key+'.json');
  if(!session?.steam||session.expires<=Date.now())return;
  const id=Number(BigInt(session.steam)-76561197960265728n);
  const path=db+'/live/itemCases/'+id+'.json';
  const bar=document.createElement('aside');
  bar.id='patrol';
  bar.innerHTML=`<button id="patrol-fold" aria-expanded="false"><span>✦ Патруль</span><span id="patrol-mini">＋</span></button>
    <section hidden><canvas width="384" height="144"></canvas>
    <div class="pat-line"><button type="button" id="patrol-hero" aria-haspopup="dialog" aria-label="Сменить героя патруля">Выбор героя</button><span id="patrol-foe"></span></div>
    <progress max="500" value="0" aria-label="Души до кейса"></progress>
    <small role="status"></small>
    <div class="pat-line"><button id="patrol-run">Начать патруль</button><a href="profile.html#winter">К кейсу ↗</a></div>
    <div id="pat-room" class="pat-line"></div>
    <div id="pat-bonus"></div>
    <details id="pat-pack"><summary>Рюкзак патруля</summary><div id="pat-items"></div></details>
    <details><summary>Как получить кейс</summary><small>Пока сайт открыт, каждые 500 душ дают кейс профиля. Первый темп — 1 душа за 10 секунд. Каждый впервые пройденный этаж до десятого ускоряет накопление до 1 души за 9 секунд. Дополнительно каждые 12 секунд идёт независимый розыгрыш кейса. Среднее ожидание — 90 минут минус 5 минут за каждый этаж рекорда до десятого. Таймера гарантии у бонуса нет. Удача влияет только на вещи патруля.</small></details>
    <details><summary>Правила районов</summary><small>Каждый этаж начинается с полным здоровьем. Между комнатами одного этажа урон сохраняется. Амулет лечит от фактического урона, максимум 30%. Новая экипировка действует со следующего боя. После гибели герой возрождается с полным здоровьем и трижды сражается в предыдущей комнате, затем повторяет попытку с оставшимся здоровьем. При автоэкипировке ставит вещи с большим числом бонуса после тренировок. Каждая десятая комната — босс. Гарантированных вещей нет. За победу в комнате или тренировке шанс обычной вещи 1,5%, редкой 0,4%, эпической 0,09%, легендарной 0,01%. Босс умножает шансы на 3, золотой враг — на 4. Каждое очко удачи повышает шансы на 1% от базовых, максимум на 50%. Дубли сохраняются. Распылить можно только вещи в запасе. Распыление уничтожает выбранную вещь и добавляет души к шкале кейса. Мощь и скорость ускоряют бой, охота вдвое эффективнее против босса. Прогресс и рюкзак сохраняются в Steam-профиле Zipline. Предметы основного инвентаря не влияют на патруль. В рюкзаке 12 мест. Когда он заполнен, новые вещи не подбираются. После босса автоматически выбираются темп и улица. Их можно поменять до следующего босса. За каждые 5 этажей перерождение даёт +5 к мощи навсегда. Все вещи, души и кейсы сохраняются.</small></details></section>`;
  const get=q=>bar.querySelector(q),run=get('#patrol-run'),fold=get('#patrol-fold'),panel=get('section'),message=get('small');
  let state={},row,art,heroId,pending=false,frame=0,stamp=0,timer;
  const slots=['Клинок','Броня','Сапоги','Амулет'];
  const stats=['мощь','охота','скорость','удача'];
  const rarity=['Обычное','Редкое','Эпическое','Легендарное'];
  const itemText=i=>slots[Number(i.slot[1])]+' · '+stats[i.stat]+' +'+i.value+(i.slot==='s3'?' · вампиризм '+Math.min(30,5+i.value)+'%':'');
  const actionButton=(a,id,label,selected=false)=>
    `<button data-action="${a}" data-id="${id}" aria-pressed="${selected}">${label}</button>`;
  const prices=[10,25,50,80];
  const batchId=bag=>bag.map(i=>i.id).join('.');
  const batchValue=bag=>bag.reduce((sum,i)=>sum+prices[i.rarity],0);
  const salvage=i=>actionButton('salvage',i.id,'Распылить · +'+prices[i.rarity]);
  const findItem=(s,id)=>(s?.bag||[]).find(i=>i.id===id);
  function inventory(s){
    const current=Math.max(0,(s.rooms||0)-(s.farm?1:0));
    const floor=Math.floor((s.rooms||0)/10), gear=s.gear||{};
    get('#pat-room').textContent=(s.farm?'Добыча '+(4-s.farm)+'/3 · ':'')+'Этаж '+(Math.floor(current/10)+1)+' · '+(current%10+1)+'/10 · '+((s.period||12000)/1000).toFixed(1)+' с';
    const boost=['Темп +15','Босс +45','Удача +10'];
    const choice=s.choice?`<small>До следующего босса</small>
      <div>${['speed','slayer','luck'].map((a,i)=>actionButton(a,s.choice,boost[i],s.buff===i)).join('')}</div>
      <div>${actionButton('safe',s.choice,'Улица',!s.risk)}${actionButton('risk',s.choice,'Подземелье',s.risk)}</div>
      <small>Подземелье · +15 к сложности и удаче</small>`:'<small>Победи босса, чтобы выбрать усиление и путь.</small>';
    const bag=s.bag||[];
    const items=slots.map((name,i)=>{
      const item=gear['s'+i];
      return item?`<div class="quality q${item.rarity}">${itemText(item)}</div>`:`<div class="quality">${name} · пусто</div>`;
    }).join('');
    const pack=`${actionButton(s.auto===false?'auto':'manual',0,'Автоэкипировка · '+(s.auto===false?'выкл':'вкл'),s.auto!==false)}
      <small>HP <span id="pat-hp">${s.fight?.hp||100}/${s.fight?.maximum||100}</span> · Вампиризм ${s.fight?.drain||0}% · Урон ${s.fight?.attack||24} · Поражения ${s.deaths||0}</small><small>Рекорд · ${s.record||0} эт. · Бонусный кейс в среднем за ${90-5*Math.min(10,s.record||0)} мин</small><small>Надето · удача ${s.luck||0} · шанс вещи ${(2*(s.next==="boss"?3:s.next==="gold"?4:1)*(1+(s.luck||0)/100)).toFixed(2).replace(".",",")}% · мощь перерождений +${5*(s.prestige||0)}</small>
      ${items}<small>Запас · ${bag.length}/12</small>
      ${bag.length?actionButton('salvageall',batchId(bag),'Распылить все предметы · +'+batchValue(bag)+' душ'):''}`+bag.map(i=>
      `<div class="pat-line quality q${i.rarity}"><span>${rarity[i.rarity]}<br>${itemText(i)}</span><div>${actionButton('equip',i.id,'Надеть')}${salvage(i)}</div></div>`).join('')+
      (floor>=5?actionButton('reset',s.choice,'Перерождение · +'+5*Math.floor(floor/5)+' к мощи'):'<small>Перерождение откроется после 5-го этажа.</small>');
    for(const [sel,html] of [['#pat-bonus',choice],['#pat-items',pack]]){
      const target=get(sel);
      if(target.innerHTML!==html)target.innerHTML=html;
    }
    get('#pat-pack summary').textContent='Рюкзак патруля · '+bag.length+'/12'+(bag.length>=12?' · Нет места для добычи':'');
  }
  bar.addEventListener('click',e=>{
    const button=e.target.closest('[data-action]');
    if(!button||pending)return;
    const {action,id}=button.dataset;
    if(action==='salvageall'){
      const bag=state.bag||[];
      if(!bag.length||batchId(bag)!==id)return;
      if(confirm(`Распылить весь запас? Предметов: ${bag.length}. Получишь ${batchValue(bag)} душ. Надетые вещи останутся. Отменить распыление нельзя.`))sync(action,id);
      return;
    }
    if(action==='salvage'){
      const item=findItem(state,Number(id));
      if(!item)return;
      if(!confirm(rarity[item.rarity]+' · '+itemText(item)+'\nРаспылить за '+prices[item.rarity]+' душ? Вернуть вещь нельзя.'))return;
    }
    if(action==='reset'&&!confirm('Вернуться на первый этаж за постоянную прибавку к мощи?'))return;
    sync(action,Number(id));
  });
  const heroButton=get('#patrol-hero');
  const picker=document.createElement('dialog');
  picker.id='patrol-picker';
  picker.className='hero-window';
  picker.setAttribute('aria-label','Герой патруля');
  picker.innerHTML='<div class="hero-top"><button type="button">Закрыть</button><strong>Герой патруля</strong><p>Меняет только внешний вид героя в патруле.</p></div><div class="hero-options"></div>';
  picker.querySelector('button').onclick=()=>picker.close();
  const heroPath=db+'/live/duels/u'+id+'/patrolHero.json';
  let savingHero=false;
  async function changeHero(h){
    picker.close();
    if(savingHero||h.id===heroId)return;
    savingHero=heroButton.disabled=true;
    try{
      const token=()=>Array.from(crypto.getRandomValues(new Uint8Array(16)),b=>b.toString(16).padStart(2,'0')).join('');
      const request=token();
      const body=JSON.stringify(new URLSearchParams({state:secret,duel:'patrolhero',other:h.id,id:token(),request}).toString());
      for(const slot of new Set(request.slice(0,4))){
        const res=await fetch(db+'/steamLogin/inbox/'+slot+'.json',{method:'PUT',body,signal:AbortSignal.timeout(8000)});
        if(res.ok)break;
        if(![401,403].includes(res.status))throw Error();
      }
      for(let i=0;i<10;i++){
        await new Promise(r=>setTimeout(r,850));
        if(await read(heroPath)===h.id){await draw();return}
      }
      throw Error();
    }catch{message.textContent='Не удалось подтвердить смену героя.'}
    finally{savingHero=heroButton.disabled=false}
  }
  heroButton.onclick=async()=>{
    const {roster}=await import('./arena.js?v=10');
    const buttons=heroGrid(picker.querySelector('.hero-options'),await roster,changeHero);
    for(const b of buttons)b.setAttribute('aria-pressed',String(Number(b.dataset.hero)===heroId));
    picker.showModal();
    picker.querySelector('[aria-pressed=true]')?.focus();
  };
  function paint(){
    if(!art||panel.hidden||document.hidden)return;
    const elapsed=state.active?Math.max(0,performance.now()-stamp):0;
    const label=art.draw(state,((state.progress||0)+elapsed)/(state.period||12000));
    const hp=get('#pat-hp'), value=art.hp+'/'+art.maximum;
    if(hp&&hp.textContent!==value)hp.textContent=value;
    const foe=get('#patrol-foe');
    if(foe.textContent!==label)foe.textContent=label;
    if(state.active)frame=requestAnimationFrame(paint);
  }
  async function draw(){
    const s=state;
    inventory(s);
    get('#patrol-mini').textContent=(s.active?'● '+s.souls+'/500 · ':'')+(s.cases?'Кейсы '+s.cases+' ':'')+(panel.hidden?'＋':'−');
    get('progress').value=s.souls||0;
    message.textContent=row?(s.bonuses&&s.kills-s.drop<=1?'Выпал кейс! · ':'')+(s.souls||0)+' / 500 душ · Кейсы: '+(s.cases||0):'Сначала открой бесплатный стартовый кейс в профиле.';
    run.hidden=!row;run.textContent=s.active?'Остановить':'Начать патруль';
    if(panel.hidden){cancelAnimationFrame(frame);return}
    const {roster,imagePath}=await import('./arena.js?v=10');
    const all=await roster;
    const saved=await read(heroPath).catch(()=>heroId);
    const chosen=saved??heroId??await read(db+'/live/duels/u'+id+'/hero.json').catch(()=>null);
    const h=all.find(h=>h.id===chosen)||all[id%all.length];
    if(!art||h.id!==heroId){
      art=await (await import('./patrol-art.js?v=6')).scene(get('canvas'),id,chosen);
      heroId=h.id;
      const icon=document.createElement('img');icon.src=imagePath(h);icon.alt='';
      heroButton.replaceChildren(icon,document.createTextNode(art.name+' ↗'));
    }
    cancelAnimationFrame(frame);paint();
  }
  async function sync(action,serial=0){
    if(pending)return;
    clearTimeout(timer);
    if(localStorage.getItem('zipline.steam')!==key||session.expires<=Date.now()){
      bar.remove();picker.remove();cancelAnimationFrame(frame);return;
    }
    pending=run.disabled=true;
    try{
      if(action){
        const body=JSON.stringify(new URLSearchParams({state:secret,patrol:action,serial}).toString());
        const slot=crypto.getRandomValues(new Uint8Array(1))[0].toString(16).slice(-1);
        const res=await fetch(db+'/steamLogin/inbox/'+slot+'.json',{method:'PUT',body,signal:AbortSignal.timeout(8000)});
        if(!res.ok)throw Error();
      }
      for(let i=0;i<8;i++){
        if(action)await new Promise(r=>setTimeout(r,900));
        row=await read(path);
        if(action==='salvageall'&&row?.patrol?.lastBatch!==serial)continue;
        if(action==='salvage'&&findItem(row?.patrol,serial))continue;
        if(!action||!row||row.patrol?.at!==state.at)break;
      }
      if(state.at!==row?.patrol?.at)stamp=performance.now()-Math.min(45000,Math.max(0,Date.now()-row?.patrol?.at||0));
      state=row?.patrol||{};
      window.dispatchEvent(new CustomEvent('patrol-state',{detail:{id,state}}));
      await draw();
      if(action==='salvageall'&&state.lastBatch!==serial)message.textContent='Распыление запаса не подтверждено. Проверь рюкзак.';
      if(action==='salvage'&&findItem(state,serial))message.textContent='Распыление пока не подтверждено. Проверь рюкзак.';
    }catch{message.textContent='Связь прервана. Повторяем подключение…'}
    finally{
      pending=run.disabled=false;
      const delay=state.active?Math.max(3000,state.period-state.progress-(performance.now()-stamp)):60000;
      timer=setTimeout(()=>sync(state.active?'tick':null),delay);
    }
  }
  fold.onclick=()=>{
    panel.hidden=!panel.hidden;
    fold.setAttribute('aria-expanded',String(!panel.hidden));
    draw().catch(()=>{message.textContent='Не удалось загрузить героя'});
    if(!panel.hidden)sync();
  };
  run.onclick=()=>sync(state.active?'stop':'start');
  window.addEventListener('patrol-refresh',()=>sync());
  document.addEventListener('visibilitychange',()=>{cancelAnimationFrame(frame);paint()});
  if(document.getElementById('patrol'))return;
  get('a').onclick=()=>{fold.click();const target=document.getElementById('winter');if(target)target.open=true};
  document.body.append(bar,picker);
  await sync();
  window.addEventListener('storage',e=>{if(e.key==='zipline.steam')sync()});
}
init().catch(()=>{});
window.addEventListener('steam-ready',()=>init().catch(()=>{}));
