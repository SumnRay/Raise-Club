import { createGame, nextHand, act, expire, type Game } from './poker';
import { notifyRoom, gameForMember, type LiveEnv } from './live';
export { RoomLive } from './live';
interface AuthEnv extends LiveEnv {
  CLUB_INVITE?: string;
  PASSWORD_PEPPER?: string;
}
type Player = { id: string; username: string; balance: number; avatar_id?: number };
type UserRow = Player & { password_hash: string; salt: string };
const VERSION = '0.6.2';
const REWARD = 7600;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000;
const encoder = new TextEncoder();
const hex = (b: ArrayBuffer | Uint8Array) => Array.from(b instanceof Uint8Array ? b : new Uint8Array(b), x => x.toString(16).padStart(2, '0')).join('');
const random = (length: number) => hex(crypto.getRandomValues(new Uint8Array(length)));
async function digest(value: string) { return hex(await crypto.subtle.digest('SHA-256', encoder.encode(value))); }
function equal(a: string, b: string) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}
async function passwordHash(password: string, salt: string, pepper: string) {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password + '\u0000' + pepper), 'PBKDF2', false, ['deriveBits']);
  return hex(await crypto.subtle.deriveBits({ name: 'PBKDF2', salt: encoder.encode(salt), iterations: 100000, hash: 'SHA-256' }, key, 256));
}
function json(data: object, status = 200) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}
function fail(error: string, status = 400) { return json({ success: false, error }, status); }
function player(row: Player): Player { return { id: row.id, username: row.username, balance: row.balance, avatar_id: row.avatar_id ?? 0 }; }
async function limit(db: D1Database, key: string, max: number, now: number) {
  const window = Math.floor(now / WINDOW_MS) * WINDOW_MS;
  const row = await db.prepare(`INSERT INTO rate_limits(key, window_start, attempts) VALUES (?, ?, 1)
    ON CONFLICT(key) DO UPDATE SET attempts = CASE WHEN window_start = excluded.window_start THEN attempts + 1 ELSE 1 END,
    window_start = excluded.window_start RETURNING attempts`).bind(key, window).first<{attempts: number}>();
  return !!row && row.attempts <= max;
}
async function readBody(request: Request): Promise<Record<string, unknown> | null> {
  if (!request.headers.get('Content-Type')?.toLowerCase().startsWith('application/json')) return null;
  if (!request.body) return null;
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 4096) { await reader.cancel(); return null; }
    parts.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) { bytes.set(part, offset); offset += part.byteLength; }
  try { const data = JSON.parse(new TextDecoder().decode(bytes)); return data && typeof data === 'object' && !Array.isArray(data) ? data : null; } catch { return null; }
}
async function session(request: Request, db: D1Database, now: number) {
  const match = /^Bearer ([a-f0-9]{64})$/.exec(request.headers.get('Authorization') ?? '');
  if (!match) return null;
  const hash = await digest(match[1]);
  const row = await db.prepare('SELECT u.id, u.username, u.balance, COALESCE(u.portrait_id,u.avatar_id) AS avatar_id, s.expires_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?').bind(hash, now).first<Player & {expires_at:number}>();
  return row ? { hash, user: player(row), expiresAt: row.expires_at } : null;
}
export default {
  async fetch(request: Request, env: AuthEnv): Promise<Response> {
    const path = new URL(request.url).pathname;
    const method = request.method;
    if (method === 'GET' && (path === '/' || path === '/api/health')) return json({ success: true, service: 'Raise Club API', version: VERSION, status: 'online', live: !!env.LIVE_ROOMS });
    if (method === 'GET' && path === '/api/config') return json({ success: true, version: VERSION, config: { startingChips: REWARD, tableTotalChips: 3800, blinds: { small: 5, big: 10 }, gameModes: ['holdem', 'omaha'], monetization: false, avatarCount: 7, voice: !!env.LIVE_ROOMS, live: !!env.LIVE_ROOMS } });
    const routes: Record<string, string> = { '/api/live': 'GET', '/api/auth/register': 'POST', '/api/auth/login': 'POST', '/api/auth/logout': 'POST', '/api/me': 'GET', '/api/profile/avatar': 'POST', '/api/rooms': 'GET', '/api/room': 'GET', '/api/rooms/create': 'POST', '/api/rooms/join': 'POST', '/api/rooms/leave': 'POST', '/api/game': 'GET', '/api/game/start': 'POST', '/api/game/action': 'POST', '/api/game/next': 'POST', '/api/game/stop': 'POST', '/api/game/tick': 'POST' };
    if (!Object.hasOwn(routes, path)) return fail('Маршрут не найден.', 404);
    if (method !== routes[path]) return fail('Метод не поддерживается.', 405);
    if (!env.DB || !env.PASSWORD_PEPPER || env.PASSWORD_PEPPER.length < 32 || !env.CLUB_INVITE || env.CLUB_INVITE.length < 16) return fail('Сервер ещё не настроен.', 503);
    const now = Date.now();
    try {
      if (path === '/api/live') {
        if (!env.LIVE_ROOMS) return fail('Синхронизация не настроена.',503);
        if (request.headers.get('Upgrade')?.toLowerCase()!=='websocket') return fail('Требуется WebSocket.',426);
        const current=await session(request,env.DB,now);
        if(!current)return fail('Сессия истекла. Войдите снова.',401);
        const own=await membership(env.DB,current.user.id);
        const roomId=new URL(request.url).searchParams.get('room_id');
        if(!own||roomId!==own.room_id)return fail('Вы не участник этой комнаты.',403);
        const stub=env.LIVE_ROOMS.get(env.LIVE_ROOMS.idFromName(own.room_id));
        // Never forward the bearer token or any caller-supplied identity headers.
        return await stub.fetch('https://room.internal/connect', {headers:{
          Upgrade:'websocket','X-Raise-Room':own.room_id,'X-Raise-User':current.user.id,
          'X-Raise-Session':current.hash,'X-Raise-Expiry':String(current.expiresAt),
        }});
      }
      if (path === '/api/game' || path.startsWith('/api/game/')) {
        const current = await session(request, env.DB, now);
        if (!current) return fail('Сессия истекла. Войдите снова.',401);
        return await gameRoute(request,env,current.user,path,now);
      }
      if (path.startsWith('/api/rooms') || path === '/api/room' || path === '/api/profile/avatar') {
        const current = await session(request, env.DB, now);
        if (!current) return fail('Сессия истекла. Войдите снова.', 401);
        return await roomRoute(request, env, current.user, path, now);
      }
      if (path === '/api/me' || path === '/api/auth/logout') {
        const current = await session(request, env.DB, now);
        if (!current) return fail('Сессия истекла. Войдите снова.', 401);
        if (path === '/api/me') return json({ success: true, user: current.user });
        const own=await membership(env.DB,current.user.id);
        await env.DB.prepare('DELETE FROM sessions WHERE token_hash = ?').bind(current.hash).run();
        if(own)await notifyRoom(env,own.room_id);
        return json({ success: true });
      }
      const ip = request.headers.get('CF-Connecting-IP') || 'local';
      if (!await limit(env.DB, 'ip:' + await digest(ip + env.PASSWORD_PEPPER), 30, now)) return fail('Слишком много попыток. Повторите позже.', 429);
      const body = await readBody(request);
      if (!body) return fail('Некорректный запрос.');
      const username = typeof body.username === 'string' ? body.username.trim().toLowerCase() : '';
      const password = typeof body.password === 'string' ? body.password : '';
      if (!/^[a-z0-9_]{3,24}$/.test(username) || password.length < 10 || password.length > 128) return fail('Логин: 3–24 латинских символа, цифры или _. Пароль: 10–128 символов.');
      if (!await limit(env.DB, 'user:' + await digest(username), 10, now)) return fail('Слишком много попыток. Повторите позже.', 429);
      const token = random(32);
      const tokenHash = await digest(token);
      const expires = now + SESSION_MS;
      if (path === '/api/auth/register') {
        if (typeof body.invite !== 'string' || body.invite.length > 128 || !equal(await digest(body.invite), await digest(env.CLUB_INVITE))) return fail('Неверный код приглашения.', 403);
        const exists = await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(username).first();
        if (exists) return fail('Этот логин уже занят.', 409);
        const id = crypto.randomUUID();
        const salt = random(16);
        const hash = await passwordHash(password, salt, env.PASSWORD_PEPPER);
        try {
          await env.DB.batch([
            env.DB.prepare('INSERT INTO users(id, username, password_hash, salt, balance, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(id, username, hash, salt, REWARD, now),
            env.DB.prepare('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(tokenHash, id, expires),
          ]);
        } catch (error) {
          if (await env.DB.prepare('SELECT id FROM users WHERE username = ?').bind(username).first()) return fail('Этот логин уже занят.', 409);
          throw error;
        }
        return json({ success: true, token, user: { id, username, balance: REWARD, avatar_id: 0 } }, 201);
      }
      const user = await env.DB.prepare('SELECT id, username, balance, password_hash, salt FROM users WHERE username = ?').bind(username).first<UserRow>();
      const candidate = await passwordHash(password, user?.salt ?? '00000000000000000000000000000000', env.PASSWORD_PEPPER);
      if (!user || !equal(candidate, user.password_hash)) return fail('Неверный логин или пароль.', 401);
      // D1 batch is atomic: token and reward are committed together.
      const results = await env.DB.batch([
        env.DB.prepare('DELETE FROM sessions WHERE user_id = ? AND expires_at <= ?').bind(user.id, now),
        env.DB.prepare('INSERT INTO sessions(token_hash, user_id, expires_at) VALUES (?, ?, ?)').bind(tokenHash, user.id, expires),
        env.DB.prepare('UPDATE users SET balance = balance + ? WHERE id = ?').bind(REWARD, user.id),
        env.DB.prepare('SELECT id, username, balance, COALESCE(portrait_id,avatar_id) AS avatar_id FROM users WHERE id = ?').bind(user.id),
      ]);
      const updated = results[3].results[0] as unknown as Player;
      return json({ success: true, token, user: player(updated) });
    } catch (error) {
      if (error instanceof Error && error.message.includes('poker_active')) return fail('Стол уже играет. Дождитесь окончания игровой сессии.',409);
      console.error('Raise Club API error', error instanceof Error ? error.name : 'unknown');
      return fail('Ошибка сервера. Повторите позже.', 500);
    }
  },
};

type RoomRow = { id: string; name: string; mode: 'holdem' | 'omaha'; capacity: number; count: number };
type Member = { id: string; username: string; avatar_id: number };
async function membership(db: D1Database, userId: string) {
  return db.prepare('SELECT room_id FROM room_members WHERE user_id = ?').bind(userId).first<{room_id: string}>();
}
async function currentRoom(db: D1Database, userId: string) {
  // Single SQL snapshot: membership, room and members are consistent.
  const rows = await db.prepare(`SELECT r.id AS room_id, r.name, r.mode, r.capacity, u.id, u.username, COALESCE(u.portrait_id,u.avatar_id) AS avatar_id
    FROM room_members own JOIN rooms r ON r.id=own.room_id JOIN room_members m ON m.room_id=r.id
    JOIN users u ON u.id=m.user_id WHERE own.user_id=? ORDER BY m.joined_at,m.user_id`).bind(userId).all<Member & {room_id:string;name:string;mode:RoomRow['mode'];capacity:number}>();
  const first = rows.results[0];
  if (!first) return null;
  return { id:first.room_id, name:first.name, mode:first.mode, capacity:first.capacity, members:rows.results.map(({id,username,avatar_id})=>({id,username,avatar_id})) };
}
async function roomRoute(request: Request, env: AuthEnv, user: Player, path: string, now: number): Promise<Response> {
  const db=env.DB;
  if (path === '/api/room') return json({success:true, room:await currentRoom(db,user.id)});
  if (path === '/api/rooms') {
    const mode = new URL(request.url).searchParams.get('mode');
    if (mode !== 'holdem' && mode !== 'omaha') return fail('Неизвестный режим.');
    const rooms = await db.prepare(`SELECT r.id,r.name,r.mode,r.capacity, (SELECT count(*) FROM room_members m WHERE m.room_id=r.id) AS count
      FROM rooms r WHERE r.mode=? AND NOT EXISTS(SELECT 1 FROM poker_games g WHERE g.room_id=r.id AND g.active=1) ORDER BY r.created_at DESC LIMIT 50`).bind(mode).all<RoomRow>();
    return json({success:true, rooms:rooms.results, room:await currentRoom(db,user.id)});
  }
  if (path === '/api/rooms/leave') {
    const own = await membership(db,user.id);
    if (own) await db.batch([
      db.prepare('DELETE FROM room_members WHERE user_id=? AND room_id=?').bind(user.id,own.room_id),
      db.prepare('DELETE FROM rooms WHERE id=? AND NOT EXISTS(SELECT 1 FROM room_members WHERE room_id=?)').bind(own.room_id,own.room_id),
    ]);
    if(own)await notifyRoom(env,own.room_id);
    return json({success:true});
  }
  const body = await readBody(request);
  if (!body) return fail('Некорректный запрос.');
  if (path === '/api/profile/avatar') {
    const id = body.avatar_id;
    if (typeof id !== 'number' || !Number.isInteger(id) || id<0 || id>6) return fail('Неизвестный аватар.');
    const updated = await db.prepare('UPDATE users SET portrait_id=? WHERE id=? RETURNING id,username,balance,COALESCE(portrait_id,avatar_id) AS avatar_id').bind(id,user.id).first<Player>();
    const own=await membership(db,user.id);
    if(own)await notifyRoom(env,own.room_id);
    return json({success:true,user:updated});
  }
  if (path === '/api/rooms/create') {
    const name=typeof body.name==='string'?body.name.trim():'';
    const mode=body.mode, capacity=body.capacity;
    if (name.length<2 || name.length>32 || /[\u0000-\u001f\u007f]/.test(name) || (mode!=='holdem' && mode!=='omaha') || typeof capacity!=='number' || !Number.isInteger(capacity) || capacity<2 || capacity>6) return fail('Название: 2–32 символа. Мест: 2–6.');
    if (await membership(db,user.id)) return fail('Сначала покиньте текущую комнату.',409);
    const id=crypto.randomUUID();
    try {
      await db.batch([
        db.prepare('INSERT INTO rooms(id,name,mode,capacity,created_at) VALUES(?,?,?,?,?)').bind(id,name,mode,capacity,now),
        db.prepare('INSERT INTO room_members(user_id,room_id,joined_at) VALUES(?,?,?)').bind(user.id,id,now),
      ]);
    } catch(e) { if (await membership(db,user.id)) return fail('Вы уже в комнате.',409); throw e; }
    await notifyRoom(env,id);
    return json({success:true,room:await currentRoom(db,user.id)},201);
  }
  if (path === '/api/rooms/join') {
    const id=body.room_id;
    if(typeof id!=='string' || !/^[a-f0-9-]{36}$/.test(id)) return fail('Некорректная комната.');
    // One atomic statement, capacity checked at write time. PK prevents double seating.
    const joined=await db.prepare(`INSERT INTO room_members(user_id,room_id,joined_at)
      SELECT ?,r.id,? FROM rooms r WHERE r.id=? AND NOT EXISTS(SELECT 1 FROM poker_games g WHERE g.room_id=r.id AND g.active=1) AND (SELECT count(*) FROM room_members WHERE room_id=r.id)<r.capacity
      ON CONFLICT(user_id) DO NOTHING RETURNING room_id`).bind(user.id,now,id).first<{room_id:string}>();
    const room=await currentRoom(db,user.id);
    if (!joined && room?.id!==id) return fail(room?'Сначала покиньте текущую комнату.':'Комната заполнена или закрыта.',409);
    if(joined)await notifyRoom(env,id);
    return json({success:true,room});
  }
  return fail('Маршрут не найден.',404);
}


type GameRow={id:string; version:number; active:number; state:string};
async function gameRoute(request:Request,env:AuthEnv,user:Player,path:string,now:number){
  const db=env.DB;
  const room=await currentRoom(db,user.id);
  if(!room)return fail('Сначала войдите в комнату.',409);
  const row=await db.prepare('SELECT id,version,active,state FROM poker_games WHERE room_id=? ORDER BY active DESC,created_at DESC,rowid DESC LIMIT 1').bind(room.id).first<GameRow>();
  const g:Game|null=row?JSON.parse(row.state):null;
  const visible=g&&g.players.some(p=>p.id===user.id)?g:null;
  if(path==='/api/game')return json({success:true,game:visible?gameForMember(visible,user.id,row!.version,room.members):null});
  const body=await readBody(request);if(!body)return fail('Некорректный запрос.');
  if(body.room_id!==room.id)return fail('Комната изменилась. Восстанавливаем синхронизацию.',409);
  if(path==='/api/game/start'){
    if(row?.active)return fail('Игра уже началась. Восстанавливаем синхронизацию.',409);
    if((body.game_id??null)!==(visible?.id??null))return fail('Стол изменился. Восстанавливаем синхронизацию.',409);
    if(room.members.length<2)return fail('Нужно не менее двух игроков.',409);
    const game=createGame(crypto.randomUUID(),room.members,now,room.mode);
    try {await db.prepare('INSERT INTO poker_games(id,room_id,version,active,state,created_at) VALUES(?,?,1,1,?,?)').bind(game.id,room.id,JSON.stringify(game),now).run();}
    catch(e){if(e instanceof Error&&/poker_roster_or_balance|UNIQUE constraint/i.test(e.message))return fail('Состав стола изменился, игра уже началась или не хватает фишек у участника.',409);throw e;}
    const live=await notifyRoom(env,room.id);
    return json({success:true,game:gameForMember(game,user.id,1,room.members),live},201);
  }
  if(!row||!g||!visible||!row.active)return fail('Нет активной игры.',409);
  if(body.game_id!==g.id||body.version!==row.version)return fail('Состояние изменилось. Восстанавливаем синхронизацию.',409);
  try {
    if(path==='/api/game/tick'){if(!expire(g,now))return json({success:true,game:gameForMember(g,user.id,row.version,room.members)});}
    else if(path==='/api/game/action'){
      if(g.actor>=0&&now>=g.deadline)return fail('Время хода истекло. Восстанавливаем синхронизацию.',409);
      act(g,user.id,String(body.action??''),body.amount,now);
    }else if(path==='/api/game/next')nextHand(g,now);
    else if(path==='/api/game/stop'){if(g.phase!=='between')return fail('Сначала завершите текущую раздачу.',409);g.phase='ended';}
    else return fail('Маршрут не найден.',404);
  }catch(e){return fail(e instanceof Error?e.message:'Недопустимое действие.',409);}
  const updated=await db.prepare('UPDATE poker_games SET state=?,active=?,version=version+1 WHERE id=? AND version=? AND active=1 RETURNING version').bind(JSON.stringify(g),g.phase==='ended'?0:1,g.id,row.version).first<{version:number}>();
  if(!updated)return fail('Состояние изменилось. Восстанавливаем синхронизацию.',409);
  const live=await notifyRoom(env,room.id);
  return json({success:true,game:gameForMember(g,user.id,updated.version,room.members),live});
}
