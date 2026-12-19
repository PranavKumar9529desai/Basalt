import type React from "react";

export interface CommandItemProps {
  id: string;
  name: string;
  icon?: React.ReactNode;
  shortcut?: string;
  category?: string;
  badge?: string;
  indices?: readonly number[];
  isPinned?: boolean;
  isRecent?: boolean;
  canPin?: boolean;
}
