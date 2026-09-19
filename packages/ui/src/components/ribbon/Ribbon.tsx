import type { FC } from "react";
import type { RibbonItemData } from "./RibbonItem";
import { RibbonItem } from "./RibbonItem";

export interface RibbonProps {
  topItems: RibbonItemData[];
  bottomItems: RibbonItemData[];
  activeId: string | null;
  onItemClick: (id: string) => void;
}

export const Ribbon: FC<RibbonProps> = ({
  topItems,
  bottomItems,
  activeId,
  onItemClick,
}) => {
  const [firstItem, ...restTopItems] = topItems;
  return (
    <div className="flex flex-col w-11 shrink-0 h-full border-r border-[var(--sat-layout-divider,var(--sat-layout-border))] bg-[var(--sat-surface-2)]">
      {firstItem && (
        <div className="flex h-9 w-full items-center justify-center shrink-0">
          <RibbonItem
            key={firstItem.id}
            {...firstItem}
            isActive={activeId === firstItem.id}
            onClick={onItemClick}
          />
        </div>
      )}
      <div className="flex flex-col items-center mt-1.5 space-y-1">
        {restTopItems.map((item) => (
          <RibbonItem
            key={item.id}
            {...item}
            isActive={activeId === item.id}
            onClick={onItemClick}
          />
        ))}
      </div>
      <div className="flex flex-col items-center mt-auto mb-1.5 space-y-1">
        {bottomItems.map((item) => (
          <RibbonItem
            key={item.id}
            {...item}
            isActive={activeId === item.id}
            onClick={onItemClick}
          />
        ))}
      </div>
    </div>
  );
};
