import { defineConfig } from "vitest/config";
export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    exclude: process.env.INTEGRATION === "true" ? [] : ["tests/integration/**"],
    testTimeout: 60000,
    hookTimeout: 120000,
  },
});
