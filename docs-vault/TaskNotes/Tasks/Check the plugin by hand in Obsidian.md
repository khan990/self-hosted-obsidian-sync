---
id: d7c85ad2-0f81-43cf-b350-64d0ba6fa216
title: "Check the plugin by hand in Obsidian"
status: open
priority: high
tags:
  - task
projects:
  - "add-user-accounts"
contexts:
  - plugin
  - manual-check
dateCreated: 2026-12-05T22:30:00.000+01:00
dateModified: 2026-12-05T22:30:00.000+01:00
---

Sign in from an empty vault, pick a vault, watch the first sync, switch vaults in a folder with notes, sign out, and upgrade from saved 0.1 settings.

OpenSpec: task 8.9 in `openspec/changes/add-user-accounts/tasks.md`

## Checklist

- [ ] `yarn build:plugin`, copy `main.js` and `manifest.json` into a test vault
- [ ] Sign in from an empty vault
- [ ] Pick a vault and watch the first sync
- [ ] Switch vaults in a folder that has notes
- [ ] Sign out
- [ ] Upgrade from saved 0.1 settings
- [ ] Tick 8.9 in `openspec/changes/add-user-accounts/tasks.md`
