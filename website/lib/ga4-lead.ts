import { randomInt } from "node:crypto";
import { site } from "@/lib/site.config";

// Provo SEO Pros GA4 only. The secret is a sensitive production setting.
const PSP_MEASUREMENT_ID = "G-FF136PBPC9";

function cookies(request: Request): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i < 0) continue;
    const name = part.slice(0, i).trim();
    if (!out.has(name)) out.set(name, part.slice(i + 1).trim());
  }
  return out;
}

function clientId(c: Map<string, string>): string {
  const m = (c.get("_ga") ?? "").match(/^GA\d+\.\d+\.(\d+\.\d+)$/);
  if (m) return m[1];
  return `${randomInt(1, 2147483647)}.${Math.floor(Date.now() / 1000)}`;
}

function sessionId(c: Map<string, string>): string | undefined {
  const v = c.get("_ga_" + PSP_MEASUREMENT_ID.slice(2)) ?? "";
  const old = v.match(/^GS1\.\d+\.(\d+)(?:\.|$)/);
  if (old) return old[1];
  const current = v.match(/^GS2\.\d+\.s(\d+)(?:\$.*|$)/);
  return current?.[1];
}

/** Sends one verified lead. Analytics failures never affect the visitor or expose the secret. */
export async function sendGa4Lead(request: Request, form: string): Promise<void> {
  const secret = process.env.GA4_MP_API_SECRET?.trim();
  if (process.env.VERCEL_ENV !== "production") return;
  if (!secret) {
    console.error("[lead-ga4] GA4_MP_API_SECRET is not set; event not sent");
    return;
  }
  if (site.ga4Id !== PSP_MEASUREMENT_ID) {
    console.error("[lead-ga4] Unexpected measurement ID; event not sent");
    return;
  }
  try {
    const c = cookies(request);
    const sid = sessionId(c);
    const url = new URL("https://www.google-analytics.com/mp/collect");
    url.searchParams.set("measurement_id", PSP_MEASUREMENT_ID);
    url.searchParams.set("api_secret", secret);
    const res = await fetch(url.toString(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        client_id: clientId(c),
        events: [{
          name: "generate_lead",
          params: {
            form,
            lead_verified: "1",
            engagement_time_msec: 1,
            ...(sid ? { session_id: sid } : {}),
          },
        }],
      }),
      redirect: "error",
      cache: "no-store",
      signal: AbortSignal.timeout(3000),
    });
    if (res.ok) console.info("[lead-ga4] generate_lead sent", form);
    else console.error("[lead-ga4] GA4 rejected event", res.status);
  } catch {
    console.error("[lead-ga4] Could not send generate_lead");
  }
}
