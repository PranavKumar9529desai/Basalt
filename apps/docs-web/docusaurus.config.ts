import { themes as prismThemes } from "prism-react-renderer";
import type { Config } from "@docusaurus/types";
import type * as Preset from "@docusaurus/preset-classic";

// This runs in Node.js - Don't use client-side code here (browser APIs, JSX...)

const config: Config = {
  title: "Basalt",
  tagline: "Obsidian-first, local-first Markdown workspace — native Rust speed",
  favicon: "img/favicon.ico",

  // Future flags, see https://docusaurus.io/docs/api/docusaurus-config#future
  future: {
    v4: true, // Improve compatibility with the upcoming Docusaurus v4
  },

  // Cloudflare Pages project domain
  url: "https://basalt-docs-83p.pages.dev",
  baseUrl: "/",

  onBrokenLinks: "throw",

  i18n: {
    defaultLocale: "en",
    locales: ["en"],
  },

  presets: [
    [
      "classic",
      {
        docs: {
          sidebarPath: "./sidebars.ts",
          editUrl:
            "https://github.com/PranavKumar9529desai/Basalt/tree/main/apps/docs-web/",
          onInlineTags: "warn",
        },
        blog: false,
        theme: {
          customCss: "./src/css/custom.css",
        },
      } satisfies Preset.Options,
    ],
  ],

  themeConfig: {
    image: "img/basalt-banner.png",
    colorMode: {
      respectPrefersColorScheme: true,
    },
    navbar: {
      title: "Basalt",
      logo: {
        alt: "Basalt logo",
        src: "img/basalt-mark-light.png",
        srcDark: "img/basalt-mark-dark.png",
      },
      items: [
        {
          type: "docSidebar",
          sidebarId: "docs",
          position: "left",
          label: "Docs",
        },
        {
          href: "https://github.com/PranavKumar9529desai/Basalt",
          label: "GitHub",
          position: "right",
        },
      ],
    },
    footer: {
      style: "dark",
      links: [
        {
          title: "Docs",
          items: [
            {
              label: "Introduction",
              to: "/docs/intro",
            },
            {
              label: "Architecture",
              to: "/docs/architecture/layers",
            },
          ],
        },
        {
          title: "Project",
          items: [
            {
              label: "GitHub",
              href: "https://github.com/PranavKumar9529desai/Basalt",
            },
            {
              label: "Issue tracker",
              href: "https://github.com/PranavKumar9529desai/Basalt/issues",
            },
          ],
        },
      ],
      copyright: `Basalt docs — built with Docusaurus.`,
    },
    prism: {
      theme: prismThemes.github,
      darkTheme: prismThemes.dracula,
    },
  } satisfies Preset.ThemeConfig,
};

export default config;
