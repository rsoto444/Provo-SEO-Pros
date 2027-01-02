import dates from "@/lib/sitemap-dates.json";
import type { MetadataRoute } from "next";
import { site } from "@/lib/site.config";
import { wpPages } from "@/lib/wp-pages";
import { blogPosts } from "@/lib/blog-posts";

export const dynamic = "force-static"; // required for static export (SSG)

// The sitemap mirrors your page tree exactly.
// DELIBERATELY EXCLUDED: /thank-you (must never be indexed - it would
// wreck your conversion count) and the legal pages (no search value).
function entries(): MetadataRoute.Sitemap {
  // /reviews stays out until real reviews exist (it is noindexed too).
  const pages = ["", "/services", "/about", "/contact", "/book-a-growth-audit", "/free-seo-audit", "/services/local-seo", "/services/roofing-seo", "/services/hvac-seo", "/services/plumbing-seo", "/services/contractor-seo", "/services/web-design-for-contractors", "/pricing", "/blog",
    ...wpPages.filter((p) => p.path !== "/service/").map((p) => p.path.replace(/\/$/, "")),
    ...blogPosts.filter((p) => !p.draft).map((p) => p.path.replace(/\/$/, ""))];
  return pages.map((path) => ({
    url: `${site.url}${path}/`,
    priority: path === "" ? 1 : 0.8,
  }));
}

// Real dates when each page's content last changed, taken from git history.
// Regenerate from website/ with: node scripts/generate-sitemap-dates.cjs
// A URL without a known date is listed without lastmod.
export default function sitemap(): MetadataRoute.Sitemap {
  return entries().map((entry) => {
    const rest = entry;
    let key = new URL(entry.url).pathname;
    if (key.length > 1 && key.endsWith("/")) key = key.slice(0, -1);
    const date = (dates as Record<string, string>)[key];
    return date ? { ...rest, lastModified: date } : rest;
  });
}
