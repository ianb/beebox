---
title: "Cloudflare 'Flexible' SSL leaves edge-to-origin traffic plain HTTP"
workstream: unattached
area: beebox
labels: [soft-launch]
filed-by: agent
discovered-in: worktree-security-report — operational inventory for the security report
priority: normal
design: ../../beebox/docs/unimplemented-plans/origin-tls.md
---

The public deploy path is Cloudflare-proxied DNS with SSL mode
"Flexible": HTTPS between the client and Cloudflare, but **plain HTTP
between Cloudflare's edge and the origin** — nginx listens on port 80
only and proxies to `127.0.0.1:3210` (`deploy/` + `docs/server/operations.md`).
Session cookies, box content, and credentials transit the public
internet unencrypted on that leg.

Fix direction: switch the zone to "Full (strict)" and give nginx a TLS
listener with an origin certificate (Cloudflare Origin CA certs are
free and purpose-built for this). Small, contained change to
`deploy/setup-server.sh`'s nginx config + a dashboard toggle — but note
the documented drift gap: `setup-server.sh` is not re-run by
`deploy.sh`, so the nginx change must be applied to the live server
manually.

Re-reviewed 2026-10-30: still Flexible with a port-80-only origin. The drift gap the body names is gone: deploy.sh now installs the repo-owned nginx site on every deploy, so a TLS listener would reach the server automatically.

Out of date in the body above: Replace the deploy/setup-server.sh nginx reference and the 'not re-run by deploy.sh' caveat with deploy/nginx/beebox.conf (installed by deploy.sh) and deploy/hetzner/create-server.sh (sets Flexible).

Paused 2026-10-30 by the boxholder. The fix is prepared but not active: see [Activation in the origin-tls plan](../../beebox/docs/unimplemented-plans/origin-tls.md#activation). Production still has the plaintext leg. This issue closes after the Cloudflare rule is live, not at merge.

## Check for the boxholder (2026-12-26)

The repository cannot show what Cloudflare does now. In the repository, nginx
still listens on port 80 only (`beebox/deploy/nginx/beebox.conf`), so the
traffic from Cloudflare to the server is plain HTTP, unless somebody changed the
server by hand.

To confirm it, open the Cloudflare dashboard, select the zone of the production
hostname, and read two places:

1. **SSL/TLS > Overview**: the encryption mode. "Flexible" means that the
   problem is present. "Full (strict)" means that this leg is encrypted and the
   certificate is checked. "Full" encrypts but does not check the certificate.
2. **Rules** (Configuration Rules, and Page Rules if there are any): a rule for
   the production hostname that sets SSL. Such a rule replaces the zone mode for
   that hostname.

If the result for the hostname is "Flexible", the fix is still the
[activation steps](../../beebox/docs/unimplemented-plans/origin-tls.md#activation).
Do not change the mode first: with no listener on port 443, "Full" or "Full
(strict)" takes the site down.
