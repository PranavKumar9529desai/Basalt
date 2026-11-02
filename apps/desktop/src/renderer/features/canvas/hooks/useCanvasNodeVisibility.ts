import { useEffect, useRef, useState } from "react";

const visibilityCallbacks = new Map<Element, (isVisible: boolean) => void>();
let visibilityObserver: IntersectionObserver | null = null;

function observeNode(
  element: Element,
  onVisibilityChange: (isVisible: boolean) => void,
): () => void {
  visibilityCallbacks.set(element, onVisibilityChange);
  visibilityObserver ??= new IntersectionObserver((entries) => {
    for (const entry of entries) {
      visibilityCallbacks.get(entry.target)?.(entry.isIntersecting);
    }
  });
  visibilityObserver.observe(element);

  return () => {
    visibilityObserver?.unobserve(element);
    visibilityCallbacks.delete(element);
    if (visibilityCallbacks.size === 0) {
      visibilityObserver?.disconnect();
      visibilityObserver = null;
    }
  };
}

export function useCanvasNodeVisibility(alwaysKeepLoaded = false) {
  const nodeRef = useRef<HTMLDivElement>(null);
  const [isIntersecting, setIsIntersecting] = useState(
    () => typeof IntersectionObserver === "undefined",
  );

  useEffect(() => {
    const node = nodeRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    return observeNode(node, setIsIntersecting);
  }, []);

  return { nodeRef, isVisible: alwaysKeepLoaded || isIntersecting };
}
