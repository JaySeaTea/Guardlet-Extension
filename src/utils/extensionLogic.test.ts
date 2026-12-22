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

test('buildRulesJson and inject-dynamic.js produce valid syncable outputs', () => {
  const parsed = JSON.parse(buildRulesJson(INITIAL_RULES, DEFAULT_CONFIG));
  assert.equal(parsed.schemaVersion, 1);
  assert.equal(parsed.rules.length, INITIAL_RULES.length);
  assert.equal(parsed.rules[0].hostPattern, 'natashaskitchen.com');

  const dynSrc = buildInjectDynamicScript(DEFAULT_CONFIG);
  const mockWin: { confirm: (m: string) => boolean; [k: string]: unknown } = {
    confirm: () => true,
  };
  const fn = new Function('window', 'console', dynSrc);
  fn(mockWin, { info: () => {} });
  assert.equal(mockWin.confirm('Please disable your ad blocker to continue.'), false);
  assert.equal(mockWin.confirm('Delete this saved recipe?'), true);
});

test('generated popup.css uses native dark surfaces and muted frosted highlight', () => {
  const css = buildPopupCss();
  assert.match(css, /#0e1116/i);
  assert.match(css, /#7cc4ca/i);
});

test('default rules pass core confirm/passthrough/isolation/idempotency tests and flag optional backups', () => {
  const results = runAllTestCases(INITIAL_RULES, DEFAULT_CONFIG, TEST_CASES);
  const byId = new Map(results.map((r) => [r.testId, r]));

  assert.equal(byId.get('exact-natasha-confirm')?.passed, true);
  assert.equal(byId.get('subdomain-case-variation')?.passed, true);
  assert.equal(byId.get('legit-confirm-passthrough')?.passed, true);
  assert.equal(byId.get('delayed-timer-probe')?.passed, true);
  assert.equal(byId.get('non-matching-host-isolation')?.passed, true);
  assert.equal(byId.get('idempotent-double-inject')?.passed, true);

  assert.equal(byId.get('alert-fallback-check')?.passed, false);
  assert.equal(byId.get('global-flag-shim')?.passed, false);
});

test('all 8 test cases pass when optional alert and global flag rules are enabled', () => {
  const allEnabled = INITIAL_RULES.map((r) => ({ ...r, enabled: true }));
  const results = runAllTestCases(allEnabled, DEFAULT_CONFIG, TEST_CASES);
  for (const result of results) {
    assert.equal(result.passed, true, `Expected ${result.testId} to pass: ${result.detail}`);
  }
});

test('generated inject.js compiles cleanly and exposes native-like toString when maskToString is true', () => {
  const src = buildInjectScript(INITIAL_RULES, { ...DEFAULT_CONFIG, maskToString: true });
  assert.match(src, /Symbol\.for\('__guardlet_mv3_v1__'\)/);
  assert.match(src, /Reflect\.apply/);
  assert.doesNotThrow(() => new Function('window', 'console', src));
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
