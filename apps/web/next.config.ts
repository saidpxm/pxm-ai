import type { NextConfig } from "next";

// Security headers for the static export live in public/_headers because
// Next.js ignores headers() when output is set to "export".
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  poweredByHeader: false,
  reactStrictMode: true,
};

export default nextConfig;
