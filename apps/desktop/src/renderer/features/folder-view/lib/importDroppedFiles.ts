import { expectSuccess } from "@workspace/platform";
import { getViewEndpoints } from "@workspace/views";
import { basename, basenameWithoutMd, isMarkdownPath } from "@workspace/utils";
import type { ViewServices } from "@workspace/views";

const MAX_NAME_ATTEMPTS = 50;

function isNameCollision(error: unknown): boolean {
  return /already contains|already exists/i.test(String(error));
}

/** Move an imported attachment into `targetFolder`, suffixing the name on collision. */
async function moveAttachmentIntoFolder(sourcePath: string, targetFolder: string): Promise<void> {
  let currentPath = sourcePath;
  const name = basename(sourcePath);
  const dot = name.lastIndexOf(".");
  const stem = dot > 0 ? name.slice(0, dot) : name;
  const extension = dot > 0 ? name.slice(dot) : "";

  for (let attempt = 0; attempt < MAX_NAME_ATTEMPTS; attempt += 1) {
    try {
      await getViewEndpoints().queries
        .move_paths({
          source_paths: [currentPath],
          destination_rel_path: targetFolder,
        })
        .then(expectSuccess);
      return;
    } catch (error) {
      if (!isNameCollision(error)) throw error;
      const nextName = `${stem}-${attempt + 1}${extension}`;
      await getViewEndpoints().queries
        .rename_path({ path: currentPath, new_name: nextName })
        .then(expectSuccess);
      currentPath = currentPath.replace(/[^/]+$/, nextName);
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
  services?: Pick<ViewServices, "refreshVaultTree">,
): Promise<void> {
  const errors: string[] = [];

  for (const file of files) {
    try {
      if (isMarkdownPath(file.name)) {
        const created = await getViewEndpoints().queries
          .create_note({
            name: basenameWithoutMd(file.name),
            parent: targetFolder || null,
          })
          .then(expectSuccess);
        await getViewEndpoints().queries
          .save_note({ path: created.path, content: await file.text() })
          .then(expectSuccess);
        continue;
      }

      const bytes = new Uint8Array(await file.arrayBuffer());
      const saved = await getViewEndpoints().queries
        .save_attachment({
          name: file.name,
          data: Array.from(bytes),
          note_path: null,
        })
        .then(expectSuccess);
      if (targetFolder && !saved.path.startsWith(`${targetFolder}/`)) {
        await moveAttachmentIntoFolder(saved.path, targetFolder);
      }
    } catch (error) {
      errors.push(`${file.name}: ${String(error)}`);
    }
  }

  await services?.refreshVaultTree?.();
  await refresh();
  if (errors.length > 0) throw new Error(errors.join("\n"));
}
