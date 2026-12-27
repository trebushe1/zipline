import {landscape,puppet,roster,sprite} from './arena.js?v=9';
import {paintPose} from './duel-frames.js?v=2';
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
    const n=(state.rooms||0)+carry;
    const time=still?4:Math.min(12*(f-carry),carry?9:12);
    if(n!==previous||this.seed!==state.seed){this.seed=state.seed;previous=n;this.mob=monster(n,state.seed)}
    const mob=this.mob,{boss,gold}=mob;
    const clock=still?0:12*(f-carry);
    const path=Math.min(time,4)+Math.max(0,time-11);
    const distance=n*300+60*path;
    street(n,distance);
    const phase=distance*Math.PI/30;
    const moving=still?0:Math.min(1,Math.max(0,4-time,time-11)*3);
    const strikes=boss?5:3,beat=Math.max(0,(time-4)/7*strikes);
    const step=beat%1,attack=beat>0&&beat<strikes;
    const pulse=attack?Math.max(0,1-Math.abs(step-.52)*4):0;
    const hits=Math.min(strikes,Math.floor(beat+.48));
    const x=136+Math.round(54*pulse);
    const mx=Math.round(235+60*(4-path)+pulse*6);
    box(x-21,123,42,3,'#09091699');
    ctx.save();ctx.translate(x,122-Math.round(Math.abs(Math.sin(phase))*3*moving));ctx.scale(.72,.72);
    if(actor.sheet&&moving&&hero.name!=='Baba')walk(phase,moving);
    else if(actor.sheet)paintPose(ctx,actor.sheet,attack?4+Math.min(3,Math.floor(step*4)):Math.floor(clock*6)%4);
    else puppet(ctx,actor,clock*1000,pulse,0,false,false);
    ctx.restore();
    if(hits<strikes){
      const y=drawMob(box,mob,mx,clock,pulse>.85);
      box(mx-24,y-10,48,6,'#110e18');box(mx-23,y-9,Math.ceil(46*(1-hits/strikes)),4,gold?'#ffcb49':'#ff7167');
    }else{
      const k=(time-4-7*(1-.48/strikes))/(1+7*.48/strikes);
      ctx.globalAlpha=Math.min(1,(1-k)*4);
      for(let j=0;j<7;j++)box(235-99*k+Math.sin(j*7)*17,89-45*Math.sin(k*Math.PI)+j*3,3,4,'#ffe78e');
      ctx.fillStyle='#ffeca9';ctx.font='bold 14px monospace';ctx.fillText(boss?'Этаж пройден':gold?'Трофей':'Победа',190,57-20*k);
      ctx.globalAlpha=1;
    }
    if(pulse>.7)for(let j=0;j<9;j++)box(mx-20+Math.cos(j*2.4)*16,91+Math.sin(j*2.4)*14,4,3,'#fffada');
    return (gold?'Золотой · ':'')+mob.name+' №'+(n+1);
  }};
}
