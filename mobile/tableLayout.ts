/**
 * Seats are in clockwise order with the authenticated player at index 0.
 * A null entry is a spacer, not an actual seat. The stage assigns
 * side seats to the two non-hero slots of the lower rail.
 */
export function seatRails(count: number): { top: number[]; bottom: (number | null)[] } {
  switch (count) {
    case 2:
      return { top: [1], bottom: [0] };
    case 3:
      return { top: [1, 2], bottom: [0] };
    case 4:
      return { top: [1, 2, 3], bottom: [0] };
    case 5:
      return { top: [2, 3], bottom: [1, 0, 4] };
    case 6:
      return { top: [2, 3, 4], bottom: [1, 0, 5] };
    default:
      return { top: [], bottom: [0] };
  }
}

/** Legacy v0.6 layout retained for existing imports and tests. Widths are based on the safe-area content, not the physical display. */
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

/** One dp coordinate system, measured inside SafeAreaView. No device pixel ratios. */
export type Box = { left: number; top: number; width: number; height: number };
const limit = (n: number, min: number, max: number) => Math.round(Math.max(min, Math.min(n, max)));
const box = (x: number, y: number, width: number, height: number): Box => ({
  left: Math.round(x - width / 2),
  top: Math.round(y - height / 2),
  width,
  height,
});

export function tableScene(w: number, h: number, seats: number, omaha: boolean, raising: boolean) {
  const width = Math.max(270, Math.floor(w));
  const dockRight = raising && width >= 520 && width > h;
  const height = Math.max(raising && !dockRight ? 422 : 260, Math.floor(h));
  const panelWidth = limit(width * 0.275, 180, 244),
    panelHeight = 158;
  const actionHeight = limit(height * 0.115, 44, 55);
  const header = limit(height * 0.105, 38, 48);
  const actions = box(width / 2, height - 4 - actionHeight / 2, Math.min(width - 12, 628), actionHeight);
  const roomWidth = width - (dockRight ? panelWidth + 7 : 0);
  const arenaHeight = actions.top - header - 4 - (raising && !dockRight ? panelHeight + 4 : 0);
  const panel = !raising
    ? null
    : dockRight
      ? box(width - 5 - panelWidth / 2, header + arenaHeight / 2, panelWidth, panelHeight)
      : box(width / 2, actions.top - 4 - panelHeight / 2, Math.min(width - 12, 420), panelHeight);
  // Center the stage on tablets; extreme aspect ratios must not enlarge the hands.
  const span = Math.min(roomWidth, 1060, Math.max(440, Math.round(arenaHeight * 3.25)));
  const mid = Math.round(roomWidth / 2);
  const { top, bottom } = seatRails(seats);
  const sides = bottom.length === 3;
  const topH = limit(arenaHeight * 0.314, 49, 114);
  const heroH = limit(arenaHeight * 0.284, 46, 111);
  const topCenter = header + topH / 2;
  const heroCenter = header + arenaHeight - heroH / 2;
  const lane = arenaHeight - topH - heroH;
  const center = header + topH + lane / 2;
  const tall = lane >= 160 && span < 550 && sides;
  const badge = limit(span * 0.168, Math.min(87, Math.floor((span - 18) / 3), Math.floor((span - 124) / 2)), 124);
  const avatar = Math.min(limit(span * 0.104, 35, 63), topH < 69 ? Math.min(34, topH - 29) : topH - 34);
  const heroAvatar = Math.min(limit(span * 0.099, 34, 62), heroH - 4);
  const seatH = avatar + (avatar < 35 ? 29 : 34);
  const places: Box[] = [];
  const dist = Math.min(
    Math.max(badge + 4, span * 0.265),
    Math.max(0, (span - badge - 8) / Math.max(1, top.length - 1))
  );
  top.forEach((seat, index) => {
    places[seat] = box(mid + (index - (top.length - 1) / 2) * dist, topCenter, badge, seatH);
  });
  const sideOffset = Math.min((span - badge - 8) / 2, span * 0.375);
  if (sides) {
    const sideCenter = tall ? center + lane * 0.28 : center + Math.min(lane * 0.16, (lane - seatH) / 2 - 1);
    places[1] = box(mid - sideOffset, sideCenter, badge, seatH);
    places[seats - 1] = box(mid + sideOffset, sideCenter, badge, seatH);
  }
  // Opponents sit outside the five-slot lane. On tall screens the side pair
  // goes below the board instead, so the 5 cards can take the full width.
  const boardSpace = sides && !tall ? 2 * sideOffset - badge - 12 : span - 22;
  const boardWidth = limit(
    Math.floor(Math.min((boardSpace - 16) / 5 - 1, (lane - (tall ? seatH + 31 : 29)) / 1.53)),
    16,
    56
  );
  const rowWidth = boardWidth * 5 + 16,
    rowHeight = Math.round(boardWidth * 1.53);
  const boardCenter = tall && sides ? center - (seatH + 5) / 2 : center;
  const board = box(mid, boardCenter, rowWidth, rowHeight + 24);
  if (sides && tall) {
    const y =
      board.top + board.height + Math.max(3, (header + topH + lane - board.top - board.height - seatH) / 2);
    places[1].top = places[seats - 1].top = Math.round(y);
  }
  const slots = omaha ? 4 : 2;
  const heroLabel = limit(span * 0.15, 76, 108);
  const overlap = omaha ? 0.21 : 0.12;
  const cardWidth = limit(
    Math.min((heroH - 6) / 1.53, (span - heroLabel - heroAvatar - 26) / (1 + (slots - 1) * (1 - overlap))),
    21,
    omaha ? 49 : 55
  );
  const cardStep = Math.round(cardWidth * (1 - overlap));
  const fanWidth = cardWidth + (slots - 1) * cardStep;
  places[0] = box(mid, heroCenter, heroLabel + heroAvatar + fanWidth + 14, heroH);
  const railWidth = Math.min(span - 18, Math.max(rowWidth + 62, Math.round(span * (sides ? 0.76 : 0.84))));
  const railH = limit(arenaHeight * 0.718, 106, span < 550 ? 640 : 480);
  const felt = box(mid, center, railWidth, railH);
  return {
    width,
    height,
    header,
    actions,
    panel,
    dockRight,
    places,
    avatar,
    heroAvatar,
    heroLabel,
    board,
    boardWidth,
    cardWidth,
    cardStep,
    fanWidth,
    felt,
    seatH,
    topH,
    heroH,
  };
}
