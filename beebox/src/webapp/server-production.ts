/**
 * The server for production callers: `bbx serve`, `server-main.ts`, and the
 * `beebox/server` export. It supplies the one default the internal
 * constructors in `app.ts` refuse to assume: every chat run regenerates the
 * box's docs first.
 *
 * The default lives here, not in `app.ts`, because the test server imports
 * `app.ts`. An import of the docs generator there would put every command's
 * docs in every server test's import graph, and a change to any of them would
 * select those tests (plan:chat-docs-bootstrap-injection).
 */

import type { FastifyInstance } from "fastify";
import { generateDocs } from "../core/docs-gen/generate/core.js";
import type { BoxWork } from "../lib/box-maintenance/admission.js";
import type { InternalServerOptions, ServerBuildOptions } from "./server-types.js";
import * as app from "./server/app.js";

export { DEFAULT_PORT } from "./server/app.js";

/** `options`, with docs regeneration as the chat bootstrap unless it is decided. */
export function withProductionDefaults(options: InternalServerOptions): ServerBuildOptions {
  return { ...options, chatBootstrap: options.chatBootstrap === undefined ? generateDocs : options.chatBootstrap };
}

export async function startServer(options?: InternalServerOptions): Promise<void> {
  await app.startServer(withProductionDefaults(options ?? {}));
}

export async function createServer(options?: InternalServerOptions, startup?: ReadonlyMap<string, BoxWork>): Promise<FastifyInstance> {
  return app.createServer(withProductionDefaults(options ?? {}), startup);
}
