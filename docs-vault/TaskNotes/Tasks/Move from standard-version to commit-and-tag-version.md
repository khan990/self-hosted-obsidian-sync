---
id: 54d2d7ba-38d3-4058-afae-9e5469198d10
title: "Move from standard-version to commit-and-tag-version"
status: open
priority: low
tags:
  - task
projects:
  - "housekeeping"
contexts:
  - repo
dateCreated: 2026-12-05T22:30:00.000+01:00
dateModified: 2026-12-05T22:30:00.000+01:00
---

standard-version is no longer maintained; commit-and-tag-version is its fork.

Spec: `openspec/specs/plugin-distribution/spec.md`

## Checklist

- [ ] OpenSpec change (or confirm none is needed: no behaviour changes)
- [ ] Swap the dependency and `yarn release`
- [ ] Keep `.versionrc.json` working: tag without `v`, the three bumped files
