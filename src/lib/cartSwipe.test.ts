import assert from 'node:assert/strict';
import test from 'node:test';
import {
  SWIPE_REVEAL_WIDTH,
  computeSwipeOffsetPx,
  getOffsetForSide,
  resolveSwipeRelease,
} from './cartSwipe';

test('first slide left or right reveals the red delete bin without deleting', () => {
  assert.deepEqual(resolveSwipeRelease('closed', -60), {
    nextSide: 'left',
    shouldDelete: false,
  });
  assert.deepEqual(resolveSwipeRelease('closed', 60), {
    nextSide: 'right',
    shouldDelete: false,
  });
  // Even a huge first slide only reveals the bin so two-slide confirmation stays intentional
  assert.deepEqual(resolveSwipeRelease('closed', -180), {
    nextSide: 'left',
    shouldDelete: false,
  });
});

test('tiny accidental tap or jitter snaps back closed', () => {
  assert.deepEqual(resolveSwipeRelease('closed', -12), {
    nextSide: 'closed',
    shouldDelete: false,
  });
  assert.deepEqual(resolveSwipeRelease('closed', 18), {
    nextSide: 'closed',
    shouldDelete: false,
  });
});

test('second slide in same direction triggers delete while opposite slide closes', () => {
  assert.deepEqual(resolveSwipeRelease('left', -65), {
    nextSide: 'left',
    shouldDelete: true,
  });
  assert.deepEqual(resolveSwipeRelease('left', 45), {
    nextSide: 'closed',
    shouldDelete: false,
  });
  assert.deepEqual(resolveSwipeRelease('left', -10), {
    nextSide: 'left',
    shouldDelete: false,
  });

  assert.deepEqual(resolveSwipeRelease('right', 65), {
    nextSide: 'right',
    shouldDelete: true,
  });
  assert.deepEqual(resolveSwipeRelease('right', -45), {
    nextSide: 'closed',
    shouldDelete: false,
  });
});

test('computeSwipeOffsetPx applies base position and soft rubber-band past reveal width', () => {
  assert.equal(getOffsetForSide('closed'), 0);
  assert.equal(getOffsetForSide('left'), -SWIPE_REVEAL_WIDTH);
  assert.equal(getOffsetForSide('right'), SWIPE_REVEAL_WIDTH);

  const dragLeft = computeSwipeOffsetPx('closed', -50);
  assert.equal(dragLeft, -50);

  const overDragLeft = computeSwipeOffsetPx('left', -40);
  assert.ok(overDragLeft < -SWIPE_REVEAL_WIDTH);
  assert.ok(overDragLeft > -(SWIPE_REVEAL_WIDTH + 40));
});
