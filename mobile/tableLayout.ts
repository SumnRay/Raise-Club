/**
 * Seats are in clockwise order with the authenticated player at index 0.
 * A null entry is a spacer, not an actual seat. The two rails never overlap
 * the central board because they are laid out in normal flex flow.
 */
export function seatRails(count: number): { top: number[]; bottom: (number | null)[] } {
  switch (count) {
    case 2: return { top: [1], bottom: [0] };
    case 3: return { top: [1, 2], bottom: [0] };
    case 4: return { top: [1, 2, 3], bottom: [0] };
    case 5: return { top: [2, 3], bottom: [1, 0, 4] };
    case 6: return { top: [2, 3, 4], bottom: [1, 0, 5] };
    default: return { top: [], bottom: [0] };
  }
}

/** Widths are based on the safe-area content, not the physical display. */
export function tableLayout(availableWidth: number, landscape: boolean) {
  const width = Math.max(1, availableWidth);
  const wide = landscape && width >= 560;
  const gap = 12;
  const sideWidth = wide ? Math.min(256, Math.max(192, Math.floor(width * 0.32))) : width;
  const tableWidth = wide ? width - sideWidth - gap : width;
  // 5 cards, 4 gaps of 4 and 20 dp padding + 6 dp border on the felt.
  const boardCardWidth = Math.max(16, Math.min(48, Math.floor((tableWidth - 42) / 5)));
  const holeCardWidth = Math.max(28, Math.min(wide ? 42 : 48, Math.floor((sideWidth - 20) / 4)));
  return { wide, gap, sideWidth, tableWidth, boardCardWidth, holeCardWidth };
}
