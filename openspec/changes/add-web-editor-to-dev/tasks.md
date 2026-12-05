## 1. The web part

- [ ] 1.1 Declare `VAULTSYNC_DEV_WEB_PORT` (default 3100) in `packages/core/src/settings.ts` in an always-on section of its own, and regenerate `.env.example`
- [ ] 1.2 Add the part `web` to `scripts/dev.mjs`: probe the editor's port and report it by name when taken; run `packages/web/copy-assets.mjs`; start Next's development server (webpack, on that port) in `packages/web` as one child process with `VAULTSYNC_DEV_SERVER` set from the server's `PORT` setting; prefix its lines `[web]`
- [ ] 1.3 Print one `[dev]` line with the dashboard's and the editor's addresses once the server is listening and the editor is ready (each only when its part is running)
- [ ] 1.4 Root `package.json`: `dev` = `server dashboard web`, `dev:all` = `server dashboard web plugin`, `dev:web` = `node scripts/dev.mjs web`
- [ ] 1.5 `packages/web/next.config.mjs`: in the development phase only, redirect `/` to `/app/` with `basePath: false`

## 2. Tests and documentation

- [ ] 2.1 `packages/e2e/test/dev/dev.test.ts`: with `server` and `web` on free ports, the editor's page answers at `/app/`, its root redirects there, the page names the server's port, the addresses line is printed, and interrupting frees both ports; a taken editor port ends the command with a message naming it
- [ ] 2.2 README "Developing": the table and the command list; `packages/web/README.md`: the commands
- [ ] 2.3 Run `yarn typecheck`, `yarn test` and `openspec validate add-web-editor-to-dev --strict`
