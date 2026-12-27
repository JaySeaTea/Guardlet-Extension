import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_CONFIG, INITIAL_RULES, TEST_CASES } from '../data/defaults';
import {
  buildGeneratedFiles,
  buildGitHubRawUrl,
  buildInjectDynamicScript,
  buildManifestJson,
  buildInjectScript,
  buildPopupCss,
  buildRulesJson,
  matchHost,
  minifyScript,
  validateGitHubConfig,
  validatePiholeRegex,
  validateRulePattern,
} from './extensionLogic';
import {
  evaluateCustomPrompt,
  runAllTestCases,
  runOverheadBenchmark,
} from './scriptletRunner';
import { crc32, createZipBytes } from './zip';

test('validatePiholeRegex matches content-loader.com and subdomains without false positives', () => {
  const rx = '(\\.|^)content-loader\\.com$';
  assert.equal(validatePiholeRegex(rx, 'content-loader.com').matches, true);
  assert.equal(validatePiholeRegex(rx, 'cdn.content-loader.com').matches, true);
  assert.equal(validatePiholeRegex(rx, 'api.v2.content-loader.com').matches, true);
  assert.equal(validatePiholeRegex(rx, 'notcontent-loader.com').matches, false);
  assert.equal(validatePiholeRegex(rx, 'natashaskitchen.com').matches, false);
  assert.equal(validatePiholeRegex('[invalid', 'content-loader.com').valid, false);
});

test('matchHost enforces strict domain boundary rules', () => {
  assert.equal(matchHost('natashaskitchen.com', 'natashaskitchen.com', true), true);
  assert.equal(matchHost('www.natashaskitchen.com', 'natashaskitchen.com', true), true);
  assert.equal(matchHost('www.natashaskitchen.com', 'natashaskitchen.com', false), false);
  assert.equal(matchHost('notnatashaskitchen.com', 'natashaskitchen.com', true), false);
  assert.equal(matchHost('https://sub.natashaskitchen.com/recipes', 'natashaskitchen.com', true), true);
});

test('validateRulePattern catches invalid regex and flag identifiers', () => {
  assert.equal(validateRulePattern({ kind: 'confirm', matchMode: 'contains', pattern: 'allow ads' }), null);
  assert.notEqual(validateRulePattern({ kind: 'confirm', matchMode: 'regex', pattern: '(unclosed' }), null);
  assert.equal(validateRulePattern({ kind: 'globalFlag', matchMode: 'contains', pattern: 'canRunAds', flagName: 'canRunAds' }), null);
  assert.notEqual(validateRulePattern({ kind: 'globalFlag', matchMode: 'contains', pattern: '123bad', flagName: '123bad' }), null);
});

test('generated MV3 manifest enables toolbar popup and event-only background worker with opt-out', () => {
  const manifest = JSON.parse(buildManifestJson(INITIAL_RULES, DEFAULT_CONFIG));
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.background, { service_worker: 'background.js' });
  assert.equal(manifest.action.default_popup, 'popup.html');
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage', 'webRequest']);
  assert.deepEqual(manifest.host_permissions, ['https://*/*']);
  assert.equal(manifest.content_scripts.length, 1);
  assert.equal(manifest.content_scripts[0].run_at, 'document_start');
  assert.equal(manifest.content_scripts[0].world, 'MAIN');
  assert.deepEqual(manifest.content_scripts[0].matches, [
    'https://natashaskitchen.com/*',
    'https://*.natashaskitchen.com/*',
  ]);

  const noWorker = JSON.parse(
    buildManifestJson(INITIAL_RULES, { ...DEFAULT_CONFIG, includeBackgroundWorker: false })
  );
  assert.equal(noWorker.background, undefined);
  assert.deepEqual(noWorker.permissions, ['activeTab', 'scripting', 'storage']);
  assert.deepEqual(noWorker.optional_host_permissions, ['https://*/*']);
});

test('disabling toolbar popup returns manifest to zero permissions', () => {
  const staticOnly = JSON.parse(
    buildManifestJson(INITIAL_RULES, { ...DEFAULT_CONFIG, includePopup: false })
  );
  assert.equal(staticOnly.background, undefined);
  assert.equal(staticOnly.action, undefined);
  assert.equal(staticOnly.permissions, undefined);
  assert.equal(staticOnly.optional_host_permissions, undefined);
});

test('GitHub raw URL builder and config validation work accurately', () => {
  assert.notEqual(validateGitHubConfig({ ...DEFAULT_CONFIG.github, owner: '' }), null);
  assert.equal(
    validateGitHubConfig({ ...DEFAULT_CONFIG.github, owner: 'jctolliver', repo: 'guardlet-ext', branch: 'main', rulesPath: 'rules.json' }),
    null
  );
  assert.equal(
    buildGitHubRawUrl({ ...DEFAULT_CONFIG.github, owner: 'jctolliver', repo: 'guardlet-ext', branch: 'main', rulesPath: '/rules.json' }),
    'https://raw.githubusercontent.com/jctolliver/guardlet-ext/main/rules.json'
  );
  assert.notEqual(
    validateGitHubConfig({ ...DEFAULT_CONFIG.github, owner: 'jctolliver', rulesPath: 'rules.txt' }),
    null
  );
});

test('buildRulesJson and inject-dynamic.js produce valid syncable outputs with anti-loop defenses', async () => {
  const parsed = JSON.parse(buildRulesJson(INITIAL_RULES, DEFAULT_CONFIG));
  assert.equal(parsed.schemaVersion, 2);
  assert.equal(parsed.version, '1.2.9');
  assert.equal(parsed.loaderDefense.spoofFetchAndXhr, true);
  assert.equal(parsed.loaderDefense.defuseScriptOnerror, true);
  assert.equal(parsed.loaderDefense.guardWatchdogTimers, true);
  assert.equal(parsed.rules.length, INITIAL_RULES.length);
  assert.equal(parsed.rules[0].hostPattern, 'natashaskitchen.com');

  const dynSrc = buildInjectDynamicScript(DEFAULT_CONFIG);
  let nativeFetchCalls = 0;
  const mockWin: Record<string, unknown> = {
    location: { hostname: 'allrecipes.com', href: 'https://allrecipes.com/' },
    confirm: () => true,
    fetch: () => {
      nativeFetchCalls += 1;
      return Promise.reject(new Error('ERR_CONNECTION_REFUSED'));
    },
    setTimeout: () => 42,
    setInterval: () => 43,
  };
  const fn = new Function('window', 'console', dynSrc);
  fn(mockWin, { info: () => {} });
  const confirm = mockWin.confirm as (m: string) => boolean;
  assert.equal(confirm('Please disable your ad blocker to continue.'), false);
  assert.equal(confirm('Delete this saved recipe?'), true);
  const fetchFn = mockWin.fetch as (u: string) => Promise<Response>;
  const spoofed = await fetchFn('https://error-report.com/report?type=negotiate_fail');
  assert.equal(spoofed.status, 200);
  assert.equal(nativeFetchCalls, 0);
  const setTimeoutFn = mockWin.setTimeout as (fn: unknown, ms: number) => number;
  assert.equal(setTimeoutFn(() => 'negotiate_fail', 20000), 0);
  assert.equal(setTimeoutFn(() => 'normal', 16), 42);
});

test('generated popup.css uses native dark surfaces and warm amber highlight', () => {
  const css = buildPopupCss();
  assert.match(css, /#0e1116/i);
  assert.match(css, /#86c7a3/i);
  assert.match(css, /#f0b949/i);
});

test('default rules pass core confirm/passthrough/isolation/idempotency and all 3 anti-loop tests', async () => {
  const results = await runAllTestCases(INITIAL_RULES, DEFAULT_CONFIG, TEST_CASES);
  const byId = new Map(results.map((r) => [r.testId, r]));

  assert.equal(byId.get('exact-natasha-confirm')?.passed, true);
  assert.equal(byId.get('subdomain-case-variation')?.passed, true);
  assert.equal(byId.get('legit-confirm-passthrough')?.passed, true);
  assert.equal(byId.get('delayed-timer-probe')?.passed, true);
  assert.equal(byId.get('non-matching-host-isolation')?.passed, true);
  assert.equal(byId.get('idempotent-double-inject')?.passed, true);
  assert.equal(byId.get('adshield-negotiate-fail-fetch')?.passed, true);
  assert.equal(byId.get('script-onerror-cascade')?.passed, true);
  assert.equal(byId.get('watchdog-timer-guard')?.passed, true);

  assert.equal(byId.get('alert-fallback-check')?.passed, false);
  assert.equal(byId.get('global-flag-shim')?.passed, false);
});

test('all 11 test cases pass when optional alert and global flag rules are enabled', async () => {
  const allEnabled = INITIAL_RULES.map((r) => ({ ...r, enabled: true }));
  const results = await runAllTestCases(allEnabled, DEFAULT_CONFIG, TEST_CASES);
  assert.equal(results.length, 11);
  for (const result of results) {
    assert.equal(result.passed, true, `Expected ${result.testId} to pass: ${result.detail}`);
  }
});

test('disabling loaderDefense toggles turns off corresponding protections cleanly', async () => {
  const disabledConfig = {
    ...DEFAULT_CONFIG,
    loaderDefense: {
      ...DEFAULT_CONFIG.loaderDefense,
      spoofFetchAndXhr: false,
      defuseScriptOnerror: false,
      guardWatchdogTimers: false,
    },
  };
  const results = await runAllTestCases(INITIAL_RULES, disabledConfig, TEST_CASES);
  const byId = new Map(results.map((r) => [r.testId, r]));
  assert.equal(byId.get('adshield-negotiate-fail-fetch')?.passed, false);
  assert.equal(byId.get('script-onerror-cascade')?.passed, false);
  assert.equal(byId.get('watchdog-timer-guard')?.passed, false);
  assert.equal(byId.get('exact-natasha-confirm')?.passed, true);
});

test('XMLHttpRequest spoof returns synthetic 200 OK for blocked loader domains without calling native send', async () => {
  const src = buildInjectScript(INITIAL_RULES, DEFAULT_CONFIG);
  let nativeSendCalls = 0;
  function MockXHR(this: Record<string, unknown>) {
    this.readyState = 0;
    this.status = 0;
  }
  MockXHR.prototype.open = function open() {};
  MockXHR.prototype.send = function send() {
    nativeSendCalls += 1;
  };
  const win: Record<string, unknown> = {
    location: { hostname: 'natashaskitchen.com', href: 'https://natashaskitchen.com/' },
    confirm: () => true,
    XMLHttpRequest: MockXHR,
  };
  new Function('window', 'console', src)(win, { info: () => {} });

  const blocked = new (MockXHR as unknown as new () => Record<string, unknown>)();
  let loaded = false;
  blocked.onload = () => {
    loaded = true;
  };
  (blocked.open as (m: string, u: string) => void)('GET', 'https://fb.content-loader.com/check.js');
  (blocked.send as () => void)();
  await Promise.resolve();
  assert.equal(blocked.status, 200);
  assert.equal(blocked.readyState, 4);
  assert.equal(loaded, true);
  assert.equal(nativeSendCalls, 0);

  const legit = new (MockXHR as unknown as new () => Record<string, unknown>)();
  (legit.open as (m: string, u: string) => void)('GET', 'https://natashaskitchen.com/api/search');
  (legit.send as () => void)();
  assert.equal(nativeSendCalls, 1);
});

test('generated inject.js and minified inject.min.js compile cleanly and keep Reflect.apply', () => {
  const src = buildInjectScript(INITIAL_RULES, { ...DEFAULT_CONFIG, maskToString: true });
  assert.match(src, /Symbol\.for\('__guardlet_mv3_v1__'\)/);
  assert.match(src, /Reflect\.apply/);
  assert.doesNotThrow(() => new Function('window', 'console', src));
  const minSrc = minifyScript(src);
  assert.doesNotThrow(() => new Function('window', 'console', minSrc));
});

test('evaluateCustomPrompt distinguishes suppressed, passthrough, and not-injected states', () => {
  const suppressed = evaluateCustomPrompt(
    INITIAL_RULES,
    DEFAULT_CONFIG,
    'www.natashaskitchen.com',
    'confirm',
    'Please allow ads on this site. Click OK to learn more.'
  );
  assert.equal(suppressed.outcome, 'suppressed');
  assert.equal(suppressed.returnValue, 'false');

  const passthrough = evaluateCustomPrompt(
    INITIAL_RULES,
    DEFAULT_CONFIG,
    'natashaskitchen.com',
    'confirm',
    'Delete this comment?'
  );
  assert.equal(passthrough.outcome, 'passthrough');

  const ignored = evaluateCustomPrompt(
    INITIAL_RULES,
    DEFAULT_CONFIG,
    'example.com',
    'confirm',
    'Please allow ads on this site.'
  );
  assert.equal(ignored.outcome, 'notInjected');
});

test('runOverheadBenchmark runs 1000 iterations and reports finite positive timings', () => {
  const bench = runOverheadBenchmark(INITIAL_RULES, DEFAULT_CONFIG, 1000);
  assert.equal(bench.iterations, 1000);
  assert.ok(bench.nativeTotalMs > 0);
  assert.ok(bench.wrappedPassthroughTotalMs > 0);
  assert.ok(Number.isFinite(bench.passthroughOverheadUs));
});

test('createZipBytes packages all inZip extension files including popup and GitHub sync scripts', () => {
  const files = buildGeneratedFiles(INITIAL_RULES, DEFAULT_CONFIG).filter((f) => f.inZip);
  const filenames = files.map((f) => f.filename);
  assert.ok(filenames.includes('manifest.json'));
  assert.ok(filenames.includes('popup.html'));
  assert.ok(filenames.includes('popup.js'));
  assert.ok(filenames.includes('popup.css'));
  assert.ok(filenames.includes('background.js'));
  assert.ok(filenames.includes('inject-dynamic.js'));
  assert.ok(filenames.includes('rules.json'));
  assert.ok(filenames.includes('sync.sh'));
  assert.ok(filenames.includes('sync.ps1'));
  assert.ok(filenames.includes('.gitignore'));

  const bytes = createZipBytes(files.map((f) => ({ filename: f.filename, content: f.content })));
  const view = new DataView(bytes.buffer);
  assert.equal(view.getUint32(0, true), 0x04034b50);
  assert.equal(view.getUint32(bytes.length - 22, true), 0x06054b50);
  assert.equal(view.getUint16(bytes.length - 12, true), files.length);
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('generated popup.html and popup.js omit GitHub sync controls and keep Add domain lean', async () => {
  const { buildPopupHtml, buildPopupJs } = await import('./extensionLogic');
  const html = buildPopupHtml(DEFAULT_CONFIG);
  const js = buildPopupJs(INITIAL_RULES, DEFAULT_CONFIG);

  assert.doesNotMatch(html, /sync-url|sync-github|Sync from GitHub/i);
  assert.doesNotMatch(js, /fetch\(|raw\.githubusercontent|sync-url|sync-github/i);
  assert.match(html, /id="toggle-domain"/);
  assert.match(js, /registerContentScripts/);
  assert.doesNotThrow(() => new Function(js));
});

test('HAR regression: spoofs /abd/abd.js probe, strips Ad-Shield inline script handlers, and drops body-wipe intervals', async () => {
  const src = buildInjectScript(INITIAL_RULES, DEFAULT_CONFIG);
  let nativeXhrCalls = 0;
  let nativeFetchCalls = 0;
  let nativeSetAttrCalls: Array<[string, string]> = [];
  const scheduled: Array<string> = [];

  function MockXHR(this: Record<string, unknown>) {
    this.readyState = 0;
    this.status = 0;
  }
  MockXHR.prototype.open = function open() {};
  MockXHR.prototype.send = function send() {
    nativeXhrCalls += 1;
  };

  function MockElement(this: Record<string, unknown>) {
    this.tagName = 'SCRIPT';
  }
  MockElement.prototype.setAttribute = function setAttribute(name: string, value: string) {
    nativeSetAttrCalls.push([name, value]);
  };
  MockElement.prototype.dispatchEvent = function dispatchEvent() {
    return true;
  };

  function MockHTMLScriptElement(this: Record<string, unknown>) {
    this.tagName = 'SCRIPT';
  }
  MockHTMLScriptElement.prototype = Object.create(MockElement.prototype);
  Object.defineProperty(MockHTMLScriptElement.prototype, 'src', {
    get() { return ''; },
    set() {},
    configurable: true,
  });

  const win: Record<string, unknown> = {
    location: { hostname: 'natashaskitchen.com', href: 'https://natashaskitchen.com/instant-pot-whole-chicken/' },
    confirm: () => true,
    XMLHttpRequest: MockXHR,
    Element: MockElement,
    HTMLScriptElement: MockHTMLScriptElement,
    fetch: () => {
      nativeFetchCalls += 1;
      return Promise.reject(new Error('ERR_CONNECTION_REFUSED'));
    },
    setTimeout: (fn: unknown) => {
      scheduled.push(String(fn));
      return scheduled.length;
    },
    setInterval: (fn: unknown) => {
      scheduled.push(String(fn));
      return scheduled.length;
    },
  };
  new Function('window', 'console', src)(win, { info: () => {} });

  // 1. /abd/abd.js probe on rapt-c-1.net returns synthetic empty 200 OK via XHR and fetch
  const abdXhr = new (MockXHR as unknown as new () => Record<string, unknown>)();
  let abdLoaded = false;
  abdXhr.onload = () => {
    abdLoaded = true;
  };
  (abdXhr.open as (m: string, u: string) => void)('GET', 'https://ads.rapt-c-1.net/abd/abd.js');
  (abdXhr.send as () => void)();
  await Promise.resolve();
  assert.equal(abdXhr.status, 200);
  assert.equal(abdXhr.responseText, '');
  assert.equal(abdLoaded, true);
  assert.equal(nativeXhrCalls, 0);

  const abdFetch = await (win.fetch as (u: unknown) => Promise<Response>)('https://ads.rapt-c-0.net/abd/abd.js');
  assert.equal(abdFetch.status, 200);
  assert.equal(nativeFetchCalls, 0);

  // 1b. Slickstream boot-loader Request fetch resolves cleanly to avoid uncaught chrome://extensions error
  const slickReq = new Request('https://c.slickstream.com/app/3.1.27/boot-loader.js');
  const slickFetch = await (win.fetch as (u: unknown) => Promise<Response>)(slickReq);
  assert.equal(slickFetch.status, 200);
  const slickBlob = await slickFetch.blob();
  assert.equal(slickBlob.size, 0);
  assert.equal(nativeFetchCalls, 0);

  // 2. html-load.com / peacefulparrot.com script inline onload/onerror attributes are dropped
  const adScript = new (MockHTMLScriptElement as unknown as new () => { setAttribute: (name: string, value: string) => void })();
  adScript.setAttribute('src', 'https://html-load.com/bundle.js');
  adScript.setAttribute('onload', '(async()=>{const e=r.body;e&&(e.remove(),e.innerHTML="");})()');
  adScript.setAttribute('onerror', 'fetch("https://step.peacefulparrot.com/api.js")');
  adScript.setAttribute('charset', 'UTF-8');
  assert.deepEqual(nativeSetAttrCalls, [['charset', 'UTF-8']]);

  // 3. Legitimate script onload still passes through untouched
  nativeSetAttrCalls = [];
  const legitScript = new (MockHTMLScriptElement as unknown as new () => { setAttribute: (name: string, value: string) => void })();
  legitScript.setAttribute('src', 'https://natashaskitchen.com/app.js');
  legitScript.setAttribute('onload', 'window.__nkReady = true');
  assert.equal(nativeSetAttrCalls.length, 2);

  // 4. Body-removal setInterval from addLightScripts() is dropped; normal interval runs
  const setIntervalFn = win.setInterval as (fn: unknown, ms: number) => number;
  assert.equal(
    setIntervalFn('(()=>{const e=r.body;e&&(e.remove(),e.innerHTML=\'\')})', 100),
    0
  );
  assert.ok(setIntervalFn('window.uiTick()', 1000) > 0);
});

test('Fox News / Admiral regression: inject-dynamic.js intercepts known and rotating third-party Admiral loaders without blocking first-party scripts', async () => {
  const dynSrc = buildInjectDynamicScript(DEFAULT_CONFIG);
  const nativeSrcCalls: string[] = [];
  const nativeSetAttrCalls: Array<[string, string]> = [];
  let nativeFetchCalls = 0;

  function MockElement(this: Record<string, unknown>) {
    this.tagName = 'SCRIPT';
    this.onerror = null;
    this.onload = null;
  }
  MockElement.prototype.setAttribute = function setAttribute(name: string, value: string) {
    nativeSetAttrCalls.push([name, value]);
  };
  MockElement.prototype.dispatchEvent = function dispatchEvent(this: Record<string, unknown>, evt: { type: string }) {
    if (evt.type === 'load' && typeof this.onload === 'function') {
      (this.onload as (e: unknown) => void)(evt);
    }
    return true;
  };

  function MockHTMLScriptElement(this: Record<string, unknown>) {
    this.tagName = 'SCRIPT';
    this.onerror = null;
    this.onload = null;
    this._src = '';
  }
  MockHTMLScriptElement.prototype = Object.create(MockElement.prototype);
  Object.defineProperty(MockHTMLScriptElement.prototype, 'src', {
    get() { return (this as Record<string, unknown>)._src; },
    set(value: string) {
      nativeSrcCalls.push(value);
      (this as Record<string, unknown>)._src = value;
    },
    configurable: true,
  });

  const win: Record<string, unknown> = {
    location: {
      hostname: 'www.foxnews.com',
      href: 'https://www.foxnews.com/media/sample-article',
    },
    confirm: () => true,
    Element: MockElement,
    HTMLScriptElement: MockHTMLScriptElement,
    fetch: () => {
      nativeFetchCalls += 1;
      return Promise.reject(new Error('ERR_CONNECTION_REFUSED'));
    },
    setTimeout: () => 1,
    setInterval: () => 2,
  };

  new Function('window', 'console', dynSrc)(win, { info: () => {} });

  const makeScript = () =>
    new (MockHTMLScriptElement as unknown as new () => {
      src: string;
      onerror: (() => void) | null;
      onload: (() => void) | null;
      setAttribute: (name: string, value: string) => void;
    })();

  // 1. Known Admiral domain from Fox News log via script.src
  let loadedKnown = false;
  const known = makeScript();
  known.onerror = () => { throw new Error('onerror should have been cleared'); };
  known.onload = () => { loadedKnown = true; };
  known.src = 'https://flagsflyforever.com/static/js/l7ec1bnu8/pvh.js';
  assert.equal(known.onerror, null);
  await Promise.resolve();
  assert.equal(loadedKnown, true);

  // 2. Backup domain via setAttribute('src', ...)
  let loadedBackup = false;
  const backup = makeScript();
  backup.onerror = () => { throw new Error('onerror should have been cleared'); };
  backup.onload = () => { loadedBackup = true; };
  backup.setAttribute('src', 'https://succeedscene.com/static/js/rd6yj9h4o/bk1.js');
  assert.equal(backup.onerror, null);
  await Promise.resolve();
  assert.equal(loadedBackup, true);

  // 3. Brand-new unknown rotating third-party Admiral domain (broad heuristic)
  let loadedRotating = false;
  const rotating = makeScript();
  rotating.onerror = () => { throw new Error('onerror should have been cleared'); };
  rotating.onload = () => { loadedRotating = true; };
  rotating.src = 'https://randomnewdomain.example/static/js/ab12cd34e/xyz.js?r=1';
  assert.equal(rotating.onerror, null);
  await Promise.resolve();
  assert.equal(loadedRotating, true);

  assert.equal(nativeSrcCalls.length, 0);
  assert.equal(nativeSetAttrCalls.length, 0);

  // 4. Admiral pubimgs.net badge fetch resolves with synthetic 200 OK
  const badgeRes = await (win.fetch as (u: string) => Promise<Response>)(
    'https://pubimgs.net/412d3636313641453432344437443339383630304634333636392d31_logo.svg'
  );
  assert.equal(badgeRes.status, 200);
  assert.equal(nativeFetchCalls, 0);

  // 5. Same-site, subdomain, and non-Admiral third-party scripts pass through untouched
  const firstParty = makeScript();
  firstParty.src = 'https://www.foxnews.com/static/js/l7ec1bnu8/pvh.js';
  const sameSiteCdn = makeScript();
  sameSiteCdn.src = 'https://static.foxnews.com/static/js/rd6yj9h4o/bk1.js';
  const thirdPartyNormal = makeScript();
  thirdPartyNormal.setAttribute('src', 'https://cdn.example.net/static/js/analytics/gtm.js');

  assert.deepEqual(nativeSrcCalls, [
    'https://www.foxnews.com/static/js/l7ec1bnu8/pvh.js',
    'https://static.foxnews.com/static/js/rd6yj9h4o/bk1.js',
  ]);
  assert.deepEqual(nativeSetAttrCalls, [
    ['src', 'https://cdn.example.net/static/js/analytics/gtm.js'],
  ]);
});

test('toolbar icon concepts generate valid sage/amber SVGs and wire cleanly into manifest.json', async () => {
  const { ICON_CONCEPTS, getIconSvg } = await import('./iconConcepts');
  assert.equal(ICON_CONCEPTS.length, 4);
  for (const concept of ICON_CONCEPTS) {
    const svg = getIconSvg(concept.id, 128);
    assert.match(svg, /<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(svg, /#86c7a3/i);
    assert.match(svg, /#f0b949/i);
    assert.match(svg, /<\/svg>/);
  }

  const manifestWithIcons = JSON.parse(
    buildManifestJson(INITIAL_RULES, DEFAULT_CONFIG, { includeIcons: true })
  );
  assert.equal(manifestWithIcons.icons['16'], 'icons/icon16.png');
  assert.equal(manifestWithIcons.icons['128'], 'icons/icon128.png');
  assert.equal(manifestWithIcons.action.default_icon['32'], 'icons/icon32.png');

  const manifestDefault = JSON.parse(buildManifestJson(INITIAL_RULES, DEFAULT_CONFIG));
  assert.equal(manifestDefault.icons, undefined);
  assert.equal(manifestDefault.action.default_icon, undefined);

  const binZip = createZipBytes([
    { filename: 'manifest.json', content: JSON.stringify(manifestWithIcons) },
    { filename: 'icons/icon16.png', content: new Uint8Array([137, 80, 78, 71]) },
  ]);
  assert.ok(binZip.length > 50);
});

test('Fox News / Admiral v1.2.4 regression: spoofs aadetect/3lift/APS probes, intercepts extensionless xjz loader, stubs window.admiral, and removes closed Shadow DOM modal + fallback banner', async () => {
  const dynSrc = buildInjectDynamicScript(DEFAULT_CONFIG);
  const nativeScriptSrcCalls: string[] = [];
  const nativeImgSrcCalls: string[] = [];
  const nativeSetAttrCalls: Array<[string, string, string]> = [];
  let nativeFetchCalls = 0;
  const scheduled: string[] = [];

  class MockElement {
    tagName: string;
    nodeType = 1;
    isConnected = true;
    removed = false;
    textContent = '';
    innerHTML = '';
    parentElement: MockElement | null = null;
    style: Record<string, string> & {
      removeProperty: (prop: string) => void;
    };
    onerror: (() => void) | null = null;
    onload: (() => void) | null = null;
    _src = '';
    _shadow: MockShadowRoot | null = null;

    constructor(tagName = 'DIV') {
      this.tagName = tagName;
      const st: Record<string, unknown> = {
        position: '',
        zIndex: '0',
        overflow: '',
        removeProperty(prop: string) {
          delete st[prop];
        },
      };
      this.style = st as MockElement['style'];
    }
    setAttribute(name: string, value: string) {
      nativeSetAttrCalls.push([this.tagName, name, value]);
    }
    dispatchEvent(evt: { type: string }) {
      if (evt.type === 'load' && typeof this.onload === 'function') {
        this.onload();
      }
      return true;
    }
    attachShadow() {
      const root = new MockShadowRoot(this);
      this._shadow = root;
      return root;
    }
    remove() {
      this.removed = true;
      this.isConnected = false;
    }
  }

  class MockShadowRoot {
    host: MockElement;
    textContent = '';
    innerHTML = '';
    constructor(host: MockElement) {
      this.host = host;
    }
  }

  class MockHTMLScriptElement extends MockElement {
    declare src: string;
    constructor() {
      super('SCRIPT');
    }
  }
  Object.defineProperty(MockHTMLScriptElement.prototype, 'src', {
    get() { return (this as MockElement)._src; },
    set(value: string) {
      nativeScriptSrcCalls.push(value);
      (this as MockElement)._src = value;
    },
    configurable: true,
  });

  class MockHTMLImageElement extends MockElement {
    declare src: string;
    constructor() {
      super('IMG');
    }
  }
  Object.defineProperty(MockHTMLImageElement.prototype, 'src', {
    get() { return (this as MockElement)._src; },
    set(value: string) {
      nativeImgSrcCalls.push(value);
      (this as MockElement)._src = value;
    },
    configurable: true,
  });

  const docObservers: Array<(mutations: Array<{ addedNodes?: MockElement[]; target?: unknown }>) => void> = [];
  class MockMutationObserver {
    cb: (mutations: Array<{ addedNodes?: MockElement[]; target?: unknown }>) => void;
    constructor(cb: (mutations: Array<{ addedNodes?: MockElement[]; target?: unknown }>) => void) {
      this.cb = cb;
      docObservers.push(cb);
    }
    observe() {}
    disconnect() {}
  }

  const body = new MockElement('BODY');
  body.style.overflow = 'hidden';
  const htmlEl = new MockElement('HTML');
  htmlEl.style.overflow = 'hidden';

  const win: Record<string, unknown> = {
    location: {
      hostname: 'www.foxnews.com',
      href: 'https://www.foxnews.com/',
    },
    confirm: () => true,
    Element: MockElement,
    HTMLScriptElement: MockHTMLScriptElement,
    HTMLImageElement: MockHTMLImageElement,
    MutationObserver: MockMutationObserver,
    document: {
      documentElement: htmlEl,
      body,
    },
    getComputedStyle: (el: MockElement) => el.style,
    fetch: () => {
      nativeFetchCalls += 1;
      return Promise.reject(new Error('ERR_CONNECTION_REFUSED'));
    },
    setTimeout: (fn: unknown) => {
      scheduled.push(String(fn));
      return scheduled.length;
    },
    setInterval: (fn: unknown) => {
      scheduled.push(String(fn));
      return scheduled.length;
    },
  };

  new Function('window', 'console', dynSrc)(win, { info: () => {} });

  // 1. IMG src & setAttribute('src') spoof merequartz/aadetect, rotating /aadetect/, and img.3lift.com/blank to 1x1 GIF
  const img1 = new MockHTMLImageElement();
  img1.onerror = () => { throw new Error('img1 onerror should be cleared'); };
  img1.src = 'https://merequartz.com/aadetect/px.gif?ch=2&rn=68232&adslot=ad_300x250_545871';
  assert.equal(img1.onerror, null);
  assert.match(img1._src, /^data:image\/gif;base64,/);

  const img2 = new MockHTMLImageElement();
  img2.onerror = () => { throw new Error('img2 onerror should be cleared'); };
  img2.setAttribute('src', 'https://any-rotated.example/aadetect/px.gif?ch=1');
  assert.equal(img2.onerror, null);
  assert.equal(nativeSetAttrCalls.length, 1);
  assert.equal(nativeSetAttrCalls[0][0], 'IMG');
  assert.equal(nativeSetAttrCalls[0][1], 'src');
  assert.match(nativeSetAttrCalls[0][2], /^data:image\/gif;base64,/);

  const img3 = new MockHTMLImageElement();
  img3.onerror = () => { throw new Error('img3 onerror should be cleared'); };
  img3.src = 'https://img.3lift.com/blank?width=1&height=1&gemzsw';
  assert.equal(img3.onerror, null);
  assert.match(img3._src, /^data:image\/gif;base64,/);

  // Normal article image passes through untouched
  const legitImg = new MockHTMLImageElement();
  legitImg.src = 'https://a57.foxnews.com/photo.jpg';
  assert.equal(legitImg._src, 'https://a57.foxnews.com/photo.jpg');
  assert.ok(nativeImgSrcCalls.includes('https://a57.foxnews.com/photo.jpg'));

  // 2. fetch() spoofs Amazon APS /e/dtb/bid/ and any /aadetect/ URL with HTTP 200 OK
  const fetchFn = win.fetch as (u: string) => Promise<Response>;
  const apsRes = await fetchFn('https://aax.amazon-adsystem.com/e/dtb/bid/57667.3/0/prebid?adunitid=123');
  assert.equal(apsRes.status, 200);
  const aaRes = await fetchFn('https://other-rotated.example/aadetect/check');
  assert.equal(aaRes.status, 200);
  assert.equal(nativeFetchCalls, 0);

  // 3. Extensionless cross-origin Admiral loader is intercepted; same-site passes through
  let extLoaded = false;
  const extLoader = new MockHTMLScriptElement();
  extLoader.onerror = () => { throw new Error('extLoader onerror should be cleared'); };
  extLoader.onload = () => { extLoaded = true; };
  extLoader.src = 'https://rotated.example/static/js/ab12cd34e/xjz';
  assert.equal(extLoader.onerror, null);
  await Promise.resolve();
  assert.equal(extLoaded, true);
  assert.equal(nativeScriptSrcCalls.length, 0);

  const sameSite = new MockHTMLScriptElement();
  sameSite.src = 'https://www.foxnews.com/static/js/ab12cd34e/xjz';
  assert.deepEqual(nativeScriptSrcCalls, ['https://www.foxnews.com/static/js/ab12cd34e/xjz']);

  // 4. window.admiral is a non-overwritable no-op stub with .q array and .loaded = true
  const admiralBefore = win.admiral as { q: unknown[]; loaded: boolean };
  assert.equal(typeof admiralBefore, 'function');
  assert.ok(Array.isArray(admiralBefore.q));
  assert.equal(admiralBefore.loaded, true);
  win.admiral = () => 'hijacked';
  assert.equal(win.admiral, admiralBefore);

  // 5. Watchdog timers drop Admiral tokens
  const setTimeoutFn = win.setTimeout as (fn: unknown, ms: number) => number;
  assert.equal(setTimeoutFn('() => fetch("/aadetect/px.gif")', 50), 0);
  assert.equal(setTimeoutFn('() => window.__AP__()', 50), 0);
  assert.equal(setTimeoutFn('() => measure.detected()', 50), 0);
  assert.equal(setTimeoutFn('() => getadmiral()', 50), 0);
  assert.ok(setTimeoutFn('() => renderNav()', 50) > 0);

  // 6. Closed Shadow DOM Admiral modal and light-DOM fallback banner are removed & scroll unlocked
  const modalHost = new MockElement('DIV');
  modalHost.style.position = 'fixed';
  modalHost.style.zIndex = '2147483647';
  const shadow = modalHost.attachShadow();
  shadow.textContent = "Welcome to Fox News! It looks like you're using an ad blocker. Allow Ads on Fox News POWERED BY Admiral";
  await Promise.resolve();
  assert.equal(modalHost.removed, true);
  assert.equal(body.style.overflow, undefined);
  assert.equal(htmlEl.style.overflow, undefined);

  // Light-DOM fallback banner removed via docObserver
  const bar = new MockElement('DIV');
  bar.style.position = 'fixed';
  bar.textContent = 'You are seeing this message because ad or script blocking software is interfering with this page.';
  const docObserverCb = docObservers[docObservers.length - 1];
  docObserverCb([{ addedNodes: [bar] }]);
  assert.equal(bar.removed, true);

  // Normal article mentioning "using an ad blocker" is untouched
  const article = new MockElement('ARTICLE');
  article.textContent = "It looks like you're using an ad blocker in this tutorial article. Allow Ads on demo sites to test.";
  docObserverCb([{ addedNodes: [article] }]);
  assert.equal(article.removed, false);

  // Normal div mentioning phrase without overlay/Admiral/confirm signal is untouched
  const note = new MockElement('DIV');
  note.textContent = "Reader tip: if you're using an ad blocker, some videos may load slowly.";
  docObserverCb([{ addedNodes: [note] }]);
  assert.equal(note.removed, false);
});

test('Fox News / Admiral v1.2.5 regression: exposes hidden Symbol version tag, resolves nested closed Shadow DOM mutations, matches Continue without supporting, and scans banners inside large wrappers', async () => {
  const dynSrc = buildInjectDynamicScript(DEFAULT_CONFIG);
  const staticSrc = buildInjectScript(INITIAL_RULES, DEFAULT_CONFIG);

  const observers: Array<(mutations: Array<{ addedNodes?: unknown[]; target?: unknown }>) => void> = [];
  class MockMutationObserver {
    cb: (mutations: Array<{ addedNodes?: unknown[]; target?: unknown }>) => void;
    constructor(cb: (mutations: Array<{ addedNodes?: unknown[]; target?: unknown }>) => void) {
      this.cb = cb;
      observers.push(cb);
    }
    observe() {}
    disconnect() {}
  }

  class MockShadowRoot {
    host: MockElement;
    textContent = '';
    innerHTML = '';
    constructor(host: MockElement) {
      this.host = host;
    }
  }

  class MockElement {
    tagName: string;
    nodeType = 1;
    isConnected = true;
    removed = false;
    textContent = '';
    innerHTML = '';
    parentElement: MockElement | null = null;
    parentNode: unknown = null;
    style: Record<string, string> & { removeProperty: (prop: string) => void };
    _descendants: MockElement[] = [];

    constructor(tagName = 'DIV') {
      this.tagName = tagName;
      const st: Record<string, unknown> = {
        position: '',
        zIndex: '0',
        overflow: '',
        removeProperty(prop: string) {
          delete st[prop];
        },
      };
      this.style = st as MockElement['style'];
    }
    attachShadow() {
      return new MockShadowRoot(this);
    }
    querySelectorAll() {
      return this._descendants;
    }
    remove() {
      this.removed = true;
      this.isConnected = false;
    }
  }

  const body = new MockElement('BODY');
  body.style.overflow = 'hidden';
  const htmlEl = new MockElement('HTML');
  htmlEl.style.overflow = 'hidden';

  const dynWin: Record<PropertyKey, unknown> = {
    location: { hostname: 'www.foxnews.com', href: 'https://www.foxnews.com/' },
    confirm: () => true,
    Element: MockElement,
    MutationObserver: MockMutationObserver,
    document: { documentElement: htmlEl, body },
    getComputedStyle: (el: MockElement) => el.style,
    setTimeout: () => 1,
    setInterval: () => 2,
  };
  new Function('window', 'console', dynSrc)(dynWin, { info: () => {} });

  // 1. Version Symbol exposed on both dynamic and static scripts
  assert.equal(dynWin[Symbol.for('__guardlet_mv3_v1__')], true);
  assert.equal(dynWin[Symbol.for('__guardlet_mv3_v1_ver__')], '1.2.9');

  const staticWin: Record<PropertyKey, unknown> = {
    location: { hostname: 'natashaskitchen.com', href: 'https://natashaskitchen.com/' },
    confirm: () => true,
    setTimeout: () => 1,
    setInterval: () => 2,
  };
  new Function('window', 'console', staticSrc)(staticWin, { info: () => {} });
  assert.equal(staticWin[Symbol.for('__guardlet_mv3_v1_ver__')], '1.2.9');

  // 2. Nested mutation inside closed Shadow DOM (target has no .host, resolved via getRootNode())
  const shadowHost = new MockElement('DIV');
  shadowHost.style.position = 'fixed';
  shadowHost.style.zIndex = '2147483647';
  const shadowRoot = shadowHost.attachShadow();
  await Promise.resolve();
  assert.equal(shadowHost.removed, false);

  // Simulate late population matching "Continue without supporting" and mutating an inner node
  shadowRoot.textContent = "Welcome to Fox News! It looks like you're using an ad blocker. Continue without supporting";
  const innerEl = {
    nodeType: 1,
    parentNode: shadowRoot,
    getRootNode: () => shadowRoot,
  };
  const shadowObserverCb = observers[0];
  shadowObserverCb([{ target: innerEl }]);
  assert.equal(shadowHost.removed, true);
  assert.equal(body.style.overflow, undefined);
  assert.equal(htmlEl.style.overflow, undefined);

  // 3. Fallback banner nested inside a >4000-char wrapper is removed without removing wrapper or article
  const wrapper = new MockElement('DIV');
  wrapper.textContent = 'x'.repeat(5000);
  const nestedBanner = new MockElement('DIV');
  nestedBanner.style.position = 'fixed';
  nestedBanner.textContent = 'You are seeing this message because ad or script blocking software is interfering with this page.';
  const nestedArticle = new MockElement('ARTICLE');
  nestedArticle.textContent = 'Full story mentioning ad or script blocking software is interfering with this page.';
  wrapper._descendants = [nestedBanner, nestedArticle];

  const docObserverCb = observers[1];
  docObserverCb([{ addedNodes: [wrapper] }]);
  assert.equal(wrapper.removed, false);
  assert.equal(nestedArticle.removed, false);
  assert.equal(nestedBanner.removed, true);
});

test('Fox News v1.2.6 regression: popup.js detects cleared registrations after reload, auto-repairs permitted hosts, and intercepts third-party /bundles/ Admiral proxies', async () => {
  const { buildPopupJs } = await import('./extensionLogic');

  // 1. Third-party Admiral /bundles/ proxy script intercepted; vendor and same-site pass through
  const dynSrc = buildInjectDynamicScript(DEFAULT_CONFIG);
  const nativeScriptSrcCalls: string[] = [];
  class MockElement {
    tagName = 'SCRIPT';
    onerror: (() => void) | null = null;
    onload: (() => void) | null = null;
    _src = '';
    setAttribute() {}
    dispatchEvent(evt: { type: string }) {
      if (evt.type === 'load' && typeof this.onload === 'function') this.onload();
      return true;
    }
  }
  class MockHTMLScriptElement extends MockElement {
    declare src: string;
  }
  Object.defineProperty(MockHTMLScriptElement.prototype, 'src', {
    get() { return (this as MockElement)._src; },
    set(v: string) { nativeScriptSrcCalls.push(v); (this as MockElement)._src = v; },
    configurable: true,
  });
  const win: Record<string, unknown> = {
    location: { hostname: 'www.foxnews.com', href: 'https://www.foxnews.com/' },
    confirm: () => true,
    Element: MockElement,
    HTMLScriptElement: MockHTMLScriptElement,
    setTimeout: () => 1,
    setInterval: () => 2,
  };
  new Function('window', 'console', dynSrc)(win, { info: () => {} });

  const bundleScript = new MockHTMLScriptElement();
  let bundleLoaded = false;
  bundleScript.onerror = () => { throw new Error('onerror should be cleared'); };
  bundleScript.onload = () => { bundleLoaded = true; };
  bundleScript.src = 'https://screenandhire.com/bundles/k4tbyclu3/1qx1zmo3.js';
  assert.equal(bundleScript.onerror, null);
  await Promise.resolve();
  assert.equal(bundleLoaded, true);

  const xjzScript = new MockHTMLScriptElement();
  xjzScript.src = 'https://hostwaves.com/static/js/nehe8phy8/xjz';
  await Promise.resolve();
  assert.equal(nativeScriptSrcCalls.length, 0);

  const vendorBundle = new MockHTMLScriptElement();
  vendorBundle.src = 'https://cdn.example.net/bundles/vendor/main.js';
  const sameSiteBundle = new MockHTMLScriptElement();
  sameSiteBundle.src = 'https://www.foxnews.com/bundles/k4tbyclu3/1qx1zmo3.js';
  assert.deepEqual(nativeScriptSrcCalls, [
    'https://cdn.example.net/bundles/vendor/main.js',
    'https://www.foxnews.com/bundles/k4tbyclu3/1qx1zmo3.js',
  ]);

  // 2. popup.js auto-repairs missing script registration when origin permission is still granted
  const runPopup = async (hasPermission: boolean) => {
    const els = new Map<string, {
      textContent: string;
      className: string;
      disabled: boolean;
      hidden: boolean;
      innerHTML: string;
      children: unknown[];
      listeners: Record<string, () => Promise<void> | void>;
      appendChild: (c: unknown) => void;
      addEventListener: (e: string, cb: () => Promise<void> | void) => void;
    }>();
    const makeEl = () => {
      const el = {
        textContent: '',
        className: '',
        disabled: false,
        hidden: true,
        innerHTML: '',
        children: [] as unknown[],
        listeners: {} as Record<string, () => Promise<void> | void>,
        style: {} as Record<string, string>,
        appendChild(c: unknown) { this.children.push(c); },
        addEventListener(e: string, cb: () => Promise<void> | void) { this.listeners[e] = cb; },
      };
      return el;
    };
    for (const id of ['current-host', 'site-status', 'toggle-domain', 'reload-tab', 'dynamic-count', 'domain-list']) {
      els.set(id, makeEl());
    }
    const registered: Array<{ id: string }> = [];
    const mockChrome = {
      storage: {
        local: {
          get: async () => ({ guardlet_dynamic_hosts: ['foxnews.com'] }),
          set: async () => {},
        },
      },
      tabs: {
        query: async () => [{ id: 7, url: 'https://www.foxnews.com/' }],
        reload: async () => {},
      },
      permissions: {
        contains: async () => hasPermission,
        request: async () => true,
      },
      scripting: {
        getRegisteredContentScripts: async () => registered.slice(),
        registerContentScripts: async (scripts: Array<{ id: string }>) => { registered.push(...scripts); },
        unregisterContentScripts: async ({ ids }: { ids: string[] }) => {
          for (const id of ids) {
            const idx = registered.findIndex((s) => s.id === id);
            if (idx >= 0) registered.splice(idx, 1);
          }
        },
      },
    };
    const mockDoc = {
      getElementById: (id: string) => els.get(id),
      createElement: () => makeEl(),
    };
    const js = buildPopupJs(INITIAL_RULES, DEFAULT_CONFIG);
    new Function('document', 'chrome', 'window', js)(mockDoc, mockChrome, { close: () => {} });
    await new Promise((r) => setTimeout(r, 10));
    return { els, registered };
  };

  const repaired = await runPopup(true);
  assert.equal(repaired.registered.length, 1);
  assert.equal(repaired.registered[0].id, 'guardlet-dyn-foxnews_com');
  assert.match(repaired.els.get('site-status')!.textContent, /Restored toolbar rule/i);
  assert.equal(repaired.els.get('reload-tab')!.hidden, false);

  const inactive = await runPopup(false);
  assert.equal(inactive.registered.length, 0);
  assert.match(inactive.els.get('site-status')!.textContent, /inactive after reload/i);
  assert.equal(inactive.els.get('toggle-domain')!.textContent, 'Re-enable domain');
  await inactive.els.get('toggle-domain')!.listeners.click?.();
  assert.equal(inactive.registered.length, 1);
  assert.equal(inactive.els.get('reload-tab')!.hidden, false);
});

test('Fox News article v1.2.7 regression: sweep removes late-styled nested dipfYA modal and empty shell, text-node mutation triggers check, and background.js restores scripts + badges uncovered tabs', async () => {
  const { buildBackgroundJs } = await import('./extensionLogic');

  // 1. Late-styled nested modal (div.dipfYA inside static wrapper div) removed by sweep
  const observers: Array<(mutations: Array<{ addedNodes?: unknown[]; target?: unknown }>) => void> = [];
  const timers: Array<{ fn: () => void; ms: number }> = [];
  class MockMutationObserver {
    cb: (mutations: Array<{ addedNodes?: unknown[]; target?: unknown }>) => void;
    constructor(cb: (mutations: Array<{ addedNodes?: unknown[]; target?: unknown }>) => void) {
      this.cb = cb;
      observers.push(cb);
    }
    observe() {}
    disconnect() {}
  }

  class MockElement {
    tagName: string;
    nodeType = 1;
    isConnected = true;
    removed = false;
    textContent = '';
    innerHTML = '';
    parentElement: MockElement | null = null;
    children: MockElement[] = [];
    style: Record<string, string> & { removeProperty: (prop: string) => void };
    _descendants: MockElement[] = [];
    constructor(tagName = 'DIV') {
      this.tagName = tagName;
      const st: Record<string, unknown> = {
        position: '',
        zIndex: '0',
        overflow: '',
        removeProperty(prop: string) { delete st[prop]; },
      };
      this.style = st as MockElement['style'];
    }
    querySelectorAll() {
      return this._descendants;
    }
    querySelector() {
      return null;
    }
    remove() {
      this.removed = true;
      this.isConnected = false;
      for (const child of this.children) {
        child.removed = true;
        child.isConnected = false;
      }
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
        if (this.parentElement.children.length === 0) this.parentElement.textContent = '';
      }
    }
  }

  const body = new MockElement('BODY');
  body.style.overflow = 'hidden';
  const htmlEl = new MockElement('HTML');
  htmlEl.style.overflow = 'hidden';

  const outerWrapper = new MockElement('DIV');
  const modal = new MockElement('DIV');
  modal.parentElement = outerWrapper;
  outerWrapper.children = [modal];
  outerWrapper._descendants = [modal];

  const outerNoBadge = new MockElement('DIV');
  const modalNoBadge = new MockElement('DIV');
  modalNoBadge.parentElement = outerNoBadge;
  outerNoBadge.children = [modalNoBadge];
  outerNoBadge._descendants = [modalNoBadge];

  const article = new MockElement('ARTICLE');
  article.textContent = "Welcome to Fox News! It looks like you're using an ad blocker. Allow Ads on Fox News";

  const doc = {
    documentElement: htmlEl,
    body,
    querySelectorAll: () => [outerWrapper, outerNoBadge, article],
  };

  const win: Record<string, unknown> = {
    location: { hostname: 'www.foxnews.com', href: 'https://www.foxnews.com/world/sample' },
    confirm: () => true,
    Element: MockElement,
    MutationObserver: MockMutationObserver,
    document: doc,
    getComputedStyle: (el: MockElement) => el.style,
    setTimeout: (fn: () => void, ms: number) => {
      timers.push({ fn, ms });
      return timers.length;
    },
    setInterval: () => 1,
  };
  new Function('window', 'console', buildInjectDynamicScript(DEFAULT_CONFIG))(win, { info: () => {} });

  // Initially unstyled wrappers + empty modals survive
  assert.equal(outerWrapper.removed, false);
  assert.equal(modal.removed, false);
  assert.equal(outerNoBadge.removed, false);
  assert.equal(modalNoBadge.removed, false);

  // Case A: Admiral applies CSS (.dipfYA -> fixed, z-index: 2147483647) with pubimgs.net HTML on wrapper
  modal.style.position = 'fixed';
  modal.style.zIndex = '2147483647';
  modal.textContent = "Welcome to Fox News!It looks like you're using an ad blocker. Our journalism is supported through advertising. Allow Ads on Fox News";
  outerWrapper.textContent = modal.textContent;
  outerWrapper.innerHTML = `<img src="https://pubimgs.net/badge_logo.svg" />`;

  // Case B: Nested fixed modal without pubimgs.net or Admiral text inside a static wrapper div
  modalNoBadge.style.position = 'fixed';
  modalNoBadge.style.zIndex = '2147483647';
  modalNoBadge.textContent = "Welcome to Fox News!It looks like you're using an ad blocker. Our journalism is supported through advertising. Allow Ads on Fox News";
  outerNoBadge.textContent = modalNoBadge.textContent;

  // Run the scheduled 400ms sweep
  const sweep400 = timers.find((t) => t.ms === 400);
  assert.ok(sweep400);
  sweep400.fn();

  assert.equal(modal.removed, true);
  assert.equal(outerWrapper.removed, true);
  assert.equal(modalNoBadge.removed, true);
  assert.equal(outerNoBadge.removed, true);
  assert.equal(article.removed, false);
  assert.equal(body.style.overflow, undefined);
  assert.equal(htmlEl.style.overflow, undefined);

  // Text node added directly into a fixed wall triggers parent inspection
  const lateWall = new MockElement('DIV');
  lateWall.style.position = 'fixed';
  lateWall.style.zIndex = '99999';
  lateWall.textContent = "It looks like you're using an ad blocker. Continue without supporting";
  const docObserverCb = observers[1];
  docObserverCb([{ addedNodes: [{ nodeType: 3, parentElement: lateWall }] }]);
  assert.equal(lateWall.removed, true);

  // 2. Event-only background.js auto-restores permitted hosts and badges uncovered tabs
  const registered: Array<{ id: string }> = [];
  const badges = new Map<number, { text: string; color: string; title: string }>();
  const sessionStore: Record<string, unknown> = {};
  const listeners: Record<string, Array<(...args: unknown[]) => unknown>> = {};
  const addListener = (name: string) => (cb: (...args: unknown[]) => unknown) => {
    listeners[name] = listeners[name] || [];
    listeners[name].push(cb);
  };
  const mockChrome = {
    runtime: {
      onInstalled: { addListener: addListener('onInstalled') },
      onStartup: { addListener: addListener('onStartup') },
    },
    storage: {
      local: { get: async () => ({ guardlet_dynamic_hosts: ['foxnews.com'] }) },
      session: {
        get: async (keys: string[]) => Object.fromEntries(keys.map((k) => [k, sessionStore[k]])),
        set: async (obj: Record<string, unknown>) => { Object.assign(sessionStore, obj); },
      },
      onChanged: { addListener: addListener('storageChanged') },
    },
    permissions: { contains: async () => true },
    scripting: {
      getRegisteredContentScripts: async () => registered.slice(),
      registerContentScripts: async (scripts: Array<{ id: string }>) => { registered.push(...scripts); },
    },
    tabs: {
      get: async () => ({ url: 'https://www.example-news.com/' }),
      onUpdated: { addListener: addListener('tabUpdated') },
      onRemoved: { addListener: addListener('tabRemoved') },
    },
    action: {
      setBadgeText: async ({ tabId, text }: { tabId: number; text: string }) => {
        const cur = badges.get(tabId) || { text: '', color: '', title: '' };
        badges.set(tabId, { ...cur, text });
      },
      setBadgeBackgroundColor: async ({ tabId, color }: { tabId: number; color: string }) => {
        const cur = badges.get(tabId) || { text: '', color: '', title: '' };
        badges.set(tabId, { ...cur, color });
      },
      setTitle: async ({ tabId, title }: { tabId: number; title: string }) => {
        const cur = badges.get(tabId) || { text: '', color: '', title: '' };
        badges.set(tabId, { ...cur, title });
      },
    },
    webRequest: {
      onBeforeRequest: { addListener: addListener('onBeforeRequest') },
      onErrorOccurred: { addListener: addListener('onErrorOccurred') },
    },
  };

  const bgSrc = buildBackgroundJs(INITIAL_RULES, DEFAULT_CONFIG);
  assert.doesNotThrow(() => new Function('chrome', bgSrc)(mockChrome));
  await new Promise((r) => setTimeout(r, 15));

  // Auto-restored foxnews.com immediately on startup
  assert.equal(registered.length, 1);
  assert.equal(registered[0].id, 'guardlet-dyn-foxnews_com');

  const onBefore = listeners.onBeforeRequest[0];
  // Covered host (foxnews.com) is ignored
  onBefore({ tabId: 10, url: 'https://merequartz.com/aadetect/px.gif', documentUrl: 'https://www.foxnews.com/' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(badges.get(10), undefined);

  // Uncovered host triggers amber AD badge first, then escalates to ! on anti-adblock probe
  onBefore({ tabId: 20, url: 'https://ads.jetpackdigital.com/tracking_pixel.gif', documentUrl: 'https://www.example-news.com/' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(badges.get(20)?.text, 'AD');
  assert.equal(badges.get(20)?.color, '#f0b949');

  onBefore({ tabId: 20, url: 'https://merequartz.com/aadetect/px.gif', documentUrl: 'https://www.example-news.com/' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(badges.get(20)?.text, '!');
  assert.match(badges.get(20)?.title || '', /anti-adblock/i);

  // Navigating clears the badge
  listeners.tabUpdated[0](20, { status: 'loading' });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(badges.get(20)?.text, '');
});

test('Yahoo News v1.2.8 regression: neutralizes report.error-report.com modal iframes, removes empty overlay shells on childList and src attribute mutations, unlocks scroll/pointer-events, and preserves fetch spoof across window.fetch reassignment', async () => {
  const dynSrc = buildInjectDynamicScript(DEFAULT_CONFIG);
  const REPORT_MODAL_URL =
    'https://report.error-report.com/modal?eventId=&error=RmFpbGVkIHRvIGZldGNoIHNjcmlwdDogRXJyb3I6IEVycm9yOiBzY3JpcHQgbWFsZm9ybWVkLiBzb3VyY2UgbGVuZ3RoOiAwLCBYLUxlbmd0aDogbnVsbA==&domain=s.yimg.com&url=aHR0cHM6Ly93d3cueWFob28uY29tL25ld3Mv';

  const nativeIframeSrcCalls: string[] = [];
  const nativeSetAttrCalls: Array<[string, string, string]> = [];
  const observers: Array<(mutations: Array<{ type?: string; addedNodes?: unknown[]; target?: unknown }>) => void> = [];

  class MockMutationObserver {
    cb: (mutations: Array<{ type?: string; addedNodes?: unknown[]; target?: unknown }>) => void;
    observeOpts: Record<string, unknown> | null = null;
    constructor(cb: (mutations: Array<{ type?: string; addedNodes?: unknown[]; target?: unknown }>) => void) {
      this.cb = cb;
      observers.push(cb);
    }
    observe(_target: unknown, opts: Record<string, unknown>) {
      this.observeOpts = opts;
    }
    disconnect() {}
  }

  class MockElement {
    tagName: string;
    nodeType = 1;
    isConnected = true;
    removed = false;
    textContent = '';
    innerHTML = '';
    parentElement: MockElement | null = null;
    children: MockElement[] = [];
    attrs = new Map<string, string>();
    onerror: (() => void) | null = null;
    _src = '';
    _descendants: MockElement[] = [];
    style: Record<string, string> & { removeProperty: (prop: string) => void };

    constructor(tagName = 'DIV') {
      this.tagName = tagName;
      const st: Record<string, unknown> = {
        position: '',
        zIndex: '0',
        overflow: '',
        pointerEvents: '',
        removeProperty(prop: string) {
          delete st[prop];
          if (prop === 'pointer-events') delete st.pointerEvents;
        },
      };
      this.style = st as MockElement['style'];
    }
    getAttribute(name: string) {
      return this.attrs.get(name) ?? (name === 'src' ? this._src : null);
    }
    setAttribute(name: string, value: string) {
      nativeSetAttrCalls.push([this.tagName, name, value]);
      this.attrs.set(name, value);
      if (name === 'src') this._src = value;
    }
    querySelectorAll() {
      return this._descendants;
    }
    querySelector() {
      return null;
    }
    remove() {
      this.removed = true;
      this.isConnected = false;
      if (this.parentElement) {
        this.parentElement.children = this.parentElement.children.filter((c) => c !== this);
      }
    }
  }

  class MockHTMLIFrameElement extends MockElement {
    declare src: string;
    constructor() {
      super('IFRAME');
    }
  }
  Object.defineProperty(MockHTMLIFrameElement.prototype, 'src', {
    get() { return (this as MockElement)._src; },
    set(value: string) {
      nativeIframeSrcCalls.push(value);
      (this as MockElement)._src = value;
      (this as MockElement).attrs.set('src', value);
    },
    configurable: true,
  });

  const body = new MockElement('BODY');
  body.style.overflow = 'hidden';
  body.style.pointerEvents = 'none';
  const htmlEl = new MockElement('HTML');
  htmlEl.style.overflow = 'hidden';

  let nativeFetchCalls = 0;
  let customWrapperCalls = 0;
  const win: Record<PropertyKey, unknown> = {
    location: { hostname: 'www.yahoo.com', href: 'https://www.yahoo.com/news/' },
    confirm: () => true,
    Element: MockElement,
    HTMLIFrameElement: MockHTMLIFrameElement,
    MutationObserver: MockMutationObserver,
    document: {
      documentElement: htmlEl,
      body,
      querySelectorAll: () => [],
    },
    getComputedStyle: (el: MockElement) => el.style,
    fetch: (url: string) => {
      nativeFetchCalls += 1;
      return Promise.resolve({ ok: true, status: 200, url });
    },
    setTimeout: () => 1,
    setInterval: () => 2,
  };

  new Function('window', 'console', dynSrc)(win, { info: () => {} });
  assert.equal(win[Symbol.for('__guardlet_mv3_v1_ver__')], '1.2.9');

  // 1. HTMLIFrameElement.prototype.src rewrites error-report modal to about:blank and removes it + empty shell
  const shellA = new MockElement('DIV');
  shellA.style.position = 'fixed';
  shellA.style.zIndex = '2147483647';
  const frameA = new MockHTMLIFrameElement();
  frameA.parentElement = shellA;
  shellA.children = [frameA];
  frameA.onerror = () => { throw new Error('iframe onerror should be cleared'); };
  frameA.src = REPORT_MODAL_URL;
  assert.equal(frameA.onerror, null);
  assert.equal(frameA._src, 'about:blank');
  assert.ok(!nativeIframeSrcCalls.includes(REPORT_MODAL_URL));
  await Promise.resolve();
  assert.equal(frameA.removed, true);
  assert.equal(shellA.removed, true);
  assert.equal(body.style.overflow, undefined);
  assert.equal(body.style.pointerEvents, undefined);
  assert.equal(htmlEl.style.overflow, undefined);

  // 2. setAttribute('src', ...) drops blocked iframe URL and normal embed iframe passes through
  const frameB = new MockHTMLIFrameElement();
  frameB.setAttribute('src', REPORT_MODAL_URL);
  assert.equal(frameB._src, 'about:blank');
  assert.ok(!nativeSetAttrCalls.some(([, n, v]) => n === 'src' && v === REPORT_MODAL_URL));

  const legitFrame = new MockHTMLIFrameElement();
  legitFrame.src = 'https://www.youtube.com/embed/abc123';
  assert.equal(legitFrame._src, 'https://www.youtube.com/embed/abc123');

  // 3. MutationObserver catches an empty wrapper div containing a blocked iframe (even with textContent === '')
  const docObserverCb = observers[1];
  const outerBackdrop = new MockElement('DIV');
  const innerBox = new MockElement('DIV');
  const injectedFrame = new MockHTMLIFrameElement();
  injectedFrame._src = REPORT_MODAL_URL;
  injectedFrame.attrs.set('src', REPORT_MODAL_URL);
  injectedFrame.parentElement = innerBox;
  innerBox.parentElement = outerBackdrop;
  innerBox.children = [injectedFrame];
  outerBackdrop.children = [innerBox];
  outerBackdrop._descendants = [injectedFrame];
  body.style.overflow = 'hidden';

  docObserverCb([{ type: 'childList', addedNodes: [outerBackdrop] }]);
  assert.equal(injectedFrame.removed, true);
  assert.equal(innerBox.removed, true);
  assert.equal(outerBackdrop.removed, true);
  assert.equal(body.style.overflow, undefined);

  // 4. MutationObserver attribute mutation catches src set via unpatched/cached native setter (like d[r] in Yahoo trace)
  const bypassedFrame = new MockHTMLIFrameElement();
  bypassedFrame._src = REPORT_MODAL_URL;
  bypassedFrame.attrs.set('src', REPORT_MODAL_URL);
  const bypassShell = new MockElement('DIV');
  bypassShell.style.position = 'fixed';
  bypassedFrame.parentElement = bypassShell;
  bypassShell.children = [bypassedFrame];
  docObserverCb([{ type: 'attributes', target: bypassedFrame }]);
  assert.equal(bypassedFrame.removed, true);
  assert.equal(bypassShell.removed, true);
  assert.equal(legitFrame.removed, false);

  // 5. Reassigning window.fetch (like Yahoo's d[i] wrapper) keeps Guardlet spoof active
  const prevFetch = win.fetch as (u: string) => Promise<Response>;
  win.fetch = function yahooWrapper(url: string) {
    customWrapperCalls += 1;
    return prevFetch(url);
  };
  const blockedAfterWrap = await (win.fetch as (u: string) => Promise<Response>)(
    'https://error-report.com/report?type=negotiate_fail'
  );
  assert.equal(blockedAfterWrap.status, 200);
  assert.equal(customWrapperCalls, 0);
  assert.equal(nativeFetchCalls, 0);

  const legitAfterWrap = await (win.fetch as (u: string) => Promise<Response>)(
    'https://www.yahoo.com/api/news'
  );
  assert.equal(legitAfterWrap.status, 200);
  assert.equal(customWrapperCalls, 1);
  assert.equal(nativeFetchCalls, 1);

  // Even a total replacement that discards origFetch stays guarded
  let replacementCalls = 0;
  win.fetch = function fullReplacement(url: string) {
    replacementCalls += 1;
    return Promise.resolve({ ok: true, status: 204, url });
  };
  const blockedAfterReplace = await (win.fetch as (u: string) => Promise<Response>)(
    'https://content-loader.com/bundle.js'
  );
  assert.equal(blockedAfterReplace.status, 200);
  assert.equal(replacementCalls, 0);

  const legitAfterReplace = await (win.fetch as (u: string) => Promise<Response>)(
    'https://www.yahoo.com/news/feed.json'
  );
  assert.equal(legitAfterReplace.status, 204);
  assert.equal(replacementCalls, 1);
});

test('Yahoo News v1.2.9 black-screen regression: spoofs rotating /script/<host>.js loaders with non-empty JS + X-Length, blocks nuclear head/body wipes, and flags /script/<host>.js in background.js', async () => {
  const { buildBackgroundJs } = await import('./extensionLogic');
  const dynSrc = buildInjectDynamicScript(DEFAULT_CONFIG);

  let nativeFetchCalls = 0;
  let nativeXhrCalls = 0;

  class MockNode {
    nodeType = 1;
    parentElement: MockElement | null = null;
    _text = 'initial';
    declare textContent: string;
    removeChild(child: MockNode) {
      return child;
    }
  }
  Object.defineProperty(MockNode.prototype, 'textContent', {
    get() { return (this as MockNode)._text; },
    set(v: string) { (this as MockNode)._text = v; },
    configurable: true,
  });

  class MockElement extends MockNode {
    tagName: string;
    id = '';
    _html = '<main>News</main>';
    declare innerHTML: string;
    removed = false;
    constructor(tagName = 'DIV') {
      super();
      this.tagName = tagName;
    }
    querySelector() {
      return null;
    }
    replaceChildren() {
      this._html = '';
    }
    remove() {
      this.removed = true;
    }
  }
  Object.defineProperty(MockElement.prototype, 'innerHTML', {
    get() { return (this as MockElement)._html; },
    set(v: string) { (this as MockElement)._html = v; },
    configurable: true,
  });

  function MockXHR(this: Record<string, unknown>) {
    this.readyState = 0;
    this.status = 0;
  }
  MockXHR.prototype.open = function open() {};
  MockXHR.prototype.send = function send() { nativeXhrCalls += 1; };
  MockXHR.prototype.getResponseHeader = function getResponseHeader() { return null; };

  const htmlEl = new MockElement('HTML');
  const headEl = new MockElement('HEAD');
  headEl._html = '<link rel="stylesheet" href="app.css">';
  const bodyEl = new MockElement('BODY');
  bodyEl._html = '<div id="__next"><main>Yahoo News</main></div>';
  bodyEl._text = 'Yahoo News';
  const nextRoot = new MockElement('DIV');
  nextRoot.id = '__next';
  nextRoot.parentElement = bodyEl;
  const tooltip = new MockElement('DIV');
  tooltip.parentElement = bodyEl;

  const win: Record<PropertyKey, unknown> = {
    location: { hostname: 'www.yahoo.com', href: 'https://www.yahoo.com/news/' },
    confirm: () => true,
    Node: MockNode,
    Element: MockElement,
    XMLHttpRequest: MockXHR,
    document: { documentElement: htmlEl, head: headEl, body: bodyEl },
    fetch: (url: string) => {
      nativeFetchCalls += 1;
      return Promise.resolve({ ok: true, status: 200, url });
    },
    setTimeout: () => 1,
    setInterval: () => 2,
  };

  new Function('window', 'console', dynSrc)(win, { info: () => {} });
  assert.equal(win[Symbol.for('__guardlet_mv3_v1_ver__')], '1.2.9');

  // 1. Known and unknown rotating cross-origin /script/www.yahoo.com.js loaders return non-empty JS + X-Length
  const fetchFn = win.fetch as (u: string) => Promise<Response>;
  for (const url of [
    'https://athwartwhoafat.com/script/www.yahoo.com.js?hash=-200279183',
    'https://maturequart.com/script/www.yahoo.com.js?hash=-200279183',
    'https://brandnewrotating.example/script/www.yahoo.com.js?hash=999',
  ]) {
    const res = await fetchFn(url);
    assert.equal(res.status, 200);
    const body = await res.text();
    assert.equal(body, '/* ok */');
    assert.equal(res.headers.get('X-Length'), String(body.length));
  }
  assert.equal(nativeFetchCalls, 0);

  // Same-site & unrelated third-party /script/jquery.min.js pass through
  await fetchFn('https://www.yahoo.com/script/www.yahoo.com.js');
  await fetchFn('https://cdn.example.net/script/jquery.min.js');
  assert.equal(nativeFetchCalls, 2);

  // XHR loader spoof returns matching body + X-Length header
  const xhr = new (MockXHR as unknown as new () => Record<string, unknown>)();
  (xhr.open as (m: string, u: string) => void)('GET', 'https://softlypacesock.com/script/www.yahoo.com.js?hash=-200279183');
  (xhr.send as () => void)();
  await Promise.resolve();
  assert.equal(xhr.status, 200);
  assert.equal(xhr.responseText, '/* ok */');
  assert.equal((xhr.getResponseHeader as (k: string) => string | null)('X-Length'), '8');
  assert.equal(nativeXhrCalls, 0);

  // 2. Nuclear <head> / <body> wipes are blocked while normal node updates/removals work
  headEl.innerHTML = '';
  assert.equal(headEl.innerHTML, '<link rel="stylesheet" href="app.css">');
  bodyEl.innerHTML = '';
  assert.equal(bodyEl.innerHTML, '<div id="__next"><main>Yahoo News</main></div>');
  bodyEl.innerHTML = '<iframe src="https://report.error-report.com/modal?eventId="></iframe>';
  assert.equal(bodyEl.innerHTML, '<div id="__next"><main>Yahoo News</main></div>');
  bodyEl.textContent = '';
  assert.equal(bodyEl.textContent, 'Yahoo News');
  headEl.replaceChildren();
  assert.equal(headEl.innerHTML, '<link rel="stylesheet" href="app.css">');
  bodyEl.replaceChildren();
  assert.equal(bodyEl.innerHTML, '<div id="__next"><main>Yahoo News</main></div>');

  htmlEl.remove();
  headEl.remove();
  bodyEl.remove();
  nextRoot.remove();
  assert.equal(htmlEl.removed, false);
  assert.equal(headEl.removed, false);
  assert.equal(bodyEl.removed, false);
  assert.equal(nextRoot.removed, false);

  // Normal tooltip removal & innerHTML update still succeed
  tooltip.remove();
  assert.equal(tooltip.removed, true);
  tooltip.innerHTML = '<span>Updated</span>';
  assert.equal(tooltip.innerHTML, '<span>Updated</span>');

  // 3. background.js badges uncovered tabs requesting rotating cross-origin /script/<host>.js
  const badges = new Map<number, { text: string; title: string }>();
  const listeners: Record<string, Array<(...args: unknown[]) => unknown>> = {};
  const addListener = (name: string) => (cb: (...args: unknown[]) => unknown) => {
    listeners[name] = listeners[name] || [];
    listeners[name].push(cb);
  };
  const sessionStore: Record<string, unknown> = {};
  const mockChrome = {
    runtime: { onInstalled: { addListener: addListener('onInstalled') }, onStartup: { addListener: addListener('onStartup') } },
    storage: {
      local: { get: async () => ({ guardlet_dynamic_hosts: [] }) },
      session: {
        get: async (keys: string[]) => Object.fromEntries(keys.map((k) => [k, sessionStore[k]])),
        set: async (obj: Record<string, unknown>) => { Object.assign(sessionStore, obj); },
      },
      onChanged: { addListener: addListener('onChanged') },
    },
    permissions: { contains: async () => true },
    scripting: { getRegisteredContentScripts: async () => [], registerContentScripts: async () => {} },
    tabs: { get: async () => ({ url: 'https://www.example-site.com/' }), onUpdated: { addListener: addListener('onUpdated') }, onRemoved: { addListener: addListener('onRemoved') } },
    action: {
      setBadgeText: async ({ tabId, text }: { tabId: number; text: string }) => {
        badges.set(tabId, { text, title: badges.get(tabId)?.title || '' });
      },
      setBadgeBackgroundColor: async () => {},
      setTitle: async ({ tabId, title }: { tabId: number; title: string }) => {
        badges.set(tabId, { text: badges.get(tabId)?.text || '', title });
      },
    },
    webRequest: {
      onBeforeRequest: { addListener: addListener('onBeforeRequest') },
      onErrorOccurred: { addListener: addListener('onErrorOccurred') },
    },
  };
  new Function('chrome', buildBackgroundJs(INITIAL_RULES, DEFAULT_CONFIG))(mockChrome);
  await new Promise((r) => setTimeout(r, 10));
  listeners.onBeforeRequest[0]({
    tabId: 99,
    url: 'https://newrotatingdomain.example/script/www.example-site.com.js?hash=42',
    documentUrl: 'https://www.example-site.com/',
  });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(badges.get(99)?.text, '!');
});




