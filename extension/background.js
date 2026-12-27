(() => {
  'use strict';
  const STATIC_HOSTS = ["natashaskitchen.com"];
  const SUBDOMAINS = true;
  const STORAGE_KEY = 'guardlet_dynamic_hosts';
  const ALERTS_KEY = 'guardlet_tab_alerts';
  const SCRIPT_PREFIX = 'guardlet-dyn-';
  const ENABLE_ALERTS = true;
  const ANTI_ADBLOCK_DOMAINS = ["content-loader.com","html-load.com","html-load.cc","css-load.com","img-load.com","error-report.com","peacefulparrot.com","slickstream.com","flagsflyforever.com","succeedscene.com","pubimgs.net","merequartz.com","img.3lift.com","athwartwhoafat.com","maturequart.com","softlypacesock.com"];
  const AD_DOMAINS = ['googlesyndication.com', 'doubleclick.net', 'amazon-adsystem.com', 'adnxs.com', '3lift.com', 'pubmatic.com', 'taboola.com', 'openx.net', 'jetpackdigital.com'];
  const PROBE_PATH_RE = /\/(?:abd\/abd\.js(?:$|[?#])|aadetect\/|e\/dtb\/bid\/)/i;
  const ADMIRAL_LOADER_PATH_RE = /^\/(?:static\/js|bundles)\/(?=[a-z0-9]*\d)(?=[a-z0-9]*[a-z])[a-z0-9]{7,12}\/[a-z0-9]{2,12}(?:\.js)?$/i;

  const normalizeHost = (value) =>
    String(value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/^\*\./, '').replace(/\/.*$/, '').replace(/:\d+$/, '');
  const scriptIdFor = (host) => SCRIPT_PREFIX + host.replace(/[^a-z0-9]/g, '_');
  const patternsFor = (host) => SUBDOMAINS ? ['https://' + host + '/*', 'https://*.' + host + '/*'] : ['https://' + host + '/*'];
  const isCoveredBy = (host, list) => list.some((target) => host === target || (SUBDOMAINS && host.endsWith('.' + target)));
  const matchesDomainList = (hostname, list) => {
    for (let i = 0; i < list.length; i += 1) {
      const d = list[i];
      if (hostname === d || hostname.endsWith('.' + d)) return d;
    }
    return '';
  };

  let cachedDynamicHosts = [];
  const fallbackAlerts = new Map();

  async function readDynamicHosts() {
    try {
      const stored = await chrome.storage.local.get([STORAGE_KEY]);
      cachedDynamicHosts = Array.isArray(stored[STORAGE_KEY]) ? stored[STORAGE_KEY] : [];
    } catch (_) {}
    return cachedDynamicHosts;
  }

  async function restoreDynamicScripts() {
    const hosts = await readDynamicHosts();
    if (!chrome.scripting || hosts.length === 0) return;
    let registeredIds = new Set();
    try {
      const existing = await chrome.scripting.getRegisteredContentScripts();
      registeredIds = new Set((existing || []).map((entry) => entry.id));
    } catch (_) {}
    for (const host of hosts) {
      const id = scriptIdFor(host);
      if (registeredIds.has(id)) continue;
      try {
        const allowed = await chrome.permissions.contains({ origins: patternsFor(host) });
        if (!allowed) continue;
        await chrome.scripting.registerContentScripts([{
          id,
          matches: patternsFor(host),
          js: ['inject-dynamic.js'],
          runAt: 'document_start',
          world: 'MAIN',
          allFrames: false,
          persistAcrossSessions: true,
        }]);
        registeredIds.add(id);
      } catch (_) {}
    }
  }

  async function readAlertsMap() {
    if (chrome.storage && chrome.storage.session) {
      try {
        const res = await chrome.storage.session.get([ALERTS_KEY]);
        return res && res[ALERTS_KEY] && typeof res[ALERTS_KEY] === 'object' ? { ...res[ALERTS_KEY] } : {};
      } catch (_) {}
    }
    return Object.fromEntries(fallbackAlerts.entries());
  }

  async function writeAlertsMap(map) {
    if (chrome.storage && chrome.storage.session) {
      try {
        await chrome.storage.session.set({ [ALERTS_KEY]: map });
        return;
      } catch (_) {}
    }
    fallbackAlerts.clear();
    for (const [k, v] of Object.entries(map)) fallbackAlerts.set(k, v);
  }

  async function clearTabBadge(tabId) {
    if (tabId == null || tabId < 0) return;
    try {
      if (chrome.action && typeof chrome.action.setBadgeText === 'function') {
        await chrome.action.setBadgeText({ tabId, text: '' });
      }
      if (chrome.action && typeof chrome.action.setTitle === 'function') {
        await chrome.action.setTitle({ tabId, title: 'Guardlet — Add domain' });
      }
    } catch (_) {}
    const map = await readAlertsMap();
    if (map[String(tabId)]) {
      delete map[String(tabId)];
      await writeAlertsMap(map);
    }
  }

  function classifyRequest(rawUrl, pageHost) {
    try {
      const parsed = new URL(rawUrl);
      const reqHost = parsed.hostname.toLowerCase();
      const aaDomain = matchesDomainList(reqHost, ANTI_ADBLOCK_DOMAINS);
      if (aaDomain) return { kind: 'anti-adblock', label: aaDomain };
      if (PROBE_PATH_RE.test(parsed.pathname + parsed.search)) return { kind: 'anti-adblock', label: reqHost };
      if (ADMIRAL_LOADER_PATH_RE.test(parsed.pathname) && normalizeHost(reqHost) !== normalizeHost(pageHost)) {
        return { kind: 'anti-adblock', label: reqHost };
      }
      const sm = parsed.pathname.match(/^\/script\/([^/]+)\.js$/i);
      if (sm && normalizeHost(reqHost) !== normalizeHost(pageHost)) {
        const nh = normalizeHost(sm[1]);
        const ph = normalizeHost(pageHost);
        if (ph && (nh === ph || nh.endsWith('.' + ph) || ph.endsWith('.' + nh))) {
          return { kind: 'anti-adblock', label: reqHost };
        }
      }
      const adDomain = matchesDomainList(reqHost, AD_DOMAINS);
      if (adDomain) return { kind: 'ads', label: adDomain };
    } catch (_) {}
    return null;
  }

  async function recordAlert(details) {
    if (!ENABLE_ALERTS || !details || details.tabId == null || details.tabId < 0) return;
    let pageUrl = details.documentUrl || details.initiator || '';
    if (!pageUrl && chrome.tabs && typeof chrome.tabs.get === 'function') {
      try {
        const tab = await chrome.tabs.get(details.tabId);
        pageUrl = tab && tab.url ? tab.url : '';
      } catch (_) {}
    }
    if (!pageUrl.startsWith('https://')) return;
    let pageHost = '';
    try { pageHost = normalizeHost(new URL(pageUrl).hostname); } catch (_) { return; }
    if (!pageHost) return;
    if (isCoveredBy(pageHost, STATIC_HOSTS) || isCoveredBy(pageHost, cachedDynamicHosts)) return;
    const hit = classifyRequest(details.url, pageHost);
    if (!hit) return;
    const map = await readAlertsMap();
    const key = String(details.tabId);
    const prev = map[key] && map[key].host === pageHost
      ? map[key]
      : { host: pageHost, hits: [], hasAntiAdblock: false };
    const isNewAA = hit.kind === 'anti-adblock' && !prev.hasAntiAdblock;
    const hasLabel = prev.hits.includes(hit.label);
    if (!isNewAA && hasLabel) return;
    const nextHits = hasLabel ? prev.hits : [...prev.hits, hit.label].slice(0, 6);
    const next = { host: pageHost, hits: nextHits, hasAntiAdblock: prev.hasAntiAdblock || hit.kind === 'anti-adblock' };
    map[key] = next;
    await writeAlertsMap(map);
    try {
      if (chrome.action) {
        await chrome.action.setBadgeBackgroundColor({ tabId: details.tabId, color: '#f0b949' });
        await chrome.action.setBadgeText({ tabId: details.tabId, text: next.hasAntiAdblock ? '!' : 'AD' });
        await chrome.action.setTitle({
          tabId: details.tabId,
          title: (next.hasAntiAdblock ? 'Guardlet: anti-adblock detected — click to add ' : 'Guardlet: ads detected — click to add ') + pageHost,
        });
      }
    } catch (_) {}
  }

  if (chrome.runtime && chrome.runtime.onInstalled) {
    chrome.runtime.onInstalled.addListener(() => { restoreDynamicScripts(); });
  }
  if (chrome.runtime && chrome.runtime.onStartup) {
    chrome.runtime.onStartup.addListener(() => { restoreDynamicScripts(); });
  }
  if (chrome.storage && chrome.storage.onChanged) {
    chrome.storage.onChanged.addListener((changes, area) => {
      if (area === 'local' && changes[STORAGE_KEY]) {
        cachedDynamicHosts = Array.isArray(changes[STORAGE_KEY].newValue) ? changes[STORAGE_KEY].newValue : [];
      }
    });
  }
  if (chrome.tabs && chrome.tabs.onUpdated) {
    chrome.tabs.onUpdated.addListener((tabId, info) => {
      if (info && (info.status === 'loading' || info.url)) clearTabBadge(tabId);
    });
  }
  if (chrome.tabs && chrome.tabs.onRemoved) {
    chrome.tabs.onRemoved.addListener((tabId) => { clearTabBadge(tabId); });
  }
  if (ENABLE_ALERTS && chrome.webRequest) {
    const filter = { urls: ['https://*/*'], types: ['script', 'image', 'xmlhttprequest', 'sub_frame'] };
    if (chrome.webRequest.onBeforeRequest) {
      chrome.webRequest.onBeforeRequest.addListener((d) => { recordAlert(d); }, filter);
    }
    if (chrome.webRequest.onErrorOccurred) {
      chrome.webRequest.onErrorOccurred.addListener((d) => { recordAlert(d); }, filter);
    }
  }

  restoreDynamicScripts();
})();
