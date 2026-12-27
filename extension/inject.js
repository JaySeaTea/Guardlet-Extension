(() => {
  'use strict';
  const GUARD = Symbol.for('__guardlet_mv3_v1__');
  if (window[GUARD]) return;
  Object.defineProperty(window, GUARD, { value: true, configurable: false });
  Object.defineProperty(window, Symbol.for('__guardlet_mv3_v1_ver__'), { value: "1.2.9", configurable: true });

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

  const BLOCKED_DOMAINS = ["content-loader.com","html-load.com","html-load.cc","css-load.com","img-load.com","error-report.com","peacefulparrot.com","slickstream.com","flagsflyforever.com","succeedscene.com","pubimgs.net","merequartz.com","img.3lift.com","athwartwhoafat.com","maturequart.com","softlypacesock.com"];
  const PROBE_PATH_RE = /\/(?:abd\/abd\.js(?:$|[?#])|aadetect\/|e\/dtb\/bid\/)/i;
  const ADMIRAL_LOADER_PATH_RE = /^\/(?:static\/js|bundles)\/(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{7,12}\/[a-z0-9]{2,12}(?:\.js)?$/i;
  const BLANK_GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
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
  const matchesAdshieldScriptPath = (rawUrl) => {
    if (!rawUrl || !currentBaseDomain) return false;
    const str = typeof rawUrl === 'object' && rawUrl !== null && 'url' in rawUrl ? String(rawUrl.url) : String(rawUrl);
    try {
      const base = window.location && window.location.href ? window.location.href : 'https://example.com/';
      const parsed = new URL(str, base);
      const targetBase = getBaseDomain(parsed.hostname);
      if (!targetBase || targetBase === currentBaseDomain) return false;
      const m = parsed.pathname.match(/^\/script\/([^/]+)\.js$/i);
      if (!m) return false;
      const namedHost = m[1].toLowerCase().replace(/^www\./, '');
      return namedHost === currentBaseDomain || namedHost.endsWith('.' + currentBaseDomain);
    } catch (_) {
      return false;
    }
  };
  const matchesBlockedScript = (rawUrl) => matchesBlockedDomain(rawUrl) || matchesAdmiralLoader(rawUrl) || matchesAdshieldScriptPath(rawUrl);
  const matchesSpoofedRequest = (rawUrl) => {
    if (matchesBlockedScript(rawUrl)) return true;
    if (!rawUrl) return false;
    const str = typeof rawUrl === 'object' && rawUrl !== null && 'url' in rawUrl ? String(rawUrl.url) : String(rawUrl);
    return PROBE_PATH_RE.test(str);
  };
  let guardletRemoving = false;
  const safeRemoveEl = (el) => {
    if (!el || typeof el.remove !== 'function') return;
    guardletRemoving = true;
    try { el.remove(); } finally { guardletRemoving = false; }
  };

  const LOADER_HANDLER_RE = /(as_req_v1|_as_bfa_retry|error-report|html-load|content-loader|peacefulparrot|\.body\b[\s\S]{0,40}\.remove\()/i;
  const blockedScripts = typeof WeakSet === 'function' ? new WeakSet() : null;
  const nativeIframeSrcDesc = window.HTMLIFrameElement && window.HTMLIFrameElement.prototype ? Object.getOwnPropertyDescriptor(window.HTMLIFrameElement.prototype, 'src') : null;
  const nativeIframeSetSrc = nativeIframeSrcDesc && typeof nativeIframeSrcDesc.set === 'function' ? nativeIframeSrcDesc.set : null;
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
  const neutralizeBlockedIframe = (el) => {
    if (!el || el.nodeType !== 1) return false;
    try { el.onerror = null; } catch (_) {}
    try {
      if (nativeIframeSetSrc) {
        Reflect.apply(nativeIframeSetSrc, el, ['about:blank']);
      } else if (typeof nativeSetAttrForIframe === 'function') {
        Reflect.apply(nativeSetAttrForIframe, el, ['src', 'about:blank']);
      }
    } catch (_) {}
    Promise.resolve().then(() => {
      try {
        if (typeof removeBlockedIframeAndShell === 'function') removeBlockedIframeAndShell(el);
      } catch (_) {}
    });
    return true;
  };
  let nativeSetAttrForIframe = null;
  let removeBlockedIframeAndShell = null;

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

  if (window.HTMLImageElement && window.HTMLImageElement.prototype) {
    const imgSrcDesc = Object.getOwnPropertyDescriptor(window.HTMLImageElement.prototype, 'src');
    if (imgSrcDesc && typeof imgSrcDesc.set === 'function') {
      const nativeImgSetSrc = imgSrcDesc.set;
      const wrappedImgSetSrc = function setImgSrc(value) {
        if (matchesSpoofedRequest(value)) {

          try { this.onerror = null; } catch (_) {}
          return Reflect.apply(nativeImgSetSrc, this, [BLANK_GIF]);
        }
        return Reflect.apply(nativeImgSetSrc, this, arguments);
      };
      maskNative(wrappedImgSetSrc, nativeImgSetSrc);
      try {
        Object.defineProperty(window.HTMLImageElement.prototype, 'src', {
          get: imgSrcDesc.get,
          set: wrappedImgSetSrc,
          enumerable: imgSrcDesc.enumerable,
          configurable: true,
        });
      } catch (_) {}
    }
  }

  if (window.HTMLIFrameElement && window.HTMLIFrameElement.prototype && nativeIframeSetSrc) {
    const wrappedIframeSetSrc = function setIframeSrc(value) {
      if (matchesBlockedDomain(value)) {

        neutralizeBlockedIframe(this);
        return 'about:blank';
      }
      return Reflect.apply(nativeIframeSetSrc, this, arguments);
    };
    maskNative(wrappedIframeSetSrc, nativeIframeSetSrc);
    try {
      Object.defineProperty(window.HTMLIFrameElement.prototype, 'src', {
        get: nativeIframeSrcDesc.get,
        set: wrappedIframeSetSrc,
        enumerable: nativeIframeSrcDesc.enumerable,
        configurable: true,
      });
    } catch (_) {}
  }

  if (window.Element && window.Element.prototype && typeof window.Element.prototype.setAttribute === 'function') {
    const nativeSetAttr = window.Element.prototype.setAttribute;
    nativeSetAttrForIframe = nativeSetAttr;
    const wrappedSetAttr = function setAttribute(name, value) {
      const attrName = String(name || '').toLowerCase();
      const tag = String(this && this.tagName || '').toUpperCase();
      const isScript = tag === 'SCRIPT';
      const isImg = tag === 'IMG';
      const isIframe = tag === 'IFRAME';
      if (isScript && attrName === 'src' && matchesBlockedScript(value)) {

        if (blockedScripts) blockedScripts.add(this);
        try { this.onerror = null; } catch (_) {}
        triggerSyntheticLoad(this);
        return;
      }
      if (isImg && attrName === 'src' && matchesSpoofedRequest(value)) {

        try { this.onerror = null; } catch (_) {}
        return Reflect.apply(nativeSetAttr, this, ['src', BLANK_GIF]);
      }
      if (isIframe && attrName === 'src' && matchesBlockedDomain(value)) {

        neutralizeBlockedIframe(this);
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

  const ADSHIELD_SCRIPT_BODY = '/* ok */';
  const ADSHIELD_SCRIPT_LEN = String(ADSHIELD_SCRIPT_BODY.length);
  const makeOkResponse = (isScriptLoader) => {
    const body = isScriptLoader ? ADSHIELD_SCRIPT_BODY : '';
    const headersObj = isScriptLoader ? { 'Content-Type': 'application/javascript', 'X-Length': ADSHIELD_SCRIPT_LEN } : { 'Content-Type': 'application/javascript' };
    const Res = window.Response || (typeof Response === 'function' ? Response : null);
    if (Res) {
      return new Res(body, {
        status: 200,
        statusText: 'OK',
        headers: headersObj,
      });
    }
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      headers: { get: (k) => { const key = String(k || '').toLowerCase(); if (key === 'x-length') return isScriptLoader ? ADSHIELD_SCRIPT_LEN : null; if (key === 'content-type') return 'application/javascript'; return null; } },
      text: () => Promise.resolve(body),
      json: () => Promise.resolve({}),
      clone() { return this; },
    };
  };

  if (typeof window.fetch === 'function') {
    const nativeFetch = window.fetch;
    const wrapFetch = (target) => {
      const wrapped = function fetch(input) {
        if (matchesSpoofedRequest(input)) {
          const isLoader = matchesAdshieldScriptPath(input);

          return Promise.resolve(makeOkResponse(isLoader));
        }
        return Reflect.apply(target, this, arguments);
      };
      maskNative(wrapped, nativeFetch);
      return wrapped;
    };
    let activeFetch = wrapFetch(nativeFetch);
    try {
      Object.defineProperty(window, 'fetch', {
        get: () => activeFetch,
        set: (next) => {
          if (typeof next === 'function' && next !== activeFetch) {
            activeFetch = wrapFetch(next);
          }
        },
        enumerable: true,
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
          const blockedUrl = blockedXhr.get(this);
          const isLoader = matchesAdshieldScriptPath(blockedUrl);
          const body = isLoader ? ADSHIELD_SCRIPT_BODY : '';

          const xhr = this;
          try {
            Object.defineProperty(xhr, 'readyState', { value: 4, configurable: true });
            Object.defineProperty(xhr, 'status', { value: 200, configurable: true });
            Object.defineProperty(xhr, 'statusText', { value: 'OK', configurable: true });
            Object.defineProperty(xhr, 'response', { value: body, configurable: true });
            Object.defineProperty(xhr, 'responseText', { value: body, configurable: true });
            if (isLoader && typeof xhr.getResponseHeader === 'function') {
              const origGetHeader = xhr.getResponseHeader;
              Object.defineProperty(xhr, 'getResponseHeader', {
                value: function getResponseHeader(name) {
                  const key = String(name || '').toLowerCase();
                  if (key === 'x-length') return ADSHIELD_SCRIPT_LEN;
                  if (key === 'content-type') return 'application/javascript';
                  return Reflect.apply(origGetHeader, this, arguments);
                },
                configurable: true,
              });
            }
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

  const WATCHDOG_RE = /(negotiate_fail|content-loader|html-load|css-load|img-load|error-report|addLightScripts|allow ads|peacefulparrot|_as_bfa_retry|as_req_v1|aadetect|__AP__|measure\.detected|getadmiral|\.body\b[\s\S]{0,40}\.remove\()/i;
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

  try {
    const admiralStub = function admiral() {};
    admiralStub.q = [];
    admiralStub.loaded = true;
    Object.defineProperty(window, 'admiral', {
      get: () => admiralStub,
      set: () => {},
      configurable: true,
    });
  } catch (_) {}

  const WALL_PHRASE_RE = /(using an ad\s*block|disable your ad\s*block|disabling your ad\s*block|allow ads on|powered by[\s\S]{0,40}admiral|pubimgs\.net)/i;
  const WALL_CONFIRM_RE = /(allow ads|disabling your ad\s*block|disable your ad\s*block|before proceeding|supported through advertising|continue without supporting|admiral)/i;
  const BAR_PHRASE_RE = /ad or script blocking software is interfering with this page/i;
  const SKIP_TAGS = /^(HTML|BODY|HEAD|SCRIPT|STYLE|MAIN|ARTICLE|NAV|HEADER)$/i;
  const getStyle = (el) => {
    try {
      if (typeof window.getComputedStyle === 'function') return window.getComputedStyle(el);
    } catch (_) {}
    return el && el.style ? el.style : null;
  };
  const isOverlayLike = (el) => {
    const st = getStyle(el);
    if (!st) return false;
    const pos = String(st.position || '').toLowerCase();
    const z = parseInt(String(st.zIndex || '0'), 10);
    return pos === 'fixed' || pos === 'sticky' || z >= 999;
  };
  const matchesWallContent = (text, html, isShadowHost, hostEl) => {
    const t = String(text || '');
    const h = String(html || '');
    if (!t && !h) return false;
    if (t.length > 4000) return false;
    if (BAR_PHRASE_RE.test(t)) return true;
    const combined = t + ' ' + h;
    if (!WALL_PHRASE_RE.test(combined) || !WALL_CONFIRM_RE.test(combined)) return false;
    return isShadowHost || /powered by[\s\S]{0,40}admiral|pubimgs\.net/i.test(combined) || isOverlayLike(hostEl);
  };
  const unlockScroll = () => {
    try {
      const d = window.document;
      if (!d) return;
      for (const node of [d.documentElement, d.body]) {
        if (!node || !node.style) continue;
        if (/hidden|clip/i.test(node.style.overflow || '')) {
          node.style.removeProperty('overflow');
          node.style.removeProperty('overflow-y');
        }
        if (/^none$/i.test(node.style.pointerEvents || '')) {
          node.style.removeProperty('pointer-events');
        }
      }
    } catch (_) {}
  };
  const getIframeSrc = (el) => {
    if (!el || el.nodeType !== 1 || String(el.tagName || '').toUpperCase() !== 'IFRAME') return '';
    try {
      if (typeof el.getAttribute === 'function') {
        const attr = el.getAttribute('src');
        if (attr) return String(attr);
      }
    } catch (_) {}
    return typeof el.src === 'string' ? el.src : '';
  };
  const isBlockedIframe = (el) => {
    const src = getIframeSrc(el);
    return Boolean(src) && matchesBlockedDomain(src);
  };
  const hasProtectedDescendant = (el) => {
    if (!el || typeof el.querySelector !== 'function') return false;
    try { return Boolean(el.querySelector('main, article, nav, header')); } catch (_) { return false; }
  };
  const pruneIframeShell = (startEl) => {
    let cur = startEl;
    while (cur && cur.nodeType === 1 && !SKIP_TAGS.test(String(cur.tagName || ''))) {
      const txt = String(cur.textContent || '').trim();
      const childCount = cur.children ? cur.children.length : 0;
      const emptyShell = !txt && childCount === 0;
      const st = getStyle(cur);
      const z = st ? parseInt(String(st.zIndex || '0'), 10) : 0;
      const overlayModal = !hasProtectedDescendant(cur) && (z >= 99999 || (isOverlayLike(cur) && txt.length <= 400 && childCount <= 2));
      if (!emptyShell && !overlayModal) break;
      const next = cur.parentElement;
      if (typeof cur.remove === 'function') cur.remove();
      cur = next;
    }
  };
  const BLOCKED_WIPE_HTML_RE = /(?:error-report\.com|html-load\.com|content-loader\.com|peacefulparrot\.com)/i;
  const isProtectedRoot = (el) => {
    if (!el || el.nodeType !== 1 || !window.document) return false;
    const d = window.document;
    return el === d.documentElement || el === d.head || el === d.body;
  };
  const isHeadOrBody = (el) => {
    if (!el || el.nodeType !== 1 || !window.document) return false;
    const d = window.document;
    return el === d.head || el === d.body;
  };
  const isContentContainer = (el) => {
    if (!el || el.nodeType !== 1) return false;
    const tag = String(el.tagName || '').toUpperCase();
    if (tag === 'MAIN' || tag === 'ARTICLE' || el.id === '__next') return true;
    if (typeof el.querySelector === 'function') {
      try { return Boolean(el.querySelector('main, article, #__next')); } catch (_) { return false; }
    }
    return false;
  };
  const isBlockedWipeArg = (arg) => {
    if (arg == null) return false;
    if (typeof arg === 'string') return BLOCKED_WIPE_HTML_RE.test(arg);
    if (arg.nodeType === 1) {
      if (String(arg.tagName || '').toUpperCase() === 'IFRAME' && isBlockedIframe(arg)) return true;
      return BLOCKED_WIPE_HTML_RE.test(String(arg.innerHTML || ''));
    }
    return false;
  };
  if (window.Element && window.Element.prototype) {
    const innerDesc = Object.getOwnPropertyDescriptor(window.Element.prototype, 'innerHTML');
    if (innerDesc && typeof innerDesc.set === 'function') {
      const nativeSetInner = innerDesc.set;
      const wrappedSetInner = function setInnerHTML(value) {
        if (isHeadOrBody(this)) {
          const s = String(value == null ? '' : value);
          if (!s.trim() || BLOCKED_WIPE_HTML_RE.test(s)) {

            return value;
          }
        }
        return Reflect.apply(nativeSetInner, this, arguments);
      };
      maskNative(wrappedSetInner, nativeSetInner);
      try {
        Object.defineProperty(window.Element.prototype, 'innerHTML', { get: innerDesc.get, set: wrappedSetInner, enumerable: innerDesc.enumerable, configurable: true });
      } catch (_) {}
    }
    if (typeof window.Element.prototype.replaceChildren === 'function') {
      const nativeReplace = window.Element.prototype.replaceChildren;
      const wrappedReplace = function replaceChildren() {
        if (isHeadOrBody(this) && (arguments.length === 0 || Array.prototype.every.call(arguments, isBlockedWipeArg))) {

          return;
        }
        return Reflect.apply(nativeReplace, this, arguments);
      };
      maskNative(wrappedReplace, nativeReplace);
      try {
        Object.defineProperty(window.Element.prototype, 'replaceChildren', { value: wrappedReplace, writable: true, configurable: true });
      } catch (_) {}
    }
    if (typeof window.Element.prototype.remove === 'function') {
      const nativeRemove = window.Element.prototype.remove;
      const wrappedRemove = function remove() {
        if (isProtectedRoot(this)) {

          return;
        }
        if (!guardletRemoving && window.document && this && this.parentElement === window.document.body && isContentContainer(this)) {

          return;
        }
        return Reflect.apply(nativeRemove, this, arguments);
      };
      maskNative(wrappedRemove, nativeRemove);
      try {
        Object.defineProperty(window.Element.prototype, 'remove', { value: wrappedRemove, writable: true, configurable: true });
      } catch (_) {}
    }
  }
  if (window.Node && window.Node.prototype) {
    const textDesc = Object.getOwnPropertyDescriptor(window.Node.prototype, 'textContent');
    if (textDesc && typeof textDesc.set === 'function') {
      const nativeSetText = textDesc.set;
      const wrappedSetText = function setTextContent(value) {
        if (isHeadOrBody(this) && !String(value == null ? '' : value).trim()) {

          return value;
        }
        return Reflect.apply(nativeSetText, this, arguments);
      };
      maskNative(wrappedSetText, nativeSetText);
      try {
        Object.defineProperty(window.Node.prototype, 'textContent', { get: textDesc.get, set: wrappedSetText, enumerable: textDesc.enumerable, configurable: true });
      } catch (_) {}
    }
    if (typeof window.Node.prototype.removeChild === 'function') {
      const nativeRemoveChild = window.Node.prototype.removeChild;
      const wrappedRemoveChild = function removeChild(child) {
        if (isProtectedRoot(child)) {

          return child;
        }
        if (!guardletRemoving && window.document && this === window.document.body && isContentContainer(child)) {

          return child;
        }
        return Reflect.apply(nativeRemoveChild, this, arguments);
      };
      maskNative(wrappedRemoveChild, nativeRemoveChild);
      try {
        Object.defineProperty(window.Node.prototype, 'removeChild', { value: wrappedRemoveChild, writable: true, configurable: true });
      } catch (_) {}
    }
  }
  const removeIfBlockedIframe = (el) => {
    if (!el || el.nodeType !== 1 || !isBlockedIframe(el)) return false;

    try { el.onerror = null; } catch (_) {}
    try {
      if (typeof el.setAttribute === 'function') el.setAttribute('src', 'about:blank');
    } catch (_) {}
    const parent = el.parentElement;
    safeRemoveEl(el);
    pruneIframeShell(parent);
    unlockScroll();
    return true;
  };
  if (typeof removeBlockedIframeAndShell !== 'undefined') {
    removeBlockedIframeAndShell = (el) => {
      if (!el || el.nodeType !== 1 || !el.isConnected) return false;
      const parent = el.parentElement;
      safeRemoveEl(el);
      pruneIframeShell(parent);
      unlockScroll();
      return true;
    };
  }
  const removeBlockedIframesIn = (container) => {
    if (!container || typeof container.querySelectorAll !== 'function') return;
    try {
      const frames = container.querySelectorAll('iframe[src]');
      const limit = Math.min(frames.length, 30);
      for (let f = 0; f < limit; f += 1) {
        removeIfBlockedIframe(frames[f]);
      }
    } catch (_) {}
  };
  const findRemovableHost = (el, isShadowHost) => {
    let cur = el;
    let best = null;
    while (cur && cur.nodeType === 1) {
      const tag = String(cur.tagName || '');
      if (SKIP_TAGS.test(tag)) break;
      const len = String(cur.textContent || '').length;
      if (len > 4000) break;
      if (isOverlayLike(cur)) best = cur;
      cur = cur.parentElement;
    }
    return best || (isShadowHost ? el : null);
  };
  const removeIfWall = (el, root, isShadowHost) => {
    if (!el || el.nodeType !== 1 || !el.isConnected) return false;
    const tag = String(el.tagName || '');
    if (SKIP_TAGS.test(tag)) return false;
    const text = root ? root.textContent : el.textContent;
    const html = root ? root.innerHTML : el.innerHTML;
    const host = findRemovableHost(el, isShadowHost) || el;
    if (SKIP_TAGS.test(String(host.tagName || ''))) return false;
    if (!isOverlayLike(host) && typeof host.querySelector === 'function') {
      try {
        if (host.querySelector('main, article')) return false;
      } catch (_) {}
    }
    if (!matchesWallContent(text, html, isShadowHost, host)) return false;
    if (typeof host.remove === 'function') {

      const parent = host.parentElement;
      safeRemoveEl(host);
      if (parent && parent.nodeType === 1 && !SKIP_TAGS.test(String(parent.tagName || ''))) {
        const pText = String(parent.textContent || '').trim();
        const pChildren = parent.children ? parent.children.length : 0;
        if (!pText && pChildren === 0 && typeof parent.remove === 'function') {
          safeRemoveEl(parent);
        }
      }
      unlockScroll();
      return true;
    }
    return false;
  };
  const trackedShadows = typeof WeakMap === 'function' ? new WeakMap() : null;
  const shadowToHost = typeof WeakMap === 'function' ? new WeakMap() : null;
  let shadowObserver = null;
  if (window.Element && window.Element.prototype && typeof window.Element.prototype.attachShadow === 'function') {
    const nativeAttachShadow = window.Element.prototype.attachShadow;
    const wrappedAttachShadow = function attachShadow() {
      const root = Reflect.apply(nativeAttachShadow, this, arguments);
      if (trackedShadows && root) {
        trackedShadows.set(this, root);
        if (shadowToHost) shadowToHost.set(root, this);
        try {
          if (shadowObserver) shadowObserver.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
        } catch (_) {}
        Promise.resolve().then(() => {
          if (!removeIfWall(this, root, true)) removeBlockedIframesIn(root);
        });
      }
      return root;
    };
    maskNative(wrappedAttachShadow, nativeAttachShadow);
    try {
      Object.defineProperty(window.Element.prototype, 'attachShadow', {
        value: wrappedAttachShadow,
        writable: true,
        configurable: true,
      });
    } catch (_) {}
  }
  if (window.document && typeof window.MutationObserver === 'function') {
    const OVERLAY_SELECTOR = '[role="dialog"], [style*="fixed" i], [style*="sticky" i], aside, footer, div[class*="admiral" i], div[id*="admiral" i], iframe[src]';
    const SWEEP_SELECTOR = 'body > div, body > section, body > aside, [role="dialog"], [style*="fixed" i], [style*="2147483647"], iframe[src]';
    const scanNestedDivs = (container) => {
      if (!container || typeof container.querySelectorAll !== 'function') return;
      try {
        const divs = container.querySelectorAll('div');
        const limit = Math.min(divs.length, 30);
        for (let d = 0; d < limit; d += 1) {
          const inner = divs[d];
          if (isOverlayLike(inner) && removeIfWall(inner, inner, false)) return;
        }
      } catch (_) {}
    };
    const inspectNode = (node) => {
      if (!node) return;
      if (node.nodeType === 3) {
        if (node.parentElement) inspectNode(node.parentElement);
        return;
      }
      if (node.nodeType !== 1) return;
      if (removeIfBlockedIframe(node)) return;
      const shadow = trackedShadows && trackedShadows.get(node);
      if (shadow) {
        if (removeIfWall(node, shadow, true)) return;
        removeBlockedIframesIn(shadow);
      }
      if (removeIfWall(node, node, false)) return;
      removeBlockedIframesIn(node);
      const nodeText = String(node.textContent || '');
      if (nodeText.length > 0 && nodeText.length <= 4000 && WALL_PHRASE_RE.test(nodeText + ' ' + String(node.innerHTML || ''))) {
        scanNestedDivs(node);
      }
      const tooLarge = nodeText.length > 4000;
      if ((tooLarge || SKIP_TAGS.test(String(node.tagName || ''))) && typeof node.querySelectorAll === 'function') {
        try {
          const list = node.querySelectorAll(OVERLAY_SELECTOR);
          const limit = Math.min(list.length, 60);
          for (let k = 0; k < limit; k += 1) {
            const child = list[k];
            if (removeIfBlockedIframe(child)) continue;
            const childShadow = trackedShadows && trackedShadows.get(child);
            if (childShadow && removeIfWall(child, childShadow, true)) continue;
            removeIfWall(child, child, false);
          }
        } catch (_) {}
      }
    };
    const runSweep = () => {
      if (!window.document || typeof window.document.querySelectorAll !== 'function') return;
      try {
        const nodes = window.document.querySelectorAll(SWEEP_SELECTOR);
        const limit = Math.min(nodes.length, 60);
        for (let i = 0; i < limit; i += 1) {
          const cand = nodes[i];
          if (!cand || cand.nodeType !== 1) continue;
          if (removeIfBlockedIframe(cand)) continue;
          const shadow = trackedShadows && trackedShadows.get(cand);
          if (shadow) {
            if (removeIfWall(cand, shadow, true)) continue;
            removeBlockedIframesIn(shadow);
          }
          if (removeIfWall(cand, cand, false)) continue;
          removeBlockedIframesIn(cand);
          const txt = String(cand.textContent || '');
          if (txt.length > 0 && txt.length <= 4000 && (WALL_PHRASE_RE.test(txt) || BAR_PHRASE_RE.test(txt))) {
            scanNestedDivs(cand);
          }
        }
      } catch (_) {}
    };
    let sweepTimer = null;
    const scheduleSweep = () => {
      if (sweepTimer != null || typeof window.setTimeout !== 'function') return;
      sweepTimer = window.setTimeout(() => {
        sweepTimer = null;
        runSweep();
      }, 250);
    };
    const resolveShadowRoot = (node) => {
      if (!node) return null;
      if (typeof node.getRootNode === 'function') {
        try { return node.getRootNode(); } catch (_) {}
      }
      let cur = node;
      while (cur && cur.parentNode) cur = cur.parentNode;
      return cur;
    };
    shadowObserver = new window.MutationObserver((mutations) => {
      for (let i = 0; i < mutations.length; i += 1) {
        const m = mutations[i];
        const t = m.target;
        if (m.type === 'attributes' && t && removeIfBlockedIframe(t)) continue;
        const added = m.addedNodes || [];
        for (let j = 0; j < added.length; j += 1) {
          if (removeIfBlockedIframe(added[j])) continue;
          removeBlockedIframesIn(added[j]);
        }
        const rootNode = resolveShadowRoot(t);
        const host =
          (rootNode && shadowToHost && shadowToHost.get(rootNode)) ||
          (rootNode && rootNode.host) ||
          (t && t.host) ||
          null;
        if (host) {
          const root = (trackedShadows && trackedShadows.get(host)) || rootNode;
          if (root) {
            if (!removeIfWall(host, root, true)) removeBlockedIframesIn(root);
          }
        }
      }
    });
    const docObserver = new window.MutationObserver((mutations) => {
      let sawStyle = false;
      for (let i = 0; i < mutations.length; i += 1) {
        const m = mutations[i];
        if (m.type === 'attributes' && m.target && removeIfBlockedIframe(m.target)) continue;
        const added = m.addedNodes || [];
        for (let j = 0; j < added.length; j += 1) {
          const node = added[j];
          if (node && node.nodeType === 1 && String(node.tagName || '').toUpperCase() === 'STYLE') {
            sawStyle = true;
          }
          inspectNode(node);
        }
        if (m.target && m.target.nodeType === 1 && !SKIP_TAGS.test(String(m.target.tagName || ''))) {
          const tLen = String(m.target.textContent || '').length;
          if (tLen > 0 && tLen <= 4000) removeIfWall(m.target, m.target, false);
        }
      }
      if (sawStyle) scheduleSweep();
    });
    const startObserve = () => {
      const root = window.document.documentElement;
      if (root) {
        try { docObserver.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] }); } catch (_) {}
      }
      runSweep();
    };
    startObserve();
    if (typeof window.setTimeout === 'function') {
      window.setTimeout(runSweep, 400);
      window.setTimeout(runSweep, 1500);
      window.setTimeout(runSweep, 3500);
    }
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('DOMContentLoaded', startObserve, { once: true });
      window.addEventListener('load', runSweep, { once: true });
    }
  }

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
