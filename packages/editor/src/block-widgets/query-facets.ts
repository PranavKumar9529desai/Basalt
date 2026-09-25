import { Facet } from "@codemirror/state";
import type { OpenLinkFn } from "./query-types";

export const openLinkFacet = Facet.define<
  OpenLinkFn | undefined,
  OpenLinkFn | undefined
>({
  combine: (values) => values[0],
});
