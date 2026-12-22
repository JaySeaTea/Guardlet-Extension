import { useState } from 'react';
import {
  CheckCircle2,
  GitBranch,
  RefreshCw,
  Trash2,
  Copy,
  Check,
  AlertCircle,
  Globe,
} from 'lucide-react';
import type { ExtensionConfig, ScriptletRule } from '../types/extension';
import { SAMPLE_POPUP_HOSTS } from '../data/defaults';
import {
  buildGitHubRawUrl,
  buildGitHubRepoUrl,
  getUniqueHosts,
  matchHost,
  normalizeDomain,
  validateGitHubConfig,
} from '../utils/extensionLogic';

interface PopupSyncViewProps {
  rules: ScriptletRule[];
  config: ExtensionConfig;
  onUpdateConfig: (config: ExtensionConfig) => void;
  onAddQuickRule: (host: string) => void;
  onRemoveHostRules: (host: string) => void;
}

export function PopupSyncView({
  rules,
  config,
  onUpdateConfig,
  onAddQuickRule,
  onRemoveHostRules,
}: PopupSyncViewProps) {
  const [simulatedHost, setSimulatedHost] = useState('allrecipes.com');
  const [popupFeedback, setPopupFeedback] = useState<{ kind: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [syncSimulated, setSyncSimulated] = useState<string | null>(null);

  const staticHosts = getUniqueHosts(rules);
  const normalizedSimHost = normalizeDomain(simulatedHost);
  const isAlreadyCovered = normalizedSimHost
    ? staticHosts.some((h) => matchHost(normalizedSimHost, h, config.includeSubdomains))
    : false;

  const popupAddedRules = rules.filter((r) => r.id.startsWith('popup-'));
  const githubValidation = validateGitHubConfig(config.github);
  const rawUrl = buildGitHubRawUrl(config.github);
  const repoUrl = buildGitHubRepoUrl(config.github) || 'https://github.com/<your-user>/guardlet-extension';
  const branch = config.github.branch.trim() || 'main';

  const setupCommands = [
    'git init',
    'git add .',
    'git commit -m "Initial Guardlet extension"',
    `git branch -M ${branch}`,
    `git remote add origin ${repoUrl}.git`,
    `git push -u origin ${branch}`,
  ].join('\n');

  const handleCopy = async (key: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1800);
    } catch {
      // Ignore clipboard denial
    }
  };

  const handleTogglePopupHost = () => {
    if (!normalizedSimHost || !normalizedSimHost.includes('.')) {
      setPopupFeedback({ kind: 'err', text: 'Enter a valid https:// hostname first.' });
      return;
    }
    if (isAlreadyCovered) {
      const popupRule = rules.find(
        (r) => r.id.startsWith('popup-') && normalizeDomain(r.hostPattern) === normalizedSimHost
      );
      if (popupRule) {
        onRemoveHostRules(normalizedSimHost);
        setPopupFeedback({
          kind: 'warn',
          text: `Removed ${normalizedSimHost} and unregistered its dynamic script.`,
        });
      }
      return;
    }
    onAddQuickRule(normalizedSimHost);
    setPopupFeedback({
      kind: 'ok',
      text: `Added ${normalizedSimHost}. Click Reload tab to apply at document_start.`,
    });
  };

  const handleSimulateSync = () => {
    if (githubValidation) {
      setSyncSimulated(githubValidation);
      return;
    }
    setSyncSimulated(`Configured to pull ${rawUrl} — ${rules.filter((r) => r.enabled).length} active rule(s) ready.`);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Toolbar Popup &amp; GitHub Sync</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Preview the on-demand Chrome popup for one-click domain rules and configure GitHub syncing so you never reload a ZIP again.
          </p>
        </div>

        <label className="inline-flex items-center gap-2.5 text-xs font-medium text-ink bg-surface border border-line rounded-lg px-3.5 py-2 cursor-pointer shrink-0">
          <input
            type="checkbox"
            checked={config.includePopup}
            onChange={(e) => onUpdateConfig({ ...config, includePopup: e.target.checked })}
            className="h-4 w-4 accent-[#7cc4ca] rounded"
          />
          Include toolbar popup in extension
        </label>
      </div>

      {!config.includePopup && (
        <div className="bg-warn-surface border border-warn-line rounded-xl p-4 text-xs text-warn flex items-center gap-2.5">
          <AlertCircle className="w-4 h-4 shrink-0" aria-hidden="true" />
          <span>
            Toolbar popup is currently excluded from <code className="font-mono">manifest.json</code> (pure zero-permission static mode). Enable the toggle above to include <code className="font-mono">popup.html</code>, <code className="font-mono">popup.js</code>, and dynamic registration.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-5 bg-surface border border-line rounded-xl p-6 space-y-5">
          <div>
            <h2 className="text-base font-semibold text-ink">Interactive popup preview</h2>
            <p className="mt-1 text-xs text-ink-muted">
              Simulates the exact 320px popup generated in <code className="font-mono text-ink">popup.html</code>. Runs only while open (0 MB RAM when closed).
            </p>
          </div>

          <div className="space-y-2">
            <label htmlFor="sim-host" className="block text-xs font-medium text-ink-muted">
              Simulate active browser tab
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Globe className="w-3.5 h-3.5 text-ink-subtle absolute left-3 top-1/2 -translate-y-1/2" aria-hidden="true" />
                <input
                  id="sim-host"
                  type="text"
                  value={simulatedHost}
                  onChange={(e) => {
                    setSimulatedHost(e.target.value);
                    setPopupFeedback(null);
                  }}
                  placeholder="example.com"
                  className="w-full pl-8 pr-3 py-1.5 text-xs font-mono bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                />
              </div>
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SAMPLE_POPUP_HOSTS.map((host) => (
                <button
                  key={host}
                  type="button"
                  onClick={() => {
                    setSimulatedHost(host);
                    setPopupFeedback(null);
                  }}
                  className={`px-2 py-1 text-xs font-mono rounded border transition-colors ${
                    normalizedSimHost === host
                      ? 'bg-accent-surface border-accent-line text-accent'
                      : 'bg-surface-elevated border-line text-ink-muted hover:text-ink'
                  }`}
                >
                  {host}
                </button>
              ))}
            </div>
          </div>

          {/* Realistic Chrome MV3 Toolbar Popup Mock */}
          <div className="mx-auto w-full max-w-[320px] bg-canvas border border-line-strong rounded-xl p-3.5 space-y-3 shadow-lg shadow-black/40">
            <div className="flex items-baseline justify-between pb-2.5 border-b border-line">
              <span className="text-sm font-semibold tracking-tight text-ink">Guardlet</span>
              <span className="text-[11px] font-mono text-ink-subtle">v{config.version}</span>
            </div>

            <div className="bg-surface border border-line rounded-lg p-3 space-y-2">
              <p className="text-[11px] font-medium text-ink-muted">Current site</p>
              <p className="text-xs font-mono font-semibold text-ink break-words">
                {normalizedSimHost || 'Unsupported page'}
              </p>
              <p
                className={`text-xs ${
                  isAlreadyCovered ? 'text-ok' : normalizedSimHost ? 'text-warn' : 'text-ink-subtle'
                }`}
              >
                {!normalizedSimHost
                  ? 'Open an https:// site to add it.'
                  : isAlreadyCovered
                    ? 'Protected by active rule'
                    : 'Not yet covered by Guardlet'}
              </p>
              <button
                type="button"
                disabled={
                  !normalizedSimHost ||
                  (isAlreadyCovered &&
                    !popupAddedRules.some((r) => normalizeDomain(r.hostPattern) === normalizedSimHost))
                }
                onClick={handleTogglePopupHost}
                className={`w-full py-2 px-3 rounded-lg text-xs font-semibold transition-colors disabled:opacity-45 disabled:cursor-not-allowed ${
                  isAlreadyCovered
                    ? 'bg-surface-elevated border border-line-strong text-ink hover:border-err-line hover:text-err'
                    : 'bg-accent text-[#0b1417] hover:bg-accent-bright'
                }`}
              >
                {isAlreadyCovered
                  ? popupAddedRules.some((r) => normalizeDomain(r.hostPattern) === normalizedSimHost)
                    ? 'Remove domain'
                    : 'Built-in rule active'
                  : 'Add domain'}
              </button>
              {popupFeedback && (
                <p
                  className={`text-[11px] leading-snug ${
                    popupFeedback.kind === 'ok'
                      ? 'text-ok'
                      : popupFeedback.kind === 'warn'
                        ? 'text-warn'
                        : 'text-err'
                  }`}
                >
                  {popupFeedback.text}
                </p>
              )}
            </div>

            <div className="pt-2 border-t border-line space-y-1.5">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-ink-muted font-medium">Added via popup</span>
                <span className="font-mono text-accent tabular-nums">{popupAddedRules.length}</span>
              </div>
              {popupAddedRules.length === 0 ? (
                <p className="text-[11px] text-ink-subtle py-1">No popup-added domains yet</p>
              ) : (
                <ul className="space-y-1">
                  {popupAddedRules.map((rule) => (
                    <li
                      key={rule.id}
                      className="flex items-center justify-between gap-2 px-2 py-1 rounded bg-surface border border-line text-[11px] font-mono text-ink"
                    >
                      <span className="truncate">{rule.hostPattern}</span>
                      <button
                        type="button"
                        onClick={() => onRemoveHostRules(rule.hostPattern)}
                        aria-label={`Remove popup domain ${rule.hostPattern}`}
                        className="text-ink-subtle hover:text-err shrink-0"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div className="pt-2 border-t border-line space-y-1.5">
              <p className="text-[11px] font-medium text-ink-muted">GitHub raw rules.json URL</p>
              <p className="px-2 py-1.5 rounded bg-surface-elevated border border-line font-mono text-[10px] text-ink-muted truncate">
                {rawUrl || 'Configure GitHub repo on the right →'}
              </p>
              <button
                type="button"
                onClick={handleSimulateSync}
                className="w-full inline-flex items-center justify-center gap-1.5 py-1.5 px-3 rounded-lg bg-accent-surface border border-accent-line text-accent text-xs font-medium hover:bg-[#20363b] transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
                Sync from GitHub
              </button>
              {syncSimulated && (
                <p className="text-[11px] text-ink-muted leading-snug">{syncSimulated}</p>
              )}
            </div>
          </div>

          <p className="text-xs text-ink-subtle leading-relaxed">
            How it stays worker-free: Chrome’s <code className="font-mono text-ink-muted">chrome.scripting.registerContentScripts()</code> with <code className="font-mono text-ink-muted">persistAcrossSessions: true</code> keeps added domains active across restarts without any background script running.
          </p>
        </section>

        <section className="xl:col-span-7 space-y-6">
          <div className="bg-surface border border-line rounded-xl p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="text-base font-semibold text-ink flex items-center gap-2">
                  <GitBranch className="w-4 h-4 text-accent" aria-hidden="true" />
                  GitHub repository sync settings
                </h2>
                <p className="mt-1 text-xs text-ink-muted">
                  Keep your extension folder as a git clone so updates take one <code className="font-mono text-ink">./sync.sh</code> command or one click inside the popup.
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="gh-owner" className="block text-xs font-medium text-ink-muted mb-1.5">
                  GitHub username or org
                </label>
                <input
                  id="gh-owner"
                  type="text"
                  value={config.github.owner}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      github: { ...config.github, owner: e.target.value },
                    })
                  }
                  placeholder="e.g. jctolliver"
                  className="w-full px-3 py-2 text-sm font-mono bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                />
              </div>

              <div>
                <label htmlFor="gh-repo" className="block text-xs font-medium text-ink-muted mb-1.5">
                  Repository name
                </label>
                <input
                  id="gh-repo"
                  type="text"
                  value={config.github.repo}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      github: { ...config.github, repo: e.target.value },
                    })
                  }
                  placeholder="guardlet-extension"
                  className="w-full px-3 py-2 text-sm font-mono bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                />
              </div>

              <div>
                <label htmlFor="gh-branch" className="block text-xs font-medium text-ink-muted mb-1.5">
                  Branch
                </label>
                <input
                  id="gh-branch"
                  type="text"
                  value={config.github.branch}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      github: { ...config.github, branch: e.target.value },
                    })
                  }
                  placeholder="main"
                  className="w-full px-3 py-2 text-sm font-mono bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                />
              </div>

              <div>
                <label htmlFor="gh-path" className="block text-xs font-medium text-ink-muted mb-1.5">
                  Rules file path
                </label>
                <input
                  id="gh-path"
                  type="text"
                  value={config.github.rulesPath}
                  onChange={(e) =>
                    onUpdateConfig({
                      ...config,
                      github: { ...config.github, rulesPath: e.target.value },
                    })
                  }
                  placeholder="rules.json"
                  className="w-full px-3 py-2 text-sm font-mono bg-surface-elevated border border-line rounded-lg text-ink focus:outline-none focus:border-accent"
                />
              </div>
            </div>

            <label className="flex items-start justify-between gap-4 pt-2 cursor-pointer">
              <span>
                <span className="block text-xs font-medium text-ink">Pre-fill raw GitHub URL inside popup.html</span>
                <span className="block text-xs text-ink-subtle mt-0.5">
                  Embeds your public <code className="font-mono">raw.githubusercontent.com</code> URL so Sync works immediately after loading unpacked.
                </span>
              </span>
              <input
                type="checkbox"
                checked={config.github.autoIncludeRepoUrlInPopup}
                onChange={(e) =>
                  onUpdateConfig({
                    ...config,
                    github: { ...config.github, autoIncludeRepoUrlInPopup: e.target.checked },
                  })
                }
                className="mt-0.5 h-4 w-4 accent-[#7cc4ca] rounded"
              />
            </label>

            <div className="pt-3 border-t border-line flex items-center gap-2 text-xs">
              {githubValidation ? (
                <>
                  <AlertCircle className="w-4 h-4 text-warn shrink-0" aria-hidden="true" />
                  <span className="text-ink-muted">{githubValidation}</span>
                </>
              ) : (
                <>
                  <CheckCircle2 className="w-4 h-4 text-ok shrink-0" aria-hidden="true" />
                  <span className="text-ink-muted truncate">
                    Raw URL ready: <code className="font-mono text-ink">{rawUrl}</code>
                  </span>
                </>
              )}
            </div>
          </div>

          <div className="bg-surface border border-line rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-ink">One-time local repo setup</h2>
                <p className="mt-0.5 text-xs text-ink-muted">
                  Run once inside your unzipped Guardlet folder, then push updates from any machine.
                </p>
              </div>
              <button
                type="button"
                onClick={() => handleCopy('setup', setupCommands)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium bg-surface-elevated border border-line rounded-lg text-ink hover:border-line-strong whitespace-nowrap shrink-0"
              >
                {copiedKey === 'setup' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                    Copied
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-ink-muted" aria-hidden="true" />
                    Copy commands
                  </>
                )}
              </button>
            </div>

            <pre className="p-4 rounded-lg bg-canvas border border-line text-xs font-mono text-ink leading-relaxed overflow-x-auto">
              <code>{setupCommands}</code>
            </pre>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1 text-xs">
              <div className="space-y-1">
                <p className="font-semibold text-ink">Option A · Local Git Pull</p>
                <p className="text-ink-muted leading-relaxed">
                  Run <code className="font-mono text-ink">./sync.sh</code> (macOS/Linux) or <code className="font-mono text-ink">.\sync.ps1</code> (Windows), then click Reload in <code className="font-mono text-ink">chrome://extensions</code>. Never download a ZIP again.
                </p>
              </div>
              <div className="space-y-1">
                <p className="font-semibold text-ink">Option B · In-Popup Sync</p>
                <p className="text-ink-muted leading-relaxed">
                  Edit <code className="font-mono text-ink">{config.github.rulesPath || 'rules.json'}</code> directly on GitHub, click the toolbar icon, and press <strong>Sync from GitHub</strong> to pull new domains live.
                </p>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
