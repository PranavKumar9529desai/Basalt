import type { APIRoute } from "astro";
import { docUrl, getDocs, getRawMarkdown } from "../lib/docs";

const SITE = "https://basalt-docs-83p.pages.dev";

export const GET: APIRoute = async () => {
  const docs = await getDocs();
  const lines: string[] = [
    "# Basalt Documentation — Full Text",
    "",
    `Source: ${SITE}/docs/intro`,
    "",
  ];

  for (const entry of docs) {
    lines.push(
      "---",
      "",
      `<!-- ${entry.data.title} · ${SITE}${docUrl(entry)} -->`,
      "",
      getRawMarkdown(entry).trim(),
      "",
    );
  }

  return new Response(lines.join("\n"), {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
