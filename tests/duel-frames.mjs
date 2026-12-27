import assert from 'node:assert/strict';
import {pose,paintPose} from '../frontend/duel-frames.js';
for(let i=0;i<4;i++){
  assert.equal(pose(i*175,-600,false,false,false,false),i);
  assert.equal(pose(0,[-300,-150,0,180][i],true,false,false,false),4+i);
  assert.equal(pose(0,i*105,false,true,false,false),8+i);
  assert.equal(pose(0,i*130,false,true,true,false),12+i);
}
assert.equal(pose(0,-500,false,false,true,true),15);
for(let n=0;n<16;n++){
  paintPose({drawImage(_,x,y,w,h){assert.deepEqual([x,y,w,h],[n%4*128,Math.floor(n/4)*128,128,128])}},
    {naturalWidth:512,naturalHeight:512},n);
}
