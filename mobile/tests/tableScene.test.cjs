const test = require('node:test');
const assert = require('node:assert/strict');
const { tableScene } = require('../tableLayout.ts');
const screens = [
  [270, 440],
  [280, 280],
  [320, 438],
  [375, 482],
  [736, 331],
  [914, 369],
  [280, 560],
  [320, 460],
  [320, 568],
  [360, 720],
  [375, 667],
  [393, 761],
  [412, 804],
  [518, 450],
  [519, 284],
  [520, 260],
  [544, 300],
  [568, 272],
  [600, 280],
  [640, 310],
  [716, 323],
  [780, 340],
  [812, 340],
  [844, 354],
  [895, 370],
  [939, 389],
  [1024, 728],
  [768, 980],
  [1366, 1024],
];
function intersects(a, b) {
  return (
    a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height
  );
}
for (const raising of [false, true])
  for (const omaha of [false, true]) {
    test(
      (omaha ? 'Omaha' : 'Holdem') + (raising ? ' raising' : ' playing') + ': no collisions, even after rotation',
      () => {
        for (const [w, h] of screens)
          for (let count = 2; count <= 6; count++) {
            const l = tableScene(w, h, count, omaha, raising);
            const all = [...l.places, l.board, l.actions, ...(l.panel ? [l.panel] : [])];
            assert.equal(l.places.length, count);
            assert.equal(l.fanWidth, l.cardWidth + l.cardStep * (omaha ? 3 : 1));
            assert.ok(l.cardStep >= l.cardWidth * 0.71);
            assert.equal(l.board.width, l.boardWidth * 5 + 16);
            assert.equal(l.board.height, Math.round(l.boardWidth * 1.53) + 24);
            assert.equal(!!l.panel, raising);
            assert.ok(l.places.slice(1).every(p => p.top < l.places[0].top));
            for (const [i, a] of all.entries()) {
              const msg = JSON.stringify({ w, h, count, i, a });
              assert.ok(
                a.left >= 0 && a.top >= l.header && a.left + a.width <= l.width && a.top + a.height <= l.height,
                msg
              );
              for (const b of all.slice(i + 1)) assert.ok(!intersects(a, b), msg + JSON.stringify(b));
            }
          }
      }
    );
  }
test('editor docks right in landscape and above bottom actions in portrait', () => {
  const wide = tableScene(810, 337, 6, true, true),
    narrow = tableScene(337, 810, 6, true, true);
  assert.ok(wide.panel.left > wide.board.left + wide.board.width);
  assert.ok(narrow.panel.top > narrow.places[0].top + narrow.places[0].height);
  assert.equal(tableScene(810, 337, 6, true, false).panel, null);
});
