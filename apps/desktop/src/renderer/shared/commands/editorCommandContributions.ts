/**
 * Lazy CodeMirror-dependent command contributions (ADR-0150).
 * Loaded when the first Markdown editor view mounts so `editor-controller`,
 * `codemirror-vendor`, and `editorBench` stay out of `hostVaultLoader`.
 */
import type { IDisposable } from "@workspace/utils/pure";
import type { CommandDeclaration } from "@workspace/commands/pure";
import type { ContributionHost } from "../services/ContributionHost";
import { featureOwner } from "../services/contributionHostInstance";
import { editorCommandDeclarationsAll } from "./editorCommands";
import { tableCommandDeclarations } from "./tableCommands";
import { devBenchmarkCommandDeclarations } from "./devBenchmarks";
import { devLensCommandDeclarations } from "./devLens";

export function editorAndTableCommandDeclarations(): CommandDeclaration[] {
  const declarations: CommandDeclaration[] = [
    ...editorCommandDeclarationsAll(),
    ...tableCommandDeclarations(),
  ];
  if (import.meta.env.DEV || __VITE_BENCH__) {
    declarations.push(
      ...devBenchmarkCommandDeclarations(),
      ...devLensCommandDeclarations(),
    );
  }
  return declarations;
}

export function allDevCommandDeclarations(): CommandDeclaration[] {
  return [
    ...devBenchmarkCommandDeclarations(),
    ...devLensCommandDeclarations(),
  ];
}

export function contributeEditorCommands(
  contributions: ContributionHost,
): IDisposable {
  return contributions.apply(featureOwner("editor-commands"), {
    commands: editorAndTableCommandDeclarations(),
  });
}
