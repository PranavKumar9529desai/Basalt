import type { FC } from "react";
import type { RibbonItemData } from "./RibbonItem";
import { RibbonItem } from "./RibbonItem";

export interface RibbonProps {
  /** Optional control in the ribbon's header band cell (the dock toggle). */
  bandItem?: RibbonItemData;
  topItems: RibbonItemData[];
  bottomItems: RibbonItemData[];
  activeId: string | null;
  className?: string;
}

export const Ribbon: FC<RibbonProps> = ({
  bandItem,
  topItems,
  bottomItems,
  activeId,
  className,
}) => {
  return (
    <div
      className={`sat-ribbon flex flex-col w-[var(--sat-chrome-ribbon-width)] shrink-0 h-full bg-[var(--sat-surface-2)]${className ? ` ${className}` : ""}`}
    >
      {/* Corner cell: the toggle shares the header band with the dock's icon row.
          No vertical seam here — the ribbon/dock divider starts below it. */}
      <div className="basalt-drag-region flex h-[var(--sat-chrome-header-height)] w-full items-center justify-center shrink-0 border-b border-[var(--sat-layout-divider,var(--sat-layout-border))]">
        {bandItem ? (
          <RibbonItem
            key={bandItem.id}
            {...bandItem}
            isActive={activeId === bandItem.id}
          />
        ) : null}
      </div>
      <div className="flex min-h-0 w-full flex-1 flex-col border-r border-[var(--sat-layout-divider,var(--sat-layout-border))]">
        <div className="flex flex-col items-center mt-2 px-1 gap-1.5">
          {topItems.map((item) => (
            <RibbonItem key={item.id} {...item} isActive={activeId === item.id} />
          ))}
        </div>
        <div className="flex flex-col items-center mt-auto mb-3 px-1 gap-1.5">
          {bottomItems.map((item) => (
            <RibbonItem key={item.id} {...item} isActive={activeId === item.id} />
          ))}
        </div>
      </div>
    </div>
  );
};
