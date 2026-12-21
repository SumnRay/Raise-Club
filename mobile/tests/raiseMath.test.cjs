const test = require('node:test');
const assert = require('node:assert/strict');
const { raiseRange, clampRaise, potRaise, raiseAtFraction, raiseFraction, raiseMove }=require('../raiseMath.ts');
const normal={call:5,min:20,max:1900,canRaise:true};

test('range and slider endpoints respect server bounds',()=>{
  const r=raiseRange(normal);
  assert.deepEqual(r,{min:20,max:1900,short:false});
  assert.equal(raiseAtFraction(-0.2,r),20);
  assert.equal(raiseAtFraction(0,r),20);
  assert.equal(raiseAtFraction(1,r),1900);
  assert.equal(raiseAtFraction(2,r),1900);
  assert.equal(raiseAtFraction(0.5,r),960);
  assert.equal(raiseFraction(960,r),0.5);
});
test('raise amounts are absolute, integer, and at most whole stack',()=>{
  const r=raiseRange(normal);
  assert.equal(clampRaise(5,r),20);
  assert.equal(clampRaise(22.8,r),23);
  assert.equal(clampRaise(99999,r),1900);
  assert.deepEqual(raiseMove(100,normal),{move:'raise',amount:100});
  assert.deepEqual(raiseMove(1900,normal),{move:'allin'});
  for(const n of [19,1901,2.4,NaN]) assert.equal(raiseMove(n,normal),null);
});
test('half/pot presets account for outstanding call and contribution',()=>{
  assert.equal(potRaise(normal,5,45,0.5),35);
  assert.equal(potRaise(normal,5,45,1),60);
  assert.equal(potRaise(normal,5,1,0.5),20);
  assert.equal(potRaise(normal,5,9999,1),1900);
});
test('short all-in is only allowed as full stack',()=>{
  const l={call:10,min:100,max:55,canRaise:true};
  const r=raiseRange(l);
  assert.deepEqual(r,{min:55,max:55,short:true});
  assert.equal(raiseAtFraction(0.2,r),55);
  assert.equal(raiseFraction(55,r),1);
  assert.equal(raiseMove(54,l),null);
  assert.deepEqual(raiseMove(55,l),{move:'allin'});
});
test('equal min and max is a valid all-in',()=>{
  const l={call:10,min:20,max:20,canRaise:true};
  assert.deepEqual(raiseRange(l),{min:20,max:20,short:false});
  assert.deepEqual(raiseMove(20,l),{move:'allin'});
});
test('re-opening restrictions cannot be bypassed by all-in slider',()=>{
  const l={...normal,canRaise:false};
  assert.equal(raiseRange(l),null);
  assert.equal(raiseMove(l.max,l),null);
  assert.equal(potRaise(l,5,100,1),null);
});
test('choice of raise size is local; no input or requests in controls',()=>{
  const fs=require('node:fs');
  const source=fs.readFileSync(require('node:path').join(__dirname,'../BetControls.tsx'),'utf8');
  assert.doesNotMatch(source,/TextInput|keyboardType|fetch\(|api\(/);
});
