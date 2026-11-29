import { Platform } from 'react-native';

/**
 * Web-only guard for react-native-gesture-handler 3.3.
 *
 * On pointer-up its PointerEventManager calls `target.releasePointerCapture(id)` without checking
 * `hasPointerCapture`. With touch input (a phone browser, or DevTools device emulation) the touch
 * pointer is no longer active by then, and the browser throws "Invalid pointer id": an uncaught
 * error at the end of every slide, hold or sheet swipe. Releasing a capture the element doesn't
 * hold is a no-op by definition, so we skip the call in exactly that case.
 * Remove when Gesture Handler checks `hasPointerCapture` itself.
 */
export function installPointerCaptureGuard() {
  if (Platform.OS !== 'web' || typeof Element === 'undefined') return;
  const proto = Element.prototype as Element & { __rnghGuard?: boolean };
  if (proto.__rnghGuard) return;
  const release = proto.releasePointerCapture;
  proto.releasePointerCapture = function guardedRelease(this: Element, pointerId: number) {
    if (typeof this.hasPointerCapture === 'function' && !this.hasPointerCapture(pointerId)) return;
    try {
      release.call(this, pointerId);
    } catch {
      // The pointer ended between the check and the call: nothing left to release.
    }
  };
  proto.__rnghGuard = true;
}
