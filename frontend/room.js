import * as T from 'three';
import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {MeshoptDecoder} from 'three/addons/libs/meshopt_decoder.module.js';
import {prepare,dispose} from './patch-viewer.js';

export function buildRoom(el,info){
  const themes={jade:0x155051,wine:0x702c3c,ink:0x263859};
  const [color,fav,order]=info.layout?.split(':')||[];
  const slots=order?order.split(','):[...info.models,'-','-','-','-'].slice(0,4);
  el.innerHTML=`<div class="room-top"><button data-view="0">Общий вид</button><button data-view="1">Герой</button>
    <button data-view="2">Полки</button><button data-view="3">Окно</button>
    <button id="sample" aria-pressed="false">Примерить все награды</button><button id="expand">На весь экран</button></div>
    <div class="viewport"><canvas aria-label="Трёхмерная комната игрока"></canvas><output></output></div>
    <div class="decor"><label>Стены <select id="paint"><option value="jade">Нефрит</option><option value="wine">Бордо</option><option value="ink">Индиго</option></select></label>
    <label>Фигурка <select id="figure"></select></label>
    <button id="share">Ссылка на комнату</button></div>
    <div class="decor" id="shelves"></div>
    <div class="decor"><span id="hint"></span><button id="saveRoom">Сохранить</button></div>`;
  const q=s=>el.querySelector(s), canvas=q('canvas'), hint=q('#hint'),save=q('#saveRoom');
  const paint=q('#paint'),figure=q('#figure'),sample=q('#sample');
  paint.value=themes[color]?color:'jade';
  for(const h of Object.values(info.heroes).filter(h=>h.file).sort((a,b)=>a.name.localeCompare(b.name)))
    figure.add(new Option(h.name,h.id));
  figure.value=String(info.heroes[fav]?.file?fav:info.favorite);
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(39,1,.05,60);
  scene.background=new T.Color(0x161116);
  const renderer=new T.WebGLRenderer({canvas,antialias:true});
  renderer.setPixelRatio(Math.min(1.7,devicePixelRatio));
  renderer.toneMapping=T.ACESFilmicToneMapping;
  renderer.toneMappingExposure=1.14;
  renderer.shadowMap.enabled=true;
  renderer.shadowMap.type=T.PCFSoftShadowMap;
  const orbit=new OrbitControls(camera,canvas);
  orbit.enablePan=false;
  orbit.minPolarAngle=.84;orbit.maxPolarAngle=1.67;
  orbit.minAzimuthAngle=-.66;orbit.maxAzimuthAngle=.66;
  const loader=new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let closed=false, frame=0, viewpoint=0, preview=false, statue,version=0;
  function draw(){
    if(!closed&&!frame)frame=requestAnimationFrame(()=>{frame=0;renderer.render(scene,camera);});
  }
  orbit.addEventListener('change',draw);
  const shots=[[0,2.4,0,9.3],[0,2.3,.25,5.6],[3.25,2.25,-.6,4.7],[-3.3,2.4,-.9,5.6]];
  function view(n){
    viewpoint=n;
    const [x,y,z,dist]=shots[n], d=dist*Math.max(1,(n?1:1.75)/camera.aspect);
    orbit.minDistance=1.8;orbit.maxDistance=Math.max(11,d*1.35);
    orbit.target.set(x,y,z);
    camera.position.set(x+(n===0?.75:0),y+d*.14,z+d);
    orbit.update();draw();
    el.querySelectorAll('[data-view]').forEach(b=>b.setAttribute('aria-pressed',+b.dataset.view===n));
  }
  el.querySelectorAll('[data-view]').forEach(b=>b.onclick=()=>view(+b.dataset.view));
  function resize(){
    const {clientWidth:w,clientHeight:h}=canvas;
    if(!w||!h)return;
    renderer.setSize(w,h,false);camera.aspect=w/h;camera.updateProjectionMatrix();view(viewpoint);
  }
  const observer=new ResizeObserver(resize);observer.observe(canvas);resize();
  q('#expand').onclick=()=>{
    q('#expand').textContent=el.classList.toggle('wide')?'Свернуть':'На весь экран';
  };
  const keydown=e=>{if(e.key==='Escape'&&el.classList.contains('wide')&&!document.querySelector('dialog[open]'))q('#expand').click();};
  document.addEventListener('keydown',keydown);
  const mat=(color,metalness=0)=>new T.MeshStandardMaterial({color,metalness,roughness:.65});
  const lit=color=>new T.MeshBasicMaterial({color,toneMapped:false});
  const gold=mat(0xe4aa51,.32), wood=mat(0x4c2620),black=mat(0x20151a),oak=mat(0x824531),wall=mat(themes[paint.value]),halo=lit(0xffcf78);
  const cube=new T.BoxGeometry();
  function mesh(g,m,x,y,z){
    const o=new T.Mesh(g,m);o.position.set(x,y,z);o.receiveShadow=true;scene.add(o);return o;
  }
  function box(x,y,z,w,h,d,m){
    const o=mesh(cube,m,x,y,z);o.scale.set(w,h,d);return o;
  }
  function disc(x,y,z,r,h,m){
    return mesh(new T.CylinderGeometry(r,r,h,64),m,x,y,z);
  }
  function ring(x,y,z,r,t,m){
    return mesh(new T.TorusGeometry(r,t,8,90),m,x,y,z);
  }
  function artwork(x,y,z,w,h,paint){
    const c=document.createElement('canvas');c.width=1024;c.height=Math.round(1024*h/w);
    const ctx=c.getContext('2d'),texture=new T.CanvasTexture(c);
    texture.colorSpace=T.SRGBColorSpace;
    const update=fn=>{fn(ctx,c.width,c.height);texture.needsUpdate=true;draw();};
    update(paint);
    const o=mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({map:texture,toneMapped:false}),x,y,z);
    return {o,update};
  }
  function label(x,y,z,w,h,text){
    return artwork(x,y,z,w,h,(c,W,H)=>{
      c.fillStyle='#20191b';c.fillRect(0,0,W,H);c.strokeStyle='#c99952';c.lineWidth=7;c.strokeRect(9,9,W-18,H-18);
      c.fillStyle='#ffe1a0';c.textAlign='center';c.textBaseline='middle';c.font='bold '+H*.56+'px Georgia';c.fillText(text,W/2,H*.53,W*.9);
    });
  }
  // Paneled alcove and parquet floor.
  box(0,3,-1.62,13,6.2,.25,wall);
  for(const s of [-1,1]){
    box(s*5.87,3,1,.24,6.2,5.4,wall);
    for(let i=0;i<5;i++)box(s*5.72,2.8,-1+i*1.1,.1,5.6,.1,wood);
  }
  for(let i=0;i<19;i++)box(0,-.09,-1.35+i*.4,11.8,.16,.395,i%2?oak:wood);
  box(0,.66,-1.43,11.65,1.3,.15,wood);
  for(const y of [.12,1.27,5.05,5.42]){
    box(0,y,-1.28,11.6,.18,.27,black);box(0,y+.045,-1.135,11.6,.035,.02,gold);
  }
  for(const x of [-5.42,-1.84,1.84,5.42]){
    box(x,2.67,-1.2,.38,5.3,.45,black);
    for(let i=-1;i<2;i++)box(x+i*.097,2.7,-.964,.044,4.4,.05,gold);
    for(const y of [.3,.52,4.94,5.1])box(x,y,-1.16,.54,.11,.58,gold);
  }
  box(0,.004,1.2,7.8,.02,3.8,mat(0x682531));
  for(const s of [-1,1])for(const offset of [0,.12]){
    box(s*(3.74-offset),.02,1.2,.035,.012,3.54,gold);
    box(0,.02,1.2+s*(1.72-offset),7.52,.012,.035,gold);
  }
  for(const r of [1.32,1.39,1.75])ring(0,.023,1,r,.014,gold).rotation.x=Math.PI/2;
  for(let i=0;i<24;i++){
    const a=i*Math.PI/12;
    box(Math.sin(a)*1.57,.026,1+Math.cos(a)*1.57,.04,.01,i%2?.13:.31,gold).rotation.y=a;
  }
  // Hand-drawn skyline behind the brass window.
  artwork(-3.62,3.08,-1.32,2.96,3.38,(c,W,H)=>{
    let seed=531;
    const rand=()=>((seed=seed*16807%2147483647)/2147483647);
    const sky=c.createLinearGradient(0,0,0,H);
    ['#12203f','#83506b','#ffad72'].forEach((v,i)=>sky.addColorStop(i/2,v));
    c.fillStyle=sky;c.fillRect(0,0,W,H);
    c.fillStyle='#ffe0a2';for(let i=0;i<140;i++)c.fillRect(rand()*W,rand()*600,3,3);
    c.beginPath();c.arc(660,310,168,0,Math.PI*2);c.fill();
    for(let row=0;row<3;row++){
      for(let x=-10;x<W;){
        const w=60+rand()*110,y=H*(.25+row*.21+rand()*.32);
        c.fillStyle=['#65435c','#382f4b','#161c32'][row];
        c.fillRect(x,y,w,H-y);c.fillRect(x+w*.16,y-36,w*.68,44);c.fillRect(x+w*.5,y-120,5,120);
        c.fillStyle='#ffc879';
        for(let xx=x+10;xx<x+w-10;xx+=19)for(let yy=y+20;yy<H;yy+=29)if(rand()>.74)c.fillRect(xx,yy,7,13);
        x+=w+3;
      }
    }
  });
  for(const x of [-5.13,-4.18,-3.06,-2.11])box(x,3.08,-1.23,.075,3.5,.1,black);
  for(const y of [1.4,2.21,4.23,4.78])box(-3.62,y,-1.21,3.1,.075,.12,black);
  box(-3.62,1.35,-1,3.26,.14,.82,oak);
  label(-3.62,.81,-1.31,2.92,.5,info.wins+' ПОБЕД   /   '+info.matches+' ИГР');
  for(const [x,y] of [[-1.83,3.66],[1.83,3.66],[-5.42,3.66],[5.42,3.66]]){
    disc(x,y,-.72,.115,.68,halo);
    for(const s of [-1,1])disc(x,y+s*.36,-.72,.17,.095,gold);
    const lamp=new T.PointLight(0xffad59,3.5,3);lamp.position.set(x,y,-.46);scene.add(lamp);
  }
  for(const r of [1.15,1.28,1.5])ring(0,2.8,-1.09,r,r===1.28?.028:.014,r===1.28?halo:gold);
  for(let i=0;i<32;i++){
    const a=i*Math.PI/16;
    box(Math.sin(a)*1.39,2.8+Math.cos(a)*1.39,-1.07,.024,i%2?.1:.34,.02,gold).rotation.z=-a;
  }
  label(0,4.66,-1.06,3.1,.47,info.name);
  for(const [y,r,h,m] of [[.09,1.26,.18,black],[.21,1.2,.08,gold],[.41,1.13,.34,wood],[.62,1.19,.1,gold],[.71,1.23,.1,black]])disc(0,y,.35,r,h,m);
  const title=label(0,.42,1.52,1.58,.29,'');
  const shelfPos=[[2.87,2.83],[4.32,2.83],[2.87,1.39],[4.32,1.39]];
  for(const y of [1.31,2.75,4.26]){
    box(3.61,y,-.96,3.12,.15,1.08,wood).castShadow=true;
    box(3.61,y,-.406,3.12,.032,.024,gold);
  }
  label(3.61,4.65,-1.2,2.8,.34,'КОЛЛЕКЦИЯ');
  for(const [x,y] of shelfPos){
    disc(x,y+.035,-.85,.48,.07,gold);
    disc(x,y+.09,-.85,.46,.05,black);
  }
  // Empty slots display earned winter medals first, then personal records.
  const cards=[...info.earned.keys()].map(id=>[info.heroes[id]?.name||'Герой '+id,'ЗИМА 2025']);
  cards.push([info.matches,'МАТЧИ'],[info.wins,'ПОБЕДЫ'],[info.counts.size,'ГЕРОИ'],[Math.max(0,...info.counts.values()),'ИГР НА МЕЙНЕ']);
  const plaques=shelfPos.map(([x,y],i)=>{
    const medal=i<info.earned.size;
    const token=disc(x,y+.6,-.84,.46,.085,medal?gold:wood);
    token.rotation.x=Math.PI/2;
    const face=artwork(x,y+.6,-.79,.9,.9,(c,W,H)=>{
      c.clearRect(0,0,W,H);
      c.fillStyle=medal?'#5e2422':'#192e33';
      c.beginPath();c.arc(512,512,496,0,Math.PI*2);c.fill();
      c.strokeStyle='#e2b569';c.lineWidth=15;
      for(const r of [437,478]){c.beginPath();c.arc(512,512,r,0,Math.PI*2);c.stroke();}
      c.textAlign='center';c.fillStyle='#ffdc8d';c.font='130px Georgia';
      c.fillText(medal?'★':'◆',512,338);
      c.font='bold 216px Georgia';c.fillText(String(cards[i][0]),512,577,780);
      c.font='bold 95px monospace';c.fillText(cards[i][1],512,756,660);
    }).o;
    face.material.transparent=true;
    return [token,face];
  });
  const bookColors=[wood,mat(0x316058),mat(0x773337),mat(0x24304c)];
  function books(x,y,n){
    for(let i=0;i<n;i++){
      const h=.38+.07*(i*7%5);
      box(x+i*.144,y+h/2,-.92,.135,h,.36,bookColors[i%4]);
      for(const offset of [.08,h-.09])box(x+i*.144,y+offset,-.731,.132,.025,.02,gold);
    }
  }
  books(-4.94,1.42,6);books(-3.1,1.42,4);
  const honors=[...info.earned.keys(),...Array.from(info.counts).sort((a,b)=>b[1]-a[1]).map(([k])=>k)];
  [...new Set(honors)].slice(0,3).forEach((id,i)=>{
    const hero=info.heroes[id];if(!hero?.icon)return;
    const x=2.62+i*.99;
    box(x,.73,-1.15,.85,.85,.14,gold);
    const img=new Image();
    img.onload=()=>{
      if(closed)return;
      artwork(x,.73,-1.07,.78,.78,(c,W,H)=>{
        c.fillStyle='#212530';c.fillRect(0,0,W,H);c.drawImage(img,0,0,W,H);
      });
    };
    img.src='heroes/icons/'+hero.icon;
  });
  scene.add(new T.HemisphereLight(0xffebcc,0x92778d,1.4));
  const key=new T.DirectionalLight(0xffebd8,2.2);key.position.set(-3,7,5);
  key.castShadow=true;key.shadow.mapSize.set(1024,1024);key.shadow.normalBias=.018;
  Object.assign(key.shadow.camera,{left:-7,right:7,top:7,bottom:-7});scene.add(key);
  const rim=new T.PointLight(0xffad47,12,6);rim.position.set(0,3.4,-.45);scene.add(rim);
  const loaded=new Map();
  async function model(file,height,width,isHero){
    const {scene:root}=await loader.loadAsync(file);
    if(closed){dispose(root);return;}
    prepare(root);
    root.traverse(o=>{if(o.isMesh){o.castShadow=!o.material.transparent;o.frustumCulled=false;}});
    root.updateMatrixWorld(true);
    const bounds=new T.Box3().setFromObject(root,true),size=bounds.getSize(new T.Vector3()),mid=bounds.getCenter(new T.Vector3());
    const base=new T.Group();base.add(root);
    const scale=Math.min(height/size.y,width/Math.max(size.x,size.z));
    base.scale.setScalar(scale);base.position.set(-mid.x*scale,-bounds.min.y*scale,-mid.z*scale);
    const group=new T.Group();group.add(base);group.rotation.y=isHero?-.18:-.1;return group;
  }
  async function changeHero(){
    const h=info.heroes[figure.value],stamp=++version;
    if(!h)return;
    title.update((c,W,H)=>{
      c.fillStyle='#171822';c.fillRect(0,0,W,H);c.fillStyle='#ffe6a4';c.font='bold 92px Georgia';c.textAlign='center';c.fillText(h.name,W/2,H*.68,W*.95);
    });
    if(statue){scene.remove(statue);dispose(statue);statue=null;}
    q('output').textContent='Загружаем фигурку…';
    try{
      const item=await model('heroes/models/'+h.file,3.22,3.1,true);
      if(!item)return;
      if(stamp!==version){dispose(item);return;}
      statue=item;item.position.set(0,.76,.35);scene.add(item);draw();q('output').textContent='';
    }catch{if(!closed&&stamp===version)q('output').textContent='Фигурка недоступна. Выбери другого героя.';}
  }
  const all=Object.keys(info.rewards);
  const selects=shelfPos.map((_,i)=>{
    const label=document.createElement('label'),select=document.createElement('select');
    label.append(['Верх слева ','Верх справа ','Низ слева ','Низ справа '][i],select);
    q('#shelves').append(label);
    select.add(new Option('Пусто','-'));
    for(const k of info.models)select.add(new Option(info.rewards[k],k));
    select.onchange=()=>{
      const other=slots.indexOf(select.value);
      if(other>=0&&select.value!=='-')slots[other]=slots[i];
      slots[i]=select.value;arrange();
    };
    return select;
  });
  function arrange(){
    const chosen=preview?all:slots;
    for(const item of loaded.values())if(item)item.visible=false;
    chosen.forEach((k,i)=>{
      selects[i].value=slots[i];
      for(const piece of plaques[i])piece.visible=k==='-';
      if(k==='-')return;
      if(!loaded.has(k)){
        loaded.set(k,null);
        model('awards/'+k+'.glb',1.04,1.06,false).then(item=>{
          if(item){item.userData.prize=k;loaded.set(k,item);scene.add(item);arrange();}
        }).catch(()=>{if(!closed)q('output').textContent='Не удалось загрузить украшение.';});
      }
      const item=loaded.get(k);
      if(item){
        item.visible=true;
        const [x,y]=shelfPos[i];item.position.set(x,y+.115,-.85);
      }
    });
    q('#shelves').hidden=preview||!info.models.length;
    sample.setAttribute('aria-pressed',preview);
    sample.textContent=preview?'Вернуть коллекцию':'Примерить все награды';
    save.hidden=!info.save||preview;
    hint.textContent=preview?'Примерка · предметы не добавляются в коллекцию.':info.save?'Расставь украшения из витрины. На свободных местах видны медали и статистика.':'Гостевой просмотр · изменения видны только тебе. На свободных местах — медали и статистика.';
    draw();
  }
  sample.onclick=()=>{preview=!preview;arrange();view(preview?2:0);};
  save.onclick=async()=>{
    const inputs=[paint,figure,sample,...selects,save];
    inputs.forEach(control=>control.disabled=true);
    hint.textContent='Сохраняем…';
    try{await info.save([paint.value,figure.value,slots.join(',')].join(':'));hint.textContent='Сохранено в профиле.';}
    catch(e){hint.textContent=e.message;}finally{inputs.forEach(control=>control.disabled=false);}
  };
  paint.onchange=()=>{wall.color.setHex(themes[paint.value]);draw();};
  figure.onchange=changeHero;
  q('#share').onclick=async()=>{
    const link=new URL('profile.html',location.href);
    link.searchParams.set('player',info.id);link.searchParams.set('room','1');
    try{await navigator.clipboard.writeText(link.href);hint.textContent='Ссылка скопирована.';}catch{hint.textContent=link.href;}
  };
  let start;
  canvas.addEventListener('pointerdown',e=>start=[e.clientX,e.clientY]);
  canvas.addEventListener('pointerup',e=>{
    if(!start||Math.hypot(e.clientX-start[0],e.clientY-start[1])>5)return;
    const rect=canvas.getBoundingClientRect(),ray=new T.Raycaster();
    ray.setFromCamera(new T.Vector2((e.clientX-rect.left)*2/rect.width-1,1-(e.clientY-rect.top)*2/rect.height),camera);
    let obj=ray.intersectObjects([...loaded.values()].filter(v=>v?.visible),true)[0]?.object;
    while(obj&&!obj.userData.prize)obj=obj.parent;
    if(obj)info.viewPrize(obj.userData.prize);
  });
  changeHero();arrange();draw();
  return ()=>{
    closed=true;observer.disconnect();cancelAnimationFrame(frame);orbit.dispose();dispose(scene);
    key.shadow.dispose();renderer.dispose();renderer.forceContextLoss();el.classList.remove('wide');
    document.removeEventListener('keydown',keydown);
  };
}
