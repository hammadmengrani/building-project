import type { NextConfig } from "next";

const studioBackend = process.env.STUDIO_BACKEND_URL || "http://127.0.0.1:8504";

const nextConfig: NextConfig = {
  experimental: {
    agentFeedback: true,
  },
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async rewrites() {
    return [
      {
        source: "/api/:path*",
        destination: `${studioBackend}/api/:path*`,
      },
      {
        source: "/output/:path*",
        destination: `${studioBackend}/output/:path*`,
      },
    ];
  },
};

export default nextConfig;
