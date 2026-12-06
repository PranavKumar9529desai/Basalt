import { expectSuccess, queries } from "@workspace/platform";
import type { OutgoingLinkEntry } from "../../features/vault";
import {
  createVaultPathQueryStore,
  type VaultPathQueryChangeBatch,
} from "./createVaultPathQueryStore";

export type OutgoingLinksChangeBatch = VaultPathQueryChangeBatch;

export const useOutgoingLinksStore = createVaultPathQueryStore<
  OutgoingLinkEntry[]
>({
  name: "outgoing-links",
  query: (path) => queries.get_outgoing_links({ path }).then(expectSuccess),
  bumpRevisionOnApply: true,
});
