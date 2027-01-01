export const SITE = {
  name: "Basalt",
  version: "v0.12.0",
  tagline: "Your Obsidian vault. Without the plugin stack.",
  description:
    "A native local-first Markdown workspace with Excalidraw, Dataview, tasks, kanban, calendar, bases, search, and knowledge graph built in. Open your existing folder as-is.",
  docsUrl: "https://basalt-web.pages.dev/docs/intro",
  docsBaseUrl: "https://basalt-web.pages.dev",
  githubUrl: "https://github.com/PranavKumar9529desai/Basalt",
  releasesUrl: "https://github.com/PranavKumar9529desai/Basalt/releases/latest",
  issuesUrl: "https://github.com/PranavKumar9529desai/Basalt/issues",
  benchmarksUrl:
    "https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/benchmarks/README.md",
  landingBenchmarksUrl:
    "https://github.com/PranavKumar9529desai/Basalt/blob/main/docs/benchmarks/2027-01-01-landing-perf-report.md",
  architectureUrl:
    "https://github.com/PranavKumar9529desai/Basalt/blob/main/ARCHITECTURE.md",
  pluginsDocsUrl:
    "https://github.com/PranavKumar9529desai/Basalt/blob/main/apps/plugins/README.md",
  licenseUrl: "https://github.com/PranavKumar9529desai/Basalt/blob/main/LICENSE",
  installCommand: "bun run install:local",
} as const;

export interface NavItem {
  label: string;
  href: string;
  id: string;
  external?: boolean;
}

export const NAV_ITEMS: NavItem[] = [
  { id: "workspace", label: "Built-in", href: "#workspace" },
  { id: "features", label: "Features", href: "#features" },
  { id: "speed", label: "Speed", href: "#speed" },
  { id: "themes", label: "Themes", href: "#themes" },
  { id: "docs", label: "Docs", href: SITE.docsUrl, external: true },
];

export interface FooterColumn {
  heading: string;
  links: { label: string; href: string; external?: boolean }[];
}

export const FOOTER_COLUMNS: FooterColumn[] = [
  {
    heading: "Product",
    links: [
      { label: "Native Plugin Stack", href: "#workspace" },
      { label: "Core Features", href: "#features" },
      { label: "Speed & Plain Files", href: "#speed" },
      { label: "Themes", href: "#themes" },
      { label: `Download (${SITE.version})`, href: "#download" },
    ],
  },
  {
    heading: "Guides",
    links: [
      { label: "Getting Started", href: SITE.docsUrl, external: true },
      { label: "Excalidraw & Canvas", href: `${SITE.docsBaseUrl}/docs/guides/drawing`, external: true },
      { label: "DQL & Bases", href: `${SITE.docsBaseUrl}/docs/guides/bases`, external: true },
      { label: "Tasks, Kanban & Calendar", href: `${SITE.docsBaseUrl}/docs/guides/kanban`, external: true },
      { label: "Architecture & Benchmarks", href: SITE.benchmarksUrl, external: true },
    ],
  },
  {
    heading: "Open Source",
    links: [
      { label: "GitHub", href: SITE.githubUrl, external: true },
      { label: "Releases", href: SITE.releasesUrl, external: true },
      { label: "Plugin SDK", href: SITE.pluginsDocsUrl, external: true },
      { label: "MIT License", href: SITE.licenseUrl, external: true },
    ],
  },
];
