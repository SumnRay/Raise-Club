const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const {retryDelay,terminalClose,isRoomSnapshot,PING_MS,SILENCE_MS,CONNECT_MS}=require('../livePolicy.ts');
test('retry waits with bounded jitter, not a continuous poll',()=>{
  assert.equal(retryDelay(0),1000);
  assert.equal(retryDelay(3),8000);
  assert.equal(retryDelay(99),60000);
  assert.ok(retryDelay(4,0)<retryDelay(4,1));
  assert.ok(CONNECT_MS>0&&PING_MS>CONNECT_MS&&SILENCE_MS>PING_MS);
});
test('auth revocation and connection replacement are terminal',()=>{
  assert.equal(terminalClose(4001),'expired');assert.equal(terminalClose(4000),'replaced');
  assert.equal(terminalClose(4003),'idle');assert.equal(terminalClose(1006),null);
});
test('only authenticated room-shaped snapshots are applied',()=>{
  const room={id:'a',members:[]};
  assert.ok(isRoomSnapshot({type:'snapshot',room,game:null},'a'));
  assert.ok(isRoomSnapshot({type:'snapshot',room,game:{id:'g',version:2,players:[],board:[]}},'a'));
  assert.ok(isRoomSnapshot({type:'snapshot',room:null,game:null},'a'));
  assert.equal(isRoomSnapshot({type:'snapshot',room,game:null},'b'),false);
  assert.equal(isRoomSnapshot({type:'snapshot',room,game:{id:'g',version:'2'}},'a'),false);
  assert.equal(isRoomSnapshot({type:'snapshot',room:null,game:{}},'a'),false);
  assert.equal(isRoomSnapshot({type:'ping'},'a'),false);
});
test('all seven optimized avatar assets have static references and valid JPEG signatures',()=>{
  const root=path.resolve(__dirname,'..'),source=fs.readFileSync(path.join(root,'Avatars.tsx'),'utf8');
  for(let n=1;n<=7;n++){
    const name='avatar_0'+n+'.jpg';
    assert.ok(source.includes("./assets/avatars/"+name));
    const bytes=fs.readFileSync(path.join(root,'assets/avatars',name));
    assert.equal(bytes.readUInt16BE(0),0xffd8);assert.ok(bytes.length<40000);
  }
});
