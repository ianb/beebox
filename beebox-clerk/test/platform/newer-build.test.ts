import { test } from "tap";
import { findNewerBuild } from "../../src/platform/newer-build.js";

/** Chrome running `loaded`, with `disk` as the manifest file's text. */
function installFakeBuild(input: { loaded: string; disk: string }): void {
  // eslint-disable-next-line no-restricted-syntax -- test shim standing in for the chrome global
  (globalThis as { chrome?: unknown }).chrome = {
    runtime: {
      getURL: (path: string) => `data:application/json,${encodeURIComponent(path === "manifest.json" ? input.disk : "")}`,
      getManifest: () => ({ version_name: input.loaded }),
    },
  };
}

test("a build on disk that Chrome has not loaded is reported by name", async (t) => {
  installFakeBuild({ loaded: "0.1 · built 2026-08-06 10:00:00", disk: JSON.stringify({ version_name: "0.1 · built 2026-08-06 14:30:05" }) });
  t.equal(await findNewerBuild(), "0.1 · built 2026-08-06 14:30:05");
});

test("the running build, and a manifest with no build name, report nothing", async (t) => {
  installFakeBuild({ loaded: "0.1 · built 2026-08-06 10:00:00", disk: JSON.stringify({ version_name: "0.1 · built 2026-08-06 10:00:00" }) });
  t.equal(await findNewerBuild(), null);
  installFakeBuild({ loaded: "0.1", disk: "{}" });
  t.equal(await findNewerBuild(), null);
});
