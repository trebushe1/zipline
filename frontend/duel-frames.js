// Each row contains four poses. The impact pose spans the server hit timestamp.
export function pose(time,delta,attacking,hit,dead,end){
  if(dead)return end?15:12+Math.min(3,Math.floor(delta/130));
  if(hit)return 8+Math.floor(delta/105);
  if(attacking&&delta>=-350&&delta<350){
    return delta < -205 ? 4 : delta < -55 ? 5 : delta < 100 ? 6 : 7;
  }
  return Math.floor(time/175)%4;
}

export const fighters={
  "Abrams": "atlas",
  "Apollo": "fencer",
  "Baba": "baba",
  "Bebop": "bebop",
  "Billy": "punkgoat",
  "Calico": "nano",
  "Celeste": "unicorn",
  "Deadman Danny": "deadpack",
  "Drifter": "drifter",
  "Dynamo": "dynamo",
  "Graves": "necro",
  "Grey Talon": "orion",
  "Haze": "haze",
  "Holliday": "astro",
  "Infernus": "inferno",
  "Ivy": "tengu",
  "Kelvin": "kelvin"
};
const files=Object.fromEntries(Object.entries(fighters).map(([name,key])=>
  [key,name.toLowerCase().replaceAll(' ','-')]));
const sheets=new Map();
export async function withSheet(actor){
  const name=files[actor.key];
  if(!name)return actor;
  if(!sheets.has(name)){
    const sheet=new Image();
    sheet.src=new URL('./fighters/'+name+'.png',import.meta.url);
    sheets.set(name,sheet.decode().then(()=>{
      if(sheet.naturalWidth%4||sheet.naturalHeight%4)throw Error('Invalid sheet');
      return sheet;
    }).catch(()=>{sheets.delete(name);return null}));
  }
  return {...actor,sheet:await sheets.get(name)};
}

export function paintPose(c,sheet,index){
  const w=sheet.naturalWidth/4,h=sheet.naturalHeight/4;
  c.drawImage(sheet,index%4*w,Math.floor(index/4)*h,w,h,-64,-117,128,128);
}
