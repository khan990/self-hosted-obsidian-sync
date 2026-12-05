---
id: ff58632f-3484-466a-969f-12eae38937bc
title: "Convert the server to NestJS"
status: done
priority: normal
tags:
  - task
projects:
  - "foundations"
contexts:
  - server
dateCreated: 2026-12-05T22:30:00.000+01:00
dateModified: 2026-12-05T22:30:00.000+01:00
completedDate: 2026-12-05
---

The server as NestJS modules, same protocol and data directory.

Specs: `openspec/specs/server-runtime/spec.md`, `openspec/specs/sync-protocol/spec.md`, `openspec/specs/blob-storage/spec.md`, `openspec/specs/history-compaction/spec.md`

## Checklist

- [x] Modules for sync, blobs, storage, compaction, health
- [x] Same wire protocol and data directory
- [x] End-to-end tests pass against the compiled server
