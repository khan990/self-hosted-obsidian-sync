---
id: 147e2305-7fc6-4c21-a304-72e54b086107
title: "Re-run the tests on main and push to origin"
status: open
priority: high
tags:
  - task
projects:
  - "housekeeping"
contexts:
  - repo
dateCreated: 2026-12-05T22:30:00.000+01:00
dateModified: 2026-12-05T22:30:00.000+01:00
---

main is ahead of origin and was not re-tested after the last two merges. Stop `yarn dev` first, then `yarn install`, `yarn typecheck`, `yarn test`.

## Checklist

- [ ] Stop `yarn dev`
- [ ] `yarn install`
- [ ] `yarn typecheck`
- [ ] `yarn test`
- [ ] `yarn build:web` and open `/app/`
- [ ] `git push origin main`
