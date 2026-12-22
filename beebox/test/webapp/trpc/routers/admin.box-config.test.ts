// # admin.boxConfig / updateBoxConfig parity
//
// The `admin` tRPC procedures expose the owner-managed box settings. `boxConfig`
// returns `ownerEmail` and the selected agent engine. `updateBoxConfig` accepts
// Google services, allowed emails, and the engine, commits the change, and returns
// the saved fields.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { appRouter } from "../../../../src/webapp/trpc/routers.js";
import type { TrpcContext, TrpcUser } from "../../../../src/webapp/trpc/context.js";
import { makeTmpBox } from "../../../helpers/test-helpers.js";
import { trpcContext } from "../../../helpers/trpc-context.js";
import { simpleGit } from "simple-git";
import { chmod } from "node:fs/promises";
import { join } from "node:path";

// Owner context (ownerProcedure requires ctx.isOwner).
function caller(boxRoot: string, user?: TrpcUser | null) {
  const ctx: TrpcContext = trpcContext({ boxRoot, user: user === undefined ? { email: "owner@example.com", name: "Owner" } : user, isAuthenticatedOwner: true });
  return appRouter.createCaller(ctx);
}

// ## The box names its configured owner and grants access for the hub
void test("grantAccess adds one email for the owner and nobody else", async (t) => {
  t.teardown(() => { delete process.env.BBX_OWNER_EMAIL; });
  process.env.BBX_OWNER_EMAIL = "owner@example.com";
  const box = await makeTmpBox({ git: true });
  t.teardown(() => box.cleanup());
  await caller(box.root).admin.updateBoxConfig({ allowedEmails: ["first@example.com"] });
  // Two invites accepted together both land.
  await Promise.all(["Second@example.com", "third@example.com"].map((email) => caller(box.root).admin.grantAccess({ email })));
  const config = await caller(box.root).admin.boxConfig();
  t.check({ ownerEmail: config.ownerEmail, allowed: config.allowedEmails.toSorted() }, {
    ownerEmail: "owner@example.com",
    allowed: ["first@example.com", "second@example.com", "third@example.com"],
  });

  const member = appRouter.createCaller(trpcContext({ boxRoot: box.root, user: { email: "first@example.com", name: "First" }, isOwner: false, isAuthenticatedOwner: false }));
  t.check(await member.admin.grantAccess({ email: "friend@example.com" }).then(() => "allowed", (error) => error.code), "FORBIDDEN");
});

// ## updateBoxConfig writes googleServices and commits
void test("updateBoxConfig writes googleServices and commits", async (t) => {
  t.teardown(async () => {
    try {
      await box.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const box = await makeTmpBox({ git: true });
  const res = await caller(box.root).admin.updateBoxConfig({ googleServices: { calendar: true, gmail: false } });
  // The change was committed (a new commit exists on top of the box's initial one).
  const subject = (await simpleGit(box.root).log({ maxCount: 1 })).latest?.message;
  t.check(
    { res, subject },
    {
      res: {
        success: true,
        commitWarning: null,
        allowedEmails: [],
        googleServices: { calendar: true, gmail: false },
        agentEngine: "claude",
        agentModel: null,
        engines: { claude: true },
        claudeCodeTelemetry: "on",
        codexTelemetry: "off",
      },
      subject: "Update box config: googleServices",
    },
  );

  // ## boxConfig round-trips googleServices and exposes ownerEmail

  const cfg = await caller(box.root).admin.boxConfig();
  t.check(cfg, {
    boxSlug: "test",
    allowedEmails: [],
    publicUrl: null,
    ownerEmail: null,
    googleServices: { calendar: true, gmail: false },
    agentEngine: "claude",
    agentModel: null,
    openrouterModels: [],
    openrouterKeyGranted: false,
    engines: { claude: true },
    claudeCodeTelemetry: "on",
    codexTelemetry: "off",
  });

  // Missing engine configuration defaults to Claude, while a Codex selection is
  // persisted and returned through the same owner-only mutation.

  t.check(cfg.agentEngine, "claude");

  const engineResult = await caller(box.root).admin.updateBoxConfig({ agentEngine: "codex" });
  const engineConfig = JSON.parse(await box.read("_config/box.json"));
  t.check({ returned: engineResult.agentEngine, saved: engineConfig.agentEngine }, { returned: "codex", saved: "codex" });

  t.check((await caller(box.root).admin.boxConfig()).agentEngine, "codex");


  // Retired model pins are shown as the current model in Admin, matching the model
  // the runtime will use instead of presenting a working pin as unavailable.

  await box.write("_config/box.json", JSON.stringify({
    agentEngine: "codex",
    agentModel: "gpt-5.6-sol",
  }));
  t.check((await caller(box.root).admin.boxConfig()).agentModel, "gpt-6.2-sol");

  // An invalid configured engine is not presented as a valid Claude default. The
  // runtime rejects this value too, so Admin must surface the same configuration
  // failure instead of fabricating a usable-looking payload.

  await box.write("_config/box.json", JSON.stringify({ agentEngine: "other" }));
  const originalConsoleWarn = console.warn;
  console.warn = () => {};
  const invalidConfigResult = await caller(box.root).admin.boxConfig().then(
    () => "allowed",
    (error) => `${error.code}: ${error.message}`,
  );
  console.warn = originalConsoleWarn;
  t.check(invalidConfigResult, "PRECONDITION_FAILED: Box configuration is unreadable.");

  await box.write("_config/box.json", JSON.stringify({ agentEngine: "codex" }));

  // ## updateBoxConfig still accepts allowedEmails and filters non-emails

  const res2 = await caller(box.root).admin.updateBoxConfig({
    allowedEmails: [" A@Example.COM ", "a@example.com", "not-an-email"],
  });
  t.check(res2, {
    success: true,
    commitWarning: null,
    allowedEmails: ["a@example.com"],
    googleServices: {},
    agentEngine: "codex",
    agentModel: null,
    engines: { codex: true },
    claudeCodeTelemetry: "on",
    codexTelemetry: "off",
  });

  // ## empty input is rejected

  const err = await caller(box.root).admin.updateBoxConfig({}).then(() => "none", (e) => e.code);
  t.check(err, "BAD_REQUEST");
});

// ## Claude Code telemetry defaults on and the owner can turn it off
//
// The setting governs first-party runs only. Turning it off is saved,
// committed, and read by the spawn seam on the next run.
void test("The setting governs first-party runs only.", async (t) => {
  const { providerEnvAdditions } = await import("../../../../src/core/provider-env/core.js");
  const box = await makeTmpBox({ git: true });
  const before = (await caller(box.root).admin.boxConfig()).claudeCodeTelemetry;
  const saved = await caller(box.root).admin.updateBoxConfig({ claudeCodeTelemetry: "off" });
  const subject = (await simpleGit(box.root).log({ maxCount: 1 })).latest?.message;
  const env = await providerEnvAdditions({ boxRoot: box.root, model: "claude-opus-5-5", purpose: "test" });
  t.check(
    {
      before,
      saved: saved.claudeCodeTelemetry,
      after: (await caller(box.root).admin.boxConfig()).claudeCodeTelemetry,
      subject,
      env,
    },
    {
      before: "on",
      saved: "off",
      after: "off",
      subject: "Update box config: claudeCodeTelemetry",
      env: { DISABLE_TELEMETRY: "1", DISABLE_ERROR_REPORTING: "1" },
    },
  );

  await box.cleanup();
});

// ## Codex analytics default off and the owner can turn them on
void test("Codex analytics default off and the owner can turn them on", async (t) => {
  const box = await makeTmpBox({ git: true });
  const before = (await caller(box.root).admin.boxConfig()).codexTelemetry;
  const saved = await caller(box.root).admin.updateBoxConfig({ codexTelemetry: "on" });
  t.check([before, saved.codexTelemetry, (await caller(box.root).admin.boxConfig()).codexTelemetry], [
    "off",
    "on",
    "on",
  ]);

  await box.cleanup();
});

// ## A Git failure does not falsely report that the saved config rolled back
void test("A Git failure does not falsely report that the saved config rolled back", async (t) => {
  t.teardown(async () => {
    try {
      await rejectedCommitBox.cleanup();
    } catch (error) {
      t.error(error);
    }
  });
  const rejectedCommitBox = await makeTmpBox({ git: true });
  await rejectedCommitBox.write(".git/hooks/pre-commit", "#!/bin/sh\nexit 1\n");
  await chmod(join(rejectedCommitBox.root, ".git/hooks/pre-commit"), 0o755);
  const originalConsoleError = console.error;
  const commitErrors: unknown[][] = [];
  console.error = (...args) => commitErrors.push(args);
  const degraded = await caller(rejectedCommitBox.root).admin.updateBoxConfig({
    allowedEmails: ["member@example.com"],
  });
  console.error = originalConsoleError;
  const savedAfterRejection = JSON.parse(await rejectedCommitBox.read("_config/box.json"));
  t.check(
    { degraded, saved: savedAfterRejection.allowedEmails, logged: commitErrors },
    {
      degraded: {
        success: true,
        commitWarning: "Saved, but the Git commit failed.",
        allowedEmails: ["member@example.com"],
        googleServices: {},
        agentEngine: "claude",
        agentModel: null,
        engines: { claude: true },
        claudeCodeTelemetry: "on",
        codexTelemetry: "off",
      },
      saved: ["member@example.com"],
      logged: [
        [
          `[admin] box config was saved but its Git commit failed for ${rejectedCommitBox.root}:`,
          {
            name: "CommitDidNotLandError",
            message: `commit reported success but HEAD did not move in ${rejectedCommitBox.root} — a pre-commit or commit-msg hook most likely rejected it. Run \`git commit\` by hand to see the hook's output.`,
          },
        ],
      ],
    },
  );
});
