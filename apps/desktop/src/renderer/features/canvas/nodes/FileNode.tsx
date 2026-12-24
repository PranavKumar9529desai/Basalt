import { memo, useEffect, useState, useMemo } from "react";
import { NodeResizer, type NodeProps } from "@xyflow/react";
import { expectSuccess } from "@workspace/platform";

import { type ViewServices, getViewEndpoints } from "@workspace/views";
import { useViewServices } from "@workspace/views/react";

import type { CanvasXYNode } from "../lib/mapper";
import { resolveCanvasColor } from "../lib/colors";
import { CardHandles } from "./CardHandles";
import { useCanvas } from "../lib/CanvasContext";
import { FileNodeContent } from "./FileNodeContent";
import { useCanvasNodeVisibility } from "../hooks/useCanvasNodeVisibility";
import { classifyMediaExtension, extensionOf, stemOf } from "@workspace/ui";
import { leafModeOrDefault } from "@workspace/utils";

function FileNodeInner({ data, selected }: NodeProps<CanvasXYNode>) {
  const canvas = useCanvas();
  const filePath = (data.file as string) || "";
  const subpath = data.subpath as string | undefined;
  const color = data.color as string | undefined;
  const borderColor = resolveCanvasColor(color, "var(--sat-layout-border)");

  let services: ViewServices | null = null;
  try {
    services = useViewServices();
  } catch {
    // View services may be omitted in isolated render tests
  }

  const ext = extensionOf(filePath);
  const mediaType = classifyMediaExtension(ext);

  // Note content state
  const [noteContent, setNoteContent] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [isMediaPlaying, setIsMediaPlaying] = useState(false);
  const { nodeRef, isVisible } = useCanvasNodeVisibility(
    selected || isMediaPlaying,
  );

  const resolvedTarget = useMemo(
    () => services?.findLinkTarget(filePath) ?? null,
    [services, filePath],
  );
  const resolvedNote = resolvedTarget?.type === "note" ? resolvedTarget : null;
  const isFolder = resolvedTarget?.type === "folder";
  const isMarkdown =
    !isFolder && (ext === "md" || ext === "" || mediaType === "other");

  // Load note text if it's markdown
  useEffect(() => {
    if (!isVisible || !isMarkdown || !filePath || isFolder) return;

    let isMounted = true;
    const targetPath = resolvedNote?.path || filePath;

    getViewEndpoints().queries
      .open_note({ path: targetPath })
      .then(expectSuccess)
      .then((content) => {
        if (isMounted) {
          setNoteContent(content);
          setLoadError(null);
        }
      })
      .catch((err) => {
        if (isMounted) {
          setLoadError(String(err));
          setNoteContent(null);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [isVisible, isMarkdown, filePath, isFolder, resolvedNote]);

  // Resolved media URL (images, video, audio)
  const mediaUrl = useMemo(() => {
    if (isMarkdown || !services?.resolveAsset || !filePath) return null;
    return services.resolveAsset(filePath);
  }, [isMarkdown, services, filePath]);

  const handleOpenNote = (e?: React.MouseEvent) => {
    e?.stopPropagation();
    if (!services || !filePath) return;
    if (resolvedTarget?.type === "folder") {
      services.revealFolder(resolvedTarget.path);
      return;
    }
    services.openNote(resolvedTarget?.path ?? filePath, {
      mode: e ? leafModeOrDefault(e.nativeEvent) : "current",
    });
  };

  const fileName =
    resolvedTarget?.type === "folder"
      ? resolvedTarget.name
      : stemOf(filePath) || filePath;

  return (
    <div ref={nodeRef} className="group relative w-full h-full">
      <NodeResizer
        minWidth={160}
        minHeight={100}
        isVisible={selected}
        onResizeEnd={() => canvas.saveNow()}
      />
      <CardHandles borderColor={borderColor} selected={selected} />

      <FileNodeContent
        display={{
          borderColor,
          fileName,
          filePath,
          subpath,
          isFolder,
          isMarkdown,
          isVisible,
          loadError,
          noteContent,
          mediaUrl,
          mediaType,
        }}
        onOpenNote={handleOpenNote}
        onMediaPlayingChange={setIsMediaPlaying}
      />
    </div>
  );
}

export const FileNode = memo(FileNodeInner);
