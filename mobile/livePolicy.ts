export const PING_MS=30_000;
export const SILENCE_MS=95_000;
export const CONNECT_MS=15_000;
export type LiveStatus='idle'|'connecting'|'online'|'offline'|'paused'|'expired'|'replaced';
export function retryDelay(attempt:number,random=0.5){
  return Math.min(60_000,Math.round(Math.min(60_000,1000*2**Math.min(Math.max(0,attempt),6))*(0.8+0.4*random)));
}
export function terminalClose(code:number):LiveStatus|null {
  return code===4001?'expired':code===4000?'replaced':code===4003?'idle':null;
}
export function isRoomSnapshot(value:unknown,roomId:string):boolean{
  if(!value||typeof value!=='object')return false;
  const data=value as {type?:unknown;room?:{id?:unknown;members?:unknown}|null;game?:{id?:unknown;version?:unknown;players?:unknown;board?:unknown}|null};
  if(data.type!=='snapshot')return false;
  if(data.room===null)return data.game===null;
  if(!data.room||data.room.id!==roomId||!Array.isArray(data.room.members))return false;
  return data.game===null||!!data.game&&typeof data.game.id==='string'&&Number.isInteger(data.game.version)&&Array.isArray(data.game.players)&&Array.isArray(data.game.board);
}
