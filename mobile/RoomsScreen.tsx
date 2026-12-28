import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Animated,
  Image,
  Modal,
  BackHandler,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { api, ApiError, type Player } from './api';
import { theme } from './theme';
import { PlayingCard, CardBack } from './PlayingCard';
import { DealRow } from './DealRow';
import { Avatar, AvatarPicker, normalizeAvatar } from './Avatars';
import { Appear, MotionPressable, useMotionReduced, useValuePulse } from './Motion';
import { useRoomLive } from './useRoomLive';
import { useVoiceCall, type VoiceView } from './useVoiceCall';
import type { VoiceMessage } from './voiceCore';
import type { LiveStatus } from './livePolicy';
export { Avatar } from './Avatars';
import { tableScene, type Box } from './tableLayout';
import { BetControls } from './BetControls';

export type Mode = 'holdem' | 'omaha';
type Member = { id: string; username: string; avatar_id: number };
type Room = { id: string; name: string; mode: Mode; capacity: number; members: Member[] };
type GameView = {
  id: string;
  version: number;
  hand: number;
  phase: string;
  players: {
    id: string;
    username: string;
    avatar_id: number;
    stack: number;
    street: number;
    committed: number;
    folded: boolean;
    dealer: boolean;
    hole: string[];
    cardCount: number;
  }[];
  board: string[];
  pot: number;
  small: number;
  big: number;
  actor: string | null;
  deadline: number;
  result: { id: string; amount: number }[];
  legal: { call: number; min: number; max: number; canRaise: boolean } | null;
};
type RoomSummary = Omit<Room, 'members'> & { count: number };
const { colors, fonts, radius } = theme;
const modeName = (mode: Mode) => (mode === 'holdem' ? 'Texas Hold’em' : 'Omaha NL');
function Button({
  label,
  onPress,
  disabled = false,
  secondary = false,
  compact = false,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  secondary?: boolean;
  compact?: boolean;
}) {
  return (
    <MotionPressable
      accessibilityRole="button"
      accessibilityState={{ disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        s.button,
        secondary && s.secondary,
        compact && { flex: 1, minWidth: 0, paddingHorizontal: 3, paddingVertical: 2 },
      ]}
    >
      <Text numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.72} style={s.buttonText}>
        {label}
      </Text>
    </MotionPressable>
  );
}
function useBack(onBack: () => void, enabled = true) {
  useEffect(() => {
    if (!enabled) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      onBack();
      return true;
    });
    return () => sub.remove();
  }, [onBack, enabled]);
}
export function ProfileScreen({
  token,
  user,
  onBack,
  onSaved,
}: {
  token: string;
  user: Player;
  onBack: () => void;
  onSaved: (user: Player) => void;
}) {
  const [chosen, setChosen] = useState(normalizeAvatar(user.avatar_id)),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const lock = useRef(false);
  useBack(() => {
    if (!lock.current) onBack();
  });
  async function save() {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      if (chosen !== normalizeAvatar(user.avatar_id)) {
        const result = await api<{ user: Player }>('/api/profile/avatar', 'POST', { avatar_id: chosen }, token);
        onSaved(result.user);
      }
      onBack();
    } catch (e) {
      setError(message(e));
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return (
    <SafeAreaView style={s.page}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={s.body}>
        <Button label="В меню" secondary onPress={onBack} disabled={busy} />
        <Appear>
          <Text style={s.heading}>Выбор аватара</Text>
          <View style={{ alignItems: 'center', gap: 6, paddingVertical: 8 }}>
            <Avatar name={user.username} id={chosen} size={100} />
            <Text style={s.title}>{user.username}</Text>
          </View>
        </Appear>
        <Appear delay={55}>
          <AvatarPicker chosen={chosen} onChoose={setChosen} disabled={busy} />
        </Appear>
        {!!error && <Text style={s.error}>{error}</Text>}
        <Appear delay={100}>
          <Button label={busy ? 'Сохранение…' : 'Сохранить аватар'} onPress={() => void save()} disabled={busy} />
        </Appear>
      </ScrollView>
    </SafeAreaView>
  );
}
function message(e: unknown) {
  return e instanceof Error ? e.message : 'Ошибка подключения.';
}
export function RoomsScreen({
  token,
  user,
  mode,
  onBack,
}: {
  token: string;
  user: Player;
  mode: Mode;
  onBack: () => void;
}) {
  const [rooms, setRooms] = useState<RoomSummary[]>([]),
    [room, setRoom] = useState<Room | null>(null),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('');
  const [game, setGame] = useState<GameView | null>(null);
  const [creating, setCreating] = useState(false),
    [name, setName] = useState(''),
    [capacity, setCapacity] = useState(6);
  const [awaiting, setAwaiting] = useState(false);
  const [clockOffset, setClockOffset] = useState(0);
  const lock = useRef(false),
    mounted = useRef(false),
    snapshotSerial = useRef(0);
  const watchdog = useRef<ReturnType<typeof setTimeout> | null>(null);
  const recovering = useRef(false);
  function clearWatchdog() {
    if (watchdog.current) {
      clearTimeout(watchdog.current);
      watchdog.current = null;
    }
  }
  const receiveVoice = useRef<(m: VoiceMessage) => void>(() => {});
  const { status, reconnect, sendVoice, requestSnapshot } = useRoomLive<Room, GameView>(
    room?.id ?? null,
    token,
    snapshot => {
      snapshotSerial.current++;
      clearWatchdog();
      if (recovering.current) {
        recovering.current = false;
        setError('');
      }
      if (typeof snapshot.serverNow === 'number' && Number.isFinite(snapshot.serverNow))
        setClockOffset(snapshot.serverNow - Date.now());
      setRoom(snapshot.room);
      setGame(snapshot.game);
      setAwaiting(false);
    },
    m => receiveVoice.current(m)
  );
  const voice = useVoiceCall(room?.id ?? null, token, status, sendVoice);
  receiveVoice.current = voice.receive;
  const connected = status === 'online';
  useBack(() => {
    if (!lock.current) onBack();
  }, !room);
  async function action(fn: () => Promise<void>) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setError('');
    try {
      await fn();
    } catch (e) {
      if (mounted.current) setError(message(e));
    } finally {
      lock.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function list() {
    const data = await api<{ rooms: RoomSummary[]; room: Room | null }>(
      `/api/rooms?mode=${mode}`,
      'GET',
      undefined,
      token
    );
    if (mounted.current) {
      setRooms(data.rooms);
      setRoom(data.room);
      setGame(null);
    }
  }
  useEffect(() => {
    mounted.current = true;
    void action(list);
    return () => {
      mounted.current = false;
      clearWatchdog();
    };
  }, [mode, token]);
  const create = () =>
    action(async () => {
      const result = await api<{ room: Room | null }>(
        '/api/rooms/create',
        'POST',
        { name: name.trim(), mode, capacity },
        token
      );
      if (mounted.current) {
        setRoom(result.room);
        setGame(null);
        setCreating(false);
      }
    });
  const join = (id: string) =>
    action(async () => {
      const result = await api<{ room: Room | null }>('/api/rooms/join', 'POST', { room_id: id }, token);
      if (mounted.current) {
        setRoom(result.room);
        setGame(null);
      }
    });
  const leave = () =>
    action(async () => {
      await api('/api/rooms/leave', 'POST', undefined, token);
      if (mounted.current) {
        setRoom(null);
        setGame(null);
        setAwaiting(false);
        recovering.current = false;
        clearWatchdog();
        await list();
      }
    });
  const refresh = () => (room ? reconnect() : void action(list));
  // Recovery is read-only and uses the existing socket. Do not hang up a healthy call.
  function recoverSnapshot() {
    recovering.current = true;
    setAwaiting(true);
    clearWatchdog();
    const before = snapshotSerial.current;
    if (!requestSnapshot()) {
      reconnect();
      return;
    }
    watchdog.current = setTimeout(() => {
      if (mounted.current && snapshotSerial.current === before) reconnect();
    }, 6000);
  }
  const gameAction = (kind: string, move?: string, amount?: number) =>
    action(async () => {
      if (!room || !connected || awaiting) return;
      const before = snapshotSerial.current;
      try {
        const data = await api<{ game: GameView; live?: boolean }>(
          `/api/game/${kind}`,
          'POST',
          { room_id: room.id, game_id: game?.id ?? null, version: game?.version, action: move, amount },
          token
        );
        if (!mounted.current) return;
        // The WebSocket is the sole source of visual game state. Avoid HTTP/WS ordering races.
        if (snapshotSerial.current === before) {
          setAwaiting(true);
          if (data.live === false) recoverSnapshot();
          else {
            clearWatchdog();
            watchdog.current = setTimeout(() => {
              if (mounted.current && snapshotSerial.current === before) recoverSnapshot();
            }, 2500);
          }
        }
      } catch (e) {
        if (mounted.current && e instanceof ApiError && (e.status === 409 || e.uncertain || e.status === 0)) {
          setError(
            e.status === 409
              ? 'Ход или состояние стола изменились. Синхронизация…'
              : 'Ответ на ход не получен. Сверяем состояние стола…'
          );
          recoverSnapshot();
          return;
        }
        throw e;
      }
    });
  if (room)
    return (
      <Appear variant="screen" style={s.page}>
        <Table
          game={game}
          onGame={(kind, move, amount) => void gameAction(kind, move, amount)}
          room={room}
          user={user}
          voice={voice}
          busy={busy || awaiting}
          clockOffset={clockOffset}
          status={status}
          error={error}
          onBack={() => {
            voice.leave();
            onBack();
          }}
          onReconnect={() => {
            voice.leave();
            reconnect();
          }}
          onLeave={() => {
            voice.leave();
            void leave();
          }}
        />
      </Appear>
    );
  return (
    <SafeAreaView style={s.page}>
      <StatusBar style="light" />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.body}>
        <View style={s.toolbar}>
          <Button label="В меню" secondary onPress={onBack} disabled={busy} />
          <Button label="Обновить" secondary onPress={() => void refresh()} disabled={busy} />
        </View>
        <Text style={s.heading}>{modeName(mode)}</Text>
        <Text style={s.muted}>Игровые комнаты клуба · Блайнды 5 / 10</Text>
        <Button
          label={creating ? 'Отменить создание' : 'Создать комнату'}
          onPress={() => setCreating(!creating)}
          disabled={busy}
        />
        {creating && (
          <Appear style={s.form}>
            <Text style={s.title}>Название стола</Text>
            <TextInput
              value={name}
              onChangeText={setName}
              maxLength={32}
              editable={!busy}
              placeholder="Например: Вечерний клуб"
              placeholderTextColor={colors.muted}
              style={s.input}
            />
            <Text style={s.muted}>Количество мест</Text>
            <View style={s.toolbar}>
              {[2, 3, 4, 5, 6].map(n => (
                <MotionPressable
                  key={n}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: capacity === n }}
                  disabled={busy}
                  onPress={() => setCapacity(n)}
                  style={[
                    s.number,
                    capacity === n && { borderColor: colors.gold, backgroundColor: colors.emerald },
                  ]}
                >
                  <Text style={s.gold}>{n}</Text>
                </MotionPressable>
              ))}
            </View>
            <Button
              label="Открыть стол"
              onPress={() => void create()}
              disabled={busy || name.trim().length < 2}
            />
          </Appear>
        )}
        {!!error && (
          <Text accessibilityLiveRegion="polite" style={s.error}>
            {error}
          </Text>
        )}
        {busy && (
          <>
            <View style={s.skeleton} />
            <ActivityIndicator color={colors.gold} />
          </>
        )}
        <Text style={s.title}>Доступные столы</Text>
        {!busy && !rooms.length && (
          <Text style={s.muted}>Комнат пока нет. Создайте первую или обновите список.</Text>
        )}
        {rooms.map(r => (
          <View key={r.id} style={s.listRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={s.text} numberOfLines={2}>
                {r.name}
              </Text>
              <Text style={s.muted}>
                {r.count} / {r.capacity} мест
              </Text>
            </View>
            <Button
              label={r.count >= r.capacity ? 'Занято' : 'Войти'}
              disabled={busy || r.count >= r.capacity}
              onPress={() => void join(r.id)}
            />
          </View>
        ))}
        {mode === 'omaha' ? (
          <Text style={s.muted}>Omaha High · No Limit · ровно 2 карты из руки и 3 со стола</Text>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}
const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: colors.background },
  body: { padding: 20, gap: 14, width: '100%', maxWidth: 720, alignSelf: 'center' },
  tableBody: { paddingHorizontal: 12, paddingVertical: 12, gap: 8, flexGrow: 1 },
  toolbar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 8,
    flexWrap: 'wrap',
  },
  heading: { fontFamily: fonts.display, color: colors.gold, fontSize: 30, fontWeight: '700' },
  title: { fontFamily: fonts.display, color: colors.text, fontSize: 19, fontWeight: '700' },
  text: { color: colors.text, fontSize: 16 },
  muted: { color: colors.muted, fontSize: 12, lineHeight: 17 },
  gold: { color: colors.gold, fontSize: 13, fontWeight: '600' },
  error: { color: '#F18C97', fontSize: 14 },
  button: {
    minHeight: 44,
    paddingHorizontal: 13,
    paddingVertical: 10,
    backgroundColor: colors.emerald,
    borderWidth: 1,
    borderColor: colors.gold,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondary: { backgroundColor: colors.background, borderColor: colors.line },
  buttonText: { color: colors.gold, fontSize: 13, fontWeight: '600' },
  listRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  form: { gap: 10, paddingVertical: 12, borderBottomWidth: 1, borderColor: colors.line },
  input: {
    minHeight: 48,
    color: colors.text,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface,
    paddingHorizontal: 12,
    borderRadius: radius.control,
    fontSize: 16,
  },
  number: {
    minWidth: 44,
    minHeight: 44,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: radius.control,
    alignItems: 'center',
    justifyContent: 'center',
  },
  skeleton: { height: 20, backgroundColor: colors.surface, width: '55%' },
});

type TableProps = {
  room: Room;
  user: Player;
  voice: VoiceView;
  game: GameView | null;
  busy: boolean;
  error: string;
  status: LiveStatus;
  clockOffset: number;
  onBack: () => void;
  onReconnect: () => void;
  onLeave: () => void;
  onGame: (kind: string, move?: string, amount?: number) => void;
};
type GamePlayer = GameView['players'][number];

const phaseNames: Record<string, string> = {
  preflop: 'Префлоп',
  flop: 'Флоп',
  turn: 'Тёрн',
  river: 'Ривер',
  between: 'Раздача завершена',
  ended: 'Сессия завершена',
};

function VoicePanel({ voice, connected }: { voice: VoiceView; connected: boolean }) {
  return (
    <View style={{ gap: 5, paddingTop: 7, borderTopWidth: StyleSheet.hairlineWidth, borderColor: colors.line }}>
      {!voice.available ? (
        <Text style={s.muted}>Голосовой чат · нужна нативная сборка</Text>
      ) : voice.phase === 'idle' ? (
        <Button label="Войти в голосовой чат" secondary disabled={!connected} onPress={voice.join} />
      ) : (
        <>
          <Text style={s.gold}>
            {voice.phase === 'joining'
              ? 'Подключение к звонку…'
              : `Звонок · ${voice.members} чел. · связь ${voice.connected}/${Math.max(0, voice.members - 1)}`}
          </Text>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {voice.phase === 'joined' ? (
              <Button label={voice.muted ? 'Вкл. микрофон' : 'Выкл. микрофон'} secondary onPress={voice.mute} />
            ) : null}
            {voice.phase === 'joined' && voice.speakerAvailable ? (
              <Button
                label={voice.speaker ? 'Динамик: вкл.' : 'Динамик: выкл.'}
                secondary
                onPress={voice.toggleSpeaker}
              />
            ) : null}
            <Button label="Выйти из звонка" secondary onPress={voice.leave} />
          </View>
        </>
      )}
      {voice.phase === 'joined' && !voice.speakerAvailable ? (
        <Text style={s.muted}>Громкая связь требует новой сборки приложения.</Text>
      ) : null}
      {voice.routeError.length > 0 ? <Text style={s.muted}>{voice.routeError}</Text> : null}
      {voice.error.length > 0 ? (
        <Text style={s.error} accessibilityLiveRegion="polite">
          {voice.error}
        </Text>
      ) : null}
    </View>
  );
}

function Table({
  room,
  user,
  voice,
  busy,
  error,
  onBack,
  onReconnect,
  onLeave,
  game,
  onGame,
  status,
  clockOffset,
}: TableProps) {
  const { width, height } = useWindowDimensions();
  const reduceMotion = useMotionReduced();
  const handKey = game ? game.id + ':' + game.hand : null;
  const potScale = useValuePulse(game?.pot ?? 0, !!game);
  const [dragging, setDragging] = useState(false);
  const [now, setNow] = useState(Date.now() + clockOffset);

  useEffect(() => {
    setDragging(false);
    setNow(Date.now() + clockOffset);
  }, [game?.id, game?.version, clockOffset]);
  useEffect(() => {
    if (!game?.actor) return;
    const timer = setInterval(() => setNow(Date.now() + clockOffset), 1000);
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
  function stack(member: Member): number | null {
    if (game) {
      const current = game.players.find(p => p.id === member.id);
      if (current) return current.stack;
    }
    const index = room.members.findIndex(m => m.id === member.id);
    const n = room.members.length;
    return n >= 2 ? Math.floor(3800 / n) + (index < 3800 % n ? 1 : 0) : null;
  }

  const [size, measure] = useState({ width, height });
  const [sheet, show] = useState<'menu' | 'voice' | 'result' | null>(null);
  const [editor, setEditor] = useState<string | null>(null);
  const connected = status === 'online';
  const turn = game ? game.id + ':' + game.version : 'waiting';
  const raising = editor === turn && !!legal?.canRaise && connected && !expired && game?.actor === user.id;
  const scene = tableScene(size.width, size.height, seatCount, room.mode === 'omaha', raising);
  const disabled = busy || !connected || expired;
  useEffect(() => {
    // A disconnected or expired turn must never reuse a pending confirmation.
    if (!legal?.canRaise || !connected || expired || editor !== turn) {
      setEditor(null);
      setDragging(false);
    }
  }, [legal?.canRaise, connected, expired, editor, turn]);
  useBack(() => {
    if (sheet) show(null);
    else if (raising) setEditor(null);
    else if (!busy) onBack();
  });
  const actor = game?.players.find(p => p.id === game.actor);
  const seconds = Math.max(0, Math.ceil(((game?.deadline ?? 0) - now) / 1000));
  const result = !!game?.result.length;
  const notice = !connected
    ? status === 'expired'
      ? 'Сессия истекла'
      : status === 'replaced'
        ? 'Другой вход'
        : 'Нет связи · повторить'
    : error
      ? error
      : expired
        ? 'Время истекло · ждём сервер'
        : busy
          ? 'Синхронизация…'
          : actor
            ? (actor.id === user.id ? 'Ваш ход' : 'Ход: ' + actor.username) + ' · ' + seconds + ' с'
            : result && game
              ? game.result
                  .map(p => (game.players.find(u => u.id === p.id)?.username ?? '') + ' +' + p.amount)
                  .join(' · ')
              : room.members.length < 2
                ? 'Ожидание игроков'
                : 'Можно начинать';
  const voiceLabel =
    voice.error || voice.routeError
      ? 'Ошибка'
      : voice.phase === 'joined'
        ? voice.muted
          ? 'Без микр.'
          : 'В эфире'
        : voice.phase === 'joining'
          ? 'Звонок…'
          : 'Голос';
  const open = (page: 'voice' | 'menu' | 'result') => {
    setEditor(null);
    setDragging(false);
    show(page);
  };
  const chips = game?.pot ?? 3800;
  const feltRadius = Math.min(scene.felt.width, scene.felt.height) / 2;
  const panelTitle = sheet === 'result' ? 'Итоги раздачи' : sheet === 'voice' ? 'Голосовой чат' : room.name;
  return (
    <SafeAreaView style={s.page}>
      <StatusBar style="light" />
      <View
        style={{ flex: 1 }}
        onLayout={({
          nativeEvent: {
            layout: { width: w, height: h },
          },
        }) => {
          if (w > 0 && h > 0)
            measure(old => (old.width === w && old.height === h ? old : { width: w, height: h }));
        }}
      >
        <ScrollView
          scrollEnabled={!dragging && scene.height > size.height}
          bounces={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ alignItems: 'center' }}
        >
          <View style={{ width: scene.width, height: scene.height }}>
            <View style={[t.header, { height: scene.header }]}>
              <MotionPressable accessibilityRole="button" onPress={() => open('menu')} style={t.tool}>
                <Text style={t.toolText}>☰ Стол</Text>
              </MotionPressable>
              <MotionPressable
                accessibilityRole="button"
                accessibilityLabel={notice}
                onPress={() => (!connected ? onReconnect() : open(result ? 'result' : 'menu'))}
                style={t.summary}
              >
                <Text numberOfLines={1} adjustsFontSizeToFit maxFontSizeMultiplier={1.18} style={t.context}>
                  {game ? '№ ' + game.hand + ' · ' + (phaseNames[game.phase] ?? game.phase) : room.name} ·{' '}
                  {game?.small ?? 5}/{game?.big ?? 10}
                </Text>
                <Text
                  numberOfLines={1}
                  maxFontSizeMultiplier={1.15}
                  style={[
                    t.turn,
                    game?.actor === user.id && { color: colors.gold },
                    (!connected || !!error || expired) && { color: '#FFA393' },
                  ]}
                >
                  {notice}
                </Text>
              </MotionPressable>
              <MotionPressable
                accessibilityRole="button"
                accessibilityLabel={'Голосовой чат: ' + voiceLabel}
                onPress={() => open('voice')}
                style={t.tool}
              >
                <View
                  style={[
                    t.dot,
                    {
                      backgroundColor:
                        voice.error || voice.routeError
                          ? '#FD956D'
                          : voice.phase === 'joined'
                            ? '#65E8A6'
                            : '#9CAEA3',
                    },
                  ]}
                />
                <Text numberOfLines={1} adjustsFontSizeToFit style={t.toolText}>
                  {voiceLabel}
                </Text>
              </MotionPressable>
            </View>
            <View pointerEvents="none" style={[t.felt, scene.felt, { borderRadius: feltRadius }]}>
              <View style={[t.rail, { borderRadius: feltRadius }]}>
                <View style={[t.cloth, { borderRadius: feltRadius }]}>
                  <View style={[t.seam, { borderRadius: feltRadius }]}>
                    <Image
                      source={require('./assets/felt-emerald.jpg')}
                      resizeMode="stretch"
                      accessible={false}
                      fadeDuration={0}
                      style={{ width: '100%', height: '100%' }}
                    />
                  </View>
                </View>
              </View>
            </View>
            <View style={[t.abs, t.center, scene.board]}>
              <Animated.View style={[t.pot, { transform: [{ scale: potScale }] }]}>
                <View style={t.chip} />
                <Text numberOfLines={1} adjustsFontSizeToFit allowFontScaling={false} style={t.potLabel}>
                  {game ? 'БАНК' : 'СТОЛ'} {chips.toLocaleString('ru-RU')}
                </Text>
              </Animated.View>
              <DealRow
                handKey={handKey}
                cards={game?.board ?? []}
                fixedSlots={5}
                width={scene.boardWidth}
                reduceMotion={reduceMotion}
              />
            </View>
            {scene.places.map((place, i) => {
              const m = members[i];
              const p = game?.players.find(a => a.id === m?.id);
              return (
                <Seat
                  key={m?.id ?? 'free-' + i}
                  place={place}
                  member={m}
                  player={p}
                  acting={!!m && m.id === game?.actor}
                  hero={i === 0}
                  amount={m ? stack(m) : null}
                  avatar={i === 0 ? scene.heroAvatar : scene.avatar}
                  nameWidth={scene.heroLabel}
                  won={game?.result.find(r => r.id === m?.id)?.amount ?? 0}
                  known={active || result}
                >
                  {m?.id === user.id && ownCards.length > 0 ? (
                    <View
                      style={{ width: scene.fanWidth, alignItems: 'center', opacity: hero?.folded ? 0.55 : 1 }}
                    >
                      <DealRow
                        handKey={handKey}
                        cards={ownCards}
                        width={scene.cardWidth}
                        step={scene.cardStep}
                        reduceMotion={reduceMotion}
                      />
                    </View>
                  ) : null}
                </Seat>
              );
            })}
            {!connected ? (
              <View style={[t.abs, t.bar, scene.actions]}>
                <Button compact label="В меню" secondary onPress={onBack} disabled={busy} />
                <Button compact label="Переподключиться" onPress={onReconnect} disabled={busy} />
              </View>
            ) : !active ? (
              <View style={[t.abs, t.bar, scene.actions]}>
                <Button compact label="Выйти" secondary disabled={busy} onPress={onLeave} />
                {result ? <Button compact label="Итоги" secondary onPress={() => open('result')} /> : null}
                <Button
                  compact
                  label="Начать игру"
                  disabled={busy || room.members.length < 2}
                  onPress={() => onGame('start')}
                />
              </View>
            ) : game?.phase === 'between' ? (
              <View style={[t.abs, t.bar, scene.actions]}>
                <Button compact label="Итоги" secondary onPress={() => open('result')} />
                <Button compact label="Дальше" disabled={busy} onPress={() => onGame('next')} />
                <Button compact label="Завершить" secondary disabled={busy} onPress={() => onGame('stop')} />
              </View>
            ) : (
              <BetControls
                key={turn}
                legal={legal}
                street={hero?.street ?? 0}
                pot={chips}
                big={game?.big ?? 10}
                onOpen={v => setEditor(v ? turn : null)}
                panel={scene.panel}
                row={scene.actions}
                disabled={disabled || game?.actor !== user.id}
                onDrag={setDragging}
                onAction={(move, amount) => onGame('action', move, amount)}
              />
            )}
          </View>
        </ScrollView>

        <Modal
          visible={sheet !== null}
          transparent
          supportedOrientations={['portrait', 'landscape-left', 'landscape-right']}
          animationType={reduceMotion ? 'none' : 'fade'}
          onRequestClose={() => show(null)}
        >
          <SafeAreaView style={t.shade}>
            <View style={t.sheet}>
              <View style={t.sheetHeader}>
                <Text style={[s.title, { flex: 1 }]} numberOfLines={1}>
                  {panelTitle}
                </Text>
                <Button label="Закрыть" secondary onPress={() => show(null)} />
              </View>
              <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 10 }}>
                {sheet === 'voice' ? <VoicePanel voice={voice} connected={connected} /> : null}
                {sheet === 'result' && game ? (
                  <>
                    <Text style={s.muted}>Из банка, включая возврат непокрытых ставок</Text>
                    {game.result.map(r => (
                      <Text key={r.id} style={s.gold}>
                        {game.players.find(p => p.id === r.id)?.username}: +{r.amount}
                      </Text>
                    ))}
                    {game.players
                      .filter(p => p.hole.length > 0)
                      .map(p => (
                        <View key={p.id} style={{ gap: 5 }}>
                          <Text style={s.text}>{p.username}</Text>
                          <View style={{ flexDirection: 'row', gap: 4 }}>
                            {p.hole.map(card => (
                              <PlayingCard key={card} card={card} width={45} />
                            ))}
                          </View>
                        </View>
                      ))}
                  </>
                ) : null}
                {sheet === 'menu' ? (
                  <>
                    <Text style={s.gold}>
                      {modeName(room.mode)} · {room.members.length}/{room.capacity} · {game?.small ?? 5}/
                      {game?.big ?? 10}
                    </Text>
                    <Text style={s.muted}>За столом 3 800 фишек</Text>
                    {members.map(m => (
                      <Text key={m.id} style={s.text}>
                        {m.username} · {stack(m) ?? 'Ожидание'}
                      </Text>
                    ))}
                    {error ? <Text style={s.error}>{error}</Text> : null}
                    {!connected ? (
                      <Button
                        label="Повторить подключение"
                        onPress={() => {
                          show(null);
                          onReconnect();
                        }}
                      />
                    ) : null}
                    {result ? <Button label="Итоги раздачи" onPress={() => show('result')} /> : null}
                    <Button label="В меню" secondary disabled={busy} onPress={onBack} />
                    {!active ? (
                      <Button label="Покинуть стол" secondary disabled={busy} onPress={onLeave} />
                    ) : null}
                  </>
                ) : null}
              </ScrollView>
            </View>
          </SafeAreaView>
        </Modal>
      </View>
    </SafeAreaView>
  );
}

function Seat({
  member,
  player,
  place,
  amount,
  avatar,
  nameWidth,
  hero,
  acting,
  won,
  known,
  children,
}: {
  member?: Member;
  player?: GamePlayer;
  place: Box;
  amount: number | null;
  avatar: number;
  nameWidth: number;
  hero: boolean;
  acting: boolean;
  won: number;
  known: boolean;
  children: React.ReactNode;
}) {
  const scale = useValuePulse(acting, acting, 1.035);
  const tiny = avatar < 35;
  const tag = player?.folded
    ? 'Фолд'
    : won > 0
      ? '+' + won
      : player && player.street > 0
        ? '● ' + player.street
        : player?.stack === 0
          ? 'All-in'
          : '';
  const shown = !!player && player.hole.length > 0;
  const backs = known && !!player && !player.folded && !shown ? player.cardCount : 0;
  const roomForBacks = (place.width - avatar) / 2 + 5;
  const miniWidth = Math.max(
    9,
    Math.min(18, Math.floor(avatar * 0.41), Math.floor(roomForBacks / (1 + Math.max(0, backs - 1) * 0.38)))
  );
  const label = member
    ? member.username +
      (hero ? ', вы' : '') +
      (acting ? ', ход' : '') +
      (player?.dealer ? ', дилер' : '') +
      (amount === null ? ', ожидание' : ', фишек ' + amount) +
      (tag ? ', ' + tag : '')
    : 'Свободное место';
  if (!member)
    return (
      <View style={[t.abs, t.center, place]}>
        <View style={[t.empty, { width: avatar, height: avatar, borderRadius: avatar / 2 }]}>
          <Text style={t.plus}>○</Text>
        </View>
        <Text numberOfLines={1} adjustsFontSizeToFit style={t.free}>
          Свободно
        </Text>
      </View>
    );
  return (
    <View style={[t.abs, t.center, place, hero && t.heroSeat]}>
      <View
        accessible
        accessibilityLabel={label}
        style={[t.center, hero && t.heroSeat, hero && { width: avatar + nameWidth + 3 }]}
      >
        <View
          style={[
            t.center,
            { height: avatar, width: hero ? avatar : place.width },
            player?.folded && { opacity: 0.55 },
          ]}
        >
          <Animated.View
            style={[
              t.ring,
              { borderRadius: avatar / 2, width: avatar, height: avatar, transform: [{ scale }] },
              acting && t.acting,
              won > 0 && { borderColor: colors.gold },
            ]}
          >
            <Avatar name={member.username} id={member.avatar_id} size={avatar - 4} />
          </Animated.View>
          {known && player?.dealer ? (
            <View style={[t.dealer, { left: hero ? -2 : (place.width - avatar) / 2 - 5 }]}>
              <Text allowFontScaling={false} style={t.dealerText}>
                D
              </Text>
            </View>
          ) : null}
          {!hero && backs > 0 ? (
            <View pointerEvents="none" style={[t.backs, { left: (place.width + avatar) / 2 - 6 }]}>
              {Array.from({ length: backs }, (_, i) => (
                <View
                  key={i}
                  style={{
                    marginLeft: i === 0 ? 0 : -Math.floor(miniWidth * 0.69),
                    transform: [{ rotate: (i - (backs - 1) / 2) * 8 + 'deg' }],
                  }}
                >
                  <CardBack width={miniWidth} />
                </View>
              ))}
            </View>
          ) : null}
        </View>
        <View
          style={[
            t.badge,
            { width: hero ? nameWidth : place.width, height: hero ? 38 : tiny ? 29 : 34 },
            acting && t.badgeTurn,
            won > 0 && t.badgeWin,
          ]}
        >
          <Text
            numberOfLines={1}
            maxFontSizeMultiplier={1.12}
            style={[t.name, { fontSize: hero ? 13 : tiny ? 10 : 12 }, (hero || acting) && { color: colors.gold }]}
          >
            {member.username}
          </Text>
          <View style={t.money}>
            <Text allowFontScaling={false} style={[t.stack, { fontSize: tiny && !hero ? 10 : 12 }]}>
              {amount === null ? '—' : (known ? '' : '≈') + amount}
            </Text>
            {tag ? (
              <Text
                numberOfLines={1}
                allowFontScaling={false}
                adjustsFontSizeToFit
                style={[t.bet, player?.folded && { color: colors.muted }]}
              >
                {tag}
              </Text>
            ) : null}
          </View>
        </View>
      </View>
      {children}
    </View>
  );
}

const t = StyleSheet.create({
  abs: { position: 'absolute' },
  center: { alignItems: 'center', justifyContent: 'center' },
  header: { paddingHorizontal: 6, flexDirection: 'row', alignItems: 'center', gap: 5 },
  tool: {
    width: 74,
    minHeight: 36,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 3,
    borderRadius: 12,
    borderColor: '#314238',
    backgroundColor: '#101C18',
    borderWidth: 1,
  },
  toolText: { color: '#E8DBBC', fontWeight: '600', fontSize: 12, flexShrink: 1 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  summary: { flex: 1, minWidth: 0, alignItems: 'center', justifyContent: 'center', minHeight: 36 },
  context: { fontSize: 11, color: '#95B6A5', fontWeight: '500', includeFontPadding: false },
  turn: {
    fontSize: 14,
    fontWeight: '700',
    color: '#F4F7F1',
    includeFontPadding: false,
    fontVariant: ['tabular-nums'],
  },
  felt: { position: 'absolute', backgroundColor: '#191710', borderWidth: 2, borderColor: '#685131', padding: 3 },
  rail: { flex: 1, backgroundColor: '#3F2B1A', borderWidth: 1, borderColor: '#BC9754', padding: 4 },
  cloth: { flex: 1, backgroundColor: '#08503E', borderWidth: 2, borderColor: '#171F19', padding: 5 },
  seam: { flex: 1, overflow: 'hidden', borderWidth: 1, borderColor: '#2C7860', backgroundColor: '#0A604A' },
  pot: {
    height: 20,
    marginBottom: 4,
    flexDirection: 'row',
    gap: 6,
    paddingHorizontal: 10,
    alignItems: 'center',
    borderRadius: 14,
    backgroundColor: '#053D30',
    borderColor: '#428369',
    borderWidth: 1,
  },
  chip: {
    width: 11,
    height: 11,
    borderRadius: 6,
    borderWidth: 2,
    borderColor: '#FFF2C4',
    backgroundColor: '#C78431',
  },
  potLabel: {
    fontSize: 12,
    fontWeight: '800',
    color: '#FFDF9F',
    fontVariant: ['tabular-nums'],
    includeFontPadding: false,
  },
  heroSeat: { flexDirection: 'row', gap: 3, alignItems: 'center', justifyContent: 'center' },
  ring: {
    backgroundColor: '#0C1B14',
    borderWidth: 2,
    borderColor: '#223C32',
    alignItems: 'center',
    justifyContent: 'center',
  },
  acting: {
    borderColor: '#79F4B1',
    shadowColor: '#4DFF9A',
    shadowRadius: 8,
    shadowOpacity: 0.65,
    shadowOffset: { width: 0, height: 0 },
  },
  dealer: {
    position: 'absolute',
    bottom: 0,
    width: 16,
    height: 16,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E2C275',
  },
  dealerText: { color: '#2E2513', fontWeight: '900', fontSize: 10, includeFontPadding: false },
  backs: { position: 'absolute', bottom: 2, flexDirection: 'row', alignItems: 'center' },
  badge: {
    borderRadius: 9,
    paddingHorizontal: 3,
    borderWidth: 1,
    borderColor: '#466255',
    backgroundColor: '#091912',
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeTurn: { backgroundColor: '#103627', borderColor: '#79F4B1' },
  badgeWin: { backgroundColor: '#493719', borderColor: colors.gold },
  name: { maxWidth: '100%', fontWeight: '600', color: '#F6F5E9', includeFontPadding: false },
  money: { flexDirection: 'row', maxWidth: '100%', alignItems: 'center', gap: 4 },
  stack: { fontWeight: '700', fontVariant: ['tabular-nums'], color: '#FCFBF1', includeFontPadding: false },
  bet: { color: '#F5CE7A', fontWeight: '700', fontSize: 10, flexShrink: 1, includeFontPadding: false },
  empty: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#0B211A',
    borderWidth: 1,
    borderColor: '#477765',
    borderStyle: 'dashed',
  },
  plus: { fontSize: 17, fontWeight: '400', lineHeight: 18, color: '#91B8A7', includeFontPadding: false },
  free: {
    fontSize: 10,
    color: '#B8D0BA',
    backgroundColor: '#122B22',
    borderRadius: 7,
    paddingHorizontal: 4,
    marginTop: 3,
  },
  bar: { flexDirection: 'row', gap: 5, alignItems: 'stretch', justifyContent: 'center' },
  shade: {
    flex: 1,
    backgroundColor: 'rgba(1,10,7,.82)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 12,
  },
  sheet: {
    backgroundColor: '#101F19',
    borderColor: colors.line,
    borderWidth: 1,
    borderRadius: 16,
    padding: 15,
    width: '100%',
    maxWidth: 444,
    maxHeight: '100%',
    gap: 12,
  },
  sheetHeader: { flexDirection: 'row', gap: 10, alignItems: 'center' },
});
