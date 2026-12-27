import { defineCollection, z } from "astro:content";
import { glob } from "astro/loaders";

const docs = defineCollection({
  loader: glob({
    pattern: "**/*.{md,mdx}",
    base: "./src/content/docs",
    generateId: ({ entry }) => entry.replace(/\.mdx?$/, ""),
  }),
  schema: z.object({
    title: z.string().min(1),
    description: z.string().min(1),
    section: z.enum(["start-here", "guides", "reference", "architecture"]),
    archetype: z.enum(["overview", "guide", "reference", "architecture"]),
    order: z.number().int().nonnegative(),
    group: z.string().min(1),
  }),
});

export const collections = { docs };
