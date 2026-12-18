import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dragProgress, isCloseSwipe, shouldCloseOnRelease } from '../src/lib/drawerGesture.js';

test('only a clear right-to-left drag starts the close swipe', () => {
  assert.equal(isCloseSwipe(-30, 4), true);
  assert.equal(isCloseSwipe(-5, 0), false, 'tiny moves stay taps');
  assert.equal(isCloseSwipe(30, 0), false, 'left-to-right does nothing');
  assert.equal(isCloseSwipe(-30, -40), false, 'vertical scrolling wins');
});

test('the drawer follows the finger and never opens further than fully open', () => {
  assert.equal(dragProgress(0, 300), 1);
  assert.equal(dragProgress(-150, 300), 0.5);
  assert.equal(dragProgress(-400, 300), 0);
  assert.equal(dragProgress(80, 300), 1);
});

test('release closes past a third of the panel or on a fast flick, else snaps back', () => {
  assert.equal(shouldCloseOnRelease(-120, 0, 300), true);
  assert.equal(shouldCloseOnRelease(-60, -0.1, 300), false);
  assert.equal(shouldCloseOnRelease(-40, -1.2, 300), true);
  assert.equal(shouldCloseOnRelease(-5, -2, 300), false);
});
