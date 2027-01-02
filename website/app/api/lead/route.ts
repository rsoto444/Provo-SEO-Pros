import { NextResponse } from "next/server";
import { site } from "@/lib/site.config";
import { buildSummary, trimFields, validateLead, type LeadFields } from "@/lib/lead";
import { checkSpam, fingerprint, RecentTracker, tooFast } from "@/lib/spam";
import { emailBlockedSubmission } from "@/lib/spam-alert";
import { deliverToGrowthOs, growthOsBody } from "@/lib/growth-os-lead";

// Rollback: set LEAD_DESTINATION=highlevel in Vercel and redeploy, or change this default to "highlevel".
// The original HighLevel delivery below is unchanged. There is no automatic fallback between destinations.
const DEFAULT_LEAD_DESTINATION = "growth-os";

// Every form on the site posts here; this forwards to the GHL inbound webhook.
// /service-page collects the webhook up front and writes it into site.config.ts
// as `leadWebhook`. Until then, submissions return a clear error instead of
// vanishing - a lead disappearing silently is the worst failure a money page has.
//
// Spam never reaches GoHighLevel. A dropped submission still gets the normal
// thank-you redirect, so the sender learns nothing, and is written to the log
// (and to SPAM_LOG_WEBHOOK_URL when that is set) so a wrongly dropped lead can be found.

const TEN_MINUTES = 10 * 60 * 1000;
const perSender = new RecentTracker(TEN_MINUTES, 3); // 3 sends per address every 10 minutes
const repeats = new RecentTracker(TEN_MINUTES, 1); // the same message from the same email, once

// Turnstile is on only when BOTH keys are set. The page needs the site key to show the
// check and this handler needs the secret to verify it. On Vercel a deployment keeps the
// settings it was built with, so add both keys first and then redeploy: never one alone.
const turnstileOn = () => Boolean(process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY && process.env.TURNSTILE_SECRET_KEY);

function clientIp(request: Request): string {
  return (request.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || request.headers.get("x-real-ip") || "unknown";
}

// Cookie names the form that just delivered a lead. The thank-you page reads it,
// fires generate_lead once, then deletes it. Dropped spam still redirects to
// /thank-you/ with no cookie, so those visits are not counted as leads.
const LEAD_COOKIE = "psp_lead";

function leadFormName(raw: string | undefined): string {
  const cleaned = (raw ?? "").replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 80);
  return cleaned || "growth_audit";
}

function requestIsHttps(request: Request): boolean {
  const forwarded = (request.headers.get("x-forwarded-proto") ?? "").split(",")[0].trim();
  return forwarded === "https" || new URL(request.url).protocol === "https:";
}

/** "unavailable" (Cloudflare did not answer) lets the lead through: an outage must never cost a lead. */
async function verifyTurnstile(token: string, ip: string, secret: string): Promise<"ok" | "fail" | "unavailable"> {
  if (!token) return "fail";
  try {
    const body = new URLSearchParams({ secret, response: token });
    if (ip !== "unknown") body.set("remoteip", ip);
    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(5000),
    });
    if (!res.ok) return "unavailable";
    const data = (await res.json()) as { success?: boolean };
    return data.success ? "ok" : "fail";
  } catch {
    return "unavailable";
  }
}

async function logDrop(reason: string, f: LeadFields, ip: string, page: string) {
  const entry = {
    dropped: reason,
    form: f.form ?? "",
    name: f.name ?? "",
    email: f.email ?? "",
    phone: f.phone ?? "",
    business: f.business ?? "",
    message: (f.message ?? "").slice(0, 600),
    page,
    ip,
    at: new Date().toISOString(),
  };
  console.warn("[lead-dropped]", JSON.stringify(entry));
  await emailBlockedSubmission("provoseopros.com", reason, entry);
  const hook = process.env.SPAM_LOG_WEBHOOK_URL;
  if (!hook) return;
  try {
    await fetch(hook, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(entry),
      signal: AbortSignal.timeout(4000),
    });
  } catch {
    // The log is a convenience. Never let it break the form.
  }
}

export async function POST(request: Request) {
  const form = await request.formData();
  const payload = trimFields(Object.fromEntries(form.entries()));
  const thankYou = () => NextResponse.redirect(new URL("/thank-you/", request.url), 303);
  const thankYouLead = (formName: string) => {
    const res = thankYou();
    res.cookies.set({
      name: LEAD_COOKIE,
      value: formName,
      path: "/",
      maxAge: 300,
      sameSite: "lax",
      secure: requestIsHttps(request),
      httpOnly: false,
    });
    return res;
  };
  const page = request.headers.get("referer") ?? "";
  const ip = clientIp(request);

  // Spam trap: every form carries a hidden "fax_number_2" field that people never
  // see. Bots fill it in. Bot posts, and posts missing any required field, get the
  // normal thank-you redirect but are never sent to GoHighLevel. Browsers enforce
  // `required`, so only bots and scripts reach the failing branch.
  if (!validateLead(payload).ok) {
    return thankYou();
  }

  const elapsed = payload.fs_e;
  const turnstileToken = payload["cf-turnstile-response"] ?? "";
  delete payload.fax_number_2;
  delete payload.fs_e;
  delete payload["cf-turnstile-response"];

  // Cheapest checks first. Each one that fails drops the submission.
  let drop = "";
  if (tooFast(elapsed)) drop = "too-fast";
  if (!drop) {
    const verdict = checkSpam(payload);
    if (verdict.spam) drop = `content:${verdict.reason}`;
  }
  if (!drop && ip !== "unknown" && perSender.over(ip)) drop = "rate-limit";
  if (!drop && repeats.over(fingerprint(payload))) drop = "duplicate";
  if (!drop && turnstileOn()) {
    const secret = process.env.TURNSTILE_SECRET_KEY as string;
    if ((await verifyTurnstile(turnstileToken, ip, secret)) === "fail") drop = "turnstile";
  }
  if (drop) {
    await logDrop(drop, payload, ip, page);
    return thankYou();
  }

  const destination = process.env.LEAD_DESTINATION?.trim() || DEFAULT_LEAD_DESTINATION;
  if (destination !== "highlevel") {
    const failure = () => {
      // Allow the visitor to retry the same message after a delivery failure.
      repeats.forget(fingerprint(payload));
      const res = new NextResponse(
        `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>Your request was not sent | Provo SEO Pros</title></head><body style="font-family:Arial,sans-serif;max-width:36rem;margin:4rem auto;padding:0 1.25rem;line-height:1.5"><h1>We couldn't send your request</h1><p>Sorry, something went wrong and we couldn't confirm that we received your request. Please go back and try again, or email <a href="mailto:contact@provoseopros.com">contact@provoseopros.com</a>.</p><p><a href="/contact/">Return to the contact page</a></p></body></html>`,
        { status: 502, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } },
      );
      res.cookies.set({
        name: LEAD_COOKIE,
        value: "",
        path: "/",
        maxAge: 0,
        sameSite: "lax",
        secure: requestIsHttps(request),
        httpOnly: false,
      });
      return res;
    };
    if (destination !== "growth-os") return failure();
    const { summary } = buildSummary(payload, page || payload.page || "", new Date().toISOString());
    const delivered = await deliverToGrowthOs(
      growthOsBody(payload, page, elapsed, summary),
      request.headers.get("user-agent"),
    );
    if (!delivered) return failure();
    return thankYouLead(leadFormName(payload.form));
  }

  const webhook = (site as Record<string, unknown>).leadWebhook as string | null | undefined;
  if (!webhook || String(webhook).includes("TODO")) {
    return NextResponse.json(
      { ok: false, error: "Lead webhook not connected. Run /service-page or set leadWebhook in lib/site.config.ts." },
      { status: 503 },
    );
  }

  const { summary, summary_html } = buildSummary(payload, page || payload.page || "", new Date().toISOString());

  const res = await fetch(webhook, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...payload, source: "website", page, summary, summary_html }),
  });

  if (!res.ok) {
    return NextResponse.json({ ok: false, error: `Webhook responded ${res.status}` }, { status: 502 });
  }
  return thankYouLead(leadFormName(payload.form));
}
