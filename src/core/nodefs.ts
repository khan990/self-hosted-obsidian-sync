// Node-only vault adapter and state store, used by the headless client and the tests.
import { promises as fsp } from 'node:fs';
import * as nodePath from 'node:path';
import { validPath } from './protocol.ts';
import type { FileStat, StateStore, SyncState, VaultFS } from './engine.ts';

export class NodeFS implements VaultFS {
  private root: string;

  constructor(root: string) {
    this.root = nodePath.resolve(root);
  }

  private abs(path: string): string {
    if (!validPath(path)) throw new Error(`invalid path: ${path}`);
    const full = nodePath.resolve(this.root, path);
    if (!full.startsWith(this.root + nodePath.sep)) throw new Error(`path escapes vault: ${path}`);
    return full;
  }

  async list(): Promise<FileStat[]> {
    const out: FileStat[] = [];
    const walk = async (dir: string, prefix: string): Promise<void> => {
      for (const entry of await fsp.readdir(dir, { withFileTypes: true })) {
        if (entry.name.startsWith('.')) continue;
        const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
        if (entry.isDirectory()) await walk(nodePath.join(dir, entry.name), rel);
        else if (entry.isFile()) {
          const stat = await this.stat(rel);
          if (stat) out.push(stat);
        }
      }
    };
    await walk(this.root, '');
    return out;
  }

  async stat(path: string): Promise<FileStat | null> {
    try {
      const st = await fsp.stat(this.abs(path));
      return st.isFile() ? { path, mtime: Math.floor(st.mtimeMs), size: st.size } : null;
    } catch {
      return null;
    }
  }

  async read(path: string): Promise<Uint8Array> {
    return new Uint8Array(await fsp.readFile(this.abs(path)));
  }

  async write(path: string, data: Uint8Array, mtime?: number): Promise<void> {
    const full = this.abs(path);
    await fsp.mkdir(nodePath.dirname(full), { recursive: true });
    const tmp = nodePath.join(nodePath.dirname(full), `.${nodePath.basename(full)}.sync-tmp`);
    await fsp.writeFile(tmp, data);
    if (mtime && mtime > 0) await fsp.utimes(tmp, new Date(), new Date(mtime));
    await fsp.rename(tmp, full);
  }

  async remove(path: string): Promise<void> {
    await fsp.rm(this.abs(path), { force: true });
  }
}

export class JsonStateStore implements StateStore {
  private file: string;

  constructor(file: string) {
    this.file = file;
  }

  async load(): Promise<SyncState | null> {
    try {
      return JSON.parse(await fsp.readFile(this.file, 'utf8'));
    } catch {
      return null;
    }
  }

  async save(state: SyncState): Promise<void> {
    await fsp.mkdir(nodePath.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.${Math.random().toString(36).slice(2)}.tmp`;
    await fsp.writeFile(tmp, JSON.stringify(state));
    await fsp.rename(tmp, this.file);
  }
}
