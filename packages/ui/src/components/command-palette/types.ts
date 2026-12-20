import type { IconDescriptor } from "../icons";

export interface CommandItemProps {
  id: string;
  name: string;
  icon?: IconDescriptor;
  shortcut?: string;
  category?: string;
  badge?: string;
  indices?: readonly number[];
  isPinned?: boolean;
  isRecent?: boolean;
  canPin?: boolean;
}
