const test = require('node:test');
const assert = require('node:assert/strict');
const {dealPlan, DEAL_SPACING_MS, DEAL_DURATION_MS} = require('../dealPlan.ts');
const snap=(key,cards)=>({handKey:key,cards});
const delays=plan=>plan.map(p=>p.delay);
const preflop=snap('g:1',[]);
const flop=snap('g:1',['2h','6d','As']);
const turn=snap('g:1',[...flop.cards,'9c']);
const river=snap('g:1',[...turn.cards,'Qs']);

test('preflop has five vacant slots; flop deals three cards from left to right',()=>{
  assert.equal(dealPlan(null,preflop,5).filter(p=>p.card===null).length,5);
  assert.deepEqual(delays(dealPlan(preflop,flop,5)),[0,DEAL_SPACING_MS,2*DEAL_SPACING_MS,null,null]);
});
test('turn deals only fourth card, river only fifth',()=>{
  assert.deepEqual(delays(dealPlan(flop,turn,5)),[null,null,null,0,null]);
  assert.deepEqual(delays(dealPlan(turn,river,5)),[null,null,null,null,0]);
});
test('same snapshot and timer refresh do not redeal or change keys',()=>{
  assert.deepEqual(delays(dealPlan(flop,snap('g:1',[...flop.cards]),5)),[null,null,null,null,null]);
  const prev=dealPlan(preflop,flop,5),next=dealPlan(flop,turn,5);
  assert.deepEqual(prev.slice(0,3).map(p=>p.key),next.slice(0,3).map(p=>p.key));
});
test('all-in runout deals five server-supplied cards sequentially',()=>{
  assert.deepEqual(delays(dealPlan(preflop,river,5)),[0,140,280,420,560]);
  assert.ok(DEAL_SPACING_MS*4+DEAL_DURATION_MS<=1000);
  assert.deepEqual(dealPlan(preflop,river,5).map(p=>p.card),river.cards);
});
test('different hand resets slots and deals even repeated card ranks',()=>{
  assert.ok(dealPlan(river,snap('g:2',[]),5).every(p=>p.card===null));
  const next=dealPlan(river,snap('g:2',flop.cards),5);
  assert.deepEqual(delays(next),[0,140,280,null,null]);
  assert.notEqual(next[0].key,dealPlan(preflop,flop,5)[0].key);
});
test('private cards deal two cards at a new hand, not on ordinary action',()=>{
  const empty=snap(null,[]), hole=snap('g:1',['Ah','Jd']);
  assert.deepEqual(delays(dealPlan(empty,hole,2)),[0,140]);
  assert.deepEqual(delays(dealPlan(hole,hole,2)),[null,null]);
  assert.deepEqual(delays(dealPlan(hole,snap('g:2',hole.cards),2)),[0,140]);
});
test('mount into existing snapshot or correction does not replay known cards',()=>{
  assert.deepEqual(delays(dealPlan(null,river,5)),[null,null,null,null,null]);
  assert.deepEqual(delays(dealPlan(flop,snap('g:1',['2s','6d','As']),5)),[null,null,null,null,null]);
});
test('planner never mutates or invents server cards',()=>{
  const current=Object.freeze(snap('g:1',Object.freeze(['2h','5d'])));
  const prev=Object.freeze(snap('g:1',Object.freeze([])));
  assert.deepEqual(dealPlan(prev,current,5).map(p=>p.card),['2h','5d',null,null,null]);
  assert.deepEqual(current.cards,['2h','5d']);
});
