import { defineConfig } from "tsup";

// One Node ESM bundle per entry. @backstop/core's tsc output has extensionless relative imports that
// raw Node ESM cannot load, so it is bundled in. @backstop/sdk is already a self-contained dist.
export default defineConfig({
  entry: ["src/index.ts", "src/cli.ts"],
  format: ["esm"],
  platform: "node",
  target: "node20",
  sourcemap: true,
  clean: true,
  dts: { entry: ["src/index.ts"] },
  noExternal: ["@backstop/core"],
  external: ["@pythnetwork/pyth-solana-receiver"],
});
