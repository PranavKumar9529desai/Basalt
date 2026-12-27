export const SITE = {
  name: "Basalt",
  version: "v0.9.0",
  tagline: "Your Obsidian vault. Without the plugin stack.",
  description:
    "Obsidian-first, local-first Markdown workspace powered by 19 native Rust crates. Open your folder as-is — no account, no cloud, no conversion.",
  docsUrl: "https://basalt-docs-83p.pages.dev/docs/intro",
  docsBaseUrl: "https://basalt-docs-83p.pages.dev",
  githubUrl: "https://github.com/PranavKumar9529desai/Basalt",
  releasesUrl: "https://github.com/PranavKumar9529desai/Basalt/releases/latest",
  issuesUrl: "https://github.com/PranavKumar9529desai/Basalt/issues",
  benchmarksUrl:
    "https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/benchmarks/README.md",
  architectureUrl:
    "https://github.com/PranavKumar9529desai/Basalt/blob/main/ARCHITECTURE.md",
  adrsUrl:
    "https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/adr/README.md",
  pluginsDocsUrl:
    "https://github.com/PranavKumar9529desai/Basalt/blob/main/apps/plugins/README.md",
  licenseUrl: "https://github.com/PranavKumar9529desai/Basalt/blob/main/LICENSE",
  installCommand: "bun run install:local",
} as const;

export interface NavItem {
  label: string;
  href: string;
  id: string;
}

export const NAV_ITEMS: NavItem[] = [
  { id: "workspace", label: "Workspace", href: "#workspace" },
  { id: "engine", label: "Engine", href: "#engine" },
  { id: "plugins", label: "Plugins", href: "#plugins" },
  { id: "themes", label: "Themes", href: "#themes" },
];

export interface FooterColumn {
  heading: string;
  links: { label: string; href: string; external?: boolean }[];
}

export const FOOTER_COLUMNS: FooterColumn[] = [
  {
    heading: "Product",
    links: [
      { label: "Workspace", href: "#workspace" },
      { label: "Engine & Benchmarks", href: "#engine" },
      { label: "WASM Plugins", href: "#plugins" },
      { label: "OKLCH Themes", href: "#themes" },
      { label: `Releases (${SITE.version})`, href: SITE.releasesUrl, external: true },
    ],
  },
  {
    heading: "Documentation",
    links: [
      { label: "Introduction", href: SITE.docsUrl, external: true },
      {
        label: "DQL & Bases Guides",
        href: `${SITE.docsBaseUrl}/docs/guides/bases`,
        external: true,
      },
      {
        label: "Kanban & Calendar",
        href: `${SITE.docsBaseUrl}/docs/guides/kanban`,
        external: true,
      },
      {
        label: "Architecture & ADRs",
        href: SITE.architectureUrl,
        external: true,
      },
      { label: "Plugin SDK (WIT)", href: SITE.pluginsDocsUrl, external: true },
    ],
  },
  {
    heading: "Project",
    links: [
      { label: "GitHub Repository", href: SITE.githubUrl, external: true },
      { label: "Issue Tracker", href: SITE.issuesUrl, external: true },
      { label: "Benchmarks Archive", href: SITE.benchmarksUrl, external: true },
      { label: "MIT License", href: SITE.licenseUrl, external: true },
    ],
  },
];
