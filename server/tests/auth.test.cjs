// Local integration tests against SQLite with a minimal D1-compatible adapter.
// Node 22.13+; run: node --test tests/auth.test.cjs
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { DatabaseSync } = require('node:sqlite');
const ts = require('typescript');
require.extensions['.ts'] = (module, filename) => {const src=fs.readFileSync(filename,'utf8');module._compile(ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,filename);};
const source = fs.readFileSync(path.join(__dirname, '../src/index.ts'), 'utf8');
const { outputText } = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } });
const mod = { exports: {} }; new Function('module', 'exports', 'require', outputText)(mod, mod.exports, require('node:module').createRequire(path.join(__dirname,'../src/index.ts')));
const worker = mod.exports.default;
function makeEnv() {
  const db = new DatabaseSync(':memory:');
  for (const file of ['0001_auth.sql','0002_rooms.sql','0003_holdem.sql','0004_portraits.sql']) db.exec(fs.readFileSync(path.join(__dirname, '../migrations',file), 'utf8'));
  function prepare(sql) {
    const statement = db.prepare(sql);
    function bind(...args) {
      return { async first() { return statement.get(...args) ?? null; }, async all() { return {success:true,results:statement.all(...args)}; }, async run() { statement.run(...args); return { success: true, results: [] }; }, execute() { return { success: true, results: statement.columns().length ? statement.all(...args) : (statement.run(...args), []) }; } };
    }
    return { bind };
  }
  return { db, env: { DB: { prepare, async batch(stmts) { db.exec('BEGIN'); try { const results = stmts.map(x => x.execute()); db.exec('COMMIT'); return results; } catch (e) { db.exec('ROLLBACK'); throw e; } } }, CLUB_INVITE: 'invite-for-test-only-1234', PASSWORD_PEPPER: 'pepper-for-test-only-1234567890123456789' } };
}
async function call(env, route, body, token, method = body === undefined ? 'GET' : 'POST') {
  const response = await worker.fetch(new Request('https://test.invalid' + route, { method, headers: { 'CF-Connecting-IP': '192.0.2.1', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...(token ? { Authorization: 'Bearer ' + token } : {}) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }), env);
  return { status: response.status, data: await response.json() };
}
const credentials = { username: 'raymond', password: 'a-test-password-2026' };
async function register(env) { return call(env, '/api/auth/register', { ...credentials, invite: env.CLUB_INVITE }); }
test('health and config keep previous endpoints', async () => {
  const {env} = makeEnv(); assert.equal((await call(env, '/api/health')).data.version, '0.6.2'); assert.equal((await call(env, '/api/config')).data.config.tableTotalChips, 3800);
});
test('invite required, registration grants 7600, duplicate rejected', async () => {
  const {env, db} = makeEnv(); assert.equal((await call(env, '/api/auth/register', { ...credentials, invite: 'wrong' })).status, 403);
  const r = await register(env); assert.equal(r.status, 201); assert.equal(r.data.user.balance, 7600);
  assert.equal((await register(env)).status, 409); const u = db.prepare('SELECT * FROM users').get(); assert.notEqual(u.password_hash, credentials.password); assert.equal(u.balance, 7600);
  assert.notEqual(db.prepare('SELECT token_hash FROM sessions').get().token_hash, r.data.token);
});
test('session restore does not grant chips; new login adds 7600; logout revokes', async () => {
  const {env} = makeEnv(); const r = await register(env); const token = r.data.token;
  assert.equal((await call(env, '/api/me', undefined, token)).data.user.balance, 7600);
  assert.equal((await call(env, '/api/me', undefined, token)).data.user.balance, 7600);
  assert.equal((await call(env, '/api/auth/login', {...credentials, password: 'wrong-password-123'})).status, 401);
  const l = await call(env, '/api/auth/login', credentials); assert.equal(l.data.user.balance, 15200);
  assert.equal((await call(env, '/api/auth/logout', undefined, l.data.token, 'POST')).status, 200);
  assert.equal((await call(env, '/api/me', undefined, l.data.token)).status, 401);
  assert.equal((await call(env, '/api/me', undefined, token)).data.user.balance, 15200);
});
test('expired token and missing token rejected', async () => {
  const {env, db} = makeEnv(); const r = await register(env); db.prepare('UPDATE sessions SET expires_at = 0').run();
  assert.equal((await call(env, '/api/me', undefined, r.data.token)).status, 401); assert.equal((await call(env, '/api/me')).status, 401);
});
test('rate limit and missing secrets fail closed', async () => {
  const {env} = makeEnv(); assert.equal((await call({...env, CLUB_INVITE: ''}, '/api/auth/login', credentials)).status, 503);
  for (let i=0;i<10;i++) assert.equal((await call(env, '/api/auth/login', credentials)).status, 401);
  assert.equal((await call(env, '/api/auth/login', credentials)).status, 429);
});
test('concurrent logins grant atomically', async () => {
  const {env, db} = makeEnv(); await register(env);
  const responses = await Promise.all([call(env, '/api/auth/login', credentials), call(env, '/api/auth/login', credentials)]);
  assert.ok(responses.every(r => r.status === 200)); assert.equal(db.prepare('SELECT balance FROM users').get().balance, 22800);
});
async function addPlayer(env, username) { const r=await call(env,'/api/auth/register',{username,password:credentials.password,invite:env.CLUB_INVITE}); assert.equal(r.status,201); return r.data.token; }
test('rooms require session, validate mode/capacity, and do not change balances',async()=>{
 const {env,db}=makeEnv(); const a=await addPlayer(env,'alice');
 assert.equal((await call(env,'/api/rooms?mode=holdem')).status,401);
 assert.equal((await call(env,'/api/rooms/create',{name:'Test',mode:'holdem',capacity:7},a)).status,400);
 const r=await call(env,'/api/rooms/create',{name:'Test',mode:'holdem',capacity:2},a); assert.equal(r.status,201); assert.equal(r.data.room.members.length,1);
 assert.equal((await call(env,'/api/rooms?mode=omaha',undefined,a)).data.rooms.length,0);
 assert.equal((await call(env,'/api/rooms?mode=holdem',undefined,a)).data.rooms.length,1);
 assert.equal(db.prepare('SELECT balance FROM users').get().balance,7600);
});
test('atomic capacity and one membership, retry, leave and empty room cleanup',async()=>{
 const {env,db}=makeEnv(); const [a,b,c]=await Promise.all(['alice','bob','charlie'].map(n=>addPlayer(env,n)));
 const r=await call(env,'/api/rooms/create',{name:'Test',mode:'omaha',capacity:2},a); const id=r.data.room.id;
 const joins=await Promise.all([b,c].map(t=>call(env,'/api/rooms/join',{room_id:id},t))); assert.deepEqual(joins.map(x=>x.status).sort(),[200,409]);
 const winner=joins[0].status===200?b:c;
 assert.equal((await call(env,'/api/rooms/join',{room_id:id},winner)).status,200);
 assert.equal((await call(env,'/api/rooms/create',{name:'Other',mode:'holdem',capacity:6},winner)).status,409);
 assert.equal((await call(env,'/api/room',undefined,a)).data.room.members.length,2);
 await call(env,'/api/rooms/leave',undefined,a,'POST'); await call(env,'/api/rooms/leave',undefined,winner,'POST');
 assert.equal(db.prepare('SELECT count(*) AS n FROM rooms').get().n,0); assert.equal((await call(env,'/api/room',undefined,a)).data.room,null);
});
test('avatar persists and is visible in room snapshot',async()=>{
 const {env}=makeEnv(); const a=await addPlayer(env,'alice');
 assert.equal((await call(env,'/api/profile/avatar',{avatar_id:7},a)).status,400);
 assert.equal((await call(env,'/api/profile/avatar',{avatar_id:6},a)).data.user.avatar_id,6);
 assert.equal((await call(env,'/api/me',undefined,a)).data.user.avatar_id,6);
 const r=await call(env,'/api/rooms/create',{name:'Test',mode:'holdem',capacity:6},a); assert.equal(r.data.room.members[0].avatar_id,6);
});
const poker=require('../src/poker.ts');
const total=g=>g.players.reduce((n,p)=>n+p.stack+p.committed,0);
const members=n=>Array.from({length:n},(_,i)=>({id:String(i),username:'p'+i,avatar_id:0}));
const current=g=>g.players[g.actor];
test('deck, combinations, wheel, full house and best five',()=>{
 const deck=poker.shuffled();assert.equal(deck.length,52);assert.equal(new Set(deck).size,52);
 assert.deepEqual(poker.score5(['As','2s','3s','4s','5s']),[8,5]);
 assert.deepEqual(poker.best(['As','Ah','Ad','Ks','Kh','Kd','2s']),[6,14,13]);
 assert.deepEqual(poker.best(['As','Ks','Qs','Js','Ts','2h','3h']),[8,14]);
 assert.deepEqual(poker.score5(['As','Ah','Kd','Qc','2s']),[1,14,13,12,2]);
});
test('heads-up positions, blind progression and full check/call sequence',()=>{
 const g=poker.createGame('x',members(2),0);assert.equal(g.dealer,0);assert.equal(g.actor,0);assert.equal(g.players[0].street,5);assert.equal(g.players[1].street,10);
 for(let hand=1;hand<=6;hand++){
  assert.equal(g.hand,hand);assert.equal(g.big,hand<=5?10:20);
  while(g.actor>=0){const p=current(g);const l=poker.legal(g,p.id);poker.act(g,p.id,l.call?'call':'check',null,0);assert.equal(total(g),3800);}
  assert.equal(g.board.length,5);assert.equal(g.phase,'between');if(hand<6)poker.nextHand(g,0);
 }
});
test('turn validation, minimum raise, privacy and timeout',()=>{
 const g=poker.createGame('x',members(3),100);const p=current(g);const other=g.players.find(x=>x!==p);
 assert.throws(()=>poker.act(g,other.id,'fold',null,100));assert.throws(()=>poker.act(g,p.id,'check',null,100));assert.throws(()=>poker.act(g,p.id,'raise',19,100));
 const view=poker.publicGame(g,p.id,1);assert.equal(view.players.find(x=>x.id===other.id).hole.length,0);assert.equal(view.players.find(x=>x.id===p.id).hole.length,2);assert.equal('deck' in view,false);
 assert.equal(poker.expire(g,100),false);assert.equal(poker.expire(g,90100),true);assert.equal(p.folded,true);assert.equal(total(g),3800);
});
test('all-in side pots and unmatched excess, deterministic showdown',()=>{
 const g=poker.createGame('x',members(3),0);g.phase='river';g.board=['2s','3h','7c','9d','Js'];g.bet=1000;g.minRaise=10;g.actor=0;
 const amounts=[100,500,1000], holes=[['As','Ah'],['Ks','Kh'],['Qs','Qh']];
 g.players.forEach((p,i)=>{p.hole=holes[i];p.committed=amounts[i];p.street=amounts[i];p.stack=i===0?0:i===1?0:2200;p.folded=false;p.actedAt=1000;p.checked=false;});
 // Last remaining able seat checks with already matched street; tiers: 300, 800, 500 uncalled.
 g.actor=2;poker.act(g,'2','check',null,1);assert.equal(g.phase,'between');assert.deepEqual(g.players.map(p=>p.stack),[300,800,2700]);assert.equal(total(g),3800);
});
test('short all-in does not reopen betting, cumulative full raise does',()=>{
 const g=poker.createGame('x',members(4),0);g.actor=0;g.bet=100;g.minRaise=50;
 const p=g.players[0];p.actedAt=70;p.checked=false;p.street=70;assert.equal(poker.legal(g,p.id).canRaise,false);g.bet=120;assert.equal(poker.legal(g,p.id).canRaise,true);
});
test('randomized legal play preserves all chips through hands',()=>{
 for(let round=0;round<100;round++){
 const g=poker.createGame('x',members(2+round%5),0);let steps=0;
 while(g.phase!=='ended'&&steps++<500){assert.equal(total(g),3800);if(g.phase==='between'){poker.nextHand(g,steps);continue;}const p=current(g),l=poker.legal(g,p.id);const r=Math.random();if(r<.13)poker.act(g,p.id,'fold',null,steps);else if(r<.28&&l.canRaise)poker.act(g,p.id,'allin',null,steps);else if(r<.42&&l.canRaise&&l.max>=l.min)poker.act(g,p.id,'raise',l.min,steps);else poker.act(g,p.id,l.call?'call':'check',null,steps);}
 assert.equal(total(g),3800);assert.ok(g.players.every(p=>p.stack>=0&&p.committed>=0));assert.ok(steps<=500);
 }
});
test('game API reserves once, hides opponent cards, rejects stale moves and cashes out once',async()=>{
 const {env,db}=makeEnv();const a=await addPlayer(env,'alice'),b=await addPlayer(env,'bob'),c=await addPlayer(env,'charlie');
 const r=await call(env,'/api/rooms/create',{name:'Test',mode:'holdem',capacity:3},a);const id=r.data.room.id;await call(env,'/api/rooms/join',{room_id:id},b);
 const starts=await Promise.all([a,b].map(t=>call(env,'/api/game/start',{room_id:id,game_id:null},t)));assert.deepEqual(starts.map(x=>x.status).sort(),[201,409]);
 const av=(await call(env,'/api/game',undefined,a)).data.game;const bv=(await call(env,'/api/game',undefined,b)).data.game;assert.equal(av.players.filter(p=>p.hole.length===2).length,1);assert.notDeepEqual(av.players.map(p=>p.hole),bv.players.map(p=>p.hole));
 assert.equal(db.prepare("SELECT sum(balance) n FROM users WHERE username IN ('alice','bob')").get().n,11400);
 assert.equal((await call(env,'/api/rooms/join',{room_id:id},c)).status,409);assert.equal((await call(env,'/api/rooms/leave',undefined,a,'POST')).status,409);
 assert.equal((await call(env,'/api/game',undefined,c)).status,409);
 const actorToken=av.actor===av.players.find(p=>p.username==='alice').id?a:b;
 const payload={room_id:id,game_id:av.id,version:av.version,action:'fold'};
 const moves=await Promise.all([call(env,'/api/game/action',payload,actorToken),call(env,'/api/game/action',payload,actorToken)]);assert.deepEqual(moves.map(x=>x.status).sort(),[200,409]);
 const game=moves.find(x=>x.status===200).data.game;assert.equal(game.phase,'between');
 const stop={room_id:id,game_id:game.id,version:game.version};const stopped=await Promise.all([call(env,'/api/game/stop',stop,a),call(env,'/api/game/stop',stop,b)]);assert.deepEqual(stopped.map(x=>x.status).sort(),[200,409]);
 assert.equal(db.prepare("SELECT sum(balance) n FROM users WHERE username IN ('alice','bob')").get().n,15200);
 assert.equal((await call(env,'/api/rooms/leave',undefined,a,'POST')).status,200);
});
test('insufficient balance rejects entire reserve',async()=>{
 const {env,db}=makeEnv();const a=await addPlayer(env,'alice'),b=await addPlayer(env,'bob');const r=await call(env,'/api/rooms/create',{name:'Test',mode:'holdem',capacity:2},a);const id=r.data.room.id;await call(env,'/api/rooms/join',{room_id:id},b);db.prepare("UPDATE users SET balance=1 WHERE username='bob'").run();
 assert.equal((await call(env,'/api/game/start',{room_id:id,game_id:null},a)).status,409);assert.equal(db.prepare("SELECT balance FROM users WHERE username='alice'").get().balance,7600);assert.equal(db.prepare('SELECT count(*) n FROM poker_games').get().n,0);
});
test('board-only straight splits pot, odd chip goes left of dealer',()=>{
 const g=poker.createGame('x',members(3),0);g.phase='river';g.board=['As','Kd','Qh','Jc','Ts'];g.bet=5;g.minRaise=10;g.actor=1;g.dealer=0;
 g.players.forEach((p,i)=>{p.hole=[['2s','3s'],['4c','5c'],['6d','7d']][i];p.committed=5;p.street=5;p.stack=[0,1785,2000][i];p.folded=i===0;p.actedAt=5;p.checked=false;});
 poker.act(g,'1','check',null,1);assert.deepEqual(g.players.map(p=>p.stack),[0,1793,2007]);assert.equal(total(g),3800);
});
test('all-in winner ends game and automatically returns chips to account',async()=>{
 const {env,db}=makeEnv();const a=await addPlayer(env,'alice'),b=await addPlayer(env,'bob');const r=await call(env,'/api/rooms/create',{name:'Test',mode:'holdem',capacity:2},a);const id=r.data.room.id;await call(env,'/api/rooms/join',{room_id:id},b);
 const start=(await call(env,'/api/game/start',{room_id:id,game_id:null},a)).data.game;const stored=JSON.parse(db.prepare('SELECT state FROM poker_games WHERE id=?').get(start.id).state);
 // Set deterministic valid preflop deck: burn then flop, burn then turn, burn then river.
 stored.players[0].hole=['As','Ah'];stored.players[1].hole=['Ks','Kh'];stored.deck=['2d','3d','9c','4d','7c','5c','2s','6d'];stored.actor=0;db.prepare('UPDATE poker_games SET state=? WHERE id=?').run(JSON.stringify(stored),start.id);
 const who=Object.fromEntries(stored.players.map(p=>[p.id,p.username==='alice'?a:b]));
 let view=(await call(env,'/api/game/action',{room_id:id,game_id:start.id,version:1,action:'allin'},who[stored.players[0].id])).data.game;
 view=(await call(env,'/api/game/action',{room_id:id,game_id:start.id,version:view.version,action:'call'},who[stored.players[1].id])).data.game;
 assert.equal(view.phase,'ended');assert.equal(db.prepare('SELECT active FROM poker_games').get().active,0);assert.equal(db.prepare('SELECT sum(balance) n FROM users').get().n,15200);
 assert.equal((await call(env,'/api/game/stop',{room_id:id,game_id:start.id,version:view.version},a)).status,409);assert.equal(db.prepare('SELECT sum(balance) n FROM users').get().n,15200);
});

const live=require('../src/live.ts');
const {RoomLive}=mod.exports;
const hash=async token=>Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token))).toString('hex');
function liveContext() {
  const values=new Map(), sockets=[];
  let alarm=null, autoResponse=null;
  return {sockets,ctx:{
    storage:{async get(key){return values.get(key);},async put(key,value){values.set(key,value);},
      async getAlarm(){return alarm;},async setAlarm(n){alarm=n;},async deleteAlarm(){alarm=null;}},
    getWebSockets(){return sockets;},setWebSocketAutoResponse(pair){autoResponse=pair;},
  },getAlarm:()=>alarm,autoResponse:()=>autoResponse};
}
function fakeSocket(attachment){
  return {attachment,readyState:1,messages:[],closed:null,
    deserializeAttachment(){return this.attachment;},
    serializeAttachment(value){this.attachment=value;},
    send(message){if(this.readyState!==1)throw Error('closed');this.messages.push(JSON.parse(message));},
    close(code,reason){this.readyState=3;this.closed={code,reason};}
  };
}
global.WebSocketRequestResponsePair=class {constructor(request,response){this.request=request;this.response=response;}};
async function setupLiveGame(mode='holdem'){
  const {env,db}=makeEnv();const a=await addPlayer(env,'alice'),b=await addPlayer(env,'bob');
  const r=await call(env,'/api/rooms/create',{name:'Live room',mode,capacity:2},a);
  const id=r.data.room.id;
  await call(env,'/api/rooms/join',{room_id:id},b);
  const start=(await call(env,'/api/game/start',{room_id:id,game_id:null},a)).data.game;
  const members=r.data.room.members;
  const aID=members[0].id,bID=start.players.find(p=>p.id!==aID).id;
  return {env,db,a,b,id,start,aID,bID};
}
async function attach(ctx,roomId,userId,token){
  const socket=fakeSocket({roomId,userId,hash:await hash(token),expiresAt:Date.now()+60000});
  ctx.sockets.push(socket);return socket;
}
async function changed(object,roomId){
  return object.fetch(new Request('https://room.internal/changed',{method:'POST',headers:{'X-Raise-Room':roomId}}));
}
test('portrait migration preserves previous columns, balances, sessions and old avatar defaults',async()=>{
  const db=new DatabaseSync(':memory:');
  for(const name of ['0001_auth.sql','0002_rooms.sql','0003_holdem.sql'])db.exec(fs.readFileSync(path.join(__dirname,'../migrations',name),'utf8'));
  db.prepare('INSERT INTO users(id,username,password_hash,salt,balance,created_at,avatar_id) VALUES(?,?,?,?,?,?,?)').run('u','legacy','h','s',12345,0,3);
  db.prepare('INSERT INTO sessions(token_hash,user_id,expires_at) VALUES(?,?,?)').run('hash','u',1000);
  db.exec(fs.readFileSync(path.join(__dirname,'../migrations/0004_portraits.sql'),'utf8'));
  assert.equal(db.prepare('SELECT COALESCE(portrait_id,avatar_id) av,balance FROM users').get().av,3);
  assert.equal(db.prepare('SELECT balance FROM users').get().balance,12345);
  assert.equal(db.prepare('SELECT count(*) n FROM sessions').get().n,1);
  assert.throws(()=>db.prepare('UPDATE users SET portrait_id=7').run());
  db.prepare('UPDATE users SET portrait_id=6').run();
  assert.equal(db.prepare('SELECT avatar_id,portrait_id FROM users').get().avatar_id,3);
});
test('WebSocket handshake is authenticated and bound to room membership, not spoofed headers',async()=>{
  const {env,a,b,id}=await setupLiveGame();
  let forwarded;
  env.LIVE_ROOMS={idFromName(name){assert.equal(name,id);return name;},get(){return {async fetch(url,init){forwarded={url,init};return new Response('ok');}};}};
  const get=(token,roomId)=>mod.exports.default.fetch(new Request('https://test.invalid/api/live?room_id='+roomId,{headers:{
    Upgrade:'websocket',...(token?{Authorization:'Bearer '+token}:{}),'X-Raise-User':'spoof'
  }}),env);
  assert.equal((await get(null,id)).status,401);
  assert.equal((await get(a,'wrong')).status,403);
  assert.equal((await get(b,id)).status,200);
  assert.equal(forwarded.init.headers['X-Raise-Session'],await hash(b));
  assert.notEqual(forwarded.init.headers['X-Raise-User'],'spoof');
  assert.equal(forwarded.init.headers.Authorization,undefined);
  assert.equal(forwarded.url,'https://room.internal/connect');
});
test('live projection is private for each player, avatars are current and no deck leaks',async()=>{
  const {env,db,a,b,id,aID,bID,start}=await setupLiveGame();
  const fake=liveContext(), object=new RoomLive(fake.ctx,env);
  const sa=await attach(fake,id,aID,a), sb=await attach(fake,id,bID,b);
  db.prepare('UPDATE users SET portrait_id=6 WHERE id=?').run(aID);
  assert.equal((await changed(object,id)).status,200);
  assert.equal(fake.autoResponse().request,'ping');
  assert.equal(fake.autoResponse().response,'pong');
  assert.equal(fake.getAlarm(),start.deadline);
  for(const [socket,me,other] of [[sa,aID,bID],[sb,bID,aID]]){
    const view=socket.messages.at(-1);
    assert.equal(view.game.players.find(p=>p.id===me).hole.length,2);
    assert.equal(view.game.players.find(p=>p.id===other).hole.length,0);
    assert.equal('deck' in view.game,false);
    assert.equal(view.game.players.find(p=>p.id===aID).avatar_id,6);
    assert.equal(view.room.members.find(p=>p.id===aID).avatar_id,6);
  }
  assert.notDeepEqual(sa.messages.at(-1).game.players.map(p=>p.hole),sb.messages.at(-1).game.players.map(p=>p.hole));
});
test('hibernated alarm expires the authoritative turn once, fans out and stops at hand end',async()=>{
  const {env,db,a,b,id,aID,bID,start}=await setupLiveGame();
  const fake=liveContext(), object=new RoomLive(fake.ctx,env);
  const sa=await attach(fake,id,aID,a),sb=await attach(fake,id,bID,b);
  await changed(object,id);
  const stored=JSON.parse(db.prepare('SELECT state FROM poker_games WHERE id=?').get(start.id).state);
  stored.deadline=Date.now()-1;
  db.prepare('UPDATE poker_games SET state=? WHERE id=?').run(JSON.stringify(stored),start.id);
  // New instance mimics a hibernation wake; room ID and attachments survive.
  const wake=new RoomLive(fake.ctx,env);
  await wake.alarm();
  const after=db.prepare('SELECT version,state FROM poker_games WHERE id=?').get(start.id);
  assert.equal(after.version,2);
  assert.equal(JSON.parse(after.state).phase,'between');
  assert.equal(fake.getAlarm(),null);
  assert.equal(sa.messages.at(-1).game.version,2);
  assert.equal(sb.messages.at(-1).game.version,2);
  await wake.alarm();
  assert.equal(db.prepare('SELECT version FROM poker_games WHERE id=?').get(start.id).version,2);
});
test('old alarm cannot overwrite a concurrent accepted move',async()=>{
  const {env,db,a,b,id,start}=await setupLiveGame();
  const state=await live.readRoomSnapshot(env.DB,id);
  state.game.deadline=0;
  const actor=start.players.find(p=>p.id===start.actor);
  const token=actor.username==='alice'?a:b;
  const accepted=await call(env,'/api/game/action',{room_id:id,game_id:start.id,version:1,action:'call'},token);
  assert.equal(accepted.status,200);
  assert.equal(await live.expireRoomTurn(env.DB,state,Date.now()),false);
  assert.equal(db.prepare('SELECT version FROM poker_games WHERE id=?').get(start.id).version,2);
});
test('logout revokes open socket before private snapshots, departed member is removed',async()=>{
  const {env,db,a,b,id,aID,bID,start}=await setupLiveGame();
  const fake=liveContext(),object=new RoomLive(fake.ctx,env);
  const sa=await attach(fake,id,aID,a),sb=await attach(fake,id,bID,b);
  await changed(object,id);const n=sa.messages.length;
  db.prepare('DELETE FROM sessions WHERE token_hash=?').run(await hash(a));
  await changed(object,id);
  assert.equal(sa.closed.code,4001);assert.equal(sa.messages.length,n);
  const stored=JSON.parse(db.prepare('SELECT state FROM poker_games WHERE id=?').get(start.id).state);
  stored.phase='ended';stored.actor=-1;stored.deadline=0;
  // Simulate a settled session in the local fixture so the leave lock is released.
  db.prepare('UPDATE poker_games SET active=0,state=? WHERE id=?').run(JSON.stringify(stored),start.id);
  db.prepare('DELETE FROM room_members WHERE user_id=?').run(bID);
  await changed(object,id);
  assert.equal(sb.closed.code,4003);
  assert.deepEqual(sb.messages.at(-1),{type:'snapshot',room:null,game:null});
});
test('accepted action notifies the room and survives temporary live delivery failure',async()=>{
  const {env,db,a,b,id,start}=await setupLiveGame();
  let events=0;
  env.LIVE_ROOMS={idFromName(name){assert.equal(name,id);return name;},get(){return {async fetch(){events++;throw Error('temporary');}};}};
  const actor=start.players.find(p=>p.id===start.actor);
  const token=actor.username==='alice'?a:b;
  const r=await call(env,'/api/game/action',{room_id:id,game_id:start.id,version:1,action:'call'},token);
  assert.equal(r.status,200);assert.equal(r.data.live,false);assert.equal(events,2);
  assert.equal(db.prepare('SELECT version FROM poker_games WHERE id=?').get(start.id).version,2);
});
test('waiting room and no-change refresh do not create an alarm',async()=>{
  const {env}=makeEnv(),a=await addPlayer(env,'alice');
  const r=await call(env,'/api/rooms/create',{name:'Waiting',mode:'holdem',capacity:2},a);
  const fake=liveContext(),object=new RoomLive(fake.ctx,env),userId=r.data.room.members[0].id;
  const socket=await attach(fake,r.data.room.id,userId,a);
  await changed(object,r.data.room.id);
  assert.equal(fake.getAlarm(),null);
  assert.equal(socket.messages[0].game,null);
  assert.equal(socket.messages[0].room.members.length,1);
});

test('actual room write path sends new roster, start, action and portrait without client GET',async()=>{
  const {env}=makeEnv();const a=await addPlayer(env,'alice'),b=await addPlayer(env,'bob');
  const rooms=new Map();let notifications=0;
  env.LIVE_ROOMS={idFromName(name){return name;},get(name){
    if(!rooms.has(name)){const fake=liveContext();rooms.set(name,{fake,object:new RoomLive(fake.ctx,env)});}
    return {fetch(url,init){notifications++;return rooms.get(name).object.fetch(new Request(url,init));}};
  }};
  const created=(await call(env,'/api/rooms/create',{name:'R',mode:'holdem',capacity:2},a)).data;
  // A 2-character minimum room name is required.
  assert.equal(created.success,false);
  const r=(await call(env,'/api/rooms/create',{name:'Realtime',mode:'holdem',capacity:2},a)).data.room;
  const {fake}=rooms.get(r.id),aID=r.members[0].id;
  const sa=await attach(fake,r.id,aID,a);
  const joined=await call(env,'/api/rooms/join',{room_id:r.id},b);
  assert.equal(joined.status,200);assert.equal(sa.messages.at(-1).room.members.length,2);
  const bID=joined.data.room.members.find(p=>p.id!==aID).id;
  const sb=await attach(fake,r.id,bID,b);
  const start=(await call(env,'/api/game/start',{room_id:r.id,game_id:null},a)).data.game;
  assert.equal(sa.messages.at(-1).game.version,1);assert.equal(sb.messages.at(-1).game.version,1);
  const actor=start.players.find(p=>p.id===start.actor);
  const moved=await call(env,'/api/game/action',{room_id:r.id,game_id:start.id,version:1,action:'call'},actor.id===aID?a:b);
  assert.equal(moved.data.live,true);assert.equal(sa.messages.at(-1).game.version,2);assert.equal(sb.messages.at(-1).game.version,2);
  assert.equal((await call(env,'/api/profile/avatar',{avatar_id:5},a)).status,200);
  assert.equal(sb.messages.at(-1).game.players.find(p=>p.id===aID).avatar_id,5);
  assert.equal(notifications,5);
});
test('DO connect branch accepts hibernating server socket and sends personalized snapshot',async()=>{
  const {env,a,b,id,aID,bID}=await setupLiveGame();
  const fake=liveContext(),object=new RoomLive(fake.ctx,env);
  fake.ctx.acceptWebSocket=ws=>fake.sockets.push(ws);
  const NativeResponse=global.Response, NativePair=global.WebSocketPair;
  global.WebSocketPair=class {constructor(){this[0]={client:true};this[1]=fakeSocket(null);this[1].serializeAttachment=function(value){this.attachment=value;};}};
  global.Response=function(body,init){if(init?.status===101)return {status:101,webSocket:init.webSocket};return new NativeResponse(body,init);};
  try{
    const open=(token,userId)=>object.fetch(new Request('https://room.internal/connect',{headers:{
      Upgrade:'websocket','X-Raise-Room':id,'X-Raise-User':userId,'X-Raise-Session':token,'X-Raise-Expiry':String(Date.now()+60000)
    }}));
    const r=await open(await hash(a),aID);
    assert.equal(r.status,101);assert.equal(fake.sockets.length,1);
    const first=fake.sockets[0];
    assert.equal(first.messages[0].game.players.find(p=>p.id===aID).hole.length,2);
    assert.equal(first.messages[0].game.players.find(p=>p.id===bID).hole.length,0);
    const again=await open(await hash(a),aID);
    assert.equal(again.status,101);assert.equal(first.closed.code,4000);
  }finally{global.Response=NativeResponse;global.WebSocketPair=NativePair;}
});

test('Omaha requires precisely two hole cards and three board cards',()=>{
  const board=['As','Ks','Qs','Js','Ts'];
  assert.equal(poker.bestOmaha(['2h','3c','4d','5h'],board)[0],0);
  assert.notEqual(poker.bestOmaha(['9s','2h','3c','4d'],board)[0],5);
  assert.deepEqual(poker.bestOmaha(['As','2s','Kh','Kd'],['3s','4s','5s','Qc','Jd']),[8,5]);
  assert.deepEqual(poker.bestOmaha(['Ah','Ad','9d','8c'],['As','Ac','Kd','3s','2h']),[7,14,13]);
  assert.throws(()=>poker.bestOmaha(['As','Ks'],board),/Omaha/);
});
test('six-player Omaha deals unique cards and conserves chips throughout consecutive hands',()=>{
  const g=poker.createGame('omaha',members(6),0,'omaha');
  for(let hand=0;hand<6;hand++){
    assert.ok(g.players.filter(p=>!p.folded).every(p=>p.hole.length===4));
    assert.equal(new Set([...g.deck,...g.players.flatMap(p=>p.hole)]).size,52);
    assert.equal(total(g),3800);
    while(g.actor>=0){const p=current(g);poker.act(g,p.id,g.bet>p.street?'call':'check',null,0);assert.equal(total(g),3800);}
    assert.equal(g.board.length,5);assert.equal(g.phase,'between');
    if(hand!==5)poker.nextHand(g,0);
  }
  assert.equal(g.big,20);
});
test('Omaha API deals four, private snapshots, showdown and cashout preserve 3800',async()=>{
  const {env,db,a,b,id,aID,bID,start}=await setupLiveGame('omaha');
  assert.equal(start.mode,'omaha');assert.equal(start.players.find(p=>p.id===aID).hole.length,4);
  assert.equal(start.players.find(p=>p.id===bID).hole.length,0);
  assert.equal(start.players.find(p=>p.id===bID).cardCount,4);
  const fake=liveContext(),object=new RoomLive(fake.ctx,env);
  const sa=await attach(fake,id,aID,a),sb=await attach(fake,id,bID,b);
  await changed(object,id);
  assert.equal(sa.messages.at(-1).game.mode,'omaha');
  assert.equal(sb.messages.at(-1).game.players.find(p=>p.id===bID).hole.length,4);
  assert.equal(sb.messages.at(-1).game.players.find(p=>p.id===aID).hole.length,0);
  let g=start;
  for(let i=0;g.actor&&i<20;i++){
    const actor=g.actor===aID?a:b;
    const visible=(await call(env,'/api/game',undefined,actor)).data.game;
    const r=await call(env,'/api/game/action',{room_id:id,game_id:g.id,version:g.version,action:visible.legal.call?'call':'check'},actor);
    assert.equal(r.status,200);g=r.data.game;
  }
  assert.equal(g.board.length,5);assert.equal(g.phase,'between');
  assert.equal(g.players.reduce((n,p)=>n+p.stack,0),3800);
  const stop=await call(env,'/api/game/stop',{room_id:id,game_id:g.id,version:g.version},a);
  assert.equal(stop.status,200);assert.equal(db.prepare('SELECT sum(balance) n FROM users').get().n,15200);
});
test('voice signaling is opt-in, authenticated, private, hibernation-safe and does not query D1 per ICE',async()=>{
  const {env,a,b,id,aID,bID}=await setupLiveGame('omaha');
  const fake=liveContext(),object=new RoomLive(fake.ctx,env);
  const sa=await attach(fake,id,aID,a),sb=await attach(fake,id,bID,b);
  const outsider=fakeSocket({roomId:id,userId:'outsider',hash:'a'.repeat(64),expiresAt:Date.now()+10000});
  fake.sockets.push(outsider);
  const join=JSON.stringify({type:'voice.join'});
  await object.webSocketMessage(outsider,join);
  assert.equal(outsider.messages.at(-1).type,'voice.error');
  await object.webSocketMessage(sa,join);
  assert.equal(sa.messages.at(-1).peers.length,1);assert.equal(sb.messages.length,0);
  await object.webSocketMessage(sb,join);
  assert.equal(sa.messages.at(-1).peers.length,2);
  const aVoice=sa.attachment.voiceId,bVoice=sb.attachment.voiceId;
  assert.ok(aVoice&&bVoice&&aVoice!==bVoice);
  let queries=0;const real=env.DB.prepare;env.DB.prepare=(...args)=>{queries++;return real(...args);};
  const wake=new RoomLive(fake.ctx,env);
  await wake.webSocketMessage(sa,JSON.stringify({type:'voice.signal',to:bVoice,from:'fake',signal:{kind:'offer',sdp:'v=0'}}));
  assert.deepEqual(sb.messages.at(-1),{type:'voice.signal',from:aVoice,signal:{kind:'offer',sdp:'v=0'}});
  await wake.webSocketMessage(sb,JSON.stringify({type:'voice.signal',to:aVoice,signal:{kind:'ice',candidate:{candidate:'candidate:1',sdpMid:'0',sdpMLineIndex:0}}}));
  assert.equal(sa.messages.at(-1).from,bVoice);assert.equal(queries,0);
  const before=sb.messages.length;
  await wake.webSocketMessage(outsider,JSON.stringify({type:'voice.signal',to:bVoice,signal:{kind:'offer',sdp:'forged'}}));
  assert.equal(sb.messages.length,before);
  await wake.webSocketMessage(sa,JSON.stringify({type:'voice.leave'}));
  assert.equal(sb.messages.at(-1).peers.length,1);assert.equal(sa.attachment.voiceId,undefined);
  await wake.webSocketClose(sb,1000,'',true);assert.equal(sb.attachment.voiceId,undefined);
});
test('voice rejects binary, oversized and invalid messages; game socket stays open',async()=>{
  const {env,a,id,aID}=await setupLiveGame();
  const fake=liveContext(),object=new RoomLive(fake.ctx,env),sa=await attach(fake,id,aID,a);
  for(const raw of [new ArrayBuffer(16),'x'.repeat(32001),JSON.stringify({type:'voice.signal',to:'bad',signal:{kind:'video'}})]){
    await object.webSocketMessage(sa,raw);assert.equal(sa.messages.at(-1).type,'voice.error');assert.equal(sa.readyState,1);
  }
});
test('Omaha showdown awards side pots with exact two-card scoring, including uncalled bet',()=>{
 const g=poker.createGame('x',members(3),0,'omaha');
 g.phase='river';g.board=['2s','3h','7c','9d','Js'];g.bet=1000;g.minRaise=10;g.actor=2;
 const holes=[['As','Ah','4c','5d'],['Ks','Kh','6d','8c'],['Qs','Qh','4s','6h']];
 g.players.forEach((p,i)=>{p.hole=holes[i];p.committed=[100,500,1000][i];p.street=p.committed;p.stack=i===2?2200:0;p.folded=false;p.actedAt=1000;p.checked=false;});
 poker.act(g,'2','check',null,1);
 assert.equal(g.phase,'between');assert.deepEqual(g.players.map(p=>p.stack),[300,800,2700]);assert.equal(total(g),3800);
});
test('legacy persisted Holdem without mode still deals two cards',()=>{
 const g=poker.createGame('legacy',members(2),0);delete g.mode;
 while(g.actor>=0){const p=current(g);poker.act(g,p.id,g.bet>p.street?'call':'check',null,0);}
 assert.equal(poker.publicGame(g,'0',1).mode,'holdem');poker.nextHand(g,0);assert.ok(g.players.every(p=>p.hole.length===2));
});

test('on-demand snapshot recovery is private, rate-limited and preserves joined voice',async()=>{
  const {env,a,b,id,aID,bID}=await setupLiveGame('omaha');
  const fake=liveContext(),object=new RoomLive(fake.ctx,env);
  const sa=await attach(fake,id,aID,a),sb=await attach(fake,id,bID,b);
  await object.webSocketMessage(sa,JSON.stringify({type:'voice.join'}));
  await object.webSocketMessage(sb,JSON.stringify({type:'voice.join'}));
  const voiceId=sa.attachment.voiceId,bCount=sb.messages.length;
  await object.webSocketMessage(sa,'snapshot.request');
  const snap=sa.messages.at(-1);assert.equal(snap.type,'snapshot');assert.equal(snap.game.players.find(p=>p.id===aID).hole.length,4);assert.deepEqual(snap.game.players.find(p=>p.id===bID).hole,[]);
  assert.equal(sa.attachment.voiceId,voiceId);assert.equal(sb.messages.length,bCount);
  let queries=0;const real=env.DB.prepare;env.DB.prepare=(...args)=>{queries++;return real(...args);};
  const wake=new RoomLive(fake.ctx,env);
  await wake.webSocketMessage(sa,'snapshot.request');
  assert.equal(queries,0);assert.equal(sa.attachment.voiceId,voiceId);
});
test('snapshot recovery rejects revoked session and never reveals cards to unauthorized socket',async()=>{
  const {env,db,a,id,aID}=await setupLiveGame();
  const fake=liveContext(),object=new RoomLive(fake.ctx,env);
  const sa=await attach(fake,id,aID,a);
  db.prepare('DELETE FROM sessions WHERE token_hash=?').run(await hash(a));
  await object.webSocketMessage(sa,'snapshot.request');
  assert.equal(sa.closed.code,4001);assert.equal(sa.messages.filter(m=>m.type==='snapshot').length,0);
});
