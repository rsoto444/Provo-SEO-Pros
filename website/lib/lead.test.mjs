// Run: node --experimental-strip-types --test lib/lead.test.mjs   (from website/)
import test from "node:test";
import assert from "node:assert/strict";
import { trimFields, validateLead, buildSummary } from "./lead.ts";

const good = () => ({
  name: "Pat Smith",
  email: "pat@example.com",
  phone: "(801) 555-0100",
  business: "Pat's Plumbing",
  website: "patsplumbing.com",
  service: "Local SEO",
  message: "I need more calls from Provo.",
  form: "contact-growth-audit",
});

test("complete lead passes", () => {
  assert.deepEqual(validateLead(good()), { ok: true });
});

for (const k of ["name", "email", "phone", "business", "website", "service", "message"]) {
  test(`missing ${k} fails`, () => {
    const f = { ...good(), form: "book-a-growth-audit" };
    delete f[k];
    const r = validateLead(f);
    assert.equal(r.ok, false);
    assert.equal(r.reason, k);
  });
  test(`blank ${k} fails after trim`, () => {
    const f = trimFields({ ...good(), form: "book-a-growth-audit", [k]: "   " });
    assert.equal(validateLead(f).ok, false);
  });
}

test("bad email fails", () => assert.equal(validateLead({ ...good(), email: "nope" }).ok, false));
test("short phone fails", () => assert.equal(validateLead({ ...good(), phone: "555-0100" }).ok, false));
test("short message still passes the server", () => assert.equal(validateLead({ ...good(), message: "too short" }).ok, true));
test("honeypot fails", () => assert.equal(validateLead({ ...good(), fax_number_2: "x" }).ok, false));

test("trimFields trims strings and drops files", () => {
  const out = trimFields({ a: "  hi  ", b: new Blob(["x"]) });
  assert.deepEqual(out, { a: "hi" });
});

test("summary has every field in order and city only when present", () => {
  const f = { ...good(), city: "Provo" };
  const { summary } = buildSummary(f, "https://provoseopros.com/contact/", "2026-11-27T10:00:00.000Z");
  const labels = summary.split("\n").map((l) => l.split(":")[0]);
  assert.deepEqual(labels, ["Name", "Email", "Phone", "Business", "Website", "City", "Service", "Message", "Form", "Page", "Submitted"]);
  assert.ok(summary.includes("Phone: (801) 555-0100"));
  assert.ok(summary.includes("Page: https://provoseopros.com/contact/"));
  const noCity = buildSummary(good(), "", "t").summary;
  assert.ok(!noCity.includes("City:"));
});

test("summary_html escapes HTML and joins with <br>", () => {
  const f = { ...good(), message: "<script>alert(1)</script> & \"hi\" for you" };
  const { summary_html } = buildSummary(f, "p", "t");
  assert.ok(!summary_html.includes("<script>"));
  assert.ok(summary_html.includes("&lt;script&gt;alert(1)&lt;/script&gt; &amp; &quot;hi&quot;"));
  assert.ok(summary_html.includes("<br>"));
  assert.equal(summary_html.split("<br>").length, 10);
});

test("contact form accepts a lead without phone, website, or message", () => {
  const f = trimFields({ ...good(), phone: "", website: "", message: "" });
  assert.deepEqual(validateLead(f), { ok: true });
});

test("written audit requires only name, email, business, and website", () => {
  const f = trimFields({ ...good(), form: "free-seo-audit", phone: "", city: "", message: "" });
  assert.deepEqual(validateLead(f), { ok: true });
  for (const k of ["name", "email", "business", "website"]) {
    assert.equal(validateLead({ ...f, [k]: "" }).ok, false);
  }
});
