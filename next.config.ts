import type { NextConfig } from "next";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

export default function config(phase: string): NextConfig {
  return {
    // Dev and production builds use separate folders. `npm run build` clears .next; if the live
    // dev server shared it, that deleted .next/dev and the running app reloaded in a loop.
    distDir: process.env.NEXT_DIST_DIR ?? (phase === PHASE_DEVELOPMENT_SERVER ? ".next-dev" : ".next"),
    turbopack: {
      // The home folder has its own package-lock.json, so without an explicit root Turbopack's
      // workspace inference can reach outside this project.
      root: process.cwd(),
      rules: {
        "*.css": {
          loaders: ["@tailwindcss/turbopack"],
          as: "*.css",
        },
      },
    },
    serverExternalPackages: ["sharp", "unpdf", "mammoth", "linkedom"],
    experimental: {
      agentUpgrade: "security",
    },
    allowedDevOrigins: ["127.0.0.1", "localhost"],
    poweredByHeader: false,
    devIndicators: false,
  };
}
