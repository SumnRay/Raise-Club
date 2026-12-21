/** Pure planning: only newly received server cards may be animated. */
export type DealSnapshot = { handKey: string | null; cards: readonly string[] };
export const DEAL_SPACING_MS = 140;
export const DEAL_DURATION_MS = 430;

/**
 * An initial render with an already-populated snapshot is static (reconnect).
 * A new hand or appended cards deal from left to right. Matching existing
 * cards retain their keys so refreshes/timers/orientation cannot redeal them.
 * A correction within a hand is shown without a misleading deal animation.
 */
export function dealPlan(previous: DealSnapshot | null, current: DealSnapshot, slots: number) {
  let next = 0;
  const newHand = previous !== null && previous.handKey !== current.handKey;
  return Array.from({length: slots}, (_, index) => {
    const card = current.cards[index] ?? null;
    const animate = !!card && !!current.handKey && previous !== null
      && (newHand || !previous.cards[index]);
    const delay = animate ? next++ * DEAL_SPACING_MS : null;
    return {
      card,
      key: (current.handKey ?? 'idle') + ':' + index + ':' + (card ?? 'empty'),
      delay,
    };
  });
}
