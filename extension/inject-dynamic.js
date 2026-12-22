(() => {
  'use strict';
  const GUARD = Symbol.for('__guardlet_mv3_v1__');
  if (window[GUARD]) return;
  Object.defineProperty(window, GUARD, { value: true, configurable: false });

  const PATTERN = /(allow ads|disable.{0,20}ad\s*block|pause.{0,20}ad\s*block|turn off.{0,20}ad\s*block|ad\s*blocker\s*detected)/i;
  if (typeof window.confirm === 'function') {
    const nativeConfirm = window.confirm;
    const wrapped = function confirm(message) {
      const text = String(message == null ? '' : message);
      if (PATTERN.test(text)) {

        return false;
      }
      return Reflect.apply(nativeConfirm, this, arguments);
    };
    try { const s = Function.prototype.toString.call(nativeConfirm); Object.defineProperty(wrapped, 'toString', { value: () => s, configurable: true }); } catch (_) {}
    Object.defineProperty(window, 'confirm', { value: wrapped, writable: true, configurable: true });
  }
})();
