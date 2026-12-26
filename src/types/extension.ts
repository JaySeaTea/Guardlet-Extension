export type RuleKind = 'confirm' | 'alert' | 'globalFlag';
export type MatchMode = 'contains' | 'regex';
export type FlagValueType = 'boolean' | 'object';

export interface ScriptletRule {
  id: string;
  label: string;
  hostPattern: string;
  kind: RuleKind;
  matchMode: MatchMode;
  pattern: string;
  returnValue: boolean;
  flagName?: string;
  flagValue?: boolean;
  piholeRegex?: string;
  enabled: boolean;
  notes?: string;
  createdAt: string;
}

export interface GitHubSyncConfig {
  owner: string;
  repo: string;
  branch: string;
  rulesPath: string;
  autoIncludeRepoUrlInPopup: boolean;
}

export interface LoaderDefenseConfig {
  spoofFetchAndXhr: boolean;
  defuseScriptOnerror: boolean;
  guardWatchdogTimers: boolean;
  blockedLoaderDomains: string[];
}

export type IconConceptId = 'amber-ward' | 'gatehouse' | 'muted-prompt' | 'signal-ring';

export interface ExtensionConfig {
  name: string;
  version: string;
  description: string;
  includeSubdomains: boolean;
  includePopup: boolean;
  includeBackgroundWorker?: boolean;
  backgroundAlerts?: boolean;
  maskToString: boolean;
  silentFallbackLog: boolean;
  toolbarIcon?: IconConceptId;
  loaderDefense: LoaderDefenseConfig;
  github: GitHubSyncConfig;
}

export interface PiholeCheckResult {
  valid: boolean;
  error?: string;
  matches: boolean;
  normalizedDomain: string;
  pattern: string;
}

export interface GeneratedFile {
  filename: string;
  language: 'json' | 'javascript' | 'html' | 'css' | 'markdown' | 'shell';
  content: string;
  bytes: number;
  gzipEstimateBytes: number;
  summary: string;
  inZip: boolean;
}

export type TestExpectation =
  | 'suppress'
  | 'passthrough'
  | 'flagShimmed'
  | 'notInjected'
  | 'idempotent'
  | 'spoofed200'
  | 'scriptLoadSpoofed'
  | 'timerBlocked';

export interface TestCaseDefinition {
  id: string;
  number: string;
  title: string;
  category: 'Dialog' | 'Variation' | 'Safety' | 'Timing' | 'Isolation' | 'Integrity' | 'Anti-Loop';
  description: string;
  host: string;
  action:
    | 'confirm'
    | 'alert'
    | 'checkFlag'
    | 'delayedConfirm'
    | 'cachedCall'
    | 'doubleInject'
    | 'fetchProbe'
    | 'scriptOnerror'
    | 'watchdogTimer';
  message?: string;
  probeUrl?: string;
  delayMs?: number;
  flagName?: string;
  expectedFlagValue?: boolean;
  expectation: TestExpectation;
  expectedReturn?: boolean | string;
}

export interface TestCaseResult {
  testId: string;
  passed: boolean;
  injected: boolean;
  baselineBehavior: string;
  protectedBehavior: string;
  actualReturn: string;
  expectedBehavior: string;
  elapsedUs: number;
  detail: string;
}

export interface BenchmarkResult {
  iterations: number;
  nativeTotalMs: number;
  wrappedPassthroughTotalMs: number;
  wrappedSuppressedTotalMs: number;
  passthroughOverheadUs: number;
  suppressedAvgUs: number;
  perCallDeltaNs: number;
  timestamp: string;
}

export interface CustomSandboxResult {
  host: string;
  injected: boolean;
  matchedRuleLabel: string | null;
  outcome: 'suppressed' | 'passthrough' | 'notInjected';
  returnValue: string;
  explanation: string;
}
