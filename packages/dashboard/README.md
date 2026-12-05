# @vaultsync/dashboard

The admin dashboard: a web page, served by the server at `/admin`, where an administrator sees who is connected and how much each user and machine changed, and manages users, devices and vault members.

It is a static bundle. It has no server of its own and talks only to the API of the server that serves it.

## Pages

| Route | Page |
| --- | --- |
| `#/` | Overview: connected clients, changes and conflicts for today, 7 or 30 days, changes by user split by machine, and the vaults. |
| `#/clients` | Connected clients and offline devices. |
| `#/users`, `#/users/:name` | The user list and creating a user; one user's devices, memberships and counts, with password reset, the administrator and disabled switches, and device revocation. |
| `#/vaults`, `#/vaults/:name` | The vault list; one vault's members, with adding, changing a role and removing. |

Routing uses the URL hash, so the server needs no fallback route.

## Layout

| Path | What it holds |
| --- | --- |
| `src/main.tsx` | Entry point: theme, query client, router. |
| `src/theme.ts` | The MUI theme: palette, typefaces, flat surfaces and hairline dividers. |
| `src/api.ts` | Calls to `/api/auth` and `/api/admin`, their response types, and the token, kept in `sessionStorage` so it ends with the browser tab. |
| `src/session.tsx` | Sign-in state for the pages: who is signed in, signing in and out, and returning to the sign-in page when the server answers 401. |
| `src/queries.ts` | The TanStack Query hooks. The overview, clients and vaults refetch every five seconds. |
| `src/format.ts` | Sizes, durations and dates, and the time ranges (today, 7 days, 30 days) sent to the server. |
| `src/components/` | The shell with the sidebar, the clients table, dialogs and small shared pieces. |
| `src/pages/` | One file per page. |
| `esbuild.config.mjs` | The build. |

## Commands

Run from the repository root:

```sh
yarn build:dashboard   # bundle to packages/dashboard/dist
yarn workspace @vaultsync/dashboard typecheck
```

To work on it, run `yarn dev` from the repository root: the bundle is rebuilt on every change, next to a running server. Reload `http://localhost:8787/admin/` to see the change; the server reads the files from disk on each request, so it does not restart for a dashboard edit. `yarn workspace @vaultsync/dashboard dev` rebuilds the bundle alone.

There is no separate development server and no live reload: the page is served by the real server under its real Content-Security-Policy, which allows connections to its own origin only.

## Things to know

- **Built with React, MUI and TanStack Query**, bundled by esbuild into `dist/index.html` and hashed files under `dist/assets/`.
- **Everything is bundled, fonts included.** The server sends a Content-Security-Policy that allows scripts, styles and fonts from its own origin only, and a self-hosted server may have no internet access. Do not add anything loaded from another host, and do not add inline scripts.
- **URLs in `index.html` are relative**, because the page is served under `/admin/`.
- **All dependencies are `devDependencies`.** Nothing here is needed at run time except the built files, which is how the server's production install stays small.
- **The server finds this package by name.** Its only export is `package.json`; the server resolves that and serves the `dist` folder beside it.
- **The visual design** follows the Paper file "obsidian sync server", artboard "Dashboard / Overview".
