import { cp, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import JavaScriptObfuscator from "javascript-obfuscator";
import { Arch, Platform, build } from "electron-builder";

const require = createRequire(import.meta.url);
const root = fileURLToPath(new URL("../", import.meta.url));
const staging = resolve(root, ".desktop-build");
const nextOutput = resolve(root, ".next-desktop");
const server = join(staging, "server");
const app = join(staging, "app");
const browserCache = join(staging, "win-browsers");
const { version } = require("../package.json");
const electronVersion = require("electron/package.json").version;
const artifact = `ReelBeacon-Setup-v${version}-win-x64.exe`;

function run(script, args, env = {}) {
  const command = spawnSync(process.execPath, [script, ...args], {
    cwd: root,
    env: { ...process.env, ...env },
    stdio: "inherit",
  });
  if (command.error) throw command.error;
  if (command.status !== 0) throw new Error(`${basename(script)} failed with status ${command.status}.`);
}

function protect(source, encodeStrings = true) {
  return JavaScriptObfuscator.obfuscate(source, {
    target: "node",
    compact: true,
    simplify: false,
    sourceMap: false,
    stringArray: encodeStrings,
    stringArrayThreshold: 0.35,
    stringArrayEncoding: encodeStrings ? ["base64"] : [],
    stringArrayCallsTransform: false,
    unicodeEscapeSequence: !encodeStrings,
  }).getObfuscatedCode();
}

async function protectApplicationBundles(directory) {
  const applicationText = /arencia_global|\/api\/(?:crawl|instagram\/session|tagged-position)|REELBEACON_PROFILE|Đang tìm Reel|Vị trí trong Tagged/;
  let protectedCount = 0;
  for (const entry of await readdir(directory, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    if (path.endsWith(".map")) {
      await rm(path);
    } else if (/\.(?:m?js|cjs)$/.test(path)) {
      const source = await readFile(path, "utf8");
      if (applicationText.test(source)) {
        // Playwright serializes server callbacks and runs them in the browser.
        await writeFile(path, protect(source, basename(directory) !== "server"));
        protectedCount++;
      }
    }
  }
  return protectedCount;
}

await mkdir(staging, { recursive: true });
const playwright = dirname(require.resolve("playwright/package.json"));
const playwrightCore = dirname(createRequire(join(playwright, "package.json")).resolve("playwright-core/package.json"));
const playwrightCli = join(playwright, "cli.js");
run(playwrightCli, ["install", "chromium", "--no-shell"], {
  PLAYWRIGHT_HOST_PLATFORM_OVERRIDE: "win64",
  PLAYWRIGHT_BROWSERS_PATH: browserCache,
});
const revisions = (await readdir(browserCache)).filter((name) => /^chromium-\d+$/.test(name));
if (revisions.length !== 1) throw new Error("Expected exactly one bundled Chromium build.");
const chromium = join(browserCache, revisions[0], "chrome-win64");

run(require.resolve("next/dist/bin/next"), ["build"], { NEXT_PUBLIC_REELBEACON_DESKTOP: "1" });
await Promise.all([server, app, join(staging, "browser")].map((directory) => rm(directory, { recursive: true, force: true })));
const standalone = join(nextOutput, "standalone");
const virtualStore = join(standalone, "node_modules", ".pnpm");
const tracedElectron = join(standalone, "node_modules", "electron");
await cp(standalone, server, {
  recursive: true,
  dereference: true,
  filter: (source) => source !== virtualStore && source !== tracedElectron,
});
await cp(join(virtualStore, "node_modules"), join(server, "node_modules"), { recursive: true, dereference: true });
await Promise.all([
  cp(playwright, join(server, "node_modules", "playwright"), { recursive: true }),
  cp(playwrightCore, join(server, "node_modules", "playwright-core"), { recursive: true }),
]);
await cp(join(nextOutput, "static"), join(server, ".next-desktop", "static"), { recursive: true });
await cp(join(root, "public"), join(server, "public"), { recursive: true });
await cp(chromium, join(staging, "browser"), { recursive: true });

await mkdir(app, { recursive: true });
await writeFile(join(app, "package.json"), JSON.stringify({
  name: "reelbeacon",
  version,
  main: "main.cjs",
  description: "Thu thập và xuất dữ liệu Reel được gắn thẻ",
}));
await writeFile(join(app, "main.cjs"), protect(await readFile(join(root, "desktop", "main.cjs"), "utf8")));

const directories = ["server", "static"].map((name) => join(server, ".next-desktop", name));
const protectedCount = (await Promise.all(directories.map(protectApplicationBundles))).reduce((total, count) => total + count, 0);
if (!protectedCount) throw new Error("Could not identify the compiled ReelBeacon bundles to protect.");
console.log(`Protected the desktop entry point and ${protectedCount} application bundles.`);

const installer = join(staging, "installer");
const icon = join(root, "desktop", "reelbeacon.ico");
const logo = join(root, "public", "reelbeacon.png");
const runtime = createRequire(join(server, "server.js"));
runtime("next");
runtime("playwright");
process.env.CSC_IDENTITY_AUTO_DISCOVERY = "false";
process.env.ELECTRON_CACHE = join(staging, "electron-cache");
process.env.ELECTRON_BUILDER_CACHE = join(staging, "builder-cache");
process.env.ELECTRON_BUILDER_COMPRESSION_LEVEL ??= "5";

await build({
  projectDir: app,
  publish: "never",
  targets: Platform.WINDOWS.createTarget("nsis", Arch.x64),
  config: {
    appId: "com.reelbeacon.desktop",
    productName: "ReelBeacon",
    electronVersion,
    asar: true,
    electronFuses: {
      runAsNode: false,
      enableNodeOptionsEnvironmentVariable: false,
      enableNodeCliInspectArguments: false,
      enableEmbeddedAsarIntegrityValidation: true,
      onlyLoadAppFromAsar: true,
    },
    npmRebuild: false,
    directories: { output: installer },
    files: ["main.cjs", "package.json"],
    win: { icon },
    nsis: {
      artifactName: artifact,
      oneClick: false,
      perMachine: false,
      differentialPackage: false,
      script: join(root, "desktop", "installer.nsi"),
      installerIcon: icon,
      uninstallerIcon: icon,
    },
    extraResources: [
      { from: join(staging, "browser"), to: "browser" },
      { from: logo, to: "reelbeacon.png" },
    ],
    afterPack: async ({ appOutDir }) => {
      // Copy the standalone dependencies without the app packager's node_modules filters.
      await cp(server, join(appOutDir, "resources", "server"), { recursive: true });
    },
  },
});

const release = join(root, "release", `v${version}`);
await mkdir(release, { recursive: true });
await cp(join(staging, "installer", artifact), join(release, artifact));
console.log(join(release, artifact));
