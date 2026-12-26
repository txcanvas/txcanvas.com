import type { NextConfig } from "next";

const config: NextConfig = {
  output: "export",
  devIndicators: false,
  transpilePackages: ["@txcanvas/core", "@txcanvas/sdk", "@txcanvas/ui"],
};

export default config;
