/** From the module Vite makes of the project's sound files to the groups the page shows. */

import type * as catalogModule from "virtual:sound-playground/catalog";

import { extractDocs } from "../shared/docs.ts";
import type { Group } from "../shared/model.ts";
import { buildGroups } from "../shared/model.ts";
import type { Info } from "./state.ts";

export type Catalog = typeof catalogModule;

export function readCatalog(catalog: Catalog): { files: string[]; groups: Group[]; info: Info } {
  const groups = buildGroups(
    catalog.files.map((file) => ({
      file: file.file,
      docs: extractDocs(file.source),
      ...(file.module === undefined ? {} : { module: file.module }),
      ...(file.error === undefined ? {} : { error: file.error }),
    })),
  );
  return { files: catalog.files.map((file) => file.file), groups, info: catalog.info };
}
