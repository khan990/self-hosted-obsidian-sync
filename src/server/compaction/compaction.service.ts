import { Injectable } from '@nestjs/common';
import type { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ServerConfig } from '../config/server-config.ts';
import { BlobService } from '../storage/blob.service.ts';
import { StoreService } from '../storage/store.service.ts';

const INTERVAL_MS = 60 * 60 * 1000;

/**
 * Live typing produces a version every fraction of a second. Once they are
 * old, only versions that lasted a while are worth keeping: this removes the
 * short-lived ones and the contents only they used. Runs hourly by itself.
 */
@Injectable()
export class CompactionService implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(
    private readonly store: StoreService,
    private readonly blobs: BlobService,
    private readonly config: ServerConfig,
  ) {}

  onModuleInit(): void {
    this.timer = setInterval(() => {
      this.compact().catch((err) => this.config.log(`compaction failed: ${err instanceof Error ? err.message : err}`));
    }, INTERVAL_MS);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  async compact(): Promise<{ versions: number; blobs: number }> {
    const cutoff = Date.now() - this.config.keepAllMs;
    const versions = this.store.thinHistory(cutoff, this.config.stableMs);
    let blobs = 0;
    for (const vault of this.store.vaultNames()) {
      blobs += await this.blobs.removeUnreferenced(vault, () => this.store.referencedHashes(vault), cutoff);
    }
    if (versions || blobs) {
      this.config.log(`compaction removed ${versions} old versions and ${blobs} unused contents`);
    }
    return { versions, blobs };
  }
}
