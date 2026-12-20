import type { IconName } from "../icons";

export interface CommandItemProps {
  id: string;
  name: string;
  icon?: IconName;
  shortcut?: string;
  category?: string;
  badge?: string;
  indices?: readonly number[];
  isPinned?: boolean;
  isRecent?: boolean;
  canPin?: boolean;
}
