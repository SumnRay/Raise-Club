import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Animated, BackHandler, ScrollView, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { api, ApiError, type Player } from './api';
import { theme } from './theme';
import { PlayingCard } from './PlayingCard';
import { DealRow } from './DealRow';
import { Avatar, AvatarPicker, normalizeAvatar } from './Avatars';
import { Appear, MotionPressable, useMotionReduced, useValuePulse } from './Motion';
import { useRoomLive } from './useRoomLive';
import {useVoiceCall,type VoiceView} from './useVoiceCall';
import type {VoiceMessage} from './voiceCore';
import type { LiveStatus } from './livePolicy';
export { Avatar } from './Avatars';
import { seatRails, tableLayout } from './tableLayout';
import { BetControls } from './BetControls';

export type Mode = 'holdem' | 'omaha';
type Member = { id: string; username: string; avatar_id: number };
type Room = { id: string; name: string; mode: Mode; capacity: number; members: Member[] };
type GameView = {id:string;version:number;hand:number;phase:string;players:{id:string;username:string;avatar_id:number;stack:number;street:number;committed:number;folded:boolean;dealer:boolean;hole:string[];cardCount:number}[];board:string[];pot:number;small:number;big:number;actor:string|null;deadline:number;result:{id:string;amount:number}[];legal:{call:number;min:number;max:number;canRaise:boolean}|null};
type RoomSummary = Omit<Room, 'members'> & {count:number};
const {colors,fonts,radius}=theme;
const modeName = (mode:Mode) => mode==='holdem' ? 'Texas Hold’em' : 'Omaha NL';
function Button({label,onPress,disabled=false,secondary=false}:{label:string;onPress:()=>void;disabled?:boolean;secondary?:boolean}) {
  return <MotionPressable accessibilityRole="button" accessibilityState={{disabled}} disabled={disabled} onPress={onPress} style={[s.button,secondary&&s.secondary]}><Text style={s.buttonText}>{label}</Text></MotionPressable>;
}
function useBack(onBack:()=>void) {
  useEffect(()=>{const sub=BackHandler.addEventListener('hardwareBackPress',()=>{onBack();return true;});return()=>sub.remove();},[onBack]);
}
export function ProfileScreen({token,user,onBack,onSaved}:{token:string;user:Player;onBack:()=>void;onSaved:(user:Player)=>void}) {
  const [chosen,setChosen]=useState(normalizeAvatar(user.avatar_id)), [busy,setBusy]=useState(false), [error,setError]=useState('');
  const lock=useRef(false); useBack(()=>{if(!lock.current)onBack();});
  async function save(){
    if(lock.current)return;lock.current=true;setBusy(true);setError('');
    try {
      if(chosen!==normalizeAvatar(user.avatar_id)){
        const result=await api<{user:Player}>('/api/profile/avatar','POST',{avatar_id:chosen},token);
        onSaved(result.user);
      }
      onBack();
    }catch(e){setError(message(e));}finally{lock.current=false;setBusy(false);}
  }
  return <SafeAreaView style={s.page}><StatusBar style="light"/>
    <ScrollView contentContainerStyle={s.body}>
      <Button label="В меню" secondary onPress={onBack} disabled={busy}/>
      <Appear><Text style={s.heading}>Выбор аватара</Text>
        <View style={{alignItems:'center',gap:6,paddingVertical:8}}>
          <Avatar name={user.username} id={chosen} size={100}/>
          <Text style={s.title}>{user.username}</Text>
        </View>
      </Appear>
      <Appear delay={55}><AvatarPicker chosen={chosen} onChoose={setChosen} disabled={busy}/></Appear>
      {!!error&&<Text style={s.error}>{error}</Text>}
      <Appear delay={100}><Button label={busy?'Сохранение…':'Сохранить аватар'} onPress={()=>void save()} disabled={busy}/></Appear>
    </ScrollView>
  </SafeAreaView>;
}
function message(e:unknown){return e instanceof Error?e.message:'Ошибка подключения.';}
export function RoomsScreen({token,user,mode,onBack}:{token:string;user:Player;mode:Mode;onBack:()=>void}) {
  const [rooms,setRooms]=useState<RoomSummary[]>([]), [room,setRoom]=useState<Room|null>(null), [busy,setBusy]=useState(false), [error,setError]=useState('');
  const [game,setGame]=useState<GameView|null>(null);
  const [creating,setCreating]=useState(false), [name,setName]=useState(''), [capacity,setCapacity]=useState(6);
  const [awaiting,setAwaiting]=useState(false);
  const [clockOffset,setClockOffset]=useState(0);
  const lock=useRef(false), mounted=useRef(false), snapshotSerial=useRef(0);
  const watchdog=useRef<ReturnType<typeof setTimeout>|null>(null);
  const recovering=useRef(false);
  function clearWatchdog(){if(watchdog.current){clearTimeout(watchdog.current);watchdog.current=null;}}
  const receiveVoice=useRef<(m:VoiceMessage)=>void>(()=>{});
  const {status,reconnect,sendVoice,requestSnapshot}=useRoomLive<Room,GameView>(room?.id??null,token,snapshot=>{
    snapshotSerial.current++;clearWatchdog();
    if(recovering.current){recovering.current=false;setError('');}
    if(typeof snapshot.serverNow==='number'&&Number.isFinite(snapshot.serverNow))setClockOffset(snapshot.serverNow-Date.now());
    setRoom(snapshot.room);setGame(snapshot.game);setAwaiting(false);
  },m=>receiveVoice.current(m));
  const voice=useVoiceCall(room?.id??null,token,status,sendVoice);
  receiveVoice.current=voice.receive;
  const connected=status==='online';
  useBack(()=>{if(!lock.current)onBack();});
  async function action(fn:()=>Promise<void>){
    if(lock.current)return;lock.current=true;setBusy(true);setError('');
    try{await fn();}catch(e){if(mounted.current)setError(message(e));}
    finally{lock.current=false;if(mounted.current)setBusy(false);}
  }
  async function list(){
    const data=await api<{rooms:RoomSummary[];room:Room|null}>(`/api/rooms?mode=${mode}`,'GET',undefined,token);
    if(mounted.current){setRooms(data.rooms);setRoom(data.room);setGame(null);}
  }
  useEffect(()=>{
    mounted.current=true;void action(list);
    return()=>{mounted.current=false;clearWatchdog();};
  },[mode,token]);
  const create=()=>action(async()=>{
    const result=await api<{room:Room|null}>('/api/rooms/create','POST',{name:name.trim(),mode,capacity},token);
    if(mounted.current){setRoom(result.room);setGame(null);setCreating(false);}
  });
  const join=(id:string)=>action(async()=>{
    const result=await api<{room:Room|null}>('/api/rooms/join','POST',{room_id:id},token);
    if(mounted.current){setRoom(result.room);setGame(null);}
  });
  const leave=()=>action(async()=>{
    await api('/api/rooms/leave','POST',undefined,token);
    if(mounted.current){setRoom(null);setGame(null);setAwaiting(false);recovering.current=false;clearWatchdog();await list();}
  });
  const refresh=()=>room?reconnect():void action(list);
  // Recovery is read-only and uses the existing socket. Do not hang up a healthy call.
  function recoverSnapshot(){
    recovering.current=true;setAwaiting(true);clearWatchdog();
    const before=snapshotSerial.current;
    if(!requestSnapshot()){reconnect();return;}
    watchdog.current=setTimeout(()=>{if(mounted.current&&snapshotSerial.current===before)reconnect();},6000);
  }
  const gameAction=(kind:string,move?:string,amount?:number)=>action(async()=>{
    if(!room||!connected||awaiting)return;
    const before=snapshotSerial.current;
    try{
      const data=await api<{game:GameView;live?:boolean}>(`/api/game/${kind}`,'POST',{room_id:room.id,game_id:game?.id??null,version:game?.version,action:move,amount},token);
      if(!mounted.current)return;
      // The WebSocket is the sole source of visual game state. Avoid HTTP/WS ordering races.
      if(snapshotSerial.current===before){
        setAwaiting(true);
        if(data.live===false)recoverSnapshot();
        else{
          clearWatchdog();watchdog.current=setTimeout(()=>{if(mounted.current&&snapshotSerial.current===before)recoverSnapshot();},2500);
        }
      }
    }catch(e){
      if(mounted.current&&e instanceof ApiError&&(e.status===409||e.uncertain||e.status===0)){
        setError(e.status===409?'Ход или состояние стола изменились. Синхронизация…':'Ответ на ход не получен. Сверяем состояние стола…');
        recoverSnapshot();
        return;
      }
      throw e;
    }
  });
  if(room)return <Appear variant="screen" style={s.page}><Table game={game} onGame={(kind,move,amount)=>void gameAction(kind,move,amount)} room={room} user={user}
    voice={voice} busy={busy||awaiting} clockOffset={clockOffset} status={status} error={error} onBack={()=>{voice.leave();onBack();}} onReconnect={()=>{voice.leave();reconnect();}} onLeave={()=>{voice.leave();void leave();}}/></Appear>;
  return <SafeAreaView style={s.page}><StatusBar style="light"/><ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
    <View style={s.toolbar}><Button label="В меню" secondary onPress={onBack} disabled={busy}/><Button label="Обновить" secondary onPress={()=>void refresh()} disabled={busy}/></View>
    <Text style={s.heading}>{modeName(mode)}</Text><Text style={s.muted}>Игровые комнаты клуба · Блайнды 5 / 10</Text>
    <Button label={creating?'Отменить создание':'Создать комнату'} onPress={()=>setCreating(!creating)} disabled={busy}/>
    {creating&&<Appear style={s.form}><Text style={s.title}>Название стола</Text><TextInput value={name} onChangeText={setName} maxLength={32} editable={!busy} placeholder="Например: Вечерний клуб" placeholderTextColor={colors.muted} style={s.input}/><Text style={s.muted}>Количество мест</Text><View style={s.toolbar}>{[2,3,4,5,6].map(n=><MotionPressable key={n} accessibilityRole="radio" accessibilityState={{checked:capacity===n}} disabled={busy} onPress={()=>setCapacity(n)} style={[s.number,capacity===n&&{borderColor:colors.gold,backgroundColor:colors.emerald}]}><Text style={s.gold}>{n}</Text></MotionPressable>)}</View><Button label="Открыть стол" onPress={()=>void create()} disabled={busy||name.trim().length<2}/></Appear>}
    {!!error&&<Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text>}
    {busy&&<><View style={s.skeleton}/><ActivityIndicator color={colors.gold}/></>}
    <Text style={s.title}>Доступные столы</Text>
    {!busy&&!rooms.length&&<Text style={s.muted}>Комнат пока нет. Создайте первую или обновите список.</Text>}
    {rooms.map(r=><View key={r.id} style={s.listRow}><View style={{flex:1,minWidth:0}}><Text style={s.text} numberOfLines={2}>{r.name}</Text><Text style={s.muted}>{r.count} / {r.capacity} мест</Text></View><Button label={r.count>=r.capacity?'Занято':'Войти'} disabled={busy||r.count>=r.capacity} onPress={()=>void join(r.id)}/></View>)}
    {mode==='omaha' ? <Text style={s.muted}>Omaha High · No Limit · ровно 2 карты из руки и 3 со стола</Text> : null}
  </ScrollView></SafeAreaView>;
}
const s=StyleSheet.create({
  page:{flex:1,backgroundColor:colors.background},body:{padding:20,gap:14,width:'100%',maxWidth:720,alignSelf:'center'},tableBody:{paddingHorizontal:12,paddingVertical:12,gap:8,flexGrow:1},toolbar:{flexDirection:'row',alignItems:'center',justifyContent:'space-between',gap:8,flexWrap:'wrap'},heading:{fontFamily:fonts.display,color:colors.gold,fontSize:30,fontWeight:'700'},title:{fontFamily:fonts.display,color:colors.text,fontSize:19,fontWeight:'700'},text:{color:colors.text,fontSize:16},muted:{color:colors.muted,fontSize:12,lineHeight:17},gold:{color:colors.gold,fontSize:13,fontWeight:'600'},error:{color:'#F18C97',fontSize:14},button:{minHeight:44,paddingHorizontal:13,paddingVertical:10,backgroundColor:colors.emerald,borderWidth:1,borderColor:colors.gold,borderRadius:radius.control,alignItems:'center',justifyContent:'center'},secondary:{backgroundColor:colors.background,borderColor:colors.line},buttonText:{color:colors.gold,fontSize:13,fontWeight:'600'},listRow:{flexDirection:'row',alignItems:'center',gap:12,paddingVertical:12,borderBottomWidth:StyleSheet.hairlineWidth,borderBottomColor:colors.line},form:{gap:10,paddingVertical:12,borderBottomWidth:1,borderColor:colors.line},input:{minHeight:48,color:colors.text,borderWidth:1,borderColor:colors.line,backgroundColor:colors.surface,paddingHorizontal:12,borderRadius:radius.control,fontSize:16},number:{minWidth:44,minHeight:44,borderWidth:1,borderColor:colors.line,borderRadius:radius.control,alignItems:'center',justifyContent:'center'},skeleton:{height:20,backgroundColor:colors.surface,width:'55%'},
});

type TableProps = {
  room: Room; user: Player; voice:VoiceView; game: GameView | null; busy: boolean; error: string; status:LiveStatus; clockOffset:number;
  onBack: () => void; onReconnect: () => void; onLeave: () => void;
  onGame: (kind: string, move?: string, amount?: number) => void;
};
type GamePlayer = GameView['players'][number];

const phaseNames: Record<string, string> = {
  preflop: 'Префлоп', flop: 'Флоп', turn: 'Тёрн', river: 'Ривер',
  between: 'Раздача завершена', ended: 'Сессия завершена',
};

function Seat({ member, player, isHero, acting, active, stack, estimated }: {
  member?: Member; player?: GamePlayer; isHero: boolean; acting: boolean;
  active: boolean; stack: number | null; estimated: boolean;
}) {
  const turnScale=useValuePulse(acting,acting&&!!member,1.025);
  if (!member) {
    return (
      <View style={[tableStyles.seat, tableStyles.vacant]}>
        <View style={tableStyles.emptyAvatar} />
        <Text style={tableStyles.seatCaption} numberOfLines={1}>Свободно</Text>
      </View>
    );
  }
  const role = active && player
    ? player.folded ? 'Fold' : player.stack === 0 ? 'All-in' : player.dealer ? 'Dealer' : ''
    : '';
  return (
    <Animated.View
      accessible
      accessibilityLabel={member.username + (isHero ? ', вы' : '') + (stack === null ? ', ожидание' : ', фишек ' + stack) + (role ? ', ' + role : '') + (acting ? ', ход' : '')}
      style={[tableStyles.seat, isHero && tableStyles.heroSeat, acting && tableStyles.actingSeat,{transform:[{scale:turnScale}]}]}
    >
      <View style={tableStyles.identity}>
        <Avatar name={member.username} id={member.avatar_id} size={27} />
        <View style={tableStyles.identityText}>
          <Text style={[tableStyles.seatName, (isHero || acting) && { color: colors.gold }]} numberOfLines={1} ellipsizeMode="tail">
            {member.username}
          </Text>
          <Text style={tableStyles.seatCaption} numberOfLines={1}>
            {stack === null ? 'Ожидание' : (estimated ? '≈ ' : '') + String(stack)}
            {active && player && player.street > 0 ? ' · ' + player.street : ''}
          </Text>
        </View>
      </View>
      <Text style={[tableStyles.role, acting && { color: colors.gold }]} numberOfLines={1}>
        {acting ? 'Ход' : ''}{acting && (role || isHero) ? ' · ' : ''}{role}{role && isHero ? ' · ' : ''}{isHero ? 'Вы' : ''}
      </Text>
    </Animated.View>
  );
}

function VoicePanel({voice,connected}:{voice:VoiceView;connected:boolean}){
  return <View style={{gap:5,paddingTop:7,borderTopWidth:StyleSheet.hairlineWidth,borderColor:colors.line}}>
    {!voice.available ? <Text style={s.muted}>Голосовой чат · нужна нативная сборка</Text> :
      voice.phase==='idle' ? <Button label="Войти в голосовой чат" secondary disabled={!connected} onPress={voice.join}/> :
      <><Text style={s.gold}>{voice.phase==='joining'?'Подключение к звонку…':`Звонок · ${voice.members} чел. · связь ${voice.connected}/${Math.max(0,voice.members-1)}`}</Text>
        <View style={{flexDirection:'row',flexWrap:'wrap',gap:6}}>
          {voice.phase==='joined'?<Button label={voice.muted?'Вкл. микрофон':'Выкл. микрофон'} secondary onPress={voice.mute}/>:null}
          {voice.phase==='joined'&&voice.speakerAvailable?<Button label={voice.speaker?'Динамик: вкл.':'Динамик: выкл.'} secondary onPress={voice.toggleSpeaker}/>:null}
          <Button label="Выйти из звонка" secondary onPress={voice.leave}/>
        </View></>}
    {voice.phase==='joined'&&!voice.speakerAvailable?<Text style={s.muted}>Громкая связь требует новой сборки приложения.</Text>:null}
    {voice.routeError.length>0?<Text style={s.muted}>{voice.routeError}</Text>:null}
    {voice.error.length>0?<Text style={s.error} accessibilityLiveRegion="polite">{voice.error}</Text>:null}
  </View>;
}

function Table({ room, user, voice, busy, error, onBack, onReconnect, onLeave, game, onGame, status, clockOffset }: TableProps) {
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const [measured, setMeasured] = useState<{ width: number; landscape: boolean } | null>(null);
  const contentWidth = measured?.landscape === landscape ? measured.width : Math.max(1, width - 32);
  const layout = tableLayout(contentWidth, landscape);
  const reduceMotion = useMotionReduced();
  const handKey = game ? game.id + ':' + game.hand : null;
  const potScale=useValuePulse(game?.pot??0,!!game);
  const [dragging, setDragging] = useState(false);
  const [now, setNow] = useState(Date.now()+clockOffset);

  useEffect(() => {
    setDragging(false);
    setNow(Date.now()+clockOffset);
  }, [game?.id, game?.version, clockOffset]);
  useEffect(() => {
    if (!game?.actor) return;
    const timer = setInterval(() => setNow(Date.now()+clockOffset), 1000);
    return () => clearInterval(timer);
  }, [game?.actor, game?.deadline, clockOffset]);

  const hero = game?.players.find(p => p.id === user.id);
  const ownCards = hero?.hole ?? [];
  const active = game !== null && game.phase !== 'ended';
  const legal = game?.legal ?? null;
  const expired = !!game?.actor && now >= game.deadline;
  const roster = active && game ? game.players : room.members;
  const own = roster.findIndex(m => m.id === user.id);
  const members = own < 0 ? roster : [...roster.slice(own), ...roster.slice(0, own)];
  const seatCount = active ? members.length : room.capacity;
  const rails = seatRails(seatCount);

  function stack(member: Member): number | null {
    if (game) {
      const current = game.players.find(p => p.id === member.id);
      if (current) return current.stack;
    }
    const index = room.members.findIndex(m => m.id === member.id);
    const n = room.members.length;
    return n >= 2 ? Math.floor(3800 / n) + (index < 3800 % n ? 1 : 0) : null;
  }

  function renderRail(indices: (number | null)[]) {
    return (
      <View style={tableStyles.rail}>
        {indices.map((index, i) => {
          if (index === null) return <View key={'spacer-' + i} style={tableStyles.spacer} />;
          const member = members[index];
          const player = game?.players.find(p => p.id === member?.id);
          return (
            <Seat
              key={member?.id ?? 'empty-' + index}
              member={member}
              player={player}
              isHero={member?.id === user.id}
              acting={member !== undefined && member.id === game?.actor}
              active={active}
              stack={member ? stack(member) : null}
              estimated={player === undefined}
            />
          );
        })}
      </View>
    );
  }

  const connected=status==='online';
  const actionDisabled = busy || expired || !connected;

  return (
    <SafeAreaView style={s.page}>
      <StatusBar style="light" />
      <ScrollView
        keyboardShouldPersistTaps="handled"
        scrollEnabled={!dragging}
        contentContainerStyle={tableStyles.scroll}
      >
        <View style={tableStyles.header}>
          <Button label="В меню" secondary onPress={onBack} />
          <View style={tableStyles.roomTitle}>
            <Text style={s.title} numberOfLines={1}>{room.name}</Text>
            <Text style={s.muted} numberOfLines={1}>{modeName(room.mode)} · {room.members.length}/{room.capacity}</Text>
          </View>
          <View style={tableStyles.connection}>
            <View style={tableStyles.connectionRow}><View style={[tableStyles.dot,{backgroundColor:connected?'#78B891':'#C5A568'}]}/>
              <Text style={s.muted}>{connected?'В сети':status==='expired'?'Сессия истекла':status==='replaced'?'Другой вход':'Соединение…'}</Text>
            </View>
            {!connected ? <MotionPressable accessibilityRole="button" onPress={onReconnect} style={tableStyles.retry}><Text style={s.gold}>Повторить</Text></MotionPressable> : null}
          </View>
        </View>

        <View
          onLayout={event => {
            const nextWidth = Math.floor(event.nativeEvent.layout.width);
            setMeasured(prev => prev?.width === nextWidth && prev.landscape === landscape
              ? prev : { width: nextWidth, landscape });
          }}
          style={tableStyles.measure}
        >
          <View style={[tableStyles.main, layout.wide && tableStyles.mainWide]}>
            <View style={layout.wide ? { flex: 1, minWidth: 0 } : { width: '100%' }}>
              <View style={tableStyles.arena}>
                {renderRail(rails.top)}
                <View style={[tableStyles.felt, layout.wide && tableStyles.feltWide]}>
                  <Text style={tableStyles.brand} numberOfLines={1}>RAISE CLUB</Text>
                  <Animated.Text style={[tableStyles.pot,{transform:[{scale:potScale}]}]} numberOfLines={1}>Банк: {game?.pot ?? 0}</Animated.Text>
                  <DealRow handKey={handKey} cards={game?.board ?? []} fixedSlots={5}
                    width={layout.boardCardWidth} reduceMotion={reduceMotion} />
                  <Text style={tableStyles.blinds} numberOfLines={1}>Блайнды {game?.small ?? 5} / {game?.big ?? 10}</Text>
                </View>
                {renderRail(rails.bottom)}
              </View>
            </View>

            <View style={[tableStyles.controls, layout.wide ? { width: layout.sideWidth } : { width: '100%' }]}>
              <>
                  {game ? (
                    <View style={tableStyles.status}>
                      <Text style={s.gold}>Раздача {game.hand} · {phaseNames[game.phase] ?? game.phase}</Text>
                      {game.actor ? (
                        <Text style={[s.muted, game.actor === user.id && { color: colors.gold }]}>
                          {game.actor === user.id ? 'Ваш ход' : 'Ход: ' + (game.players.find(p => p.id === game.actor)?.username ?? '')}
                          {' · '}{Math.max(0, Math.ceil((game.deadline - now) / 1000))} с
                        </Text>
                      ) : null}
                    </View>
                  ) : null}

                  <DealRow handKey={handKey} cards={ownCards}
                    width={layout.holeCardWidth} reduceMotion={reduceMotion} />

                  {legal && game ? (
                    <BetControls legal={legal} street={hero?.street ?? 0} pot={game.pot} big={game.big}
                      turnKey={game.id + ':' + game.version} disabled={actionDisabled}
                      onDrag={setDragging} onAction={(move, amount) => onGame('action', move, amount)} />
                  ) : null}

                  {game && game.result.length > 0 ? (
                    <Appear key={handKey??'result'} style={tableStyles.result}>
                      <Text style={s.title}>Результат раздачи</Text>
                      <Text style={s.muted}>Начислено из банка, включая возврат непокрытых ставок.</Text>
                      {game.result.map(r => (
                        <Text key={r.id} style={s.gold}>{game.players.find(p => p.id === r.id)?.username}: +{r.amount}</Text>
                      ))}
                      {game.players.filter(p => p.id !== user.id && p.hole.length > 0).map(p => (
                        <View key={p.id} style={tableStyles.resultCards}>
                          <Text style={s.text} numberOfLines={1}>{p.username}</Text>
                          <View style={tableStyles.revealedCards}>
                            {p.hole.map(card => <PlayingCard key={card} card={card} width={Math.min(48, layout.boardCardWidth)} />)}
                          </View>
                        </View>
                      ))}
                    </Appear>
                  ) : null}

                  {!active ? <Button label="Начать игру" onPress={() => onGame('start')} disabled={busy || !connected || room.members.length < 2} /> : null}
                  {game?.phase === 'between' ? (
                    <View style={tableStyles.actionRow}>
                      <Button label="Следующая раздача" onPress={() => onGame('next')} disabled={busy||!connected} />
                      <Button label="Завершить сессию" secondary onPress={() => onGame('stop')} disabled={busy||!connected} />
                    </View>
                  ) : null}
                  {expired ? <Text style={s.muted}>Время истекло. Ожидание серверного хода…</Text> : null}
</>

              <VoicePanel voice={voice} connected={connected} />
              {!active ? (
                <View style={tableStyles.footer}>
                  <Text style={s.gold}>Стол: 3 800 фишек</Text>
                  <Button label="Покинуть стол" onPress={onLeave} disabled={busy} />
                </View>
              ) : null}
              {busy ? <ActivityIndicator color={colors.gold} /> : null}
              {error.length > 0 ? <Text accessibilityLiveRegion="polite" style={s.error}>{error}</Text> : null}
              {!connected ? <Text style={s.muted}>{status==='expired'?'Вернитесь в меню и войдите повторно.':'Ставки временно недоступны до восстановления связи.'}</Text> : null}
            </View>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const tableStyles = StyleSheet.create({
  scroll: { paddingHorizontal: 12, paddingVertical: 8, flexGrow: 1, gap: 10 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 8, justifyContent: 'space-between' },
  roomTitle: { flex: 1, minWidth: 0, alignItems: 'center' },
  connection:{alignItems:'flex-end',gap:2,minWidth:66},
  connectionRow:{flexDirection:'row',alignItems:'center',gap:4},
  dot:{width:7,height:7,borderRadius:4},
  retry:{paddingVertical:6,paddingHorizontal:3},
  measure: { width: '100%' },
  main: { gap: 12 },
  mainWide: { flexDirection: 'row', alignItems: 'flex-start' },
  arena: { gap: 6, width: '100%' },
  rail: { flexDirection: 'row', justifyContent: 'center', alignItems: 'stretch', gap: 5 },
  spacer: { flex: 1, maxWidth: 150 },
  seat: {
    flex: 1, minWidth: 0, maxWidth: 150, minHeight: 55, padding: 4,
    borderWidth: 1, borderColor: colors.line, borderRadius: 4,
    backgroundColor: colors.surface, justifyContent: 'center', gap: 2,
  },
  heroSeat: { backgroundColor: '#142C20' },
  actingSeat: { borderColor: colors.gold },
  vacant: { alignItems: 'center', borderColor: '#253D32', backgroundColor: colors.background },
  emptyAvatar: { width: 23, height: 23, borderRadius: 12, borderWidth: 1, borderColor: colors.line },
  identity: { flexDirection: 'row', gap: 4, alignItems: 'center', minWidth: 0 },
  identityText: { flex: 1, minWidth: 0 },
  seatName: { color: colors.text, fontSize: 11, fontWeight: '700' },
  seatCaption: { color: colors.muted, fontSize: 10 },
  role: { color: colors.muted, fontSize: 10, textAlign: 'center', minHeight: 12 },
  felt: {
    width: '100%', backgroundColor: colors.emerald, borderWidth: 3, borderColor: '#9A8050',
    borderRadius: 42, paddingHorizontal: 10, paddingVertical: 10,
    alignItems: 'center', justifyContent: 'center', gap: 4, minHeight: 125,
  },
  feltWide: { borderRadius: 55, paddingVertical: 6 },
  brand: { fontFamily: fonts.display, color: '#B8AB79', fontSize: 11, fontWeight: '700', letterSpacing: 1 },
  pot: { color: colors.gold, fontSize: 14, fontWeight: '700' },
  blinds: { color: colors.muted, fontSize: 11 },
  controls: { gap: 5, minWidth: 0 },
  status: { gap: 2 },
  actionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 5, justifyContent: 'center' },
  result: { gap: 6, paddingVertical: 6, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.line },
  resultCards: { gap: 4 },
  revealedCards: { flexDirection: 'row', gap: 4 },
  footer: { gap: 6, alignItems: 'center' },
});
