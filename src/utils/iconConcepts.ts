import type { IconConceptId } from '../types/extension';

export interface IconConcept {
  id: IconConceptId;
  name: string;
  subtitle: string;
  rationale: string;
}

export const ICON_SIZES = [16, 32, 48, 128] as const;

export const ICON_CONCEPTS: IconConcept[] = [
  {
    id: 'amber-ward',
    name: 'Amber Ward',
    subtitle: 'Shield + luminous amber core',
    rationale:
      'High-contrast sage shield framing a crisp amber diamond core. Unmistakable at 16px on both light and dark Chrome toolbars.',
  },
  {
    id: 'gatehouse',
    name: 'Gatehouse',
    subtitle: 'Twin pillars + amber crossbar',
    rationale:
      'Two calm sage posts holding a warm amber gate bar—evokes letting pages through cleanly while stopping popups at the door.',
  },
  {
    id: 'muted-prompt',
    name: 'Quiet Dialog',
    subtitle: 'Browser card + amber ward corner',
    rationale:
      'A tiny sage modal frame softened inside the dark tile with a bright amber slash badge—literally pictures silenced prompts.',
  },
  {
    id: 'signal-ring',
    name: 'Signal Beacon',
    subtitle: 'Open sage arc + amber pulse',
    rationale:
      'Pairs naturally with Pi-hole: a disciplined 3/4 sage ring protecting an energetic amber center beacon.',
  },
];

export function getIconConcept(id?: IconConceptId): IconConcept {
  return ICON_CONCEPTS.find((c) => c.id === id) ?? ICON_CONCEPTS[0];
}

export function getIconSvg(id: IconConceptId = 'amber-ward', size = 128): string {
  const header = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 128 128" fill="none">`;
  const tile = [
    `  <rect x="4" y="4" width="120" height="120" rx="28" fill="#12171e"/>`,
    `  <rect x="6" y="6" width="116" height="116" rx="26" stroke="#2c3a3a" stroke-width="4"/>`,
  ].join('\n');

  let mark = '';
  switch (id) {
    case 'amber-ward':
      mark = [
        `  <path d="M64 22L98 35V62C98 84 82.8 100.8 64 108C45.2 100.8 30 84 30 62V35L64 22Z" fill="#1b2c25" stroke="#86c7a3" stroke-width="8" stroke-linejoin="round"/>`,
        `  <path d="M64 43L81 62L64 85L47 62L64 43Z" fill="#f0b949"/>`,
        `  <circle cx="64" cy="63" r="6" fill="#12171e"/>`,
      ].join('\n');
      break;
    case 'gatehouse':
      mark = [
        `  <rect x="28" y="30" width="16" height="68" rx="6" fill="#86c7a3"/>`,
        `  <rect x="84" y="30" width="16" height="68" rx="6" fill="#86c7a3"/>`,
        `  <rect x="20" y="50" width="88" height="18" rx="6" fill="#f0b949"/>`,
        `  <rect x="50" y="76" width="28" height="12" rx="4" fill="#3a4c44"/>`,
        `  <circle cx="64" cy="34" r="7" fill="#f7cf73"/>`,
      ].join('\n');
      break;
    case 'muted-prompt':
      mark = [
        `  <rect x="24" y="32" width="74" height="58" rx="12" fill="#1b2c25" stroke="#86c7a3" stroke-width="8"/>`,
        `  <rect x="24" y="32" width="74" height="18" rx="6" fill="#86c7a3"/>`,
        `  <rect x="38" y="64" width="32" height="9" rx="4.5" fill="#4f6d60"/>`,
        `  <circle cx="88" cy="84" r="22" fill="#12171e"/>`,
        `  <circle cx="88" cy="84" r="16" fill="#f0b949"/>`,
        `  <path d="M80 84L96 84" stroke="#12171e" stroke-width="7" stroke-linecap="round"/>`,
      ].join('\n');
      break;
    case 'signal-ring':
      mark = [
        `  <path d="M64 26A38 38 0 1 1 28.5 77.5" stroke="#86c7a3" stroke-width="13" stroke-linecap="round"/>`,
        `  <circle cx="64" cy="64" r="17" fill="#f0b949"/>`,
        `  <circle cx="38" cy="38" r="8" fill="#f7cf73"/>`,
      ].join('\n');
      break;
  }

  return `${header}\n${tile}\n${mark}\n</svg>\n`;
}

export function getIconDataUrl(id: IconConceptId = 'amber-ward'): string {
  const svg = getIconSvg(id, 128);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

export async function renderIconPngBytes(
  id: IconConceptId,
  size: number
): Promise<Uint8Array> {
  const svg = getIconSvg(id, size);
  const blob = new Blob([svg], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error(`Failed to render ${size}px icon.`));
      el.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable.');
    ctx.drawImage(img, 0, 0, size, size);
    const pngBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((out) => {
        if (out) resolve(out);
        else reject(new Error(`Failed to encode ${size}px PNG.`));
      }, 'image/png');
    });
    const buffer = await pngBlob.arrayBuffer();
    return new Uint8Array(buffer);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function triggerSingleDownload(
  content: string | Uint8Array,
  filename: string,
  mimeType: string
): void {
  const part =
    typeof content === 'string'
      ? content
      : content.buffer.slice(content.byteOffset, content.byteOffset + content.byteLength) as ArrayBuffer;
  const blob = new Blob([part], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
