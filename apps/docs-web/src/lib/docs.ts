import { getCollection, render, type CollectionEntry } from "astro:content";
import { themes } from "@workspace/theme/manifest";

export type DocEntry = CollectionEntry<"docs">;
export type DocSection = "start-here" | "guides" | "reference" | "architecture";

export interface Heading {
  depth: number;
  text: string;
  slug: string;
}

export interface DocMeta {
  url: string;
  slug: string;
  title: string;
  description: string;
  section: DocSection;
  sectionLabel: string;
  archetype: string;
  order: number;
  group: string;
  headings: Heading[];
  text: string;
}

export interface CommandEntry {
  id: string;
  name: string;
  shortcut: string;
  category: string;
  url: string;
}

export interface SettingEntry {
  key: string;
  type: string;
  defaultValue: string;
  description: string;
  category: string;
  url: string;
}

export interface DocsMetaFile {
  pages: DocMeta[];
  commands: CommandEntry[];
  settings: SettingEntry[];
}

export const SECTION_META: {
  id: DocSection;
  label: string;
  navLabel: string;
  href: string;
}[] = [
  { id: "start-here", label: "Start Here", navLabel: "Start Here", href: "/docs/intro" },
  { id: "guides", label: "Guides", navLabel: "Guides", href: "/docs/guides/editor" },
  { id: "reference", label: "Reference", navLabel: "Reference", href: "/docs/reference/commands" },
  {
    id: "architecture",
    label: "Architecture",
    navLabel: "Architecture",
    href: "/docs/architecture/layers",
  },
];

export const GUIDE_GROUP_ORDER = [
  "Writing & Notes",
  "Views & Workflows",
  "Querying & Automation",
  "Customization & Plugins",
];

const SECTION_ORDER = new Map(SECTION_META.map((section, index) => [section.id, index]));
const GUIDE_GROUP_ORDER_MAP = new Map(GUIDE_GROUP_ORDER.map((group, index) => [group, index]));

export function sectionLabel(section: DocSection | string): string {
  return SECTION_META.find((item) => item.id === section)?.label ?? String(section);
}

export function docSlug(entry: Pick<DocEntry, "id">): string {
  return entry.id.replace(/\.(md|mdx)$/, "");
}

export function docUrl(entry: Pick<DocEntry, "id">): string {
  return `/docs/${docSlug(entry)}`;
}

export function compareDocs(a: DocEntry, b: DocEntry): number {
  const sectionDelta =
    (SECTION_ORDER.get(a.data.section) ?? 99) - (SECTION_ORDER.get(b.data.section) ?? 99);
  if (sectionDelta !== 0) return sectionDelta;
  if (a.data.section === "guides") {
    const groupDelta =
      (GUIDE_GROUP_ORDER_MAP.get(a.data.group) ?? 99) -
      (GUIDE_GROUP_ORDER_MAP.get(b.data.group) ?? 99);
    if (groupDelta !== 0) return groupDelta;
  }
  if (a.data.order !== b.data.order) return a.data.order - b.data.order;
  return a.data.title.localeCompare(b.data.title);
}

export async function getDocs(): Promise<DocEntry[]> {
  const docs = await getCollection("docs");
  return [...docs].sort(compareDocs);
}

function stripFrontmatter(source: string): string {
  if (!source.startsWith("---")) return source;
  const end = source.indexOf("\n---", 3);
  if (end === -1) return source;
  const after = source.indexOf("\n", end + 4);
  return after === -1 ? "" : source.slice(after + 1);
}

function stripInlineMarkdown(source: string): string {
  return source
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/\*\*([^*]+)\*\*/g, "$1")
    .replace(/\*([^*]+)\*/g, "$1")
    .replace(/~~([^~]+)~~/g, "$1")
    .replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (_, target, label) => label ?? target)
    .replace(/\s+/g, " ")
    .trim();
}

export function slugifyHeading(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/<[^>]*>/g, "")
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "")
    .replace(/\s+/g, "-");
}

export function extractHeadings(source: string): Heading[] {
  const body = stripFrontmatter(source);
  const lines = body.split("\n");
  let fence: string | null = null;
  const seen = new Map<string, number>();
  const headings: Heading[] = [];

  for (const line of lines) {
    const fenceMatch = /^\s*(`{3,}|~{3,})/.exec(line);
    if (fenceMatch) {
      if (!fence) fence = fenceMatch[1][0];
      else if (fence === fenceMatch[1][0]) fence = null;
      continue;
    }
    if (fence) continue;
    const match = /^(#{2,4})\s+(.+?)\s*#*\s*$/.exec(line);
    if (!match) continue;
    const text = stripInlineMarkdown(match[2]);
    if (!text) continue;
    const base = slugifyHeading(text);
    if (!base) continue;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    const slug = count === 0 ? base : `${base}-${count}`;
    headings.push({ depth: match[1].length, text, slug });
  }
  return headings;
}

export function plainInlineText(source: string): string {
  return source.replace(/`([^`]+)`/g, "$1").replace(/\s+/g, " ").trim();
}

export function extractPlainText(source: string): string {
  let body = stripFrontmatter(source);
  body = body.replace(/^import\s.+$/gm, "");
  body = body.replace(/^export\s.+$/gm, "");
  body = body.replace(/```[a-zA-Z0-9_-]*\n?/g, " ");
  body = body.replace(/<\/?[A-Z][A-Za-z0-9.]*[^>]*>/g, " ");
  body = body.replace(/<[a-z][^>]*>/g, " ");
  body = body.replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1");
  body = body.replace(/\[([^\]]+)\]\([^)]*\)/g, "$1");
  body = body.replace(/`([^`]+)`/g, "$1");
  body = body.replace(/[*_#>|]/g, " ");
  return body.replace(/\s+/g, " ").trim();
}

function propString(block: string, name: string): string {
  const match = new RegExp(`${name}:\\s*"((?:[^"\\\\]|\\\\.)*)"`, "s").exec(block);
  return match ? match[1].replace(/\\"/g, '"') : "";
}

function dedentBlock(block: string): string {
  const lines = block.replace(/^\n+|\n+$/g, "").split("\n");
  const indents = lines
    .filter((line) => line.trim().length > 0)
    .map((line) => /^(\s*)/.exec(line)?.[1].length ?? 0);
  const minIndent = indents.length ? Math.min(...indents) : 0;
  return lines.map((line) => line.slice(minIndent)).join("\n");
}

function cleanMdxForMarkdown(source: string): string {
  let out = stripFrontmatter(source);
  out = out.replace(/^import\s.+$/gm, "");
  out = out.replace(/^export\s.+$/gm, "");
  out = out.replace(/<Kbd>([\s\S]*?)<\/Kbd>/g, "`$1`");

  // Protect fenced code blocks and inline code spans from JSX stripping.
  const placeholders: string[] = [];
  const stash = (match: string) => {
    const token = `\u0000CODE_${placeholders.length}\u0000`;
    placeholders.push(match);
    return token;
  };
  out = out.replace(/(^|\n)[ \t]*(`{3,}|~{3,})[\s\S]*?\n[ \t]*\2[ \t]*(?=\n|$)/g, stash);
  out = out.replace(/`[^`\n]+`/g, stash);

  // Callout blocks -> blockquotes.
  out = out.replace(/<Callout\s+([^>]*)>([\s\S]*?)<\/Callout>/g, (_, attrs: string, inner: string) => {
    const title = /title="([^"]*)"/.exec(attrs)?.[1];
    const type = /type="([^"]*)"/.exec(attrs)?.[1] ?? "note";
    const label = title ?? type.charAt(0).toUpperCase() + type.slice(1);
    const body = dedentBlock(inner)
      .split("\n")
      .map((line) => (line.trim() === "" ? ">" : `> ${line.trim()}`))
      .join("\n");
    return `\n> **${label}**\n>\n${body}\n`;
  });

  // StatGrid -> bullet list of figures.
  out = out.replace(/<StatGrid\s+stats=\{\[([\s\S]*?)\]\}\s*\/>/g, (_, list: string) => {
    const rows: string[] = [];
    for (const match of list.matchAll(/\{([\s\S]*?)\}/g)) {
      const block = match[1];
      const value = propString(block, "value");
      const label = propString(block, "label");
      const detail = propString(block, "detail");
      if (value || label) {
        rows.push(`- **${value}** — ${label}${detail ? ` (${detail})` : ""}`);
      }
    }
    return rows.length ? `\n${rows.join("\n")}\n` : "";
  });

  // CardGrid -> link list.
  out = out.replace(/<CardGrid\s+cards=\{\[([\s\S]*?)\]\}\s*\/>/g, (_, list: string) => {
    const rows: string[] = [];
    for (const match of list.matchAll(/\{([\s\S]*?)\}/g)) {
      const block = match[1];
      const title = propString(block, "title");
      const href = propString(block, "href");
      const description = propString(block, "description");
      const eyebrow = propString(block, "eyebrow");
      if (title && href) {
        rows.push(
          `- **${eyebrow ? `${eyebrow} — ` : ""}[${title}](${href})**: ${description}`,
        );
      }
    }
    return rows.length ? `\n${rows.join("\n")}\n` : "";
  });

  // ArchitectureDiagram -> caption quote.
  out = out.replace(/<ArchitectureDiagram\s+([\s\S]*?)\/>/g, (_, attrs: string) => {
    const variant = /variant="([^"]*)"/.exec(attrs)?.[1] ?? "diagram";
    const caption = /caption="([^"]*)"/.exec(attrs)?.[1] ?? "";
    return `\n> **Architecture diagram (${variant})**${caption ? ` — ${caption}` : ""}\n`;
  });

  // ProductFrame -> Markdown image + caption.
  out = out.replace(/<ProductFrame\s+([\s\S]*?)\/>/g, (_, attrs: string) => {
    const src = /src="([^"]*)"/.exec(attrs)?.[1] ?? "";
    const alt = /alt="([^"]*)"/.exec(attrs)?.[1] ?? "";
    const caption = /caption="([^"]*)"/.exec(attrs)?.[1] ?? "";
    return `\n![${alt}](${src})${caption ? `\n\n*${caption}*` : ""}\n`;
  });

  // ThemeGrid -> theme catalog list.
  out = out.replace(/<ThemeGrid\s*\/>/g, () => {
    const modes: ("dark" | "light")[] = ["dark", "light"];
    const lines: string[] = [];
    for (const mode of modes) {
      lines.push(`**${mode === "dark" ? "Dark" : "Light"} themes**`);
      for (const theme of themes.filter((item) => item.mode === mode)) {
        lines.push(`- **${theme.label}** (\`${theme.id}\`): ${theme.description ?? ""}`);
      }
      lines.push("");
    }
    return `\n${lines.join("\n").trim()}\n`;
  });

  // PreviewSource -> caption only; the prose around it carries the explanation.
  out = out.replace(/<PreviewSource\s+([\s\S]*?)\/>/g, (_, attrs: string) => {
    const caption = /caption="([^"]*)"/.exec(attrs)?.[1];
    return caption ? `\n> ${caption}\n` : "";
  });

  out = out.replace(/<Step\s+title="([^"]*)"[^>]*>([\s\S]*?)<\/Step>/g, (_, title: string, inner: string) =>
    `\n### ${title}\n\n${dedentBlock(inner)}\n`,
  );
  out = out.replace(/<Steps[^>]*>/g, "").replace(/<\/Steps>/g, "");
  out = out.replace(/<Tabs[^>]*>([\s\S]*?)<\/Tabs>/g, (_, block: string) =>
    block.replace(/<Tab\s+label="([^"]*)"[^>]*>([\s\S]*?)<\/Tab>/g, (__, label: string, inner: string) =>
      `\n### ${label}\n\n${dedentBlock(inner)}\n`,
    ),
  );
  out = out.replace(/<[A-Z][A-Za-z0-9.]*\b[\s\S]*?\/>/g, "");
  out = out.replace(/<[A-Z][A-Za-z0-9.]*[^>]*>/g, "");
  out = out.replace(/<\/[A-Z][A-Za-z0-9.]*>/g, "");
  out = out.replace(/\u0000CODE_(\d+)\u0000/g, (_, i) => placeholders[Number(i)] ?? "");
  return out.replace(/\n{3,}/g, "\n\n").trim();
}

export function getRawMarkdown(entry: DocEntry): string {
  const raw = entry.body ?? "";
  const isMdx = Boolean(entry.filePath?.endsWith(".mdx"));
  const cleaned = isMdx ? cleanMdxForMarkdown(raw) : raw.trim();
  return `# ${entry.data.title}\n\n${cleaned}\n`;
}

function cleanCell(value: string): string {
  return stripInlineMarkdown(value).replace(/\s+/g, " ").trim();
}

export function extractCommands(source: string): CommandEntry[] {
  const body = stripFrontmatter(source);
  const commands: CommandEntry[] = [];
  let category = "General";
  for (const line of body.split("\n")) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      category = stripInlineMarkdown(heading[1]);
      continue;
    }
    const row = /^\|\s*`([^`]+)`\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/.exec(line);
    if (!row) continue;
    commands.push({
      id: row[1].trim(),
      name: cleanCell(row[2]),
      shortcut: cleanCell(row[3]),
      category,
      url: "/docs/reference/commands",
    });
  }
  return commands;
}

export function extractSettings(source: string): SettingEntry[] {
  const body = stripFrontmatter(source);
  const settings: SettingEntry[] = [];
  let category = "General";
  for (const line of body.split("\n")) {
    const heading = /^##\s+(.+?)\s*$/.exec(line);
    if (heading) {
      category = stripInlineMarkdown(heading[1]);
      continue;
    }
    const row = /^\|\s*`([^`]+)`\s*\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*(.+?)\s*\|\s*$/.exec(
      line,
    );
    if (!row) continue;
    settings.push({
      key: row[1].trim(),
      type: cleanCell(row[2]),
      defaultValue: cleanCell(row[3]),
      description: cleanCell(row[4]),
      category,
      url: "/docs/reference/settings",
    });
  }
  return settings;
}

export async function getDocsMeta(): Promise<DocsMetaFile> {
  const docs = await getDocs();
  const pages: DocMeta[] = await Promise.all(
    docs.map(async (entry) => {
      const body = entry.body ?? "";
      const { headings } = await render(entry);
      return {
        url: docUrl(entry),
        slug: docSlug(entry),
        title: entry.data.title,
        description: plainInlineText(entry.data.description),
        section: entry.data.section,
        sectionLabel: sectionLabel(entry.data.section),
        archetype: entry.data.archetype,
        order: entry.data.order,
        group: entry.data.group,
        headings: headings
          .filter((h) => h.depth >= 2 && h.depth <= 4)
          .map((h) => ({ depth: h.depth, text: h.text, slug: h.slug })),
        text: extractPlainText(body).slice(0, 6000),
      };
    }),
  );

  const commandsDoc = docs.find((entry) => docSlug(entry) === "reference/commands");
  const settingsDoc = docs.find((entry) => docSlug(entry) === "reference/settings");

  return {
    pages,
    commands: commandsDoc ? extractCommands(commandsDoc.body ?? "") : [],
    settings: settingsDoc ? extractSettings(settingsDoc.body ?? "") : [],
  };
}

export interface NavSection {
  id: DocSection;
  label: string;
  href: string;
  entries: DocEntry[];
  groups?: { label: string; entries: DocEntry[] }[];
}

export function buildNav(docs: DocEntry[]): NavSection[] {
  return SECTION_META.map((meta) => {
    const entries = docs.filter((entry) => entry.data.section === meta.id);
    if (meta.id === "guides") {
      const groups = GUIDE_GROUP_ORDER.map((label) => ({
        label,
        entries: entries.filter((entry) => entry.data.group === label),
      })).filter((group) => group.entries.length > 0);
      return { id: meta.id, label: meta.label, href: meta.href, entries, groups };
    }
    return { id: meta.id, label: meta.label, href: meta.href, entries };
  });
}

export function getPrevNext(docs: DocEntry[], currentId: string): {
  prev: DocEntry | null;
  next: DocEntry | null;
} {
  const slug = currentId.replace(/\.(md|mdx)$/, "");
  const index = docs.findIndex((entry) => docSlug(entry) === slug);
  if (index === -1) return { prev: null, next: null };
  return {
    prev: index > 0 ? docs[index - 1] : null,
    next: index < docs.length - 1 ? docs[index + 1] : null,
  };
}

export function getHeadingsForEntry(entry: DocEntry): Heading[] {
  return extractHeadings(entry.body ?? "");
}

export async function getLlmsMeta(): Promise<{ pages: DocMeta[] }> {
  const meta = await getDocsMeta();
  return { pages: meta.pages };
}

export function getRawForDocs(docs: DocEntry[]): { entry: DocEntry; markdown: string }[] {
  return docs.map((entry) => ({ entry, markdown: getRawMarkdown(entry) }));
}
