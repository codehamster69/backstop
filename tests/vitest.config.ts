import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // LiteSVM's native addon aborts (std::bad_alloc) inside worker threads; run in forked processes.
    pool: "forks",
    testTimeout: 60_000,
  },
});
