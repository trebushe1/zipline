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
    <div class="pat-line"><span id="patrol-hero"></span><span id="patrol-foe"></span></div>
    <progress max="200" value="0" aria-label="Души до кейса"></progress>
    <small role="status"></small>
    <div class="pat-line"><button id="patrol-run">Начать патруль</button><a href="profile.html#winter">К кейсу ↗</a></div>
    <details><summary>Как получить кейс</summary><small>Патруль работает и в свёрнутом виде, пока сайт открыт. Враг даёт 1 душу, золотой — 6, каждый 20-й враг — босс за 4 души. Каждые 200 душ автоматически меняются на кейс. Дополнительный шанс кейса за победу — 0,05%, за босса — 0,8%, за золотого — 1%. Надетые вещи сокращают время боя с 12 до 10 секунд.</small></details></section>`;
  const get=q=>bar.querySelector(q),run=get('#patrol-run'),fold=get('#patrol-fold'),panel=get('section'),message=get('small');
  let state={},row,art,heroId,pending=false,frame=0,stamp=0,timer;
  function paint(){
    if(!art||panel.hidden||document.hidden)return;
    const elapsed=state.active?Math.max(0,performance.now()-stamp):0;
    art.draw(state,Math.min(.999,((state.progress||0)+elapsed)/(state.period||12000)));
    if(state.active)frame=requestAnimationFrame(paint);
  }
  async function draw(){
    const s=state;
    get('#patrol-mini').textContent=(s.active?'● '+s.souls+'/200 · ':'')+(s.cases?'Кейсы '+s.cases+' ':'')+(panel.hidden?'＋':'−');
    get('progress').value=s.souls||0;
    get('#patrol-foe').textContent=(s.next==='boss'?'Босс':s.next==='gold'?'Золотой':'Враг')+' №'+((s.kills||0)+1);
    message.textContent=row?(s.drop===s.kills&&s.drop?'Выпал кейс! · ':'')+(s.souls||0)+' / 200 душ · Кейсы: '+(s.cases||0):'Сначала открой бесплатный стартовый кейс в профиле.';
    run.hidden=!row;run.textContent=s.active?'Остановить':'Начать патруль';
    cancelAnimationFrame(frame);
    if(panel.hidden)return;
    const chosen=(await read(db+'/live/duels/u'+id+'/hero.json').catch(()=>null));
    if(!art||chosen!==heroId){
      art=await (await import('./patrol-art.js')).scene(get('canvas'),id,chosen);
      heroId=chosen;get('#patrol-hero').textContent=art.name;
    }
    cancelAnimationFrame(frame);paint();
  }
  async function sync(action){
    if(pending)return;
    clearTimeout(timer);
    if(localStorage.getItem('zipline.steam')!==key||session.expires<=Date.now()){
      bar.remove();cancelAnimationFrame(frame);return;
    }
    pending=run.disabled=true;
    try{
      if(action){
        const body=JSON.stringify(new URLSearchParams({state:secret,patrol:action,serial:0}).toString());
        const slot=crypto.getRandomValues(new Uint8Array(1))[0].toString(16).slice(-1);
        const res=await fetch(db+'/steamLogin/inbox/'+slot+'.json',{method:'PUT',body,signal:AbortSignal.timeout(8000)});
        if(!res.ok)throw Error();
      }
      for(let i=0;i<8;i++){
        if(action)await new Promise(r=>setTimeout(r,900));
        row=await read(path);
        if(!action||!row||row.patrol?.at!==state.at)break;
      }
      if(state.at!==row?.patrol?.at)stamp=performance.now()-Math.min(45000,Math.max(0,Date.now()-row?.patrol?.at||0));
      state=row?.patrol||{};
      window.dispatchEvent(new CustomEvent('patrol-state',{detail:{id,state}}));
      await draw();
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
  document.body.append(bar);
  await sync();
  window.addEventListener('storage',e=>{if(e.key==='zipline.steam')sync()});
}
init().catch(()=>{});
window.addEventListener('steam-ready',()=>init().catch(()=>{}));
