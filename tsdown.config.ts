import { defineConfig, type UserConfig } from "tsdown";

const config: UserConfig = defineConfig({
  entry: {
    index: "src/index.ts",
    web: "src/web/index.ts",
    node: "src/node/index.ts",
    cli: "src/node/bin.ts",
  },
  format: "esm",
  platform: "neutral",
  deps: { neverBundle: [/^node:/] },
  dts: true,
  sourcemap: true,
  clean: true,
  publint: true,
  attw: { profile: "esm-only" },
});

export default config;
