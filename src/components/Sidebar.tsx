import { Shield, SlidersHorizontal, PanelTop, FlaskConical, PackageCheck, X } from 'lucide-react';
import type { IconConceptId } from '../types/extension';
import { getIconDataUrl } from '../utils/iconConcepts';

export type NavSection = 'overview' | 'rules' | 'popup' | 'tests' | 'export';

interface SidebarProps {
  activeSection: NavSection;
  onSelect: (section: NavSection) => void;
  activeRuleCount: number;
  hostCount: number;
  bundleBytes: number;
  includePopup: boolean;
  selectedIcon: IconConceptId;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{
  id: NavSection;
  label: string;
  description: string;
  icon: typeof Shield;
}> = [
  { id: 'overview', label: 'Overview', description: 'Diagnosis & architecture', icon: Shield },
  { id: 'rules', label: 'Rules', description: 'Scriptlets & Pi-hole regex', icon: SlidersHorizontal },
  { id: 'popup', label: 'Popup & Icons', description: 'Toolbar menu, icons & sync', icon: PanelTop },
  { id: 'tests', label: 'Test Suite', description: 'Sandbox & benchmark', icon: FlaskConical },
  { id: 'export', label: 'Export Extension', description: 'MV3 files & ZIP', icon: PackageCheck },
];

export function Sidebar({
  activeSection,
  onSelect,
  activeRuleCount,
  hostCount,
  bundleBytes,
  includePopup,
  selectedIcon,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const handleSelect = (id: NavSection) => {
    onSelect(id);
    onCloseMobile();
  };

  const iconUrl = getIconDataUrl(selectedIcon);

  const navContent = (
    <div className="flex h-full flex-col bg-surface border-r border-line">
      <div className="flex items-center justify-between h-16 px-5 border-b border-line">
        <button
          type="button"
          onClick={() => handleSelect('overview')}
          className="flex items-center gap-2.5 text-left text-lg font-semibold tracking-tight text-ink whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber rounded"
        >
          <img
            src={iconUrl}
            alt=""
            width={26}
            height={26}
            className="w-[26px] h-[26px] rounded-md shrink-0"
          />
          <span>Guardlet</span>
        </button>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Close navigation menu"
          className="lg:hidden p-2 -mr-2 text-ink-muted hover:text-ink rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      <nav aria-label="Workspace sections" className="flex-1 px-3 py-4 space-y-1">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const isActive = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSelect(item.id)}
              aria-current={isActive ? 'page' : undefined}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                isActive
                  ? 'bg-ok-surface text-ok font-semibold border border-ok-line'
                  : 'text-ink-muted hover:bg-surface-elevated hover:text-ink font-medium border border-transparent'
              }`}
            >
              <Icon
                className={`w-4 h-4 shrink-0 ${isActive ? 'text-amber' : 'text-ink-subtle'}`}
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1">
                <span className="block text-sm leading-tight whitespace-nowrap truncate">
                  {item.label}
                </span>
                <span className={`block text-xs font-normal leading-tight mt-0.5 truncate ${isActive ? 'text-ink-muted' : 'text-ink-subtle'}`}>
                  {item.description}
                </span>
              </span>
            </button>
          );
        })}
      </nav>

      <div className="px-5 py-4 border-t border-line text-xs text-ink-muted space-y-2">
        <p className="font-medium text-ink">Extension Footprint</p>
        <dl className="space-y-1.5 tabular-nums">
          <div className="flex items-center justify-between gap-2">
            <dt className="text-ink-subtle">Runtime size</dt>
            <dd className="font-mono font-medium text-amber">{(bundleBytes / 1024).toFixed(2)} KB</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-ink-subtle">Active rules</dt>
            <dd className="font-mono font-medium text-ink">{activeRuleCount}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-ink-subtle">Scoped hosts</dt>
            <dd className="font-mono font-medium text-ink">{hostCount}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-ink-subtle">Background worker</dt>
            <dd className="font-mono font-medium text-ok">None</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt className="text-ink-subtle">Toolbar popup</dt>
            <dd className="font-mono font-medium text-ink">{includePopup ? 'Enabled' : 'Off'}</dd>
          </div>
        </dl>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block lg:w-60 lg:shrink-0 lg:sticky lg:top-0 lg:h-screen">
        {navContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-40 lg:hidden flex">
          <button
            type="button"
            aria-label="Dismiss navigation backdrop"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-black/60"
          />
          <aside className="relative z-10 w-64 max-w-[80vw] h-full">
            {navContent}
          </aside>
        </div>
      )}
    </>
  );
}
