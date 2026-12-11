import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  // ให้ Node.js โหลด SDK ฝั่งเซิร์ฟเวอร์โดยตรง (ไม่ bundle)
  serverExternalPackages: ["firebase-admin", "googleapis"],
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
