import { useState, type FormEvent } from 'react';
import { Plus, Trash2, CheckCircle2, XCircle, Search, RotateCcw, Shield, X } from 'lucide-react';
import type { ExtensionConfig, MatchMode, RuleKind, ScriptletRule } from '../types/extension';
import { DEFAULT_BLOCKED_LOADER_DOMAINS, SAMPLE_PIHOLE_DOMAINS } from '../data/defaults';
import { normalizeDomain, validatePiholeRegex, validateRulePattern } from '../utils/extensionLogic';

interface RulesViewProps {
  rules: ScriptletRule[];
  config: ExtensionConfig;
  onUpdateRules: (rules: ScriptletRule[]) => void;
  onUpdateConfig: (config: ExtensionConfig) => void;
  onResetDefaults: () => void;
}

export function RulesView({
  rules,
  config,
  onUpdateRules,
  onUpdateConfig,
  onResetDefaults,
}: RulesViewProps) {
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'enabled' | 'disabled'>('all');
  const [showForm, setShowForm] = useState(false);

  const [label, setLabel] = useState('');
  const [hostPattern, setHostPattern] = useState('');
  const [kind, setKind] = useState<RuleKind>('confirm');
  const [matchMode, setMatchMode] = useState<MatchMode>('contains');
  const [pattern, setPattern] = useState('');
  const [returnValue, setReturnValue] = useState(false);
  const [flagName, setFlagName] = useState('canRunAds');
  const [flagValue, setFlagValue] = useState(true);
  const [piholeRegex, setPiholeRegex] = useState('(\\.|^)content-loader\\.com$');
  const [formError, setFormError] = useState<string | null>(null);

  const [testRegex, setTestRegex] = useState('(\\.|^)content-loader\\.com$');
  const [testDomain, setTestDomain] = useState('cdn.content-loader.com');
  const [newLoaderDomain, setNewLoaderDomain] = useState('');
  const [loaderDomainError, setLoaderDomainError] = useState<string | null>(null);

  const handleAddLoaderDomain = (e: FormEvent) => {
    e.preventDefault();
    const clean = normalizeDomain(newLoaderDomain);
    if (!clean || !clean.includes('.')) {
      setLoaderDomainError('Enter a valid domain such as ad-loader.example.');
      return;
    }
    if (config.loaderDefense.blockedLoaderDomains.includes(clean)) {
      setLoaderDomainError(`${clean} is already in the list.`);
      return;
    }
    onUpdateConfig({
      ...config,
      loaderDefense: {
        ...config.loaderDefense,
        blockedLoaderDomains: [...config.loaderDefense.blockedLoaderDomains, clean],
      },
    });
    setNewLoaderDomain('');
    setLoaderDomainError(null);
  };

  const handleRemoveLoaderDomain = (domain: string) => {
    onUpdateConfig({
      ...config,
      loaderDefense: {
        ...config.loaderDefense,
        blockedLoaderDomains: config.loaderDefense.blockedLoaderDomains.filter((d) => d !== domain),
      },
    });
  };

  const filteredRules = rules.filter((rule) => {
    if (filterMode === 'enabled' && !rule.enabled) return false;
    if (filterMode === 'disabled' && rule.enabled) return false;
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      rule.label.toLowerCase().includes(q) ||
      rule.hostPattern.toLowerCase().includes(q) ||
      rule.pattern.toLowerCase().includes(q) ||
      (rule.piholeRegex ?? '').toLowerCase().includes(q)
    );
  });

  const handleToggleRule = (id: string) => {
    onUpdateRules(
      rules.map((r) => (r.id === id ? { ...r, enabled: !r.enabled } : r))
    );
  };

  const handleDeleteRule = (id: string) => {
    onUpdateRules(rules.filter((r) => r.id !== id));
  };

  const handleAddRule = (e: FormEvent) => {
    e.preventDefault();
    const cleanedHost = normalizeDomain(hostPattern);
    if (!label.trim()) {
      setFormError('Give this rule a short, descriptive name.');
      return;
    }
    if (!cleanedHost || !cleanedHost.includes('.')) {
      setFormError('Enter a valid domain such as example.com.');
      return;
    }
    const validationError = validateRulePattern({
      kind,
      matchMode,
      pattern: kind === 'globalFlag' ? flagName : pattern,
      flagName: kind === 'globalFlag' ? flagName : undefined,
    });
    if (validationError) {
      setFormError(validationError);
      return;
    }

    const newRule: ScriptletRule = {
      id: `rule-${Date.now().toString(36)}`,
      label: label.trim(),
      hostPattern: cleanedHost,
      kind,
      matchMode: kind === 'globalFlag' ? 'contains' : matchMode,
      pattern: kind === 'globalFlag' ? flagName.trim() : pattern.trim(),
      returnValue: kind === 'alert' ? true : kind === 'globalFlag' ? flagValue : returnValue,
      flagName: kind === 'globalFlag' ? flagName.trim() : undefined,
      flagValue: kind === 'globalFlag' ? flagValue : undefined,
      piholeRegex: piholeRegex.trim() || undefined,
      enabled: true,
      createdAt: new Date().toISOString().slice(0, 10),
    };

    onUpdateRules([newRule, ...rules]);
    setLabel('');
    setHostPattern('');
    setPattern('');
    setFormError(null);
    setShowForm(false);
  };

  const piholeResult = validatePiholeRegex(testRegex, testDomain);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Scriptlet Rules</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Configure the exact domains and message patterns injected into <code className="font-mono text-xs text-ink">manifest.json</code>, <code className="font-mono text-xs text-ink">inject.js</code>, and <code className="font-mono text-xs text-ink">rules.json</code>.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onResetDefaults}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-line-strong bg-surface text-xs font-medium text-ink-muted hover:text-ink hover:bg-surface-elevated transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            Reset defaults
          </button>
          <button
            type="button"
            onClick={() => {
              setShowForm((prev) => !prev);
              setFormError(null);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent text-[#0b1417] text-xs font-semibold hover:bg-accent-bright transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Plus className="w-3.5 h-3.5" aria-hidden="true" />
            {showForm ? 'Close form' : 'Add rule'}
          </button>
        </div>
      </div>

      {showForm && (
        <form
          onSubmit={handleAddRule}
          className="bg-surface border border-line rounded-xl p-6 space-y-4"
        >
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-base font-semibold text-ink">New scriptlet rule</h2>
            <p className="text-xs text-ink-subtle">Added directly to manifest.json, inject.js, and rules.json</p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label htmlFor="rule-label" className="block text-xs font-medium text-ink-muted mb-1.5">
                Rule name
              </label>
              <input
                id="rule-label"
                type="text"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                placeholder="e.g. Recipe blog confirm popup"
                className="w-full px-3 py-2 text-sm bg-surface-elevated border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent"
              />
            </div>

            <div>
              <label htmlFor="rule-host" className="block text-xs font-medium text-ink-muted mb-1.5">
                Target domain
              </label>
              <input
                id="rule-host"
                type="text"
                value={hostPattern}
                onChange={(e) => setHostPattern(e.target.value)}
                placeholder="e.g. example-recipes.com"
                className="w-full px-3 py-2 text-sm font-mono bg-surface-elevated border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent"
              />
            </div>

            <div>
              <label htmlFor="rule-kind" className="block text-xs font-medium text-ink-muted mb-1.5">
                Hook type
              </label>
              <select
                id="rule-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as RuleKind)}
                className="w-full px-3 py-2 text-sm bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              >
                <option value="confirm">window.confirm() dialog</option>
                <option value="alert">window.alert() dialog</option>
                <option value="globalFlag">Global JS property shim (e.g. canRunAds)</option>
              </select>
            </div>

            {kind === 'globalFlag' ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="flag-name" className="block text-xs font-medium text-ink-muted mb-1.5">
                    Property name
                  </label>
                  <input
                    id="flag-name"
                    type="text"
                    value={flagName}
                    onChange={(e) => setFlagName(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                  />
                </div>
                <div>
                  <label htmlFor="flag-value" className="block text-xs font-medium text-ink-muted mb-1.5">
                    Locked value
                  </label>
                  <select
                    id="flag-value"
                    value={String(flagValue)}
                    onChange={(e) => setFlagValue(e.target.value === 'true')}
                    className="w-full px-3 py-2 text-sm bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                  >
                    <option value="true">true</option>
                    <option value="false">false</option>
                  </select>
                </div>
              </div>
            ) : (
              <div>
                <label htmlFor="rule-match-mode" className="block text-xs font-medium text-ink-muted mb-1.5">
                  Match method
                </label>
                <select
                  id="rule-match-mode"
                  value={matchMode}
                  onChange={(e) => setMatchMode(e.target.value as MatchMode)}
                  className="w-full px-3 py-2 text-sm bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                >
                  <option value="contains">Contains text (case-insensitive)</option>
                  <option value="regex">Regular expression (case-insensitive)</option>
                </select>
              </div>
            )}

            {kind !== 'globalFlag' && (
              <div className="md:col-span-2">
                <label htmlFor="rule-pattern" className="block text-xs font-medium text-ink-muted mb-1.5">
                  Message match pattern
                </label>
                <input
                  id="rule-pattern"
                  type="text"
                  value={pattern}
                  onChange={(e) => setPattern(e.target.value)}
                  placeholder={
                    matchMode === 'regex'
                      ? 'e.g. (disable|pause).{0,20}ad\\s*block'
                      : 'e.g. Please disable your ad blocker'
                  }
                  className="w-full px-3 py-2 text-sm font-mono bg-surface-elevated border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent"
                />
              </div>
            )}

            {kind === 'confirm' && (
              <div>
                <label htmlFor="rule-return" className="block text-xs font-medium text-ink-muted mb-1.5">
                  Silent return value
                </label>
                <select
                  id="rule-return"
                  value={String(returnValue)}
                  onChange={(e) => setReturnValue(e.target.value === 'true')}
                  className="w-full px-3 py-2 text-sm bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                >
                  <option value="false">false (same as clicking Cancel)</option>
                  <option value="true">true (same as clicking OK)</option>
                </select>
              </div>
            )}

            <div className={kind === 'confirm' ? '' : 'md:col-span-2'}>
              <label htmlFor="rule-pihole" className="block text-xs font-medium text-ink-muted mb-1.5">
                Associated Pi-hole regex (optional reference)
              </label>
              <input
                id="rule-pihole"
                type="text"
                value={piholeRegex}
                onChange={(e) => setPiholeRegex(e.target.value)}
                placeholder="(\.|^)content-loader\.com$"
                className="w-full px-3 py-2 text-sm font-mono bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              />
            </div>
          </div>

          {formError && (
            <p role="alert" className="text-xs font-medium text-err flex items-center gap-1.5">
              <XCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setShowForm(false);
                setFormError(null);
              }}
              className="px-3.5 py-2 text-xs font-medium text-ink-muted border border-line-strong rounded-lg hover:bg-surface-elevated hover:text-ink"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold text-[#0b1417] bg-accent rounded-lg hover:bg-accent-bright"
            >
              Save rule
            </button>
          </div>
        </form>
      )}

      <div className="bg-surface border border-line rounded-xl overflow-hidden">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-5 py-4 border-b border-line">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
            <input
              type="text"
              aria-label="Filter rules"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search host, name, or pattern..."
              className="w-full pl-9 pr-3 py-1.5 text-sm bg-surface-elevated border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-canvas border border-line rounded-lg self-start sm:self-auto" role="group" aria-label="Rule status filter">
            {(['all', 'enabled', 'disabled'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => setFilterMode(mode)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  filterMode === mode
                    ? 'bg-surface-elevated text-ink'
                    : 'text-ink-subtle hover:text-ink'
                }`}
              >
                {mode === 'all' ? 'All' : mode === 'enabled' ? 'Enabled' : 'Disabled'}
              </button>
            ))}
          </div>
        </div>

        {filteredRules.length === 0 ? (
          <div className="p-10 text-center">
            <p className="text-sm font-medium text-ink">No matching rules</p>
            <p className="mt-1 text-xs text-ink-subtle">
              Try clearing your filter or add a new domain scriptlet rule.
            </p>
          </div>
        ) : (
          <>
            <div className="md:hidden divide-y divide-line">
              {filteredRules.map((rule) => (
                <div key={rule.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-ink">{rule.label}</p>
                      <p className="text-xs font-mono text-ink-subtle mt-0.5 break-words">{rule.hostPattern}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteRule(rule.id)}
                      aria-label={`Delete rule "${rule.label}"`}
                      className="p-2 -mr-1 -mt-1 text-ink-subtle hover:text-err rounded-md hover:bg-err-surface transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>

                  {rule.notes && (
                    <p className="text-xs text-ink-muted leading-relaxed">{rule.notes}</p>
                  )}

                  <div className="text-xs font-mono text-ink-muted bg-canvas border border-line rounded-lg px-3 py-2 space-y-1">
                    <p className="text-ink font-medium">
                      {rule.kind === 'globalFlag'
                        ? `window.${rule.flagName ?? rule.pattern} = ${String(rule.flagValue ?? rule.returnValue)}`
                        : `window.${rule.kind}() -> ${rule.kind === 'confirm' ? `return ${String(rule.returnValue)}` : 'suppress'}`}
                    </p>
                    <p className="text-ink-subtle break-words">
                      {rule.kind === 'globalFlag'
                        ? 'locked property'
                        : `${rule.matchMode}: "${rule.pattern}"`}
                    </p>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={rule.enabled}
                    aria-label={`Toggle rule "${rule.label}"`}
                    onClick={() => handleToggleRule(rule.id)}
                    className={`inline-flex items-center gap-1.5 text-xs font-medium rounded-md px-3 py-1.5 border transition-colors ${
                      rule.enabled
                        ? 'bg-ok-surface border-ok-line text-ok'
                        : 'bg-surface-elevated border-line text-ink-subtle hover:text-ink'
                    }`}
                  >
                    {rule.enabled ? (
                      <>
                        <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                        Active
                      </>
                    ) : (
                      'Paused'
                    )}
                  </button>
                </div>
              ))}
            </div>

            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-line bg-canvas/60 text-xs text-ink-subtle">
                    <th className="py-2.5 pl-5 pr-3 font-medium">Status</th>
                    <th className="py-2.5 px-3 font-medium">Rule</th>
                    <th className="py-2.5 px-3 font-medium">Host</th>
                    <th className="py-2.5 px-3 font-medium">Hook &amp; match</th>
                    <th className="py-2.5 px-3 font-medium">Action</th>
                    <th className="py-2.5 pl-3 pr-5 font-medium text-right">Remove</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line/60">
                  {filteredRules.map((rule) => (
                    <tr key={rule.id} className="hover:bg-surface-elevated/50 transition-colors align-top">
                      <td className="py-3.5 pl-5 pr-3 whitespace-nowrap">
                        <button
                          type="button"
                          role="switch"
                          aria-checked={rule.enabled}
                          aria-label={`Toggle rule "${rule.label}"`}
                          onClick={() => handleToggleRule(rule.id)}
                          className={`inline-flex items-center gap-1.5 text-xs font-medium rounded-md px-2 py-1 border transition-colors ${
                            rule.enabled
                              ? 'bg-ok-surface border-ok-line text-ok'
                              : 'bg-surface-elevated border-line text-ink-subtle hover:text-ink'
                          }`}
                        >
                          {rule.enabled ? (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" />
                              Active
                            </>
                          ) : (
                            'Paused'
                          )}
                        </button>
                      </td>
                      <td className="py-3.5 px-3 min-w-[200px]">
                        <p className="font-medium text-ink">{rule.label}</p>
                        {rule.notes && (
                          <p className="mt-0.5 text-xs text-ink-subtle max-w-xs leading-relaxed">
                            {rule.notes}
                          </p>
                        )}
                      </td>
                      <td className="py-3.5 px-3 font-mono text-xs text-ink whitespace-nowrap">
                        {rule.hostPattern}
                      </td>
                      <td className="py-3.5 px-3">
                        <p className="font-mono text-xs text-ink">
                          {rule.kind === 'globalFlag'
                            ? `window.${rule.flagName ?? rule.pattern}`
                            : `window.${rule.kind}()`}
                        </p>
                        <p className="mt-0.5 font-mono text-xs text-ink-subtle break-words max-w-[280px]">
                          {rule.kind === 'globalFlag'
                            ? `locked property`
                            : `${rule.matchMode}: "${rule.pattern}"`}
                        </p>
                      </td>
                      <td className="py-3.5 px-3 font-mono text-xs text-ink-muted whitespace-nowrap">
                        {rule.kind === 'confirm'
                          ? `return ${String(rule.returnValue)}`
                          : rule.kind === 'alert'
                            ? 'suppress'
                            : `= ${String(rule.flagValue ?? rule.returnValue)}`}
                      </td>
                      <td className="py-3.5 pl-3 pr-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleDeleteRule(rule.id)}
                          aria-label={`Delete rule "${rule.label}"`}
                          className="p-1.5 text-ink-subtle hover:text-err rounded-md hover:bg-err-surface transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </div>

      <section className="bg-surface border border-line rounded-xl p-6 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-ink flex items-center gap-2">
              <Shield className="w-4 h-4 text-accent" aria-hidden="true" />
              Proactive anti-loop defenses
            </h2>
            <p className="mt-1 text-xs text-ink-muted max-w-2xl leading-relaxed">
              Neutralizes the Ad-Shield cascade (<code className="font-mono text-ink">addLightScripts → onerror → cdn.js → error-report.com negotiate_fail</code>) inside <code className="font-mono text-ink">MAIN</code> world at <code className="font-mono text-ink">document_start</code> so the 20-second screen blank never triggers. Applied to both static rules and popup-added domains.
            </p>
          </div>
          <button
            type="button"
            onClick={() =>
              onUpdateConfig({
                ...config,
                loaderDefense: {
                  ...config.loaderDefense,
                  blockedLoaderDomains: DEFAULT_BLOCKED_LOADER_DOMAINS,
                },
              })
            }
            className="text-xs font-medium text-ink-muted hover:text-ink border border-line-strong bg-surface-elevated rounded-lg px-3 py-1.5 whitespace-nowrap shrink-0 self-start"
          >
            Restore loader list
          </button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <label className="flex items-start justify-between gap-3 p-4 rounded-lg bg-canvas/70 border border-line cursor-pointer">
            <span>
              <span className="block text-xs font-semibold text-ink">Defuse &lt;script&gt; onerror</span>
              <span className="block text-xs text-ink-subtle mt-1 leading-relaxed">
                Blocks <code className="font-mono text-ink-muted">src</code> / <code className="font-mono text-ink-muted">setAttribute</code> on listed loader domains and fires a synthetic <code className="font-mono text-ink-muted">load</code> event before DNS errors occur.
              </span>
            </span>
            <input
              type="checkbox"
              checked={config.loaderDefense.defuseScriptOnerror}
              onChange={(e) =>
                onUpdateConfig({
                  ...config,
                  loaderDefense: {
                    ...config.loaderDefense,
                    defuseScriptOnerror: e.target.checked,
                  },
                })
              }
              className="mt-0.5 h-4 w-4 accent-[#7cc4ca] rounded shrink-0"
            />
          </label>

          <label className="flex items-start justify-between gap-3 p-4 rounded-lg bg-canvas/70 border border-line cursor-pointer">
            <span>
              <span className="block text-xs font-semibold text-ink">Spoof fetch() &amp; XHR</span>
              <span className="block text-xs text-ink-subtle mt-1 leading-relaxed">
                Resolves blocked telemetry and loader probes (such as <code className="font-mono text-ink-muted">negotiate_fail</code>) with synthetic HTTP <code className="font-mono text-ink-muted">200 OK</code>.
              </span>
            </span>
            <input
              type="checkbox"
              checked={config.loaderDefense.spoofFetchAndXhr}
              onChange={(e) =>
                onUpdateConfig({
                  ...config,
                  loaderDefense: {
                    ...config.loaderDefense,
                    spoofFetchAndXhr: e.target.checked,
                  },
                })
              }
              className="mt-0.5 h-4 w-4 accent-[#7cc4ca] rounded shrink-0"
            />
          </label>

          <label className="flex items-start justify-between gap-3 p-4 rounded-lg bg-canvas/70 border border-line cursor-pointer">
            <span>
              <span className="block text-xs font-semibold text-ink">Guard watchdog timers</span>
              <span className="block text-xs text-ink-subtle mt-1 leading-relaxed">
                Drops <code className="font-mono text-ink-muted">setTimeout</code>/<code className="font-mono text-ink-muted">setInterval</code> callbacks referencing anti-adblock markers while letting normal timers run.
              </span>
            </span>
            <input
              type="checkbox"
              checked={config.loaderDefense.guardWatchdogTimers}
              onChange={(e) =>
                onUpdateConfig({
                  ...config,
                  loaderDefense: {
                    ...config.loaderDefense,
                    guardWatchdogTimers: e.target.checked,
                  },
                })
              }
              className="mt-0.5 h-4 w-4 accent-[#7cc4ca] rounded shrink-0"
            />
          </label>
        </div>

        <div className="pt-4 border-t border-line space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <label htmlFor="loader-domain-input" className="text-xs font-medium text-ink-muted">
              Blocked loader &amp; telemetry domains ({config.loaderDefense.blockedLoaderDomains.length})
            </label>
            <form onSubmit={handleAddLoaderDomain} className="flex items-center gap-2">
              <input
                id="loader-domain-input"
                type="text"
                value={newLoaderDomain}
                onChange={(e) => {
                  setNewLoaderDomain(e.target.value);
                  if (loaderDomainError) setLoaderDomainError(null);
                }}
                placeholder="e.g. ad-recover.example"
                className="w-52 px-2.5 py-1.5 text-xs font-mono bg-surface-elevated border border-line rounded-lg text-ink placeholder:text-ink-subtle focus:outline-none focus:border-accent"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium text-accent bg-accent-surface border border-accent-line rounded-lg hover:bg-[#20363b] whitespace-nowrap shrink-0"
              >
                <Plus className="w-3.5 h-3.5" aria-hidden="true" />
                Add domain
              </button>
            </form>
          </div>

          {loaderDomainError && (
            <p role="alert" className="text-xs text-err">
              {loaderDomainError}
            </p>
          )}

          {config.loaderDefense.blockedLoaderDomains.length === 0 ? (
            <p className="text-xs text-warn">
              No loader domains listed — proactive fetch/script spoofing is currently inactive.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {config.loaderDefense.blockedLoaderDomains.map((domain) => (
                <div
                  key={domain}
                  className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-canvas border border-line text-xs font-mono text-ink"
                >
                  <span className="truncate">{domain}</span>
                  <button
                    type="button"
                    onClick={() => handleRemoveLoaderDomain(domain)}
                    aria-label={`Remove loader domain ${domain}`}
                    className="text-ink-subtle hover:text-err p-0.5 shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <section className="bg-surface border border-line rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-ink">Extension behavior options</h2>
            <p className="mt-1 text-xs text-ink-subtle">
              Keep every option lean so the generated scriptlet stays small with zero background worker.
            </p>
          </div>
          <div className="space-y-3 divide-y divide-line/60">
            <label className="flex items-start justify-between gap-4 pt-1 cursor-pointer">
              <span>
                <span className="block text-sm font-medium text-ink">Include subdomains</span>
                <span className="block text-xs text-ink-subtle mt-0.5">
                  Adds <code className="font-mono text-ink-muted">https://*.domain/*</code> alongside the apex domain in manifest.json.
                </span>
              </span>
              <input
                type="checkbox"
                checked={config.includeSubdomains}
                onChange={(e) => onUpdateConfig({ ...config, includeSubdomains: e.target.checked })}
                className="mt-1 h-4 w-4 accent-[#7cc4ca] rounded"
              />
            </label>
            <label className="flex items-start justify-between gap-4 pt-3 cursor-pointer">
              <span>
                <span className="block text-sm font-medium text-ink">Include toolbar popup menu</span>
                <span className="block text-xs text-ink-subtle mt-0.5">
                  Adds one-click <strong>Add domain</strong> and GitHub sync popup with zero background service worker.
                </span>
              </span>
              <input
                type="checkbox"
                checked={config.includePopup}
                onChange={(e) => onUpdateConfig({ ...config, includePopup: e.target.checked })}
                className="mt-1 h-4 w-4 accent-[#7cc4ca] rounded"
              />
            </label>
            <label className="flex items-start justify-between gap-4 pt-3 cursor-pointer">
              <span>
                <span className="block text-sm font-medium text-ink">Mask Function.prototype.toString()</span>
                <span className="block text-xs text-ink-subtle mt-0.5">
                  Makes wrapped <code className="font-mono text-ink-muted">confirm</code>/<code className="font-mono text-ink-muted">alert</code> report <code className="font-mono text-ink-muted">[native code]</code> if checked.
                </span>
              </span>
              <input
                type="checkbox"
                checked={config.maskToString}
                onChange={(e) => onUpdateConfig({ ...config, maskToString: e.target.checked })}
                className="mt-1 h-4 w-4 accent-[#7cc4ca] rounded"
              />
            </label>
            <label className="flex items-start justify-between gap-4 pt-3 cursor-pointer">
              <span>
                <span className="block text-sm font-medium text-ink">Console trace when suppressed</span>
                <span className="block text-xs text-ink-subtle mt-0.5">
                  Optional debugging aid emitting one <code className="font-mono text-ink-muted">console.info</code> line only when blocked.
                </span>
              </span>
              <input
                type="checkbox"
                checked={config.silentFallbackLog}
                onChange={(e) => onUpdateConfig({ ...config, silentFallbackLog: e.target.checked })}
                className="mt-1 h-4 w-4 accent-[#7cc4ca] rounded"
              />
            </label>
          </div>
        </section>

        <section className="bg-surface border border-line rounded-xl p-6 space-y-4">
          <div>
            <h2 className="text-base font-semibold text-ink">Pi-hole regex checker</h2>
            <p className="mt-1 text-xs text-ink-subtle">
              Verify your DNS-level Regex Deny rule matches subdomains cleanly without blocking unrelated domains.
            </p>
          </div>

          <div className="space-y-3">
            <div>
              <label htmlFor="pihole-regex" className="block text-xs font-medium text-ink-muted mb-1">
                Regex deny pattern
              </label>
              <input
                id="pihole-regex"
                type="text"
                value={testRegex}
                onChange={(e) => setTestRegex(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              />
            </div>

            <div>
              <label htmlFor="pihole-domain" className="block text-xs font-medium text-ink-muted mb-1">
                Sample domain to test
              </label>
              <input
                id="pihole-domain"
                type="text"
                value={testDomain}
                onChange={(e) => setTestDomain(e.target.value)}
                className="w-full px-3 py-2 text-xs font-mono bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_PIHOLE_DOMAINS.map((sample) => (
                <button
                  key={sample}
                  type="button"
                  onClick={() => setTestDomain(sample)}
                  className="px-2 py-1 text-xs font-mono text-ink-muted bg-surface-elevated border border-line hover:text-ink hover:border-line-strong rounded transition-colors"
                >
                  {sample}
                </button>
              ))}
            </div>

            <div className="pt-2 border-t border-line flex items-center gap-2 text-xs">
              {!piholeResult.valid ? (
                <>
                  <XCircle className="w-4 h-4 text-err shrink-0" aria-hidden="true" />
                  <span className="text-err">Invalid regex: {piholeResult.error}</span>
                </>
              ) : piholeResult.matches ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-ok shrink-0" aria-hidden="true" />
                  <span className="text-ink-muted">
                    Blocked by Pi-hole: <code className="font-mono font-medium text-ink">{piholeResult.normalizedDomain}</code> matches pattern.
                  </span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-ink-subtle shrink-0" aria-hidden="true" />
                  <span className="text-ink-subtle">
                    Allowed through: <code className="font-mono text-ink-muted">{piholeResult.normalizedDomain || '(empty)'}</code> does not match.
                  </span>
                </>
              )}
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
