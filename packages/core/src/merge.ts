import { diff3Merge } from 'node-diff3';

const TEXT_EXTENSIONS = new Set(['md', 'markdown', 'txt']);

export function isTextPath(path: string): boolean {
  const dot = path.lastIndexOf('.');
  return dot >= 0 && TEXT_EXTENSIONS.has(path.slice(dot + 1).toLowerCase());
}

/** Decode UTF-8, or null if the bytes are not valid text. */
export function decodeText(data: Uint8Array): string | null {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(data);
  } catch {
    return null;
  }
}

function splitLines(text: string): string[] {
  const lines: string[] = [];
  let start = 0;
  for (;;) {
    const nl = text.indexOf('\n', start);
    if (nl < 0) break;
    lines.push(text.slice(start, nl + 1));
    start = nl + 1;
  }
  if (start < text.length) lines.push(text.slice(start));
  return lines;
}

/** Line-based three-way merge. Returns null when the two sides touch the same lines. */
export function mergeText(base: string, local: string, remote: string): string | null {
  const regions = diff3Merge(splitLines(local), splitLines(base), splitLines(remote));
  const out: string[] = [];
  for (const region of regions) {
    if (!region.ok) return null;
    out.push(...region.ok);
  }
  return out.join('');
}
