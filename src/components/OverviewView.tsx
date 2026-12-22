import { useState } from 'react';
import { ArrowRight, Download, FlaskConical, ShieldCheck, AlertTriangle, PanelTop } from 'lucide-react';
import type { ExtensionConfig, GeneratedFile, IconConceptId, ScriptletRule, TestCaseResult } from '../types/extension';
import { getUniqueHosts } from '../utils/extensionLogic';
import { ICON_CONCEPTS, getIconConcept, getIconDataUrl } from '../utils/iconConcepts';
import type { NavSection } from './Sidebar';

interface OverviewViewProps {
  rules: ScriptletRule[];
  config: ExtensionConfig;
  files: GeneratedFile[];
  lastTestResults: TestCaseResult[] | null;
  selectedIcon: IconConceptId;
  onNavigate: (section: NavSection) => void;
  onRunTests: () => void;
  onDownloadZip: () => void;
}

export function OverviewView({
  rules,
  config,
  files,
  lastTestResults,
  selectedIcon,
  onNavigate,
  onRunTests,
  onDownloadZip,
}: OverviewViewProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const hosts = getUniqueHosts(rules);
  const injectMinFile = files.find((f) => f.filename === 'inject.min.js');
  const zipFiles = files.filter((f) => f.inZip);
  const extensionBytes = zipFiles.reduce((sum, f) => sum + f.bytes, 0);
  const passedCount = lastTestResults ? lastTestResults.filter((r) => r.passed).length : null;
  const activeRules = rules.filter((r) => r.enabled);

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-stretch">
        <section className="xl:col-span-7 bg-surface border border-line rounded-xl p-6 sm:p-8 flex flex-col justify-between">
          <div>
            <p className="text-xs font-medium text-amber">
              Pi-hole companion · Manifest V3 · Zero background worker
            </p>
            <h1 className="mt-2.5 text-2xl sm:text-3xl font-semibold tracking-tight text-ink [text-wrap:balance]">
              Stop Ad-Shield loops and confirm() popups without a heavy blocker
            </h1>
            <p className="mt-3 text-sm sm:text-base leading-relaxed text-ink-muted max-w-2xl">
              Your Pi-hole rule blocks <code className="font-mono text-xs sm:text-sm bg-surface-elevated border border-line px-1.5 py-0.5 rounded text-ink">(\.|^)content-loader\.com$</code> at DNS lookup. When the loader fails, Ad-Shield triggers <code className="font-mono text-xs sm:text-sm bg-surface-elevated border border-line px-1.5 py-0.5 rounded text-ink">onerror → negotiate_fail</code> and loops every 20 seconds. Guardlet runs proactive <code className="font-mono text-xs sm:text-sm bg-surface-elevated border border-line px-1.5 py-0.5 rounded text-ink">MAIN</code>-world scriptlets at <code className="font-mono text-xs sm:text-sm bg-surface-elevated border border-line px-1.5 py-0.5 rounded text-ink">document_start</code> to spoof those checks before the screen blanks.
            </p>
          </div>

          <div className="mt-6 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onDownloadZip}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber text-[#141006] text-sm font-semibold hover:bg-amber-bright transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
            >
              <Download className="w-4 h-4" aria-hidden="true" />
              Download Extension (.zip)
            </button>
            <button
              type="button"
              onClick={() => onNavigate('popup')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-line-strong bg-surface-elevated text-ink text-sm font-medium hover:border-ok-line hover:text-ok transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
            >
              <PanelTop className="w-4 h-4 text-ok" aria-hidden="true" />
              Popup &amp; Icons
            </button>
            <button
              type="button"
              onClick={() => {
                onRunTests();
                onNavigate('tests');
              }}
              className="inline-flex items-center gap-1.5 px-2 py-2 text-sm font-medium text-ok hover:text-accent-bright whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber rounded"
            >
              <FlaskConical className="w-4 h-4" aria-hidden="true" />
              Run tests
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </section>

        <figure className="xl:col-span-5 bg-surface border border-line rounded-xl p-6 flex flex-col justify-between">
          <div>
            <p className="text-sm font-semibold text-ink">Captured browser popup</p>
            <p className="text-xs text-ink-subtle mt-1">
              natashaskitchen.com · Triggered after DNS block of content-loader.com
            </p>
          </div>

          <div className="mt-4 rounded-xl overflow-hidden flex items-center justify-center">
            {imgFailed ? (
              <div className="p-6 text-left w-full text-ink bg-canvas border border-line rounded-xl">
                <p className="text-sm font-semibold">natashaskitchen.com says</p>
                <p className="text-xs text-ink-muted mt-2">
                  Please allow ads on this site. Click OK to learn more.
                </p>
              </div>
            ) : (
              <img
                src="/assets/aistudio/image_c36f491e.png"
                alt="Browser confirmation dialog from natashaskitchen.com reading: Please allow ads on this site. Click OK to learn more."
                referrerPolicy="no-referrer"
                onError={() => setImgFailed(true)}
                className="w-full h-auto object-cover rounded-xl border border-line"
              />
            )}
          </div>

          <figcaption className="mt-4 text-xs leading-relaxed text-ink-muted">
            Returning <code className="font-mono text-ink bg-surface-elevated border border-line px-1 py-0.5 rounded">false</code> mirrors clicking <strong>Cancel</strong> so the browser never navigates to the “learn more” whitelist prompt.
          </figcaption>
        </figure>
      </div>

      <section aria-label="Measured extension budget" className="grid grid-cols-2 lg:grid-cols-4 border border-line rounded-xl bg-surface divide-y lg:divide-y-0 lg:divide-x divide-line">
        <div className="p-5">
          <p className="text-xs text-ink-subtle">Total package size</p>
          <p className="mt-1.5 text-2xl font-semibold text-amber font-mono tabular-nums">
            {(extensionBytes / 1024).toFixed(2)} KB
          </p>
          <p className="mt-1 text-xs text-ink-subtle tabular-nums">
            {zipFiles.length} files · inject {(injectMinFile?.bytes ?? 0).toLocaleString()} B min
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-ink-subtle">Install permissions</p>
          <p className="mt-1.5 text-2xl font-semibold text-ink font-mono tabular-nums">
            {config.includePopup ? '3 scoped' : '0'}
          </p>
          <p className="mt-1 text-xs text-ink-subtle">
            {config.includePopup ? 'activeTab, scripting, storage' : 'No tabs, storage, or webRequest'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-ink-subtle">Active domains</p>
          <p className="mt-1.5 text-2xl font-semibold text-ink font-mono tabular-nums">
            {hosts.length}
          </p>
          <p className="mt-1 text-xs text-ink-subtle truncate">
            {hosts.length > 0 ? hosts.join(', ') : 'No hosts enabled'}
          </p>
        </div>
        <div className="p-5">
          <p className="text-xs text-ink-subtle">Background worker</p>
          <p className="mt-1.5 text-2xl font-semibold text-ok font-mono tabular-nums">
            None
          </p>
          <p className="mt-1 text-xs text-ink-subtle tabular-nums">
            {passedCount !== null
              ? `${passedCount} of ${lastTestResults?.length} tests passed`
              : `${activeRules.length} active scriptlet rule${activeRules.length === 1 ? '' : 's'}`}
          </p>
        </div>
      </section>

      <section className="bg-surface border border-line rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-amber">New toolbar icon drafts</p>
          <p className="text-sm font-semibold text-ink">
            Four custom icons to replace Chrome’s gray “G”
          </p>
          <p className="text-xs text-ink-muted">
            Currently selected: <strong className="text-ink">{getIconConcept(selectedIcon).name}</strong> · Preview all four on light and dark Chrome toolbars.
          </p>
        </div>
        <div className="flex items-center gap-4 shrink-0">
          <div className="flex items-center gap-2">
            {ICON_CONCEPTS.map((concept) => {
              const isSelected = concept.id === selectedIcon;
              return (
                <img
                  key={concept.id}
                  src={getIconDataUrl(concept.id)}
                  alt={concept.name}
                  title={concept.name}
                  width={36}
                  height={36}
                  className={`w-9 h-9 rounded-lg border transition-colors ${
                    isSelected ? 'border-amber ring-1 ring-amber/50' : 'border-line opacity-80'
                  }`}
                />
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => onNavigate('popup')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-amber-line bg-amber-surface text-xs font-semibold text-amber hover:bg-[#352912] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            Choose icon
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-surface border border-line rounded-xl p-6">
          <h2 className="text-base font-semibold text-ink">How the popup &amp; GitHub sync stay worker-free</h2>
          <ol className="mt-4 space-y-4 text-sm text-ink-muted">
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-amber tabular-nums pt-0.5">01</span>
              <div>
                <p className="font-medium text-ink">On-demand toolbar popup (0 MB RAM idle)</p>
                <p className="mt-0.5">Clicking the icon opens <code className="font-mono text-xs text-ink">popup.html</code> only for that moment. One click on <strong>Add domain</strong> asks Chrome for permission on that single host and saves it via <code className="font-mono text-xs text-ink">registerContentScripts()</code>.</p>
              </div>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-amber tabular-nums pt-0.5">02</span>
              <div>
                <p className="font-medium text-ink">Local repo updates without a new ZIP</p>
                <p className="mt-0.5">Point your local extension folder at GitHub once. Run <code className="font-mono text-xs text-ink">git pull</code> (or <code className="font-mono text-xs text-ink">./sync.sh</code> / <code className="font-mono text-xs text-ink">.\sync.ps1</code>) and click <strong>Reload</strong> in <code className="font-mono text-xs text-ink">chrome://extensions</code>.</p>
              </div>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-amber tabular-nums pt-0.5">03</span>
              <div>
                <p className="font-medium text-ink">No background service worker needed</p>
                <p className="mt-0.5">MV3 service workers cannot alter page JS <code className="font-mono text-xs text-ink">onerror</code> handlers or spoof response bodies. Proactive <code className="font-mono text-xs text-ink">MAIN</code>-world scriptlets stop the cascade directly while Pi-hole keeps DNS blocking fast across your network.</p>
              </div>
            </li>
          </ol>
        </div>

        <div className="bg-surface border border-line rounded-xl p-6">
          <h2 className="text-base font-semibold text-ink">Zero-bloat comparison</h2>
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-line text-xs text-ink-subtle">
                  <th className="py-2 pr-4 font-medium">Property</th>
                  <th className="py-2 px-3 font-medium">Full blocker</th>
                  <th className="py-2 pl-3 font-semibold text-amber">Guardlet MV3</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/60 text-ink-muted">
                <tr>
                  <td className="py-2.5 pr-4 text-ink font-medium">Network filtering</td>
                  <td className="py-2.5 px-3 text-ink-subtle">50k–250k rules</td>
                  <td className="py-2.5 pl-3 text-ink">Delegated to Pi-hole</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-ink font-medium">Service worker</td>
                  <td className="py-2.5 px-3 text-ink-subtle">Persistent / event-driven</td>
                  <td className="py-2.5 pl-3 text-ok">None</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-ink font-medium">Install host access</td>
                  <td className="py-2.5 px-3 text-ink-subtle">All websites</td>
                  <td className="py-2.5 pl-3 font-mono text-xs text-ink">
                    {hosts.length} explicit domain{hosts.length === 1 ? '' : 's'}
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-ink font-medium">Add new sites</td>
                  <td className="py-2.5 px-3 text-ink-subtle">Filter list updates</td>
                  <td className="py-2.5 pl-3 text-ink">1-click toolbar popup</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-ink font-medium">Rule updates</td>
                  <td className="py-2.5 px-3 text-ink-subtle">Background polling</td>
                  <td className="py-2.5 pl-3 text-ink">GitHub pull / raw sync</td>
                </tr>
                <tr>
                  <td className="py-2.5 pr-4 text-ink font-medium">Runtime overhead</td>
                  <td className="py-2.5 px-3 text-ink-subtle">CSS + DOM + DNR</td>
                  <td className="py-2.5 pl-3 text-ink">Scoped loader &amp; dialog hooks</td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="mt-4 flex items-center gap-2 text-xs text-ink-muted">
            {config.includeSubdomains ? (
              <>
                <ShieldCheck className="w-4 h-4 text-ok shrink-0" aria-hidden="true" />
                <span>Subdomain matching is enabled for <code className="font-mono text-ink">*.host</code> variants.</span>
              </>
            ) : (
              <>
                <AlertTriangle className="w-4 h-4 text-warn shrink-0" aria-hidden="true" />
                <span>Exact hostname matching only — <code className="font-mono text-ink">www.</code> subdomains will be skipped.</span>
              </>
            )}
          </div>
        </div>
      </section>
    </div>
  );
}
