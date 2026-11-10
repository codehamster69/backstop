import type { Config } from "tailwindcss";

const config: Config = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}", "./lib/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: "#07090d",
        panel: "#0e1218",
        raised: "#141a22",
        line: "#1e2631",
        ink: "#e7ecf3",
        dim: "#8b97a8",
        faint: "#5b6676",
        mint: "#3ddc97",
        coral: "#ff5c6c",
        amber: "#f5b544",
        sky: "#5eb6ff",
      },
      fontFamily: {
        sans: ["ui-sans-serif", "system-ui", "-apple-system", "Segoe UI", "Roboto", "Helvetica Neue", "Arial", "sans-serif"],
        mono: ["ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "Liberation Mono", "monospace"],
      },
      boxShadow: {
        glow: "0 0 0 1px rgba(61,220,151,0.25), 0 0 24px rgba(61,220,151,0.08)",
      },
    },
  },
  plugins: [],
};

export default config;
