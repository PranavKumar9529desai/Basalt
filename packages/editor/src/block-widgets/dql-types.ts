import type { QueryResult } from "./query-types";

/** DQL dependency injected by the feature layer. */
export type RunQueryFn = (dql: string) => Promise<QueryResult>;
