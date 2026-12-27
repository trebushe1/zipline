import {landscape,puppet,roster,sprite} from './arena.js?v=10';
import {paintPose} from './duel-frames.js?v=3';
import {monster,drawMob} from './patrol-mobs.js?v=2';
export async function scene(canvas,id,chosen){
  const list=await roster;
  const hero=list.find(h=>h.id===chosen)||list[id%list.length];
  if(!hero)throw Error();
  const actor=await sprite(hero),ctx=canvas.getContext('2d');
  ctx.imageSmoothingEnabled=false;
  const maps=[0,1,2].map(landscape),reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const box=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),w,h)};
  function street(n,d){
    const map=Math.floor(n/10)%3;
    const bg=(index,alpha)=>{
      ctx.globalAlpha=alpha;
      const offset=Math.floor(d*.38)%384;
      for(const x of [-offset,384-offset])ctx.drawImage(maps[index],x,-49);
    };
    if(n&&n%10===0&&d-n*300<150){
      bg((map+2)%3,1);bg(map,(d-n*300)/150);
    }else bg(map,1);
    ctx.globalAlpha=1;
    box(0,0,384,145,'#08051430');
    box(0,104,384,40,'#111a24');
    for(let i=0;i<4;i++){
      const width=32+i*8,h=6+i*2,y=105+5*i+i*i;
      const shift=Math.round(d*width/48)+19*i;
      for(let x=-(shift%width);x<384;x+=width){
        const light=((x+shift)/width+3*i)%5===0;
        box(x,y,width-1,h-1,light?'#42505a':'#303c45');
        box(x+1,y,width-3,1,i?'#586263':'#89927f');
        box(x+6,y+3,7,1,'#202e39');
        if(light&&i===3)box(x+1,y+2,width-5,3,'#c79855');
      }
    }
  }
  // Alternate foot lift and stride on the supplied standing sprites.
  function walk(phase,amount){
    const sheet=actor.sheet,w=sheet.width/4,h=sheet.height/4;
    const index=Math.floor(phase/Math.PI*2)%4;
    const upper=86;
    ctx.drawImage(sheet,index*w,0,w,h*upper/128,-64,-117,128,upper);
    for(const side of [-1,1]){
      const left=side<0?-64:0;
      const stride=Math.round(10*Math.sin(phase)*side*amount);
      const lift=Math.round(6*Math.max(0,Math.cos(phase)*side)*amount);
      for(let j=0;j<42;j+=2){
        const k=Math.min(1,j/30);
        ctx.drawImage(sheet,(index+.5+left/128)*w,(upper+j)*h/128,w/2,2*h/128,
          left+Math.round(stride*k),upper+j-117-Math.round(lift*k),64,2);
      }
    }
  }
  let previous;
  return {name:hero.name,draw(state,f){
    const still=reduce.matches;
    const carry=still?0:Math.min(1,Math.floor(f));
    const remaining=state.farm||0;
    const training=carry?(remaining>1||state.fight?.won===false):remaining>0;
    const n=Math.max(0,(state.rooms||0)+(carry&&!remaining&&!training?1:0)-(training?1:0));
    const time=still?4:Math.min(12*(f-carry),carry?4:12);
    if(n!==previous||this.seed!==state.seed||training!==this.training){
      this.seed=state.seed;previous=n;this.training=training;
      this.mob=training?monster(n%6,0):monster(n,state.seed);
    }
    const mob=this.mob,{boss,gold}=mob;
    const clock=still?0:12*(f-carry);
    const path=Math.min(time,4)+Math.max(0,time-11);
    const distance=n*300+60*path;
    street(n,distance);
    const phase=distance*Math.PI/30;
    const moving=still?0:Math.min(1,Math.max(0,4-time,time-11)*3);
    const fight=(!carry&&state.fight)||{turns:3,hp:100,attack:30,foe:90,damage:20,won:true};
    const strikes=fight.turns,total=2*strikes-(fight.won?1:0);
    const beat=Math.max(0,(time-4)/6.7*total),counter=Math.floor(beat)%2===1;
    const step=beat%1,attack=beat>0&&beat<total;
    const pulse=attack&&!counter?Math.max(0,1-Math.abs(step-.52)*4):0;
    const recoil=attack&&counter?Math.max(0,1-Math.abs(step-.52)*3):0;
    const blows=Math.min(total,Math.floor(beat+.48));
    const hits=Math.ceil(blows/2);
    const old=state.fight;
    const maximum=carry?(old?.maximum||100):(fight.maximum||fight.hp);
    const hp=carry?(old?.won&&(state.farm||state.next!=='boss')?old.health?.at(-1)??old.hp:maximum):
      fight.health?.[blows]??Math.max(0,fight.hp-Math.floor(blows/2)*fight.damage);
    const heal=!carry&&blows>0?hp-(fight.health?.[blows-1]??hp):0;
    this.hp=hp;this.maximum=maximum;
    const foeHP=Math.max(0,fight.foe-hits*fight.attack);
    const fallen=hp===0;
    const end=4+6.7*(1-.48/total);
    const x=136+Math.round(54*pulse-6*recoil);
    const mx=Math.round(235+60*(4-path)+pulse*6-recoil*68);
    box(x-21,123,42,3,'#09091699');
    box(x-28,19,56,7,'#10131c');box(x-27,20,Math.ceil(54*hp/maximum),5,'#7ae2c1');
    ctx.fillStyle='#fffae5';ctx.font='bold 11px monospace';ctx.fillText(hp+' HP',x-20,15);
    if(heal>0&&beat-blows<.4){
      ctx.fillStyle='#92ffbc';ctx.fillText('+'+heal,x+32,20);
    }
    ctx.save();ctx.translate(x,122-Math.round(Math.abs(Math.sin(phase))*3*moving));ctx.scale(.72,.72);
    if(actor.sheet&&fallen)paintPose(ctx,actor.sheet,12+Math.min(3,Math.floor((time-end)*4)));
    else if(actor.sheet&&counter&&attack)paintPose(ctx,actor.sheet,8+Math.min(3,Math.floor(step*4)));
    else if(actor.sheet&&moving&&hero.name!=='Baba')walk(phase,moving);
    else if(actor.sheet)paintPose(ctx,actor.sheet,attack?4+Math.min(3,Math.floor(step*4)):Math.floor(clock*6)%4);
    else puppet(ctx,actor,clock*1000,pulse,recoil,fallen,false);
    ctx.restore();
    if(foeHP>0){
      const y=drawMob(box,mob,mx,clock,pulse>.85);
      box(mx-24,y-10,48,6,'#110e18');box(mx-23,y-9,Math.ceil(46*foeHP/fight.foe),4,gold?'#ffcb49':'#ff7167');
    }else{
      const k=(time-end)/(12-end);
      ctx.globalAlpha=Math.min(1,(1-k)*4);
      for(let j=0;j<7;j++)box(235-99*k+Math.sin(j*7)*17,89-45*Math.sin(k*Math.PI)+j*3,3,4,'#ffe78e');
      ctx.fillStyle='#ffeca9';ctx.font='bold 14px monospace';ctx.fillText(boss?'Этаж пройден':gold?'Трофей':'Победа',190,57-20*k);
      ctx.globalAlpha=1;
    }
    if(fallen){
      box(65,36,255,24,'#17101df0');
      ctx.fillStyle='#ffbba4';ctx.font='bold 13px monospace';
      ctx.fillText('Поражение · возврат за добычей',78,52);
    }
    if(pulse>.7)for(let j=0;j<9;j++)box(mx-20+Math.cos(j*2.4)*16,91+Math.sin(j*2.4)*14,4,3,'#fffada');
    return (training?'Тренировка · ':'')+(gold?'Золотой · ':'')+mob.name+' №'+(n+1);
  }};
}
