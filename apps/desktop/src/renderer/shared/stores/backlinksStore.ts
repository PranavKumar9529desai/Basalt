import { expectSuccess, queries } from "@workspace/platform";
import type { BacklinkEntry } from "../../features/vault";
import {
  createVaultPathQueryStore,
  type VaultPathQueryChangeBatch,
} from "./createVaultPathQueryStore";

export type BacklinksChangeBatch = VaultPathQueryChangeBatch;

export const useBacklinksStore = createVaultPathQueryStore<BacklinkEntry[]>({
  name: "backlinks",
  query: (path) => queries.get_backlinks({ path }).then(expectSuccess),
});
