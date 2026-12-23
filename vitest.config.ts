import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Several test files start their own Z3. Too many at once would fill the memory.
    maxWorkers: 4,
    // Starting Z3 is slow on a busy computer. This is no limit on correctness, only on time.
    testTimeout: 60_000,
    hookTimeout: 30_000,
  },
});
