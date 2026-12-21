export type Suit = 's' | 'h' | 'c' | 'd';
export type Pip = { x: number; y: number; inverted: boolean };

export const CARD_ASPECT = 1.53;
const pip = (x: number, y: number): Pip => ({ x, y, inverted: y > 0.5 });
const pair = (y: number): Pip[] => [pip(0.30, y), pip(0.70, y)];
/** Classic French-suited pip layouts, spread across the card face. */
const layouts: Record<string, Pip[]> = {
  '2': [pip(0.5, 0.21), pip(0.5, 0.79)],
  '3': [pip(0.5, 0.21), pip(0.5, 0.5), pip(0.5, 0.79)],
  '4': [...pair(0.21), ...pair(0.79)],
  '5': [...pair(0.21), pip(0.5, 0.5), ...pair(0.79)],
  '6': [...pair(0.21), ...pair(0.5), ...pair(0.79)],
  '7': [...pair(0.21), pip(0.5, 0.355), ...pair(0.5), ...pair(0.79)],
  '8': [...pair(0.21), pip(0.5, 0.355), ...pair(0.5), pip(0.5, 0.645), ...pair(0.79)],
  '9': [...pair(0.21), ...pair(0.405), pip(0.5, 0.5), ...pair(0.595), ...pair(0.79)],
  T: [...pair(0.21), pip(0.5, 0.3075), ...pair(0.405), ...pair(0.595), pip(0.5, 0.6925), ...pair(0.79)],
};

export function cardInfo(code: string) {
  if (!/^[2-9TJQKA][shcd]$/.test(code)) return null;
  const rank = code[0];
  return { rank, label: rank === 'T' ? '10' : rank, suit: code[1] as Suit,
    illustrated: /^[JQKA]$/.test(rank), pips: layouts[rank] ?? [] };
}
export function cardHeight(width: number) {
  return Math.round(width * CARD_ASPECT);
}
export function pipScale(count: number) {
  return count >= 9 ? 0.235 : count >= 7 ? 0.27 : count >= 4 ? 0.30 : 0.35;
}
