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

  const BLOCKED_DOMAINS = ["content-loader.com","html-load.com","html-load.cc","css-load.com","img-load.com","error-report.com","peacefulparrot.com","slickstream.com","flagsflyforever.com","succeedscene.com","pubimgs.net"];
  const PROBE_PATH_RE = /\/abd\/abd\.js(?:$|[?#])/i;
  const ADMIRAL_LOADER_PATH_RE = /^\/static\/js\/(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{7,12}\/[a-z0-9]{2,5}\.js$/i;
  const getBaseDomain = (h) => {
    const parts = String(h || '').toLowerCase().split('.').filter(Boolean);
    if (parts.length <= 2) return parts.join('.');
    const tail = parts[parts.length - 1];
    const prev = parts[parts.length - 2];
    const isTwoPart = tail.length === 2 && /^(co|com|org|net|gov|edu|ac)$/.test(prev);
    return parts.slice(isTwoPart ? -3 : -2).join('.');
  };
  const currentBaseDomain = getBaseDomain(window.location && window.location.hostname || '');
  const matchesBlockedDomain = (rawUrl) => {
    if (!rawUrl) return false;
    const str = typeof rawUrl === 'object' && rawUrl !== null && 'url' in rawUrl ? String(rawUrl.url) : String(rawUrl);
    try {
      const base = window.location && window.location.href ? window.location.href : 'https://example.com/';
      const hostName = new URL(str, base).hostname.toLowerCase();
      for (let i = 0; i < BLOCKED_DOMAINS.length; i += 1) {
        const d = BLOCKED_DOMAINS[i];
        if (hostName === d || hostName.endsWith('.' + d)) return true;
      }
      return false;
    } catch (_) {
      const lower = str.toLowerCase();
      for (let i = 0; i < BLOCKED_DOMAINS.length; i += 1) {
        if (lower.indexOf(BLOCKED_DOMAINS[i]) !== -1) return true;
      }
      return false;
    }
  };
  const matchesAdmiralLoader = (rawUrl) => {
    if (!rawUrl) return false;
    const str = typeof rawUrl === 'object' && rawUrl !== null && 'url' in rawUrl ? String(rawUrl.url) : String(rawUrl);
    try {
      const base = window.location && window.location.href ? window.location.href : 'https://example.com/';
      const parsed = new URL(str, base);
      if (!ADMIRAL_LOADER_PATH_RE.test(parsed.pathname)) return false;
      const targetBase = getBaseDomain(parsed.hostname);
      return Boolean(targetBase) && targetBase !== currentBaseDomain;
    } catch (_) {
      return false;
    }
  };
  const matchesBlockedScript = (rawUrl) => matchesBlockedDomain(rawUrl) || matchesAdmiralLoader(rawUrl);
  const matchesSpoofedRequest = (rawUrl) => {
    if (matchesBlockedScript(rawUrl)) return true;
    if (!rawUrl) return false;
    const str = typeof rawUrl === 'object' && rawUrl !== null && 'url' in rawUrl ? String(rawUrl.url) : String(rawUrl);
    return PROBE_PATH_RE.test(str);
  };

  const LOADER_HANDLER_RE = /(as_req_v1|_as_bfa_retry|error-report|html-load|content-loader|peacefulparrot|\.body\b[\s\S]{0,40}\.remove\()/i;
  const blockedScripts = typeof WeakSet === 'function' ? new WeakSet() : null;
  const triggerSyntheticLoad = (el) => {
    Promise.resolve().then(() => {
      const Evt = window.Event || (typeof Event === 'function' ? Event : null);
      if (el && typeof el.dispatchEvent === 'function' && Evt) {
        el.dispatchEvent(new Evt('load'));
      } else if (el && typeof el.onload === 'function') {
        el.onload({ type: 'load', target: el });
      }
    });
  };

  if (window.HTMLScriptElement && window.HTMLScriptElement.prototype) {
    const srcDesc = Object.getOwnPropertyDescriptor(window.HTMLScriptElement.prototype, 'src');
    if (srcDesc && typeof srcDesc.set === 'function') {
      const nativeSetSrc = srcDesc.set;
      const wrappedSetSrc = function setSrc(value) {
        if (matchesBlockedScript(value)) {

          if (blockedScripts) blockedScripts.add(this);
          try { this.onerror = null; } catch (_) {}
          triggerSyntheticLoad(this);
          return value;
        }
        return Reflect.apply(nativeSetSrc, this, arguments);
      };
      maskNative(wrappedSetSrc, nativeSetSrc);
      try {
        Object.defineProperty(window.HTMLScriptElement.prototype, 'src', {
          get: srcDesc.get,
          set: wrappedSetSrc,
          enumerable: srcDesc.enumerable,
          configurable: true,
        });
      } catch (_) {}
    }
  }

  if (window.Element && window.Element.prototype && typeof window.Element.prototype.setAttribute === 'function') {
    const nativeSetAttr = window.Element.prototype.setAttribute;
    const wrappedSetAttr = function setAttribute(name, value) {
      const attrName = String(name || '').toLowerCase();
      const isScript = String(this && this.tagName || '').toUpperCase() === 'SCRIPT';
      if (isScript && attrName === 'src' && matchesBlockedScript(value)) {

        if (blockedScripts) blockedScripts.add(this);
        try { this.onerror = null; } catch (_) {}
        triggerSyntheticLoad(this);
        return;
      }
      if (isScript && (attrName === 'onload' || attrName === 'onerror')) {
        const handlerSrc = String(value || '');
        if ((blockedScripts && blockedScripts.has(this)) || LOADER_HANDLER_RE.test(handlerSrc)) {

          return;
        }
      }
      return Reflect.apply(nativeSetAttr, this, arguments);
    };
    maskNative(wrappedSetAttr, nativeSetAttr);
    try {
      Object.defineProperty(window.Element.prototype, 'setAttribute', {
        value: wrappedSetAttr,
        writable: true,
        configurable: true,
      });
    } catch (_) {}
  }

  const makeOkResponse = () => {
    const Res = window.Response || (typeof Response === 'function' ? Response : null);
    if (Res) {
      return new Res('', {
        status: 200,
        statusText: 'OK',
        headers: { 'Content-Type': 'application/javascript' },
      });
    }
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: { get: () => 'application/javascript' },
      text: () => Promise.resolve(''),
      json: () => Promise.resolve({}),
      clone() { return this; },
    };
  };

  if (typeof window.fetch === 'function') {
    const nativeFetch = window.fetch;
    const wrappedFetch = function fetch(input) {
      if (matchesSpoofedRequest(input)) {

        return Promise.resolve(makeOkResponse());
      }
      return Reflect.apply(nativeFetch, this, arguments);
    };
    maskNative(wrappedFetch, nativeFetch);
    try {
      Object.defineProperty(window, 'fetch', {
        value: wrappedFetch,
        writable: true,
        configurable: true,
      });
    } catch (_) {}
  }

  if (window.XMLHttpRequest && window.XMLHttpRequest.prototype) {
    const xhrProto = window.XMLHttpRequest.prototype;
    const blockedXhr = new WeakMap();
    if (typeof xhrProto.open === 'function' && typeof xhrProto.send === 'function') {
      const nativeOpen = xhrProto.open;
      const nativeSend = xhrProto.send;
      const wrappedOpen = function open(method, url) {
        if (matchesSpoofedRequest(url)) {
          blockedXhr.set(this, String(url));
        } else {
          blockedXhr.delete(this);
        }
        return Reflect.apply(nativeOpen, this, arguments);
      };
      const wrappedSend = function send() {
        if (blockedXhr.has(this)) {

          const xhr = this;
          try {
            Object.defineProperty(xhr, 'readyState', { value: 4, configurable: true });
            Object.defineProperty(xhr, 'status', { value: 200, configurable: true });
            Object.defineProperty(xhr, 'statusText', { value: 'OK', configurable: true });
            Object.defineProperty(xhr, 'response', { value: '', configurable: true });
            Object.defineProperty(xhr, 'responseText', { value: '', configurable: true });
          } catch (_) {}
          Promise.resolve().then(() => {
            const Evt = window.Event || (typeof Event === 'function' ? Event : null);
            const emit = (type, prop) => {
              if (typeof xhr.dispatchEvent === 'function' && Evt) {
                xhr.dispatchEvent(new Evt(type));
              } else if (typeof xhr[prop] === 'function') {
                xhr[prop]({ type, target: xhr });
              }
            };
            emit('readystatechange', 'onreadystatechange');
            emit('load', 'onload');
            emit('loadend', 'onloadend');
          });
          return;
        }
        return Reflect.apply(nativeSend, this, arguments);
      };
      maskNative(wrappedOpen, nativeOpen);
      maskNative(wrappedSend, nativeSend);
      try {
        Object.defineProperty(xhrProto, 'open', { value: wrappedOpen, writable: true, configurable: true });
        Object.defineProperty(xhrProto, 'send', { value: wrappedSend, writable: true, configurable: true });
      } catch (_) {}
    }
  }

  const WATCHDOG_RE = /(negotiate_fail|content-loader|html-load|css-load|img-load|error-report|addLightScripts|allow ads|peacefulparrot|_as_bfa_retry|as_req_v1|\.body\b[\s\S]{0,40}\.remove\()/i;
  const guardTimer = (name) => {
    const nativeFn = window[name];
    if (typeof nativeFn !== 'function') return;
    const wrapped = function timerGuard(handler) {
      const src = typeof handler === 'function' || typeof handler === 'string' ? String(handler) : '';
      if (src && WATCHDOG_RE.test(src)) {

        return 0;
      }
      return Reflect.apply(nativeFn, this, arguments);
    };
    maskNative(wrapped, nativeFn);
    try {
      Object.defineProperty(window, name, { value: wrapped, writable: true, configurable: true });
    } catch (_) {}
  };
  guardTimer('setTimeout');
  guardTimer('setInterval');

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
