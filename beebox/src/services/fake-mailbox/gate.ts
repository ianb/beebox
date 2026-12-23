/**
 * The `BBX_FAKE_GMAIL` gate (`plan:field-tests-into-journeys`).
 *
 * A journey points a spawned `bbx engine wakeup` at a fake mailbox by setting
 * `BBX_FAKE_GMAIL=<state file>`. A stray shell export could point a real box's
 * Gmail connector at synthetic mail, and nobody would notice: mail stops
 * arriving while sync keeps reporting success.
 *
 * So the gate fails closed, with exactly three outcomes:
 *   env unset               → null; the connector builds the real service.
 *   env set, a walk fixture → the file-backed fake.
 *   env set, any other box  → THROW. Never fall back to the real service,
 *                             never warn and continue.
 *
 * A walk fixture here is a box whose `_config/box.json` says
 * `fakeNotifications: true`. The shared rule (`lib/box-fixture.ts`) accepts any
 * value, which is the safe reading for notifications and the unsafe one for mail.
 */

import { ConnectorFatalError } from "../../connector.js";
import { fakeNotificationsValue } from "../../lib/box-fixture.js";
import type { GoogleGmailService } from "../google-gmail/core.js";
import { createFakeGmailFromState, loadFakeGmailState } from "./state-file.js";

/** The env var naming the fake mailbox's state file. */
export const FAKE_GMAIL_ENV = "BBX_FAKE_GMAIL";

/** `BBX_FAKE_GMAIL` was set against a box that is not a walk fixture.
 *  A {@link ConnectorFatalError}, so `bbx wakeup`'s connector loop rethrows it
 *  instead of counting it as one more failed sync and continuing. */
class FakeGmailNotPermittedError extends ConnectorFatalError {
  constructor({ boxRoot, statePath }: { boxRoot: string; statePath: string }) {
    super(
      `${FAKE_GMAIL_ENV}=${statePath} is set, but ${boxRoot} is not a journey walk box ` +
        "(no `fakeNotifications: true` in _config/box.json). Refusing to serve fake mail to a real box: " +
        `unset ${FAKE_GMAIL_ENV}, or use a box that journeys/prepare made.`,
    );
    this.name = "FakeGmailNotPermittedError";
  }
}

/**
 * The gate. Returns the file-backed fake when `BBX_FAKE_GMAIL` is set and the
 * box is permitted, `null` when the var is unset (the real path), and throws
 * otherwise.
 *
 * This is the ONLY read of `BBX_FAKE_GMAIL` on the connector path — callers
 * pass a box root, not an env-derived path.
 */
export async function resolveFakeGmailService(
  boxRoot: string,
): Promise<GoogleGmailService | null> {
  // TODO(env-migration): harness var, still a direct read (see lib/env.ts).
  const statePath = process.env[FAKE_GMAIL_ENV];
  if (!statePath) return null;
  if (fakeNotificationsValue(boxRoot) !== true) {
    throw new FakeGmailNotPermittedError({ boxRoot, statePath });
  }
  return createFakeGmailFromState(await loadFakeGmailState(statePath));
}
