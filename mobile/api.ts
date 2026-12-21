import {createApiTransport,ApiError} from './apiTransport';
export {ApiError} from './apiTransport';
export type Player = { id: string; username: string; balance: number; avatar_id?: number };
export type AuthResult = { success: true; token: string; user: Player };
const base = (process.env.EXPO_PUBLIC_API_URL ?? '').trim().replace(/\/+$/, '');
export const api=createApiTransport(base);

/** Native RN supports handshake headers; never put the session token in a URL. */
export function roomSocket(roomId:string,token:string):WebSocket {
  if(!base.startsWith('https://'))throw new ApiError('Укажите HTTPS-адрес Worker в mobile/.env.',0,'configuration');
  const url=base.replace(/^https:/,'wss:')+'/api/live?room_id='+encodeURIComponent(roomId);
  const NativeSocket=WebSocket as unknown as new(url:string,protocols?:string|string[],options?:{headers:Record<string,string>})=>WebSocket;
  return new NativeSocket(url,undefined,{headers:{Authorization:'Bearer '+token}});
}
