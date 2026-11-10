import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // @pm-amm/sdk's ESM build does `import { BN } from "@anchor-lang/core"` (CommonJS); inlining
    // lets vite handle the interop.
    server: { deps: { inline: [/@pm-amm\/sdk/] } },
  },
});
