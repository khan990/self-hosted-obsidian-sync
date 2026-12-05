/** What a caller passes to start a server. Only the data directory is always required. */
export interface ServerOptions {
  dataDir: string;
  /**
   * The first administrator. Needed, and used, only when the server has no
   * users yet; ignored once it has any.
   */
  admin?: { user?: string; password: string };
  /** Folder with the built dashboard, served at /admin. Default: the `dist` folder of the `@vaultsync/dashboard` package. */
  dashboardDir?: string;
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
  readonly admin: { user: string; password: string } | null;
  readonly dashboardDir: string | null;
  readonly maxBlobBytes: number;
  readonly keepAllMs: number;
  readonly stableMs: number;
  readonly log: (message: string) => void;

  constructor(options: ServerOptions) {
    this.dataDir = options.dataDir;
    this.admin = options.admin ? { user: options.admin.user || 'admin', password: options.admin.password } : null;
    this.dashboardDir = options.dashboardDir ?? null;
    this.maxBlobBytes = options.maxBlobBytes ?? 200 * 1024 * 1024;
    this.keepAllMs = options.keepAllMs ?? 60 * 60 * 1000;
    this.stableMs = options.stableMs ?? 5 * 60 * 1000;
    this.log = options.log ?? (() => {});
  }
}
