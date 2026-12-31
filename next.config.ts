import type { NextConfig } from "next";

// Cache Components is off on purpose: every staff, tenant and guest page is
// per-request and permission-checked, so we use plain dynamic rendering
// (DECISIONS D-027, risk R-10).
const nextConfig: NextConfig = {
  poweredByHeader: false,
  // The dev badge would sit on top of the phone bottom bar (D-089). Errors still show.
  devIndicators: false,
  // Document uploads go through server actions: 10 MB files plus multipart overhead.
  experimental: { serverActions: { bodySizeLimit: "11mb" } },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
