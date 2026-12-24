/**
 * @workspace/utils — Pure algorithmic, path, lifecycle, concurrency, and
 * React-lifecycle utilities.
 *
 * Host-free: no `electron`, host IPC, or business state. DOM-adjacent React
 * hooks live here (`useDisposables`, `useEventListener`, `useDebouncedValue`);
 * boot-imported code imports the React-free `@workspace/utils/pure` entry.
 */

export * from "./pure";

export { useDisposables } from "./useDisposables";

export { useEventListener, type EventListenerOptions } from "./eventListener";

export { useDebouncedValue } from "./useDebouncedValue";
