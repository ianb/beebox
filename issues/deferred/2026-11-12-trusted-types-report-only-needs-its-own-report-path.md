---
title: "Trusted Types in Report-Only needs a place to send reports"
workstream: unattached
area: beebox
activate-on: 2027-02-12
category: exploration
filed-by: agent
discovered-by: agent
discovered-in: worktree-web-guidance-scan — modern-web-guidance-adoption F4 held
---

The modern-web-guidance adoption plan
([implemented](../../beebox/docs/implemented-plans/modern-web-guidance-adoption.md),
item F4) proposed a Trusted Types policy in the Report-Only CSP. It was held
because its reports would have crowded out `script-src` reports in one small log.
The report route and that log were removed on 2026-12-23, so nothing collects
violations now.

The app's CSP has been enforced since 2026-12-23, so it no longer sends a
Report-Only header.

To do F4: decide where violations go, then send
`require-trusted-types-for 'script'` in a second, Report-Only header. Read
`beebox/docs/content-security-policy.md` first.
