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

test('generated MV3 manifest enables toolbar popup with zero background service worker', () => {
  const manifest = JSON.parse(buildManifestJson(INITIAL_RULES, DEFAULT_CONFIG));
  assert.equal(manifest.manifest_version, 3);
  assert.equal(manifest.background, undefined);
  assert.equal(manifest.action.default_popup, 'popup.html');
  assert.deepEqual(manifest.permissions, ['activeTab', 'scripting', 'storage']);
  assert.deepEqual(manifest.optional_host_permissions, ['https://*/*']);
  assert.equal(manifest.content_scripts.length, 1);
  assert.equal(manifest.content_scripts[0].run_at, 'document_start');
  assert.equal(manifest.content_scripts[0].world, 'MAIN');
  assert.deepEqual(manifest.content_scripts[0].matches, [
    'https://natashaskitchen.com/*',
    'https://*.natashaskitchen.com/*',
  ]);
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
  assert.equal(parsed.version, '1.2.3');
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

