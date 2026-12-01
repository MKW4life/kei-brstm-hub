import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  async rewrites() {
    return [{ source: "/music", destination: "/" }];
  },
};

export default nextConfig;
