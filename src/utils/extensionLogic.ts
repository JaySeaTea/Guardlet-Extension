import type {
  ExtensionConfig,
  GeneratedFile,
  GitHubSyncConfig,
  PiholeCheckResult,
  ScriptletRule,
} from '../types/extension';

export function normalizeDomain(input: string): string {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed
    .replace(/^https?:\/\//, '')
    .replace(/^www\./, '')
    .replace(/^\*\./, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');
}

export function normalizeHostInput(input: string): string {
  const trimmed = input.trim().toLowerCase();
  if (!trimmed) return '';
  return trimmed
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');
}

export function matchHost(hostname: string, hostPattern: string, includeSubdomains: boolean): boolean {
  const cleanHost = normalizeHostInput(hostname);
  const cleanPattern = normalizeDomain(hostPattern);
  if (!cleanHost || !cleanPattern) return false;
  if (cleanHost === cleanPattern) return true;
  if (!includeSubdomains) return false;
  return cleanHost.endsWith(`.${cleanPattern}`);
}

export function validatePiholeRegex(pattern: string, sampleDomain: string): PiholeCheckResult {
  const normalizedDomain = normalizeHostInput(sampleDomain);
  if (!pattern.trim()) {
    return {
      valid: false,
      error: 'Enter a regular expression pattern.',
      matches: false,
      normalizedDomain,
      pattern,
    };
  }
  try {
    const regex = new RegExp(pattern, 'i');
    return {
      valid: true,
      matches: normalizedDomain ? regex.test(normalizedDomain) : false,
      normalizedDomain,
      pattern,
    };
  } catch (err) {
    return {
      valid: false,
      error: err instanceof Error ? err.message : 'Invalid regular expression.',
      matches: false,
      normalizedDomain,
      pattern,
    };
  }
}

export function validateRulePattern(rule: Pick<ScriptletRule, 'kind' | 'matchMode' | 'pattern' | 'flagName'>): string | null {
  if (rule.kind === 'globalFlag') {
    const flag = (rule.flagName ?? rule.pattern).trim();
    if (!flag) return 'Global property name is required.';
    if (!/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(flag)) {
      return 'Property name must be a valid JavaScript identifier (e.g. canRunAds).';
    }
    return null;
  }
  if (!rule.pattern.trim()) {
    return 'Match text or regex pattern is required.';
  }
  if (rule.matchMode === 'regex') {
    try {
      new RegExp(rule.pattern, 'i');
    } catch (err) {
      return err instanceof Error ? `Invalid regex: ${err.message}` : 'Invalid regular expression.';
    }
  }
  return null;
}

export function validateGitHubConfig(github: GitHubSyncConfig): string | null {
  const owner = github.owner.trim();
  const repo = github.repo.trim();
  const branch = github.branch.trim();
  const rulesPath = github.rulesPath.trim();

  if (!owner) return 'Enter your GitHub username or organization.';
  if (!/^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/.test(owner)) {
    return 'GitHub owner may only contain letters, numbers, and hyphens.';
  }
  if (!repo || !/^[A-Za-z0-9._-]+$/.test(repo)) {
    return 'Enter a valid repository name (letters, numbers, dots, underscores, hyphens).';
  }
  if (!branch || !/^[A-Za-z0-9._/-]+$/.test(branch)) {
    return 'Enter a valid branch name (for example main).';
  }
  if (!rulesPath || !rulesPath.endsWith('.json') || rulesPath.startsWith('/')) {
    return 'Rules path must be a relative .json file path (for example rules.json).';
  }
  return null;
}

export function buildGitHubRawUrl(github: GitHubSyncConfig): string {
  const owner = github.owner.trim();
  const repo = github.repo.trim();
  const branch = github.branch.trim() || 'main';
  const rulesPath = (github.rulesPath.trim() || 'rules.json').replace(/^\/+/, '');
  if (!owner || !repo) return '';
  return `https://raw.githubusercontent.com/${owner}/${repo}/${branch}/${rulesPath}`;
}

export function buildGitHubRepoUrl(github: GitHubSyncConfig): string {
  const owner = github.owner.trim();
  const repo = github.repo.trim();
  if (!owner || !repo) return '';
  return `https://github.com/${owner}/${repo}`;
}

export function getUniqueHosts(rules: ScriptletRule[]): string[] {
  const set = new Set<string>();
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const host = normalizeDomain(rule.hostPattern);
    if (host) set.add(host);
  }
  return Array.from(set).sort();
}

export function getMatchPatterns(rules: ScriptletRule[], includeSubdomains: boolean): string[] {
  const hosts = getUniqueHosts(rules);
  const patterns: string[] = [];
  for (const host of hosts) {
    patterns.push(`https://${host}/*`);
    if (includeSubdomains) {
      patterns.push(`https://*.${host}/*`);
    }
  }
  return patterns;
}

export function utf8ByteLength(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return Buffer.byteLength(str, 'utf8');
}

export function estimateGzipBytes(content: string): number {
  const raw = utf8ByteLength(content);
  if (raw === 0) return 0;
  const uniqueTokens = new Set(content.split(/\s+|(?=[{}()[\],;:."'!?])/));
  const ratio = Math.min(0.72, Math.max(0.38, 0.34 + uniqueTokens.size / Math.max(80, raw * 0.6)));
  return Math.max(80, Math.round(raw * ratio));
}

function serializeRuleEntry(rule: ScriptletRule) {
  const base = {
    h: normalizeDomain(rule.hostPattern),
    k: rule.kind,
  };
  if (rule.kind === 'globalFlag') {
    return {
      ...base,
      f: (rule.flagName ?? rule.pattern).trim(),
      v: rule.flagValue ?? rule.returnValue,
    };
  }
  return {
    ...base,
    m: rule.matchMode,
    p: rule.pattern,
    r: rule.returnValue,
  };
}

export function buildRulesJson(rules: ScriptletRule[], config: ExtensionConfig): string {
  const payload = {
    schemaVersion: 2,
    version: config.version,
    updatedAt: new Date().toISOString().slice(0, 10),
    includeSubdomains: config.includeSubdomains,
    loaderDefense: {
      spoofFetchAndXhr: config.loaderDefense.spoofFetchAndXhr,
      defuseScriptOnerror: config.loaderDefense.defuseScriptOnerror,
      guardWatchdogTimers: config.loaderDefense.guardWatchdogTimers,
      blockedLoaderDomains: Array.from(
        new Set(config.loaderDefense.blockedLoaderDomains.map(normalizeDomain).filter(Boolean))
      ),
    },
    rules: rules.map((r) => ({
      id: r.id,
      label: r.label,
      hostPattern: normalizeDomain(r.hostPattern),
      kind: r.kind,
      matchMode: r.matchMode,
      pattern: r.pattern,
      returnValue: r.returnValue,
      ...(r.kind === 'globalFlag'
        ? { flagName: (r.flagName ?? r.pattern).trim(), flagValue: r.flagValue ?? r.returnValue }
        : {}),
      ...(r.piholeRegex ? { piholeRegex: r.piholeRegex } : {}),
      enabled: r.enabled,
    })),
  };
  return `${JSON.stringify(payload, null, 2)}\n`;
}

function buildLoaderDefenseSnippet(
  config: ExtensionConfig,
  options: { useLog: boolean; useMask: boolean }
): string[] {
  const defense = config.loaderDefense;
  const blockedDomains = Array.from(
    new Set((defense?.blockedLoaderDomains ?? []).map(normalizeDomain).filter(Boolean))
  );
  const anyActive =
    defense &&
    blockedDomains.length > 0 &&
    (defense.spoofFetchAndXhr || defense.defuseScriptOnerror || defense.guardWatchdogTimers);

  if (!anyActive) return [];

  const lines: string[] = [
    `  const BLOCKED_DOMAINS = ${JSON.stringify(blockedDomains)};`,
    `  const PROBE_PATH_RE = /\\/(?:abd\\/abd\\.js(?:$|[?#])|aadetect\\/|e\\/dtb\\/bid\\/)/i;`,
    `  const ADMIRAL_LOADER_PATH_RE = /^\\/(?:static\\/js|bundles)\\/(?=[a-z0-9]*\\d)(?=[a-z0-9]*[a-z])[a-z0-9]{7,12}\\/[a-z0-9]{2,12}(?:\\.js)?$/i;`,
    `  const BLANK_GIF = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';`,
    `  const getBaseDomain = (h) => {`,
    `    const parts = String(h || '').toLowerCase().split('.').filter(Boolean);`,
    `    if (parts.length <= 2) return parts.join('.');`,
    `    const tail = parts[parts.length - 1];`,
    `    const prev = parts[parts.length - 2];`,
    `    const isTwoPart = tail.length === 2 && /^(co|com|org|net|gov|edu|ac)$/.test(prev);`,
    `    return parts.slice(isTwoPart ? -3 : -2).join('.');`,
    `  };`,
    `  const currentBaseDomain = getBaseDomain(window.location && window.location.hostname || '');`,
    `  const matchesBlockedDomain = (rawUrl) => {`,
    `    if (!rawUrl) return false;`,
    `    const str = typeof rawUrl === 'object' && rawUrl !== null && 'url' in rawUrl ? String(rawUrl.url) : String(rawUrl);`,
    `    try {`,
    `      const base = window.location && window.location.href ? window.location.href : 'https://example.com/';`,
    `      const hostName = new URL(str, base).hostname.toLowerCase();`,
    `      for (let i = 0; i < BLOCKED_DOMAINS.length; i += 1) {`,
    `        const d = BLOCKED_DOMAINS[i];`,
    `        if (hostName === d || hostName.endsWith('.' + d)) return true;`,
    `      }`,
    `      return false;`,
    `    } catch (_) {`,
    `      const lower = str.toLowerCase();`,
    `      for (let i = 0; i < BLOCKED_DOMAINS.length; i += 1) {`,
    `        if (lower.indexOf(BLOCKED_DOMAINS[i]) !== -1) return true;`,
    `      }`,
    `      return false;`,
    `    }`,
    `  };`,
    `  const matchesAdmiralLoader = (rawUrl) => {`,
    `    if (!rawUrl) return false;`,
    `    const str = typeof rawUrl === 'object' && rawUrl !== null && 'url' in rawUrl ? String(rawUrl.url) : String(rawUrl);`,
    `    try {`,
    `      const base = window.location && window.location.href ? window.location.href : 'https://example.com/';`,
    `      const parsed = new URL(str, base);`,
    `      if (!ADMIRAL_LOADER_PATH_RE.test(parsed.pathname)) return false;`,
    `      const targetBase = getBaseDomain(parsed.hostname);`,
    `      return Boolean(targetBase) && targetBase !== currentBaseDomain;`,
    `    } catch (_) {`,
    `      return false;`,
    `    }`,
    `  };`,
  `  const matchesAdshieldScriptPath = (rawUrl) => {`,
    `    if (!rawUrl || !currentBaseDomain) return false;`,
    `    const str = typeof rawUrl === 'object' && rawUrl !== null && 'url' in rawUrl ? String(rawUrl.url) : String(rawUrl);`,
    `    try {`,
    `      const base = window.location && window.location.href ? window.location.href : 'https://example.com/';`,
    `      const parsed = new URL(str, base);`,
    `      const targetBase = getBaseDomain(parsed.hostname);`,
    `      if (!targetBase || targetBase === currentBaseDomain) return false;`,
    `      const m = parsed.pathname.match(/^\\/script\\/([^/]+)\\.js$/i);`,
    `      if (!m) return false;`,
    `      const namedHost = m[1].toLowerCase().replace(/^www\\./, '');`,
    `      return namedHost === currentBaseDomain || namedHost.endsWith('.' + currentBaseDomain);`,
    `    } catch (_) {`,
    `      return false;`,
    `    }`,
    `  };`,
    `  const matchesBlockedScript = (rawUrl) => matchesBlockedDomain(rawUrl) || matchesAdmiralLoader(rawUrl) || matchesAdshieldScriptPath(rawUrl);`,
    `  const matchesSpoofedRequest = (rawUrl) => {`,
    `    if (matchesBlockedScript(rawUrl)) return true;`,
    `    if (!rawUrl) return false;`,
    `    const str = typeof rawUrl === 'object' && rawUrl !== null && 'url' in rawUrl ? String(rawUrl.url) : String(rawUrl);`,
    `    return PROBE_PATH_RE.test(str);`,
    `  };`,
    `  let guardletRemoving = false;`,
    `  const safeRemoveEl = (el) => {`,
    `    if (!el || typeof el.remove !== 'function') return;`,
    `    guardletRemoving = true;`,
    `    try { el.remove(); } finally { guardletRemoving = false; }`,
    `  };`,
    ``,
  ];

  if (defense.defuseScriptOnerror) {
    lines.push(
      `  const LOADER_HANDLER_RE = /(as_req_v1|_as_bfa_retry|error-report|html-load|content-loader|peacefulparrot|\\.body\\b[\\s\\S]{0,40}\\.remove\\()/i;`,
      `  const blockedScripts = typeof WeakSet === 'function' ? new WeakSet() : null;`,
      `  const nativeIframeSrcDesc = window.HTMLIFrameElement && window.HTMLIFrameElement.prototype ? Object.getOwnPropertyDescriptor(window.HTMLIFrameElement.prototype, 'src') : null;`,
      `  const nativeIframeSetSrc = nativeIframeSrcDesc && typeof nativeIframeSrcDesc.set === 'function' ? nativeIframeSrcDesc.set : null;`,
      `  const triggerSyntheticLoad = (el) => {`,
      `    Promise.resolve().then(() => {`,
      `      const Evt = window.Event || (typeof Event === 'function' ? Event : null);`,
      `      if (el && typeof el.dispatchEvent === 'function' && Evt) {`,
      `        el.dispatchEvent(new Evt('load'));`,
      `      } else if (el && typeof el.onload === 'function') {`,
      `        el.onload({ type: 'load', target: el });`,
      `      }`,
      `    });`,
      `  };`,
      `  const neutralizeBlockedIframe = (el) => {`,
      `    if (!el || el.nodeType !== 1) return false;`,
      `    try { el.onerror = null; } catch (_) {}`,
      `    try {`,
      `      if (nativeIframeSetSrc) {`,
      `        Reflect.apply(nativeIframeSetSrc, el, ['about:blank']);`,
      `      } else if (typeof nativeSetAttrForIframe === 'function') {`,
      `        Reflect.apply(nativeSetAttrForIframe, el, ['src', 'about:blank']);`,
      `      }`,
      `    } catch (_) {}`,
      `    Promise.resolve().then(() => {`,
      `      try {`,
      `        if (typeof removeBlockedIframeAndShell === 'function') removeBlockedIframeAndShell(el);`,
      `      } catch (_) {}`,
      `    });`,
      `    return true;`,
      `  };`,
      `  let nativeSetAttrForIframe = null;`,
      `  let removeBlockedIframeAndShell = null;`,
      ``,
      `  if (window.HTMLScriptElement && window.HTMLScriptElement.prototype) {`,
      `    const srcDesc = Object.getOwnPropertyDescriptor(window.HTMLScriptElement.prototype, 'src');`,
      `    if (srcDesc && typeof srcDesc.set === 'function') {`,
      `      const nativeSetSrc = srcDesc.set;`,
      `      const wrappedSetSrc = function setSrc(value) {`,
      `        if (matchesBlockedScript(value)) {`,
      options.useLog ? `          log('script-src', 'spoofed load -> ' + String(value));` : '',
      `          if (blockedScripts) blockedScripts.add(this);`,
      `          try { this.onerror = null; } catch (_) {}`,
      `          triggerSyntheticLoad(this);`,
      `          return value;`,
      `        }`,
      `        return Reflect.apply(nativeSetSrc, this, arguments);`,
      `      };`,
      options.useMask ? `      maskNative(wrappedSetSrc, nativeSetSrc);` : '',
      `      try {`,
      `        Object.defineProperty(window.HTMLScriptElement.prototype, 'src', {`,
      `          get: srcDesc.get,`,
      `          set: wrappedSetSrc,`,
      `          enumerable: srcDesc.enumerable,`,
      `          configurable: true,`,
      `        });`,
      `      } catch (_) {}`,
      `    }`,
      `  }`,
      ``,
      `  if (window.HTMLImageElement && window.HTMLImageElement.prototype) {`,
      `    const imgSrcDesc = Object.getOwnPropertyDescriptor(window.HTMLImageElement.prototype, 'src');`,
      `    if (imgSrcDesc && typeof imgSrcDesc.set === 'function') {`,
      `      const nativeImgSetSrc = imgSrcDesc.set;`,
      `      const wrappedImgSetSrc = function setImgSrc(value) {`,
      `        if (matchesSpoofedRequest(value)) {`,
      options.useLog ? `          log('img-src', 'spoofed 1x1 pixel -> ' + String(value));` : '',
      `          try { this.onerror = null; } catch (_) {}`,
      `          return Reflect.apply(nativeImgSetSrc, this, [BLANK_GIF]);`,
      `        }`,
      `        return Reflect.apply(nativeImgSetSrc, this, arguments);`,
      `      };`,
      options.useMask ? `      maskNative(wrappedImgSetSrc, nativeImgSetSrc);` : '',
      `      try {`,
      `        Object.defineProperty(window.HTMLImageElement.prototype, 'src', {`,
      `          get: imgSrcDesc.get,`,
      `          set: wrappedImgSetSrc,`,
      `          enumerable: imgSrcDesc.enumerable,`,
      `          configurable: true,`,
      `        });`,
      `      } catch (_) {}`,
      `    }`,
      `  }`,
      ``,
      `  if (window.HTMLIFrameElement && window.HTMLIFrameElement.prototype && nativeIframeSetSrc) {`,
      `    const wrappedIframeSetSrc = function setIframeSrc(value) {`,
      `      if (matchesBlockedDomain(value)) {`,
      options.useLog ? `        log('iframe-src', 'blocked modal iframe -> ' + String(value));` : '',
      `        neutralizeBlockedIframe(this);`,
      `        return 'about:blank';`,
      `      }`,
      `      return Reflect.apply(nativeIframeSetSrc, this, arguments);`,
      `    };`,
      options.useMask ? `    maskNative(wrappedIframeSetSrc, nativeIframeSetSrc);` : '',
      `    try {`,
      `      Object.defineProperty(window.HTMLIFrameElement.prototype, 'src', {`,
      `        get: nativeIframeSrcDesc.get,`,
      `        set: wrappedIframeSetSrc,`,
      `        enumerable: nativeIframeSrcDesc.enumerable,`,
      `        configurable: true,`,
      `      });`,
      `    } catch (_) {}`,
      `  }`,
      ``,
      `  if (window.Element && window.Element.prototype && typeof window.Element.prototype.setAttribute === 'function') {`,
      `    const nativeSetAttr = window.Element.prototype.setAttribute;`,
      `    nativeSetAttrForIframe = nativeSetAttr;`,
      `    const wrappedSetAttr = function setAttribute(name, value) {`,
      `      const attrName = String(name || '').toLowerCase();`,
      `      const tag = String(this && this.tagName || '').toUpperCase();`,
      `      const isScript = tag === 'SCRIPT';`,
      `      const isImg = tag === 'IMG';`,
      `      const isIframe = tag === 'IFRAME';`,
      `      if (isScript && attrName === 'src' && matchesBlockedScript(value)) {`,
      options.useLog ? `        log('script-attr', 'spoofed load -> ' + String(value));` : '',
      `        if (blockedScripts) blockedScripts.add(this);`,
      `        try { this.onerror = null; } catch (_) {}`,
      `        triggerSyntheticLoad(this);`,
      `        return;`,
      `      }`,
      `      if (isImg && attrName === 'src' && matchesSpoofedRequest(value)) {`,
      options.useLog ? `        log('img-attr', 'spoofed 1x1 pixel -> ' + String(value));` : '',
      `        try { this.onerror = null; } catch (_) {}`,
      `        return Reflect.apply(nativeSetAttr, this, ['src', BLANK_GIF]);`,
      `      }`,
      `      if (isIframe && attrName === 'src' && matchesBlockedDomain(value)) {`,
      options.useLog ? `        log('iframe-attr', 'blocked modal iframe -> ' + String(value));` : '',
      `        neutralizeBlockedIframe(this);`,
      `        return;`,
      `      }`,
      `      if (isScript && (attrName === 'onload' || attrName === 'onerror')) {`,
      `        const handlerSrc = String(value || '');`,
      `        if ((blockedScripts && blockedScripts.has(this)) || LOADER_HANDLER_RE.test(handlerSrc)) {`,
      options.useLog ? `          log('script-attr', 'dropped ' + attrName + ' handler');` : '',
      `          return;`,
      `        }`,
      `      }`,
      `      return Reflect.apply(nativeSetAttr, this, arguments);`,
      `    };`,
      options.useMask ? `    maskNative(wrappedSetAttr, nativeSetAttr);` : '',
      `    try {`,
      `      Object.defineProperty(window.Element.prototype, 'setAttribute', {`,
      `        value: wrappedSetAttr,`,
      `        writable: true,`,
      `        configurable: true,`,
      `      });`,
      `    } catch (_) {}`,
      `  }`,
      ``
    );
  }

  if (defense.spoofFetchAndXhr) {
    lines.push(
      `  const ADSHIELD_SCRIPT_BODY = '/* ok */';`,
      `  const ADSHIELD_SCRIPT_LEN = String(ADSHIELD_SCRIPT_BODY.length);`,
      `  const makeOkResponse = (isScriptLoader) => {`,
      `    const body = isScriptLoader ? ADSHIELD_SCRIPT_BODY : '';`,
      `    const headersObj = isScriptLoader ? { 'Content-Type': 'application/javascript', 'X-Length': ADSHIELD_SCRIPT_LEN } : { 'Content-Type': 'application/javascript' };`,
      `    const Res = window.Response || (typeof Response === 'function' ? Response : null);`,
      `    if (Res) {`,
      `      return new Res(body, {`,
      `        status: 200,`,
      `        statusText: 'OK',`,
      `        headers: headersObj,`,
      `      });`,
      `    }`,
      `    return {`,
      `      ok: true,`,
      `      status: 200,`,
      `      statusText: 'OK',`,
      `      headers: { get: (k) => { const key = String(k || '').toLowerCase(); if (key === 'x-length') return isScriptLoader ? ADSHIELD_SCRIPT_LEN : null; if (key === 'content-type') return 'application/javascript'; return null; } },`,
      `      text: () => Promise.resolve(body),`,
      `      json: () => Promise.resolve({}),`,
      `      clone() { return this; },`,
      `    };`,
      `  };`,
      ``,
      `  if (typeof window.fetch === 'function') {`,
      `    const nativeFetch = window.fetch;`,
      `    const wrapFetch = (target) => {`,
      `      const wrapped = function fetch(input) {`,
      `        if (matchesSpoofedRequest(input)) {`,
      `          const isLoader = matchesAdshieldScriptPath(input);`,
      options.useLog ? `          log('fetch', 'spoofed 200 -> ' + String(input && input.url ? input.url : input));` : '',
      `          return Promise.resolve(makeOkResponse(isLoader));`,
      `        }`,
      `        return Reflect.apply(target, this, arguments);`,
      `      };`,
      options.useMask ? `      maskNative(wrapped, nativeFetch);` : '',
      `      return wrapped;`,
      `    };`,
      `    let activeFetch = wrapFetch(nativeFetch);`,
      `    try {`,
      `      Object.defineProperty(window, 'fetch', {`,
      `        get: () => activeFetch,`,
      `        set: (next) => {`,
      `          if (typeof next === 'function' && next !== activeFetch) {`,
      `            activeFetch = wrapFetch(next);`,
      `          }`,
      `        },`,
      `        enumerable: true,`,
      `        configurable: true,`,
      `      });`,
      `    } catch (_) {}`,
      `  }`,
      ``,
      `  if (window.XMLHttpRequest && window.XMLHttpRequest.prototype) {`,
      `    const xhrProto = window.XMLHttpRequest.prototype;`,
      `    const blockedXhr = new WeakMap();`,
      `    if (typeof xhrProto.open === 'function' && typeof xhrProto.send === 'function') {`,
      `      const nativeOpen = xhrProto.open;`,
      `      const nativeSend = xhrProto.send;`,
      `      const wrappedOpen = function open(method, url) {`,
      `        if (matchesSpoofedRequest(url)) {`,
      `          blockedXhr.set(this, String(url));`,
      `        } else {`,
      `          blockedXhr.delete(this);`,
      `        }`,
      `        return Reflect.apply(nativeOpen, this, arguments);`,
      `      };`,
      `      const wrappedSend = function send() {`,
      `        if (blockedXhr.has(this)) {`,
      `          const blockedUrl = blockedXhr.get(this);`,
      `          const isLoader = matchesAdshieldScriptPath(blockedUrl);`,
      `          const body = isLoader ? ADSHIELD_SCRIPT_BODY : '';`,
      options.useLog ? `          log('xhr', 'spoofed 200 -> ' + blockedUrl);` : '',
      `          const xhr = this;`,
      `          try {`,
      `            Object.defineProperty(xhr, 'readyState', { value: 4, configurable: true });`,
      `            Object.defineProperty(xhr, 'status', { value: 200, configurable: true });`,
      `            Object.defineProperty(xhr, 'statusText', { value: 'OK', configurable: true });`,
      `            Object.defineProperty(xhr, 'response', { value: body, configurable: true });`,
      `            Object.defineProperty(xhr, 'responseText', { value: body, configurable: true });`,
      `            if (isLoader && typeof xhr.getResponseHeader === 'function') {`,
      `              const origGetHeader = xhr.getResponseHeader;`,
      `              Object.defineProperty(xhr, 'getResponseHeader', {`,
      `                value: function getResponseHeader(name) {`,
      `                  const key = String(name || '').toLowerCase();`,
      `                  if (key === 'x-length') return ADSHIELD_SCRIPT_LEN;`,
      `                  if (key === 'content-type') return 'application/javascript';`,
      `                  return Reflect.apply(origGetHeader, this, arguments);`,
      `                },`,
      `                configurable: true,`,
      `              });`,
      `            }`,
      `          } catch (_) {}`,
      `          Promise.resolve().then(() => {`,
      `            const Evt = window.Event || (typeof Event === 'function' ? Event : null);`,
      `            const emit = (type, prop) => {`,
      `              if (typeof xhr.dispatchEvent === 'function' && Evt) {`,
      `                xhr.dispatchEvent(new Evt(type));`,
      `              } else if (typeof xhr[prop] === 'function') {`,
      `                xhr[prop]({ type, target: xhr });`,
      `              }`,
      `            };`,
      `            emit('readystatechange', 'onreadystatechange');`,
      `            emit('load', 'onload');`,
      `            emit('loadend', 'onloadend');`,
      `          });`,
      `          return;`,
      `        }`,
      `        return Reflect.apply(nativeSend, this, arguments);`,
      `      };`,
      options.useMask ? `      maskNative(wrappedOpen, nativeOpen);` : '',
      options.useMask ? `      maskNative(wrappedSend, nativeSend);` : '',
      `      try {`,
      `        Object.defineProperty(xhrProto, 'open', { value: wrappedOpen, writable: true, configurable: true });`,
      `        Object.defineProperty(xhrProto, 'send', { value: wrappedSend, writable: true, configurable: true });`,
      `      } catch (_) {}`,
      `    }`,
      `  }`,
      ``
    );
  }

  if (defense.guardWatchdogTimers) {
    lines.push(
      `  const WATCHDOG_RE = /(negotiate_fail|content-loader|html-load|css-load|img-load|error-report|addLightScripts|allow ads|peacefulparrot|_as_bfa_retry|as_req_v1|aadetect|__AP__|measure\\.detected|getadmiral|\\.body\\b[\\s\\S]{0,40}\\.remove\\()/i;`,
      `  const guardTimer = (name) => {`,
      `    const nativeFn = window[name];`,
      `    if (typeof nativeFn !== 'function') return;`,
      `    const wrapped = function timerGuard(handler) {`,
      `      const src = typeof handler === 'function' || typeof handler === 'string' ? String(handler) : '';`,
      `      if (src && WATCHDOG_RE.test(src)) {`,
      options.useLog ? `        log(name, 'dropped watchdog timer');` : '',
      `        return 0;`,
      `      }`,
      `      return Reflect.apply(nativeFn, this, arguments);`,
      `    };`,
      options.useMask ? `    maskNative(wrapped, nativeFn);` : '',
      `    try {`,
      `      Object.defineProperty(window, name, { value: wrapped, writable: true, configurable: true });`,
      `    } catch (_) {}`,
      `  };`,
      `  guardTimer('setTimeout');`,
      `  guardTimer('setInterval');`,
      ``,
      `  try {`,
      `    const admiralStub = function admiral() {};`,
      `    admiralStub.q = [];`,
      `    admiralStub.loaded = true;`,
      `    Object.defineProperty(window, 'admiral', {`,
      `      get: () => admiralStub,`,
      `      set: () => {},`,
      `      configurable: true,`,
      `    });`,
      `  } catch (_) {}`,
      ``,
      `  const WALL_PHRASE_RE = /(using an ad\\s*block|disable your ad\\s*block|disabling your ad\\s*block|allow ads on|powered by[\\s\\S]{0,40}admiral|pubimgs\\.net)/i;`,
      `  const WALL_CONFIRM_RE = /(allow ads|disabling your ad\\s*block|disable your ad\\s*block|before proceeding|supported through advertising|continue without supporting|admiral)/i;`,
      `  const BAR_PHRASE_RE = /ad or script blocking software is interfering with this page/i;`,
      `  const SKIP_TAGS = /^(HTML|BODY|HEAD|SCRIPT|STYLE|MAIN|ARTICLE|NAV|HEADER)$/i;`,
      `  const getStyle = (el) => {`,
      `    try {`,
      `      if (typeof window.getComputedStyle === 'function') return window.getComputedStyle(el);`,
      `    } catch (_) {}`,
      `    return el && el.style ? el.style : null;`,
      `  };`,
      `  const isOverlayLike = (el) => {`,
      `    const st = getStyle(el);`,
      `    if (!st) return false;`,
      `    const pos = String(st.position || '').toLowerCase();`,
      `    const z = parseInt(String(st.zIndex || '0'), 10);`,
      `    return pos === 'fixed' || pos === 'sticky' || z >= 999;`,
      `  };`,
      `  const matchesWallContent = (text, html, isShadowHost, hostEl) => {`,
      `    const t = String(text || '');`,
      `    const h = String(html || '');`,
      `    if (!t && !h) return false;`,
      `    if (t.length > 4000) return false;`,
      `    if (BAR_PHRASE_RE.test(t)) return true;`,
      `    const combined = t + ' ' + h;`,
      `    if (!WALL_PHRASE_RE.test(combined) || !WALL_CONFIRM_RE.test(combined)) return false;`,
      `    return isShadowHost || /powered by[\\s\\S]{0,40}admiral|pubimgs\\.net/i.test(combined) || isOverlayLike(hostEl);`,
      `  };`,
      `  const unlockScroll = () => {`,
      `    try {`,
      `      const d = window.document;`,
      `      if (!d) return;`,
      `      for (const node of [d.documentElement, d.body]) {`,
      `        if (!node || !node.style) continue;`,
      `        if (/hidden|clip/i.test(node.style.overflow || '')) {`,
      `          node.style.removeProperty('overflow');`,
      `          node.style.removeProperty('overflow-y');`,
      `        }`,
      `        if (/^none$/i.test(node.style.pointerEvents || '')) {`,
      `          node.style.removeProperty('pointer-events');`,
      `        }`,
      `      }`,
      `    } catch (_) {}`,
      `  };`,
      `  const getIframeSrc = (el) => {`,
      `    if (!el || el.nodeType !== 1 || String(el.tagName || '').toUpperCase() !== 'IFRAME') return '';`,
      `    try {`,
      `      if (typeof el.getAttribute === 'function') {`,
      `        const attr = el.getAttribute('src');`,
      `        if (attr) return String(attr);`,
      `      }`,
      `    } catch (_) {}`,
      `    return typeof el.src === 'string' ? el.src : '';`,
      `  };`,
      `  const isBlockedIframe = (el) => {`,
      `    const src = getIframeSrc(el);`,
      `    return Boolean(src) && matchesBlockedDomain(src);`,
      `  };`,
      `  const hasProtectedDescendant = (el) => {`,
      `    if (!el || typeof el.querySelector !== 'function') return false;`,
      `    try { return Boolean(el.querySelector('main, article, nav, header')); } catch (_) { return false; }`,
      `  };`,
      `  const pruneIframeShell = (startEl) => {`,
      `    let cur = startEl;`,
      `    while (cur && cur.nodeType === 1 && !SKIP_TAGS.test(String(cur.tagName || ''))) {`,
      `      const txt = String(cur.textContent || '').trim();`,
      `      const childCount = cur.children ? cur.children.length : 0;`,
      `      const emptyShell = !txt && childCount === 0;`,
      `      const st = getStyle(cur);`,
      `      const z = st ? parseInt(String(st.zIndex || '0'), 10) : 0;`,
      `      const overlayModal = !hasProtectedDescendant(cur) && (z >= 99999 || (isOverlayLike(cur) && txt.length <= 400 && childCount <= 2));`,
      `      if (!emptyShell && !overlayModal) break;`,
      `      const next = cur.parentElement;`,
      `      if (typeof cur.remove === 'function') cur.remove();`,
      `      cur = next;`,
      `    }`,
      `  };`,
      `  const BLOCKED_WIPE_HTML_RE = /(?:error-report\\.com|html-load\\.com|content-loader\\.com|peacefulparrot\\.com)/i;`,
      `  const isProtectedRoot = (el) => {`,
      `    if (!el || el.nodeType !== 1 || !window.document) return false;`,
      `    const d = window.document;`,
      `    return el === d.documentElement || el === d.head || el === d.body;`,
      `  };`,
      `  const isHeadOrBody = (el) => {`,
      `    if (!el || el.nodeType !== 1 || !window.document) return false;`,
      `    const d = window.document;`,
      `    return el === d.head || el === d.body;`,
      `  };`,
      `  const isContentContainer = (el) => {`,
      `    if (!el || el.nodeType !== 1) return false;`,
      `    const tag = String(el.tagName || '').toUpperCase();`,
      `    if (tag === 'MAIN' || tag === 'ARTICLE' || el.id === '__next') return true;`,
      `    if (typeof el.querySelector === 'function') {`,
      `      try { return Boolean(el.querySelector('main, article, #__next')); } catch (_) { return false; }`,
      `    }`,
      `    return false;`,
      `  };`,
      `  const isBlockedWipeArg = (arg) => {`,
      `    if (arg == null) return false;`,
      `    if (typeof arg === 'string') return BLOCKED_WIPE_HTML_RE.test(arg);`,
      `    if (arg.nodeType === 1) {`,
      `      if (String(arg.tagName || '').toUpperCase() === 'IFRAME' && isBlockedIframe(arg)) return true;`,
      `      return BLOCKED_WIPE_HTML_RE.test(String(arg.innerHTML || ''));`,
      `    }`,
      `    return false;`,
      `  };`,
      `  if (window.Element && window.Element.prototype) {`,
      `    const innerDesc = Object.getOwnPropertyDescriptor(window.Element.prototype, 'innerHTML');`,
      `    if (innerDesc && typeof innerDesc.set === 'function') {`,
      `      const nativeSetInner = innerDesc.set;`,
      `      const wrappedSetInner = function setInnerHTML(value) {`,
      `        if (isHeadOrBody(this)) {`,
      `          const s = String(value == null ? '' : value);`,
      `          if (!s.trim() || BLOCKED_WIPE_HTML_RE.test(s)) {`,
      options.useLog ? `            log('dom-guard', 'blocked innerHTML wipe on ' + String(this.tagName || ''));` : '',
      `            return value;`,
      `          }`,
      `        }`,
      `        return Reflect.apply(nativeSetInner, this, arguments);`,
      `      };`,
      options.useMask ? `      maskNative(wrappedSetInner, nativeSetInner);` : '',
      `      try {`,
      `        Object.defineProperty(window.Element.prototype, 'innerHTML', { get: innerDesc.get, set: wrappedSetInner, enumerable: innerDesc.enumerable, configurable: true });`,
      `      } catch (_) {}`,
      `    }`,
      `    if (typeof window.Element.prototype.replaceChildren === 'function') {`,
      `      const nativeReplace = window.Element.prototype.replaceChildren;`,
      `      const wrappedReplace = function replaceChildren() {`,
      `        if (isHeadOrBody(this) && (arguments.length === 0 || Array.prototype.every.call(arguments, isBlockedWipeArg))) {`,
      options.useLog ? `          log('dom-guard', 'blocked replaceChildren wipe on ' + String(this.tagName || ''));` : '',
      `          return;`,
      `        }`,
      `        return Reflect.apply(nativeReplace, this, arguments);`,
      `      };`,
      options.useMask ? `      maskNative(wrappedReplace, nativeReplace);` : '',
      `      try {`,
      `        Object.defineProperty(window.Element.prototype, 'replaceChildren', { value: wrappedReplace, writable: true, configurable: true });`,
      `      } catch (_) {}`,
      `    }`,
      `    if (typeof window.Element.prototype.remove === 'function') {`,
      `      const nativeRemove = window.Element.prototype.remove;`,
      `      const wrappedRemove = function remove() {`,
      `        if (isProtectedRoot(this)) {`,
      options.useLog ? `          log('dom-guard', 'blocked root remove on ' + String(this.tagName || ''));` : '',
      `          return;`,
      `        }`,
      `        if (!guardletRemoving && window.document && this && this.parentElement === window.document.body && isContentContainer(this)) {`,
      options.useLog ? `          log('dom-guard', 'blocked content container remove');` : '',
      `          return;`,
      `        }`,
      `        return Reflect.apply(nativeRemove, this, arguments);`,
      `      };`,
      options.useMask ? `      maskNative(wrappedRemove, nativeRemove);` : '',
      `      try {`,
      `        Object.defineProperty(window.Element.prototype, 'remove', { value: wrappedRemove, writable: true, configurable: true });`,
      `      } catch (_) {}`,
      `    }`,
      `  }`,
      `  if (window.Node && window.Node.prototype) {`,
      `    const textDesc = Object.getOwnPropertyDescriptor(window.Node.prototype, 'textContent');`,
      `    if (textDesc && typeof textDesc.set === 'function') {`,
      `      const nativeSetText = textDesc.set;`,
      `      const wrappedSetText = function setTextContent(value) {`,
      `        if (isHeadOrBody(this) && !String(value == null ? '' : value).trim()) {`,
      options.useLog ? `          log('dom-guard', 'blocked textContent wipe on ' + String(this.tagName || ''));` : '',
      `          return value;`,
      `        }`,
      `        return Reflect.apply(nativeSetText, this, arguments);`,
      `      };`,
      options.useMask ? `      maskNative(wrappedSetText, nativeSetText);` : '',
      `      try {`,
      `        Object.defineProperty(window.Node.prototype, 'textContent', { get: textDesc.get, set: wrappedSetText, enumerable: textDesc.enumerable, configurable: true });`,
      `      } catch (_) {}`,
      `    }`,
      `    if (typeof window.Node.prototype.removeChild === 'function') {`,
      `      const nativeRemoveChild = window.Node.prototype.removeChild;`,
      `      const wrappedRemoveChild = function removeChild(child) {`,
      `        if (isProtectedRoot(child)) {`,
      options.useLog ? `          log('dom-guard', 'blocked removeChild on ' + String(child.tagName || ''));` : '',
      `          return child;`,
      `        }`,
      `        if (!guardletRemoving && window.document && this === window.document.body && isContentContainer(child)) {`,
      options.useLog ? `          log('dom-guard', 'blocked content container removeChild');` : '',
      `          return child;`,
      `        }`,
      `        return Reflect.apply(nativeRemoveChild, this, arguments);`,
      `      };`,
      options.useMask ? `      maskNative(wrappedRemoveChild, nativeRemoveChild);` : '',
      `      try {`,
      `        Object.defineProperty(window.Node.prototype, 'removeChild', { value: wrappedRemoveChild, writable: true, configurable: true });`,
      `      } catch (_) {}`,
      `    }`,
      `  }`,
      `  const removeIfBlockedIframe = (el) => {`,
      `    if (!el || el.nodeType !== 1 || !isBlockedIframe(el)) return false;`,
      options.useLog ? `    log('iframe', 'removed blocked modal iframe -> ' + getIframeSrc(el));` : '',
      `    try { el.onerror = null; } catch (_) {}`,
      `    try {`,
      `      if (typeof el.setAttribute === 'function') el.setAttribute('src', 'about:blank');`,
      `    } catch (_) {}`,
      `    const parent = el.parentElement;`,
      `    safeRemoveEl(el);`,
      `    pruneIframeShell(parent);`,
      `    unlockScroll();`,
      `    return true;`,
      `  };`,
      `  if (typeof removeBlockedIframeAndShell !== 'undefined') {`,
      `    removeBlockedIframeAndShell = (el) => {`,
      `      if (!el || el.nodeType !== 1 || !el.isConnected) return false;`,
      `      const parent = el.parentElement;`,
      `      safeRemoveEl(el);`,
      `      pruneIframeShell(parent);`,
      `      unlockScroll();`,
      `      return true;`,
      `    };`,
      `  }`,
      `  const removeBlockedIframesIn = (container) => {`,
      `    if (!container || typeof container.querySelectorAll !== 'function') return;`,
      `    try {`,
      `      const frames = container.querySelectorAll('iframe[src]');`,
      `      const limit = Math.min(frames.length, 30);`,
      `      for (let f = 0; f < limit; f += 1) {`,
      `        removeIfBlockedIframe(frames[f]);`,
      `      }`,
      `    } catch (_) {}`,
      `  };`,
      `  const findRemovableHost = (el, isShadowHost) => {`,
      `    let cur = el;`,
      `    let best = null;`,
      `    while (cur && cur.nodeType === 1) {`,
      `      const tag = String(cur.tagName || '');`,
      `      if (SKIP_TAGS.test(tag)) break;`,
      `      const len = String(cur.textContent || '').length;`,
      `      if (len > 4000) break;`,
      `      if (isOverlayLike(cur)) best = cur;`,
      `      cur = cur.parentElement;`,
      `    }`,
      `    return best || (isShadowHost ? el : null);`,
      `  };`,
      `  const removeIfWall = (el, root, isShadowHost) => {`,
      `    if (!el || el.nodeType !== 1 || !el.isConnected) return false;`,
      `    const tag = String(el.tagName || '');`,
      `    if (SKIP_TAGS.test(tag)) return false;`,
      `    const text = root ? root.textContent : el.textContent;`,
      `    const html = root ? root.innerHTML : el.innerHTML;`,
      `    const host = findRemovableHost(el, isShadowHost) || el;`,
      `    if (SKIP_TAGS.test(String(host.tagName || ''))) return false;`,
      `    if (!isOverlayLike(host) && typeof host.querySelector === 'function') {`,
      `      try {`,
      `        if (host.querySelector('main, article')) return false;`,
      `      } catch (_) {}`,
      `    }`,
      `    if (!matchesWallContent(text, html, isShadowHost, host)) return false;`,
      `    if (typeof host.remove === 'function') {`,
      options.useLog ? `      log('overlay', 'removed anti-adblock wall');` : '',
      `      const parent = host.parentElement;`,
      `      safeRemoveEl(host);`,
      `      if (parent && parent.nodeType === 1 && !SKIP_TAGS.test(String(parent.tagName || ''))) {`,
      `        const pText = String(parent.textContent || '').trim();`,
      `        const pChildren = parent.children ? parent.children.length : 0;`,
      `        if (!pText && pChildren === 0 && typeof parent.remove === 'function') {`,
      `          safeRemoveEl(parent);`,
      `        }`,
      `      }`,
      `      unlockScroll();`,
      `      return true;`,
      `    }`,
      `    return false;`,
      `  };`,
      `  const trackedShadows = typeof WeakMap === 'function' ? new WeakMap() : null;`,
      `  const shadowToHost = typeof WeakMap === 'function' ? new WeakMap() : null;`,
      `  let shadowObserver = null;`,
      `  if (window.Element && window.Element.prototype && typeof window.Element.prototype.attachShadow === 'function') {`,
      `    const nativeAttachShadow = window.Element.prototype.attachShadow;`,
      `    const wrappedAttachShadow = function attachShadow() {`,
      `      const root = Reflect.apply(nativeAttachShadow, this, arguments);`,
      `      if (trackedShadows && root) {`,
      `        trackedShadows.set(this, root);`,
      `        if (shadowToHost) shadowToHost.set(root, this);`,
      `        try {`,
      `          if (shadowObserver) shadowObserver.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });`,
      `        } catch (_) {}`,
      `        Promise.resolve().then(() => {`,
      `          if (!removeIfWall(this, root, true)) removeBlockedIframesIn(root);`,
      `        });`,
      `      }`,
      `      return root;`,
      `    };`,
      options.useMask ? `    maskNative(wrappedAttachShadow, nativeAttachShadow);` : '',
      `    try {`,
      `      Object.defineProperty(window.Element.prototype, 'attachShadow', {`,
      `        value: wrappedAttachShadow,`,
      `        writable: true,`,
      `        configurable: true,`,
      `      });`,
      `    } catch (_) {}`,
      `  }`,
      `  if (window.document && typeof window.MutationObserver === 'function') {`,
      `    const OVERLAY_SELECTOR = '[role="dialog"], [style*="fixed" i], [style*="sticky" i], aside, footer, div[class*="admiral" i], div[id*="admiral" i], iframe[src]';`,
      `    const SWEEP_SELECTOR = 'body > div, body > section, body > aside, [role="dialog"], [style*="fixed" i], [style*="2147483647"], iframe[src]';`,
      `    const scanNestedDivs = (container) => {`,
      `      if (!container || typeof container.querySelectorAll !== 'function') return;`,
      `      try {`,
      `        const divs = container.querySelectorAll('div');`,
      `        const limit = Math.min(divs.length, 30);`,
      `        for (let d = 0; d < limit; d += 1) {`,
      `          const inner = divs[d];`,
      `          if (isOverlayLike(inner) && removeIfWall(inner, inner, false)) return;`,
      `        }`,
      `      } catch (_) {}`,
      `    };`,
      `    const inspectNode = (node) => {`,
      `      if (!node) return;`,
      `      if (node.nodeType === 3) {`,
      `        if (node.parentElement) inspectNode(node.parentElement);`,
      `        return;`,
      `      }`,
      `      if (node.nodeType !== 1) return;`,
      `      if (removeIfBlockedIframe(node)) return;`,
      `      const shadow = trackedShadows && trackedShadows.get(node);`,
      `      if (shadow) {`,
      `        if (removeIfWall(node, shadow, true)) return;`,
      `        removeBlockedIframesIn(shadow);`,
      `      }`,
      `      if (removeIfWall(node, node, false)) return;`,
      `      removeBlockedIframesIn(node);`,
      `      const nodeText = String(node.textContent || '');`,
      `      if (nodeText.length > 0 && nodeText.length <= 4000 && WALL_PHRASE_RE.test(nodeText + ' ' + String(node.innerHTML || ''))) {`,
      `        scanNestedDivs(node);`,
      `      }`,
      `      const tooLarge = nodeText.length > 4000;`,
      `      if ((tooLarge || SKIP_TAGS.test(String(node.tagName || ''))) && typeof node.querySelectorAll === 'function') {`,
      `        try {`,
      `          const list = node.querySelectorAll(OVERLAY_SELECTOR);`,
      `          const limit = Math.min(list.length, 60);`,
      `          for (let k = 0; k < limit; k += 1) {`,
      `            const child = list[k];`,
      `            if (removeIfBlockedIframe(child)) continue;`,
      `            const childShadow = trackedShadows && trackedShadows.get(child);`,
      `            if (childShadow && removeIfWall(child, childShadow, true)) continue;`,
      `            removeIfWall(child, child, false);`,
      `          }`,
      `        } catch (_) {}`,
      `      }`,
      `    };`,
      `    const runSweep = () => {`,
      `      if (!window.document || typeof window.document.querySelectorAll !== 'function') return;`,
      `      try {`,
      `        const nodes = window.document.querySelectorAll(SWEEP_SELECTOR);`,
      `        const limit = Math.min(nodes.length, 60);`,
      `        for (let i = 0; i < limit; i += 1) {`,
      `          const cand = nodes[i];`,
      `          if (!cand || cand.nodeType !== 1) continue;`,
      `          if (removeIfBlockedIframe(cand)) continue;`,
      `          const shadow = trackedShadows && trackedShadows.get(cand);`,
      `          if (shadow) {`,
      `            if (removeIfWall(cand, shadow, true)) continue;`,
      `            removeBlockedIframesIn(shadow);`,
      `          }`,
      `          if (removeIfWall(cand, cand, false)) continue;`,
      `          removeBlockedIframesIn(cand);`,
      `          const txt = String(cand.textContent || '');`,
      `          if (txt.length > 0 && txt.length <= 4000 && (WALL_PHRASE_RE.test(txt) || BAR_PHRASE_RE.test(txt))) {`,
      `            scanNestedDivs(cand);`,
      `          }`,
      `        }`,
      `      } catch (_) {}`,
      `    };`,
      `    let sweepTimer = null;`,
      `    const scheduleSweep = () => {`,
      `      if (sweepTimer != null || typeof window.setTimeout !== 'function') return;`,
      `      sweepTimer = window.setTimeout(() => {`,
      `        sweepTimer = null;`,
      `        runSweep();`,
      `      }, 250);`,
      `    };`,
      `    const resolveShadowRoot = (node) => {`,
      `      if (!node) return null;`,
      `      if (typeof node.getRootNode === 'function') {`,
      `        try { return node.getRootNode(); } catch (_) {}`,
      `      }`,
      `      let cur = node;`,
      `      while (cur && cur.parentNode) cur = cur.parentNode;`,
      `      return cur;`,
      `    };`,
      `    shadowObserver = new window.MutationObserver((mutations) => {`,
      `      for (let i = 0; i < mutations.length; i += 1) {`,
      `        const m = mutations[i];`,
      `        const t = m.target;`,
      `        if (m.type === 'attributes' && t && removeIfBlockedIframe(t)) continue;`,
      `        const added = m.addedNodes || [];`,
      `        for (let j = 0; j < added.length; j += 1) {`,
      `          if (removeIfBlockedIframe(added[j])) continue;`,
      `          removeBlockedIframesIn(added[j]);`,
      `        }`,
      `        const rootNode = resolveShadowRoot(t);`,
      `        const host =`,
      `          (rootNode && shadowToHost && shadowToHost.get(rootNode)) ||`,
      `          (rootNode && rootNode.host) ||`,
      `          (t && t.host) ||`,
      `          null;`,
      `        if (host) {`,
      `          const root = (trackedShadows && trackedShadows.get(host)) || rootNode;`,
      `          if (root) {`,
      `            if (!removeIfWall(host, root, true)) removeBlockedIframesIn(root);`,
      `          }`,
      `        }`,
      `      }`,
      `    });`,
      `    const docObserver = new window.MutationObserver((mutations) => {`,
      `      let sawStyle = false;`,
      `      for (let i = 0; i < mutations.length; i += 1) {`,
      `        const m = mutations[i];`,
      `        if (m.type === 'attributes' && m.target && removeIfBlockedIframe(m.target)) continue;`,
      `        const added = m.addedNodes || [];`,
      `        for (let j = 0; j < added.length; j += 1) {`,
      `          const node = added[j];`,
      `          if (node && node.nodeType === 1 && String(node.tagName || '').toUpperCase() === 'STYLE') {`,
      `            sawStyle = true;`,
      `          }`,
      `          inspectNode(node);`,
      `        }`,
      `        if (m.target && m.target.nodeType === 1 && !SKIP_TAGS.test(String(m.target.tagName || ''))) {`,
      `          const tLen = String(m.target.textContent || '').length;`,
      `          if (tLen > 0 && tLen <= 4000) removeIfWall(m.target, m.target, false);`,
      `        }`,
      `      }`,
      `      if (sawStyle) scheduleSweep();`,
      `    });`,
      `    const startObserve = () => {`,
      `      const root = window.document.documentElement;`,
      `      if (root) {`,
      `        try { docObserver.observe(root, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] }); } catch (_) {}`,
      `      }`,
      `      runSweep();`,
      `    };`,
      `    startObserve();`,
      `    if (typeof window.setTimeout === 'function') {`,
      `      window.setTimeout(runSweep, 400);`,
      `      window.setTimeout(runSweep, 1500);`,
      `      window.setTimeout(runSweep, 3500);`,
      `    }`,
      `    if (typeof window.addEventListener === 'function') {`,
      `      window.addEventListener('DOMContentLoaded', startObserve, { once: true });`,
      `      window.addEventListener('load', runSweep, { once: true });`,
      `    }`,
      `  }`,
      ``
    );
  }

  return lines;
}

export function buildInjectScript(rules: ScriptletRule[], config: ExtensionConfig): string {
  const activeRules = rules.filter((r) => r.enabled && !validateRulePattern(r));
  const serialized = activeRules.map(serializeRuleEntry);
  const hasConfirm = activeRules.some((r) => r.kind === 'confirm');
  const hasAlert = activeRules.some((r) => r.kind === 'alert');
  const hasFlag = activeRules.some((r) => r.kind === 'globalFlag');
  const loaderSnippet = buildLoaderDefenseSnippet(config, {
    useLog: config.silentFallbackLog,
    useMask: config.maskToString,
  });
  const hasLoader = loaderSnippet.length > 0;

  const lines: string[] = [
    `(() => {`,
    `  'use strict';`,
    `  const GUARD = Symbol.for('__guardlet_mv3_v1__');`,
    `  if (window[GUARD]) return;`,
    `  Object.defineProperty(window, GUARD, { value: true, configurable: false });`,
    `  Object.defineProperty(window, Symbol.for('__guardlet_mv3_v1_ver__'), { value: ${JSON.stringify(config.version)}, configurable: true });`,
    ``,
    `  const RULES = ${JSON.stringify(serialized, null, 2).replace(/\n/g, '\n  ')};`,
    `  const SUBDOMAINS = ${JSON.stringify(config.includeSubdomains)};`,
    `  const host = (window.location && window.location.hostname || '').toLowerCase();`,
    ``,
    `  const hostMatches = (target) =>`,
    `    host === target || (SUBDOMAINS && host.endsWith('.' + target));`,
    ``,
    `  const scoped = RULES.filter((rule) => hostMatches(rule.h)).map((rule) => ({`,
    `    ...rule,`,
    `    re: rule.k !== 'globalFlag' && rule.m === 'regex' ? new RegExp(rule.p, 'i') : null,`,
    `    needle: rule.k !== 'globalFlag' && rule.m === 'contains' ? rule.p.toLowerCase() : '',`,
    `  }));`,
    `  if (scoped.length === 0) return;`,
    ``,
  ];

  if (config.silentFallbackLog) {
    lines.push(
      `  const log = (kind, detail) => {`,
      `    try { console.info('[Guardlet]', kind, detail); } catch (_) {}`,
      `  };`,
      ``
    );
  }

  if (config.maskToString && (hasConfirm || hasAlert || hasLoader)) {
    lines.push(
      `  const maskNative = (fn, orig) => {`,
      `    try {`,
      `      const nativeStr = Function.prototype.toString.call(orig);`,
      `      Object.defineProperty(fn, 'toString', {`,
      `        value: () => nativeStr,`,
      `        configurable: true,`,
      `      });`,
      `    } catch (_) {}`,
      `    return fn;`,
      `  };`,
      ``
    );
  }

  if (hasLoader) {
    lines.push(...loaderSnippet);
  }

  if (hasFlag) {
    lines.push(
      `  for (const rule of scoped) {`,
      `    if (rule.k !== 'globalFlag' || !rule.f) continue;`,
      `    try {`,
      `      Object.defineProperty(window, rule.f, {`,
      `        get: () => rule.v,`,
      `        set: () => {},`,
      `        configurable: true,`,
      `      });`,
      config.silentFallbackLog ? `      log('flag', rule.f + '=' + String(rule.v));` : '',
      `    } catch (_) {}`,
      `  }`,
      ``
    );
  }

  if (hasConfirm || hasAlert) {
    lines.push(
      `  const matchesMessage = (rule, message) => {`,
      `    const text = String(message == null ? '' : message);`,
      `    return rule.re ? rule.re.test(text) : text.toLowerCase().indexOf(rule.needle) !== -1;`,
      `  };`,
      ``
    );
  }

  if (hasConfirm) {
    lines.push(
      `  const confirmRules = scoped.filter((rule) => rule.k === 'confirm');`,
      `  if (confirmRules.length > 0 && typeof window.confirm === 'function') {`,
      `    const nativeConfirm = window.confirm;`,
      `    const wrappedConfirm = function confirm(message) {`,
      `      for (let i = 0; i < confirmRules.length; i += 1) {`,
      `        if (matchesMessage(confirmRules[i], message)) {`,
      config.silentFallbackLog
        ? `          log('confirm', 'suppressed -> ' + String(confirmRules[i].r));`
        : '',
      `          return confirmRules[i].r;`,
      `        }`,
      `      }`,
      `      return Reflect.apply(nativeConfirm, this, arguments);`,
      `    };`,
      config.maskToString
        ? `    maskNative(wrappedConfirm, nativeConfirm);`
        : '',
      `    Object.defineProperty(window, 'confirm', {`,
      `      value: wrappedConfirm,`,
      `      writable: true,`,
      `      configurable: true,`,
      `    });`,
      `  }`,
      ``
    );
  }

  if (hasAlert) {
    lines.push(
      `  const alertRules = scoped.filter((rule) => rule.k === 'alert');`,
      `  if (alertRules.length > 0 && typeof window.alert === 'function') {`,
      `    const nativeAlert = window.alert;`,
      `    const wrappedAlert = function alert(message) {`,
      `      for (let i = 0; i < alertRules.length; i += 1) {`,
      `        if (matchesMessage(alertRules[i], message)) {`,
      config.silentFallbackLog ? `          log('alert', 'suppressed');` : '',
      `          return undefined;`,
      `        }`,
      `      }`,
      `      return Reflect.apply(nativeAlert, this, arguments);`,
      `    };`,
      config.maskToString ? `    maskNative(wrappedAlert, nativeAlert);` : '',
      `    Object.defineProperty(window, 'alert', {`,
      `      value: wrappedAlert,`,
      `      writable: true,`,
      `      configurable: true,`,
      `    });`,
      `  }`,
      ``
    );
  }

  lines.push(`})();`);

  return lines.filter((line, idx, arr) => {
    if (line === '' && arr[idx - 1] === '') return false;
    return line !== '' || idx > 0;
  }).join('\n') + '\n';
}

export function buildInjectDynamicScript(config: ExtensionConfig): string {
  const loaderSnippet = buildLoaderDefenseSnippet(config, {
    useLog: config.silentFallbackLog,
    useMask: config.maskToString,
  });

  const lines: string[] = [
    `(() => {`,
    `  'use strict';`,
    `  const GUARD = Symbol.for('__guardlet_mv3_v1__');`,
    `  if (window[GUARD]) return;`,
    `  Object.defineProperty(window, GUARD, { value: true, configurable: false });`,
    `  Object.defineProperty(window, Symbol.for('__guardlet_mv3_v1_ver__'), { value: ${JSON.stringify(config.version)}, configurable: true });`,
    ``,
  ];

  if (config.silentFallbackLog) {
    lines.push(
      `  const log = (kind, detail) => {`,
      `    try { console.info('[Guardlet]', kind, detail); } catch (_) {}`,
      `  };`,
      ``
    );
  }

  if (config.maskToString) {
    lines.push(
      `  const maskNative = (fn, orig) => {`,
      `    try {`,
      `      const s = Function.prototype.toString.call(orig);`,
      `      Object.defineProperty(fn, 'toString', { value: () => s, configurable: true });`,
      `    } catch (_) {}`,
      `    return fn;`,
      `  };`,
      ``
    );
  }

  if (loaderSnippet.length > 0) {
    lines.push(...loaderSnippet);
  }

  lines.push(
    `  const PATTERN = /(allow ads|disable.{0,20}ad\\s*block|pause.{0,20}ad\\s*block|turn off.{0,20}ad\\s*block|ad\\s*blocker\\s*detected)/i;`,
    `  if (typeof window.confirm === 'function') {`,
    `    const nativeConfirm = window.confirm;`,
    `    const wrapped = function confirm(message) {`,
    `      const text = String(message == null ? '' : message);`,
    `      if (PATTERN.test(text)) {`,
    config.silentFallbackLog ? `        log('confirm', 'dynamic confirm suppressed');` : '',
    `        return false;`,
    `      }`,
    `      return Reflect.apply(nativeConfirm, this, arguments);`,
    `    };`,
    config.maskToString ? `    maskNative(wrapped, nativeConfirm);` : '',
    `    Object.defineProperty(window, 'confirm', { value: wrapped, writable: true, configurable: true });`,
    `  }`,
    `})();`,
    ``
  );

  return lines.filter((l, i, arr) => !(l === '' && arr[i - 1] === '')).join('\n');
}

export function buildPopupHtml(config: ExtensionConfig): string {
  return [
    `<!doctype html>`,
    `<html lang="en">`,
    `<head>`,
    `  <meta charset="UTF-8" />`,
    `  <title>${config.name}</title>`,
    `  <link rel="stylesheet" href="popup.css" />`,
    `</head>`,
    `<body>`,
    `  <main class="shell">`,
    `    <header class="head">`,
    `      <span class="brand">Guardlet</span>`,
    `      <span class="meta">v${config.version}</span>`,
    `    </header>`,
    ``,
    `    <section class="card">`,
    `      <p class="label">Current site</p>`,
    `      <p id="current-host" class="host">Reading tab…</p>`,
    `      <p id="site-status" class="status">Checking rule scope…</p>`,
    `      <div id="detect-alert" class="alert" hidden>`,
    `        <p id="detect-title" class="alert-title">Anti-adblock activity detected</p>`,
    `        <p id="detect-list" class="alert-list"></p>`,
    `      </div>`,
    `      <div class="actions">`,
    `        <button id="toggle-domain" class="btn-primary" type="button" disabled>Add domain</button>`,
    `        <button id="reload-tab" class="btn-ghost" type="button" hidden>Reload tab</button>`,
    `      </div>`,
    `    </section>`,
    ``,
    `    <section class="section">`,
    `      <div class="section-row">`,
    `        <span class="label">Added via popup</span>`,
    `        <span id="dynamic-count" class="count">0</span>`,
    `      </div>`,
    `      <ul id="domain-list" class="list"></ul>`,
    `    </section>`,
    `  </main>`,
    `  <script src="popup.js"></script>`,
    `</body>`,
    `</html>`,
    ``,
  ].join('\n');
}

export function buildPopupCss(): string {
  return [
    `:root {`,
    `  color-scheme: dark;`,
    `  --bg: #0e1116;`,
    `  --surface: #151a22;`,
    `  --elevated: #1c222c;`,
    `  --line: #28303d;`,
    `  --ink: #e6edf3;`,
    `  --muted: #9ba6b2;`,
    `  --accent: #7cc4ca;`,
    `  --accent-hover: #9fd6da;`,
    `  --accent-bg: #192b2f;`,
    `  --amber: #f0b949;`,
    `  --amber-hover: #f7cf73;`,
    `  --amber-bg: #292010;`,
    `  --ok: #86c7a3;`,
    `  --warn: #f0b949;`,
    `  --err: #e08b8b;`,
    `}`,
    `* { box-sizing: border-box; margin: 0; padding: 0; }`,
    `body {`,
    `  width: 320px;`,
    `  background: var(--bg);`,
    `  color: var(--ink);`,
    `  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;`,
    `  font-size: 13px;`,
    `  line-height: 1.45;`,
    `}`,
    `.shell { padding: 14px; display: flex; flex-direction: column; gap: 12px; }`,
    `.head { display: flex; align-items: baseline; justify-content: space-between; padding-bottom: 10px; border-bottom: 1px solid var(--line); }`,
    `.brand { font-size: 15px; font-weight: 600; letter-spacing: -0.01em; }`,
    `.meta { font-family: ui-monospace, monospace; font-size: 11px; color: var(--amber); }`,
    `.card { background: var(--surface); border: 1px solid var(--line); border-radius: 10px; padding: 12px; }`,
    `.section { display: flex; flex-direction: column; gap: 6px; padding-top: 8px; border-top: 1px solid var(--line); }`,
    `.section-row { display: flex; justify-content: space-between; align-items: center; }`,
    `.label { font-size: 11px; font-weight: 500; color: var(--muted); }`,
    `.count { font-family: ui-monospace, monospace; font-size: 11px; color: var(--amber); }`,
    `.host { margin-top: 3px; font-family: ui-monospace, monospace; font-size: 13px; font-weight: 600; color: var(--ink); word-break: break-all; }`,
    `.status { margin-top: 4px; font-size: 12px; color: var(--muted); }`,
    `.status.ok { color: var(--ok); }`,
    `.status.warn { color: var(--warn); font-weight: 500; }`,
    `.status.err { color: var(--err); }`,
    `.alert { margin-top: 8px; padding: 8px 9px; border-radius: 7px; background: var(--amber-bg); border: 1px solid #4d3b18; }`,
    `.alert-title { font-size: 11px; font-weight: 600; color: var(--amber); }`,
    `.alert-list { margin-top: 2px; font-family: ui-monospace, monospace; font-size: 10.5px; color: var(--ink); word-break: break-word; }`,
    `.actions { margin-top: 10px; display: flex; gap: 8px; }`,
    `button {`,
    `  cursor: pointer; border-radius: 7px; font-size: 12px; font-weight: 600;`,
    `  padding: 7px 12px; transition: background 140ms ease, border-color 140ms ease;`,
    `}`,
    `button:disabled { opacity: 0.45; cursor: not-allowed; }`,
    `.btn-primary { flex: 1; background: var(--amber); color: #141006; border: 1px solid var(--amber); }`,
    `.btn-primary:hover:not(:disabled) { background: var(--amber-hover); border-color: var(--amber-hover); }`,
    `.btn-ghost { background: transparent; color: var(--ink); border: 1px solid var(--line); }`,
    `.btn-ghost:hover:not(:disabled) { background: var(--elevated); }`,
    `.list { list-style: none; display: flex; flex-direction: column; gap: 4px; max-height: 160px; overflow-y: auto; }`,
    `.list li {`,
    `  display: flex; align-items: center; justify-content: space-between; gap: 8px;`,
    `  padding: 5px 8px; background: var(--surface); border: 1px solid var(--line); border-radius: 7px;`,
    `  font-family: ui-monospace, monospace; font-size: 11px;`,
    `}`,
    `.host-row { display: flex; align-items: center; gap: 6px; min-width: 0; }`,
    `.badge-warn { font-size: 10px; font-weight: 600; color: var(--amber); background: var(--amber-bg); border: 1px solid #4d3b18; border-radius: 4px; padding: 1px 5px; }`,
    `.remove-btn { padding: 2px 6px; font-size: 11px; background: transparent; color: var(--muted); border: 1px solid transparent; }`,
    `.remove-btn:hover { color: var(--err); border-color: #513235; }`,
    ``,
  ].join('\n');
}

export function buildPopupJs(rules: ScriptletRule[], config: ExtensionConfig): string {
  const staticHosts = getUniqueHosts(rules);

  return [
    `(() => {`,
    `  'use strict';`,
    `  const STATIC_HOSTS = ${JSON.stringify(staticHosts)};`,
    `  const SUBDOMAINS = ${JSON.stringify(config.includeSubdomains)};`,
    `  const STORAGE_KEY = 'guardlet_dynamic_hosts';`,
    `  const ALERTS_KEY = 'guardlet_tab_alerts';`,
    `  const SCRIPT_PREFIX = 'guardlet-dyn-';`,
    ``,
    `  const hostEl = document.getElementById('current-host');`,
    `  const statusEl = document.getElementById('site-status');`,
    `  const alertBox = document.getElementById('detect-alert');`,
    `  const alertTitle = document.getElementById('detect-title');`,
    `  const alertList = document.getElementById('detect-list');`,
    `  const toggleBtn = document.getElementById('toggle-domain');`,
    `  const reloadBtn = document.getElementById('reload-tab');`,
    `  const countEl = document.getElementById('dynamic-count');`,
    `  const listEl = document.getElementById('domain-list');`,
    ``,
    `  let activeTabId = null;`,
    `  let activeHost = '';`,
    `  let dynamicHosts = [];`,
    `  let inactiveHosts = new Set();`,
    `  let repairedHosts = new Set();`,
    `  let activeAlert = null;`,
    `  let lastError = '';`,
    ``,
    `  const normalizeHost = (value) =>`,
    `    String(value || '').trim().toLowerCase().replace(/^https?:\\/\\//, '').replace(/^www\\./, '').replace(/^\\*\\./, '').replace(/\\/.*$/, '').replace(/:\\d+$/, '');`,
    ``,
    `  const scriptIdFor = (host) => SCRIPT_PREFIX + host.replace(/[^a-z0-9]/g, '_');`,
    ``,
    `  const patternsFor = (host) => SUBDOMAINS ? ['https://' + host + '/*', 'https://*.' + host + '/*'] : ['https://' + host + '/*'];`,
    ``,
    `  const isCoveredBy = (host, list) => list.some((target) => host === target || (SUBDOMAINS && host.endsWith('.' + target)));`,
    ``,
    `  async function getRegisteredIds() {`,
    `    if (!chrome.scripting || typeof chrome.scripting.getRegisteredContentScripts !== 'function') {`,
    `      return null;`,
    `    }`,
    `    try {`,
    `      const list = await chrome.scripting.getRegisteredContentScripts();`,
    `      return new Set((list || []).map((entry) => entry.id));`,
    `    } catch (_) {`,
    `      return null;`,
    `    }`,
    `  }`,
    ``,
    `  async function hasOriginPermission(host) {`,
    `    if (!chrome.permissions || typeof chrome.permissions.contains !== 'function') return false;`,
    `    try {`,
    `      return Boolean(await chrome.permissions.contains({ origins: patternsFor(host) }));`,
    `    } catch (_) {`,
    `      return false;`,
    `    }`,
    `  }`,
    ``,
    `  async function registerHost(host) {`,
    `    const id = scriptIdFor(host);`,
    `    try { await chrome.scripting.unregisterContentScripts({ ids: [id] }); } catch (_) {}`,
    `    await chrome.scripting.registerContentScripts([{`,
    `      id,`,
    `      matches: patternsFor(host),`,
    `      js: ['inject-dynamic.js'],`,
    `      runAt: 'document_start',`,
    `      world: 'MAIN',`,
    `      allFrames: false,`,
    `      persistAcrossSessions: true,`,
    `    }]);`,
    `    const ids = await getRegisteredIds();`,
    `    if (ids && !ids.has(id)) {`,
    `      throw new Error('Browser did not persist script registration.');`,
    `    }`,
    `  }`,
    ``,
    `  async function unregisterHost(host) {`,
    `    try { await chrome.scripting.unregisterContentScripts({ ids: [scriptIdFor(host)] }); } catch (_) {}`,
    `  }`,
    ``,
    `  async function saveDynamicHosts(next) {`,
    `    dynamicHosts = Array.from(new Set(next)).sort();`,
    `    await chrome.storage.local.set({ [STORAGE_KEY]: dynamicHosts });`,
    `    render();`,
    `  }`,
    ``,
    `  async function verifyAndRepairRegistrations() {`,
    `    inactiveHosts = new Set();`,
    `    repairedHosts = new Set();`,
    `    const registeredIds = await getRegisteredIds();`,
    `    if (!registeredIds) return;`,
    `    for (const host of dynamicHosts) {`,
    `      const id = scriptIdFor(host);`,
    `      if (registeredIds.has(id)) continue;`,
    `      const permitted = await hasOriginPermission(host);`,
    `      if (permitted) {`,
    `        try {`,
    `          await registerHost(host);`,
    `          registeredIds.add(id);`,
    `          repairedHosts.add(host);`,
    `          continue;`,
    `        } catch (_) {}`,
    `      }`,
    `      inactiveHosts.add(host);`,
    `    }`,
    `  }`,
    ``,
    `  function render() {`,
    `    countEl.textContent = String(dynamicHosts.length);`,
    `    listEl.innerHTML = '';`,
    `    if (dynamicHosts.length === 0) {`,
    `      const li = document.createElement('li');`,
    `      li.style.color = '#768390';`,
    `      li.textContent = 'No popup-added domains yet';`,
    `      listEl.appendChild(li);`,
    `    } else {`,
    `      for (const host of dynamicHosts) {`,
    `        const li = document.createElement('li');`,
    `        const row = document.createElement('span');`,
    `        row.className = 'host-row';`,
    `        const span = document.createElement('span');`,
    `        span.textContent = host;`,
    `        row.appendChild(span);`,
    `        if (inactiveHosts.has(host)) {`,
    `          const badge = document.createElement('span');`,
    `          badge.className = 'badge-warn';`,
    `          badge.textContent = 'inactive';`,
    `          row.appendChild(badge);`,
    `        }`,
    `        const btn = document.createElement('button');`,
    `        btn.className = 'remove-btn';`,
    `        btn.type = 'button';`,
    `        btn.textContent = 'Remove';`,
    `        btn.addEventListener('click', async () => {`,
    `          await unregisterHost(host);`,
    `          inactiveHosts.delete(host);`,
    `          repairedHosts.delete(host);`,
    `          await saveDynamicHosts(dynamicHosts.filter((h) => h !== host));`,
    `        });`,
    `        li.appendChild(row);`,
    `        li.appendChild(btn);`,
    `        listEl.appendChild(li);`,
    `      }`,
    `    }`,
    ``,
    `    if (!activeHost) {`,
    `      hostEl.textContent = 'Unsupported page';`,
    `      statusEl.textContent = 'Open an https:// site to add it.';`,
    `      statusEl.className = 'status';`,
    `      toggleBtn.disabled = true;`,
    `      toggleBtn.textContent = 'Add domain';`,
    `      return;`,
    `    }`,
    ``,
    `    hostEl.textContent = activeHost;`,
    `    const activeDynamicHosts = dynamicHosts.filter((h) => !inactiveHosts.has(h));`,
    `    const coveredRepaired = isCoveredBy(activeHost, Array.from(repairedHosts));`,
    `    if (lastError) {`,
    `      statusEl.textContent = lastError;`,
    `      statusEl.className = 'status err';`,
    `      toggleBtn.disabled = false;`,
    `      toggleBtn.textContent = isCoveredBy(activeHost, activeDynamicHosts) ? 'Remove domain' : 'Add domain';`,
    `    } else if (isCoveredBy(activeHost, STATIC_HOSTS)) {`,
    `      statusEl.textContent = 'Protected by manifest.json rule';`,
    `      statusEl.className = 'status ok';`,
    `      toggleBtn.disabled = true;`,
    `      toggleBtn.textContent = 'Built-in rule active';`,
    `    } else if (coveredRepaired) {`,
    `      statusEl.textContent = 'Restored toolbar rule — reload tab';`,
    `      statusEl.className = 'status warn';`,
    `      toggleBtn.disabled = false;`,
    `      toggleBtn.textContent = 'Remove domain';`,
    `      reloadBtn.hidden = false;`,
    `    } else if (isCoveredBy(activeHost, activeDynamicHosts)) {`,
    `      statusEl.textContent = 'Protected via toolbar rule';`,
    `      statusEl.className = 'status ok';`,
    `      toggleBtn.disabled = false;`,
    `      toggleBtn.textContent = 'Remove domain';`,
    `    } else if (isCoveredBy(activeHost, Array.from(inactiveHosts))) {`,
    `      statusEl.textContent = 'Rule inactive after reload — re-add';`,
    `      statusEl.className = 'status warn';`,
    `      toggleBtn.disabled = false;`,
    `      toggleBtn.textContent = 'Re-enable domain';`,
    `    } else {`,
    `      statusEl.textContent = 'Not yet covered by Guardlet';`,
    `      statusEl.className = 'status warn';`,
    `      toggleBtn.disabled = false;`,
    `      toggleBtn.textContent = 'Add domain';`,
    `    }`,
    `    if (alertBox) {`,
    `      const alreadyProtected = isCoveredBy(activeHost, STATIC_HOSTS) || isCoveredBy(activeHost, activeDynamicHosts);`,
    `      if (!alreadyProtected && activeAlert && Array.isArray(activeAlert.hits) && activeAlert.hits.length > 0) {`,
    `        alertBox.hidden = false;`,
    `        if (alertTitle) {`,
    `          alertTitle.textContent = activeAlert.hasAntiAdblock`,
    `            ? 'Anti-adblock detected — click Add domain'`,
    `            : 'Ad scripts detected on this site';`,
    `        }`,
    `        if (alertList) {`,
    `          alertList.textContent = activeAlert.hits.join(', ');`,
    `        }`,
    `      } else {`,
    `        alertBox.hidden = true;`,
    `      }`,
    `    }`,
    `  }`,
    ``,
    `  async function clearTabAlert(tabId) {`,
    `    if (tabId == null) return;`,
    `    activeAlert = null;`,
    `    try {`,
    `      if (chrome.action && typeof chrome.action.setBadgeText === 'function') {`,
    `        await chrome.action.setBadgeText({ tabId, text: '' });`,
    `      }`,
    `      if (chrome.action && typeof chrome.action.setTitle === 'function') {`,
    `        await chrome.action.setTitle({ tabId, title: 'Guardlet — Add domain' });`,
    `      }`,
    `      if (chrome.storage && chrome.storage.session) {`,
    `        const res = await chrome.storage.session.get([ALERTS_KEY]);`,
    `        const map = res && res[ALERTS_KEY] && typeof res[ALERTS_KEY] === 'object' ? { ...res[ALERTS_KEY] } : {};`,
    `        delete map[String(tabId)];`,
    `        await chrome.storage.session.set({ [ALERTS_KEY]: map });`,
    `      }`,
    `    } catch (_) {}`,
    `  }`,
    ``,
    `  toggleBtn.addEventListener('click', async () => {`,
    `    if (!activeHost) return;`,
    `    lastError = '';`,
    `    if (dynamicHosts.includes(activeHost) && !inactiveHosts.has(activeHost)) {`,
    `      await unregisterHost(activeHost);`,
    `      repairedHosts.delete(activeHost);`,
    `      await saveDynamicHosts(dynamicHosts.filter((h) => h !== activeHost));`,
    `      reloadBtn.hidden = false;`,
    `      return;`,
    `    }`,
    `    const origins = patternsFor(activeHost);`,
    `    const granted = await chrome.permissions.request({ origins });`,
    `    if (!granted) {`,
    `      statusEl.textContent = 'Permission cancelled by browser.';`,
    `      statusEl.className = 'status err';`,
    `      return;`,
    `    }`,
    `    try {`,
    `      await registerHost(activeHost);`,
    `    } catch (err) {`,
    `      lastError = 'Registration failed: ' + (err && err.message ? err.message : String(err));`,
    `      render();`,
    `      return;`,
    `    }`,
    `    inactiveHosts.delete(activeHost);`,
    `    repairedHosts.delete(activeHost);`,
    `    await clearTabAlert(activeTabId);`,
    `    await saveDynamicHosts([...dynamicHosts, activeHost]);`,
    `    reloadBtn.hidden = false;`,
    `  });`,
    ``,
    `  reloadBtn.addEventListener('click', async () => {`,
    `    if (activeTabId != null) await chrome.tabs.reload(activeTabId);`,
    `    window.close();`,
    `  });`,
    ``,
    `  async function init() {`,
    `    const stored = await chrome.storage.local.get([STORAGE_KEY]);`,
    `    dynamicHosts = Array.isArray(stored[STORAGE_KEY]) ? stored[STORAGE_KEY] : [];`,
    `    await verifyAndRepairRegistrations();`,
    `    try {`,
    `      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });`,
    `      if (tab && tab.url && tab.url.startsWith('https://')) {`,
    `        activeTabId = tab.id;`,
    `        activeHost = normalizeHost(new URL(tab.url).hostname);`,
    `        if (chrome.storage && chrome.storage.session) {`,
    `          const sess = await chrome.storage.session.get([ALERTS_KEY]);`,
    `          const map = sess && sess[ALERTS_KEY] && typeof sess[ALERTS_KEY] === 'object' ? sess[ALERTS_KEY] : {};`,
    `          activeAlert = map[String(activeTabId)] || null;`,
    `        }`,
    `      }`,
    `    } catch (_) {}`,
    `    render();`,
    `  }`,
    ``,
    `  init();`,
    `})();`,
    ``,
  ].join('\n');
}

export function buildBackgroundJs(rules: ScriptletRule[], config: ExtensionConfig): string {
  const staticHosts = getUniqueHosts(rules);
  const blockedDomains = Array.from(
    new Set((config.loaderDefense?.blockedLoaderDomains ?? []).map(normalizeDomain).filter(Boolean))
  );
  const enableAlerts = Boolean(config.includeBackgroundWorker && config.backgroundAlerts);

  const lines: string[] = [
    `(() => {`,
    `  'use strict';`,
    `  const STATIC_HOSTS = ${JSON.stringify(staticHosts)};`,
    `  const SUBDOMAINS = ${JSON.stringify(config.includeSubdomains)};`,
    `  const STORAGE_KEY = 'guardlet_dynamic_hosts';`,
    `  const ALERTS_KEY = 'guardlet_tab_alerts';`,
    `  const SCRIPT_PREFIX = 'guardlet-dyn-';`,
    `  const ENABLE_ALERTS = ${JSON.stringify(enableAlerts)};`,
    `  const ANTI_ADBLOCK_DOMAINS = ${JSON.stringify(blockedDomains)};`,
    `  const AD_DOMAINS = ['googlesyndication.com', 'doubleclick.net', 'amazon-adsystem.com', 'adnxs.com', '3lift.com', 'pubmatic.com', 'taboola.com', 'openx.net', 'jetpackdigital.com'];`,
    `  const PROBE_PATH_RE = /\\/(?:abd\\/abd\\.js(?:$|[?#])|aadetect\\/|e\\/dtb\\/bid\\/)/i;`,
    `  const ADMIRAL_LOADER_PATH_RE = /^\\/(?:static\\/js|bundles)\\/(?=[a-z0-9]*\\d)(?=[a-z0-9]*[a-z])[a-z0-9]{7,12}\\/[a-z0-9]{2,12}(?:\\.js)?$/i;`,
    ``,
    `  const normalizeHost = (value) =>`,
    `    String(value || '').trim().toLowerCase().replace(/^https?:\\/\\//, '').replace(/^www\\./, '').replace(/^\\*\\./, '').replace(/\\/.*$/, '').replace(/:\\d+$/, '');`,
    `  const scriptIdFor = (host) => SCRIPT_PREFIX + host.replace(/[^a-z0-9]/g, '_');`,
    `  const patternsFor = (host) => SUBDOMAINS ? ['https://' + host + '/*', 'https://*.' + host + '/*'] : ['https://' + host + '/*'];`,
    `  const isCoveredBy = (host, list) => list.some((target) => host === target || (SUBDOMAINS && host.endsWith('.' + target)));`,
    `  const matchesDomainList = (hostname, list) => {`,
    `    for (let i = 0; i < list.length; i += 1) {`,
    `      const d = list[i];`,
    `      if (hostname === d || hostname.endsWith('.' + d)) return d;`,
    `    }`,
    `    return '';`,
    `  };`,
    ``,
    `  let cachedDynamicHosts = [];`,
    `  const fallbackAlerts = new Map();`,
    ``,
    `  async function readDynamicHosts() {`,
    `    try {`,
    `      const stored = await chrome.storage.local.get([STORAGE_KEY]);`,
    `      cachedDynamicHosts = Array.isArray(stored[STORAGE_KEY]) ? stored[STORAGE_KEY] : [];`,
    `    } catch (_) {}`,
    `    return cachedDynamicHosts;`,
    `  }`,
    ``,
    `  async function restoreDynamicScripts() {`,
    `    const hosts = await readDynamicHosts();`,
    `    if (!chrome.scripting || hosts.length === 0) return;`,
    `    let registeredIds = new Set();`,
    `    try {`,
    `      const existing = await chrome.scripting.getRegisteredContentScripts();`,
    `      registeredIds = new Set((existing || []).map((entry) => entry.id));`,
    `    } catch (_) {}`,
    `    for (const host of hosts) {`,
    `      const id = scriptIdFor(host);`,
    `      if (registeredIds.has(id)) continue;`,
    `      try {`,
    `        const allowed = await chrome.permissions.contains({ origins: patternsFor(host) });`,
    `        if (!allowed) continue;`,
    `        await chrome.scripting.registerContentScripts([{`,
    `          id,`,
    `          matches: patternsFor(host),`,
    `          js: ['inject-dynamic.js'],`,
    `          runAt: 'document_start',`,
    `          world: 'MAIN',`,
    `          allFrames: false,`,
    `          persistAcrossSessions: true,`,
    `        }]);`,
    `        registeredIds.add(id);`,
    `      } catch (_) {}`,
    `    }`,
    `  }`,
    ``,
    `  async function readAlertsMap() {`,
    `    if (chrome.storage && chrome.storage.session) {`,
    `      try {`,
    `        const res = await chrome.storage.session.get([ALERTS_KEY]);`,
    `        return res && res[ALERTS_KEY] && typeof res[ALERTS_KEY] === 'object' ? { ...res[ALERTS_KEY] } : {};`,
    `      } catch (_) {}`,
    `    }`,
    `    return Object.fromEntries(fallbackAlerts.entries());`,
    `  }`,
    ``,
    `  async function writeAlertsMap(map) {`,
    `    if (chrome.storage && chrome.storage.session) {`,
    `      try {`,
    `        await chrome.storage.session.set({ [ALERTS_KEY]: map });`,
    `        return;`,
    `      } catch (_) {}`,
    `    }`,
    `    fallbackAlerts.clear();`,
    `    for (const [k, v] of Object.entries(map)) fallbackAlerts.set(k, v);`,
    `  }`,
    ``,
    `  async function clearTabBadge(tabId) {`,
    `    if (tabId == null || tabId < 0) return;`,
    `    try {`,
    `      if (chrome.action && typeof chrome.action.setBadgeText === 'function') {`,
    `        await chrome.action.setBadgeText({ tabId, text: '' });`,
    `      }`,
    `      if (chrome.action && typeof chrome.action.setTitle === 'function') {`,
    `        await chrome.action.setTitle({ tabId, title: 'Guardlet — Add domain' });`,
    `      }`,
    `    } catch (_) {}`,
    `    const map = await readAlertsMap();`,
    `    if (map[String(tabId)]) {`,
    `      delete map[String(tabId)];`,
    `      await writeAlertsMap(map);`,
    `    }`,
    `  }`,
    ``,
    `  function classifyRequest(rawUrl, pageHost) {`,
    `    try {`,
    `      const parsed = new URL(rawUrl);`,
    `      const reqHost = parsed.hostname.toLowerCase();`,
    `      const aaDomain = matchesDomainList(reqHost, ANTI_ADBLOCK_DOMAINS);`,
    `      if (aaDomain) return { kind: 'anti-adblock', label: aaDomain };`,
    `      if (PROBE_PATH_RE.test(parsed.pathname + parsed.search)) return { kind: 'anti-adblock', label: reqHost };`,
    `      if (ADMIRAL_LOADER_PATH_RE.test(parsed.pathname) && normalizeHost(reqHost) !== normalizeHost(pageHost)) {`,
    `        return { kind: 'anti-adblock', label: reqHost };`,
    `      }`,
    `      const sm = parsed.pathname.match(/^\\/script\\/([^/]+)\\.js$/i);`,
    `      if (sm && normalizeHost(reqHost) !== normalizeHost(pageHost)) {`,
    `        const nh = normalizeHost(sm[1]);`,
    `        const ph = normalizeHost(pageHost);`,
    `        if (ph && (nh === ph || nh.endsWith('.' + ph) || ph.endsWith('.' + nh))) {`,
    `          return { kind: 'anti-adblock', label: reqHost };`,
    `        }`,
    `      }`,
    `      const adDomain = matchesDomainList(reqHost, AD_DOMAINS);`,
    `      if (adDomain) return { kind: 'ads', label: adDomain };`,
    `    } catch (_) {}`,
    `    return null;`,
    `  }`,
    ``,
    `  async function recordAlert(details) {`,
    `    if (!ENABLE_ALERTS || !details || details.tabId == null || details.tabId < 0) return;`,
    `    let pageUrl = details.documentUrl || details.initiator || '';`,
    `    if (!pageUrl && chrome.tabs && typeof chrome.tabs.get === 'function') {`,
    `      try {`,
    `        const tab = await chrome.tabs.get(details.tabId);`,
    `        pageUrl = tab && tab.url ? tab.url : '';`,
    `      } catch (_) {}`,
    `    }`,
    `    if (!pageUrl.startsWith('https://')) return;`,
    `    let pageHost = '';`,
    `    try { pageHost = normalizeHost(new URL(pageUrl).hostname); } catch (_) { return; }`,
    `    if (!pageHost) return;`,
    `    if (isCoveredBy(pageHost, STATIC_HOSTS) || isCoveredBy(pageHost, cachedDynamicHosts)) return;`,
    `    const hit = classifyRequest(details.url, pageHost);`,
    `    if (!hit) return;`,
    `    const map = await readAlertsMap();`,
    `    const key = String(details.tabId);`,
    `    const prev = map[key] && map[key].host === pageHost`,
    `      ? map[key]`,
    `      : { host: pageHost, hits: [], hasAntiAdblock: false };`,
    `    const isNewAA = hit.kind === 'anti-adblock' && !prev.hasAntiAdblock;`,
    `    const hasLabel = prev.hits.includes(hit.label);`,
    `    if (!isNewAA && hasLabel) return;`,
    `    const nextHits = hasLabel ? prev.hits : [...prev.hits, hit.label].slice(0, 6);`,
    `    const next = { host: pageHost, hits: nextHits, hasAntiAdblock: prev.hasAntiAdblock || hit.kind === 'anti-adblock' };`,
    `    map[key] = next;`,
    `    await writeAlertsMap(map);`,
    `    try {`,
    `      if (chrome.action) {`,
    `        await chrome.action.setBadgeBackgroundColor({ tabId: details.tabId, color: '#f0b949' });`,
    `        await chrome.action.setBadgeText({ tabId: details.tabId, text: next.hasAntiAdblock ? '!' : 'AD' });`,
    `        await chrome.action.setTitle({`,
    `          tabId: details.tabId,`,
    `          title: (next.hasAntiAdblock ? 'Guardlet: anti-adblock detected — click to add ' : 'Guardlet: ads detected — click to add ') + pageHost,`,
    `        });`,
    `      }`,
    `    } catch (_) {}`,
    `  }`,
    ``,
    `  if (chrome.runtime && chrome.runtime.onInstalled) {`,
    `    chrome.runtime.onInstalled.addListener(() => { restoreDynamicScripts(); });`,
    `  }`,
    `  if (chrome.runtime && chrome.runtime.onStartup) {`,
    `    chrome.runtime.onStartup.addListener(() => { restoreDynamicScripts(); });`,
    `  }`,
    `  if (chrome.storage && chrome.storage.onChanged) {`,
    `    chrome.storage.onChanged.addListener((changes, area) => {`,
    `      if (area === 'local' && changes[STORAGE_KEY]) {`,
    `        cachedDynamicHosts = Array.isArray(changes[STORAGE_KEY].newValue) ? changes[STORAGE_KEY].newValue : [];`,
    `      }`,
    `    });`,
    `  }`,
    `  if (chrome.tabs && chrome.tabs.onUpdated) {`,
    `    chrome.tabs.onUpdated.addListener((tabId, info) => {`,
    `      if (info && (info.status === 'loading' || info.url)) clearTabBadge(tabId);`,
    `    });`,
    `  }`,
    `  if (chrome.tabs && chrome.tabs.onRemoved) {`,
    `    chrome.tabs.onRemoved.addListener((tabId) => { clearTabBadge(tabId); });`,
    `  }`,
    `  if (ENABLE_ALERTS && chrome.webRequest) {`,
    `    const filter = { urls: ['https://*/*'], types: ['script', 'image', 'xmlhttprequest', 'sub_frame'] };`,
    `    if (chrome.webRequest.onBeforeRequest) {`,
    `      chrome.webRequest.onBeforeRequest.addListener((d) => { recordAlert(d); }, filter);`,
    `    }`,
    `    if (chrome.webRequest.onErrorOccurred) {`,
    `      chrome.webRequest.onErrorOccurred.addListener((d) => { recordAlert(d); }, filter);`,
    `    }`,
    `  }`,
    ``,
    `  restoreDynamicScripts();`,
    `})();`,
    ``,
  ];

  return lines.join('\n');
}

export function buildSyncShellScript(config: ExtensionConfig): string {
  const branch = config.github.branch.trim() || 'main';
  return [
    `#!/usr/bin/env bash`,
    `set -euo pipefail`,
    ``,
    `# Pull latest Guardlet extension rules from GitHub without downloading a new ZIP.`,
    `if ! git rev-parse --is-inside-work-tree >/dev/null 2>&1; then`,
    `  echo "This folder is not inside a git repo yet. Follow the GitHub setup commands in README.md."`,
    `  exit 1`,
    `fi`,
    ``,
    `git pull --ff-only origin ${branch}`,
    `echo ""`,
    `echo "Updated to $(git rev-parse --short HEAD). Open chrome://extensions and click Reload on Guardlet."`,
    ``,
  ].join('\n');
}

export function buildSyncPowerShellScript(config: ExtensionConfig): string {
  const branch = config.github.branch.trim() || 'main';
  return [
    `# Pull latest Guardlet extension rules from GitHub without downloading a new ZIP.`,
    `git rev-parse --is-inside-work-tree *> $null`,
    `if ($LASTEXITCODE -ne 0) {`,
    `  Write-Host "This folder is not inside a git repo yet. Follow the GitHub setup commands in README.md." -ForegroundColor Yellow`,
    `  exit 1`,
    `}`,
    ``,
    `git pull --ff-only origin ${branch}`,
    `if ($LASTEXITCODE -eq 0) {`,
    `  $rev = git rev-parse --short HEAD`,
    `  Write-Host "Updated to $rev. Open chrome://extensions and click Reload on Guardlet." -ForegroundColor Cyan`,
    `}`,
    ``,
  ].join('\n');
}

export function buildGitignore(): string {
  return [
    `.DS_Store`,
    `Thumbs.db`,
    `*.zip`,
    `*.log`,
    ``,
  ].join('\n');
}

export function minifyScript(source: string): string {
  return source
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .join(' ')
    .replace(/\s*([{}();,=?:])\s*/g, '$1')
    .replace(/\b(const|let|var|return|new|typeof|for|if|else|in|of|function|instanceof)\b(?=[^\s({])/g, '$1 ')
    .replace(/;\s*}/g, '}')
    .trim();
}

export function buildManifestJson(
  rules: ScriptletRule[],
  config: ExtensionConfig,
  options?: { includeIcons?: boolean }
): string {
  const matchPatterns = getMatchPatterns(rules, config.includeSubdomains);
  const iconPaths = options?.includeIcons
    ? {
        '16': 'icons/icon16.png',
        '32': 'icons/icon32.png',
        '48': 'icons/icon48.png',
        '128': 'icons/icon128.png',
      }
    : undefined;
  const manifest: Record<string, unknown> = {
    manifest_version: 3,
    name: config.name,
    version: config.version,
    description: config.description,
  };

  if (iconPaths) {
    manifest.icons = iconPaths;
  }

  if (config.includePopup) {
    const useWorker = Boolean(config.includeBackgroundWorker);
    const useAlerts = Boolean(useWorker && config.backgroundAlerts);
    manifest.action = {
      default_title: 'Guardlet — Add domain',
      default_popup: 'popup.html',
      ...(iconPaths ? { default_icon: iconPaths } : {}),
    };
    if (useWorker) {
      manifest.background = {
        service_worker: 'background.js',
      };
    }
    if (useAlerts) {
      manifest.permissions = ['activeTab', 'scripting', 'storage', 'webRequest'];
      manifest.host_permissions = ['https://*/*'];
    } else {
      manifest.permissions = ['activeTab', 'scripting', 'storage'];
      manifest.optional_host_permissions = ['https://*/*'];
    }
  }

  manifest.content_scripts =
    matchPatterns.length > 0
      ? [
          {
            matches: matchPatterns,
            js: ['inject.js'],
            run_at: 'document_start',
            world: 'MAIN',
            all_frames: false,
          },
        ]
      : [];

  return `${JSON.stringify(manifest, null, 2)}\n`;
}

export function buildUserscript(rules: ScriptletRule[], config: ExtensionConfig): string {
  const matchPatterns = getMatchPatterns(rules, config.includeSubdomains);
  const headerLines = [
    '// ==UserScript==',
    `// @name         ${config.name}`,
    `// @version      ${config.version}`,
    `// @description  ${config.description}`,
    ...matchPatterns.map((m) => `// @match        ${m}`),
    '// @run-at       document-start',
    '// @grant        none',
    '// @inject-into  page',
    '// ==/UserScript==',
    '',
  ];
  return headerLines.join('\n') + buildInjectScript(rules, config);
}

export function buildReadme(rules: ScriptletRule[], config: ExtensionConfig): string {
  const hosts = getUniqueHosts(rules);
  const piholeRules = Array.from(
    new Set(rules.filter((r) => r.enabled && r.piholeRegex?.trim()).map((r) => r.piholeRegex!.trim()))
  );
  const repoUrl = buildGitHubRepoUrl(config.github) || 'https://github.com/<your-user>/guardlet-extension';
  const branch = config.github.branch.trim() || 'main';

  return [
    `# ${config.name}`,
    '',
    'A minimal Manifest V3 browser extension designed to run alongside Pi-hole.',
    config.includePopup && config.includeBackgroundWorker
      ? 'It injects a small `MAIN`-world scriptlet strictly on your chosen domains at `document_start`, with a tiny **event-only background worker** that restores popup-added domains after reloads and badges uncovered sites running ads or anti-adblock scripts.'
      : 'It injects a small `MAIN`-world scriptlet strictly on your chosen domains at `document_start`, with **zero background service worker**.',
    '',
    '## Included features',
    config.includePopup && config.includeBackgroundWorker
      ? '- Event-only `background.js` service worker that auto-restores dynamic domain rules after extension reloads/updates and shows an amber `!` or `AD` toolbar badge on uncovered sites running anti-adblock or ad scripts'
      : '- No background service worker (`background` field omitted)',
    config.includePopup && config.includeBackgroundWorker && config.backgroundAlerts
      ? '- Uses `webRequest` + `https://*/*` strictly in the background listener to alert you on uncovered tabs; `MAIN`-world injection still only runs on domains you add'
      : '- No `<all_urls>` permission requested at install time',
    '- Proactive `MAIN`-world anti-Ad-Shield layers at `document_start`:',
    '  - Defuses `<script src>` / `setAttribute("src", ...)` for blocked loader domains with a synthetic `load` event (stops `onerror` cascades before `ERR_CONNECTION_REFUSED` occurs)',
    '  - Spoofs `fetch()` and `XMLHttpRequest` calls to blocked loader/telemetry domains (e.g. `error-report.com` `negotiate_fail`) with HTTP `200 OK`',
    '  - Neutralizes `setTimeout`/`setInterval` watchdog retry timers referencing anti-adblock markers while letting normal timers run',
    '  - Keeps `window.confirm()` / `window.alert()` suppression as a final safety net',
    config.includePopup
      ? '- On-demand toolbar popup (`popup.html`) with one-click **Add domain** and live detection alerts'
      : '- Pure static content-script build (zero declared permissions)',
    '- Canonical `rules.json` file tracked in Git alongside the extension files',
    `- Built-in static domains: ${hosts.length > 0 ? hosts.join(', ') : '(add a host rule first)'}`,
    '',
    '## First-time install in Chrome, Edge, or Brave',
    '1. Get the extension folder on your computer using **one** of the two GitHub setup options below.',
    '2. Open `chrome://extensions` (or `edge://extensions` / `brave://extensions`).',
    '3. Enable **Developer mode** in the top-right corner.',
    '4. Click **Load unpacked** and select this folder (for example `<your-repo>/extension/` if cloned from a project repo, or the unzipped folder root).',
    '',
    '## Initialize & sync with GitHub (never download a ZIP again)',
    '### Option 1: Your repo already exists on GitHub (recommended — use `git clone`)',
    'Use this if you synced this project to GitHub first and your local computer does not have the files yet:',
    '```bash',
    `git clone ${repoUrl}.git`,
    '```',
    'No `git init`, `git add`, `git commit`, or `git push` is needed. Point Chrome **Load unpacked** at the cloned `extension/` folder.',
    '',
    '### Option 2: Starting from a downloaded ZIP into an empty GitHub repo',
    'Use this only if you unzipped the extension locally first and created a brand-new empty repository on GitHub:',
    '```bash',
    'git init',
    'git add .',
    'git commit -m "Initial Guardlet extension"',
    `git branch -M ${branch}`,
    `git remote add origin ${repoUrl}.git`,
    `git push -u origin ${branch}`,
    '```',
    '',
    '### Updating later',
    '- Run `./sync.sh` (macOS/Linux) or `.\\sync.ps1` (Windows) — both run `git pull --ff-only` — then click **Reload** on Guardlet in `chrome://extensions`.',
    '',
    '## Companion Pi-hole Regex Deny Rules',
    piholeRules.length > 0
      ? piholeRules.map((rx) => `- \`${rx}\``).join('\n')
      : '- Add your Pi-hole regex rule inside Domains -> Regex deny.',
    '',
  ].join('\n');
}

export function buildGeneratedFiles(
  rules: ScriptletRule[],
  config: ExtensionConfig
): GeneratedFile[] {
  const manifestContent = buildManifestJson(rules, config);
  const injectContent = buildInjectScript(rules, config);
  const injectMinContent = minifyScript(injectContent);
  const rulesJsonContent = buildRulesJson(rules, config);
  const userscriptContent = buildUserscript(rules, config);
  const readmeContent = buildReadme(rules, config);
  const gitignoreContent = buildGitignore();
  const syncShContent = buildSyncShellScript(config);
  const syncPs1Content = buildSyncPowerShellScript(config);

  const files: GeneratedFile[] = [
    {
      filename: 'manifest.json',
      language: 'json',
      content: manifestContent,
      bytes: utf8ByteLength(manifestContent),
      gzipEstimateBytes: estimateGzipBytes(manifestContent),
      summary: config.includePopup
        ? config.includeBackgroundWorker
          ? 'MV3 declaration with toolbar popup and event-only background worker for auto-restore and amber site alerts.'
          : 'MV3 declaration with toolbar popup, optional per-domain host permissions, and zero background worker.'
        : 'MV3 declaration scoping MAIN-world injection strictly to your target domains.',
      inZip: true,
    },
    {
      filename: 'inject.js',
      language: 'javascript',
      content: injectContent,
      bytes: utf8ByteLength(injectContent),
      gzipEstimateBytes: estimateGzipBytes(injectContent),
      summary: 'Document_start MAIN-world scriptlet with Ad-Shield anti-loop defenses, idempotency guard, and Reflect.apply passthrough.',
      inZip: true,
    },
    {
      filename: 'rules.json',
      language: 'json',
      content: rulesJsonContent,
      bytes: utf8ByteLength(rulesJsonContent),
      gzipEstimateBytes: estimateGzipBytes(rulesJsonContent),
      summary: 'Canonical rule & anti-loop defense config synced with GitHub (raw URL and local git pull).',
      inZip: true,
    },
  ];

  if (config.includePopup) {
    const dynamicContent = buildInjectDynamicScript(config);
    const popupHtml = buildPopupHtml(config);
    const popupCss = buildPopupCss();
    const popupJs = buildPopupJs(rules, config);

    files.push(
      {
        filename: 'inject-dynamic.js',
        language: 'javascript',
        content: dynamicContent,
        bytes: utf8ByteLength(dynamicContent),
        gzipEstimateBytes: estimateGzipBytes(dynamicContent),
        summary: 'Self-contained MAIN-world script (with anti-loop defenses) registered per domain via the toolbar popup.',
        inZip: true,
      },
      {
        filename: 'popup.html',
        language: 'html',
        content: popupHtml,
        bytes: utf8ByteLength(popupHtml),
        gzipEstimateBytes: estimateGzipBytes(popupHtml),
        summary: 'On-demand Chrome toolbar popup markup (0 MB RAM when closed).',
        inZip: true,
      },
      {
        filename: 'popup.css',
        language: 'css',
        content: popupCss,
        bytes: utf8ByteLength(popupCss),
        gzipEstimateBytes: estimateGzipBytes(popupCss),
        summary: 'Native dark theme styling with muted sage and warm amber highlights.',
        inZip: true,
      },
      {
        filename: 'popup.js',
        language: 'javascript',
        content: popupJs,
        bytes: utf8ByteLength(popupJs),
        gzipEstimateBytes: estimateGzipBytes(popupJs),
        summary: 'Handles one-click Add/Remove domain permissions, live registration checks, and alert display.',
        inZip: true,
      }
    );

    if (config.includeBackgroundWorker) {
      const backgroundContent = buildBackgroundJs(rules, config);
      files.push({
        filename: 'background.js',
        language: 'javascript',
        content: backgroundContent,
        bytes: utf8ByteLength(backgroundContent),
        gzipEstimateBytes: estimateGzipBytes(backgroundContent),
        summary: 'Event-only MV3 service worker that restores dynamic domain rules after reloads and badges uncovered sites with ad/anti-adblock activity.',
        inZip: true,
      });
    }
  }

  files.push(
    {
      filename: 'sync.sh',
      language: 'shell',
      content: syncShContent,
      bytes: utf8ByteLength(syncShContent),
      gzipEstimateBytes: estimateGzipBytes(syncShContent),
      summary: 'macOS / Linux helper script to fast-forward your local extension repo from GitHub.',
      inZip: true,
    },
    {
      filename: 'sync.ps1',
      language: 'shell',
      content: syncPs1Content,
      bytes: utf8ByteLength(syncPs1Content),
      gzipEstimateBytes: estimateGzipBytes(syncPs1Content),
      summary: 'Windows PowerShell helper script to pull updates from GitHub.',
      inZip: true,
    },
    {
      filename: '.gitignore',
      language: 'shell',
      content: gitignoreContent,
      bytes: utf8ByteLength(gitignoreContent),
      gzipEstimateBytes: estimateGzipBytes(gitignoreContent),
      summary: 'Keeps OS metadata and zip archives out of your GitHub repository.',
      inZip: true,
    },
    {
      filename: 'README.md',
      language: 'markdown',
      content: readmeContent,
      bytes: utf8ByteLength(readmeContent),
      gzipEstimateBytes: estimateGzipBytes(readmeContent),
      summary: 'Install guide, GitHub sync commands, and Pi-hole regex list.',
      inZip: true,
    },
    {
      filename: 'inject.min.js',
      language: 'javascript',
      content: injectMinContent,
      bytes: utf8ByteLength(injectMinContent),
      gzipEstimateBytes: estimateGzipBytes(injectMinContent),
      summary: 'Whitespace-stripped reference copy showing raw runtime scriptlet size.',
      inZip: false,
    },
    {
      filename: 'guardlet.user.js',
      language: 'javascript',
      content: userscriptContent,
      bytes: utf8ByteLength(userscriptContent),
      gzipEstimateBytes: estimateGzipBytes(userscriptContent),
      summary: 'Alternative single-file userscript for Firefox, Safari Userscripts, or Violentmonkey.',
      inZip: false,
    }
  );

  return files;
}
