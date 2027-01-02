import type { LeadFields } from "./lead";

// Public form in the Provo SEO Pros location only. The form itself determines the destination account.
export const PSP_GROWTH_OS_FORM_ID = "01a2d7e6-b5d8-7419-931b-bc7d688918f1";
const ENDPOINT = `https://app.sotogrowthsystems.com/api/public/forms/${PSP_GROWTH_OS_FORM_ID}`;
const ATTRIBUTION = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"];

export function growthOsBody(f: LeadFields, referer: string, elapsed: string | undefined, summary: string) {
  const parts = f.name.trim().split(/\s+/);
  const answers: Record<string, string> = {
    first_name: parts[0] ?? "",
    last_name: parts.slice(1).join(" "),
    full_name: f.name,
    source: "website",
  };
  const known = new Set([
    "name", "email", "phone", "business", "website", "service", "city", "message",
    "form", "page", "source", "sms_consent_non_marketing", "sms_consent_marketing", ...ATTRIBUTION,
  ]);
  for (const k of known) {
    if (k !== "name" && k !== "source" && f[k]) answers[k] = f[k];
  }
  if (f.source) answers.submitted_source = f.source;

  let pageUrl: string | null = null;
  try {
    const u = new URL(referer);
    if (u.protocol === "https:" || u.protocol === "http:") {
      pageUrl = u.toString();
      for (const k of ATTRIBUTION) {
        const v = u.searchParams.get(k);
        if (!answers[k] && v) answers[k] = v;
      }
    }
  } catch {
    // No referring page: keep the page field submitted by the form, if any.
  }

  const params: Record<string, string> = {};
  for (const k of ATTRIBUTION) {
    if (answers[k]) params[k] = answers[k];
  }

  const additional: Record<string, string> = Object.create(null);
  for (const [k, v] of Object.entries(f)) {
    if (!known.has(k)) additional[k] = v;
  }
  if (Object.keys(additional).length) answers.additional_fields = JSON.stringify(additional);
  // The individual fields always carry the lead. Keep the summary too when it fits Growth OS's limit.
  if (summary.length <= 5000) answers.summary = summary;

  const ms = elapsed === undefined || elapsed === "" ? NaN : Number(elapsed);
  return {
    answers,
    pageUrl: pageUrl && pageUrl.length <= 2000 ? pageUrl : null,
    params,
    // The website already checked timing. A missing value means JavaScript was off, which the website accepts.
    elapsedMs: Number.isFinite(ms) && ms >= 0 ? ms : elapsed ? 0 : 3000,
  };
}

export type GrowthOsResult = "accepted" | "possible_spam" | "unconfirmed" | false;

/** The saved result from Growth OS. Never falls back to another destination. */
export async function deliverToGrowthOs(
  body: ReturnType<typeof growthOsBody>,
  userAgent: string | null,
): Promise<GrowthOsResult> {
  try {
    const headers: Record<string, string> = {
      "Content-Type": "application/json",
      "X-Lead-Status": "1",
    };
    if (userAgent) headers["User-Agent"] = userAgent;
    const res = await fetch(ENDPOINT, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      console.error("[lead-growth-os] Submission rejected", res.status);
      return false;
    }
    const data: unknown = await res.json();
    if (!data || typeof data !== "object" || Array.isArray(data)) return false;
    const d = data as Record<string, unknown>;
    if (d.ok !== true || d.error || d.errors) return false;
    if (d.status === "possible_spam") return "possible_spam";
    if (d.status === "accepted" && typeof d.submission_id === "string" && d.submission_id.length > 0) {
      return "accepted";
    }
    // If Growth OS is rolled back to its older response, the lead is saved. Keep it without counting it.
    if (d.status === undefined && d.submission_id === undefined) {
      console.error("[lead-growth-os] Saved without a status; lead event not sent");
      return "unconfirmed";
    }
    return false;
  } catch (e) {
    console.error("[lead-growth-os] Delivery failed", e instanceof Error ? e.name : "unknown");
    return false;
  }
}
