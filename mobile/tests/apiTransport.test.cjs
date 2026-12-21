const test=require('node:test');
const assert=require('node:assert/strict');
const {createApiTransport,ApiError}=require('../apiTransport.ts');
const response=(status,body)=>({status,ok:status>=200&&status<300,text:async()=>body});
function run(fetcher,options={}){
  const traces=[];
  const request=createApiTransport('https://raise.example.test',{fetcher,delay:async()=>{},trace:t=>traces.push(t),...options});
  return {request,traces};
}
test('GET retries a transient network failure at most once and strips sensitive fields from traces',async()=>{
  let calls=0;
  const {request,traces}=run(async()=>{calls++;if(calls===1)throw Error('Network request failed; secret');return response(200,'{"success":true,"user":{"balance":7600}}');});
  const result=await request('/api/me?secret=hidden','GET',undefined,'TOKEN');
  assert.equal(result.user.balance,7600);assert.equal(calls,2);assert.equal(traces[0].kind,'network');assert.equal(traces[0].path,'/api/me');
  assert.ok(!JSON.stringify(traces).includes('secret'));assert.ok(!JSON.stringify(traces).includes('TOKEN'));
});
test('POST is never retried, network failure warns that the outcome is uncertain',async()=>{
  let calls=0;
  const {request,traces}=run(async()=>{calls++;throw Error('Network request failed');});
  await assert.rejects(request('/api/game/action','POST',{amount:100},'token'),e=>e instanceof ApiError&&e.status===0&&e.uncertain&&e.kind==='network'&&e.message.includes('Результат операции неизвестен'));
  assert.equal(calls,1);assert.equal(traces.length,1);
});
test('GET retries only 502/503/504 and transport; a 401 is not retried',async()=>{
  let calls=0;
  const a=run(async()=>{calls++;return calls===1?response(503,'Service not available'):response(200,'{"success":true}');});
  assert.equal((await a.request('/api/me')).success,true);assert.equal(calls,2);assert.equal(a.traces[0].status,503);
  calls=0;const b=run(async()=>{calls++;return response(401,'{"success":false,"error":"Сессия истекла"}');});
  await assert.rejects(b.request('/api/me'),e=>e.status===401&&!e.uncertain);assert.equal(calls,1);
});
test('malformed success response has separate classification; POST is uncertain',async()=>{
  const {request,traces}=run(async()=>response(200,'<html>unknown</html>'));
  await assert.rejects(request('/api/game/action','POST',{}),e=>e.kind==='invalid_response'&&e.uncertain);
  assert.equal(traces.length,1);
});
test('timeout is classified even when HTTP response headers were received',async()=>{
  const {request,traces}=run(async(_url,{signal})=>({
    status:200,ok:true,text:()=>new Promise((_resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}))
  }),{timeoutMs:10});
  await assert.rejects(request('/api/game/action','POST',{}),e=>e.kind==='timeout'&&e.uncertain);
  assert.equal(traces.length,1);
});
test('GET retry is bounded; invalid config does not send anything',async()=>{
  let calls=0;const {request}=run(async()=>{calls++;throw Error('offline');});
  await assert.rejects(request('/api/me'),e=>e.kind==='network'&&!e.uncertain);assert.equal(calls,2);
  const invalid=createApiTransport('http://localhost',{fetcher:async()=>{throw Error('do not call');}});
  await assert.rejects(invalid('/api/me'),e=>e.kind==='configuration');
});
