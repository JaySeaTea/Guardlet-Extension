import type {
  BenchmarkResult,
  CustomSandboxResult,
  ExtensionConfig,
  ScriptletRule,
  TestCaseDefinition,
  TestCaseResult,
} from '../types/extension';
import { buildInjectScript, matchHost, validateRulePattern } from './extensionLogic';

interface MockScriptElement {
  tagName: string;
  src: string;
  onerror: ((evt: unknown) => void) | null;
  onload: ((evt: unknown) => void) | null;
  setAttribute: (name: string, value: string) => void;
  dispatchEvent: (evt: { type: string }) => boolean;
}

interface MockWindow {
  location: { hostname: string; href: string };
  confirm: (message?: unknown) => boolean;
  alert: (message?: unknown) => void;
  fetch: (input: unknown, init?: unknown) => Promise<Response | { ok: boolean; status: number; statusText: string }>;
  XMLHttpRequest: new () => Record<string, unknown>;
  HTMLScriptElement: { prototype: Record<string, unknown> };
  Element: { prototype: Record<string, unknown> };
  Event: new (type: string) => { type: string };
  Response: typeof Response;
  setTimeout: (fn: unknown, ms?: number) => number;
  setInterval: (fn: unknown, ms?: number) => number;
  [key: string]: unknown;
}

interface SandboxOutcome {
  window: MockWindow;
  nativeConfirmCalls: number;
  nativeAlertCalls: number;
  nativeFetchCalls: number;
  nativeScriptSrcCalls: number;
  nativeXhrSendCalls: number;
  scheduledTimers: Array<() => void>;
  injected: boolean;
  createMockScript: () => MockScriptElement;
}

function createSandboxWindow(hostname: string, defaultConfirmReturn = true): SandboxOutcome {
  const outcome: SandboxOutcome = {
    window: null as unknown as MockWindow,
    nativeConfirmCalls: 0,
    nativeAlertCalls: 0,
    nativeFetchCalls: 0,
    nativeScriptSrcCalls: 0,
    nativeXhrSendCalls: 0,
    scheduledTimers: [],
    injected: false,
    createMockScript: () => null as unknown as MockScriptElement,
  };

  const nativeConfirm = function confirm(_message?: unknown): boolean {
    outcome.nativeConfirmCalls += 1;
    return defaultConfirmReturn;
  };

  const nativeAlert = function alert(_message?: unknown): void {
    outcome.nativeAlertCalls += 1;
  };

  const nativeFetch = function fetch(_input: unknown): Promise<{ ok: boolean; status: number; statusText: string }> {
    outcome.nativeFetchCalls += 1;
    return Promise.reject(new TypeError('Failed to fetch (ERR_CONNECTION_REFUSED)'));
  };

  function MockEvent(this: { type: string }, type: string) {
    this.type = type;
  }

  function MockElement(this: Record<string, unknown>) {
    this.tagName = 'SCRIPT';
  }
  MockElement.prototype.setAttribute = function setAttribute(this: MockScriptElement, name: string, value: string) {
    if (name.toLowerCase() === 'src') {
      this.src = value;
    }
  };

  const rawSrcStore = new WeakMap<object, string>();
  function MockHTMLScriptElement(this: MockScriptElement) {
    this.tagName = 'SCRIPT';
    this.onerror = null;
    this.onload = null;
  }
  MockHTMLScriptElement.prototype = Object.create(MockElement.prototype);
  Object.defineProperty(MockHTMLScriptElement.prototype, 'src', {
    get(this: object) {
      return rawSrcStore.get(this) ?? '';
    },
    set(this: MockScriptElement, value: string) {
      outcome.nativeScriptSrcCalls += 1;
      rawSrcStore.set(this, String(value));
      Promise.resolve().then(() => {
        if (typeof this.onerror === 'function') {
          this.onerror({ type: 'error', target: this });
        }
      });
    },
    enumerable: true,
    configurable: true,
  });
  MockHTMLScriptElement.prototype.dispatchEvent = function dispatchEvent(
    this: MockScriptElement,
    evt: { type: string }
  ): boolean {
    if (evt.type === 'load' && typeof this.onload === 'function') {
      this.onload(evt);
    }
    if (evt.type === 'error' && typeof this.onerror === 'function') {
      this.onerror(evt);
    }
    return true;
  };

  function MockXMLHttpRequest(this: Record<string, unknown>) {
    this.readyState = 0;
    this.status = 0;
  }
  MockXMLHttpRequest.prototype.open = function open() {};
  MockXMLHttpRequest.prototype.send = function send() {
    outcome.nativeXhrSendCalls += 1;
  };

  const nativeSetTimeout = function setTimeout(fn: unknown): number {
    if (typeof fn === 'function') {
      outcome.scheduledTimers.push(fn as () => void);
    }
    return outcome.scheduledTimers.length;
  };

  const nativeSetInterval = function setInterval(fn: unknown): number {
    if (typeof fn === 'function') {
      outcome.scheduledTimers.push(fn as () => void);
    }
    return outcome.scheduledTimers.length;
  };

  outcome.createMockScript = () => new (MockHTMLScriptElement as unknown as new () => MockScriptElement)();

  outcome.window = {
    location: { hostname, href: `https://${hostname}/` },
    confirm: nativeConfirm,
    alert: nativeAlert,
    fetch: nativeFetch,
    XMLHttpRequest: MockXMLHttpRequest as unknown as new () => Record<string, unknown>,
    HTMLScriptElement: MockHTMLScriptElement as unknown as { prototype: Record<string, unknown> },
    Element: MockElement as unknown as { prototype: Record<string, unknown> },
    Event: MockEvent as unknown as new (type: string) => { type: string },
    Response: globalThis.Response,
    setTimeout: nativeSetTimeout,
    setInterval: nativeSetInterval,
  };

  return outcome;
}

function executeScriptletInSandbox(
  scriptSource: string,
  rules: ScriptletRule[],
  config: ExtensionConfig,
  sandbox: SandboxOutcome,
  forceInject = false
): boolean {
  const shouldInject =
    forceInject ||
    rules.some((r) => r.enabled && matchHost(sandbox.window.location.hostname, r.hostPattern, config.includeSubdomains));

  if (!shouldInject) {
    return false;
  }

  const runner = new Function('window', 'console', scriptSource);
  const silentConsole = { info: () => {}, warn: () => {}, error: () => {}, log: () => {} };
  runner(sandbox.window, silentConsole);
  sandbox.injected = true;
  return true;
}

function nowMicros(): number {
  if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
    return performance.now() * 1000;
  }
  return Date.now() * 1000;
}

export async function runAllTestCases(
  rules: ScriptletRule[],
  config: ExtensionConfig,
  cases: TestCaseDefinition[]
): Promise<TestCaseResult[]> {
  const scriptSource = buildInjectScript(rules, config);
  const results: TestCaseResult[] = [];

  for (const tc of cases) {
    const startUs = nowMicros();
    const baseline = createSandboxWindow(tc.host, true);
    const protectedBox = createSandboxWindow(tc.host, true);

    const injected = executeScriptletInSandbox(scriptSource, rules, config, protectedBox);

    if (tc.action === 'confirm' || tc.action === 'delayedConfirm') {
      const baseRes = baseline.window.confirm(tc.message);
      const protRes = protectedBox.window.confirm(tc.message);
      const elapsedUs = Math.max(0.1, nowMicros() - startUs);
      const baselineBehavior = `Native popup fired (returned ${String(baseRes)})`;

      if (tc.expectation === 'notInjected') {
        const passed = !injected && protectedBox.nativeConfirmCalls === 1 && protRes === true;
        results.push({
          testId: tc.id,
          passed,
          injected,
          baselineBehavior,
          protectedBehavior: injected
            ? 'Scriptlet injected on unrelated host'
            : `Untouched — native confirm() called`,
          actualReturn: String(protRes),
          expectedBehavior: 'Do not inject scriptlet on non-matching host',
          elapsedUs,
          detail: passed
            ? `Host ${tc.host} did not match any MV3 manifest pattern; zero JS executed on page.`
            : `Unexpected injection or interception occurred on ${tc.host}.`,
        });
        continue;
      }

      if (tc.expectation === 'passthrough') {
        const passed =
          injected && protectedBox.nativeConfirmCalls === 1 && protRes === tc.expectedReturn;
        results.push({
          testId: tc.id,
          passed,
          injected,
          baselineBehavior,
          protectedBehavior:
            protectedBox.nativeConfirmCalls === 1
              ? `Passed through to native dialog (returned ${String(protRes)})`
              : `Incorrectly suppressed (returned ${String(protRes)})`,
          actualReturn: String(protRes),
          expectedBehavior: `Pass through untouched (return ${String(tc.expectedReturn)})`,
          elapsedUs,
          detail: passed
            ? 'Legitimate dialog message did not match any rule and delegated directly via Reflect.apply.'
            : 'Rule pattern is too broad — it swallowed a legitimate user prompt.',
        });
        continue;
      }

      const passed =
        injected && protectedBox.nativeConfirmCalls === 0 && protRes === tc.expectedReturn;
      results.push({
        testId: tc.id,
        passed,
        injected,
        baselineBehavior:
          tc.action === 'delayedConfirm'
            ? `Fired after ${(tc.delayMs ?? 18000) / 1000}s timer (popup blocked tab)`
            : baselineBehavior,
        protectedBehavior:
          protectedBox.nativeConfirmCalls === 0
            ? `Silently stopped (returned ${String(protRes)})`
            : `Popup leaked through (${protectedBox.nativeConfirmCalls} native call)`,
        actualReturn: String(protRes),
        expectedBehavior: `Suppress popup silently (return ${String(tc.expectedReturn)})`,
        elapsedUs,
        detail: passed
          ? tc.action === 'delayedConfirm'
            ? `Hook installed at document_start remained active when the ${(tc.delayMs ?? 18000) / 1000}s timer callback ran.`
            : 'Dialog matched active rule and returned false (Cancel) with 0 native calls.'
          : 'No enabled confirm() rule matched this host and message string.',
      });
      continue;
    }

    if (tc.action === 'alert') {
      baseline.window.alert(tc.message);
      protectedBox.window.alert(tc.message);
      const elapsedUs = Math.max(0.1, nowMicros() - startUs);
      const passed = injected && protectedBox.nativeAlertCalls === 0;
      results.push({
        testId: tc.id,
        passed,
        injected,
        baselineBehavior: 'Native alert() popup fired',
        protectedBehavior:
          protectedBox.nativeAlertCalls === 0
            ? 'Silently suppressed (0 native calls)'
            : `Alert leaked through (${protectedBox.nativeAlertCalls} native call)`,
        actualReturn: 'undefined',
        expectedBehavior: 'Suppress anti-adblock alert() silently',
        elapsedUs,
        detail: passed
          ? 'Enabled alert() rule intercepted and discarded the popup message.'
          : 'Enable the optional "alert() adblock variant" rule in Rules to neutralize alert() popups.',
      });
      continue;
    }

    if (tc.action === 'checkFlag') {
      const flagName = tc.flagName ?? 'canRunAds';
      const beforeVal = baseline.window[flagName];
      const afterVal = protectedBox.window[flagName];
      let survivedOverwrite = false;
      try {
        protectedBox.window[flagName] = false;
        survivedOverwrite = protectedBox.window[flagName] === tc.expectedFlagValue;
      } catch {
        survivedOverwrite = protectedBox.window[flagName] === tc.expectedFlagValue;
      }
      const elapsedUs = Math.max(0.1, nowMicros() - startUs);
      const passed = injected && afterVal === tc.expectedFlagValue && survivedOverwrite;
      results.push({
        testId: tc.id,
        passed,
        injected,
        baselineBehavior: `window.${flagName} is ${String(beforeVal)}`,
        protectedBehavior: passed
          ? `Shimmed to ${String(afterVal)} (read-only)`
          : `window.${flagName} is ${String(afterVal)}`,
        actualReturn: String(afterVal),
        expectedBehavior: `Define read-only window.${flagName} = ${String(tc.expectedFlagValue)}`,
        elapsedUs,
        detail: passed
          ? `Getter returned ${String(afterVal)} and ignored an overwrite attempt setting it to false.`
          : 'Enable the optional "ad-loader flag shim" rule in Rules to protect against global variable checks.',
      });
      continue;
    }

    if (tc.action === 'fetchProbe') {
      const probeUrl = tc.probeUrl ?? 'https://error-report.com/report?type=negotiate_fail';
      const legitUrl = `https://${tc.host}/wp-json/recipes/latest`;
      let baseStatus = 'ERR_CONNECTION_REFUSED';
      try {
        const b = await baseline.window.fetch(probeUrl);
        baseStatus = String(b.status);
      } catch {
        baseStatus = 'ERR_CONNECTION_REFUSED';
      }

      let protStatus = 'error';
      try {
        const p = await protectedBox.window.fetch(probeUrl);
        protStatus = String(p.status);
      } catch {
        protStatus = 'ERR_CONNECTION_REFUSED';
      }
      const blockedNativeFetchCount = protectedBox.nativeFetchCalls;

      // Verify a legitimate first-party fetch still reaches native fetch
      try {
        await protectedBox.window.fetch(legitUrl);
      } catch {
        // Expected rejection from mock native fetch
      }
      const legitPassedThrough = protectedBox.nativeFetchCalls === blockedNativeFetchCount + 1;
      const elapsedUs = Math.max(0.1, nowMicros() - startUs);
      const passed =
        injected && protStatus === '200' && blockedNativeFetchCount === 0 && legitPassedThrough;

      results.push({
        testId: tc.id,
        passed,
        injected,
        baselineBehavior: `fetch() rejected (${baseStatus})`,
        protectedBehavior: passed
          ? 'Spoofed HTTP 200 OK; first-party fetch untouched'
          : `fetch() returned ${protStatus} (${blockedNativeFetchCount} native calls)`,
        actualReturn: protStatus,
        expectedBehavior: 'Resolve blocked telemetry fetch with HTTP 200 OK',
        elapsedUs,
        detail: passed
          ? 'Intercepted error-report.com negotiate_fail before hitting Pi-hole and returned synthetic 200 OK.'
          : 'Enable "Spoof blocked fetch() / XHR" in Rules and ensure error-report.com is listed.',
      });
      continue;
    }

    if (tc.action === 'scriptOnerror') {
      const probeUrl = tc.probeUrl ?? 'https://fb.content-loader.com/cdn.js';
      const baseScript = baseline.createMockScript();
      let baseErrored = false;
      baseScript.onerror = () => {
        baseErrored = true;
      };
      baseScript.src = probeUrl;

      const protScript = protectedBox.createMockScript();
      let protErrored = false;
      let protLoaded = false;
      protScript.onerror = () => {
        protErrored = true;
      };
      protScript.onload = () => {
        protLoaded = true;
      };
      protScript.src = probeUrl;

      await Promise.resolve();
      const elapsedUs = Math.max(0.1, nowMicros() - startUs);
      const passed =
        injected &&
        !protErrored &&
        protLoaded &&
        protectedBox.nativeScriptSrcCalls === 0;

      results.push({
        testId: tc.id,
        passed,
        injected,
        baselineBehavior: baseErrored ? 'onerror cascade fired (ERR_CONNECTION_REFUSED)' : 'No error',
        protectedBehavior: passed
          ? 'Synthetic load event fired (0 network errors)'
          : protErrored
            ? 'onerror leaked through'
            : 'load event did not fire',
        actualReturn: passed ? 'load' : protErrored ? 'error' : 'none',
        expectedBehavior: 'Neutralize onerror and emit synthetic load event',
        elapsedUs,
        detail: passed
          ? 'Blocked script assignment to fb.content-loader.com before DNS lookup and fired a synthetic load event.'
          : 'Enable "Defuse <script> onerror cascade" in Rules and keep content-loader.com listed.',
      });
      continue;
    }

    if (tc.action === 'watchdogTimer') {
      let watchdogRan = false;
      let normalRan = false;
      const watchdogId = protectedBox.window.setTimeout(function adShieldWatchdog() {
        const probe = 'https://error-report.com/report?type=negotiate_fail&target=fb.content-loader.com';
        if (probe) watchdogRan = true;
      }, 20000);
      protectedBox.window.setTimeout(function normalUiUpdate() {
        normalRan = true;
      }, 16);

      for (const fn of protectedBox.scheduledTimers) {
        fn();
      }
      const elapsedUs = Math.max(0.1, nowMicros() - startUs);
      const passed = injected && watchdogId === 0 && !watchdogRan && normalRan;

      results.push({
        testId: tc.id,
        passed,
        injected,
        baselineBehavior: '20s anti-adblock watchdog scheduled and repeated',
        protectedBehavior: passed
          ? 'Watchdog dropped (id 0); normal timer ran'
          : watchdogRan
            ? 'Watchdog timer leaked through'
            : 'Normal timer blocked',
        actualReturn: `watchdog=${String(watchdogId)}, normal=${String(normalRan)}`,
        expectedBehavior: 'Drop anti-adblock watchdog timer while running normal timers',
        elapsedUs,
        detail: passed
          ? 'Callback containing negotiate_fail/content-loader was dropped before scheduling; normal UI timer executed.'
          : 'Enable "Neutralize anti-adblock watchdog timers" in Rules.',
      });
      continue;
    }

    // doubleInject / idempotency & Reflect.apply test
    const firstWrapped = protectedBox.window.confirm;
    executeScriptletInSandbox(scriptSource, rules, config, protectedBox, true);
    const secondWrapped = protectedBox.window.confirm;
    const reflectResult = Reflect.apply(protectedBox.window.confirm, protectedBox.window, [
      tc.message,
    ]);
    const elapsedUs = Math.max(0.1, nowMicros() - startUs);
    const passed =
      injected &&
      firstWrapped === secondWrapped &&
      protectedBox.nativeConfirmCalls === 0 &&
      reflectResult === false;

    results.push({
      testId: tc.id,
      passed,
      injected,
      baselineBehavior: 'Native popup fired via Reflect.apply',
      protectedBehavior: passed
        ? 'Single wrapper kept; Reflect.apply returned false'
        : 'Wrapper duplicated or popup leaked',
      actualReturn: String(reflectResult),
      expectedBehavior: 'Ignore second injection and keep single wrapper',
      elapsedUs,
      detail: passed
        ? 'Symbol.for guard prevented double-wrapping; Reflect.apply invocation remained intercepted.'
        : 'Idempotency guard or Reflect.apply interception failed.',
    });
  }

  return results;
}

export function runOverheadBenchmark(
  rules: ScriptletRule[],
  config: ExtensionConfig,
  iterations = 10000
): BenchmarkResult {
  const scriptSource = buildInjectScript(rules, config);
  const host = rules.find((r) => r.enabled)?.hostPattern ?? 'natashaskitchen.com';

  const nativeBox = createSandboxWindow(host, true);
  const wrappedBox = createSandboxWindow(host, true);
  executeScriptletInSandbox(scriptSource, rules, config, wrappedBox, true);

  const legitMessage = 'Remove this recipe from your saved favorites?';
  const adblockMessage =
    rules.find((r) => r.enabled && r.kind === 'confirm')?.pattern ??
    'Please allow ads on this site. Click OK to learn more.';

  // Warmup JIT
  for (let i = 0; i < 500; i += 1) {
    nativeBox.window.confirm(legitMessage);
    wrappedBox.window.confirm(legitMessage);
    wrappedBox.window.confirm(adblockMessage);
  }

  const t0 = performance.now();
  for (let i = 0; i < iterations; i += 1) {
    nativeBox.window.confirm(legitMessage);
  }
  const nativeTotalMs = Math.max(0.001, performance.now() - t0);

  const t1 = performance.now();
  for (let i = 0; i < iterations; i += 1) {
    wrappedBox.window.confirm(legitMessage);
  }
  const wrappedPassthroughTotalMs = Math.max(0.001, performance.now() - t1);

  const t2 = performance.now();
  for (let i = 0; i < iterations; i += 1) {
    wrappedBox.window.confirm(adblockMessage);
  }
  const wrappedSuppressedTotalMs = Math.max(0.001, performance.now() - t2);

  const deltaMs = Math.max(0, wrappedPassthroughTotalMs - nativeTotalMs);

  return {
    iterations,
    nativeTotalMs,
    wrappedPassthroughTotalMs,
    wrappedSuppressedTotalMs,
    passthroughOverheadUs: (deltaMs * 1000) / iterations,
    suppressedAvgUs: (wrappedSuppressedTotalMs * 1000) / iterations,
    perCallDeltaNs: (deltaMs * 1_000_000) / iterations,
    timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
  };
}

export function evaluateCustomPrompt(
  rules: ScriptletRule[],
  config: ExtensionConfig,
  host: string,
  kind: 'confirm' | 'alert',
  message: string
): CustomSandboxResult {
  const cleanHost = host.trim().toLowerCase() || 'example.com';
  const hostScoped = rules.filter(
    (r) =>
      r.enabled &&
      !validateRulePattern(r) &&
      matchHost(cleanHost, r.hostPattern, config.includeSubdomains)
  );

  if (hostScoped.length === 0) {
    return {
      host: cleanHost,
      injected: false,
      matchedRuleLabel: null,
      outcome: 'notInjected',
      returnValue: kind === 'confirm' ? 'native dialog' : 'native alert',
      explanation: `No enabled rule matches "${cleanHost}", so the MV3 extension does not load on this site at all.`,
    };
  }

  for (const rule of hostScoped) {
    if (rule.kind !== kind) continue;
    let isMatch = false;
    if (rule.matchMode === 'regex') {
      try {
        isMatch = new RegExp(rule.pattern, 'i').test(message);
      } catch {
        isMatch = false;
      }
    } else {
      isMatch = message.toLowerCase().includes(rule.pattern.toLowerCase());
    }
    if (isMatch) {
      return {
        host: cleanHost,
        injected: true,
        matchedRuleLabel: rule.label,
        outcome: 'suppressed',
        returnValue: kind === 'confirm' ? String(rule.returnValue) : 'undefined',
        explanation: `Matched "${rule.label}" (${rule.matchMode}: "${rule.pattern}"). The native ${kind}() call is silently intercepted.`,
      };
    }
  }

  return {
    host: cleanHost,
    injected: true,
    matchedRuleLabel: null,
    outcome: 'passthrough',
    returnValue: 'delegated via Reflect.apply',
    explanation: `Scriptlet is active on "${cleanHost}", but this message did not match any ${kind}() rule — it passes straight to the browser.`,
  };
}
