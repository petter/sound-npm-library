import { defineConfig, type ViteUserConfig } from "vitest/config";

const config: ViteUserConfig = defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    // The tests of the command line start Vite and render sounds: slower than a unit.
    testTimeout: 30_000,
  },
});

export default config;
