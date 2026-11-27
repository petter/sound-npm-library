import { fileURLToPath } from "node:url";

import { defineConfig, type PlaygroundConfig } from "@sound-npm-library/playground";

const library = (path: string): string =>
  fileURLToPath(new URL(`../packages/sound-npm-library/src/${path}`, import.meta.url));

const config: PlaygroundConfig = defineConfig({
  title: "sound-npm-library",
  vite: {
    resolve: {
      // The library as source, not as built: an edit to the kit is heard at once.
      alias: [
        { find: /^sound-npm-library\/web$/, replacement: library("web/index.ts") },
        { find: /^sound-npm-library$/, replacement: library("index.ts") },
      ],
    },
  },
});

export default config;
