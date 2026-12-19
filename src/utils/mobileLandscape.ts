interface LegacyFullscreenElement extends HTMLElement {
  webkitRequestFullscreen?: () => Promise<void> | void;
}

interface LegacyFullscreenDocument extends Document {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
}

interface LockableScreenOrientation {
  lock?: (orientation: 'landscape' | 'landscape-primary' | 'landscape-secondary') => Promise<void>;
  unlock?: () => void;
}

export function isMobileOrTouchDevice(): boolean {
  if (typeof window === 'undefined') return false;

  const coarsePointer = Boolean(window.matchMedia?.('(pointer: coarse)').matches);
  const touchPoints = typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0;
  const mobileUa =
    typeof navigator !== 'undefined' &&
    /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  const compactViewport = Math.min(window.innerWidth, window.innerHeight) <= 540;

  return coarsePointer || touchPoints || mobileUa || compactViewport;
}

export function isForcedCssLandscapeActive(): boolean {
  if (typeof window === 'undefined') return false;

  const w = window.innerWidth;
  const h = window.innerHeight;
  return h > w && w < 960 && (isMobileOrTouchDevice() || w <= 640);
}

export function getLogicalViewportSize(): {
  width: number;
  height: number;
  forcedLandscape: boolean;
} {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 720, forcedLandscape: false };
  }

  const forced = isForcedCssLandscapeActive();
  if (forced) {
    return {
      width: window.innerHeight,
      height: window.innerWidth,
      forcedLandscape: true,
    };
  }

  return {
    width: window.innerWidth,
    height: window.innerHeight,
    forcedLandscape: false,
  };
}

export function mapClientPointToLogical(
  clientX: number,
  clientY: number,
): { x: number; y: number } {
  if (typeof window === 'undefined' || !isForcedCssLandscapeActive()) {
    return { x: clientX, y: clientY };
  }

  return {
    x: clientY,
    y: window.innerWidth - clientX,
  };
}

export function mapPointerDeltaToLogical(
  dx: number,
  dy: number,
): { dx: number; dy: number } {
  if (typeof window === 'undefined' || !isForcedCssLandscapeActive()) {
    return { dx, dy };
  }

  return {
    dx: dy,
    dy: -dx,
  };
}

export function isDocumentFullscreen(): boolean {
  if (typeof document === 'undefined') return false;
  const doc = document as LegacyFullscreenDocument;
  return Boolean(doc.fullscreenElement || doc.webkitFullscreenElement);
}

async function tryEnterFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  if (isDocumentFullscreen()) return true;

  const root = document.documentElement as LegacyFullscreenElement;
  try {
    if (typeof root.requestFullscreen === 'function') {
      await root.requestFullscreen({ navigationUI: 'hide' });
      return true;
    }
    if (typeof root.webkitRequestFullscreen === 'function') {
      await root.webkitRequestFullscreen();
      return true;
    }
  } catch {
    // Ignore errors on browsers like iOS Safari where fullscreen API is restricted.
  }
  return isDocumentFullscreen();
}

async function tryLockLandscape(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof screen === 'undefined') return false;
  const orientation = screen.orientation as unknown as LockableScreenOrientation | undefined;
  if (!orientation || typeof orientation.lock !== 'function') return false;

  try {
    await orientation.lock('landscape');
    return true;
  } catch {
    // Ignore NotSupportedError / SecurityError on iOS Safari or non-fullscreen contexts.
    return false;
  }
}

export function syncRootLandscapeClass(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;

  const rootEl = document.documentElement;
  rootEl.style.setProperty('--vw-px', `${window.innerWidth}px`);
  rootEl.style.setProperty('--vh-px', `${window.innerHeight}px`);

  const forced = isForcedCssLandscapeActive();
  rootEl.classList.toggle('mobile-forced-landscape', forced);
  return forced;
}

export async function requestMobileLandscapeFullscreen(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  if (!isMobileOrTouchDevice()) return false;

  const fullscreenOk = await tryEnterFullscreen();
  const lockOk = await tryLockLandscape();
  syncRootLandscapeClass();

  return fullscreenOk || lockOk;
}

export async function toggleFullscreenLandscape(): Promise<boolean> {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;

  const doc = document as LegacyFullscreenDocument;
  if (isDocumentFullscreen()) {
    try {
      if (typeof doc.exitFullscreen === 'function') {
        await doc.exitFullscreen();
      } else if (typeof doc.webkitExitFullscreen === 'function') {
        await doc.webkitExitFullscreen();
      }
    } catch {
      // Ignore exit errors safely.
    }
    try {
      const orientation =
        typeof screen !== 'undefined'
          ? (screen.orientation as unknown as LockableScreenOrientation | undefined)
          : undefined;
      orientation?.unlock?.();
    } catch {
      // Ignore unlock errors safely.
    }
    syncRootLandscapeClass();
    return isDocumentFullscreen();
  }

  const fullscreenOk = await tryEnterFullscreen();
  const lockOk = await tryLockLandscape();
  syncRootLandscapeClass();

  return fullscreenOk || lockOk;
}
