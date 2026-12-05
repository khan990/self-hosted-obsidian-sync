import { WORKSPACE_ORIGIN_HINT, WORKSPACE_ORIGIN_RE } from '@vaultsync/core/settings';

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
  /** Folder with the built web editor, served at /app. Default: the `dist` folder of the `@vaultsync/web` package. */
  webDir?: string;
  /**
   * The origin at which users open their hosted Obsidian, e.g. `https://obsidian.example.com`.
   * Switches on the workspace sign-in page, session and verification endpoints; without it they do not exist.
   */
  workspaceOrigin?: string;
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
  readonly webDir: string | null;
  readonly workspaceOrigin: string | null;
  readonly maxBlobBytes: number;
  readonly keepAllMs: number;
  readonly stableMs: number;
  readonly log: (message: string) => void;

  constructor(options: ServerOptions) {
    this.dataDir = options.dataDir;
    this.admin = options.admin ? { user: options.admin.user || 'admin', password: options.admin.password } : null;
    this.dashboardDir = options.dashboardDir ?? null;
    this.webDir = options.webDir ?? null;
    if (options.workspaceOrigin !== undefined && !WORKSPACE_ORIGIN_RE.test(options.workspaceOrigin)) {
      throw new Error(`the workspace origin ${JSON.stringify(options.workspaceOrigin)} is not ${WORKSPACE_ORIGIN_HINT}`);
    }
    this.workspaceOrigin = options.workspaceOrigin ?? null;
    this.maxBlobBytes = options.maxBlobBytes ?? 200 * 1024 * 1024;
    this.keepAllMs = options.keepAllMs ?? 60 * 60 * 1000;
    this.stableMs = options.stableMs ?? 5 * 60 * 1000;
    this.log = options.log ?? (() => {});
  }
}
