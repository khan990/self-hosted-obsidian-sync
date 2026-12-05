---
id: f4dddef5-1d36-4198-b03d-94619a846c19
title: "Make collaborative editing produce fewer conflicts"
status: open
priority: high
tags:
  - task
projects:
  - "backlog"
contexts:
  - sync
  - web
  - plugin
dateCreated: 2026-12-05T20:29:11.000+01:00
dateModified: 2026-12-05T20:29:11.000+01:00
---

Two people typing in the same note end up with conflict copies far too easily. Raised on 2026-12-05 after using the web editor and the plugin together.

Why it happens today: every save sends the whole file, and when two devices changed it the versions are merged **line by line**. Two edits to the same line (the same paragraph, in prose) cannot be merged, so one side becomes a conflict copy. With saves every 150 ms on both sides, typing in one paragraph together hits this constantly.

Where the current behaviour is written down:
- `openspec/specs/conflict-resolution/spec.md` (merge, conflict copies, edit against delete)
- `openspec/specs/client-sync-engine/spec.md` and `openspec/specs/sync-protocol/spec.md`
- "The web editor and the remote vault client" in `ARCHITECTURE.md`
- Non-Goals in `openspec/changes/add-web-editor/design.md` (the live cursor was left out for the same reason: it needs a protocol message)

Directions to weigh in the proposal, cheapest first:
1. **Merge inside a line.** Fall back to a word or character merge when the line merge overlaps, so two edits to different parts of one paragraph combine. No protocol change.
2. **Fewer stale saves.** Apply a remote change to the open note before the next local save goes out, so most saves start from the current version.
3. **Operations instead of whole files** for notes that are open on several devices at once (a CRDT such as Yjs, or operational transformation). Real collaborative editing with cursors, but a new protocol message, new server state, and a migration plan: the wire protocol and the data directory are compatibility surfaces.

Whatever is chosen must keep the rule that no edit is ever lost.

## Checklist

- [ ] Reproduce and measure: two devices typing in one paragraph, count the conflict copies
- [ ] OpenSpec proposal (`/openspec-propose`) comparing the directions above
- [ ] Review the plan
- [ ] Apply the tasks, with end-to-end tests of two devices typing at once
- [ ] Archive the change
