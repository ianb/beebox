/**
 * Google-services admin procedures (status / OAuth setup / disconnect), split
 * out of `admin.ts` to keep it under the line cap. Spread into the admin router
 * so the client paths stay `trpc.admin.googleStatus` etc.
 */

import { z } from "zod";
import * as fs from "node:fs/promises";
import { TRPCError } from "@trpc/server";
import { ownerProcedure } from "../../procedures.js";
import { getBoxGoogleClientCreds, createOAuth2Client, GOOGLE_SCOPES } from "../../../../google/auth.js";
import { centralTokenPath, googleTokensShared, legacySecretPath, loadGoogleTokens } from "../../../../google/token-store.js";
import { createGoogleOAuthState } from "../../../../google/oauth-state.js";
import { loadBoxConfig } from "../../../../core/box/config.js";
import { baseServerUrl } from "../../../base-server-url.js";
import { resolveBoxPublicUrl } from "../../../../lib/public-url.js";
import { readDocsApiDiagnosis, renderDocsApiProblem } from "../../../../connectors/google-drive/docs-api-status.js";
import { errorMessage } from "../../../../shared/error-guards.js";

/**
 * The open Docs API problem for the settings Drive line, or null. The page
 * renders `link` as its own control, so a message that ends with the link
 * drops it there and the URL shows once. A damaged status file must not break
 * the settings page; the `google-docs-api` health check already reports it.
 */
async function driveDocsApi(boxRoot: string): Promise<{ message: string; link: string | null } | null> {
  try {
    const diagnosis = await readDocsApiDiagnosis(boxRoot);
    if (diagnosis === null) return null;
    return { message: renderDocsApiProblem(diagnosis, { linkShownSeparately: true }), link: diagnosis.link };
  } catch (e) {
    console.error(`[admin] could not read the Google Docs API status for ${boxRoot}: ${errorMessage(e)}`);
    return null;
  }
}

export const googleAdminProcedures = {
  googleStatus: ownerProcedure.query(async ({ ctx }) => {
    const creds = await getBoxGoogleClientCreds(ctx.boxRoot);
    if (!creds) {
      const enabledServices: Record<string, boolean> = {};
      return {
        available: false,
        hasTokens: false,
        sharedSignIn: googleTokensShared(),
        needsReauthSince: null,
        scopes: GOOGLE_SCOPES,
        enabledServices,
        driveDocsApi: null,
      };
    }
    const tokens = await loadGoogleTokens(ctx.boxRoot);
    const config = await loadBoxConfig(ctx.boxRoot);
    const enabledServices: Record<string, boolean> = Object.fromEntries(
      Object.entries(config.googleServices ?? {}),
    );
    return {
      available: true,
      hasTokens: !!(tokens && tokens.refreshToken),
      // Disconnect removes the one token file, so it reaches the other boxes that use it.
      sharedSignIn: googleTokensShared(),
      // A stored refresh token that Google has since rejected — the tokens are
      // present but dead, so "Connected" would be a lie. See
      // plan:google-auth-reauth-health.
      needsReauthSince: tokens?.needsReauthSince ?? null,
      scopes: GOOGLE_SCOPES,
      enabledServices,
      // Drive is syncing Google Docs without the Docs API; see connectors/google-drive/docs-api-status.ts.
      driveDocsApi: await driveDocsApi(ctx.boxRoot),
    };
  }),

  googleSetup: ownerProcedure
    .input(z.object({ returnPath: z.string().optional() }))
    .mutation(async ({ input, ctx }) => {
      const creds = await getBoxGoogleClientCreds(ctx.boxRoot);
      if (!creds) {
        throw new TRPCError({
          code: "BAD_REQUEST",
          message:
            'Google OAuth not configured. Grant the "google-oauth-client-id" and "google-oauth-client-secret" secrets to this box.',
        });
      }
      // The configured URL only (box.json publicUrl, then env): the callback
      // route resolves the same one, and Google requires the two to match.
      const publicUrl =
        (await resolveBoxPublicUrl(ctx.boxRoot, { fallback: "http://localhost:3210" })) || "http://localhost:3210";
      const redirectUri = `${baseServerUrl(publicUrl)}/auth/google-services/callback`;
      const oauth2Client = await createOAuth2Client({ clientId: creds.clientId, clientSecret: creds.clientSecret, redirectUri });
      // Mint a one-time nonce (behind this owner wall) that the callback must
      // present back — the callback is reachable outside the auth wall, so the
      // nonce is what proves an owner initiated the grant. The returnPath rides
      // in the stored record, not the URL. See google-oauth-state.ts.
      const stateValue = createGoogleOAuthState({
        boxRoot: ctx.boxRoot,
        boxSlug: ctx.boxSlug,
        returnPath: input.returnPath ?? "admin",
        createdBy: ctx.user?.email ?? null,
      });
      const authUrl = oauth2Client.generateAuthUrl({
        access_type: "offline",
        scope: GOOGLE_SCOPES,
        prompt: "consent",
        state: stateValue,
      });
      return { authUrl };
    }),

  googleDisconnect: ownerProcedure.mutation(async ({ ctx }) => {
    // Removes the token file outside the box tree: with BBX_GOOGLE_TOKENS_FILE,
    // every box that names it loses Google; on a unit host, only this box.
    const central = centralTokenPath();
    if (central) {
      try {
        await fs.unlink(central);
      } catch (_e) {
        // Already gone — nothing to disconnect.
      }
    }
    // Also clean up a legacy per-box token file if present.
    try {
      await fs.unlink(legacySecretPath(ctx.boxRoot));
    } catch (_e) {
      // Already gone.
    }
    return { success: true };
  }),
};
