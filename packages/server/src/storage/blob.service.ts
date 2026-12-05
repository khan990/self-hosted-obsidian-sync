import { createReadStream, promises as fsp } from 'node:fs';
import type { ReadStream } from 'node:fs';
import * as nodePath from 'node:path';
import { Injectable } from '@nestjs/common';
import { HASH_RE } from '@vaultsync/core/protocol';
import { ServerConfig } from '../config/server-config.ts';

/**
 * File contents on disk, one file per distinct content:
 * `blobs/<vault>/<first two hex chars>/<hash>`.
 * Callers pass vault names and hashes that are already validated.
 */
@Injectable()
export class BlobService {
  private readonly root: string;

  constructor(config: ServerConfig) {
    this.root = nodePath.join(config.dataDir, 'blobs');
  }

  private path(vault: string, hash: string): string {
    return nodePath.join(this.root, vault, hash.slice(0, 2), hash);
  }

  /** The blob's size in bytes, or null if the server does not have it. */
  async size(vault: string, hash: string): Promise<number | null> {
    const st = await fsp.stat(this.path(vault, hash)).catch(() => null);
    return st?.isFile() ? st.size : null;
  }

  async exists(vault: string, hash: string): Promise<boolean> {
    return (await this.size(vault, hash)) !== null;
  }

  read(vault: string, hash: string): ReadStream {
    return createReadStream(this.path(vault, hash));
  }

  /** The whole blob in memory, or null if the server does not have it. For small contents only. */
  async bytes(vault: string, hash: string): Promise<Buffer | null> {
    return fsp.readFile(this.path(vault, hash)).catch(() => null);
  }

  /** Written to a temporary file and renamed into place, so a blob is never seen half-written. */
  async write(vault: string, hash: string, body: Buffer): Promise<void> {
    const file = this.path(vault, hash);
    await fsp.mkdir(nodePath.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`;
    await fsp.writeFile(tmp, body, { flush: true });
    await fsp.rename(tmp, file);
  }

  /**
   * Delete a vault's blobs that nothing refers to and that were written before `olderThan`.
   * `referenced` is called after the files are listed, so a blob pushed meanwhile counts as referenced.
   */
  async removeUnreferenced(vault: string, referenced: () => Set<string>, olderThan: number): Promise<number> {
    const dir = nodePath.join(this.root, vault);
    const entries = await fsp.readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
    const keep = referenced();
    let removed = 0;
    for (const entry of entries) {
      if (!entry.isFile() || !HASH_RE.test(entry.name) || keep.has(entry.name)) continue;
      const file = nodePath.join(entry.parentPath, entry.name);
      const st = await fsp.stat(file).catch(() => null);
      // A recent unreferenced blob may be an upload whose push has not arrived yet.
      if (!st || st.mtimeMs > olderThan) continue;
      await fsp.rm(file, { force: true });
      removed++;
    }
    return removed;
  }
}
