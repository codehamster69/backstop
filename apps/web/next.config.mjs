/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // @backstop/core is a workspace package built to dist/ with extensionless ESM imports.
  transpilePackages: ["@backstop/core"],
  webpack: (config) => {
    config.resolve.fallback = { ...config.resolve.fallback, fs: false };
    // The SDK's ESM build rewrites @anchor-lang/core to default imports for raw Node; webpack
    // wants the CJS build, which interops cleanly.
    config.resolve.alias = {
      ...config.resolve.alias,
      // Keeper-only dynamic import inside the SDK; the browser never posts Pyth updates.
      "@pythnetwork/pyth-solana-receiver": false,
      "@backstop/sdk$": new URL("../../packages/sdk/dist/index.cjs", import.meta.url).pathname,
    };
    return config;
  },
};

export default nextConfig;
