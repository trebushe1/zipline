const $=id=>document.getElementById(id);
const theme=$('theme-toggle');
theme.setAttribute('aria-checked',String(document.documentElement.dataset.theme==='dark'));
theme.onclick=()=>{
  const dark=document.documentElement.dataset.theme!=='dark';
  document.documentElement.dataset.theme=dark?'dark':'light';
  theme.setAttribute('aria-checked',String(dark));
  try{localStorage.setItem('theme',document.documentElement.dataset.theme)}catch{}
};
const names=new Map();
const pageSize=100;
let page=1;
let entries=[],busy=false,db;
async function read(url){
  const res=await fetch(url,{cache:'no-store',signal:AbortSignal.timeout(9000)});
  if(!res.ok)throw Error();
  return res.json();
}
function pagination(total){
  const count=Math.ceil(total/pageSize),bar=$('pages');
  page=Math.min(page,Math.max(1,count));
  bar.hidden=count<=1;
  if(bar.hidden||bar.dataset.view===page+'/'+count)return;
  bar.dataset.view=page+'/'+count;
  bar.replaceChildren();
  function add(label,n,current=false){
    const button=document.createElement('button');
    button.type='button';
    button.textContent=label;
    button.disabled=n<1||n>count;
    if(current)button.setAttribute('aria-current','page');
    button.onclick=()=>{
      if(n===page)return;
      page=n;
      render();
      document.querySelector('.ladder-tools').scrollIntoView({block:'start'});
      $('find').focus({preventScroll:true});
    };
    bar.append(button);
  }
  add('←',page-1);
  bar.lastChild.setAttribute('aria-label','Предыдущая страница');
  let previous=0;
  for(const n of new Set([1,page-1,page,page+1,count])){
    if(n<1||n>count)continue;
    if(n>previous+1)bar.append('…');
    add(n,n,n===page);
    previous=n;
  }
  add('→',page+1);
  bar.lastChild.setAttribute('aria-label','Следующая страница');
}
function render(){
  const q=$('find').value.trim().toLowerCase();
  const frag=document.createDocumentFragment();
  const filtered=q?entries.filter(({id})=>id.includes(q)||
    (names.get(id)?.personaname||'Игрок '+id).toLowerCase().includes(q)):entries;
  pagination(filtered.length);
  for(const {id,rank,mmr,wins,losses} of filtered.slice((page-1)*pageSize,page*pageSize)){
    const who=names.get(id),nick=who?.personaname||'Игрок '+id;
    const row=document.createElement('tr');
    row.dataset.rank=rank;
    const badge=document.createElement('b');
    badge.textContent=rank;
    row.insertCell().append(badge);
    const link=document.createElement('a');
    link.href='profile.html?player='+id;
    if(/^https:\/\/avatars\.steamstatic\.com\//.test(who?.avatarmedium)){
      const img=new Image();
      img.src=who.avatarmedium;img.alt='';img.loading='lazy';
      img.onerror=()=>img.remove();
      link.append(img);
    }
    const label=document.createElement('span'),score=document.createElement('small');
    score.textContent=wins+' В · '+losses+' П';
    label.append(nick,score);link.append(label);
    row.insertCell().append(link);
    const rate=(wins*100/(wins+losses)).toLocaleString('ru',{maximumFractionDigits:1});
    for(const value of [wins,losses,rate+'%',mmr])row.insertCell().textContent=value;
    frag.append(row);
  }
  $('empty').hidden=!!frag.childElementCount;
  $('empty').textContent=entries.length?'Игрок не найден.':'Пока нет завершённых рейтинговых дуэлей.';
  $('rows').replaceChildren(frag);
}
$('find').oninput=()=>{page=1;render()};
async function refresh(){
  if(busy)return;
  busy=true;
  try{
    db||=(await read('patches/realtime.json')).realtimeUrl;
    if(!db)throw Error();
    const snapshot=await read(db+'/live/ladder.json');
    if(snapshot?.version!==1)throw Error();
    entries=Object.entries(snapshot.players||{}).map(([key,row])=>({...row,id:key.slice(1)}))
      .filter(p=>/^\d+$/.test(p.id)&&p.wins+p.losses>0)
      .sort((a,b)=>b.mmr-a.mmr||Number(a.id)-Number(b.id));
    entries.forEach((p,i)=>p.rank=i&&entries[i-1].mmr===p.mmr?entries[i-1].rank:i+1);
    $('count').textContent='Игроков · '+entries.length;
    $('games').textContent='Дуэлей · '+entries.reduce((n,p)=>n+p.wins,0);
    $('status').textContent='Обновлено в '+new Date().toLocaleTimeString('ru');
    $('retry').hidden=true;
    render();
    const ids=entries.map(p=>p.id).filter(id=>!names.has(id));
    for(let i=0;i<ids.length;i+=50){
      try{
        const list=await read('https://api.deadlock-api.com/v1/players/steam?account_ids='+ids.slice(i,i+50).join(','));
        for(const user of list)names.set(String(user.account_id),user);
        render();
      }catch{break}
    }
  }catch{
    $('status').textContent='Не удалось обновить рейтинг';
    $('retry').hidden=false;
    db=null;
  }finally{busy=false}
}
$('retry').onclick=refresh;
setInterval(()=>{if(!document.hidden)refresh()},30000);
refresh();
