import type { MetadataRoute } from "next";
import { appUrl } from "@/lib/env";
import { getPublicShareSlugs } from "@/lib/playlists";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = appUrl();
  const entries: MetadataRoute.Sitemap = [
    { url: `${base}/`, changeFrequency: "weekly", priority: 1 },
  ];
  // Public share pages, when the DB is reachable (skipped cleanly at build time).
  try {
    for (const slug of await getPublicShareSlugs()) {
      entries.push({ url: `${base}/p/${slug}`, changeFrequency: "weekly", priority: 0.6 });
    }
  } catch {
    /* DB not available — landing only */
  }
  return entries;
}
