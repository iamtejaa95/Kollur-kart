export type SwipeOpenSide = 'closed' | 'left' | 'right';

export const SWIPE_REVEAL_WIDTH = 78;
export const SWIPE_OPEN_THRESHOLD = 28;
export const SWIPE_SECOND_DELETE_THRESHOLD = 50;
export const SWIPE_MAX_RUBBER_BAND = 112;
export const CART_SWIPE_HINT_KEY = 'kk_cart_swipe_hint_seen_v1';

/**
 * Clamp raw horizontal drag distance relative to current snap side with soft rubber-band resistance.
 * `left` open means the card is shifted LEFT (-SWIPE_REVEAL_WIDTH) so the right-side bin is visible.
 * `right` open means the card is shifted RIGHT (+SWIPE_REVEAL_WIDTH) so the left-side bin is visible.
 */
export function computeSwipeOffsetPx(startSide: SwipeOpenSide, deltaX: number): number {
  const base =
    startSide === 'left' ? -SWIPE_REVEAL_WIDTH : startSide === 'right' ? SWIPE_REVEAL_WIDTH : 0;
  const raw = base + deltaX;
  const max = SWIPE_REVEAL_WIDTH + SWIPE_MAX_RUBBER_BAND;
  if (raw > max) return max;
  if (raw < -max) return -max;
  if (raw > SWIPE_REVEAL_WIDTH) {
    return SWIPE_REVEAL_WIDTH + (raw - SWIPE_REVEAL_WIDTH) * 0.42;
  }
  if (raw < -SWIPE_REVEAL_WIDTH) {
    return -SWIPE_REVEAL_WIDTH + (raw + SWIPE_REVEAL_WIDTH) * 0.42;
  }
  return raw;
}

/**
 * Decide snap state and whether a second slide should trigger deletion.
 * - First slide (from closed) reveals the red trash bin on the dragged-away side.
 * - Second slide in the same direction (when already open) deletes the item.
 * - Sliding back toward center closes the bin cleanly.
 */
export function resolveSwipeRelease(
  startSide: SwipeOpenSide,
  deltaX: number
): { nextSide: SwipeOpenSide; shouldDelete: boolean } {
  if (startSide === 'closed') {
    if (deltaX <= -SWIPE_OPEN_THRESHOLD) {
      return { nextSide: 'left', shouldDelete: false };
    }
    if (deltaX >= SWIPE_OPEN_THRESHOLD) {
      return { nextSide: 'right', shouldDelete: false };
    }
    return { nextSide: 'closed', shouldDelete: false };
  }

  if (startSide === 'left') {
    if (deltaX <= -SWIPE_SECOND_DELETE_THRESHOLD) {
      return { nextSide: 'left', shouldDelete: true };
    }
    if (deltaX >= SWIPE_OPEN_THRESHOLD) {
      return { nextSide: 'closed', shouldDelete: false };
    }
    return { nextSide: 'left', shouldDelete: false };
  }

  // startSide === 'right'
  if (deltaX >= SWIPE_SECOND_DELETE_THRESHOLD) {
    return { nextSide: 'right', shouldDelete: true };
  }
  if (deltaX <= -SWIPE_OPEN_THRESHOLD) {
    return { nextSide: 'closed', shouldDelete: false };
  }
  return { nextSide: 'right', shouldDelete: false };
}

export function getOffsetForSide(side: SwipeOpenSide): number {
  if (side === 'left') return -SWIPE_REVEAL_WIDTH;
  if (side === 'right') return SWIPE_REVEAL_WIDTH;
  return 0;
}

export function hasSeenCartSwipeHint(): boolean {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(CART_SWIPE_HINT_KEY) === 'true';
  } catch {
    return true;
  }
}

export function markCartSwipeHintSeen(): void {
  try {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(CART_SWIPE_HINT_KEY, 'true');
    }
  } catch {
    // Ignore storage errors
  }
}
