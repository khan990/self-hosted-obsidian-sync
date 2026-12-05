---
id: fb8a033b-79b2-445b-a39d-0d474c809282
title: "Create Excalidraw fixture drawings in Obsidian"
status: open
priority: high
tags:
  - task
projects:
  - "add-web-editor"
contexts:
  - web
  - manual-check
dateCreated: 2026-12-05T22:30:00.000+01:00
dateModified: 2026-12-05T22:30:00.000+01:00
---

Plain, compressed, with text elements, with an embedded image. Put them in `packages/web/test/fixtures/`; the existing test picks them up.

OpenSpec: task 6.1 in `openspec/changes/add-web-editor/tasks.md`

## Checklist

- [ ] A drawing saved without compression
- [ ] A drawing saved with compression
- [ ] A drawing with text elements
- [ ] A drawing with an embedded image
- [ ] Copy them into `packages/web/test/fixtures/`
- [ ] `yarn workspace @vaultsync/web test` passes
- [ ] Tick 6.1 in the change's tasks
