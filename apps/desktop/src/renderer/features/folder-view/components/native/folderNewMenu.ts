import { createIconSvg } from "@workspace/icons";
import {
  mountVanillaButton,
  mountVanillaInput,
  mountVanillaPopover,
  type VanillaPopover,
} from "@workspace/ui/components/ui/vanilla-primitive";
import { DisposableStore } from "@workspace/utils/pure";

export interface FolderNewMenuOptions {
  readonly onCreateNote: () => Promise<unknown> | void;
  readonly onCreateFolder: (name: string) => Promise<unknown> | void;
  readonly onNotice: (message: string) => void;
}

export interface FolderNewMenuHandle {
  readonly element: HTMLButtonElement;
  destroy(): void;
}

/** Native "New" popover with new-note action and inline new-folder input. */
export function mountFolderNewMenu(
  options: FolderNewMenuOptions,
): FolderNewMenuHandle {
  const disposables = new DisposableStore();
  let destroyed = false;
  let creatingFolder = false;
  let folderName = "";
  let contentStore: DisposableStore | null = null;

  const trigger = document.createElement("button");
  trigger.type = "button";
  trigger.setAttribute("aria-label", "New item");
  trigger.className =
    "inline-flex h-6 items-center gap-1 rounded-[var(--sat-radius-md)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-2)] px-2.5 sat-type-compact font-medium text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]";
  const plusIcon = createIconSvg("plus", { size: 12 });
  if (plusIcon) trigger.appendChild(plusIcon);
  const label = document.createElement("span");
  label.textContent = "New";
  trigger.appendChild(label);

  let popover: VanillaPopover | null = null;
  let currentContent: HTMLDivElement | null = null;

  const close = () => {
    creatingFolder = false;
    folderName = "";
    popover?.setOpen(false);
  };

  const submitFolder = () => {
    const trimmed = folderName.trim();
    if (!trimmed) return;
    close();
    void Promise.resolve(options.onCreateFolder(trimmed)).catch(
      (error: unknown) => options.onNotice(String(error)),
    );
  };

  const renderContent = (content: HTMLDivElement | null) => {
    currentContent = content;
    contentStore?.dispose();
    contentStore = null;
    if (!content || destroyed) return;
    const store = new DisposableStore();
    contentStore = store;
    content.replaceChildren();
    const wrap = document.createElement("div");
    wrap.className = "flex w-52 flex-col gap-1";
    content.appendChild(wrap);

    const newNote = mountVanillaButton({
      type: "button",
      className:
        "flex h-7 w-full items-center gap-2 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-left text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
      onClick: () => {
        close();
        void Promise.resolve(options.onCreateNote()).catch((error: unknown) =>
          options.onNotice(String(error)),
        );
      },
    });
    const noteIcon = createIconSvg("new-file", { size: 14 });
    if (noteIcon) newNote.element.appendChild(noteIcon);
    const noteLabel = document.createElement("span");
    noteLabel.textContent = "New note";
    newNote.element.appendChild(noteLabel);
    store.add(() => newNote.destroy());
    wrap.appendChild(newNote.element);

    if (creatingFolder) {
      const row = document.createElement("div");
      row.className = "flex items-center gap-1 px-1.5 py-1";
      const input = mountVanillaInput({
        ariaLabel: "Folder name",
        value: folderName,
        className:
          "h-7 min-w-0 flex-1 rounded-[var(--sat-radius-sm)] border border-[var(--sat-layout-border)] bg-[var(--sat-surface-1)] px-2 sat-type-compact text-[var(--sat-text-primary)] placeholder:text-[var(--sat-text-muted)] focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-[var(--sat-accent-primary)]",
        attributes: { placeholder: "Folder name" },
        onValueChange: (value) => {
          folderName = value;
        },
      });
      store.add(() => input.destroy());
      input.element.setAttribute("aria-label", "Folder name");
      input.element.setAttribute("placeholder", "Folder name");
      const readInput = () => {
        folderName = (input.element as HTMLInputElement).value;
      };
      store.addEventListener(input.element, "input", readInput);
      store.addEventListener(input.element, "change", readInput);
      store.addEventListener(input.element, "keydown", (event) => {
        const key = (event as KeyboardEvent).key;
        if (key === "Enter") {
          event.preventDefault();
          readInput();
          submitFolder();
        } else if (key === "Escape") {
          event.preventDefault();
          creatingFolder = false;
          folderName = "";
          renderContent(currentContent);
        }
      });
      const create = mountVanillaButton({
        type: "button",
        ariaLabel: "Create",
        className:
          "inline-flex h-7 shrink-0 items-center rounded-[var(--sat-radius-sm)] bg-[var(--sat-accent-primary)] px-2 sat-type-compact font-medium text-[var(--sat-text-inverse)] hover:opacity-90",
        onClick: () => {
          readInput();
          submitFolder();
        },
      });
      create.element.textContent = "Create";
      store.add(() => create.destroy());
      row.append(input.element, create.element);
      wrap.appendChild(row);
      store.setTimeout(() => {
        (input.element as HTMLInputElement).focus();
      }, 0);
    } else {
      const newFolder = mountVanillaButton({
        type: "button",
        className:
          "flex h-7 w-full items-center gap-2 rounded-[var(--sat-radius-sm)] px-2 sat-type-compact text-left text-[var(--sat-text-primary)] hover:bg-[var(--sat-surface-3)]",
        onClick: () => {
          creatingFolder = true;
          folderName = "";
          renderContent(currentContent);
        },
      });
      const folderIcon = createIconSvg("folder-plus", { size: 14 });
      if (folderIcon) newFolder.element.appendChild(folderIcon);
      const folderLabel = document.createElement("span");
      folderLabel.textContent = "New folder";
      newFolder.element.appendChild(folderLabel);
      store.add(() => newFolder.destroy());
      wrap.appendChild(newFolder.element);
    }
  };

  popover = mountVanillaPopover({
    triggerEl: trigger,
    open: false,
    align: "end",
    side: "bottom",
    sideOffset: 4,
    className:
      "z-50 rounded-[10px] border border-[var(--sat-layout-border)] bg-[var(--sat-editor-popover-bg)] p-1 shadow-[var(--sat-shadow-lg)] outline-hidden",
    onOpenChange: (open) => {
      if (!open) {
        creatingFolder = false;
        folderName = "";
      }
      popover?.setOpen(open);
    },
    onContentChange: (content) => {
      renderContent(content);
    },
  });
  disposables.add(() => {
    contentStore?.dispose();
    contentStore = null;
    popover?.destroy();
    trigger.remove();
  });

  return {
    element: trigger,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      disposables.dispose();
    },
  };
}
