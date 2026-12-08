const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const path = require('node:path');
const test = require('node:test');
const vm = require('node:vm');

const context = { window: {} };
vm.runInNewContext(readFileSync(path.join(__dirname, '..', 'src', 'visual-guides.js'), 'utf8'), context);
const { match } = context.window.openPointerGuides;
const { cameraExplanation } = require('../src/visual-guides.js');

test('Pi camera purpose questions work without a pointing command or readable label', () => {
  const excerpt = 'Connect the Raspberry Pi 4 Camera Module with a standard camera cable.';
  const question = 'What does the CAMERA connector do on a Raspberry Pi?';
  const target = { label: 'CAMERA connector', x: .4, y: .3 };
  assert.deepEqual(cameraExplanation(excerpt, question, [target]).point, target);
  const answer = cameraExplanation(excerpt, question, []);
  assert.match(answer.text, /separate 15-pin ribbon cable/);
  assert.equal(answer.point, undefined);
  assert.equal(cameraExplanation(excerpt, 'What does the power switch do?', [target]), null);
  assert.match(cameraExplanation(excerpt, 'Point to the CAMERA connector and explain what it is.', []).text, /carries data/);
  assert.match(cameraExplanation(excerpt, 'What goes into this socket?', []).text, /15-pin ribbon cable/);
  assert.match(cameraExplanation(excerpt, 'Which way should the ribbon face?', []).text, /contacts facing away/);
  assert.match(cameraExplanation(excerpt, 'How do I connect the camera module?', []).text, /disconnect power/i);
  assert.equal(cameraExplanation(excerpt, 'What cable do I need for my Raspberry Pi 5?', []), null);
  assert.equal(cameraExplanation(excerpt, 'What plugs into the USB socket?', []), null);
  assert.equal(cameraExplanation(excerpt, 'What goes into the 40-pin connector?', []), null);
});

test('a local article about a Pi camera connector offers the walkthrough', () => {
  for (const text of [
    'Connect the Raspberry Pi Camera Module with the standard camera cable.',
    'Install the camera module on Raspberry Pi 4 Model B.',
    'Attach the Raspberrv P1 camera modu1e to a Raspberry Pi 4.',
    'Attach the Raspberry\nPi 4 camera\nmodule.',
  ]) assert.equal(match(text), true, text);
});

test('unrelated content and explicit incompatible hardware do not offer the Pi 4 walkthrough', () => {
  for (const text of [
    'Raspberry Pi CPU performance and a new software module',
    'A new camera module was released for Raspberry Pi.',
    'Install a Raspberry Pi USB webcam using a USB cable.',
    'Connect the USB camera module on Raspberry Pi 4.',
    'Install the camera module on a Raspberry Pi 5.',
    'Raspberry Pi Zero camera connector setup.',
    'Install a Raspberry Pi 3 camera module.',
    'Connect the CSI camera on a Jetson.',
  ]) assert.equal(match(text), false, text);
});
