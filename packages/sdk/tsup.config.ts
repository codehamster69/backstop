import { readFileSync, writeFileSync } from "node:fs";
import { defineConfig } from "tsup";

// ESM + CJS with types.
// - @backstop/core's tsc output has extensionless relative imports raw Node ESM cannot load, so it is
//   bundled into both builds.
// - @pm-amm/sdk (bundled into the ESM build) and this package import named exports from the
//   CommonJS @anchor-lang/core, which raw Node ESM cannot do. After the ESM build those imports are
//   rewritten to a default import plus destructuring.
export default defineConfig([
  {
    entry: { index: "src/index.ts", usage: "src/usage.ts" },
    format: ["cjs"],
    dts: true,
    sourcemap: true,
    clean: true,
    noExternal: ["@backstop/core"],
    outExtension: () => ({ js: ".cjs" }),
  },
  {
    entry: { index: "src/index.ts", usage: "src/usage.ts" },
    format: ["esm"],
    dts: true,
    sourcemap: true,
    clean: false,
    noExternal: ["@pm-amm/sdk", "@backstop/core"],
    outExtension: () => ({ js: ".js" }),
    async onSuccess() {
      const file = "dist/index.js";
      let n = 0;
      const src = readFileSync(file, "utf8").replace(
        /^import \{([^}]+)\} from "@anchor-lang\/core";$/gm,
        (_m, names: string) => {
          const id = `__anchor${n++}`;
          return `import ${id} from "@anchor-lang/core";\nconst {${names.replace(/ as /g, ": ")}} = ${id};`;
        },
      );
      writeFileSync(file, src);
    },
  },
]);
