const test = require('node:test');
const assert = require('node:assert/strict');
const { cardInfo, cardHeight, pipScale } = require('../cardLayout.ts');

for (const suit of 'shcd') {
  test('all ranks of '+suit+' are supported and numeric pips counted correctly',()=>{
    for (const rank of '23456789TJQKA') {
      const c=cardInfo(rank+suit);
      assert.equal(c.suit,suit);
      assert.equal(c.rank,rank);
      assert.equal(c.label,rank==='T'?'10':rank);
      if ('JQKA'.includes(rank)) {
        assert.equal(c.illustrated,true);
        assert.equal(c.pips.length,0);
      } else {
        assert.equal(c.illustrated,false);
        assert.equal(c.pips.length,rank==='T'?10:Number(rank));
        assert.equal(new Set(c.pips.map(p=>p.x+':'+p.y)).size,c.pips.length);
        for (const p of c.pips) {
          assert.ok(p.x>0.2 && p.x<0.8 && p.y>0.2 && p.y<0.8);
          assert.equal(p.inverted,p.y>0.5);
        }
      }
    }
  });
}
test('invalid codes use empty slot',()=>{
  for(const s of ['','10h','Xh','Asx','AS','2z','J']) assert.equal(cardInfo(s),null);
});
test('board and hand cards keep the same compact proportions',()=>{
  for(const w of [28,32,38,42,48]) assert.equal(cardHeight(w),Math.round(w*1.53));
});

test('numeric faces use spacious classical rows, not a squeezed central band',()=>{
  const card=(r)=>cardInfo(r+'s').pips;
  for(const rank of '23456789T'){
    const pips=card(rank);
    assert.ok(Math.min(...pips.map(p=>p.y))<=0.21);
    assert.ok(Math.max(...pips.map(p=>p.y))>=0.79);
    if('456789T'.includes(rank)){
      assert.equal(Math.min(...pips.map(p=>p.x)),0.30);
      assert.equal(Math.max(...pips.map(p=>p.x)),0.70);
    }
    assert.ok(pipScale(pips.length)>=0.23);
  }
  assert.equal(card('9').filter(p=>p.x===0.5).length,1);
  assert.equal(card('T').filter(p=>p.x===0.5).length,2);
});
