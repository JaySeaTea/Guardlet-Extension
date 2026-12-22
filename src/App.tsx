import { useEffect, useMemo, useState } from 'react';
import { Download, FlaskConical, Menu } from 'lucide-react';
import { DEFAULT_CONFIG, INITIAL_RULES, TEST_CASES } from './data/defaults';
import type {
  BenchmarkResult,
  ExtensionConfig,
  ScriptletRule,
  TestCaseResult,
} from './types/extension';
import { buildGeneratedFiles, getUniqueHosts, normalizeDomain } from './utils/extensionLogic';
import { runAllTestCases, runOverheadBenchmark } from './utils/scriptletRunner';
import { triggerZipDownload } from './utils/zip';
import { Sidebar, type NavSection } from './components/Sidebar';
import { OverviewView } from './components/OverviewView';
import { RulesView } from './components/RulesView';
import { PopupSyncView } from './components/PopupSyncView';
import { TestSuiteView } from './components/TestSuiteView';
import { ExportView } from './components/ExportView';

const STORAGE_RULES_KEY = 'guardlet_rules_v1';
const STORAGE_CONFIG_KEY = 'guardlet_config_v2';

const SECTION_TITLES: Record<NavSection, string> = {
  overview: 'Overview',
  rules: 'Rules',
  popup: 'Popup & Sync',
  tests: 'Test Suite',
  export: 'Export Extension',
};

function loadStoredRules(): ScriptletRule[] {
  try {
    const raw = localStorage.getItem(STORAGE_RULES_KEY);
    if (!raw) return INITIAL_RULES;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed;
    }
  } catch {
    // Fallback to initial rules
  }
  return INITIAL_RULES;
}

function loadStoredConfig(): ExtensionConfig {
  try {
    const raw = localStorage.getItem(STORAGE_CONFIG_KEY);
    if (!raw) return DEFAULT_CONFIG;
    const parsed = JSON.parse(raw);
    const rawDomains = parsed?.loaderDefense?.blockedLoaderDomains;
    return {
      ...DEFAULT_CONFIG,
      ...parsed,
      loaderDefense: {
        ...DEFAULT_CONFIG.loaderDefense,
        ...(parsed?.loaderDefense ?? {}),
        blockedLoaderDomains:
          Array.isArray(rawDomains) && rawDomains.length > 0
            ? rawDomains
            : DEFAULT_CONFIG.loaderDefense.blockedLoaderDomains,
      },
      github: {
        ...DEFAULT_CONFIG.github,
        ...(parsed?.github ?? {}),
      },
    };
  } catch {
    return DEFAULT_CONFIG;
  }
}

export default function App() {
  const [activeSection, setActiveSection] = useState<NavSection>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [rules, setRules] = useState<ScriptletRule[]>(loadStoredRules);
  const [config, setConfig] = useState<ExtensionConfig>(loadStoredConfig);
  const [testResults, setTestResults] = useState<TestCaseResult[] | null>(null);
  const [benchmark, setBenchmark] = useState<BenchmarkResult | null>(null);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_RULES_KEY, JSON.stringify(rules));
    } catch {
      // Ignore storage quota errors
    }
  }, [rules]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_CONFIG_KEY, JSON.stringify(config));
    } catch {
      // Ignore storage quota errors
    }
  }, [config]);

  const generatedFiles = useMemo(() => buildGeneratedFiles(rules, config), [rules, config]);
  const activeRuleCount = useMemo(() => rules.filter((r) => r.enabled).length, [rules]);
  const hostCount = useMemo(() => getUniqueHosts(rules).length, [rules]);
  const extensionBundleBytes = useMemo(() => {
    return generatedFiles
      .filter((f) => f.inZip)
      .reduce((sum, f) => sum + f.bytes, 0);
  }, [generatedFiles]);

  const handleRunTests = () => {
    void runAllTestCases(rules, config, TEST_CASES).then(setTestResults);
  };

  const handleRunBenchmark = () => {
    setBenchmark(runOverheadBenchmark(rules, config, 10000));
  };

  const handleUpdateRules = (nextRules: ScriptletRule[]) => {
    setRules(nextRules);
    if (testResults) {
      void runAllTestCases(nextRules, config, TEST_CASES).then(setTestResults);
    }
  };

  const handleUpdateConfig = (nextConfig: ExtensionConfig) => {
    setConfig(nextConfig);
    if (testResults) {
      void runAllTestCases(rules, nextConfig, TEST_CASES).then(setTestResults);
    }
  };

  const handleAddQuickPopupRule = (rawHost: string) => {
    const cleanHost = normalizeDomain(rawHost);
    if (!cleanHost) return;
    if (rules.some((r) => r.enabled && normalizeDomain(r.hostPattern) === cleanHost)) return;
    const quickRule: ScriptletRule = {
      id: `popup-${cleanHost.replace(/[^a-z0-9]/g, '_')}`,
      label: `${cleanHost} popup rule`,
      hostPattern: cleanHost,
      kind: 'confirm',
      matchMode: 'regex',
      pattern: '(allow ads|disable.{0,20}ad\\s*block|pause.{0,20}ad\\s*block)',
      returnValue: false,
      enabled: true,
      notes: 'Added via the Toolbar Popup simulator. Export or sync rules.json to persist in GitHub.',
      createdAt: new Date().toISOString().slice(0, 10),
    };
    handleUpdateRules([quickRule, ...rules]);
  };

  const handleRemovePopupHost = (rawHost: string) => {
    const cleanHost = normalizeDomain(rawHost);
    handleUpdateRules(
      rules.filter((r) => !(r.id.startsWith('popup-') && normalizeDomain(r.hostPattern) === cleanHost))
    );
  };

  const handleResetDefaults = () => {
    setRules(INITIAL_RULES);
    setConfig(DEFAULT_CONFIG);
    void runAllTestCases(INITIAL_RULES, DEFAULT_CONFIG, TEST_CASES).then(setTestResults);
    setBenchmark(null);
  };

  const handleEnableBackupRules = () => {
    const nextRules = rules.map((r) =>
      r.id === 'generic-alert-template' || r.id === 'natashaskitchen-flag'
        ? { ...r, enabled: true }
        : r
    );
    setRules(nextRules);
    void runAllTestCases(nextRules, config, TEST_CASES).then(setTestResults);
  };

  const handleDownloadZip = () => {
    const entries = generatedFiles
      .filter((f) => f.inZip)
      .map((f) => ({ filename: f.filename, content: f.content }));
    triggerZipDownload(entries, 'guardlet-extension.zip');
  };

  return (
    <div className="min-h-screen bg-canvas text-ink flex">
      <Sidebar
        activeSection={activeSection}
        onSelect={setActiveSection}
        activeRuleCount={activeRuleCount}
        hostCount={hostCount}
        bundleBytes={extensionBundleBytes}
        includePopup={config.includePopup}
        mobileOpen={mobileMenuOpen}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-20 h-16 bg-surface/95 backdrop-blur-xs border-b border-line px-4 sm:px-6 lg:px-8 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 -ml-2 text-ink-muted hover:text-ink rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Menu className="w-5 h-5" />
            </button>

            <nav aria-label="Breadcrumb" className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-ink-subtle hidden sm:inline whitespace-nowrap">Guardlet</span>
              <span className="text-line-strong hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-ink truncate">
                {SECTION_TITLES[activeSection]}
              </span>
            </nav>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                handleRunTests();
                setActiveSection('tests');
              }}
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-line-strong bg-surface-elevated text-xs font-medium text-ink hover:border-accent-line hover:text-accent transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <FlaskConical className="w-3.5 h-3.5" aria-hidden="true" />
              Run Tests
            </button>
            <button
              type="button"
              onClick={handleDownloadZip}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-accent text-[#0b1417] text-xs font-semibold hover:bg-accent-bright transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
            >
              <Download className="w-3.5 h-3.5" aria-hidden="true" />
              Download .zip
            </button>
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1200px] mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          {activeSection === 'overview' && (
            <OverviewView
              rules={rules}
              config={config}
              files={generatedFiles}
              lastTestResults={testResults}
              onNavigate={setActiveSection}
              onRunTests={handleRunTests}
              onDownloadZip={handleDownloadZip}
            />
          )}

          {activeSection === 'rules' && (
            <RulesView
              rules={rules}
              config={config}
              onUpdateRules={handleUpdateRules}
              onUpdateConfig={handleUpdateConfig}
              onResetDefaults={handleResetDefaults}
            />
          )}

          {activeSection === 'popup' && (
            <PopupSyncView
              rules={rules}
              config={config}
              onUpdateConfig={handleUpdateConfig}
              onAddQuickRule={handleAddQuickPopupRule}
              onRemoveHostRules={handleRemovePopupHost}
            />
          )}

          {activeSection === 'tests' && (
            <TestSuiteView
              rules={rules}
              config={config}
              results={testResults}
              benchmark={benchmark}
              onRunAll={handleRunTests}
              onRunBenchmark={handleRunBenchmark}
              onEnableBackupRules={handleEnableBackupRules}
            />
          )}

          {activeSection === 'export' && (
            <ExportView
              files={generatedFiles}
              rules={rules}
              config={config}
              onDownloadZip={handleDownloadZip}
            />
          )}
        </main>
      </div>
    </div>
  );
}
