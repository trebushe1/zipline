const clips={unicorn:['celestepunch1','celestepunch2','celestepunch3']};
const banks=new Map();
const impactVolume=0.30;
let context,output;

function unlock(){
  if(!window.AudioContext)return;
  try{
    if(!context){
      context=new AudioContext();
      output=context.createGain();
      output.gain.value=impactVolume;
      output.connect(context.destination);
    }
    if(context.state!=='running')context.resume().catch(()=>{});
  }catch{}
}
for(const event of ['pointerdown','keydown','click']){
  window.addEventListener(event,unlock,{passive:true});
}

export function prepareImpacts(actors){
  for(const actor of actors){
    const key=actor?.key;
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

export function playImpact(attacker){
  const bank=banks.get(attacker?.key);
  if(!bank?.length||context?.state!=='running'||document.hidden)return;
  const hit=context.createBufferSource();
  hit.buffer=bank[Math.floor(Math.random()*bank.length)];
  hit.connect(output);
  hit.start();
}
