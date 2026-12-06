import type { NextConfig } from "next";

const config: NextConfig = {
  serverExternalPackages: ["playwright"],
  devIndicators: false,
  ...(process.env.NEXT_PUBLIC_REELBEACON_DESKTOP === "1"
    ? { output: "standalone", distDir: ".next-desktop" }
    : {}),
};

export default config;
