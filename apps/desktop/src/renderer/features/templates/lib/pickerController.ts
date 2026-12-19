import {
  createTemplatePickerSurface,
  PromptNav,
  type TemplatePickerSurface,
} from "@workspace/ui/components/prompt";

import { insertTemplate } from "./commands";
import { filterTemplates, useTemplatePickerStore } from "../store";

/** Imperative owner of template picker query, selection and shell. */
export class TemplatePickerController {
  private readonly nav: PromptNav;
  private readonly surface: TemplatePickerSurface;
  private readonly unsubscribe: () => void;
  private query = "";
  private wasOpen = useTemplatePickerStore.getState().isOpen;
  private syncingNav = false;
  private refreshing = false;
  private pendingRefresh = false;
  private suppressSurfaceSync = false;

  constructor() {
    this.nav = new PromptNav({
      wrap: true,
      pageSize: 8,
      onEscape: () => this.close(),
      onSelect: (index) => this.confirmIndex(index),
      onChange: () => {
        if (!this.syncingNav) this.refresh();
      },
    });
    const initial = useTemplatePickerStore.getState();
    this.surface = createTemplatePickerSurface({
      open: initial.isOpen,
      query: this.query,
      items: this.itemsFor(initial),
      isLoading: initial.isLoading,
      error: initial.error,
      selectedIndex: this.nav.selectedIndex,
      scrollRequest: this.nav.scrollRequest,
      onOpenChange: (open) => {
        if (!open) this.close();
      },
      onQueryChange: (value) => this.setQuery(value),
      onKeyDown: (event) => this.nav.onKeyDown(event),
      onHoverIndex: (index) => this.nav.hover(index),
      onSelect: (name) => this.confirm(name),
    });
    this.unsubscribe = useTemplatePickerStore.subscribe(() =>
      this.onStoreChange(),
    );
    this.refresh();
  }

  private itemsFor(state: { isOpen: boolean; templates: string[] }): string[] {
    return state.isOpen ? filterTemplates(state.templates, this.query) : [];
  }

  private onStoreChange(): void {
    const state = useTemplatePickerStore.getState();
    if (state.isOpen !== this.wasOpen) {
      this.wasOpen = state.isOpen;
      this.query = "";
      this.syncingNav = true;
      try {
        this.nav.setTotal(0);
        this.nav.reset();
      } finally {
        this.syncingNav = false;
      }
    }
    if (!this.suppressSurfaceSync) this.refresh();
  }

  private refresh(): void {
    if (this.refreshing) {
      this.pendingRefresh = true;
      return;
    }
    this.refreshing = true;
    try {
      const state = useTemplatePickerStore.getState();
      const items = this.itemsFor(state);
      this.syncingNav = true;
      try {
        this.nav.setTotal(items.length);
      } finally {
        this.syncingNav = false;
      }
      this.surface.update({
        open: state.isOpen,
        query: this.query,
        items,
        isLoading: state.isLoading,
        error: state.error,
        selectedIndex: this.nav.selectedIndex,
        scrollRequest: this.nav.scrollRequest,
      });
    } finally {
      this.refreshing = false;
    }
    if (this.pendingRefresh) {
      this.pendingRefresh = false;
      this.refresh();
    }
  }

  private setQuery(value: string): void {
    this.query = value;
    this.syncingNav = true;
    try {
      this.nav.reset();
    } finally {
      this.syncingNav = false;
    }
    this.refresh();
  }

  private close(): void {
    useTemplatePickerStore.getState().close();
  }

  private confirmIndex(index: number): void {
    const items = this.itemsFor(useTemplatePickerStore.getState());
    const name = items[index];
    if (name !== undefined) this.confirm(name);
  }

  private confirm(name: string): void {
    // Keep the surface focused while insertTemplate resolves the active
    // editor, matching the previous render-deferred close order.
    this.suppressSurfaceSync = true;
    try {
      this.close();
      void insertTemplate(name);
    } finally {
      this.suppressSurfaceSync = false;
    }
    this.refresh();
  }

  destroy(): void {
    this.unsubscribe();
    this.surface.destroy();
  }
}
