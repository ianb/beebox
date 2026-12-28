---
title: "The Sign in with Google button on the login page is hard to notice"
workstream: bug-burn-down
area: beebox
labels: [login, ui]
filed-by: agent
discovered-by: Ian
discovered-in: main session — developer signing in, 2026-11-16
resolution: implemented
---

**Closed (implemented, 2026-12-26):** The agent took the lean of the question above: the button is above the email form, full width, with the Google logo.

On the login page, the Google option is a plain white button with gray text and a thin border. It sits below the email and password form and a small "or". It is easy to miss.

The button is `beebox/src/frontend/src/pages/login/components/GoogleSignInButton.tsx`, and `LoginPage.tsx` places it.

## Possible changes

- Add the Google "G" logo. Google's sign-in branding guidelines specify the logo, colors, and text for this button, and people recognize the result.
- Put the Google button above the password form when both methods are available. Or make the divider between the two methods more visible.

## Note 2026-12-26

There are two login pages. The one described above appears when a person follows a sign-in link inside the app. Opening `/auth/login` directly, or being sent there by the server, shows a plain page from `beebox/src/webapp/routes/auth/login-page.ts`. Google is only a text link there. A change should cover both.

**Question for the boxholder (2026-12-26):** Where should "Sign in with Google" go on the login page?

- Above the email form, as a full-width button with the Google logo: a person who uses Google sees it first. A person who uses a password looks one step lower.
- Below the form, where it is now, but with the logo and a clearer divider: the password form stays first, and the button is easier to see than today.

Either costs a small change to two files. Lean: above the form.
