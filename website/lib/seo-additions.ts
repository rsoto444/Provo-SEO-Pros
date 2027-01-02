// Additions are kept separate so the original WordPress copy stays unchanged.
const additions: Record<string, string> = {
  "/service/crm-automation/": "<section class=\"wpx-band\"><div class=\"wpx-wrap\"><p>Med spas can use <a href=\"/service/missed-call-text-back-med-spas/\">missed-call text-back for med spas</a> to reply to callers and notify staff.</p></div></section>",
  "/seo-vs-ai-seo/": "<p>Read about <a href=\"/service/seo-ai-search-optimization/#ai-seo-readiness\">AI SEO services for local businesses</a> and <a href=\"/service/seo-ai-search-optimization/\">SEO and AI search optimization for local businesses</a>.</p>",
  "/service/technical-optimization-site-speed-utah/": "<section class=\"wpx-band\"><div class=\"wpx-wrap\"><h2>What does Provo SEO Pros check during a technical SEO review?</h2><p>Provo SEO Pros checks whether search engines can crawl and index your pages, how quickly the site loads on mobile, and whether broken links or other technical problems get in the way. You work directly with Rich Soto to decide which fixes to make first.</p></div></section>",
  "/service/missed-call-text-back-med-spas/": "<section class=\"wpx-band\"><div class=\"wpx-wrap\"><h2>How does missed-call text-back work for a med spa?</h2><p>When your med spa misses a call, the system sends the caller a text and alerts your staff. Your team can continue the conversation by text and send a booking link when the caller is ready to schedule.</p></div></section>"
};

export function withSeoAdditions(path: string, html: string): string {
  const extra = additions[path];
  if (!extra) return html;
  let marker: number;
  let atEnd = false;
  if (path === "/service/crm-automation/") {
    marker = html.indexOf('<section class="wpx-band wpx-faq-band');
  } else if (path === "/seo-vs-ai-seo/") {
    marker = html.indexOf("<p>SEO gets you found. AI SEO helps you get understood. A Growth Engine System helps turn that visibility into leads.</p>");
    atEnd = true;
    if (marker >= 0) marker = html.indexOf("</p>", marker) + 4;
  } else {
    marker = html.indexOf("</section>");
    atEnd = true;
    if (marker >= 0) marker += "</section>".length;
  }
  if (marker < 0) return atEnd ? html + extra : html + extra;
  return html.slice(0, marker) + extra + html.slice(marker);
}
