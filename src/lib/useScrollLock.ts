import { useEffect } from 'react';

let activeScrollLocks = 0;
let savedScrollY = 0;
let savedHtmlOverflow = '';
let savedBodyOverflow = '';
let savedBodyPosition = '';
let savedBodyTop = '';
let savedBodyWidth = '';
let savedHtmlOverscroll = '';
let savedBodyOverscroll = '';

function lockDocumentScroll() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (activeScrollLocks === 0) {
    const html = document.documentElement;
    const body = document.body;
    savedScrollY = window.scrollY || window.pageYOffset || 0;
    savedHtmlOverflow = html.style.overflow;
    savedBodyOverflow = body.style.overflow;
    savedBodyPosition = body.style.position;
    savedBodyTop = body.style.top;
    savedBodyWidth = body.style.width;
    savedHtmlOverscroll = html.style.overscrollBehavior;
    savedBodyOverscroll = body.style.overscrollBehavior;

    html.style.overflow = 'hidden';
    html.style.overscrollBehavior = 'none';
    body.style.overflow = 'hidden';
    body.style.overscrollBehavior = 'none';
    body.style.position = 'fixed';
    body.style.top = `-${savedScrollY}px`;
    body.style.width = '100%';
  }
  activeScrollLocks += 1;
}

function unlockDocumentScroll() {
  if (typeof window === 'undefined' || typeof document === 'undefined') return;
  if (activeScrollLocks <= 0) return;
  activeScrollLocks -= 1;
  if (activeScrollLocks === 0) {
    const html = document.documentElement;
    const body = document.body;
    html.style.overflow = savedHtmlOverflow;
    html.style.overscrollBehavior = savedHtmlOverscroll;
    body.style.overflow = savedBodyOverflow;
    body.style.overscrollBehavior = savedBodyOverscroll;
    body.style.position = savedBodyPosition;
    body.style.top = savedBodyTop;
    body.style.width = savedBodyWidth;
    window.scrollTo({ top: savedScrollY, behavior: 'auto' });
  }
}

/**
 * Reference-counted scroll lock so any open popup/sheet prevents background scrolling
 * even when nested dialogs open/close inside another modal.
 */
export function useScrollLock(locked: boolean) {
  useEffect(() => {
    if (!locked) return;
    lockDocumentScroll();
    return () => {
      unlockDocumentScroll();
    };
  }, [locked]);
}
