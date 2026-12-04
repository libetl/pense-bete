import { useEffect, useRef } from 'react';
import { DeviceEventEmitter } from 'react-native';
import { IS_TV } from './tv';

/** How long OK must stay pressed on the TV remote to count as a long press (Android's default is 500 ms). */
const LONG_SELECT_MS = 550;
/** The click Android sends when OK is released after a long press is ignored for this long. */
const SWALLOW_CLICK_MS = 1500;

/** Hardware key event emitted by React Native on Android (ReactAndroidHWInputDeviceHelper). */
type HWKeyEvent = { eventType?: string; eventKeyAction?: number };
const KEY_DOWN = 0;
const KEY_UP = 1;

let lastLongSelectAt = 0;

/**
 * True when a press is the click that follows a long press on OK: the caller should ignore it.
 * (Android always performs a click on key release; after a long press it must not count as a tap.)
 */
export function isLongSelectRelease() {
  if (!IS_TV || Date.now() - lastLongSelectAt > SWALLOW_CLICK_MS) return false;
  lastLongSelectAt = 0;
  return true;
}

/**
 * TV only: calls `onLongSelect` when OK stays pressed on the remote. React Native has no long press for
 * key-driven presses, but it forwards hardware key events: a timer starts on key down and fires if the
 * key is still held when it ends.
 */
export function useTvLongSelect(onLongSelect: () => void) {
  const callback = useRef(onLongSelect);
  // Latest callback, without re-subscribing to key events on every render
  useEffect(() => {
    callback.current = onLongSelect;
  });

  useEffect(() => {
    if (!IS_TV) return;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let held = false;
    const sub = DeviceEventEmitter.addListener('onHWKeyEvent', (e: HWKeyEvent) => {
      if (e.eventType !== 'select') return;
      if (e.eventKeyAction === KEY_DOWN) {
        // Holding a key repeats key-down events: only the first one starts the timer
        if (timer || held) return;
        timer = setTimeout(() => {
          timer = null;
          held = true;
          lastLongSelectAt = Date.now();
          callback.current();
        }, LONG_SELECT_MS);
      } else if (e.eventKeyAction === KEY_UP) {
        if (timer) clearTimeout(timer);
        timer = null;
        if (held) lastLongSelectAt = Date.now(); // the release click may arrive just after
        held = false;
      }
    });
    return () => {
      if (timer) clearTimeout(timer);
      sub.remove();
    };
  }, []);
}
