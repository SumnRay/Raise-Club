import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, View, type GestureResponderEvent } from 'react-native';
import { theme } from './theme';
import type { Box } from './tableLayout';
import { Appear, MotionPressable } from './Motion';
import {
  raiseRange,
  clampRaise,
  potRaise,
  raiseAtFraction,
  raiseFraction,
  raiseMove,
  type Legal,
  type RaiseRange,
} from './raiseMath';

const { colors } = theme;
type Action = (move: string, amount?: number) => void;

function ActionButton({
  label,
  onPress,
  disabled = false,
  tone = 'neutral',
  selected = false,
  small = false,
  hint,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: 'neutral' | 'call' | 'raise' | 'fold';
  selected?: boolean;
  small?: boolean;
  hint?: string;
}) {
  return (
    <MotionPressable
      accessibilityRole="button"
      accessibilityLabel={hint ?? label}
      accessibilityState={{ disabled, selected }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, styles[tone], small && styles.small, selected && styles.selected]}
    >
      <Text
        numberOfLines={1}
        maxFontSizeMultiplier={1.18}
        adjustsFontSizeToFit
        minimumFontScale={0.75}
        style={[styles.label, small && styles.smallLabel, !small && { fontSize: 15 }]}
      >
        {label}
      </Text>
    </MotionPressable>
  );
}

function RaiseSlider({
  value,
  range,
  step,
  disabled,
  onChange,
  onDrag,
}: {
  value: number;
  range: RaiseRange;
  step: number;
  disabled: boolean;
  onChange: (v: number) => void;
  onDrag: (v: boolean) => void;
}) {
  const [width, setWidth] = useState(0);
  const fraction = raiseFraction(value, range);
  const locked = disabled || range.min === range.max;
  function setFromTouch(event: GestureResponderEvent) {
    if (!locked && width > 24)
      onChange(raiseAtFraction((event.nativeEvent.locationX - 12) / (width - 24), range));
  }
  useEffect(() => () => onDrag(false), [onDrag]);
  return (
    <View style={styles.sliderRow}>
      <ActionButton
        label="−"
        hint="Уменьшить ставку"
        onPress={() => onChange(clampRaise(value - step, range))}
        disabled={locked || value <= range.min}
        small
      />
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Сумма повышения"
        accessibilityState={{ disabled: locked }}
        accessibilityValue={{ min: range.min, max: range.max, now: value }}
        accessibilityActions={[
          { name: 'increment', label: 'Увеличить' },
          { name: 'decrement', label: 'Уменьшить' },
        ]}
        onAccessibilityAction={e => {
          if (!locked)
            onChange(clampRaise(value + (e.nativeEvent.actionName === 'increment' ? step : -step), range));
        }}
        onLayout={e => setWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => !locked}
        onMoveShouldSetResponder={() => !locked}
        onResponderGrant={e => {
          onDrag(true);
          setFromTouch(e);
        }}
        onResponderMove={setFromTouch}
        onResponderRelease={() => onDrag(false)}
        onResponderTerminate={() => onDrag(false)}
        onResponderTerminationRequest={() => false}
        style={[styles.trackTouch, locked && { opacity: 0.55 }]}
      >
        <View pointerEvents="none" style={styles.track}>
          <View style={[styles.trackFill, { width: `${fraction * 100}%` }]} />
        </View>
        <View
          pointerEvents="none"
          style={[styles.thumb, { left: Math.max(0, 12 + (width - 24) * fraction - 9) }]}
        />
      </View>
      <ActionButton
        label="+"
        hint="Увеличить ставку"
        onPress={() => onChange(clampRaise(value + step, range))}
        disabled={locked || value >= range.max}
        small
      />
    </View>
  );
}

type Props = {
  legal: Legal | null;
  street: number;
  pot: number;
  big: number;
  disabled: boolean;
  onAction: Action;
  onDrag: (v: boolean) => void;
  onOpen: (open: boolean) => void;
  row: Box;
  panel: Box | null;
};

/** The editor is local to this turn. Only an explicit confirmation reaches the server. */
export function BetControls({ legal, street, pot, big, disabled, onAction, onDrag, onOpen, row, panel }: Props) {
  const range = legal ? raiseRange(legal) : null;
  const [amount, setAmount] = useState(range?.min ?? 0);
  const value = range ? clampRaise(amount, range) : 0;
  const verb = legal?.call === 0 && street === 0 && legal.min === big ? 'Ставка' : 'Рейз';
  const callLabel = !legal
    ? 'Колл'
    : legal.call === 0
      ? '✓  Чек'
      : (legal.max === street + legal.call ? 'All-in ' : '✓  Колл ') + legal.call;
  function confirm() {
    const move = legal && raiseMove(value, legal);
    if (!disabled && move) {
      onDrag(false);
      onOpen(false);
      onAction(move.move, move.amount);
    }
  }
  if (!panel || !range || !legal)
    return (
      <Appear key="decide" style={[styles.row, styles.dock, row]}>
        <ActionButton
          label="×  Фолд"
          tone="fold"
          disabled={disabled || !legal}
          onPress={() => onAction('fold')}
        />
        <ActionButton
          label={callLabel}
          tone="call"
          disabled={disabled || !legal}
          onPress={() => onAction(legal?.call ? 'call' : 'check')}
        />
        <ActionButton
          label={'↑  ' + (range?.short ? 'All-in' : verb)}
          tone="raise"
          disabled={disabled || !range}
          onPress={() => {
            if (range) {
              setAmount(range.min);
              onOpen(true);
            }
          }}
        />
      </Appear>
    );
  return (
    <>
      <Appear key="raise-panel" style={[styles.panel, styles.dock, panel]}>
        <View style={styles.amountRow}>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.caption}>
            {range.short ? 'Короткий all-in' : verb + ' до'}
          </Text>
          <Text maxFontSizeMultiplier={1.15} style={styles.amount} accessibilityLiveRegion="polite">
            {value.toLocaleString('ru-RU')}
          </Text>
        </View>
        {range.min !== range.max ? (
          <>
            <View style={styles.row}>
              {[
                { label: 'Мин.', value: range.min },
                { label: '½', value: potRaise(legal, street, pot, 0.5) ?? range.min },
                { label: 'Банк', value: potRaise(legal, street, pot, 1) ?? range.min },
                { label: 'Макс.', value: range.max },
              ].map((preset, index) => (
                <ActionButton
                  key={index}
                  label={preset.label}
                  hint={['Минимум', 'Половина банка', 'Банк', 'Весь стек'][index] + ': ' + preset.value}
                  small
                  disabled={disabled}
                  selected={value === preset.value}
                  onPress={() => setAmount(preset.value)}
                />
              ))}
            </View>
            <RaiseSlider
              value={value}
              range={range}
              step={Math.max(1, big)}
              disabled={disabled}
              onChange={setAmount}
              onDrag={onDrag}
            />
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.caption}>
              Шаг ±{big} · Добавить {value - street}
            </Text>
          </>
        ) : (
          <Text style={styles.caption}>Весь стек · {value - street}</Text>
        )}
      </Appear>
      <Appear key="confirm-row" style={[styles.row, styles.dock, row]}>
        <ActionButton
          label="×  Отмена"
          onPress={() => {
            onOpen(false);
            onDrag(false);
          }}
        />
        <ActionButton
          label={value === range.max ? '↑  All-in ' + value : '↑  Подтвердить ' + value}
          tone="raise"
          disabled={disabled}
          onPress={confirm}
        />
      </Appear>
    </>
  );
}
const styles = StyleSheet.create({
  dock: { position: 'absolute' },
  row: { flexDirection: 'row', gap: 4, alignItems: 'stretch' },
  panel: {
    justifyContent: 'space-evenly',
    gap: 4,
    padding: 8,
    borderWidth: 1,
    borderColor: '#6C5B36',
    borderRadius: 15,
    backgroundColor: '#11261F',
  },
  button: {
    flex: 1,
    minWidth: 0,
    minHeight: 40,
    borderRadius: 11,
    borderWidth: 1,
    paddingHorizontal: 3,
    paddingVertical: 4,
    alignItems: 'center',
    justifyContent: 'center',
  },
  neutral: { backgroundColor: '#182920', borderColor: '#3F5144' },
  fold: { backgroundColor: '#AA4926', borderColor: '#DB7640' },
  call: { backgroundColor: '#18588D', borderColor: '#458DCA' },
  raise: { backgroundColor: '#13724E', borderColor: '#5BB687' },
  selected: { borderColor: '#E0C18A', backgroundColor: '#354238' },
  small: { minHeight: 35, paddingHorizontal: 1, paddingVertical: 3 },
  label: { fontSize: 12, fontWeight: '700', color: colors.text, includeFontPadding: false },
  smallLabel: { fontSize: 11 },
  amountRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 4,
    paddingHorizontal: 2,
  },
  caption: { fontSize: 11, color: colors.muted, flexShrink: 1 },
  amount: { fontSize: 18, fontWeight: '800', color: colors.gold, fontVariant: ['tabular-nums'] },
  sliderRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  trackTouch: { flex: 4, height: 32, justifyContent: 'center', position: 'relative' },
  track: { height: 4, marginHorizontal: 12, borderRadius: 2, backgroundColor: '#435349', overflow: 'hidden' },
  trackFill: { height: 4, backgroundColor: '#C5A568', borderRadius: 2 },
  thumb: {
    position: 'absolute',
    top: 7,
    width: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: '#E1C28A',
    borderWidth: 1,
    borderColor: '#F7E4B9',
  },
});
