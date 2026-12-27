/**
 * Creates "Kumquat.app" (default: on the Desktop). Double-click it to start Kumquat locally
 * (web UI + worker) and open it in your browser. Re-run `npm run install:launcher` after moving the repo.
 */
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import sharp from "sharp";

const repo = process.cwd();
const target = path.resolve(process.argv[2] ?? path.join(os.homedir(), "Desktop"));
const app = path.join(target, "Kumquat.app");
const port = process.env.PORT ?? "3000";
const nodeDir = path.dirname(process.execPath);

const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <filter id="shadow" x="-20%" y="-20%" width="140%" height="150%">
      <feDropShadow dx="0" dy="14" stdDeviation="18" flood-color="#000" flood-opacity="0.45"/>
    </filter>
  </defs>
  <rect x="100" y="100" width="824" height="824" rx="188" fill="#0D1018" filter="url(#shadow)"/>
  <rect x="101.5" y="101.5" width="821" height="821" rx="186.5" fill="none" stroke="#2A3040" stroke-width="3"/>
  <!-- vertical 9:16 frame -->
  <rect x="338" y="214" width="348" height="596" rx="46" fill="#151A25" stroke="#9A80F5" stroke-width="22"/>
  <!-- F mark built from flowing bars -->
  <rect x="418" y="298" width="64" height="428" rx="32" fill="#9A80F5"/>
  <rect x="418" y="298" width="196" height="64" rx="32" fill="#B19EFF"/>
  <rect x="418" y="466" width="150" height="60" rx="30" fill="#D9CEFF"/>
  <circle cx="602" cy="674" r="30" fill="#9A80F5"/>
  <circle cx="602" cy="674" r="12" fill="#0D1018"/>
</svg>`;

async function makeIcns(resources: string) {
  const iconset = path.join(os.tmpdir(), `kumquat-${process.pid}.iconset`);
  fs.rmSync(iconset, { recursive: true, force: true });
  fs.mkdirSync(iconset, { recursive: true });
  const sizes: [number, string][] = [
    [16, "icon_16x16.png"], [32, "icon_16x16@2x.png"], [32, "icon_32x32.png"], [64, "icon_32x32@2x.png"],
    [128, "icon_128x128.png"], [256, "icon_128x128@2x.png"], [256, "icon_256x256.png"], [512, "icon_256x256@2x.png"],
    [512, "icon_512x512.png"], [1024, "icon_512x512@2x.png"],
  ];
  for (const [px, name] of sizes) {
    await sharp(Buffer.from(iconSvg), { density: 144 }).resize(px, px).png().toFile(path.join(iconset, name));
  }
  execFileSync("iconutil", ["-c", "icns", iconset, "-o", path.join(resources, "AppIcon.icns")]);
  fs.rmSync(iconset, { recursive: true, force: true });
  fs.writeFileSync(path.join(repo, "public/icon.svg"), iconSvg);
}

const launcher = `#!/bin/bash
# Kumquat launcher: starts the local web UI and worker if needed, then opens the browser.
APP_DIR="${repo}"
PORT="${port}"
URL="http://127.0.0.1:$PORT"
LOG_DIR="$APP_DIR/data/logs"
mkdir -p "$LOG_DIR"

# GUI-launched apps get a minimal PATH; add the node that installed this launcher plus common locations.
export PATH="${nodeDir}:/Library/Frameworks/Python.framework/Versions/3.12/bin:/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin:$PATH"

notify() { /usr/bin/osascript -e "display notification \\"$1\\" with title \\"Kumquat\\"" >/dev/null 2>&1; }
alert()  { /usr/bin/osascript -e "display alert \\"Kumquat\\" message \\"$1\\"" >/dev/null 2>&1; }

health() { /usr/bin/curl -fsS -m 3 "$URL/api/health" 2>/dev/null; }

if [ ! -d "$APP_DIR/node_modules" ]; then
  alert "Dependencies are missing in $APP_DIR. Open a terminal there and run: npm install"
  exit 1
fi

H="$(health)"
if [ -n "$H" ] && echo "$H" | /usr/bin/grep -q '"dataDir"'; then
  # Kumquat web is already up. Make sure the worker is too.
  if ! echo "$H" | /usr/bin/grep -q '"worker":{"alive":true'; then
    cd "$APP_DIR" && nohup npm run worker >> "$LOG_DIR/worker.log" 2>&1 &
  fi
  /usr/bin/open "$URL"
  exit 0
fi

if /usr/sbin/lsof -nP -iTCP:$PORT -sTCP:LISTEN >/dev/null 2>&1; then
  alert "Port $PORT is used by another program. Quit it, or start Kumquat on another port with: PORT=3210 npm run dev"
  exit 1
fi

notify "Starting Kumquat…"
cd "$APP_DIR" && PORT="$PORT" nohup npm run dev >> "$LOG_DIR/app.log" 2>&1 &

for i in $(seq 1 120); do
  sleep 1
  H="$(health)"
  if [ -n "$H" ] && echo "$H" | /usr/bin/grep -q '"dataDir"'; then
    /usr/bin/open "$URL"
    exit 0
  fi
done
alert "Kumquat did not start within 2 minutes. See $LOG_DIR/app.log"
exit 1
`;

const plist = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Kumquat</string>
  <key>CFBundleDisplayName</key><string>Kumquat</string>
  <key>CFBundleIdentifier</key><string>app.kumquat.launcher</string>
  <key>CFBundleVersion</key><string>1</string>
  <key>CFBundleShortVersionString</key><string>0.1</string>
  <key>CFBundleExecutable</key><string>Kumquat</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>LSUIElement</key><true/>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`;

async function main() {
  if (process.platform !== "darwin") throw new Error("The app launcher is macOS only. On other systems run: npm run dev");
  fs.rmSync(app, { recursive: true, force: true });
  const macos = path.join(app, "Contents/MacOS");
  const resources = path.join(app, "Contents/Resources");
  fs.mkdirSync(macos, { recursive: true });
  fs.mkdirSync(resources, { recursive: true });
  fs.writeFileSync(path.join(app, "Contents/Info.plist"), plist);
  fs.writeFileSync(path.join(macos, "Kumquat"), launcher, { mode: 0o755 });
  fs.chmodSync(path.join(macos, "Kumquat"), 0o755);
  await makeIcns(resources);
  // Ask Finder to refresh the icon cache for this bundle.
  fs.utimesSync(app, new Date(), new Date());
  console.log(`Created ${app}`);
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
