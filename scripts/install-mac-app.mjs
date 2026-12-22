// macOS only: builds "DemoShop.app" (logo icon, double-click to launch) from this clone.
//   pnpm mac:app          install into ~/Applications
//   pnpm mac:app --remove delete it
//   pnpm mac:app --dir /Applications   install somewhere else
// The app is a small launcher that points at THIS folder. On each launch it updates the code (clones on
// the "stable" branch only, see scripts/update.mjs), starts the background server if it is not running,
// waits for it, then opens DemoShop in its own window. To update the app itself, update the
// repo (git pull, pnpm install); the launcher always runs the code in this folder.
import { spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import sharp from "sharp";

const root = join(import.meta.dirname, "..");
const args = process.argv.slice(2);
const dirFlag = args.indexOf("--dir");
const targetDir = dirFlag >= 0 ? args[dirFlag + 1] : join(homedir(), "Applications");
const app = join(targetDir, "DemoShop.app");
const say = (message) => console.log(`[mac-app] ${message}`);

if (process.platform !== "darwin") { say("This installer is for macOS. On other systems, use pnpm start."); process.exit(1); }
if (args.includes("--remove")) { rmSync(app, { recursive: true, force: true }); say(`Removed ${app}`); process.exit(0); }

const run = (cmd, argv) => { const r = spawnSync(cmd, argv, { encoding: "utf8" }); if (r.status !== 0) throw Error(`${cmd} failed: ${r.stderr?.trim() || r.error?.message}`); };

// Icon: the DemoShop wordmark in white on a navy rounded tile, using the macOS icon grid.
async function makeIcns(destination) {
  const logo = readFileSync(join(root, "public", "brand", "logo.svg"), "utf8");
  const path = logo.match(/<path[^>]*\sd="([^"]+)"/)?.[1];
  if (!path) throw Error("Could not read public/brand/logo.svg");
  const width = 600, height = Math.round(width * (235.849 / 2166.166)), scale = width / 2166.166;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
    <rect x="100" y="100" width="824" height="824" rx="185" fill="#041939"/>
    <g transform="translate(${(1024 - width) / 2} ${(1024 - height) / 2}) scale(${scale}) translate(-88.977 -132.14)"><path fill="#ffffff" d="${path}"/></g>
  </svg>`;
  const work = mkdtempSync(join(tmpdir(), "demoshop-icon-"));
  const base = join(work, "icon-1024.png");
  await sharp(Buffer.from(svg)).png().toFile(base);
  const iconset = join(work, "AppIcon.iconset");
  mkdirSync(iconset);
  for (const size of [16, 32, 128, 256, 512]) {
    run("sips", ["-z", String(size), String(size), base, "--out", join(iconset, `icon_${size}x${size}.png`)]);
    run("sips", ["-z", String(size * 2), String(size * 2), base, "--out", join(iconset, `icon_${size}x${size}@2x.png`)]);
  }
  run("iconutil", ["-c", "icns", iconset, "-o", destination]);
  rmSync(work, { recursive: true, force: true });
}

const launcher = `#!/bin/bash
# DemoShop launcher. Runs the app in this folder: ${root}
ROOT=${JSON.stringify(root)}
NODE=${JSON.stringify(process.execPath)}
# Apps start with a bare PATH; keep the one the installer saw so git and pnpm are found.
export PATH=${JSON.stringify(process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin")}
PORT=$(grep -E '^PORT=' "$ROOT/.env.local" 2>/dev/null | tail -1 | cut -d= -f2 | tr -d '"[:space:]')
PORT=\${PORT:-3000}
URL="http://localhost:$PORT"
LOG="$ROOT/.data/launcher.log"
mkdir -p "$ROOT/.data"
up() { curl -fs -m 2 "$URL/api/health" >/dev/null 2>&1; }

if [ ! -d "$ROOT" ]; then
  osascript -e 'display dialog "DemoShop cannot find its folder. It may have been moved or deleted. Run pnpm mac:app again from the new location." buttons {"OK"} with icon stop with title "DemoShop"'
  exit 1
fi
# Update first (only clones on the "stable" branch update; it never blocks opening the app).
"$NODE" "$ROOT/scripts/update.mjs" >> "$LOG" 2>&1
if ! up; then
  # Starts the background server and registers it to start at login (same as pnpm install does).
  "$NODE" "$ROOT/scripts/setup-background.mjs" --strict >> "$LOG" 2>&1
  for i in $(seq 1 60); do up && break; sleep 1; done
fi
if ! up; then
  osascript -e "display dialog \\"DemoShop could not start. Details: $LOG\\" buttons {\\"OK\\"} with icon stop with title \\"DemoShop\\""
  exit 1
fi
# Own window without browser tabs when Chrome is installed; otherwise the default browser.
if [ -d "/Applications/Google Chrome.app" ] || [ -d "$HOME/Applications/Google Chrome.app" ]; then
  open -na "Google Chrome" --args --app="$URL"
else
  open "$URL"
fi
`;

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>DemoShop</string>
  <key>CFBundleDisplayName</key><string>DemoShop</string>
  <key>CFBundleIdentifier</key><string>ca.demoshop.quote-tool</string>
  <key>CFBundleExecutable</key><string>DemoShop</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>1.0</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict></plist>
`;

try {
  if (!existsSync(join(root, "node_modules"))) throw Error("Run pnpm install first.");
  rmSync(app, { recursive: true, force: true });
  mkdirSync(join(app, "Contents", "MacOS"), { recursive: true });
  mkdirSync(join(app, "Contents", "Resources"), { recursive: true });
  writeFileSync(join(app, "Contents", "Info.plist"), plist);
  writeFileSync(join(app, "Contents", "MacOS", "DemoShop"), launcher);
  chmodSync(join(app, "Contents", "MacOS", "DemoShop"), 0o755);
  await makeIcns(join(app, "Contents", "Resources", "AppIcon.icns"));
  spawnSync("touch", [app]); // refresh Finder's icon cache
  say(`Installed ${app}`);
  say("Open it from Finder or Spotlight, or drag it to the Dock. Remove with: pnpm mac:app --remove");
} catch (error) {
  say(`Could not install: ${error.message}`);
  process.exitCode = 1;
}
