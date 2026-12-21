const test=require('node:test');
const assert=require('node:assert/strict');
const {TRAVEL,FLIP,FACE,ENTER_MS,SCREEN_MS,PRESS_IN_MS,PRESS_OUT_MS,PULSE_UP_MS,PULSE_DOWN_MS,shouldPulse}=require('../motionPolicy.ts');
function timeline(times,values){
  assert.equal(times[0],0);assert.equal(times.at(-1),1);assert.equal(times.length,values.length);
  for(let i=1;i<times.length;i++)assert.ok(times[i]>times[i-1]);
  assert.ok(values.every(x=>Number.isFinite(x)&&x>=0&&x<=1));
}
test('travel settles before flip and never overshoots',()=>{
  timeline(TRAVEL.times,TRAVEL.remaining);
  assert.equal(TRAVEL.remaining[0],1);assert.equal(TRAVEL.remaining.at(-1),0);
  for(let i=1;i<TRAVEL.remaining.length;i++)assert.ok(TRAVEL.remaining[i]<=TRAVEL.remaining[i-1]);
  assert.equal(TRAVEL.remaining[TRAVEL.times.indexOf(.62)],0);
  assert.equal(FLIP.scale[FLIP.times.indexOf(.62)],1);
});
test('face is revealed at the narrowest part of the flip',()=>{
  timeline(FLIP.times,FLIP.scale);timeline(FACE.times,FACE.visible);
  assert.equal(FLIP.times[FLIP.scale.indexOf(Math.min(...FLIP.scale))],.74);
  assert.deepEqual(FACE.visible,[0,0,1,1]);
  assert.equal(FACE.times[2],.74);assert.equal(FLIP.scale.at(-1),1);
});
test('motion stays short and respects semantic changes and accessibility',()=>{
  assert.ok(ENTER_MS<=300&&SCREEN_MS<=300&&PRESS_IN_MS<=100&&PRESS_OUT_MS<=200);
  assert.ok(PULSE_UP_MS+PULSE_DOWN_MS<=400);
  assert.equal(shouldPulse(20,40,true,false),true);
  assert.equal(shouldPulse(40,40,true,false),false);
  assert.equal(shouldPulse(20,40,true,true),false);
  assert.equal(shouldPulse(true,false,false,false),false);
  assert.equal(shouldPulse(false,true,true,false),true);
});
