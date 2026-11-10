/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // @backstop/core is a workspace package built to dist/ with extensionless ESM imports.
  transpilePackages: ["@backstop/core"],
  webpack: (config) => {
    config.resolve.fallback = { ...config.resolve.fallback, fs: false };
    return config;
  },
};

export default nextConfig;
