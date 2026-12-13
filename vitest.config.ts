import { defineConfig } from "vitest/config";

try {
  process.loadEnvFile();
} catch {
  // .env is optional (e.g., in CI)
}

export default defineConfig({});
