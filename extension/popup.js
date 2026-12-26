(() => {
  'use strict';
  const STATIC_HOSTS = ["natashaskitchen.com"];
  const SUBDOMAINS = true;
  const STORAGE_KEY = 'guardlet_dynamic_hosts';
  const ALERTS_KEY = 'guardlet_tab_alerts';
  const SCRIPT_PREFIX = 'guardlet-dyn-';

  const hostEl = document.getElementById('current-host');
  const statusEl = document.getElementById('site-status');
  const alertBox = document.getElementById('detect-alert');
  const alertTitle = document.getElementById('detect-title');
  const alertList = document.getElementById('detect-list');
  const toggleBtn = document.getElementById('toggle-domain');
  const reloadBtn = document.getElementById('reload-tab');
  const countEl = document.getElementById('dynamic-count');
  const listEl = document.getElementById('domain-list');

  let activeTabId = null;
  let activeHost = '';
  let dynamicHosts = [];
  let inactiveHosts = new Set();
  let repairedHosts = new Set();
  let activeAlert = null;
  let lastError = '';

  const normalizeHost = (value) =>
    String(value || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').replace(/^\*\./, '').replace(/\/.*$/, '').replace(/:\d+$/, '');

  const scriptIdFor = (host) => SCRIPT_PREFIX + host.replace(/[^a-z0-9]/g, '_');

  const patternsFor = (host) => SUBDOMAINS ? ['https://' + host + '/*', 'https://*.' + host + '/*'] : ['https://' + host + '/*'];

  const isCoveredBy = (host, list) => list.some((target) => host === target || (SUBDOMAINS && host.endsWith('.' + target)));

  async function getRegisteredIds() {
    if (!chrome.scripting || typeof chrome.scripting.getRegisteredContentScripts !== 'function') {
      return null;
    }
    try {
      const list = await chrome.scripting.getRegisteredContentScripts();
      return new Set((list || []).map((entry) => entry.id));
    } catch (_) {
      return null;
    }
  }

  async function hasOriginPermission(host) {
    if (!chrome.permissions || typeof chrome.permissions.contains !== 'function') return false;
    try {
      return Boolean(await chrome.permissions.contains({ origins: patternsFor(host) }));
    } catch (_) {
      return false;
    }
  }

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
    const ids = await getRegisteredIds();
    if (ids && !ids.has(id)) {
      throw new Error('Browser did not persist script registration.');
    }
  }

  async function unregisterHost(host) {
    try { await chrome.scripting.unregisterContentScripts({ ids: [scriptIdFor(host)] }); } catch (_) {}
  }

  async function saveDynamicHosts(next) {
    dynamicHosts = Array.from(new Set(next)).sort();
    await chrome.storage.local.set({ [STORAGE_KEY]: dynamicHosts });
    render();
  }

  async function verifyAndRepairRegistrations() {
    inactiveHosts = new Set();
    repairedHosts = new Set();
    const registeredIds = await getRegisteredIds();
    if (!registeredIds) return;
    for (const host of dynamicHosts) {
      const id = scriptIdFor(host);
      if (registeredIds.has(id)) continue;
      const permitted = await hasOriginPermission(host);
      if (permitted) {
        try {
          await registerHost(host);
          registeredIds.add(id);
          repairedHosts.add(host);
          continue;
        } catch (_) {}
      }
      inactiveHosts.add(host);
    }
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
        const row = document.createElement('span');
        row.className = 'host-row';
        const span = document.createElement('span');
        span.textContent = host;
        row.appendChild(span);
        if (inactiveHosts.has(host)) {
          const badge = document.createElement('span');
          badge.className = 'badge-warn';
          badge.textContent = 'inactive';
          row.appendChild(badge);
        }
        const btn = document.createElement('button');
        btn.className = 'remove-btn';
        btn.type = 'button';
        btn.textContent = 'Remove';
        btn.addEventListener('click', async () => {
          await unregisterHost(host);
          inactiveHosts.delete(host);
          repairedHosts.delete(host);
          await saveDynamicHosts(dynamicHosts.filter((h) => h !== host));
        });
        li.appendChild(row);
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
    const activeDynamicHosts = dynamicHosts.filter((h) => !inactiveHosts.has(h));
    const coveredRepaired = isCoveredBy(activeHost, Array.from(repairedHosts));
    if (lastError) {
      statusEl.textContent = lastError;
      statusEl.className = 'status err';
      toggleBtn.disabled = false;
      toggleBtn.textContent = isCoveredBy(activeHost, activeDynamicHosts) ? 'Remove domain' : 'Add domain';
    } else if (isCoveredBy(activeHost, STATIC_HOSTS)) {
      statusEl.textContent = 'Protected by manifest.json rule';
      statusEl.className = 'status ok';
      toggleBtn.disabled = true;
      toggleBtn.textContent = 'Built-in rule active';
    } else if (coveredRepaired) {
      statusEl.textContent = 'Restored toolbar rule — reload tab';
      statusEl.className = 'status warn';
      toggleBtn.disabled = false;
      toggleBtn.textContent = 'Remove domain';
      reloadBtn.hidden = false;
    } else if (isCoveredBy(activeHost, activeDynamicHosts)) {
      statusEl.textContent = 'Protected via toolbar rule';
      statusEl.className = 'status ok';
      toggleBtn.disabled = false;
      toggleBtn.textContent = 'Remove domain';
    } else if (isCoveredBy(activeHost, Array.from(inactiveHosts))) {
      statusEl.textContent = 'Rule inactive after reload — re-add';
      statusEl.className = 'status warn';
      toggleBtn.disabled = false;
      toggleBtn.textContent = 'Re-enable domain';
    } else {
      statusEl.textContent = 'Not yet covered by Guardlet';
      statusEl.className = 'status warn';
      toggleBtn.disabled = false;
      toggleBtn.textContent = 'Add domain';
    }
    if (alertBox) {
      const alreadyProtected = isCoveredBy(activeHost, STATIC_HOSTS) || isCoveredBy(activeHost, activeDynamicHosts);
      if (!alreadyProtected && activeAlert && Array.isArray(activeAlert.hits) && activeAlert.hits.length > 0) {
        alertBox.hidden = false;
        if (alertTitle) {
          alertTitle.textContent = activeAlert.hasAntiAdblock
            ? 'Anti-adblock detected — click Add domain'
            : 'Ad scripts detected on this site';
        }
        if (alertList) {
          alertList.textContent = activeAlert.hits.join(', ');
        }
      } else {
        alertBox.hidden = true;
      }
    }
  }

  async function clearTabAlert(tabId) {
    if (tabId == null) return;
    activeAlert = null;
    try {
      if (chrome.action && typeof chrome.action.setBadgeText === 'function') {
        await chrome.action.setBadgeText({ tabId, text: '' });
      }
      if (chrome.action && typeof chrome.action.setTitle === 'function') {
        await chrome.action.setTitle({ tabId, title: 'Guardlet — Add domain' });
      }
      if (chrome.storage && chrome.storage.session) {
        const res = await chrome.storage.session.get([ALERTS_KEY]);
        const map = res && res[ALERTS_KEY] && typeof res[ALERTS_KEY] === 'object' ? { ...res[ALERTS_KEY] } : {};
        delete map[String(tabId)];
        await chrome.storage.session.set({ [ALERTS_KEY]: map });
      }
    } catch (_) {}
  }

  toggleBtn.addEventListener('click', async () => {
    if (!activeHost) return;
    lastError = '';
    if (dynamicHosts.includes(activeHost) && !inactiveHosts.has(activeHost)) {
      await unregisterHost(activeHost);
      repairedHosts.delete(activeHost);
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
    try {
      await registerHost(activeHost);
    } catch (err) {
      lastError = 'Registration failed: ' + (err && err.message ? err.message : String(err));
      render();
      return;
    }
    inactiveHosts.delete(activeHost);
    repairedHosts.delete(activeHost);
    await clearTabAlert(activeTabId);
    await saveDynamicHosts([...dynamicHosts, activeHost]);
    reloadBtn.hidden = false;
  });

  reloadBtn.addEventListener('click', async () => {
    if (activeTabId != null) await chrome.tabs.reload(activeTabId);
    window.close();
  });

  async function init() {
    const stored = await chrome.storage.local.get([STORAGE_KEY]);
    dynamicHosts = Array.isArray(stored[STORAGE_KEY]) ? stored[STORAGE_KEY] : [];
    await verifyAndRepairRegistrations();
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
      if (tab && tab.url && tab.url.startsWith('https://')) {
        activeTabId = tab.id;
        activeHost = normalizeHost(new URL(tab.url).hostname);
        if (chrome.storage && chrome.storage.session) {
          const sess = await chrome.storage.session.get([ALERTS_KEY]);
          const map = sess && sess[ALERTS_KEY] && typeof sess[ALERTS_KEY] === 'object' ? sess[ALERTS_KEY] : {};
          activeAlert = map[String(activeTabId)] || null;
        }
      }
    } catch (_) {}
    render();
  }

  init();
})();
