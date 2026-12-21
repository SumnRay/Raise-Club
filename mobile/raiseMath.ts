export type Legal = { call: number; min: number; max: number; canRaise: boolean };
export type RaiseRange = { min: number; max: number; short: boolean };

/** Server amounts represent the total committed by this player on this street. */
export function raiseRange(legal: Legal): RaiseRange | null {
  if (!legal.canRaise) return null;
  return { min: Math.min(legal.min, legal.max), max: legal.max, short: legal.max < legal.min };
}
export function clampRaise(amount: number, range: RaiseRange): number {
  return Math.min(range.max, Math.max(range.min, Math.round(amount)));
}
export function raiseAtFraction(fraction: number, range: RaiseRange) {
  return clampRaise(range.min + Math.max(0, Math.min(1, fraction)) * (range.max - range.min), range);
}
export function raiseFraction(amount: number, range: RaiseRange) {
  return range.max === range.min ? 1 : (clampRaise(amount, range) - range.min) / (range.max - range.min);
}
export function potRaise(legal: Legal, street: number, pot: number, factor: number) {
  const range = raiseRange(legal);
  if (!range) return null;
  // Call the outstanding amount, then raise by the fraction of the pot after that call.
  return clampRaise(street + legal.call + (pot + legal.call) * factor, range);
}
export function raiseMove(amount: number, legal: Legal): { move: 'allin' | 'raise'; amount?: number } | null {
  const range = raiseRange(legal);
  if (!range || !Number.isSafeInteger(amount) || amount < range.min || amount > range.max) return null;
  return amount === range.max ? {move:'allin'} : {move:'raise', amount};
}
