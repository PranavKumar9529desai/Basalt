import { expectSuccess, type EndpointTables } from "@workspace/platform";
import {
  basename,
  basenameWithoutMd,
  isMarkdownPath,
  joinPath,
  normalizePath,
} from "@workspace/utils";
import type { PathMove, ViewServices } from "@workspace/app-api";

const MAX_NAME_ATTEMPTS = 50;

function isNameCollision(error: unknown): boolean {
  return /already contains|already exists/i.test(String(error));
}

/** Move an imported attachment into `targetFolder`, suffixing the name on collision. */
async function moveAttachmentIntoFolder(
  sourcePath: string,
  targetFolder: string,
  runPathMove: ViewServices["runPathMove"],
  queries: EndpointTables["queries"],
): Promise<void> {
  const run = async (applyMove: () => Promise<PathMove[]>) => {
    if (runPathMove) await runPathMove(applyMove);
    else await applyMove();
  };
  let currentPath = sourcePath;
  const name = basename(sourcePath);
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";

  for (let attempt = 0; attempt < MAX_NAME_ATTEMPTS; attempt += 1) {
    try {
      await run(async () => {
        await queries
          .move_paths({
            source_paths: [currentPath],
            destination_rel_path: targetFolder,
          })
          .then(expectSuccess);
        return [
          {
            from: currentPath,
            to: normalizePath(joinPath(targetFolder, basename(currentPath))),
          },
        ];
      });
      return;
    } catch (error) {
      if (!isNameCollision(error)) throw error;
      const nextName = `${stem}-${attempt + 1}${extension}`;
      const from = currentPath;
      const to = currentPath.replace(/[^/]+$/, nextName);
      await run(async () => {
        await queries
          .rename_path({ path: from, new_name: nextName })
          .then(expectSuccess);
        return [{ from, to }];
      });
      currentPath = to;
    }
  }
  throw new Error(`could not find a free name for ${name}`);
}

/**
 * Import OS-dropped files into a vault folder.
 *
 * Markdown files become notes written through `create_note` + `save_note`;
 * every other file goes through the canonical attachment pipeline and is then
 * moved into the target folder. Name collisions inside the folder are suffixed
 * rather than replacing existing files.
 */
export async function importDroppedFiles(
  files: readonly File[],
  targetFolder: string,
  refresh: () => Promise<void>,
  services?: Pick<ViewServices, "refreshVaultTree" | "runPathMove" | "endpoints">,
): Promise<void> {
  if (!services?.endpoints) {
    throw new Error("folder-view drop import requires view service endpoints");
  }
  const queries = services.endpoints.queries;
  const bytes = services.endpoints.bytes;
  const errors: string[] = [];

  for (const file of files) {
    try {
      if (isMarkdownPath(file.name)) {
        const created = await queries
          .create_note({
            name: basenameWithoutMd(file.name),
            parent: targetFolder || null,
          })
          .then(expectSuccess);
        await queries
          .save_note({ path: created.path, content: await file.text() })
          .then(expectSuccess);
        continue;
      }

      const content = new Uint8Array(await file.arrayBuffer());
      const saved = await bytes
        .save_attachment_bytes(
          {
            name: file.name,
            note_path: null,
          },
          content,
        )
        .then(expectSuccess);
      if (targetFolder && !saved.path.startsWith(`${targetFolder}/`)) {
        await moveAttachmentIntoFolder(
          saved.path,
          targetFolder,
          services.runPathMove,
          queries,
        );
      }
    } catch (error) {
      errors.push(`${file.name}: ${String(error)}`);
    }
  }

  await services?.refreshVaultTree?.();
  await refresh();
  if (errors.length > 0) throw new Error(errors.join("\n"));
}
