import { useEffect, useRef, useState } from "react";

export function useCanvasNodeVisibility(alwaysKeepLoaded = false) {
  const nodeRef = useRef<HTMLDivElement>(null);
  const [isIntersecting, setIsIntersecting] = useState(
    () => typeof IntersectionObserver === "undefined",
  );

  useEffect(() => {
    const node = nodeRef.current;
    if (!node || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.target === node) setIsIntersecting(entry.isIntersecting);
      }
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  return { nodeRef, isVisible: alwaysKeepLoaded || isIntersecting };
}
