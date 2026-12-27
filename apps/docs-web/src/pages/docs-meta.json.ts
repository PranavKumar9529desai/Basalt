import type { APIRoute } from "astro";
import { getDocsMeta } from "../lib/docs";

export const GET: APIRoute = async () => {
  const meta = await getDocsMeta();
  return new Response(JSON.stringify(meta), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "public, max-age=3600",
    },
  });
};
