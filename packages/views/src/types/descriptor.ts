import type { ComponentType } from "react";
import type {
  ViewDescriptorMetadata,
  ViewFactory,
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
  preview?: ComponentType<PreviewRenderProps>;
}

/** Primary native descriptor shape backed by a `BasaltView` factory. */
type NativeViewFactoryShape = {
  createView: ViewFactory;
  /** @deprecated Legacy React component adapted behind `LegacyViewBridge`. */
  component?: ViewComponent;
};

/** Temporary legacy shape retained for React views until Stage 4 removal. */
type LegacyViewComponentShape = {
  createView?: ViewFactory;
  /** @deprecated Legacy React component adapted behind `LegacyViewBridge`. */
  component: ViewComponent;
};

type FileOwnedView = ViewDescriptorBase & {
  extensions: string[];
  dataMode: "text" | "binary";
};

type NonFileOwnedView = ViewDescriptorBase & {
  extensions?: undefined;
  dataMode?: "text" | "binary" | "none" | undefined;
};

export type ViewDescriptor = (FileOwnedView | NonFileOwnedView) &
  (NativeViewFactoryShape | LegacyViewComponentShape) & {
    priority?: ViewPriority;
  };

export type ResolvedViewDescriptor = ViewDescriptor & {
  title: string;
  navigation: boolean;
};
