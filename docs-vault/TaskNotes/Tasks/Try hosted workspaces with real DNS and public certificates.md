---
id: 2e3c3f04-ef59-476e-abee-30d281ef6d9c
title: "Try hosted workspaces with real DNS and public certificates"
status: open
priority: normal
tags:
  - task
projects:
  - "add-hosted-workspaces"
contexts:
  - deployment
  - manual-check
dateCreated: 2026-12-05T22:30:00.000+01:00
dateModified: 2026-12-05T22:30:00.000+01:00
---

The trial used local certificates, arm64 and a tiny vault. Not tried: a public certificate authority, an x86-64 host, a vault of realistic size, the plugin signing in through the public sync address.

OpenSpec: "Findings from the trial" in `openspec/changes/add-hosted-workspaces/design.md`

## Checklist

- [ ] Two DNS names pointing at a server, ports 80 and 443 open
- [ ] Certificates obtained by Caddy
- [ ] Sign in and use Obsidian in the browser
- [ ] Install the plugin with BRAT inside the workspace, sign in with the public sync address
- [ ] An x86-64 host
- [ ] A vault of realistic size: note the memory used
