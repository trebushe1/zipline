import {playImpact,prepareImpacts} from './duel-impact.js?v=3';
import {pose,withSheet,paintPose} from './duel-frames.js?v=2';
// Low-resolution stage. Logical pixels are kept sharp at any viewport width.
export const places=['Университет','Мастерская','Квартал Ли'];
const W=384,H=204,ground=171,ink='#120f1c';
const round=Math.round;
function tools(c){
  function rect(x,y,w,h,color){c.fillStyle=color;c.fillRect(round(x),round(y),round(w),round(h))}
  function line(x,y,u,v,size,color){
    const steps=Math.max(1,Math.ceil(Math.max(Math.abs(u-x),Math.abs(v-y))));
    for(let i=0;i<=steps;i++)rect(x+(u-x)*i/steps-(size>>1),y+(v-y)*i/steps-(size>>1),size,size,color);
  }
  function oval(x,y,w,h,color){
    for(let i=-h;i<=h;i++){
      const r=round(w*Math.sqrt(1-i*i/(h*h)));
      rect(x-r,y+i,2*r+1,1,color);
    }
  }
  function glow(x,y,r,color){
    const g=c.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,color);g.addColorStop(1,color.slice(0,7)+'00');
    rect(x-r,y-r,2*r,2*r,g);
  }
  return {rect,line,oval,glow};
}
export function landscape(k){
  const bg=document.createElement('canvas');bg.width=W;bg.height=H;
  const c=bg.getContext('2d'),{rect:r,line:l,oval:o,glow:g}=tools(c);
  let seed=147;
  const rand=n=>((seed=Math.imul(seed,1664525)+1013904223>>>0)/4294967296*n)|0;
  const grad=c.createLinearGradient(0,0,0,150);
  const [sky,haze,paving,shine]=[
    ['#354561','#9c9888','#233c39','#79e0ad'],
    ['#a76637','#ffda86','#492a27','#ff9c4a'],
    ['#204474','#eb8870','#352339','#ff5257']
  ][k];
  grad.addColorStop(0,sky);grad.addColorStop(1,haze);r(0,0,W,H,grad);
  function windows(x,y,n,m,lit){
    for(let a=0;a<n;a++)for(let b=0;b<m;b++){
      const u=x+a*14,v=y+b*19;
      r(u-1,v-1,9,14,'#140f21');r(u,v,7,10,rand(3)?lit:'#283042');
      r(u+3,v,1,12,ink);r(u,v+4,7,1,ink);r(u-2,v+12,11,2,'#674349');
    }
  }
  for(let i=0;i<32;i++){
    const x=i*13,y=27+rand(75);
    r(x,y,20,135,'#39334977');r(x+4,y-6,9,7,'#39334977');
    for(let j=0;j<20;j++)r(x+rand(6)*3,y+rand(14)*4,1,2,'#ffdea350');
  }
  if(k===0){
    r(0,108,W,50,'#193b39');r(141,85,102,39,'#284841');
    r(157,50,70,62,'#28493f');r(184,21,16,24,'#1c3735');r(188,24,7,15,'#cbf3c1');
    o(192,53,36,19,'#1d3637');r(151,52,82,5,'#507863');r(152,56,80,3,'#abd4a5');
    for(let j=0;j<6;j++){r(159+j*12,60,6,20,'#9ccfa2');r(159+j*12,60,2,20,'#dbedbe')}
    r(150,81,84,3,'#618e74');o(192,83,13,13,'#17292e');o(192,83,10,10,'#caeaca');
    for(let n=0;n<12;n++)r(192+Math.sin(n*Math.PI/6)*9,83+Math.cos(n*Math.PI/6)*9,1,2,ink);
    l(192,83,187,78,2,ink);l(192,83,195,77,1,ink);
    r(145,99,94,5,'#659579');for(let x=149;x<241;x+=12)r(x,105,4,22,'#76a284');
    r(0,122,W,28,'#153532');o(192,146,26,17,'#0c232a');
    for(const dir of [1,-1]){
      c.save();if(dir<0){c.translate(W,0);c.scale(-1,1)}
      r(0,18,96,132,'#253632');windows(5,45,6,5,'#ac9061');
      for(const x of [115,71,32]){
        l(x,148,x-8,82,11,'#172928');l(x-7,90,x+20,57,6,'#293829');
        for(let i=0;i<110;i++){
          const dx=rand(75)-38,dy=rand(59)-29;
          o(x+dx,58+dy-(126-x)*.63,9+rand(16),9+rand(12),['#102928','#0d3829','#144731','#1e5434','#25653c'][rand(5)]);
        }
        for(let i=0;i<170;i++)r(x+rand(90)-45,rand(80)-(110-x)*.5,rand(5)+1,2,'#66935745');
      }
      r(0,133,132,22,'#19382e');
      for(let i=0;i<240;i++)o(rand(134),132+rand(12),3,2,rand(2)?'#2a633c':'#388655');
      r(9,8,27,126,'#122c2a');r(12,9,1,117,'#677754');r(32,9,1,117,'#677754');
      c.save();c.translate(26,116);c.rotate(-Math.PI/2);c.font='bold 11px serif';c.fillStyle='#8caa89';c.fillText(dir>0?'SCIENTIA':'OCCULTUS',0,0);c.restore();
      for(const x of [56,126]){
        const y=x===56?72:102;
        l(x,y,x,148,3,'#142124');r(x-5,y-9,11,14,'#173029');r(x-3,y-8,7,11,'#ecffd7');r(x-7,y-11,15,3,'#17251e');
        g(x,y,48,'#58ff8f88');g(x,y,17,'#acff93a0');
      }
      c.restore();
    }
    for(let i=0;i<150;i++)r(72+i,2*i-i*i*.008,2,2,'#9cdcffbb');
  }else if(k===1){
    r(0,0,W,160,'#352025');r(102,0,173,104,'#efa65a');g(180,30,90,'#fff6bbff');
    for(let i=100;i<280;i+=23)r(i,0,3,118,'#88502f');
    for(let y=0;y<110;y+=27)r(102,y,175,3,'#865136');
    l(95,0,180,90,4,'#71402a');l(247,0,183,94,4,'#71402a');
    r(0,81,W,80,'#3f2021');r(125,87,135,58,'#160f1c');
    for(let x=0;x<W;x+=43){r(x,84,9,60,'#502922');l(x,110,x+23,85,5,'#733731')}
    for(const [x,w] of [[0,96],[272,116]]){
      for(let i=0;i<w;i+=8)r(x+i,0,8,133,rand(2)?'#591e22':'#752724');
      for(let i=0;i<42;i++)r(x+i*2,0,3,87-i,'#431621');
    }
    for(const y of [63,78]){r(0,y,W,12,'#20131c');r(0,y+1,W,7,'#7c3d2c');r(0,y+1,W,2,'#be6940');
      for(let x=6;x<384;x+=42)r(x,y-2,6,15,'#482222')}
    for(const x of [280,340]){
      r(x,0,31,104,'#281820');r(x+5,0,9,109,'#532c22');
      for(let i=0;i<100;i+=31)r(x-3,i,37,5,'#211821');
      o(x+16,77,14,14,'#81452e');o(x+16,77,9,9,'#301826');o(x+16,77,6,6,'#ffc252');g(x+15,77,25,'#ff6a2366');
    }
    r(6,38,86,26,ink);r(8,40,82,22,'#a35125');c.font='bold 12px serif';c.fillStyle='#ffe68d';c.fillText('CURIOSITY',12,55);
    for(const x of [28,42,71,99,247,261,356]){
      r(x,117,6,24,'#edb766');o(x+2,114,2,4,'#ffec96');g(x+2,114,25,'#ff87259a');
    }
    for(const [x,end,col] of [[100,152,'#c7ff63'],[315,184,'#6cdeff'],[383,226,'#ffea5d']])l(x,0,end,110,1,col);
    g(170,21,95,'#ffd58366');
  }else{
    for(let j=0;j<3;j++)for(const side of [0,1]){
      const x=side?214+j*57:91-j*57,y=24-j*13;
      r(x,y,84,160,['#66303b','#4a232b','#271c28'][j]);windows(x+6,y+9,5,6,'#d39263');
      for(let i=0;i<3;i++){r(x-3,y+i*44,90,5,'#211824');r(x,y+i*44,84,1,'#975044')}
      for(let i=0;i<9;i++)r(x+9*i,109,9,14,i%2?'#70202a':'#ab3436');
    }
    for(let i=0;i<W;i++)r(i,15+35*Math.sin(i/114),1,2,ink);
    for(let x=9;x<W;x+=46){
      const y=19+35*Math.sin(x/114);r(x,y-5,1,14,ink);
      o(x,y+9,5,7,'#e53e34');r(x-2,y+5,2,9,'#ffad52');g(x,y+8,15,'#ff452c80');
    }
    r(272,14,25,100,'#1b2627');r(274,16,21,95,'#532634');
    for(let i=0;i<4;i++){const y=23+i*22;r(277,y,16,2,'#afffa6');r(281,y-3,2,18,'#afffa6');r(289,y-3,2,18,'#afffa6');r(277,y+7,15,2,'#afffa6')}
    g(285,55,48,'#51fb9755');
    o(184,49,32,32,'#fe5946');o(184,49,29,29,'#3d1423');g(184,50,61,'#ff242650');
    c.font='bold 17px serif';c.fillStyle='#ff9975';c.fillText("LEE’S",159,55);
    for(const x of [48,318]){r(x,0,19,88,'#b82e31');for(let y=7;y<86;y+=17)r(x+3,y,13,11,'#ffa04f')}
    for(let i=0;i<20;i++){const x=rand(360);r(x,133,25,20,'#321f2a');r(x,133,25,2,'#945041')}
  }
  r(0,150,W,54,paving);
  for(let j=0;j<6;j++){
    const y=150+j*8;r(0,y,W,1,'#090d1977');
    for(let x=j%2*22;x<W;x+=44){r(x,y,1,8,'#130e1855');r(x+2,y+1,39,1,'#ffcc9720')}
  }
  for(let i=0;i<150;i++)r(rand(W),152+rand(48),rand(16),1,shine+'33');
  for(const x of [22,180,321])g(x,150,55,shine+'33');
  r(0,192,W,12,'#100e19');r(0,190,W,2,'#12111a');
  for(let x=0;x<W;x+=34)r(x,193,33,3,paving);
  for(const x of [0,W])g(x,100,95,'#0b0c1bb5');
  return bg;
}

// Palette, trim, silhouette, body proportions for the local roster.
const suits={
 atlas:'30466c cce7dc heavy',fencer:'893041 f8dec4 coat',baba:'6e2b51 ce4242 robe',
 bebop:'bd5c2c 83d3dc bot',punkgoat:'372836 d8ba74 heavy',nano:'352859 a2a4d8 coat',
 unicorn:'8557b9 f9a9d2 robe',deadpack:'cc8f29 ffde77 heavy',drifter:'8d2023 e05a44 coat',
 dynamo:'475992 ffb850 bot',necro:'303c36 9fdcaf robe',orion:'8f5e38 c9e0ca coat',
 haze:'49375c ffa84b slim',astro:'ab6328 ffc360 coat',inferno:'a23628 fbaa49 coat',
 tengu:'79432b bd9b51 wings',kelvin:'336583 e2ffd9 heavy',ghost:'24423c bce0b1 robe',
 lash:'3e5b7a e1b579 heavy',forge:'345785 ff9b4e heavy',vampirebat:'392444 e85e75 wings',
 mirage:'3a2855 e6bd78 coat',krill:'663e31 c29e67 heavy',nurse:'637878 eeead3 coat',
 bookworm:'ad5e34 ead697 robe',chrono:'8a3545 f0dfcc coat',synth:'52523e ffd16a coat',
 ratking:'624736 d5b16b robe',familiar:'4258a9 91d3f0 robe',gigawatt:'185254 ffe865 bot',
 shiv:'883722 f0ece0 coat',werewolf:'914526 dcb994 tail',magician:'493376 b29dff coat',
 chessmaster:'235059 d6aa76 coat',doorman:'923139 e1b25f coat',priest:'353445 ba6649 heavy',
 frank:'37373b 98e667 heavy',hornet:'463e83 a3b1ff robe',artist:'284b87 f28165 slim',
 viscous:'239637 90ef55 slime',viper:'497229 ff9d32 tail',warden:'314b72 e8b75b heavy',
 wraith:'823b76 f5ddda coat',yamato:'57374e f49056 robe'
};
export const roster=fetch('heroes/index.json').then(r=>r.json()).then(data=>data.heroes.filter(h=>h.icon)).catch(()=>[]);
export const imagePath=h=>'heroes/icons/'+encodeURIComponent(h.icon);
const styles={
 atlas:'577795 192537 horns specs',fencer:'ac6145 512a29 horns curl',baba:'d68f76 e2cabc scarf specs',
 bebop:'b35e2d 3e3435 lens',punkgoat:'433344 181622 horns ridge',nano:'95698d 2e223a ears bob',
 unicorn:'c5acf9 9680ea horn long',deadpack:'a76643 442634 goggles',drifter:'99443c 282031 cap beard',
 dynamo:'292033 241e31 orb',necro:'d4dbca f1eee5 buns bob',orion:'a76744 f4dcc0 band long',
 haze:'25192f 151125 flame',astro:'edb184 854532 hat braid',inferno:'4b3031 f48b33 hat flame',
 tengu:'837278 362939 ears goggles',kelvin:'e3a077 c05b37 beard wave',ghost:'91b097 d0dfc9 wave bun',
 lash:'db8f60 432433 pomp moustache',forge:'f0b592 a93030 band bun',vampirebat:'caa1a4 251d38 bob bangs',
 mirage:'ab6545 202039 turban beard',krill:'ad8469 49352e snout',nurse:'eabbaa 773f35 cap bob',
 bookworm:'f3b77b cb572c curl specs',chrono:'181421 100e1a mask',synth:'edc59d 382a22 cap bangs',
 ratking:'ac7561 704636 ears snout',familiar:'191a31 404e9a ears hood',gigawatt:'262036 161626 halo',
 shiv:'c06845 28202b pomp sideburn',werewolf:'f2b297 f5d6b3 ears long',magician:'af9acd 29243e top beard',
 chessmaster:'865042 d8d6cb curl beard',doorman:'d48a63 39232b cap',priest:'ba775e 211e32 beard wave',
 frank:'a5aa7c 24202c long scar',hornet:'97a9f8 8b86df long bangs',artist:'fec4ae 202045 beret bob',
 viscous:'43be4a 145f39 blob',viper:'afba4c 907b27 snout crest',warden:'a9704f 332336 cap moustache',
 wraith:'90506b 382339 hat bob',yamato:'ce93ac 3c2b56 crest long'
};
export function sprite(h){
  if(!h)return null;
  const [fabric,edge,kind]=suits[h.key].split(' ');
  const [skin,hair,...features]=styles[h.key].split(' ');
  return withSheet({cloth:'#'+fabric,trim:'#'+edge,kind,key:h.key,skin:'#'+skin,hair:'#'+hair,features});
}

// All coordinates share the body's native pixel grid. Hair sits on both sides of the collar.
function face(c,s,back){
  const {rect:r,line:l,oval:o}=tools(c);
  const {skin,hair,features,cloth,trim,key}=s;
  const has=x=>features.includes(x),shadow='#32152b59',shine='#fff9c866';
  const rim=(x,y,a,b,color)=>{o(x,y,a+1,b+1,ink);o(x,y,a,b,color)};
  const silver=key==='werewolf';
  if(back){
    if(has('long')||has('bob')||has('braid')){
      const n=has('bob')?7:15;
      rim(-4,-7,7,9,hair);
      for(const d of [-1,1]){
        const x=d<0?-8:7;
        for(let j=0;j<n;j++){
          const a=x+round(1.6*Math.sin(j*.55))+d*round(j/5);
          r(a-4,-9+j,8,2,ink);r(a-3,-9+j,6,2,hair);r(a-2,-9+j,3,1,shadow);r(a+2,-9+j,1,1,shine);
        }
      }
    }
    if(has('bun')||has('buns'))rim(-7,-16,5,5,hair);
    if(has('buns'))rim(6,-16,4,4,hair);
    return;
  }
  if(['lens','orb','mask','halo','blob','hood'].some(has)){
    if(has('halo')){rim(0,-11,14,2,trim);r(-12,-11,25,1,ink)}
    rim(0,-10,9,10,has('blob')?skin:cloth);rim(2,-10,7,8,skin);
    if(has('hood')){l(-9,-16,-12,-23,3,cloth);l(6,-16,9,-23,3,cloth)}
    if(has('mask')){l(0,-16,4,-12,2,'#ee5587');l(4,-11,0,-6,2,'#ee5587')}
    else if(has('lens')){rim(5,-10,5,5,'#468692');o(6,-11,2,2,'#d4fffc')}
    else for(const x of [0,6])o(x,-10,1,2,has('blob')?ink:'#fffcd2');
    l(-6,-15,-3,-18,1,shine);return;
  }
  const broad=['atlas','lash','frank','krill','kelvin'].includes(key);
  const width=broad?9:7;
  rim(0,-11,width+1,9,hair);
  rim(2,-9,width,8,skin);o(3,-4,width-2,4,skin);
  r(-width+1,-13,5,10,shadow);r(0,-3,6,2,shadow);
  o(-5,-7,2,2,skin);r(-6,-8,2,2,shadow);
  for(const x of [0,6]){
    r(x-1,-10,3,3,'#fff2dc');r(x,-10,2,3,ink);
    r(x-2,-11,4,1,ink);r(x-2,-13,4,1,hair);
    r(x-1,-7,2,1,shadow);
    if(has('specs')||has('goggles')){
      rim(x,-9,3,2,has('specs')?'#8f8795':'#e45727');r(x-2,-10,2,1,'#fff6dc');
    }
  }
  r(4,-7,1,2,shine);r(2,-4,4,1,'#823e43');
  if(has('beard')||has('moustache')){
    if(has('beard')){o(2,-2,6,4,hair);l(-5,-7,-3,-1,3,hair);r(0,0,4,1,shine)}
    l(3,-5,-2,-3,2,hair);l(4,-5,9,-4,2,hair);
  }
  if(has('snout')){rim(8,-5,5,3,skin);o(11,-6,2,1,ink)}
  if(has('scar'))l(0,-13,-2,-5,1,'#873935');
  if(has('sideburn'))l(-6,-13,-3,-3,3,hair);
  if(has('pomp')||has('wave')||has('curl')||silver){
    for(let i=0;i<4;i++){const y=(has('pomp')?-21:-18)+(i%2);o(-6+i*4,y,4,has('pomp')?6:3,hair);r(-8+i*4,y-2,4,1,shine)}
  }
  if(has('flame')||has('crest')||has('ridge')){
    for(let j=0;j<4;j++)l(-6+j*3,-16,-10+j*4,-22-j%2*4,3,hair);
  }
  if(has('horn'))l(2,-16,5,-27,2,'#efd2ff');
  if(has('ears')||has('horns')){
    for(const d of [-1,1]){
      const x=d*8;
      l(x,-14,x+d*3,-21,3,ink);l(x,-15,x+d*2,-19,1,has('horns')?trim:'#c28c86');
    }
  }
  if(has('long')||has('bob')||has('bangs')){
    l(-7,-15,-7,-5,4,hair);l(-6,-6,-9,-1,3,hair);
    l(-8,-14,-8,-7,1,shine);
    l(0,-18,-5,-12,3,hair);l(2,-18,8,-14,3,hair);
    if(silver){
      for(const d of [-1,1])for(let i=0;i<3;i++){
        const x=d*(8+i);
        l(x,-8+i*4,x+d*3,-4+i*4,3,hair);
        l(x+d*3,-4+i*4,x+d,-1+i*4,2,hair);
        r(x,-6+i*4,2,1,shine);
      }
    }
  }
  if(has('band')||has('scarf')||has('turban')){o(0,-16,9,has('turban')?4:2,cloth);r(-8,-16,16,1,trim)}
  if(['cap','hat','top','beret'].some(has)){
    const col=key==='artist'?'#d82d3d':key==='nurse'?trim:cloth;
    rim(-1,-18,9,4,col);if(has('top'))r(-9,-27,17,11,hair);
    r(-9,-17,17,2,trim);r(-10,-15,22,2,ink);
    if(has('hat')||has('top'))l(-14,-16,14,-14,2,col);
    if(has('beret'))o(-7,-20,6,3,col);
  }
}
export function puppet(c,s,t,strike,hurt,fallen,victory){
  const {cloth,trim,kind,key}=s||{cloth:'#527580',trim:'#f9ba6c',kind:'coat'};
  const {rect:r,line:l,oval:o}=tools(c);
  const is=(...keys)=>keys.includes(key);
  const bot=kind==='bot',big=bot||kind==='heavy',silver=key==='werewolf';
  const small=is('familiar','tengu','baba'),robe=kind==='robe',coat=kind==='coat';
  const wide=is('atlas','krill','bebop','frank'),w=wide?17:big?13:small?10:8;
  const bob=round(Math.sin(t/205)),bend=round(hurt*6+Math.max(0,-strike)*5);
  const dark='#2a2736',leather='#543837',light='#fff4c34d',shade='#100c2480';
  const pants=bot||is('viscous','doorman','nurse')?cloth:'#343549';
  const skin=is('lash','punkgoat','shiv','werewolf','artist','astro')?'#e4a181':trim;
  const stance=wide?18:small?8:is('haze','nano','werewolf','fencer','viper','lash')?15:10;
  if(fallen){c.translate(-6,-4);c.rotate(-Math.PI/2);c.scale(.7,.7)}
  if(small)c.scale(.86,.78);
  // Tapered shapes with a one-pixel contour and a reflected edge.
  function part(x,y,u,v,a,b,color){
    for(let i=0;i<4;i++){
      const n=Math.max(Math.abs(u-x),Math.abs(v-y),1);
      for(let j=0;j<=n;j++){
        const f=j/n,d=round(a+(b-a)*f),px=round(x+(u-x)*f),py=round(y+(v-y)*f);
        if(i<2)o(px,py,d+1-i,d+1-i,i?color:ink);
        else if(i===2)r(px-d,py,Math.ceil(d*.65),1,shade);
        else r(px+d-1,py,1,1,light);
      }
    }
  }
  function panel(top,bottom,left,right,endL,endR,color){
    for(let y=top;y<=bottom;y++){
      const k=(y-top)/(bottom-top),a=round(left+(endL-left)*k),b=round(right+(endR-right)*k);
      r(a-1,y,b-a+3,1,ink);r(a,y,b-a+1,1,color);
      r(a,y,Math.ceil((b-a)*.32),1,shade);r(b-1,y,1,1,light);
    }
  }
  if(kind==='tail'){
    part(-5,-38,-23,-24+bob,4,7,cloth);
    part(-23,-24+bob,-33,-10+bob*2,7,1,trim);
    if(silver)for(let j=0;j<4;j++)l(-21-j*2,-25+j,-22-j*3,-15+j*2,2,'#fce0c1');
  }
  if(kind==='wings'){
    panel(-67+bob,-37,-36,-35,-26,-6,cloth);
    panel(-37,-24,-26,-8,-30,-29,cloth);
    l(-34,-63,-23,-43,2,trim);l(-23,-43,-8,-36,2,trim);
  }
  if(coat||robe){
    const len=robe?-7:is('inferno','drifter','ghost','magician')?-12:-22;
    panel(-48,len,-9,7,-22+bob,7,cloth);l(-21+bob,len,5,len,1,trim);
  }
  if(is('yamato','priest','warden','orion','synth')){l(-10,-34,-22,-76,4,ink);l(-10,-34,-22,-76,2,trim);l(-24,-66,-15,-69,2,leather)}
  if(is('forge','kelvin','deadpack','bookworm','chessmaster')){
    panel(-61,-38,-w-7,-7,-w-6,-6,leather);r(-w-6,-56,6,12,trim);r(-w-5,-54,4,8,cloth);
  }
  for(const sign of [1,-1]){
    const x=sign*stance+round(strike*5),knee=round(x*.74)+4+round(strike*4),k=-23+bend;
    const d=wide?7:big?5:4;
    part(sign*5,-39+bend,knee,k,d+1,d,pants);
    part(knee,k,x,-7,d,d-1,pants);
    if(silver||key==='shiv')l(knee-3,k,knee+2,k-1,2,skin);
    const boot=bot?cloth:is('werewolf','astro','orion','viper')?leather:dark;
    part(x,-13,x,-4,d,d-1,boot);l(x-d,-13,x+d,-14,2,bot?trim:silver?'#b7987d':cloth);
    o(x+2,-3,d+3,3,ink);o(x+2,-4,d+2,2,boot);r(x+3,-5,3,1,light);
    if(bot||big){o(knee,k,d,4,ink);o(knee,k-1,d-1,3,cloth);r(knee-2,k-3,4,1,trim)}
  }
  c.save();c.translate(round(strike*6-hurt*5),bob+bend);
  if(robe||is('nurse','vampirebat','nano','yamato')){
    const hem=robe?-15:-29;
    panel(-45,hem,-8,7,-16,11,cloth);l(-15,hem,11,hem,1,trim);
    l(-4,-41,-9,hem-2,2,shade);l(5,-40,8,hem-2,1,light);
  }
  if(s){c.save();c.translate(2,-63);face(c,s,true);c.restore()}
  const muscle=is('lash','punkgoat','shiv','frank'),arm=bot?6:big?5:3;
  const sleeve=muscle?skin:cloth;
  function hand(x,y){
    o(x,y,arm+1,arm+1,ink);o(x,y,arm,arm,bot?trim:leather);
    r(x-arm+1,y-arm+1,arm+1,2,bot?light:skin);r(x+1,y,arm,2,shade);
  }
  const guard=robe||silver||is('fencer','artist','nano','hornet');
  const gx=guard?11:w+10,gy=guard?-44:-61+bob;
  part(w-2,-59,w+7,-47,arm+1,arm,sleeve);
  part(w+7,-47,gx,gy,arm,arm-1,sleeve);hand(gx,gy);
  panel(-64,-56,-w+3,w-3,-w,w,cloth);
  panel(-55,-42,-w,w,-w+3,w-2,cloth);
  panel(-64,-45,-4,6,0,4,silver?dark:trim);
  if(!silver)panel(-64,-51,-2,5,1,3,ink);
  if(big){l(-w+1,-59,w-4,-44,3,leather);r(-3,-54,6,5,trim);r(-2,-53,4,3,dark)}
  if(is('atlas','doorman','warden','magician','chessmaster'))for(let j=0;j<3;j++)r(6,-55+j*4,2,2,trim);
  if(is('inferno','drifter','shiv','hornet','fencer')){
    l(-4,-63,-21,-58+bob,4,trim);l(-21,-58+bob,-34,-61+bob*2,2,trim);
  }
  r(-w+1,-44,2*w-1,4,ink);r(1,-44,5,4,trim);r(2,-43,3,2,leather);
  if(silver||is('viper','haze')){l(-8,-42,-9,-33,1,'#9bacc9');l(-9,-33,-3,-41,1,'#ccd5eb')}
  if(s){
    c.save();c.translate(2,-63);r(-3,-3,8,5,s.skin);face(c,s,false);c.restore();
  }
  const low=guard||is('drifter','wraith','astro','priest','orion');
  const fx=victory?-16:round((low?-10:5)*(1-strike)+strike*39);
  const fy=victory?-82:round((low?-36:-54)*(1-strike)-strike*55);
  const ex=victory?-21:round((-w-5)*(1-strike)+strike*15),ey=victory?-69:round(-46-strike*11);
  part(-w+1,-59,ex,ey,arm+1,arm,sleeve);
  part(ex,ey,fx,fy,arm+1,arm-1,bot?trim:sleeve);
  if(big){o(-w,-58,arm+2,6,ink);o(-w,-59,arm+1,5,cloth);r(-w-4,-62,8,2,trim)}
  hand(fx,fy);
  c.restore();
}
export function perform(canvas,battle,actors,labels,update,finish){
  prepareImpacts(actors);
  const c=canvas.getContext('2d'),k=battle.arena??0,bg=landscape(k);
  c.imageSmoothingEnabled=false;
  const {rect:r,line:l,oval:o,glow:g}=tools(c);
  const hp=[100,100],start=performance.now();
  let stop=false,landed=0;
  const period=910,first=1100;
  const colors=['#8afdea','#ffb860'];
  const final=()=>{
    stop=true;
    hp.fill(100);
    for(const [target,damage] of battle.hits)hp[target]-=damage;
    render(first+period*battle.hits.length+500,true);
    finish();
  };
  function render(t,end){
    c.drawImage(bg,0,0);
    for(let i=0;i<34;i++){
      const x=(i*127+Math.sin(t/930+i)*6+10)%W,y=(i*71+H-(t/55)%H)%H;
      r(x,y,1,1,['#aeffab','#ffbd5b','#ffdba6'][k]);
      if(i%4===0)g(x,y,5,colors[i%2]+'55');
    }
    const index=Math.max(0,Math.floor((t-first+405)/period));
    const delta=t-first-index*period;
    const [target,damage]=battle.hits[index]||[-1,0];
    const hit=delta>=0&&delta<420&&target>=0&&!end;
    const phase=delta<0?Math.max(0,1+delta/270):Math.max(0,1-delta/380);
    const dash=phase*phase*(3-2*phase);
    for(const i of [target===0?0:1,target===0?1:0]){
      const dir=i? -1:1,attacking=target===1-i&&!end;
      const recoil=hit&&target===i?Math.sin(delta/420*Math.PI):0;
      const dead=hp[i]===0;
      const x=round(192-dir*72+dir*((attacking?dash*89:0)-recoil*12-(dead?12:0)));
      const leap=attacking?round(Math.sin(dash*Math.PI)*9):0;
      const punch=attacking?(delta< -180&&delta> -385?-.35:Math.max(0,1-Math.abs(delta)/180)):0;
      o(x,ground+2,24,4,'#0c0a18a6');r(x-13,ground+4,26,1,colors[i]);
      c.save();c.translate(x,ground-leap);c.scale(dir,1);
      if(hit&&target===i&&delta<75)c.filter='brightness(2)';
      const sheet=actors[i]?.sheet;
      if(sheet)paintPose(c,sheet,pose(t+i*510,delta,attacking,hit&&target===i,dead,end));
      else puppet(c,actors[i],t+i*510,punch,recoil,dead,end&&!dead);
      c.restore();
      const tag=labels[i];
      tag.style.left=(x-dir*dash*18)/W*100+'%';
      tag.style.top=(dead&&(end||delta>=390)?117:(sheet?52:73)-leap-(attacking?dash*19:0))/H*100+'%';
      tag.style.setProperty('--life',hp[i]+'%');
      tag.querySelector('b').textContent=hp[i]+' HP';
    }
    if(hit){
      const x=192+(target?1:-1)*56,y=ground-52;
      if(delta<220)g(x,y,30,'#ffec8899');
      for(let j=0;j<13;j++){
        const a=j*2.4,len=3+delta*(.05+j*.006);
        l(x+Math.cos(a)*len,y+Math.sin(a)*len,x+Math.cos(a)*(len+7),y+Math.sin(a)*(len+7),delta<200?2:1,j%2?'#ffcd57':'#fff9de');
      }
      c.font='bold 14px monospace';c.textAlign='center';
      const tx=target?306:78,ty=round(109-delta*.08);
      c.fillStyle=ink;c.fillText('-'+damage,tx+1,ty+1);c.fillStyle='#ffed9e';c.fillText('-'+damage,tx,ty);
    }
  }
  function frame(now){
    if(stop||!canvas.isConnected||!canvas.closest('dialog')?.open)return;
    const t=now-start;
    while(landed<battle.hits.length&&t>=first+landed*period){
      const [target,damage]=battle.hits[landed++];
      hp[target]-=damage;update(landed,damage);
      if(t-first-(landed-1)*period<160)playImpact(actors[1-target]);
    }
    if(t>=first+period*(battle.hits.length-1)+510){final();return}
    render(t,false);requestAnimationFrame(frame);
  }
  if(matchMedia('(prefers-reduced-motion: reduce)').matches)final();
  else requestAnimationFrame(frame);
  return final;
}
