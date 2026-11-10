import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        deep: "#07161a", hull: "#0c2026", hull2: "#122b32", seam: "#1d3a42", seam2: "#2d525c",
        bone: "#efe9dc", mist: "#9fb2b5", fog: "#768e93",
        brass: "#e8b04a", brasshi: "#ffd485", brasslo: "#8a6521", brassink: "#1a1405",
        flare: "#ff5c4a", tide: "#5ad3a4",
        paper: "#f3ede0", paperink: "#12262b", papermute: "#5d6d6f", paperrule: "#d8ceb8", stamp: "#0e6470",
        // Legacy aliases so pages not yet redesigned keep compiling. DS07 deletes these.
        bg: "#07161a", panel: "#0c2026", raised: "#122b32", line: "#1d3a42",
        ink: "#efe9dc", dim: "#9fb2b5", faint: "#768e93",
        mint: "#e8b04a", coral: "#ff5c4a", amber: "#ffd485", sky: "#9fb2b5",
      },
      fontFamily: {
        display: ['"Fraunces Variable"', '"Iowan Old Style"', '"Palatino Linotype"', "Georgia", "serif"],
        sans: ['"Geist Variable"', '"Helvetica Neue"', "Arial", "sans-serif"],
        mono: ['"Geist Mono Variable"', "ui-monospace", "Menlo", "Consolas", "monospace"],
      },
      borderRadius: { tag: "4px", ctl: "6px", panel: "14px", paper: "3px" },
    },
  },
  plugins: [],
};

export default config;
