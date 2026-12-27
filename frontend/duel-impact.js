const clips={shared:["light-impact"],unicorn:['celestepunch1','celestepunch2','celestepunch3']};
const banks=new Map();
const voiceVolume=0.30,impactVolume=0.055;
let context,voice,impact;

function unlock(){
  if(!window.AudioContext)return;
  try{
    if(!context){
      context=new AudioContext();
      voice=context.createGain();
      voice.gain.value=voiceVolume;
      voice.connect(context.destination);
      impact=context.createGain();
      impact.gain.value=impactVolume;
      impact.connect(context.destination);
    }
    if(context.state!=='running')context.resume().catch(()=>{});
  }catch{}
}
for(const event of ['pointerdown','keydown','click']){
  window.addEventListener(event,unlock,{passive:true});
}

export function prepareImpacts(actors){
  for(const key of ['shared',...actors.map(actor=>actor?.key)]){
    if(!clips[key]||banks.has(key))continue;
    unlock();
    if(!context)continue;
    const bank=[];
    banks.set(key,bank);
    for(const name of clips[key]){
      fetch(new URL('./sounds/'+name+'.mp3',import.meta.url))
        .then(res=>res.arrayBuffer())
        .then(data=>context.decodeAudioData(data))
        .then(buffer=>bank.push(buffer))
        .catch(()=>banks.delete(key));
    }
  }
}

function play(key,output){
  const bank=banks.get(key);
  if(!bank?.length||context?.state!=='running'||document.hidden)return;
  const hit=context.createBufferSource();
  hit.buffer=bank[Math.floor(Math.random()*bank.length)];
  hit.connect(output);
  hit.start();
}

export function playImpact(attacker){
  play('shared',impact);
  play(attacker?.key,voice);
}
