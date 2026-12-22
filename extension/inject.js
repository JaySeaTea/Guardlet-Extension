(() => {
  'use strict';
  const GUARD = Symbol.for('__guardlet_mv3_v1__');
  if (window[GUARD]) return;
  Object.defineProperty(window, GUARD, { value: true, configurable: false });

  const RULES = [
    {
      "h": "natashaskitchen.com",
      "k": "confirm",
      "m": "contains",
      "p": "Please allow ads on this site",
      "r": false
    }
  ];
  const SUBDOMAINS = true;
  const host = (window.location && window.location.hostname || '').toLowerCase();

  const hostMatches = (target) =>
    host === target || (SUBDOMAINS && host.endsWith('.' + target));

  const scoped = RULES.filter((rule) => hostMatches(rule.h)).map((rule) => ({
    ...rule,
    re: rule.k !== 'globalFlag' && rule.m === 'regex' ? new RegExp(rule.p, 'i') : null,
    needle: rule.k !== 'globalFlag' && rule.m === 'contains' ? rule.p.toLowerCase() : '',
  }));
  if (scoped.length === 0) return;

  const maskNative = (fn, orig) => {
    try {
      const nativeStr = Function.prototype.toString.call(orig);
      Object.defineProperty(fn, 'toString', {
        value: () => nativeStr,
        configurable: true,
      });
    } catch (_) {}
    return fn;
  };

  const matchesMessage = (rule, message) => {
    const text = String(message == null ? '' : message);
    return rule.re ? rule.re.test(text) : text.toLowerCase().indexOf(rule.needle) !== -1;
  };

  const confirmRules = scoped.filter((rule) => rule.k === 'confirm');
  if (confirmRules.length > 0 && typeof window.confirm === 'function') {
    const nativeConfirm = window.confirm;
    const wrappedConfirm = function confirm(message) {
      for (let i = 0; i < confirmRules.length; i += 1) {
        if (matchesMessage(confirmRules[i], message)) {

          return confirmRules[i].r;
        }
      }
      return Reflect.apply(nativeConfirm, this, arguments);
    };
    maskNative(wrappedConfirm, nativeConfirm);
    Object.defineProperty(window, 'confirm', {
      value: wrappedConfirm,
      writable: true,
      configurable: true,
    });
  }

})();
