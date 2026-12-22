import { useState } from 'react';
import { Copy, Check, Download, FileCode2 } from 'lucide-react';
import type { ExtensionConfig, GeneratedFile, ScriptletRule } from '../types/extension';
import { getUniqueHosts } from '../utils/extensionLogic';

interface ExportViewProps {
  files: GeneratedFile[];
  rules: ScriptletRule[];
  config: ExtensionConfig;
  onDownloadZip: () => void;
}

export function ExportView({ files, rules, config, onDownloadZip }: ExportViewProps) {
  const [selectedName, setSelectedName] = useState<string>('manifest.json');
  const [copiedName, setCopiedName] = useState<string | null>(null);

  const selectedFile = files.find((f) => f.filename === selectedName) ?? files[0];
  const activeHosts = getUniqueHosts(rules);
  const packFiles = files.filter((f) => f.inZip);
  const totalPackBytes = packFiles.reduce((acc, f) => acc + f.bytes, 0);

  const handleCopy = async (file: GeneratedFile) => {
    try {
      await navigator.clipboard.writeText(file.content);
      setCopiedName(file.filename);
      setTimeout(() => setCopiedName((prev) => (prev === file.filename ? null : prev)), 2000);
    } catch {
      // Ignore if clipboard API blocked
    }
  };

  const handleDownloadSingle = (file: GeneratedFile) => {
    const blob = new Blob([file.content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.filename;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Export Extension</h1>
          <p className="mt-1 text-sm text-ink-muted tabular-nums">
            Ready to load unpacked and push to GitHub · {packFiles.length} packaged files · {(totalPackBytes / 1024).toFixed(2)} KB total.
          </p>
        </div>

        <button
          type="button"
          onClick={onDownloadZip}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg bg-amber text-[#141006] text-sm font-semibold hover:bg-amber-bright transition-colors whitespace-nowrap shrink-0 self-start sm:self-auto focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber"
        >
          <Download className="w-4 h-4" aria-hidden="true" />
          Download Extension (.zip)
        </button>
      </div>

      {activeHosts.length === 0 && (
        <div className="bg-warn-surface border border-warn-line rounded-xl p-4 text-sm text-warn">
          No rules are currently enabled, so <code className="font-mono text-xs">manifest.json</code> has an empty <code className="font-mono text-xs">content_scripts</code> array. Enable at least one rule before installing.
        </div>
      )}

      <section className="bg-surface border border-line rounded-xl overflow-hidden">
        <div className="border-b border-line px-3 pt-2 flex items-center gap-1 overflow-x-auto" role="tablist" aria-label="Generated extension files">
          {files.map((file) => {
            const isSelected = file.filename === selectedFile.filename;
            return (
              <button
                key={file.filename}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedName(file.filename)}
                className={`inline-flex items-center gap-1.5 px-3 py-2.5 text-xs font-mono border-b-2 transition-colors whitespace-nowrap shrink-0 ${
                  isSelected
                    ? 'border-amber text-ink font-semibold'
                    : 'border-transparent text-ink-subtle hover:text-ink'
                }`}
              >
                <FileCode2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
                {file.filename}
              </button>
            );
          })}
        </div>

        <div className="px-5 py-3 border-b border-line bg-canvas/50 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <p className="text-xs text-ink-muted">
            {selectedFile.summary}
            {!selectedFile.inZip && <span className="text-ink-subtle"> · Reference file (not inside ZIP)</span>}
          </p>
          <div className="flex items-center gap-3 shrink-0">
            <span className="text-xs font-mono text-ink-subtle tabular-nums">
              {selectedFile.bytes.toLocaleString()} B · ~{selectedFile.gzipEstimateBytes.toLocaleString()} B gzip
            </span>
            <button
              type="button"
              onClick={() => handleDownloadSingle(selectedFile)}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium text-ink-muted bg-surface-elevated border border-line rounded-md hover:text-ink hover:border-line-strong whitespace-nowrap shrink-0"
            >
              Save file
            </button>
            <button
              type="button"
              onClick={() => handleCopy(selectedFile)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-ink-muted bg-surface-elevated border border-line rounded-md hover:text-ink hover:border-line-strong whitespace-nowrap shrink-0"
            >
              {copiedName === selectedFile.filename ? (
                <>
                  <Check className="w-3.5 h-3.5 text-ok" aria-hidden="true" />
                  Copied
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" aria-hidden="true" />
                  Copy
                </>
              )}
            </button>
          </div>
        </div>

        <pre className="p-5 overflow-x-auto text-xs leading-relaxed font-mono bg-canvas text-ink max-h-[460px]">
          <code>{selectedFile.content}</code>
        </pre>
      </section>

      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-surface border border-line rounded-xl p-6">
          <h2 className="text-base font-semibold text-ink">First-time install &amp; GitHub updates</h2>
          <ol className="mt-4 space-y-3 text-sm text-ink-muted">
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-amber tabular-nums pt-0.5">01</span>
              <span>Unzip <code className="font-mono text-xs text-ink">guardlet-extension.zip</code> once into a permanent folder (e.g. <code className="font-mono text-xs text-ink">~/Extensions/guardlet-extension</code>).</span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-amber tabular-nums pt-0.5">02</span>
              <span>Open <code className="font-mono text-xs text-ink">chrome://extensions</code>, enable <strong className="text-ink">Developer mode</strong>, and click <strong className="text-ink">Load unpacked</strong>.</span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-amber tabular-nums pt-0.5">03</span>
              <span>Push that folder to GitHub using the commands in <strong className="text-ink">Popup &amp; Icons</strong> (or inside <code className="font-mono text-xs text-ink">README.md</code>).</span>
            </li>
            <li className="flex gap-3">
              <span className="font-mono text-xs font-semibold text-amber tabular-nums pt-0.5">04</span>
              <span>For future updates, run <code className="font-mono text-xs text-ink">git pull</code> (or <code className="font-mono text-xs text-ink">./sync.sh</code> / <code className="font-mono text-xs text-ink">.\sync.ps1</code>) and click <strong className="text-ink">Reload</strong> on Guardlet in <code className="font-mono text-xs text-ink">chrome://extensions</code>.</span>
            </li>
          </ol>
          {config.includePopup && (
            <p className="mt-4 text-xs text-ink-subtle leading-relaxed">
              Pin Guardlet to your Chrome toolbar so you can click <strong className="text-ink-muted">Add domain</strong> on any site that throws an anti-adblock dialog later.
            </p>
          )}
        </div>

        <div className="bg-surface border border-line rounded-xl p-6">
          <h2 className="text-base font-semibold text-ink">Packaged files in ZIP</h2>
          <dl className="mt-4 divide-y divide-line/60 text-sm max-h-[300px] overflow-y-auto pr-1">
            {packFiles.map((file) => (
              <div key={file.filename} className="py-2 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <dt className="font-mono text-xs font-medium text-ink">{file.filename}</dt>
                  <dd className="text-xs text-ink-subtle mt-0.5">{file.summary}</dd>
                </div>
                <span className="font-mono text-xs text-ink-muted tabular-nums shrink-0">
                  {file.bytes.toLocaleString()} B
                </span>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </div>
  );
}
