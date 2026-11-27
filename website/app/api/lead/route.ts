import { NextResponse } from "next/server";
import { site } from "@/lib/site.config";
import { buildSummary, trimFields, validateLead } from "@/lib/lead";

// Every form on the site posts here; this forwards to the GHL inbound webhook.
// /service-page collects the webhook up front and writes it into site.config.ts
// as `leadWebhook`. Until then, submissions return a clear error instead of
// vanishing - a lead disappearing silently is the worst failure a money page has.

export async function POST(request: Request) {
  const form = await request.formData();
  const payload = trimFields(Object.fromEntries(form.entries()));

  // Spam trap: every form carries a hidden "fax_number_2" field that people never
  // see. Bots fill it in. Bot posts, and posts missing any required field, get the
  // normal thank-you redirect but are never sent to GoHighLevel. Browsers enforce
  // `required`, so only bots and scripts reach the failing branch.
  if (!validateLead(payload).ok) {
    return NextResponse.redirect(new URL("/thank-you/", request.url), 303);
  }
  delete payload.fax_number_2;

  const webhook = (site as Record<string, unknown>).leadWebhook as string | null | undefined;
  if (!webhook || String(webhook).includes("TODO")) {
    return NextResponse.json(
      { ok: false, error: "Lead webhook not connected. Run /service-page or set leadWebhook in lib/site.config.ts." },
      { status: 503 },
    );
  }

  const page = request.headers.get("referer") ?? "";
  const { summary, summary_html } = buildSummary(payload, page || payload.page || "", new Date().toISOString());

  const res = await fetch(webhook, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, source: "website", page, summary, summary_html }),
  });

  if (!res.ok) {
    return NextResponse.json({ ok: false, error: `Webhook responded ${res.status}` }, { status: 502 });
  }
  return NextResponse.redirect(new URL("/thank-you/", request.url), 303);
}
