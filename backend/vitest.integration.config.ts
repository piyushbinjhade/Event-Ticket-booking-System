import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    setupFiles: ["./src/tests/integration/setup.ts"],
    include: ["src/tests/integration/**/*.test.ts"],
    fileParallelism: false,
  },
});
