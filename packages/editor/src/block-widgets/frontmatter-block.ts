import type { Extension } from "@codemirror/state";
import { frontmatterBounds } from "../pure";
import { FRONTMATTER_WIDGET_THEME } from "./frontmatter-theme";
import { mountFrontmatter } from "../frontmatter/widget";
import type {
  FrontmatterEditFn,
  FrontmatterFetch,
  FrontmatterModel,
  ParseFrontmatterFn,
} from "../types";
import {
  blockHostFacet,
  blockWidgetSpecsFacet,
  type BlockWidgetSpec,
} from "./registry";

export const frontmatterBlockWidget: BlockWidgetSpec = {
  id: "frontmatter",
  claim: (probe) => probe.node === "YAMLFrontMatter",
  // `yamlFrontmatterExtension` consumes to EOF, so a draft `---\ntitle: x`
  // produces a node covering the whole note. Without a closing delimiter the
  // block must stay raw and editable: an explicit `null` declines the node.
  span: (source, host) => {
    // CodeMirror slices a closed YAMLFrontMatter node through the closer's
    // last character, omitting the newline `frontmatterBounds` requires after
    // a fence. Restoring that node-boundary newline decides the claim; capping
    // the replacement at the closer keeps a permissive grammar node from
    // hiding the note body.
    const bounds = frontmatterBounds(`${source.text}\n`);
    if (!bounds) return null;
    // Malformed YAML cannot mount the Properties panel; decline the node so it
    // stays raw editable source in Live Preview instead of an uneditable error
    // box (reveal is "never").
    const raw = `${source.text.slice(0, bounds.closeStart + 3)}\n`;
    if (host?.frontmatter?.parse && !host.frontmatter.parse(raw)) {
      return null;
    }
    return {
      from: source.from,
      to: Math.min(source.to, source.from + bounds.closeStart + 3),
    };
  },
  // Height estimate from the raw fence count; the parsed entries are not
  // available here (no host) and the formula only needs to reserve space.
  height: (source) => {
    const lines = source.text.split("\n").length;
    return Math.max(64, 40 + Math.max(1, lines - 2) * 32);
  },
  events: "own",
  editTrigger: "explicit",
  mount: (source, ui) => {
    const frontmatter = ui.host.frontmatter;
    // The group only registers this spec when a parser is injected; a parser
    // that returns null (malformed YAML) throws so the kernel shows the raw
    // block instead of silently hiding it.
    const bounds = frontmatterBounds(`${source.text}\n`);
    if (!bounds) throw new Error("frontmatter parse failed");
    const model: FrontmatterModel | null =
      frontmatter?.parse?.(
        `${source.text.slice(0, bounds.closeStart + 3)}\n`,
      ) ?? null;
    if (!model) throw new Error("frontmatter parse failed");
    return {
      el: mountFrontmatter(
        model,
        {
          edit: frontmatter?.edit,
          fetch: frontmatter?.fetch,
          isCollapsed: frontmatter?.isCollapsed,
          setCollapsed: frontmatter?.setCollapsed,
        },
        ui,
      ),
    };
  },
};

/**
 * The `blockWidgets` editor group (ADR-015 rule 14): registers the frontmatter
 * widget + its injected deps. The spec is only registered when a parser is
 * configured, so a read-only surface falls back to the dim line presentation.
 */
export function frontmatterBlockWidgetGroup(config: {
  parseFrontmatter?: ParseFrontmatterFn;
  editFrontmatter?: FrontmatterEditFn;
  onFetchTags?: (query: string) => Promise<string[]>;
  onFetchLinks?: (
    query: string,
  ) => Promise<Array<{ name: string; path: string }>>;
  isFrontmatterCollapsed?: () => boolean;
  setFrontmatterCollapsed?: (collapsed: boolean) => void;
}): Extension[] {
  const fetch: FrontmatterFetch = {
    onFetchTags: config.onFetchTags,
    onFetchLinks: config.onFetchLinks,
  };
  return [
    ...(config.parseFrontmatter
      ? [blockWidgetSpecsFacet.of(frontmatterBlockWidget)]
      : []),
    FRONTMATTER_WIDGET_THEME,
    blockHostFacet.of({
      frontmatter: {
        parse: config.parseFrontmatter,
        edit: config.editFrontmatter,
        fetch,
        isCollapsed: config.isFrontmatterCollapsed,
        setCollapsed: config.setFrontmatterCollapsed,
      },
    }),
  ];
}
