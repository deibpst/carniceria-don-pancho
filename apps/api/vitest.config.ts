import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["./src/test/globalSetup.ts"],
    fileParallelism: false, // los tests de integración comparten una BD
  },
});
