---
id: 016cdf69-9b07-4cde-9103-b1b035d218c2
title: "Obsidian in the browser as an optional Compose profile"
status: done
priority: normal
tags:
  - task
projects:
  - "add-hosted-workspaces"
contexts:
  - server
  - deployment
dateCreated: 2026-12-05T22:30:00.000+01:00
dateModified: 2026-12-05T22:30:00.000+01:00
completedDate: 2026-12-05
---

linuxserver/obsidian behind Caddy, one workspace per user, off by default. All 28 tasks done, including the trial.

OpenSpec change: `openspec/changes/add-hosted-workspaces/` (proposal, design, specs, tasks)

## Checklist

- [x] Server: workspace origin setting and module
- [x] Server: session cookie, proxy check, sign-in page
- [x] Compose file, Caddyfile, `yarn hosted:users`
- [x] Trial with a real workspace
- [x] README and ARCHITECTURE
- [ ] Archive the change
