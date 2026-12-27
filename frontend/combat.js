// Each swing rolls three independent boosts. Compute the probability of
// reaching 100 damage by turn n via the binomial distribution of boosts.
function finishBy(n,p){
  const trials=3*n, need=Math.ceil((100-10*n)/6);
  if(need<=0)return 1;
  if(need>trials)return 0;
  let sum=0,choose=1;
  for(let k=0;k<=trials;k++){
    if(k>=need)sum+=choose*p**k*(1-p)**(trials-k);
    choose*= (trials-k)/(k+1);
  }
  return sum;
}

export function winRate(p){
  let a=0,b=0,result=0;
  for(let n=4;n<=10;n++){
    const nextA=finishBy(n,p),nextB=finishBy(n,1-p);
    // Each round's initiative is fair, including simultaneous lethal turns.
    result+=(nextA-a)*(1-(b+nextB)/2);
    a=nextA;b=nextB;
  }
  return result;
}

// Keep the profile's matchup forecast accurate without sampling a winner.
export function boostRate(percent){
  let lo=0,hi=1;
  for(let i=0;i<20;i++){
    const mid=(lo+hi)/2;
    if(winRate(mid)<percent/100)lo=mid;else hi=mid;
  }
  return (lo+hi)/2;
}

export function simulate(percent,random,heroes){
  return rollDuel(boostRate(percent),random,heroes);
}

function rollDuel(p,random,heroes,record=true){
  const hp=[100,100],hits=[],events={};
  const effects=heroes?duelEffects(heroes,random):[null,null];
  let round=0;
  function initiative(i){
    const t=effects[i];
    return t?.speed && round>=t.from?t.speed/100:0;
  }
  while(true){
    round++;
    const first=random()<.5+initiative(0)-initiative(1)?0:1;
    for(const attacker of [first,1-first]){
      const target=1-attacker,rate=attacker===0?p:1-p;
      let damage=10;
      for(let j=0;j<3;j++)if(random()<rate)damage+=6;
      const atk=effects[attacker],def=effects[target];
      const bonus=atk&&atk.type!=='guard'?atk.values[round]:0;
      const block=def?.type==='guard'?def.values[round]:0;
      damage+=bonus-block;
      if(heroes&&record){
        const notes=[];
        if(bonus)notes.push(atk.name+' +'+bonus);
        if(block)notes.push(def.name+' −'+block);
        if(atk?.speed&&round===atk.from)notes.push(atk.name);
        if(!atk&&round===1)notes.push('Отменено · '+profiles[heroes[attacker]].name);
        if(notes.length)events['h'+(hits.length+1)]=notes.join(' · ');
      }
      const loss=Math.min(hp[target],damage);
      if(record)hits.push([target,loss]);
      hp[target]-=loss;
      if(!hp[target])return {hits,winner:attacker,events};
    }
  }
}
