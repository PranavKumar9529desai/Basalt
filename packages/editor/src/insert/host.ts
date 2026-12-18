import { Facet } from "@codemirror/state";
import type { InsertHostCapabilities } from "./types";

/** Host capabilities for insert entries (image picker/save), seeded from
 *  `EditorConfig` in the editor extension groups. Absent = no host. */
export const insertHostFacet = Facet.define<
  InsertHostCapabilities | undefined,
  InsertHostCapabilities | undefined
>({ combine: (values) => values[0] });
