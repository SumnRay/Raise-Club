import { expire, publicGame, type Game } from './poker';
import { parseVoice } from './voice';

export type LiveEnv = { DB: D1Database; LIVE_ROOMS?: DurableObjectNamespace };
type Member = {id:string;username:string;avatar_id:number};
export type LiveRoomView = {id:string;name:string;mode:'holdem'|'omaha';capacity:number;members:Member[]};
type GameRow = {id:string;version:number;active:number;state:string};
type Snapshot = {room:LiveRoomView|null;row:GameRow|null;game:Game|null};
type Connection = {roomId:string;userId:string;hash:string;expiresAt:number;voiceId?:string;signalWindow?:number;signalCount?:number;joinWindow?:number;joinCount?:number;snapshotRequestAt?:number};
const ROOM_ID=/^[a-f0-9-]{36}$/;
const MAX_CONNECTIONS=12;
const plain=(text:string,status:number)=>new Response(text,{status});

export function gameForMember(g:Game, memberId:string, version:number, members:Member[]) {
  // Do not expose the deck or opponents' hidden cards; project server state individually.
  const projected=publicGame(g,memberId,version);
  return {...projected,players:projected.players.map(p=>({...p,avatar_id:members.find(m=>m.id===p.id)?.avatar_id??p.avatar_id}))};
}

export async function readRoomSnapshot(db:D1Database,roomId:string):Promise<Snapshot> {
  const members=await db.prepare(`SELECT r.id AS room_id,r.name,r.mode,r.capacity,u.id,u.username,
    COALESCE(u.portrait_id,u.avatar_id) AS avatar_id
    FROM rooms r JOIN room_members m ON m.room_id=r.id JOIN users u ON u.id=m.user_id
    WHERE r.id=? ORDER BY m.joined_at,m.user_id`).bind(roomId)
    .all<Member & {room_id:string;name:string;mode:LiveRoomView['mode'];capacity:number}>();
  const first=members.results[0];
  if(!first)return {room:null,row:null,game:null};
  const room:LiveRoomView={id:first.room_id,name:first.name,mode:first.mode,capacity:first.capacity,
    members:members.results.map(({id,username,avatar_id})=>({id,username,avatar_id}))};
  const row=await db.prepare(
    'SELECT id,version,active,state FROM poker_games WHERE room_id=? ORDER BY active DESC,created_at DESC,rowid DESC LIMIT 1'
  ).bind(roomId).first<GameRow>();
  return {room,row,game:row?JSON.parse(row.state) as Game:null};
}

export function snapshotForUser(state:Snapshot,userId:string) {
  if(!state.room?.members.some(p=>p.id===userId))return {type:'snapshot',room:null,game:null};
  const game=state.game && state.row && state.game.players.some(p=>p.id===userId)
    ? gameForMember(state.game,userId,state.row.version,state.room.members):null;
  return {type:'snapshot',room:state.room,game,serverNow:Date.now()};
}

/** One version-guarded timeout write. Concurrent HTTP moves cannot be overwritten. */
export async function expireRoomTurn(db:D1Database,state:Snapshot,now:number) {
  const {row,game}=state;
  if(!row?.active||!game||!expire(game,now))return false;
  const result=await db.prepare('UPDATE poker_games SET state=?,active=?,version=version+1 WHERE id=? AND version=? AND active=1 RETURNING version')
    .bind(JSON.stringify(game),game.phase==='ended'?0:1,game.id,row.version).first<{version:number}>();
  return !!result;
}

export async function notifyRoom(env:LiveEnv,roomId:string):Promise<boolean> {
  if(!env.LIVE_ROOMS)return false;
  for(let attempt=0;attempt<2;attempt++){
    try {
      const stub=env.LIVE_ROOMS.get(env.LIVE_ROOMS.idFromName(roomId));
      const result=await stub.fetch('https://room.internal/changed',{method:'POST',headers:{'X-Raise-Room':roomId}});
      if(result.ok)return true;
    }catch{/* Retry the idempotent snapshot once with a fresh stub. */}
  }
  // A committed D1 action remains committed if live delivery temporarily fails.
  return false;
}

/**
 * A hibernatable room feed, never a second source of poker truth.
 * Room identity is persisted for alarms; authenticated attachments survive hibernation.
 * All refresh/alarm operations in one room are serialized; D1 still checks versions.
 */
export class RoomLive {
  private queue:Promise<unknown>=Promise.resolve();
  private roomId:string|undefined;
  constructor(private ctx:DurableObjectState,private env:LiveEnv) {
    // Handled by the runtime without waking the object or querying D1.
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping','pong'));
  }
  private ordered<T>(fn:()=>Promise<T>):Promise<T>{
    const run=this.queue.then(fn,fn);
    this.queue=run.then(()=>undefined,()=>undefined);
    return run;
  }
  private async identify(proposed?:string){
    const stored=this.roomId??await this.ctx.storage.get<string>('room-id');
    if(stored){
      if(proposed&&stored!==proposed)throw Error('Room mismatch');
      this.roomId=stored;return stored;
    }
    if(!proposed||!ROOM_ID.test(proposed))throw Error('Missing room');
    await this.ctx.storage.put('room-id',proposed);
    this.roomId=proposed;return proposed;
  }
  private attachment(ws:WebSocket):Connection|null {
    try {return ws.deserializeAttachment() as Connection|null;}catch{return null;}
  }
  private close(ws:WebSocket,code:number,reason:string){
    this.removeVoice(ws);
    try{ws.close(code,reason);}catch{/* peer already gone */}
  }
  private voiceSockets(){
    return this.ctx.getWebSockets().filter(ws=>ws.readyState===1).map(ws=>({ws,a:this.attachment(ws)}))
      .filter(x=>!!x.a?.voiceId&&x.a.expiresAt>Date.now());
  }
  private publishVoiceRoster(){
    const sockets=this.voiceSockets();
    const peers=sockets.map(({a})=>({id:a!.voiceId!,userId:a!.userId}));
    for(const {ws,a} of sockets){
      try{ws.send(JSON.stringify({type:'voice.roster',self:a!.voiceId,peers}));}catch{/* close event cleans up */}
    }
  }
  private removeVoice(ws:WebSocket){
    const a=this.attachment(ws);
    if(!a?.voiceId)return;
    delete a.voiceId;
    try{ws.serializeAttachment(a);}catch{}
    this.publishVoiceRoster();
  }
  private voiceError(ws:WebSocket,message:string){this.send(ws,{type:'voice.error',message});}
  private async voiceMessage(ws:WebSocket,raw:string|ArrayBuffer){
    const a=this.attachment(ws);
    if(!a||a.expiresAt<=Date.now()){this.close(ws,4001,'Session expired');return;}
    if(ws.readyState!==1)return;
    const now=Date.now();
    // Counters survive Durable Object hibernation; no D1 operation per signal.
    if(!a.signalWindow||now-a.signalWindow>=60000){a.signalWindow=now;a.signalCount=0;}
    a.signalCount=(a.signalCount??0)+1;
    ws.serializeAttachment(a);
    if(a.signalCount>300){if(a.signalCount===301)this.voiceError(ws,'Лимит голосовой связи. Повторите через минуту.');this.removeVoice(ws);return;}
    const msg=parseVoice(raw);
    if(!msg){this.voiceError(ws,'Некорректное голосовое сообщение.');return;}
    if(msg.type==='voice.leave'){this.removeVoice(ws);return;}
    if(msg.type==='voice.join'){
      if(a.voiceId){this.publishVoiceRoster();return;}
      if(!a.joinWindow||now-a.joinWindow>=60000){a.joinWindow=now;a.joinCount=0;}
      a.joinCount=(a.joinCount??0)+1;ws.serializeAttachment(a);
      if(a.joinCount>6){this.voiceError(ws,'Слишком много подключений к звонку.');return;}
      const valid=await this.env.DB.prepare('SELECT s.user_id FROM sessions s JOIN room_members m ON m.user_id=s.user_id WHERE s.token_hash=? AND s.user_id=? AND s.expires_at>? AND m.room_id=?').bind(a.hash,a.userId,now,a.roomId).first<{user_id:string}>();
      if(!valid){this.voiceError(ws,'Нет доступа к голосовой комнате.');return;}
      const sockets=this.voiceSockets();
      if(sockets.some(({a:other})=>other!.userId===a.userId)){
        this.voiceError(ws,'Звонок уже открыт на другом устройстве.');return;
      }
      if(sockets.length>=6){this.voiceError(ws,'Голосовая комната заполнена.');return;}
      if(ws.readyState!==1)return;
      a.voiceId=crypto.randomUUID();ws.serializeAttachment(a);this.publishVoiceRoster();return;
    }
    if(msg.type!=='voice.signal'||!a.voiceId)return;
    const peer=this.voiceSockets().find(({a:other})=>other!.voiceId===msg.to&&other!.roomId===a.roomId&&other!.voiceId!==a.voiceId);
    if(peer)this.send(peer.ws,{type:'voice.signal',from:a.voiceId,signal:msg.signal});
  }
  private send(ws:WebSocket,data:unknown){
    try{ws.send(JSON.stringify(data));}catch{this.close(ws,1011,'Connection unavailable');}
  }
  private async schedule(state:Snapshot){
    const game=state.game;
    const deadline=state.row?.active&&game&&game.actor>=0&&game.deadline>0?game.deadline:null;
    const current=await this.ctx.storage.getAlarm();
    if(deadline===null){
      if(current!==null)await this.ctx.storage.deleteAlarm();
      return;
    }
    if(current===deadline)return;
    await this.ctx.storage.setAlarm(Math.max(Date.now()+30,deadline));
  }
  private async deliver(state:Snapshot){
    const room=state.room;
    const sockets=this.ctx.getWebSockets().filter(ws=>ws.readyState===1).map(ws=>({ws,a:this.attachment(ws)}));
    if(!sockets.length)return;
    const now=Date.now();
    const eligible=sockets.filter(({a})=>!!a&&a.roomId===this.roomId&&a.expiresAt>now&&room?.members.some(m=>m.id===a.userId));
    const hashes=[...new Set(eligible.map(({a})=>a!.hash))];
    const valid=new Map<string,string>();
    if(hashes.length){
      const rows=await this.env.DB.prepare(`SELECT token_hash,user_id FROM sessions WHERE token_hash IN (${hashes.map(()=>'?').join(',')}) AND expires_at>?`)
        .bind(...hashes,now).all<{token_hash:string;user_id:string}>();
      rows.results.forEach(row=>valid.set(row.token_hash,row.user_id));
    }
    for(const {ws,a} of sockets){
      if(!a||a.expiresAt<=now){this.close(ws,4001,'Session expired');continue;}
      if(!room?.members.some(m=>m.id===a.userId)){
        this.send(ws,{type:'snapshot',room:null,game:null});this.close(ws,4003,'Room left');continue;
      }
      if(a.roomId!==this.roomId||valid.get(a.hash)!==a.userId){this.close(ws,4001,'Session expired');continue;}
      this.send(ws,snapshotForUser(state,a.userId));
    }
  }
  private async refresh(roomId:string){
    const state=await readRoomSnapshot(this.env.DB,roomId);
    await this.schedule(state);
    await this.deliver(state);
  }
  async fetch(request:Request):Promise<Response>{
    return this.ordered(async()=>{
      const path=new URL(request.url).pathname;
      const id=request.headers.get('X-Raise-Room')??'';
      if(!ROOM_ID.test(id))return plain('Invalid room',400);
      if(path==='/changed'&&request.method==='POST'){
        await this.identify(id);await this.refresh(id);return plain('OK',200);
      }
      if(path!=='/connect'||request.headers.get('Upgrade')?.toLowerCase()!=='websocket')return plain('Not found',404);
      const userId=request.headers.get('X-Raise-User')??'';
      const hash=request.headers.get('X-Raise-Session')??'';
      const expiresAt=Number(request.headers.get('X-Raise-Expiry'));
      if(!userId||!/^[a-f0-9]{64}$/.test(hash)||!Number.isSafeInteger(expiresAt)||expiresAt<=Date.now())return plain('Unauthorized',401);
      await this.identify(id);
      const state=await readRoomSnapshot(this.env.DB,id);
      if(!state.room?.members.some(m=>m.id===userId))return plain('Not a member',403);
      const old=[...this.ctx.getWebSockets()];
      const others=old.filter(ws=>this.attachment(ws)?.hash!==hash&&ws.readyState===1);
      if(others.length>=MAX_CONNECTIONS||others.filter(ws=>this.attachment(ws)?.userId===userId).length>=2)return plain('Too many connections',429);
      const pair=new WebSocketPair();
      const [client,server]=Object.values(pair);
      this.ctx.acceptWebSocket(server);
      server.serializeAttachment({roomId:id,userId,hash,expiresAt} satisfies Connection);
      // A reconnect replaces the old socket for the same login token.
      old.filter(ws=>this.attachment(ws)?.hash===hash).forEach(ws=>this.close(ws,4000,'Connection replaced'));
      try{
        await this.schedule(state);
        await this.deliver(state);
      }catch(e){this.close(server,1011,'Snapshot unavailable');throw e;}
      return new Response(null,{status:101,webSocket:client});
    });
  }
  async alarm(){
    await this.ordered(async()=>{
      const id=await this.identify();
      const state=await readRoomSnapshot(this.env.DB,id);
      if(state.row?.active&&state.game&&state.game.actor>=0&&Date.now()>=state.game.deadline){
        // Whether our update wins or loses to an HTTP action, read the latest row afterwards.
        await expireRoomTurn(this.env.DB,state,Date.now());
      }
      await this.refresh(id);
    });
  }
  private async requestSnapshot(ws:WebSocket){
    const a=this.attachment(ws),now=Date.now();
    if(!a||a.expiresAt<=now){this.close(ws,4001,'Session expired');return;}
    if(ws.readyState!==1)return;
    if(a.snapshotRequestAt!==undefined&&now-a.snapshotRequestAt<2000)return;
    a.snapshotRequestAt=now;ws.serializeAttachment(a);
    await this.identify(a.roomId);
    const valid=await this.env.DB.prepare('SELECT user_id FROM sessions WHERE token_hash=? AND user_id=? AND expires_at>?')
      .bind(a.hash,a.userId,now).first<{user_id:string}>();
    if(!valid){this.close(ws,4001,'Session expired');return;}
    const state=await readRoomSnapshot(this.env.DB,a.roomId);
    if(!state.room?.members.some(m=>m.id===a.userId)){
      this.send(ws,{type:'snapshot',room:null,game:null});this.close(ws,4003,'Room left');return;
    }
    this.send(ws,snapshotForUser(state,a.userId));
  }
  webSocketMessage(ws:WebSocket,message:string|ArrayBuffer){
    return this.ordered(async()=>{
      if(message==='snapshot.request'){
        // A temporary D1 error must not terminate an established audio call.
        try{await this.requestSnapshot(ws);}catch{console.warn('[RaiseLive] snapshot recovery failed');}
        return;
      }
      try{await this.voiceMessage(ws,message);}catch{this.removeVoice(ws);this.voiceError(ws,'Голосовая связь недоступна.');}
    });
  }
  webSocketClose(ws:WebSocket,code:number,_reason:string,_wasClean:boolean){
    return this.ordered(async()=>{this.removeVoice(ws);
    if(code===1006||code===1005||code===1015){try{ws.close();}catch{}}
    else this.close(ws,code,'Closed');});
  }
  webSocketError(ws:WebSocket,_error:unknown){return this.ordered(async()=>{this.close(ws,1011,'Connection error');});}
}
