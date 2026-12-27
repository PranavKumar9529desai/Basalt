import type { APIRoute } from "astro";
import { getDocs, docUrl, SECTION_META, type DocEntry } from "../lib/docs";

const SITE = "https://basalt-docs-83p.pages.dev";

export const GET: APIRoute = async () => {
  const docs = await getDocs();
  const lines: string[] = [
    "# Basalt Documentation",
    "",
    "> Basalt is an Obsidian-first, local-first desktop Markdown workspace for Linux, macOS and Windows, built with a native Rust core and a vanilla TypeScript renderer.",
    "",
  ];

  for (const section of SECTION_META) {
    const entries = docs.filter((entry: DocEntry) => entry.data.section === section.id);
    if (!entries.length) continue;
    lines.push(`## ${section.label}`, "");
    for (const entry of entries) {
      lines.push(
        `- [${entry.data.title}](${SITE}${docUrl(entry)}): ${entry.data.description}`,
      );
    }
    lines.push("");
  }

  lines.push(
    "## Machine-readable",
    "",
    `- [llms-full.txt](${SITE}/llms-full.txt): Full documentation corpus in one Markdown file.`,
    `- [docs-meta.json](${SITE}/docs-meta.json): Page, heading, command and setting search index.`,
    `- [Raw Markdown](${SITE}/docs/intro.md): Every page is also available as raw Markdown by appending \`.md\` to its path.`,
    "",
  );

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
