import { Injectable } from '@nestjs/common';
import { decodeText, isTextPath } from '@vaultsync/core/merge';
import { BlobService } from '../storage/blob.service.ts';
import { StoreService } from '../storage/store.service.ts';

export interface SearchResult {
  path: string;
  mtime: number;
  /** About 80 characters around the first match, on one line. */
  snippet: string;
}

export interface SearchAnswer {
  results: SearchResult[];
  /** True when there are, or may be, more matches than were returned. */
  truncated: boolean;
}

export const MIN_QUERY = 2;
export const MAX_QUERY = 100;
const MAX_RESULTS = 20;
/** Larger notes are not searched. */
const MAX_NOTE_BYTES = 1024 * 1024;
const BUDGET_MS = 2000;
const SNIPPET = 80;

/**
 * Search of note contents by reading them: every current text file of the
 * vault, most recently changed first, until enough is found or time is up.
 * There is no index, and nothing is written. Enough for personal vaults; an
 * index can take its place behind the same answer.
 */
@Injectable()
export class SearchService {
  constructor(
    private readonly store: StoreService,
    private readonly blobs: BlobService,
  ) {}

  async search(vault: string, query: string, budgetMs = BUDGET_MS): Promise<SearchAnswer> {
    const needle = query.toLowerCase();
    const deadline = Date.now() + budgetMs;
    const results: SearchResult[] = [];
    for (const file of this.store.currentFiles(vault)) {
      if (!file.hash || file.size > MAX_NOTE_BYTES || !isTextPath(file.path)) continue;
      if (Date.now() > deadline) return { results, truncated: true };
      const bytes = await this.blobs.bytes(vault, file.hash);
      const text = bytes && decodeText(bytes);
      if (!text) continue;
      const at = text.toLowerCase().indexOf(needle);
      if (at < 0) continue;
      // One more than is returned, to know that there is more.
      if (results.length === MAX_RESULTS) return { results, truncated: true };
      results.push({ path: file.path, mtime: file.mtime, snippet: snippet(text, at, needle.length) });
    }
    return { results, truncated: false };
  }
}

/** The match with its surroundings, cut at word boundaries where there is one nearby. */
function snippet(text: string, at: number, length: number): string {
  const around = Math.max(0, Math.floor((SNIPPET - length) / 2));
  let start = Math.max(0, at - around);
  let end = Math.min(text.length, at + length + around);
  if (start > 0) {
    const space = text.slice(start, at).search(/\s/);
    if (space >= 0 && space < 12) start += space + 1;
  }
  if (end < text.length) {
    const tail = text.slice(at + length, end);
    const space = tail.search(/\s\S*$/);
    if (space >= 0 && tail.length - space < 12) end = at + length + space;
  }
  const body = text.slice(start, end).replace(/\s+/g, ' ').trim();
  return (start > 0 ? '…' : '') + body + (end < text.length ? '…' : '');
}
