import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, strength, matchup} from '../frontend/power.js';
const page=readFileSync(new URL('../frontend/profile.html',import.meta.url),'utf8');
const shop=JSON.parse(page.split('const catalog=')[1].split(';')[0]).map(([key,name,slot,tier])=>describe({key,name,slot,tier}));
assert.equal(shop.length,157);
assert(shop.every(i=>i.roles.length&&i.power>0));
for(let t=0;t<4;t++){
  const full=shop.filter(i=>i.tier===t).slice(0,12);
  assert.equal(matchup(full,[]).percent,99);
  assert.equal(matchup([],full).percent,1);
  assert.equal(matchup(full,full).percent,50);
}
const item=name=>shop.find(i=>i.name===name);
assert.equal(strength([item('Rapid Rounds'),item('Extended Magazine')]).total,71.8);
assert(strength([item('Bullet Lifesteal')],[item('Healbane')]).penalty>0);
let seed=79;
function sample(n){
  const set=new Set();
  while(set.size<n)set.add(shop[((seed=Math.imul(seed,1664525)+1013904223>>>0)%shop.length)]);
  return [...set];
}
for(let i=0;i<30000;i++){
  const a=sample(i%12+1),b=sample(Math.floor(i/12)%13);
  const p=matchup(a,b).percent;
  assert(p>=1&&p<=99);
  assert(Math.abs(p+matchup(b,a).percent-100)<1e-8);
  assert(p>=matchup(a.slice(1),b).percent-1e-8);
}
