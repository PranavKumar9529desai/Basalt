import type { ComponentType } from "react";
import type {
  ViewDescriptorMetadata,
  ViewPriority,
} from "@workspace/app-api";
import type { PreviewRenderProps } from "./preview";
import type { ViewProps } from "./view-props";

export type { ViewPlacement, ViewPriority, ViewSide } from "@workspace/app-api";

export type ViewComponent =
  | ComponentType<ViewProps>
  | ComponentType<Record<string, never>>;

interface ViewDescriptorBase extends ViewDescriptorMetadata {
  type: string;
  name: string;
  component: ViewComponent;
  preview?: ComponentType<PreviewRenderProps>;
}

type FileOwnedView = ViewDescriptorBase & {
  extensions: string[];
  dataMode: "text" | "binary";
};

type NonFileOwnedView = ViewDescriptorBase & {
  extensions?: undefined;
  dataMode?: "text" | "binary" | "none" | undefined;
};

export type ViewDescriptor = (FileOwnedView | NonFileOwnedView) & {
  priority?: ViewPriority;
};

export type ResolvedViewDescriptor = ViewDescriptor & {
  title: string;
  navigation: boolean;
};
