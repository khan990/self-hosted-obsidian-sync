/** What a caller passes to start a server. Only the first two are required. */
export interface ServerOptions {
  dataDir: string;
  token: string;
  maxBlobBytes?: number;
  /** Versions newer than this are all kept. Default: one hour. */
  keepAllMs?: number;
  /** Older versions are kept only if they stayed current at least this long. Default: five minutes. */
  stableMs?: number;
  log?: (message: string) => void;
}

/** The options with defaults filled in. Injected wherever a setting is needed. */
export class ServerConfig {
  readonly dataDir: string;
  readonly token: string;
  readonly maxBlobBytes: number;
  readonly keepAllMs: number;
  readonly stableMs: number;
  readonly log: (message: string) => void;

  constructor(options: ServerOptions) {
    if (!options.token) throw new Error('a non-empty token is required');
    this.dataDir = options.dataDir;
    this.token = options.token;
    this.maxBlobBytes = options.maxBlobBytes ?? 200 * 1024 * 1024;
    this.keepAllMs = options.keepAllMs ?? 60 * 60 * 1000;
    this.stableMs = options.stableMs ?? 5 * 60 * 1000;
    this.log = options.log ?? (() => {});
  }
}
