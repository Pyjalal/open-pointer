const assert = require('node:assert/strict');
const { test } = require('node:test');
const { makeAnchor, findAnchor, shiftedPoint } = require('../src/tracking.cjs');

test('drawing follows translated visual content and hides if it disappears', () => {
  const width = 190;
  const height = 160;
  function frame(positions) {
    const pixels = new Uint8Array(width * height).fill(22);
    for (const [left, top] of positions) {
      let random = 1337;
      for (let y = 0; y < 40; y++) {
        for (let x = 0; x < 42; x++) {
          random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
          pixels[(top + y) * width + left + x] = 30 + (random >>> 25) * 6;
        }
      }
    }
    return { width, height, pixels };
  }
  const point = { x: 76 / 189, y: 86 / 159, shape: 'arrow', fromX: .65, fromY: .75 };
  const anchor = makeAnchor(frame([[55, 66]]), point);
  assert.ok(anchor);
  const match = findAnchor(anchor, frame([[68, 36]]));
  assert.deepEqual([match.x - anchor.x, match.y - anchor.y], [13, -30]);
  const arrow = shiftedPoint(anchor, match);
  assert.ok(Math.abs(arrow.x - 89 / 189) < .0001);
  assert.ok(Math.abs(arrow.fromY - (.75 - 30 / 159)) < .0001);
  assert.equal(findAnchor(anchor, frame([])), null);
  assert.equal(findAnchor(anchor, frame([[10, 30], [125, 95]])), null);
  assert.equal(makeAnchor(frame([]), point), null);
});
