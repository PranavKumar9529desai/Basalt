// Setup for pure editor suites running under the `node` environment.
//
// Deliberately minimal: no jest-dom matchers, no requestIdleCallback polyfill,
// and no decoration/termination matchers. Those belong to the jsdom setup file
// (`./setup.ts`), which stays registered on the `@workspace/editor` project for
// the DOM, CodeMirror, widget, preview and lifecycle suites. Pure suites need
// only Vitest's globals, which the project config enables.
export {};
