import { defineConfig } from "wxt";

// Date-stamp the build so chrome://extensions shows when the loaded copy was
// last built. Chrome caps each version component at 65535, so YYMMDD (260613)
// won't fit in one part — split it: 0.1.<YY>.<MMDD> (e.g. 0.1.26.613). Each
// part stays under 65535 and the value increases monotonically over time, so
// Chrome still treats a newer build as an upgrade. `version_name` is a
// free-form label Chrome displays as-is — that's where the plain date lives,
// with the time, so the popup can tell two builds of one day apart
// (src/platform/newer-build.ts).
// Evaluated at build time (this config is loaded fresh per `wxt build`).
const built = new Date();
const pad = (n: number): string => String(n).padStart(2, "0");
const buildDate = `${built.getFullYear()}-${pad(built.getMonth() + 1)}-${pad(built.getDate())}`;
const buildTime = [built.getHours(), built.getMinutes(), built.getSeconds()].map(pad).join(":");
const dateVersion =
  `0.1.${built.getFullYear() % 100}.` +
  `${(built.getMonth() + 1) * 100 + built.getDate()}`;

// Local browser testing only (`pnpm build:browse`, which `BROWSE_CLERK=1
// bin/browse` runs when stale): `CLERK_DEV_HOST_PERMISSIONS` grants those hosts
// at install, so an automated browser can read the page and enable a box
// without Chrome's permission prompt or a toolbar click. That build goes to
// `dist-browse/`, never `dist/`; real builds keep host access per-origin and
// user-granted.
function readDevHostPermissions(
  env: Record<string, string | undefined>,
): string[] {
  const raw = env["CLERK_DEV_HOST_PERMISSIONS"];
  return raw === undefined ? [] : raw.split(",").filter((host) => host !== "");
}
const devHostPermissions = readDevHostPermissions(process.env);

export default defineConfig({
  srcDir: "src",
  outDir: devHostPermissions.length > 0 ? "dist-browse" : "dist",
  modules: ["@wxt-dev/module-react"],
  // MV3 for every target; WXT would otherwise build Firefox as MV2.
  manifestVersion: 3,
  manifest: ({ browser }) => ({
    name: "Bee Box Clerk",
    description: "Browser companion for Bee Box",
    version: dateVersion,
    version_name: `0.1 · built ${buildDate} ${buildTime}`,
    permissions: [
      "tabs",
      "storage",
      // Firefox has no sidePanel API; WXT maps the sidepanel entrypoint to
      // its sidebar_action instead.
      ...(browser === "firefox" ? [] : ["sidePanel"]),
      "contextMenus",
      "scripting",
      "activeTab",
    ],
    // Host access is granted per-origin when the user enables a box —
    // never broadly at install time.
    optional_host_permissions: ["http://*/*", "https://*/*"],
    ...(devHostPermissions.length > 0
      ? { host_permissions: devHostPermissions }
      : {}),
    // Shares the beebox "box" mark (frontend public/icons/icon-512.png),
    // resized to the Chrome extension sizes — clerk is the box's browser
    // companion, so it carries the same icon rather than a placeholder square.
    icons: {
      "16": "/icon-16.png",
      "32": "/icon-32.png",
      "48": "/icon-48.png",
      "128": "/icon-128.png",
    },
    // Firefox requires an add-on ID for anything beyond a temporary install,
    // and a data-collection declaration for new add-ons. Clerk sends page
    // content only to the person's own box, never to the developer.
    ...(browser === "firefox"
      ? {
          browser_specific_settings: {
            gecko: {
              id: "clerk@beebox.run",
              data_collection_permissions: { required: ["none"] },
            },
          },
        }
      : {}),
  }),
});
