// Run from website/: node --test lib/growth-os-lead.test.mjs
// All delivery calls are mocked; this test sends nothing.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const require = createRequire(path.join(root, "package.json"));
const ts = require("typescript");

function load(fetchMock, env = {}) {
  const cache = new Map();
  const pending = [];
  const loadModule = (name, from = root) => {
    if (name === "next/server") return { ...require(name), after: (fn) => pending.push(fn) };
    if (!name.startsWith(".") && !name.startsWith("@/")) return require(name);
    const base = name.startsWith("@/") ? path.join(root, name.slice(2)) : path.resolve(path.dirname(from), name);
    const file = [base, base + ".ts", base + ".tsx"].find((p) => fs.existsSync(p) && fs.statSync(p).isFile());
    if (!file) throw new Error("Cannot load " + name);
    if (cache.has(file)) return cache.get(file).exports;
    const module = { exports: {} };
    cache.set(file, module);
    const code = ts.transpileModule(fs.readFileSync(file, "utf8"), {
      compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true },
    }).outputText;
    const fn = vm.runInThisContext("(function(require,module,exports,fetch,process,console){" + code + "\n})", { filename: file });
    fn((n) => loadModule(n, file), module, module.exports, fetchMock, { env }, { ...console, error() {}, warn() {} });
    return module.exports;
  };
  const route = loadModule("./app/api/lead/route.ts", path.join(root, "index.ts"));
  route.flush = async () => { while (pending.length) await pending.shift()(); };
  return route;
}

const lead = {
  name: "TEST LEAD - delete me",
  email: "test@example.com",
  phone: "202-555-0147",
  business: "Test Business",
  website: "example.com",
  service: "Not sure yet",
  city: "Provo",
  message: "Please tell me when we can talk about my business.",
  form: "contact-growth-audit",
  page: "/contact/",
  source: "newsletter",
  utm_source: "google",
  utm_campaign: "winter",
  extra_field: "keep this",
  fs_e: "8000",
};

async function submit(route, fields = lead, n = 1, cookie = "_ga=GA1.1.123456.1767225600; _ga_FF136PBPC9=GS2.1.s1767225700$o1$g1$t1767225800$j0") {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  const res = await route.POST(new Request("https://provoseopros.com/api/lead/", {
    method: "POST",
    body: data,
    headers: {
      referer: "https://provoseopros.com/contact/?utm_medium=cpc&gclid=abc",
      "x-forwarded-for": "192.0.2." + n,
      "x-forwarded-proto": "https",
      cookie,
    },
  }));
  await route.flush();
  assert.equal(res.headers.get("set-cookie"), null);
  return res;
}
const assertNoLead = async (res) => {
  assert.equal(res.status, 502);
  assert.match(await res.text(), /couldn't send your request/);
};

const production = { VERCEL_ENV: "production", GA4_MP_API_SECRET: "test-secret" };
const ga = (calls) => calls.filter((c) => c.url.startsWith("https://www.google-analytics.com/"));

function recorder(response = () => Response.json({ ok: true, status: "accepted", submission_id: "saved-id" }), gaResponse = () => new Response(null, { status: 204 })) {
  const calls = [];
  const fetchMock = async (url, init) => {
    const u = String(url);
    const body = u.includes("siteverify") ? init.body : JSON.parse(init.body);
    calls.push({ url: u, body, headers: init.headers });
    if (u.startsWith("https://www.google-analytics.com/")) return gaResponse();
    if (u.includes("siteverify")) return Response.json({ success: true });
    return response();
  };
  return { calls, fetchMock };
}

for (const form of ["homepage-growth-audit", "contact-growth-audit", "free-seo-audit"]) {
  test(form + " delivers to PSP Growth OS and sends one verified server event", async () => {
    const { calls, fetchMock } = recorder();
    const route = load(fetchMock, { ...production, LEAD_WEBHOOK_URL: "https://highlevel.example/hook" });
    const res = await submit(route, { ...lead, form, sms_consent_non_marketing: "yes" });
    assert.equal(res.status, 303);
    assert.equal(new URL(res.headers.get("location")).pathname, "/thank-you/");
    assert.equal(calls.length, 2);
    assert.equal(calls[0].url, "https://app.sotogrowthsystems.com/api/public/forms/01a2d7e6-b5d8-7419-931b-bc7d688918f1");
    const headers = calls[0].headers;
    assert.equal(headers["X-Lead-Status"], "1");
    const { answers, params } = calls[0].body;
    for (const k of ["email", "phone", "business", "website", "service", "city", "message", "page"]) assert.equal(answers[k], lead[k]);
    assert.equal(answers.form, form);
    assert.equal(answers.full_name, lead.name);
    assert.equal(answers.source, "website");
    assert.equal(answers.submitted_source, "newsletter");
    assert.equal(answers.sms_consent_non_marketing, "yes");
    assert.equal(answers.sms_consent_marketing, undefined);
    assert.deepEqual(params, { utm_source: "google", utm_medium: "cpc", utm_campaign: "winter", gclid: "abc" });
    assert.deepEqual(JSON.parse(answers.additional_fields), { extra_field: "keep this" });
    assert.equal(answers.fs_e, undefined);

    const events = ga(calls);
    assert.equal(events.length, 1);
    const url = new URL(events[0].url);
    assert.equal(url.pathname, "/mp/collect");
    assert.equal(url.searchParams.get("measurement_id"), "G-FF136PBPC9");
    assert.equal(url.searchParams.get("api_secret"), "test-secret");
    assert.deepEqual(events[0].body, {
      client_id: "123456.1767225600",
      events: [{ name: "generate_lead", params: { form, lead_verified: "1", engagement_time_msec: 1, session_id: "1767225700" } }],
    });
    assert.ok(!JSON.stringify(events[0].body).includes(lead.email));

    const duplicate = await submit(route, { ...lead, form, sms_consent_non_marketing: "yes" });
    assert.equal(duplicate.status, 303);
    assert.equal(ga(calls).length, 1);
  });
}

for (const [name, mock] of Object.entries({
  "closed form": async () => Response.json({ error: "closed" }, { status: 404 }),
  "server error": async () => new Response("error", { status: 500 }),
  "validation error": async () => Response.json({ errors: { phone: "invalid" } }, { status: 422 }),
  "non-JSON success": async () => new Response("<html>login</html>"),
  "unconfirmed success": async () => Response.json({ ok: false }),
  "accepted without id": async () => Response.json({ ok: true, status: "accepted" }),
  "unknown status": async () => Response.json({ ok: true, status: "unknown", submission_id: "id" }),
  "network error": async () => { throw new Error("offline"); },
})) {
  test(name + " shows an error, sends no lead event, and does not fall back", async () => {
    const { calls, fetchMock } = recorder(mock);
    const route = load(fetchMock, { ...production, LEAD_WEBHOOK_URL: "https://highlevel.example/hook" });
    await assertNoLead(await submit(route));
    assert.equal(calls.length, 1);
  });
}

test("possible spam from Growth OS gets the normal thank-you page and no event", async () => {
  const { calls, fetchMock } = recorder(() => Response.json({ ok: true, status: "possible_spam", submission_id: "id" }));
  const res = await submit(load(fetchMock, production));
  assert.equal(res.status, 303);
  assert.equal(calls.length, 1);
  assert.equal(ga(calls).length, 0);
});

test("allows retry after failure; an older Growth OS response keeps the lead but does not count it", async () => {
  let n = 0;
  const { calls, fetchMock } = recorder(() => ++n === 1 ? new Response("", { status: 503 }) : Response.json({ ok: true }));
  const route = load(fetchMock, production);
  await assertNoLead(await submit(route));
  const retry = await submit(route);
  assert.equal(retry.status, 303);
  assert.equal(ga(calls).length, 0);
});

test("honeypot and too-fast submissions are not delivered or counted", async () => {
  const { calls, fetchMock } = recorder();
  const route = load(fetchMock, production);
  for (const extra of [{ fax_number_2: "bot" }, { fs_e: "100" }, { message: "See https://a.example https://b.example https://c.example" }]) {
    const res = await submit(route, { ...lead, ...extra });
    assert.equal(res.status, 303);
  }
  assert.equal(calls.length, 0);
});

test("failed or missing Turnstile does not deliver or count", async () => {
  const { calls, fetchMock } = recorder();
  const route = load(async (url, init) => {
    if (String(url).includes("siteverify")) return Response.json({ success: false });
    return fetchMock(url, init);
  }, { ...production, NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site", TURNSTILE_SECRET_KEY: "secret" });
  await submit(route, lead, 1);
  await submit(route, { ...lead, email: "second@example.com", "cf-turnstile-response": "bad" }, 2);
  assert.equal(calls.length, 0);
});

test("analytics failure or missing secret does not lose the lead", async () => {
  for (const gaResponse of [() => { throw new Error("offline"); }, () => new Response(null, { status: 500 })]) {
    const { calls, fetchMock } = recorder(undefined, gaResponse);
    const res = await submit(load(fetchMock, production));
    assert.equal(res.status, 303);
    assert.equal(ga(calls).length, 1);
  }
  for (const env of [{}, { VERCEL_ENV: "production" }, { ...production, VERCEL_ENV: "preview" }]) {
    const { calls, fetchMock } = recorder();
    const res = await submit(load(fetchMock, env));
    assert.equal(res.status, 303);
    assert.equal(ga(calls).length, 0);
  }
});

test("supports older analytics cookies and visitors without them", async () => {
  const a = recorder();
  await submit(load(a.fetchMock, production), lead, 1, "_ga=GA1.1.123.456; _ga_FF136PBPC9=GS1.1.789.1.1");
  assert.equal(ga(a.calls)[0].body.client_id, "123.456");
  assert.equal(ga(a.calls)[0].body.events[0].params.session_id, "789");
  const b = recorder();
  await submit(load(b.fetchMock, production), lead, 1, "psp_lead=contact-growth-audit");
  assert.match(ga(b.calls)[0].body.client_id, /^\d+\.\d+$/);
});

test("thank-you page and browser code do not send generate_lead", () => {
  const page = fs.readFileSync(path.join(root, "app/thank-you/page.tsx"), "utf8");
  assert.ok(!page.includes("generate_lead") || !page.includes("gtag"));
  assert.ok(!page.includes("psp_lead"));
  assert.ok(!page.includes('id="ga4-lead"'));
  const route = fs.readFileSync(path.join(root, "app/api/lead/route.ts"), "utf8");
  assert.ok(!route.includes("psp_lead"));
});

test("LEAD_DESTINATION=highlevel restores the original delivery", async () => {
  const { calls, fetchMock } = recorder(() => new Response("", { status: 200 }));
  const route = load(fetchMock, { ...production, LEAD_DESTINATION: "highlevel", LEAD_WEBHOOK_URL: "https://highlevel.example/hook" });
  const res = await submit(route);
  assert.equal(res.status, 303);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://highlevel.example/hook");
  assert.equal(calls[0].body.source, "website");
  assert.equal(calls[0].body.name, lead.name);
});
