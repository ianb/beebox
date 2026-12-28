// # Paired devices are scoped to the person asking
//
// Anyone with box access may pair their own phone, so anyone with box access may
// see and unpair their own phone. `pairing.devices` and `pairing.revokeDevice` are
// `authedProcedure` and decide scope themselves rather than offering the UI a
// choice of two procedures: the owner reaches every device on the box, and a
// member reaches the devices they paired. The rule itself is pinned in
// `test/core/mobile/pairing.device-visibility.test.ts`; this is the gate over HTTP.

import { test } from "tap";
import "@ianbicking/tap-check/tap";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeTestServer } from "../../helpers/test-route-server.js";
import { bodyField, makeTmpBox } from "../../helpers/test-helpers.js";
import { trpcContext } from "../../helpers/trpc-context.js";
import { consoleLines } from "../../helpers/console-lines.js";
import { z } from "zod";
import { getOrCreateAgentToken } from "../../../src/core/agent/token.js";
import { appRouter } from "../../../src/webapp/trpc/routers.js";
import { signSession } from "../../../src/webapp/auth.js";
import { createMobilePairingTicket, redeemMobilePairingTicket } from "../../../src/core/mobile/pairing.js";

const authDir = await mkdtemp(join(tmpdir(), "bbx-pairing-scope-"));
const ORIGINAL_AUTH = process.env.BBX_AUTH_FILE;
const ORIGINAL_OWNER = process.env.BBX_OWNER_EMAIL;
process.env.BBX_AUTH_FILE = join(authDir, "auth.json");
process.env.BBX_OWNER_EMAIL = "priya@example.com";

const ctx = await makeTestServer({ openAccess: false });
await ctx.seed("_config/box.json", JSON.stringify({ allowedEmails: ["tomas@example.com"] }));

/** Pair a phone as `who`, the way `createTicket` records the pairer. */
async function pair(who: string | null, label: string): Promise<string> {
  const ticket = createMobilePairingTicket(ctx.boxRoot, { createdBy: who });
  const device = await redeemMobilePairingTicket(ctx.boxRoot, { pairingToken: ticket.token, deviceLabel: label });
  if (!device) throw new Error("the ticket did not redeem");
  return device.deviceId;
}

const DevicesPayload = z.object({ scope: z.string(), devices: z.array(z.looseObject({ id: z.string(), label: z.string() })) });

async function devicesAs(email: string) {
  const cookie = `bbx_session=${signSession({ email, name: email })}`;
  const response = await ctx.request({ method: "GET", url: "/api/trpc/pairing.devices", headers: { cookie } });
  return { status: response.statusCode, payload: DevicesPayload.parse(bodyField(response.body, "result", "data")) };
}

await pair("priya@example.com", "owner phone");
await pair("tomas@example.com", "member phone");
await pair(null, "a phone paired before pairers were recorded");

// ## The owner sees the whole box
void test("The owner sees the whole box", async (t) => {
  t.teardown(async () => {
    try {
      await plain.cleanup();
      await ctx.cleanup();
      if (ORIGINAL_AUTH === undefined) delete process.env.BBX_AUTH_FILE; else process.env.BBX_AUTH_FILE = ORIGINAL_AUTH;
      if (ORIGINAL_OWNER === undefined) delete process.env.BBX_OWNER_EMAIL; else process.env.BBX_OWNER_EMAIL = ORIGINAL_OWNER;
    } catch (error) {
      t.error(error);
    }
  });
  const errors = consoleLines(t, "error");
  const owner = await devicesAs("priya@example.com");
  t.check(`${owner.status} ${owner.payload.scope} ${owner.payload.devices.map((d) => d.label).join(" | ")}`, "200 box owner phone | member phone | a phone paired before pairers were recorded");

  // ## A member sees their own phone, and is told that is what they are seeing
  //
  // `scope: "own"` is what lets the panel head the list "Your paired devices"
  // instead of implying a one-line list is every device on the box.

  const member = await devicesAs("tomas@example.com");
  t.check(`${member.status} ${member.payload.scope} ${member.payload.devices.map((d) => d.label).join(" | ")}`, "200 own member phone");

  // ## A member cannot unpair a device that is not theirs
  //
  // The refusal is NOT_FOUND rather than FORBIDDEN: a distinct code would confirm
  // the id exists on this box.

  const ownerDeviceId = owner.payload.devices.find((d) => d.label === "owner phone")?.id ?? "";
  const memberDeviceId = member.payload.devices[0]?.id ?? "";
  const memberCookie = `bbx_session=${signSession({ email: "tomas@example.com", name: "tomas" })}`;

  async function unpairAsMember(deviceId: string) {
    const response = await ctx.request({
      method: "POST",
      url: "/api/trpc/pairing.revokeDevice",
      headers: { cookie: memberCookie, "content-type": "application/json" },
      payload: { deviceId },
    });
    return bodyField(response.body, "error") ? bodyField(response.body, "error", "data", "code") : "ok";
  }

  t.check(`somebody else's: ${await unpairAsMember(ownerDeviceId)}, their own: ${await unpairAsMember(memberDeviceId)}`, "somebody else's: NOT_FOUND, their own: ok");
  // The refusal reaches the server log with its reason, once:
  t.check(errors(), ["[trpc] mutation pairing.revokeDevice failed: Device not found"]);

  // ## A caller with no person behind it cannot pair at all
  //
  // The box agent's loopback bearer clears the auth wall as nobody.
  // Left alone it could mint a device recorded against nobody, which is owner-only
  // forever: it could pair a phone it could never unpair. `createTicket` refuses
  // instead, so the rule holds in both directions.

  const plain = await makeTestServer({ openAccess: false });
  const asMachine = await plain.request({
    method: "POST",
    url: "/api/trpc/pairing.createTicket",
    headers: { authorization: `Bearer ${getOrCreateAgentToken(plain.boxRoot)}` },
    payload: {},
  });

  t.check(`${asMachine.statusCode} ${bodyField(asMachine.body, "error", "data", "code")}`, "403 FORBIDDEN");
  t.check(errors(), ["[trpc] mutation pairing.createTicket failed: Pairing records who paired the device, so it needs a signed-in person."]);
});

// ## The browse key cannot pair a device on the machine's shared key store
//
// There it is the owner, but not the signed-in owner. A phone it paired would
// be the signed-in owner, so the pairing would hand it what it was refused.
void test("agent browsing on the shared store cannot pair a device", async (t) => {
  const box = await makeTmpBox();
  t.teardown(() => box.cleanup());
  const user = { email: "owner@example.com", name: "Owner" };
  const pairAs = (isAuthenticatedOwner: boolean) =>
    appRouter.createCaller(trpcContext({ boxRoot: box.root, user, isOwner: true, isAuthenticatedOwner, actor: "agent" })).pairing.createTicket()
      .then(() => "ok", (e) => e.code);
  t.check([await pairAs(false), await pairAs(true)], ["FORBIDDEN", "ok"]);
});
