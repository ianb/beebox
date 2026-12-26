/** Every entry point a person, box agent or developer can use, read from the code. */
import { SURFACE } from "../../../beebox/src/cli/entry/surface-data.js";
import { z } from "zod";
import type { Snapshot } from "./snapshot.js";

const ROUTERS = "beebox/src/webapp/trpc/routers/";

function all(text: string, pattern: RegExp): string[] {
  return [...text.matchAll(pattern)].map((match) => match[1] ?? "");
}

const packageSchema = z.object({ scripts: z.record(z.string(), z.string()).optional() });

function scriptsOf(text: string | undefined): string[] {
  return Object.keys(packageSchema.parse(JSON.parse(text ?? "{}")).scripts ?? {});
}

/** First path part below `dir`, without its extension. */
function membersOf(params: { snapshot: Snapshot; dir: string; suffix?: string }): string[] {
  const { snapshot, dir, suffix } = params;
  const names = snapshot.paths
    .filter((path) => path.startsWith(dir))
    .map((path) => path.slice(dir.length).split("/"))
    .filter((parts) => (suffix === undefined ? parts.length > 1 : (parts[0] ?? "").endsWith(suffix)))
    .map((parts) => (parts[0] ?? "").slice(0, suffix === undefined ? undefined : -suffix.length));
  return [...new Set(names)];
}

export function listSurfaces(snapshot: Snapshot): string[] {
  const found = new Set<string>(SURFACE.map((entry) => `verb:${entry.name}`));
  const add = (prefix: string, names: string[]): void => {
    for (const name of names) found.add(`${prefix}:${name}`);
  };
  for (const [path, text] of snapshot.text) {
    if (path.startsWith(ROUTERS)) {
      const router = (path.slice(ROUTERS.length).split("/")[0] ?? "").replace(/\.ts$/, "");
      add("trpc", all(text, /^ {2}(\w+): \w*[Pp]rocedure\b/gm).map((name) => `${router}.${name}`));
    } else if (path.startsWith("beebox/src/webapp/")) {
      add("http", all(text, /\b(?:app|server|fastify|scope|instance|root)\.(?:get|post|put|delete|all)(?:<[^(]*>)?\(\s*["'`](\/[^"'`]*)/g));
    } else if (path.startsWith("beebox/src/frontend/src/main/")) {
      add("page", all(text, /path: "([^"]+)"/g));
    } else if (path.startsWith("beebox/src/schemas/")) {
      add("card", all(text, /\bcardSchema\(\s*"([a-z][\w-]*)"/g));
    }
  }
  add("plugin", membersOf({ snapshot, dir: "beebox/src/plugins/" }));
  add("connector", membersOf({ snapshot, dir: "beebox/src/connectors/" }));
  add("migration", membersOf({ snapshot, dir: "beebox/src/scripts/migrate/" }));
  add("procedure", membersOf({ snapshot, dir: "beebox/templates/procedures/", suffix: ".procedure.card" }));
  add("script", scriptsOf(snapshot.text.get("beebox/package.json")));
  return [...found].toSorted();
}

export function surfaceMatches(pattern: string, surface: string): boolean {
  return pattern.endsWith("*") ? surface.startsWith(pattern.slice(0, -1)) : pattern === surface;
}

/** tRPC subscriptions run over one WebSocket, so a request log never names them. */
export function listSubscriptions(snapshot: Snapshot): Set<string> {
  const found = new Set<string>();
  for (const [path, text] of snapshot.text) {
    if (!path.startsWith(ROUTERS)) continue;
    const router = (path.slice(ROUTERS.length).split("/")[0] ?? "").replace(/\.ts$/, "");
    for (const part of text.split(/^(?= {2}\w+: \w*[Pp]rocedure\b)/m).slice(1)) {
      if (/\.subscription\(/.test(part)) found.add(`trpc:${router}.${(/\w+/.exec(part) ?? [""])[0]}`);
    }
  }
  return found;
}
