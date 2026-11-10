import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // LiteSVM's native addon aborts (std::bad_alloc) inside worker threads; run in forked processes.
    pool: "forks",
    testTimeout: 60_000,
    // @pm-amm/sdk's ESM build does `import { BN } from "@anchor-lang/core"` (CommonJS); inlining
    // lets vite handle the interop.
    server: { deps: { inline: [/@pm-amm\/sdk/] } },
  },
});
