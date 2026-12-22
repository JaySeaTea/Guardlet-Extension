import { useState } from 'react';
import { Check, Download, FileImage } from 'lucide-react';
import type { IconConceptId } from '../types/extension';
import {
  ICON_CONCEPTS,
  ICON_SIZES,
  getIconConcept,
  getIconDataUrl,
  getIconSvg,
  renderIconPngBytes,
  triggerSingleDownload,
} from '../utils/iconConcepts';
import { triggerZipDownload } from '../utils/zip';

interface IconStudioProps {
  selectedIcon: IconConceptId;
  onSelectIcon: (id: IconConceptId) => void;
}

export function IconStudio({ selectedIcon, onSelectIcon }: IconStudioProps) {
  const [exportBusy, setExportBusy] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const activeConcept = getIconConcept(selectedIcon);

  const handleDownloadSvg = () => {
    const svg = getIconSvg(activeConcept.id, 128);
    triggerSingleDownload(svg, `guardlet-${activeConcept.id}.svg`, 'image/svg+xml;charset=utf-8');
    setExportError(null);
    setStatusMessage(`Downloaded guardlet-${activeConcept.id}.svg`);
  };

  const handleDownloadPngPack = async () => {
    setExportBusy(true);
    setExportError(null);
    setStatusMessage(null);
    try {
      const entries = await Promise.all(
        ICON_SIZES.map(async (size) => ({
          filename: `icons/icon${size}.png`,
          content: await renderIconPngBytes(activeConcept.id, size),
        }))
      );
      triggerZipDownload(entries, `guardlet-icons-${activeConcept.id}.zip`);
      setStatusMessage(`Bundled 16, 32, 48, and 128 px PNGs for ${activeConcept.name}.`);
    } catch (err) {
      setExportError(err instanceof Error ? err.message : 'Unable to export PNG icons.');
    } finally {
      setExportBusy(false);
    }
  };

  return (
    <section className="bg-surface border border-line rounded-xl p-6 space-y-5">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-amber">Toolbar identity</p>
          <h2 className="mt-1 text-lg font-semibold tracking-tight text-ink">
            Replace Chrome’s blank “G” icon
          </h2>
          <p className="mt-1 text-xs text-ink-muted max-w-2xl leading-relaxed">
            Four custom geometric marks tuned for crisp legibility at 16px on both light and dark Chrome toolbars. Pick your favorite—it updates the live preview and gets bundled as Chrome-ready PNGs inside your extension download.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-line-strong bg-surface-elevated text-xs font-medium text-ink hover:border-amber-line hover:text-amber transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            <FileImage className="w-3.5 h-3.5" aria-hidden="true" />
            Save SVG
          </button>
          <button
            type="button"
            disabled={exportBusy}
            onClick={handleDownloadPngPack}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-amber text-[#141006] text-xs font-semibold hover:bg-amber-bright transition-colors whitespace-nowrap shrink-0 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
          >
            <Download className="w-3.5 h-3.5" aria-hidden="true" />
            {exportBusy ? 'Rendering…' : 'Download PNG pack'}
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-4">
        {ICON_CONCEPTS.map((concept) => {
          const isSelected = concept.id === activeConcept.id;
          const dataUrl = getIconDataUrl(concept.id);

          return (
            <button
              key={concept.id}
              type="button"
              onClick={() => {
                onSelectIcon(concept.id);
                setStatusMessage(`Selected ${concept.name} for preview and ZIP export.`);
                setExportError(null);
              }}
              aria-pressed={isSelected}
              className={`group text-left rounded-xl p-4 border transition-colors flex flex-col justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber ${
                isSelected
                  ? 'bg-amber-surface/65 border-amber-line'
                  : 'bg-canvas/70 border-line hover:border-line-strong hover:bg-surface-elevated/60'
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <img
                    src={dataUrl}
                    alt={`${concept.name} extension icon concept`}
                    width={64}
                    height={64}
                    className="w-16 h-16 shrink-0 rounded-xl"
                  />
                  <span
                    className={`inline-flex items-center gap-1 text-xs font-medium whitespace-nowrap ${
                      isSelected ? 'text-amber' : 'text-ink-subtle group-hover:text-ink-muted'
                    }`}
                  >
                    {isSelected ? (
                      <>
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                        Selected
                      </>
                    ) : (
                      'Use icon'
                    )}
                  </span>
                </div>

                <div>
                  <p className="text-sm font-semibold text-ink">{concept.name}</p>
                  <p className="text-xs text-ink-subtle mt-0.5">{concept.subtitle}</p>
                  <p className="text-xs text-ink-muted leading-relaxed mt-2">
                    {concept.rationale}
                  </p>
                </div>
              </div>

              <div className="space-y-2 pt-3 border-t border-line/70">
                <div className="flex items-center justify-between text-[11px] text-ink-subtle">
                  <span>Toolbar preview</span>
                  <span className="font-mono tabular-nums">16px · 24px</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div
                    className="flex items-center justify-center gap-2.5 px-2.5 py-2 rounded-lg bg-[#202124] border border-[#323639]"
                    title="Dark Chrome toolbar preview"
                  >
                    <img src={dataUrl} alt="" width={16} height={16} className="w-4 h-4 shrink-0" />
                    <img src={dataUrl} alt="" width={24} height={24} className="w-6 h-6 shrink-0" />
                  </div>
                  <div
                    className="flex items-center justify-center gap-2.5 px-2.5 py-2 rounded-lg bg-[#f1f3f4] border border-[#dadce0]"
                    title="Light Chrome toolbar preview"
                  >
                    <img src={dataUrl} alt="" width={16} height={16} className="w-4 h-4 shrink-0" />
                    <img src={dataUrl} alt="" width={24} height={24} className="w-6 h-6 shrink-0" />
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-line/60 text-xs">
        <p className="text-ink-muted">
          Active icon: <strong className="text-ink">{activeConcept.name}</strong>
          <span className="text-ink-subtle"> · Included automatically as </span>
          <code className="font-mono text-ink">icons/icon16–128.png</code>
          <span className="text-ink-subtle"> in your .zip download.</span>
        </p>
        {exportError ? (
          <p role="alert" className="text-err font-medium">{exportError}</p>
        ) : statusMessage ? (
          <p className="text-ok font-medium">{statusMessage}</p>
        ) : null}
      </div>
    </section>
  );
}
