import { useState, type FormEvent } from 'react';
import {
  Play,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ChevronDown,
  ChevronRight,
  Gauge,
} from 'lucide-react';
import type {
  BenchmarkResult,
  ExtensionConfig,
  ScriptletRule,
  TestCaseResult,
} from '../types/extension';
import { TEST_CASES } from '../data/defaults';
import { evaluateCustomPrompt } from '../utils/scriptletRunner';

interface TestSuiteViewProps {
  rules: ScriptletRule[];
  config: ExtensionConfig;
  results: TestCaseResult[] | null;
  benchmark: BenchmarkResult | null;
  onRunAll: () => void;
  onRunBenchmark: () => void;
  onEnableBackupRules: () => void;
}

export function TestSuiteView({
  rules,
  config,
  results,
  benchmark,
  onRunAll,
  onRunBenchmark,
  onEnableBackupRules,
}: TestSuiteViewProps) {
  const [expandedId, setExpandedId] = useState<string | null>('exact-natasha-confirm');

  const [sandboxHost, setSandboxHost] = useState('natashaskitchen.com');
  const [sandboxKind, setSandboxKind] = useState<'confirm' | 'alert'>('confirm');
  const [sandboxMessage, setSandboxMessage] = useState('Delete this comment?');
  const [sandboxResult, setSandboxResult] = useState(() =>
    evaluateCustomPrompt(rules, config, 'natashaskitchen.com', 'confirm', 'Delete this comment?')
  );

  const passedCount = results ? results.filter((r) => r.passed).length : 0;
  const failedOptionalCount = results
    ? results.filter(
        (r) =>
          !r.passed &&
          (r.testId === 'alert-fallback-check' || r.testId === 'global-flag-shim')
      ).length
    : 0;

  const handleSandboxSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSandboxResult(
      evaluateCustomPrompt(rules, config, sandboxHost, sandboxKind, sandboxMessage)
    );
  };

  const applyPreset = (host: string, kind: 'confirm' | 'alert', message: string) => {
    setSandboxHost(host);
    setSandboxKind(kind);
    setSandboxMessage(message);
    setSandboxResult(evaluateCustomPrompt(rules, config, host, kind, message));
  };

  const resultMap = new Map(results?.map((r) => [r.testId, r]) ?? []);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Test Suite &amp; Benchmark</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Executes your generated <code className="font-mono text-xs bg-surface-elevated border border-line px-1 py-0.5 rounded text-ink">inject.js</code> inside an isolated mock <code className="font-mono text-xs bg-surface-elevated border border-line px-1 py-0.5 rounded text-ink">window</code> sandbox without firing real popups in your tab.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onRunBenchmark}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-line-strong bg-surface text-xs font-medium text-ink hover:bg-surface-elevated transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Gauge className="w-3.5 h-3.5 text-ink-subtle" aria-hidden="true" />
            Run benchmark
          </button>
          <button
            type="button"
            onClick={onRunAll}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-accent text-[#0b1417] text-xs font-semibold hover:bg-accent-bright transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Play className="w-3.5 h-3.5" aria-hidden="true" />
            Run all tests
          </button>
        </div>
      </div>

      {results && (
        <div className="bg-surface border border-line rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {passedCount === results.length ? (
              <CheckCircle2 className="w-5 h-5 text-ok shrink-0" aria-hidden="true" />
            ) : (
              <AlertCircle className="w-5 h-5 text-warn shrink-0" aria-hidden="true" />
            )}
            <div>
              <p className="text-sm font-semibold text-ink tabular-nums">
                {passedCount} of {results.length} test cases passed
              </p>
              <p className="text-xs text-ink-muted mt-0.5">
                {failedOptionalCount > 0 && passedCount + failedOptionalCount === results.length
                  ? 'All core natashaskitchen.com checks passed. The remaining checks test optional backup rules (alert() and canRunAds) that are paused by default.'
                  : passedCount === results.length
                    ? 'Every variation, safety passthrough, host isolation, and idempotency check passed.'
                    : 'Inspect the failing rows below to adjust your active rule patterns.'}
              </p>
            </div>
          </div>

          {failedOptionalCount > 0 && (
            <button
              type="button"
              onClick={onEnableBackupRules}
              className="px-3.5 py-2 text-xs font-medium text-accent border border-accent-line bg-accent-surface rounded-lg hover:bg-[#20363b] transition-colors whitespace-nowrap shrink-0"
            >
              Enable optional backup rules
            </button>
          )}
        </div>
      )}

      <section className="bg-surface border border-line rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-line flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink">Automated variation checks</h2>
          <p className="text-xs text-ink-subtle tabular-nums">{TEST_CASES.length} scenarios · Live execution</p>
        </div>

        <div className="divide-y divide-line/60">
          {TEST_CASES.map((tc) => {
            const res = resultMap.get(tc.id);
            const isExpanded = expandedId === tc.id;
            const isOptionalFail =
              res &&
              !res.passed &&
              (tc.id === 'alert-fallback-check' || tc.id === 'global-flag-shim');

            return (
              <div key={tc.id}>
                <button
                  type="button"
                  aria-expanded={isExpanded}
                  onClick={() => setExpandedId(isExpanded ? null : tc.id)}
                  className="w-full px-5 py-3.5 flex items-center gap-4 text-left hover:bg-surface-elevated/50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accent"
                >
                  <span className="font-mono text-xs text-ink-subtle tabular-nums shrink-0 w-6">
                    {tc.number}
                  </span>

                  <span className="shrink-0 w-24">
                    {!res ? (
                      <span className="text-xs text-ink-subtle">Not run</span>
                    ) : res.passed ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ok">
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Pass
                      </span>
                    ) : isOptionalFail ? (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-warn">
                        <AlertCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        Rule off
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-err">
                        <XCircle className="w-3.5 h-3.5" aria-hidden="true" />
                        Fail
                      </span>
                    )}
                  </span>

                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-medium text-ink truncate">
                      {tc.title}
                    </span>
                    <span className="block text-xs text-ink-subtle mt-0.5 truncate">
                      {tc.category} · <span className="font-mono">{tc.host}</span>
                    </span>
                  </span>

                  <span className="hidden sm:block font-mono text-xs text-ink-subtle tabular-nums shrink-0">
                    {res ? `${res.elapsedUs.toFixed(1)} µs` : '—'}
                  </span>

                  {isExpanded ? (
                    <ChevronDown className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
                  )}
                </button>

                {isExpanded && (
                  <div className="px-5 pb-4 pt-1 bg-canvas/60 border-t border-line/60 grid grid-cols-1 md:grid-cols-3 gap-4 text-xs">
                    <div className="md:col-span-3 text-ink-muted leading-relaxed pt-2">
                      {tc.description}
                    </div>
                    <div>
                      <p className="font-medium text-ink-subtle">Without extension</p>
                      <p className="mt-1 text-ink-muted">
                        {res ? res.baselineBehavior : 'Run tests to compare baseline behavior.'}
                      </p>
                    </div>
                    <div>
                      <p className="font-medium text-ink-subtle">With Guardlet active</p>
                      <p className="mt-1 text-ink font-medium">
                        {res ? res.protectedBehavior : 'Run tests to execute sandbox.'}
                      </p>
                    </div>
                    <div>
                      <p className="font-medium text-ink-subtle">Verification note</p>
                      <p className="mt-1 text-ink-muted leading-relaxed">
                        {res ? res.detail : `Expected: ${tc.expectation}`}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-surface border border-line rounded-xl p-6 space-y-4">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-semibold text-ink">Real call overhead benchmark</h2>
              <p className="mt-1 text-xs text-ink-subtle">
                Calls <code className="font-mono text-ink-muted">window.confirm()</code> {(benchmark?.iterations ?? 10000).toLocaleString()} times directly in this browser engine to measure wrapper latency.
              </p>
            </div>
            {benchmark && (
              <span className="text-xs text-ink-subtle font-mono tabular-nums whitespace-nowrap shrink-0">
                {benchmark.timestamp}
              </span>
            )}
          </div>

          {!benchmark ? (
            <div className="py-8 text-center border border-dashed border-line-strong rounded-lg">
              <p className="text-sm text-ink-muted">No benchmark captured yet</p>
              <button
                type="button"
                onClick={onRunBenchmark}
                className="mt-3 px-3.5 py-1.5 text-xs font-medium text-accent bg-accent-surface border border-accent-line rounded-lg hover:bg-[#20363b]"
              >
                Measure 10,000 calls now
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-4 pt-1">
                <div>
                  <p className="text-xs text-ink-subtle">Passthrough delta / call</p>
                  <p className="mt-1 text-2xl font-semibold font-mono text-ink tabular-nums">
                    {benchmark.passthroughOverheadUs < 0.01
                      ? `${benchmark.perCallDeltaNs.toFixed(0)} ns`
                      : `${benchmark.passthroughOverheadUs.toFixed(3)} µs`}
                  </p>
                </div>
                <div>
                  <p className="text-xs text-ink-subtle">Suppressed call avg</p>
                  <p className="mt-1 text-2xl font-semibold font-mono text-ink tabular-nums">
                    {benchmark.suppressedAvgUs.toFixed(3)} µs
                  </p>
                </div>
              </div>

              <div className="space-y-2.5 pt-2 border-t border-line/60 text-xs tabular-nums">
                <div className="flex items-center justify-between gap-4">
                  <span className="text-ink-muted">Native confirm() × {benchmark.iterations.toLocaleString()}</span>
                  <span className="font-mono font-medium text-ink">{benchmark.nativeTotalMs.toFixed(3)} ms</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-ink-muted">Wrapped passthrough × {benchmark.iterations.toLocaleString()}</span>
                  <span className="font-mono font-medium text-ink">{benchmark.wrappedPassthroughTotalMs.toFixed(3)} ms</span>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <span className="text-ink-muted">Wrapped suppressed × {benchmark.iterations.toLocaleString()}</span>
                  <span className="font-mono font-medium text-ink">{benchmark.wrappedSuppressedTotalMs.toFixed(3)} ms</span>
                </div>
              </div>

              <p className="text-xs text-ink-subtle leading-relaxed">
                Because the wrapper runs only when a page explicitly calls <code className="font-mono text-ink-muted">confirm()</code> (never on scroll, click, layout, or network traffic), everyday browsing overhead on unaffected sites is literally <strong className="text-ink">zero</strong>.
              </p>
            </div>
          )}
        </section>

        <section className="bg-surface border border-line rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-ink">Custom prompt sandbox</h2>
            <p className="mt-1 text-xs text-ink-subtle">
              Simulate any domain and dialog string against your current rule set.
            </p>
          </div>

          <form onSubmit={handleSandboxSubmit} className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="sandbox-host" className="block text-xs font-medium text-ink-muted mb-1">
                  Page hostname
                </label>
                <input
                  id="sandbox-host"
                  type="text"
                  value={sandboxHost}
                  onChange={(e) => setSandboxHost(e.target.value)}
                  className="w-full px-3 py-1.5 text-xs font-mono bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                />
              </div>
              <div>
                <label htmlFor="sandbox-kind" className="block text-xs font-medium text-ink-muted mb-1">
                  Function
                </label>
                <select
                  id="sandbox-kind"
                  value={sandboxKind}
                  onChange={(e) => setSandboxKind(e.target.value as 'confirm' | 'alert')}
                  className="w-full px-3 py-1.5 text-xs bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                >
                  <option value="confirm">confirm()</option>
                  <option value="alert">alert()</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="sandbox-message" className="block text-xs font-medium text-ink-muted mb-1">
                Dialog message
              </label>
              <input
                id="sandbox-message"
                type="text"
                value={sandboxMessage}
                onChange={(e) => setSandboxMessage(e.target.value)}
                className="w-full px-3 py-1.5 text-xs bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  applyPreset(
                    'natashaskitchen.com',
                    'confirm',
                    'Please allow ads on this site. Click OK to learn more.'
                  )
                }
                className="px-2 py-1 text-xs text-ink-muted bg-surface-elevated border border-line hover:text-ink rounded transition-colors"
              >
                Adblock popup
              </button>
              <button
                type="button"
                onClick={() =>
                  applyPreset('natashaskitchen.com', 'confirm', 'Delete this comment?')
                }
                className="px-2 py-1 text-xs text-ink-muted bg-surface-elevated border border-line hover:text-ink rounded transition-colors"
              >
                Legit dialog
              </button>
              <button
                type="button"
                onClick={() =>
                  applyPreset('bank.example.com', 'confirm', 'Please allow ads on this site.')
                }
                className="px-2 py-1 text-xs text-ink-muted bg-surface-elevated border border-line hover:text-ink rounded transition-colors"
              >
                Unrelated host
              </button>
              <button
                type="submit"
                className="ml-auto px-3 py-1.5 text-xs font-semibold text-[#0b1417] bg-accent rounded-lg hover:bg-accent-bright whitespace-nowrap shrink-0"
              >
                Test prompt
              </button>
            </div>
          </form>

          <div className="pt-3 border-t border-line/60 text-xs space-y-1">
            <p className="font-semibold text-ink flex items-center gap-1.5">
              {sandboxResult.outcome === 'suppressed' ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-ok shrink-0" aria-hidden="true" />
                  Suppressed — returns <code className="font-mono text-ok">{sandboxResult.returnValue}</code>
                </>
              ) : sandboxResult.outcome === 'passthrough' ? (
                <>
                  <AlertCircle className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                  Allowed through — native dialog fires
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-ink-muted shrink-0" aria-hidden="true" />
                  Not injected — host outside manifest scope
                </>
              )}
            </p>
            <p className="text-ink-muted leading-relaxed">{sandboxResult.explanation}</p>
          </div>
        </section>
      </div>
    </div>
  );
}
