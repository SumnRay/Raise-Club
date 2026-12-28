import React, { useEffect, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from 'react-native';
import { CardBack, CardSlot, PlayingCard } from './PlayingCard';
import { cardHeight } from './cardLayout';
import { TRAVEL, FLIP, FACE } from './motionPolicy';
import { dealPlan, DEAL_DURATION_MS, type DealSnapshot } from './dealPlan';

/** Keep the system Reduce Motion setting respected without adding any dependency. */
export function useReduceMotion() {
  const [reduce, setReduce] = useState(true);
  useEffect(() => {
    let mounted = true;
    let changed = false;
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', value => {
      changed = true;
      if (mounted) setReduce(value);
    });
    AccessibilityInfo.isReduceMotionEnabled()
      .then(value => {
        if (mounted && !changed) setReduce(value);
      })
      .catch(() => {
        /* Keep animation disabled if setting cannot be read. */
      });
    return () => {
      mounted = false;
      listener.remove();
    };
  }, []);
  return reduce;
}

function DealtCard({
  card,
  width,
  index,
  count,
  delay,
  reduceMotion,
  showSlot,
}: {
  card: string;
  width: number;
  index: number;
  count: number;
  delay: number | null;
  reduceMotion: boolean;
  showSlot: boolean;
}) {
  // Capture the original mounting decision; later renders may plan this card as already present.
  const entrance = useRef({ delay, animate: delay !== null && !reduceMotion }).current;
  const [progress] = useState(() => new Animated.Value(entrance.animate ? 0 : 1));
  const [settled, setSettled] = useState(!entrance.animate);
  const finished = useRef(!entrance.animate);
  useEffect(() => {
    if (reduceMotion || finished.current) {
      finished.current = true;
      progress.setValue(1);
      setSettled(true);
      return;
    }
    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      delay: entrance.delay ?? 0,
      duration: DEAL_DURATION_MS,
      easing: Easing.linear,
      useNativeDriver: true,
      isInteraction: false,
    });
    animation.start(({ finished: done }) => {
      if (done) {
        finished.current = true;
        setSettled(true);
      }
    });
    return () => animation.stop();
  }, [progress, entrance, reduceMotion]);

  // Release the extra animated views after landing; the face stays in the same slot.
  if (settled || reduceMotion) return <PlayingCard card={card} width={width} />;

  const offsetX = ((count - 1) / 2 - index) * (width + 4);
  const height = cardHeight(width);
  const translationX = progress.interpolate({
    inputRange: [...TRAVEL.times],
    outputRange: TRAVEL.remaining.map(t => offsetX * t),
  });
  const translationY = progress.interpolate({
    inputRange: [...TRAVEL.times],
    outputRange: TRAVEL.remaining.map(t => -height * 0.85 * t),
  });
  const opacity = progress.interpolate({ inputRange: [0, 0.06, 0.18, 1], outputRange: [0, 0.55, 1, 1] });
  const turn = progress.interpolate({ inputRange: [...FLIP.times], outputRange: [...FLIP.scale] });
  const sizeY = progress.interpolate({ inputRange: [0, 0.36, 0.62, 1], outputRange: [0.94, 0.985, 1, 1] });
  const behind = progress.interpolate({ inputRange: [...FACE.times], outputRange: FACE.visible.map(v => 1 - v) });
  const face = progress.interpolate({ inputRange: [...FACE.times], outputRange: [...FACE.visible] });
  return (
    <View style={{ width, height, zIndex: 2 }}>
      {showSlot ? <CardSlot width={width} /> : null}
      <Animated.View
        style={[
          styles.layer,
          {
            opacity,
            transform: [
              { translateX: translationX },
              { translateY: translationY },
              { scaleX: turn },
              { scaleY: sizeY },
            ],
          },
        ]}
      >
        <Animated.View
          accessible={false}
          importantForAccessibility="no-hide-descendants"
          style={[styles.layer, { opacity: behind }]}
        >
          <CardBack width={width} />
        </Animated.View>
        <Animated.View style={[styles.layer, { opacity: face }]}>
          <PlayingCard card={card} width={width} />
        </Animated.View>
      </Animated.View>
    </View>
  );
}

/** The server snapshot is never modified; animation uses only received cards. */
export function DealRow({
  cards,
  handKey,
  width,
  fixedSlots,
  reduceMotion,
  step,
}: {
  cards: readonly string[];
  handKey: string | null;
  width: number;
  fixedSlots?: number;
  reduceMotion: boolean;
  step?: number;
}) {
  const previous = useRef<DealSnapshot | null>(null);
  const current: DealSnapshot = { handKey, cards };
  const count = fixedSlots ?? cards.length;
  const plan = dealPlan(previous.current, current, count);
  useEffect(() => {
    previous.current = { handKey, cards: [...cards] };
  }, [handKey, cards]);
  if (count === 0) return null;
  return (
    <View style={[styles.row, step !== undefined && { gap: 0 }]}>
      {plan.map((item, index) => {
        const half = index - (count - 1) / 2;
        return (
          <View
            key={item.key}
            style={
              step === undefined
                ? undefined
                : {
                    marginLeft: index === 0 ? 0 : step - width,
                    transform: [{ rotate: half * (count > 2 ? 3 : 7) + 'deg' }],
                  }
            }
          >
            {item.card ? (
              <DealtCard
                card={item.card}
                width={width}
                index={index}
                count={count}
                delay={item.delay}
                reduceMotion={reduceMotion}
                showSlot={fixedSlots !== undefined}
              />
            ) : (
              <CardSlot width={width} />
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 4 },
  layer: { ...StyleSheet.absoluteFill },
});
