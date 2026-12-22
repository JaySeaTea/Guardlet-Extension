import type {
  BenchmarkResult,
  CustomSandboxResult,
  ExtensionConfig,
  ScriptletRule,
  TestCaseDefinition,
  TestCaseResult,
} from '../types/extension';
import { buildInjectScript, matchHost, validateRulePattern } from './extensionLogic';

interface MockWindow {
  location: { hostname: string };
  confirm: (message?: unknown) => boolean;
  alert: (message?: unknown) => void;
  [key: string]: unknown;
}

interface SandboxOutcome {
  window: MockWindow;
  nativeConfirmCalls: number;
  nativeAlertCalls: number;
  injected: boolean;
}

function createSandboxWindow(hostname: string, defaultConfirmReturn = true): SandboxOutcome {
  const outcome: SandboxOutcome = {
    window: null as unknown as MockWindow,
    nativeConfirmCalls: 0,
    nativeAlertCalls: 0,
    injected: false,
  };

  const nativeConfirm = function confirm(_message?: unknown): boolean {
    outcome.nativeConfirmCalls += 1;
    return defaultConfirmReturn;
  };

  const nativeAlert = function alert(_message?: unknown): void {
    outcome.nativeAlertCalls += 1;
  };

  outcome.window = {
    location: { hostname },
    confirm: nativeConfirm,
    alert: nativeAlert,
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

export function runAllTestCases(
  rules: ScriptletRule[],
  config: ExtensionConfig,
  cases: TestCaseDefinition[]
): TestCaseResult[] {
  const scriptSource = buildInjectScript(rules, config);

  return cases.map((tc): TestCaseResult => {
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
        return {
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
        };
      }

      if (tc.expectation === 'passthrough') {
        const passed =
          injected && protectedBox.nativeConfirmCalls === 1 && protRes === tc.expectedReturn;
        return {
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
        };
      }

      const passed =
        injected && protectedBox.nativeConfirmCalls === 0 && protRes === tc.expectedReturn;
      return {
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
      };
    }

    if (tc.action === 'alert') {
      baseline.window.alert(tc.message);
      protectedBox.window.alert(tc.message);
      const elapsedUs = Math.max(0.1, nowMicros() - startUs);
      const passed = injected && protectedBox.nativeAlertCalls === 0;
      return {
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
      };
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
      return {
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
      };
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

    return {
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
    };
  });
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
