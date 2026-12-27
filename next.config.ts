import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Browser tests can run beside a live dev server by using their own build folder.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  serverExternalPackages: ["sharp", "unpdf", "mammoth", "linkedom"],
  allowedDevOrigins: ["127.0.0.1", "localhost"],
  poweredByHeader: false,
  devIndicators: false,
};

export default nextConfig;
