import { defineConfig } from "evalite/config";

export default defineConfig({
  maxConcurrency: 8,
  setupFiles: ["./evalite.setup.ts"],
  testTimeout: 600_000,
});
