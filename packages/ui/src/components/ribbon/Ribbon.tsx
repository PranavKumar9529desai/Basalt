import type { FC } from "react";
import type { RibbonItemData } from "./RibbonItem";
import { RibbonItem } from "./RibbonItem";

export interface RibbonProps {
  topItems: RibbonItemData[];
  bottomItems: RibbonItemData[];
  activeId: string | null;
  className?: string;
}

export const Ribbon: FC<RibbonProps> = ({
  topItems,
  bottomItems,
  activeId,
  className,
}) => {
  const [firstItem, ...restTopItems] = topItems;
  return (
    <div className={`sat-ribbon flex flex-col w-[var(--sat-chrome-ribbon-width)] shrink-0 h-full border-r border-[var(--sat-layout-divider,var(--sat-layout-border))] bg-[var(--sat-surface-2)]${className ? ` ${className}` : ""}`}>
      {firstItem && (
        <div className="flex h-[var(--sat-chrome-header-height)] w-full items-center justify-center shrink-0">
          <RibbonItem
            key={firstItem.id}
            {...firstItem}
            isActive={activeId === firstItem.id}
          />
        </div>
      )}
      <div className="flex flex-col items-center mt-2.5 px-1 gap-2.5">
        {restTopItems.map((item) => (
          <RibbonItem key={item.id} {...item} isActive={activeId === item.id} />
        ))}
      </div>
      <div className="flex flex-col items-center mt-auto mb-3 px-1 gap-2.5">
        {bottomItems.map((item) => (
          <RibbonItem key={item.id} {...item} isActive={activeId === item.id} />
        ))}
      </div>
    </div>
  );
};
