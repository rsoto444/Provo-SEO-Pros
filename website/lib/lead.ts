// Pure helpers for the lead form handler. No I/O, so they can be tested with plain Node.

export type LeadFields = Record<string, string>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Trim every string value; drop non-string values (files). */
export function trimFields(input: Record<string, unknown>): LeadFields {
  const out: LeadFields = {};
  for (const [k, v] of Object.entries(input)) {
    if (typeof v === "string") out[k] = v.trim();
  }
  return out;
}

export type LeadCheck = { ok: true } | { ok: false; reason: string };

/** Same rules for every form. Browsers enforce `required`; this catches bots and scripts. */
export function validateLead(f: LeadFields): LeadCheck {
  if (f.fax_number_2) return { ok: false, reason: "honeypot" };
  if (!f.name) return { ok: false, reason: "name" };
  if (!EMAIL_RE.test(f.email ?? "")) return { ok: false, reason: "email" };
  const writtenAudit = f.form === "free-seo-audit";
  const contact = f.form === "contact-growth-audit";
  if (f.phone || !(writtenAudit || contact)) {
    if ((f.phone ?? "").replace(/\D/g, "").length < 10) return { ok: false, reason: "phone" };
  }
  if (!f.business) return { ok: false, reason: "business" };
  if (!f.website && !contact) return { ok: false, reason: "website" };
  if (!f.service) return { ok: false, reason: "service" };
  // The browser asks for 10 characters; the server only drops an empty one, so a real lead is never lost over spacing.
  if (!f.message && !(writtenAudit || contact)) return { ok: false, reason: "message" };
  return { ok: true };
}

export function escapeHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Ordered Label/value pairs for the notification. City only when present. */
export function summaryLines(f: LeadFields, page: string, submittedAt: string): Array<[string, string]> {
  const lines: Array<[string, string]> = [
    ["Name", f.name ?? ""],
    ["Email", f.email ?? ""],
    ["Phone", f.phone ?? ""],
    ["Business", f.business ?? ""],
    ["Website", f.website ?? ""],
  ];
  if (f.city) lines.push(["City", f.city]);
  lines.push(
    ["Service", f.service ?? ""],
    ["Message", f.message ?? ""],
    ["Form", f.form ?? ""],
    ["Page", page],
    ["Submitted", submittedAt],
  );
  return lines;
}

export function buildSummary(f: LeadFields, page: string, submittedAt: string): { summary: string; summary_html: string } {
  const lines = summaryLines(f, page, submittedAt);
  return {
    summary: lines.map(([l, v]) => `${l}: ${v}`).join("\n"),
    summary_html: lines.map(([l, v]) => `${l}: ${escapeHtml(v)}`).join("<br>"),
  };
}
