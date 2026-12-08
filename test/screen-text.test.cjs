const assert = require('node:assert/strict');
const { test } = require('node:test');
const { anchorReply } = require('../src/screen-text.cjs');

function label(text, left, top) {
  return text.split(' ').map((word, index) => ({
    text: word, left: left + index * .048, right: left + index * .048 + .043,
    top, bottom: top + .035,
  }));
}

test('a nearby exact screen label corrects a model marker', () => {
  const point = { x: .62, y: .22, label: 'Publish checklist button', hint: 'Publish the final checklist.' };
  const reply = anchorReply({ text: 'Try Publish checklist.', point }, [label('Publish checklist', .71, .415)]);
  assert.equal(reply.point.textAnchored, true);
  assert.ok(reply.point.x > .72 && reply.point.x < .78);
  assert.ok(reply.point.y > .42 && reply.point.y < .45);
  assert.equal(reply.point.labelBox.x, .71);
  assert.ok(reply.point.labelBox.width > .08);
  assert.equal(reply.point.hint, point.hint);
});

test('missing, distant, and indistinguishable labels leave the original point alone', () => {
  const point = { x: .5, y: .4, label: 'Continue' };
  const answer = { point };
  assert.equal(anchorReply(answer, []).point, point);
  assert.equal(anchorReply(answer, [label('Continue', .015, .05)]).point, point);
  assert.equal(anchorReply(answer, [label('Continue', .35, .4), label('Continue', .57, .4)]).point, point);
  assert.equal(anchorReply(answer, [label('Continue reading', .47, .39), label('Continue', .7, .45)]).point.textAnchored, true);
});

test('each visible walkthrough step uses its own screen label', () => {
  const first = { x: .22, y: .45, label: 'Save draft' };
  const next = { x: .7, y: .39, label: 'Publish checklist', shape: 'arrow', fromX: .4, fromY: .4 };
  const response = anchorReply({ point: first, steps: [first, next] }, [
    label('Save draft', .2, .63), label('Publish checklist', .66, .43),
  ]);
  assert.deepEqual(response.point, response.steps[0]);
  assert.ok(response.steps.every(step => step.textAnchored));
  assert.equal(response.steps[1].fromX, next.fromX);
});

test('explicit requests can use unique visible labels when the model omits coordinates', () => {
  const lines = [label('Publish checklist', .71, .415), label('Save draft', .2, .63)];
  const answer = { text: 'Use the checklist controls.' };
  const single = anchorReply(answer, lines, 'Point at the green Publish checklist button.');
  assert.equal(single.point.label, 'Publish checklist');
  const ordered = anchorReply(answer, lines, 'Guide me through this: first Save draft, then Publish checklist.');
  assert.deepEqual(ordered.steps.map(step => step.label), ['Save draft', 'Publish checklist']);
  assert.equal(anchorReply(answer, [...lines, label('Publish checklist', .2, .4)], 'Point at Publish checklist.').point, undefined);
  assert.equal(anchorReply(answer, lines, 'What does Publish checklist do?').point, undefined);
  const underlined = anchorReply(answer, lines, 'Please underline Publish checklist.');
  assert.equal(underlined.point.shape, 'underline');
  assert.equal(underlined.point.labelBox.x, .71);
  assert.equal(anchorReply(answer, lines, 'Frame Save draft.').point.shape, 'frame');
  assert.deepEqual(anchorReply(answer, lines, 'Highlight Save draft.').point.box,
    anchorReply(answer, lines, 'Frame Save draft.').point.labelBox);
});
