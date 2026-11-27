/** The names the Vite plugin, the loader and the page agree on. */

import { fileURLToPath } from "node:url";

/** The module that lists every sound file of the project. */
export const CATALOG = "virtual:sound-playground/catalog";
/** The library, as the project resolves it. */
export const LIBRARY = "virtual:sound-playground/library";
/** Prefix of one sound file, by its path from the project root. */
export const FILE = "virtual:sound-playground/file/";
/** Where the page asks the server about snapshots. */
export const API = "/__sound-playground/";
/** The header a request that changes something must carry: other sites cannot send it. */
export const API_HEADER = "x-sound-playground";

/** The folder of this package: built or not, this file sits one level below it. */
export const PACKAGE_ROOT: string = fileURLToPath(new URL("..", import.meta.url));
/** The page, as source: Vite compiles it. */
export const UI_ROOT: string = fileURLToPath(new URL("../ui", import.meta.url));
