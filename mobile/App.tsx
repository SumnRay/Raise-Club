import React, { useEffect, useRef, useState } from 'react';
import * as SecureStore from 'expo-secure-store';
import { api, ApiError, type AuthResult, type Player } from './api';
import {
  Alert,
  ActivityIndicator,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import {
  SafeAreaProvider,
  SafeAreaView,
} from 'react-native-safe-area-context';
import { theme } from './theme';
import { RoomsScreen, ProfileScreen, Avatar, type Mode } from './RoomsScreen';
import { Appear, MotionProvider, MotionPressable } from './Motion';

const VERSION = '0.6.3';
const TOKEN_KEY = 'raise-club.session.v1';
const { colors, fonts, radius } = theme;

// U+FE0E requests text presentation rather than an emoji.
const SUITS = {
  hearts: '\u2665\uFE0E',
  spades: '\u2660\uFE0E',
} as const;

type GameMode = 'Texas Hold’em' | 'Omaha';

type AceCardProps = {
  suit: keyof typeof SUITS;
};

function AceCard({ suit }: AceCardProps) {
  const isRed = suit === 'hearts';
  const ink = isRed ? colors.red : colors.cardInk;
  const mark = SUITS[suit];

  return (
    <View
      style={[
        styles.playingCard,
        isRed ? styles.leftCard : styles.rightCard,
      ]}
      accessible={false}
    >
      <View style={styles.topCorner}>
        <Text style={[styles.cardRank, { color: ink }]}>A</Text>
        <Text style={[styles.smallSuit, { color: ink }]}>{mark}</Text>
      </View>
      <Text style={[styles.largeSuit, { color: ink }]}>{mark}</Text>
      <View style={styles.bottomCorner}>
        <Text style={[styles.cardRank, { color: ink }]}>A</Text>
        <Text style={[styles.smallSuit, { color: ink }]}>{mark}</Text>
      </View>
    </View>
  );
}

type GameRowProps = {
  mode: GameMode;
  description: string;
  onPress: () => void;
};

function GameRow({ mode, description, onPress }: GameRowProps) {
  return (
    <MotionPressable
      accessibilityRole="button"
      accessibilityLabel={`Играть в ${mode}`}
      accessibilityHint="Открывает выбранный режим игры"
      onPress={onPress}
      style={styles.gameRow}
      pressScale={0.985}
    >
      <View style={styles.gameInfo}>
        <Text style={styles.gameTitle}>{mode}</Text>
        <Text style={styles.gameDescription}>{description}</Text>
      </View>
      <View style={styles.playButton}>
        <Text style={styles.playText}>Играть</Text>
      </View>
    </MotionPressable>
  );
}

function ClubMenu({ user, onLogout, onRefresh, onGame, onProfile }: { user: Player; onLogout: () => void; onRefresh: () => void; onGame: (mode: Mode) => void; onProfile: () => void }) {
  const openGame = (mode: GameMode) => onGame(mode === 'Omaha' ? 'omaha' : 'holdem');

  return (
    <SafeAreaView style={styles.container}>
        <StatusBar style="light" />
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.content}>
            <View style={styles.header}>
              <View
                style={styles.cardsLogo}
                accessible
                accessibilityLabel="Логотип: червовый и пиковый тузы"
              >
                <AceCard suit="hearts" />
                <AceCard suit="spades" />
              </View>
              <Text style={styles.brand}>RAISE CLUB</Text>
              <Text style={styles.tagline}>PRIVATE POKER CLUB</Text>
            </View>

            <View style={styles.balanceSection}>
              <Text style={styles.balanceLabel}>Ваш баланс</Text>
              <Appear><MotionPressable accessibilityRole="button" accessibilityLabel="Выбрать аватар" onPress={onProfile} style={{alignItems:"center", padding:8,gap:3}}>
                <Avatar name={user.username} id={user.avatar_id ?? 0} size={60}/>
                <Text style={authStyles.username}>{user.username}</Text>
                <Text style={styles.settingsText}>Выбрать аватар</Text>
              </MotionPressable></Appear>
              <View accessible accessibilityLabel={`${user.balance.toLocaleString('ru-RU')} игровых фишек`}>
                <Text style={styles.balanceValue}>
                  {user.balance.toLocaleString('ru-RU')}
                </Text>
              </View>
              <Text style={styles.balanceUnit}>фишек</Text>
            </View>

            <View style={styles.gamesSection}>
              <View style={styles.sectionHeader}>
                <Text style={styles.sectionTitle}>Выберите игру</Text>
                <Text style={styles.blinds}>Блайнды 5 / 10</Text>
              </View>

              <Appear delay={55}><GameRow
                mode="Texas Hold’em"
                description="2 карманные карты"
                onPress={() => openGame('Texas Hold’em')}
              /></Appear>
              <Appear delay={110}><GameRow
                mode="Omaha"
                description="4 карты · Omaha High NL"
                onPress={() => openGame('Omaha')}
              /></Appear>
            </View>

            <View style={styles.footer}>
              <MotionPressable
                accessibilityRole="button"
                onPress={() =>
                  Alert.alert('Настройки', `Аккаунт: ${user.username}`, [{ text: 'Обновить баланс', onPress: onRefresh }, { text: 'Выйти', style: 'destructive', onPress: onLogout }, { text: 'Закрыть', style: 'cancel' }])
                }
                style={styles.settingsButton}
              >
                <Text style={styles.settingsText}>Настройки</Text>
              </MotionPressable>
              <MotionPressable accessibilityRole="button" onPress={onLogout} style={styles.settingsButton}><Text style={styles.settingsText}>Выйти из аккаунта</Text></MotionPressable>
              <Text style={styles.version}>Версия {VERSION}</Text>
            </View>
          </View>
        </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scrollContent: {
    flexGrow: 1,
  },
  content: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 16,
  },
  header: {
    alignItems: 'center',
    marginBottom: 30,
  },
  cardsLogo: {
    width: 140,
    height: 110,
    position: 'relative',
    marginBottom: 12,
  },
  playingCard: {
    position: 'absolute',
    top: 9,
    width: 65,
    height: 92,
    backgroundColor: colors.cardFace,
    borderColor: colors.gold,
    borderWidth: 1,
    borderRadius: radius.card,
    justifyContent: 'center',
    alignItems: 'center',
  },
  leftCard: {
    left: 18,
    transform: [{ rotate: '-13deg' }],
    zIndex: 1,
  },
  rightCard: {
    left: 57,
    transform: [{ rotate: '13deg' }],
    zIndex: 2,
  },
  topCorner: {
    position: 'absolute',
    top: 5,
    left: 6,
    alignItems: 'center',
  },
  bottomCorner: {
    position: 'absolute',
    bottom: 5,
    right: 6,
    alignItems: 'center',
    transform: [{ rotate: '180deg' }],
  },
  cardRank: {
    fontSize: 15,
    fontWeight: '700',
    lineHeight: 17,
    includeFontPadding: false,
  },
  smallSuit: {
    fontSize: 12,
    lineHeight: 14,
    includeFontPadding: false,
  },
  largeSuit: {
    fontSize: 37,
    lineHeight: 44,
    includeFontPadding: false,
  },
  brand: {
    color: colors.gold,
    fontFamily: fonts.display,
    fontSize: 34,
    fontWeight: '700',
    letterSpacing: 2,
    textAlign: 'center',
  },
  tagline: {
    color: colors.muted,
    fontSize: 10,
    letterSpacing: 2.4,
    textAlign: 'center',
    marginTop: 8,
  },
  balanceSection: {
    alignItems: 'center',
    paddingTop: 19,
    paddingBottom: 23,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: colors.line,
    marginBottom: 30,
  },
  balanceLabel: {
    color: colors.muted,
    fontSize: 13,
  },
  balanceValue: {
    color: colors.gold,
    fontSize: 46,
    fontFamily: fonts.display,
    fontWeight: '700',
    textAlign: 'center',
    fontVariant: ['tabular-nums'],
    marginTop: 3,
  },
  balanceUnit: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 2,
  },
  gamesSection: {
    marginBottom: 24,
  },
  sectionHeader: {
    marginBottom: 12,
  },
  sectionTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 25,
    fontWeight: '700',
  },
  blinds: {
    color: colors.muted,
    fontSize: 12,
    marginTop: 5,
  },
  gameRow: {
    minHeight: 88,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 15,
    paddingHorizontal: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.line,
  },
  rowPressed: {
    backgroundColor: colors.surface,
  },
  gameInfo: {
    flex: 1,
    minWidth: 0,
    marginRight: 12,
  },
  gameTitle: {
    color: colors.text,
    fontFamily: fonts.display,
    fontSize: 22,
    fontWeight: '700',
  },
  gameDescription: {
    color: colors.muted,
    fontSize: 13,
    marginTop: 5,
  },
  playButton: {
    minHeight: 44,
    minWidth: 86,
    paddingHorizontal: 13,
    paddingVertical: 10,
    borderRadius: radius.control,
    backgroundColor: colors.emerald,
    borderColor: colors.gold,
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playText: {
    color: colors.gold,
    fontSize: 14,
    fontWeight: '600',
    textAlign: 'center',
  },
  footer: {
    marginTop: 'auto',
    paddingTop: 6,
    alignItems: 'center',
  },
  settingsButton: {
    minHeight: 44,
    paddingHorizontal: 24,
    paddingVertical: 10,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: radius.control,
  },
  settingsPressed: {
    backgroundColor: colors.surface,
  },
  settingsText: {
    color: colors.muted,
    fontSize: 15,
  },
  version: {
    color: colors.muted,
    fontSize: 10,
    marginTop: 10,
    textAlign: 'center',
  },
});


function AuthScreen({ onAuth }: { onAuth: (result: AuthResult) => Promise<void> }) {
  const [register, setRegister] = useState(false);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [invite, setInvite] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const submit = async () => {
    if (lock.current) return;
    if (!/^[a-z0-9_]{3,24}$/i.test(username.trim()) || password.length < 10 || password.length > 128) {
      setError('Логин: 3–24 латинских символа, цифры или _. Пароль: 10–128 символов.'); return;
    }
    if (register && !invite.trim()) { setError('Введите код приглашения.'); return; }
    lock.current = true; setBusy(true); setError('');
    try {
      const result = await api<AuthResult>(register ? '/api/auth/register' : '/api/auth/login', 'POST', { username: username.trim(), password, ...(register ? { invite: invite.trim() } : {}) });
      await onAuth(result);
    } catch (e) { setError(e instanceof Error ? e.message : 'Не удалось войти.'); }
    finally { lock.current = false; setBusy(false); }
  };
  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <KeyboardAvoidingView style={{flex: 1}} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={styles.scrollContent}>
          <View style={styles.content}>
            <View style={styles.header}>
              <View style={styles.cardsLogo}><AceCard suit="hearts" /><AceCard suit="spades" /></View>
              <Text style={styles.brand}>RAISE CLUB</Text>
              <Text style={styles.tagline}>PRIVATE POKER CLUB</Text>
            </View>
            <Text style={styles.sectionTitle}>{register ? 'Вступление в клуб' : 'Вход в клуб'}</Text>
            <Text style={authStyles.label}>Логин</Text>
            <TextInput style={authStyles.input} value={username} onChangeText={setUsername} autoCapitalize="none" autoCorrect={false} autoComplete="username" maxLength={24} editable={!busy} placeholder="Латинские буквы и цифры" placeholderTextColor={colors.muted} />
            <Text style={authStyles.label}>Пароль</Text>
            <TextInput style={authStyles.input} value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" autoComplete={register ? 'new-password' : 'current-password'} maxLength={128} editable={!busy} placeholder="Не менее 10 символов" placeholderTextColor={colors.muted} />
            {register && <><Text style={authStyles.label}>Код приглашения</Text><TextInput style={authStyles.input} value={invite} onChangeText={setInvite} autoCapitalize="none" autoCorrect={false} secureTextEntry maxLength={128} editable={!busy} placeholder="Код от владельца клуба" placeholderTextColor={colors.muted} /></>}
            {!!error && <Text accessibilityLiveRegion="polite" style={authStyles.error}>{error}</Text>}
            <MotionPressable accessibilityRole="button" disabled={busy} onPress={submit} style={[authStyles.primary, busy && { opacity: 0.6 }]}>
              {busy ? <ActivityIndicator color={colors.gold} /> : <Text style={styles.playText}>{register ? 'Создать аккаунт' : 'Войти'}</Text>}
            </MotionPressable>
            <MotionPressable accessibilityRole="button" disabled={busy} style={styles.settingsButton} onPress={() => {setRegister(!register); setError(''); setPassword(''); setInvite('');}}><Text style={styles.settingsText}>{register ? 'Уже есть аккаунт? Войти' : 'Есть приглашение? Регистрация'}</Text></MotionPressable>
            <Text style={authStyles.note}>Закрытый клуб. Фишки не имеют денежной стоимости.</Text>
            <Text style={styles.version}>Версия {VERSION}</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

export default function App() {
  const [screen, setScreen] = useState<Mode | 'menu' | 'profile'>('menu');
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<Player | null>(null);
  const [loading, setLoading] = useState(true);
  const [restoreError, setRestoreError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const action = useRef(false);
  useEffect(() => {
    let active = true;
    const restore = async () => {
      setLoading(true); setRestoreError('');
      try {
        const saved = await SecureStore.getItemAsync(TOKEN_KEY);
        if (!saved) return;
        try {
          const result = await api<{ user: Player }>('/api/me', 'GET', undefined, saved);
          if (active) { setToken(saved); setUser(result.user); }
        } catch (e) {
          if (e instanceof ApiError && e.status === 401) await SecureStore.deleteItemAsync(TOKEN_KEY);
          else throw e;
        }
      } catch (e) { if (active) setRestoreError(e instanceof Error ? e.message : 'Не удалось восстановить сессию.'); }
      finally { if (active) setLoading(false); }
    };
    void restore();
    return () => { active = false; };
  }, [attempt]);
  const onAuth = async (result: AuthResult) => {
    // If device storage fails, keep the current valid session in memory.
    try { await SecureStore.setItemAsync(TOKEN_KEY, result.token); }
    catch { Alert.alert('Сессия', 'Не удалось сохранить вход на устройстве. После закрытия потребуется войти снова.'); }
    setToken(result.token); setUser(result.user); setScreen('menu');
  };
  const logout = async () => {
    if (!token || action.current) return;
    action.current = true;
    try {
      try { await api('/api/auth/logout', 'POST', undefined, token); }
      catch (e) { if (!(e instanceof ApiError && e.status === 401)) throw e; }
      await SecureStore.deleteItemAsync(TOKEN_KEY);
      setToken(null); setUser(null); setScreen('menu');
    } catch (e) { Alert.alert('Выход', e instanceof Error ? e.message : 'Не удалось выйти.'); }
    finally { action.current = false; }
  };
  const refresh = async () => {
    if (!token || action.current) return;
    action.current = true;
    try { const result = await api<{ user: Player }>('/api/me', 'GET', undefined, token); setUser(result.user); }
    catch (e) {
      if (e instanceof ApiError && e.status === 401) {
        try { await SecureStore.deleteItemAsync(TOKEN_KEY); setUser(null); setToken(null); }
        catch { Alert.alert('Сессия', 'Не удалось удалить сохранённую сессию.'); }
      } else Alert.alert('Баланс', e instanceof Error ? e.message : 'Не удалось обновить баланс.');
    } finally { action.current = false; }
  };
  return <SafeAreaProvider style={styles.container}><MotionProvider><Appear key={loading||restoreError?'restore':user&&token?screen:'auth'} variant="screen" style={styles.container}>{loading || restoreError ? (
    <SafeAreaView style={[styles.container, authStyles.center]}><StatusBar style="light" />
      <Text style={styles.brand}>RAISE CLUB</Text>
      {loading ? <><View style={authStyles.skeleton} /><ActivityIndicator color={colors.gold} /><Text style={authStyles.note}>Подключение к клубу</Text></> : <><Text style={authStyles.error}>{restoreError}</Text><MotionPressable accessibilityRole="button" onPress={() => setAttempt(x => x + 1)} style={authStyles.primary}><Text style={styles.playText}>Повторить</Text></MotionPressable></>}
    </SafeAreaView>
  ) : user && token ? (screen === 'profile' ? <ProfileScreen token={token} user={user} onBack={() => setScreen('menu')} onSaved={setUser} /> : screen !== 'menu' ? <RoomsScreen token={token} user={user} mode={screen} onBack={() => {setScreen('menu');void refresh();}} /> : <ClubMenu onGame={setScreen} onProfile={() => setScreen('profile')} user={user} onLogout={() => Alert.alert('Выход', 'Выйти из аккаунта?', [{text: 'Отмена', style: 'cancel'}, {text: 'Выйти', style: 'destructive', onPress: () => void logout()}])} onRefresh={() => void refresh()} />) : <AuthScreen onAuth={onAuth} />}</Appear></MotionProvider></SafeAreaProvider>;
}

const authStyles = StyleSheet.create({
  label: { color: colors.muted, fontSize: 13, marginTop: 16, marginBottom: 8 },
  input: { color: colors.text, backgroundColor: colors.surface, borderColor: colors.line, borderWidth: 1, borderRadius: radius.control, minHeight: 50, paddingHorizontal: 12, fontSize: 16 },
  primary: { backgroundColor: colors.emerald, borderWidth: 1, borderColor: colors.gold, borderRadius: radius.control, minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 20, paddingHorizontal: 20 },
  error: { color: '#F18C97', fontSize: 14, marginTop: 12, lineHeight: 20 },
  note: { color: colors.muted, fontSize: 12, lineHeight: 18, textAlign: 'center', marginTop: 15 },
  username: { color: colors.text, fontSize: 15, marginTop: 5 },
  center: { justifyContent: 'center', alignItems: 'center', paddingHorizontal: 24 },
  skeleton: { backgroundColor: colors.surface, height: 24, width: 150, marginVertical: 24, borderRadius: radius.control },
});
