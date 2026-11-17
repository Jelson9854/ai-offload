import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // A separate build folder lets a test build run while `npm run dev` uses .next.
  distDir: process.env.NEXT_DIST_DIR ?? ".next",
  // Native / heavy packages stay out of the bundle. Playwright is never imported
  // by app code at all (only the worker uses it), but list it as a guard.
  serverExternalPackages: ["better-sqlite3", "jsdom", "playwright"],
};

export default nextConfig;
