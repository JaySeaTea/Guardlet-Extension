(() => {
  'use strict';
  const STATIC_HOSTS = ["natashaskitchen.com"];
  const SUBDOMAINS = true;
  const DEFAULT_SYNC_URL = "";
  const STORAGE_KEY = 'guardlet_dynamic_hosts';
  const SYNC_URL_KEY = 'guardlet_sync_url';
  const SCRIPT_PREFIX = 'guardlet-dyn-';

  const hostEl = document.getElementById('current-host');
  const statusEl = document.getElementById('site-status');
  const toggleBtn = document.getElementById('toggle-domain');
  const reloadBtn = document.getElementById('reload-tab');
  const countEl = document.getElementById('dynamic-count');
  const listEl = document.getElementById('domain-list');
  const syncInput = document.getElementById('sync-url');
  const syncBtn = document.getElementById('sync-github');
  const syncStatusEl = document.getElementById('sync-status');

  let activeTabId = null;
  let activeHost = '';
  let dynamicHosts = [];

  const normalizeHost = (value) =>
    String(value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/^\*\./, '').replace(/\/.*$/, '').replace(/:\d+$/, '');

  const scriptIdFor = (host) => SCRIPT_PREFIX + host.replace(/[^a-z0-9]/g, '_');

  const patternsFor = (host) => SUBDOMAINS ? ['https://' + host + '/*', 'https://*.' + host + '/*'] : ['https://' + host + '/*'];

  const isCoveredBy = (host, list) => list.some((target) => host === target || (SUBDOMAINS && host.endsWith('.' + target)));

  async function registerHost(host) {
    const id = scriptIdFor(host);
    try { await chrome.scripting.unregisterContentScripts({ ids: [id] }); } catch (_) {}
    await chrome.scripting.registerContentScripts([{
      id,
      matches: patternsFor(host),
      js: ['inject-dynamic.js'],
      runAt: 'document_start',
      world: 'MAIN',
      allFrames: false,
      persistAcrossSessions: true,
    }]);
  }

  async function unregisterHost(host) {
    try { await chrome.scripting.unregisterContentScripts({ ids: [scriptIdFor(host)] }); } catch (_) {}
  }

  async function saveDynamicHosts(next) {
    dynamicHosts = Array.from(new Set(next)).sort();
    await chrome.storage.local.set({ [STORAGE_KEY]: dynamicHosts });
    render();
  }

  function render() {
    countEl.textContent = String(dynamicHosts.length);
    listEl.innerHTML = '';
    if (dynamicHosts.length === 0) {
      const li = document.createElement('li');
      li.style.color = '#768390';
      li.textContent = 'No popup-added domains yet';
      listEl.appendChild(li);
    } else {
      for (const host of dynamicHosts) {
        const li = document.createElement('li');
        const span = document.createElement('span');
        span.textContent = host;
        const btn = document.createElement('button');
        btn.className = 'remove-btn';
        btn.type = 'button';
        btn.textContent = 'Remove';
        btn.addEventListener('click', async () => {
          await unregisterHost(host);
          await saveDynamicHosts(dynamicHosts.filter((h) => h !== host));
        });
        li.appendChild(span);
        li.appendChild(btn);
        listEl.appendChild(li);
      }
    }

    if (!activeHost) {
      hostEl.textContent = 'Unsupported page';
      statusEl.textContent = 'Open an https:// site to add it.';
      statusEl.className = 'status';
      toggleBtn.disabled = true;
      toggleBtn.textContent = 'Add domain';
      return;
    }

    hostEl.textContent = activeHost;
    if (isCoveredBy(activeHost, STATIC_HOSTS)) {
      statusEl.textContent = 'Protected by manifest.json rule';
      statusEl.className = 'status ok';
      toggleBtn.disabled = true;
      toggleBtn.textContent = 'Built-in rule active';
    } else if (isCoveredBy(activeHost, dynamicHosts)) {
      statusEl.textContent = 'Protected via toolbar rule';
      statusEl.className = 'status ok';
      toggleBtn.disabled = false;
      toggleBtn.textContent = 'Remove domain';
    } else {
      statusEl.textContent = 'Not yet covered by Guardlet';
      statusEl.className = 'status warn';
      toggleBtn.disabled = false;
      toggleBtn.textContent = 'Add domain';
    }
  }

  toggleBtn.addEventListener('click', async () => {
    if (!activeHost) return;
    if (dynamicHosts.includes(activeHost)) {
      await unregisterHost(activeHost);
      await saveDynamicHosts(dynamicHosts.filter((h) => h !== activeHost));
      reloadBtn.hidden = false;
      return;
    }
    const origins = patternsFor(activeHost);
    const granted = await chrome.permissions.request({ origins });
    if (!granted) {
      statusEl.textContent = 'Permission cancelled by browser.';
      statusEl.className = 'status err';
      return;
    }
    await registerHost(activeHost);
    await saveDynamicHosts([...dynamicHosts, activeHost]);
    reloadBtn.hidden = false;
  });

  reloadBtn.addEventListener('click', async () => {
    if (activeTabId != null) await chrome.tabs.reload(activeTabId);
    window.close();
  });

  syncBtn.addEventListener('click', async () => {
    const url = syncInput.value.trim();
    if (!url.startsWith('https://')) {
      syncStatusEl.textContent = 'Enter a valid https:// raw GitHub URL.';
      syncStatusEl.className = 'hint err';
      return;
    }
    await chrome.storage.local.set({ [SYNC_URL_KEY]: url });
    syncStatusEl.textContent = 'Fetching rules.json…';
    syncStatusEl.className = 'hint';
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const data = await res.json();
      const remoteHosts = (Array.isArray(data.rules) ? data.rules : [])
        .filter((r) => r && r.enabled !== false && r.hostPattern)
        .map((r) => normalizeHost(r.hostPattern))
        .filter((h) => h && !isCoveredBy(h, STATIC_HOSTS));
      const origins = Array.from(new Set(remoteHosts.flatMap(patternsFor)));
      if (origins.length > 0) {
        const granted = await chrome.permissions.request({ origins });
        if (!granted) {
          syncStatusEl.textContent = 'Site permission declined; sync stopped.';
          syncStatusEl.className = 'hint err';
          return;
        }
      }
      for (const oldHost of dynamicHosts) {
        if (!remoteHosts.includes(oldHost)) await unregisterHost(oldHost);
      }
      for (const host of remoteHosts) await registerHost(host);
      await saveDynamicHosts(remoteHosts);
      syncStatusEl.textContent = 'Synced ' + remoteHosts.length + ' dynamic domain(s) from GitHub.';
      syncStatusEl.className = 'hint ok';
    } catch (err) {
      syncStatusEl.textContent = 'Sync failed: ' + (err && err.message ? err.message : 'network error');
      syncStatusEl.className = 'hint err';
    }
  });

  async function init() {
    const stored = await chrome.storage.local.get([STORAGE_KEY, SYNC_URL_KEY]);
    dynamicHosts = Array.isArray(stored[STORAGE_KEY]) ? stored[STORAGE_KEY] : [];
    syncInput.value = stored[SYNC_URL_KEY] || DEFAULT_SYNC_URL;
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab && tab.url && tab.url.startsWith('https://')) {
        activeTabId = tab.id;
        activeHost = normalizeHost(new URL(tab.url).hostname);
      }
    } catch (_) {}
    render();
  }

  init();
})();
