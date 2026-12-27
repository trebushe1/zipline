import {landscape,puppet,roster,sprite} from './arena.js?v=9';
import {paintPose} from './duel-frames.js?v=2';

const masks=[
 ['..1........1..','..12......21..','..1231111321..','...13333331...','..1322222231..','.132111111231.','.121551155121.','.121441144121.','..1231111321..','..1123443211..','.121123321121.','131.123321.131','1...121121...1','...11....11...'],
 ['......11......','.....1331.....','..1113443111..','.133331133331.','13322111122331','.122144441221.','..1215555121..','...11444411...','..1321111231..','.122334433221.','11311233211311','..1..1221..1..','.....1111.....'],
 ['1.....55.....1','12...5445...21','133..2112..331','.133333333331.','..1222222221..','..1155115511..','.122441144221.','13221133112231','12113344331121','12123455432121','11.12344321.11','11.12233221.11','...13211231...','..1221..1221..','..1111..1111..']
];
export async function scene(canvas,id,chosen){
  const list=await roster;
  const hero=list.find(h=>h.id===chosen)||list[id%list.length];
  if(!hero)throw Error();
  const actor=await sprite(hero),ctx=canvas.getContext('2d');
  ctx.imageSmoothingEnabled=false;
  const maps=[0,1,2].map(landscape),reduce=matchMedia('(prefers-reduced-motion: reduce)');
  const box=(x,y,w,h,color)=>{ctx.fillStyle=color;ctx.fillRect(Math.round(x),Math.round(y),w,h)};
  return {name:hero.name,draw(state,f){
    const boss=state.next==='boss',gold=state.next==='gold',n=state.kills||0;
    const bg=maps[Math.floor(n/20)%3],time=reduce.matches?0:f*12;
    const offset=Math.floor(Math.min(time,4)*38);
    for(const x of [-offset,384-offset])ctx.drawImage(bg,x,-49);
    box(0,0,384,145,'#08051430');
    const foe=boss?2:n%2;
    const strikes=boss?5:3,beat=Math.max(0,(time-4)/7*strikes);
    const step=beat%1,attack=beat>0&&beat<strikes;
    const pulse=attack?Math.max(0,1-Math.abs(step-.52)*4):0;
    const hits=Math.min(strikes,Math.floor(beat+.48));
    const x=reduce.matches?110:65+Math.min(1,time/4)*75+Math.round(54*pulse);
    const mx=reduce.matches?264:Math.round(399-156*Math.min(1,time/4)+pulse*6);
    box(x-21,123,42,3,'#09091699');
    ctx.save();ctx.translate(x,122-(time<4?Math.round(Math.abs(Math.sin(time*9))*4):0));ctx.scale(.72,.72);
    if(actor.sheet)paintPose(ctx,actor.sheet,attack?4+Math.min(3,Math.floor(step*4)):Math.floor(time*6)%4);
    else puppet(ctx,actor,time*1000,pulse,0,false,false);
    ctx.restore();
    const scale=boss?5:3,mask=masks[foe],y=116-mask.length*scale+Math.round(Math.sin(time*5)*3);
    const palette=gold?['','#291730','#945123','#fac53e','#fffa87','#fff']:boss?
      ['','#1d1023','#642236','#bf4952','#ffb754','#fffbd0']:['','#121026','#453666','#9871b5','#55ebbd','#effff8'];
    if(hits<strikes){
      box(mx-20,123,40,3,'#09091699');
      mask.forEach((row,j)=>[...row].forEach((v,i)=>{
        if(v!=='.')box(mx+(i-7)*scale,y+j*scale,scale,scale,pulse>.85?'#ffedcc':palette[v]);
      }));
      box(mx-24,y-10,48,6,'#110e18');box(mx-23,y-9,Math.ceil(46*(1-hits/strikes)),4,gold?'#ffcb49':'#ff7167');
    }else{
      const k=(time-4-7*(1-.48/strikes))/(1+7*.48/strikes);
      for(let j=0;j<7;j++)box(mx-115*k+Math.sin(j*7)*17,89-45*Math.sin(k*Math.PI)+j*3,3,4,'#ffe78e');
      ctx.fillStyle='#ffeca9';ctx.font='bold 14px monospace';ctx.fillText('+'+(gold?6:boss?4:1),mx-9,57);
    }
    if(pulse>.7)for(let j=0;j<9;j++)box(mx-20+Math.cos(j*2.4)*16,91+Math.sin(j*2.4)*14,4,3,'#fffada');
  }};
}
