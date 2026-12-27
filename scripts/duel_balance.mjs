// node scripts/duel_balance.mjs [trials per pair] [gear]
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const source=['passives','combat','power'].map(file=>
  readFileSync(new URL('../frontend/'+file+'.js',import.meta.url),'utf8').replaceAll('export ','')).join('\n');
const {profiles,rollDuel,boostRate,matchup,stack,describe}=runInNewContext(
  source+'\n;({profiles,rollDuel,boostRate,matchup,stack,describe})',{Object,Array,Math,String,Number});
let seed=173851;
function rng(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
const ids=Object.keys(profiles),N=Number(process.argv[2]||100000),rows=[];
const gear=process.argv[3]==='gear';
const percent=gear?matchup([stack(describe({key:'upgrade_long_range',tier:1}))],[]).percent:50;
const p=boostRate(percent);
for(let i=0;i<ids.length;i++)for(let j=gear?0:i+1;j<ids.length;j++){
  if(i===j)continue;
  const pair=[ids[i],ids[j]];
  let wins=0;
  for(let k=0;k<N;k++)if(rollDuel(p,rng,pair,false).winner===0)wins++;
  rows.push({pair,rate:100*wins/N});
}
rows.sort((a,b)=>a.rate-b.rate);
console.log({percent,count:rows.length*N,min:rows[0],max:rows.at(-1),average:rows.reduce((s,x)=>s+x.rate,0)/rows.length});
