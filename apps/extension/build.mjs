import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = dirname(fileURLToPath(import.meta.url));
const out = join(root, "dist");
/**
 * Website and API origin, baked in at build time. Defaults to the deployed
 * site, not localhost: this value decides where the popup's links go *and*
 * where every API call goes, so a default of localhost meant `pnpm build` —
 * and `pnpm zip`, which produces the Chrome Web Store artifact — silently
 * shipped an extension that talks to a dev server.
 *
 * For local development, set it explicitly:
 *   FOCAL_ORIGIN=http://localhost:3000 pnpm build
 */
const DEFAULT_ORIGIN = "https://focal-ai.vercel.app";
const origin = (process.env.FOCAL_ORIGIN ?? DEFAULT_ORIGIN).replace(/\/$/, "");
/** Shipped sites, always trusted for the /connect handoff regardless of build origin. */
const PUBLIC_ORIGINS = ["https://focal-ai.vercel.app/*", "https://focal.ai/*"];
const FOCAL_SITES = [...new Set([`${origin}/*`, ...PUBLIC_ORIGINS])];
/**
 * Browser tests can't click the toolbar button, which is what grants access to
 * a tab, so their build asks for its fixture sites up front. Never set this for
 * a build people install; `--zip` refuses it.
 */
const TEST_SITES = (process.env.FOCAL_TEST_SITES ?? "").split(",").filter(Boolean);
if (TEST_SITES.length > 0 && process.argv.includes("--zip")) throw new Error("FOCAL_TEST_SITES is for browser tests only");
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));

rmSync(out, { recursive: true, force: true });
mkdirSync(join(out, "popup"), { recursive: true });

const common = {
  bundle: true,
  target: "chrome120",
  define: { __FOCAL_ORIGIN__: JSON.stringify(origin) },
  logLevel: "info",
  minify: process.env.NODE_ENV === "production",
};

await build({ ...common, entryPoints: [join(root, "src/background.ts")], outfile: join(out, "background.js"), format: "esm" });
await build({ ...common, entryPoints: [join(root, "src/lens/main.ts")], outfile: join(out, "lens.js"), format: "iife" });
await build({ ...common, entryPoints: [join(root, "src/announce.ts")], outfile: join(out, "announce.js"), format: "iife" });
await build({ ...common, entryPoints: [join(root, "src/popup/popup.ts")], outfile: join(out, "popup/popup.js"), format: "esm" });
copyFileSync(join(root, "src/popup/popup.html"), join(out, "popup/popup.html"));

// Icons: required by the Chrome Web Store, and what the toolbar shows.
mkdirSync(join(out, "icons"), { recursive: true });
const ICON_SIZES = [16, 32, 48, 128];
for (const size of ICON_SIZES) {
  copyFileSync(join(root, `src/icons/icon-${size}.png`), join(out, `icons/icon-${size}.png`));
}
const icons = Object.fromEntries(ICON_SIZES.map((s) => [s, `icons/icon-${s}.png`]));

/**
 * Pins the extension id to `aekphmehgdiggfigdljomnmhgkjlanpj`.
 *
 * Without this, Chrome derives an unpacked extension's id from its absolute
 * install path, so it differs per worktree, per machine and per checkout —
 * and `/connect` has to be told which id to talk to. That mismatch is not
 * diagnosable from the page: it looks exactly like "no extension installed".
 *
 * This is a public key; it is not a secret, and it only fixes the id. The
 * matching private key (`crx-key.pem`, gitignored) is needed only to
 * self-host a signed `.crx` under the same id.
 */
const PUBLIC_KEY =
  "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAvAUeTFWW3CrxI03ze0t3ZARFqgz/in+tmoP88L1VNtDKOaN0tEtmD0Ied004kzWyv/xMYzTSDDsRsMBjrHs0euky89I3LkXKaW4/0NQDc0mXMo4F70sGQyusUzfOJSjcGV4slzzyk6MuYXP60pT2YHi2JwQrgaIRnKErMAeZk90EUABj7/L/VRgIqvfrvq/Vmo9ZZDOmhyOOSGfg1fvLEJRd+jb2PU+1NSEu0H2v9pc7KvlOR9rsu7RBlhACjeD32Dgdx70mqVjuf4zz4eqNoEHh6B4DS5djCTQgJvYTrV9mm6PDLTWwoq/VCt6LC+xW4g4GBFNMfDlPT8kezVW/TQIDAQAB";

const manifest = {
  manifest_version: 3,
  key: PUBLIC_KEY,
  name: "focal",
  description: "Press a button on any page, and focal points out what matters because of who you are and what you're doing.",
  version: pkg.version,
  minimum_chrome_version: "120",
  // No standing access to any site: activeTab opens the one tab the user
  // presses the button on. The host permission is focal's own API.
  permissions: ["storage", "activeTab", "scripting"],
  host_permissions: [`${origin}/*`, ...TEST_SITES],
  commands: { "read-page": { suggested_key: { default: "Alt+Shift+F" }, description: "Read this page for me" } },
  background: { service_worker: "background.js", type: "module" },
  // focal's own site only, so /connect can find the extension.
  content_scripts: [{ matches: FOCAL_SITES, js: ["announce.js"], run_at: "document_idle" }],
  icons,
  action: { default_title: "focal", default_popup: "popup/popup.html", default_icon: icons },
  // The build origin plus the deployed sites. A local build would otherwise
  // trust only localhost, so /connect on the real site could never hand the
  // extension a session. background.ts still checks sender.origin per message.
  externally_connectable: { matches: FOCAL_SITES },
  incognito: "spanning",
};
writeFileSync(join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);

if (process.argv.includes("--zip")) {
  const zip = join(root, `focal-extension-${pkg.version}.zip`);
  rmSync(zip, { force: true });
  execFileSync("zip", ["-qr", zip, "."], { cwd: out, stdio: "inherit" });
  console.log(`wrote ${zip}`);
}
