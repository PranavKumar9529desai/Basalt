import type { FC, Ref } from "react";
import "../../styles/sash.css";

export interface ResizeHandleProps {
  /** Which edge the panel sits on — the handle hugs the child-facing edge. */
  side?: "left" | "right";
  /** Painted accent state while a sash drag is active. */
  active?: boolean;
  /** Attached by the shared sash interaction, which owns key and role semantics. */
  ref?: Ref<HTMLDivElement>;
}

/**
 * Seam resize handle. The line, grab area and state colors come from sash.css;
 * this component only maps the dock side to a logical inline edge so RTL
 * mirrors the child-facing seam.
 */
export const ResizeHandle: FC<ResizeHandleProps> = ({
  side = "left",
  active = false,
  ref,
}) => {
  return (
    <div
      ref={ref}
      data-dock-sash={side}
      data-sash-orientation="vertical"
      data-sash-edge={side === "right" ? "start" : "end"}
      data-sash-active={active ? "true" : undefined}
      className="sat-sash"
    >
      <span aria-hidden="true" className="sat-sash-line" />
    </div>
  );
};
