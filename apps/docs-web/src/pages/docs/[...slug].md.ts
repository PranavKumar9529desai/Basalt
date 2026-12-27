import type { APIRoute } from "astro";
import { docSlug, getDocs, getRawMarkdown, type DocEntry } from "../../lib/docs";

export async function getStaticPaths() {
  const docs = await getDocs();
  return docs.map((entry) => ({
    params: { slug: docSlug(entry) },
    props: { entry },
  }));
}

export const GET: APIRoute = ({ props }) => {
  const { entry } = props as { entry: DocEntry };
  return new Response(getRawMarkdown(entry), {
    headers: {
      "Content-Type": "text/markdown; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
