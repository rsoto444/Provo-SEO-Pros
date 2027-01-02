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
  const loadModule = (name, from = root) => {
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
  return loadModule("./app/api/lead/route.ts", path.join(root, "index.ts"));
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

async function submit(route, fields = lead, n = 1) {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return route.POST(new Request("https://provoseopros.com/api/lead/", {
    method: "POST",
    body: data,
    headers: {
      referer: "https://provoseopros.com/contact/?utm_medium=cpc&gclid=abc",
      "x-forwarded-for": "192.0.2." + n,
      "x-forwarded-proto": "https",
    },
  }));
}
const cookie = (res) => res.cookies.get("psp_lead");
const assertNoLead = async (res) => {
  assert.equal(res.status, 502);
  assert.match(await res.text(), /couldn't send your request/);
  assert.ok(!cookie(res)?.value);
};

test("delivers all fields to the PSP Growth OS form and then sets the cookie", async () => {
  const calls = [];
  const route = load(async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return Response.json({ ok: true, status: "accepted", submission_id: "saved-id" });
  }, { LEAD_WEBHOOK_URL: "https://highlevel.example/hook" });
  const res = await submit(route, { ...lead, sms_consent_non_marketing: "yes" });
  assert.equal(res.status, 303);
  assert.equal(new URL(res.headers.get("location")).pathname, "/thank-you/");
  assert.equal(cookie(res).value, "contact-growth-audit");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://app.sotogrowthsystems.com/api/public/forms/01a2d7e6-b5d8-7419-931b-bc7d688918f1");
  const { answers, params } = calls[0].body;
  for (const k of ["email", "phone", "business", "website", "service", "city", "message", "form", "page"]) assert.equal(answers[k], lead[k]);
  assert.equal(answers.full_name, lead.name);
  assert.equal(answers.source, "website");
  assert.equal(answers.submitted_source, "newsletter");
  assert.equal(answers.sms_consent_non_marketing, "yes");
  assert.equal(answers.sms_consent_marketing, undefined);
  assert.deepEqual(params, { utm_source: "google", utm_medium: "cpc", utm_campaign: "winter", gclid: "abc" });
  assert.deepEqual(JSON.parse(answers.additional_fields), { extra_field: "keep this" });
  assert.equal(answers.fs_e, undefined);
});

for (const [name, mock] of Object.entries({
  "closed form": async () => Response.json({ error: "closed" }, { status: 404 }),
  "server error": async () => new Response("error", { status: 500 }),
  "validation error": async () => Response.json({ errors: { phone: "invalid" } }, { status: 422 }),
  "non-JSON success": async () => new Response("<html>login</html>"),
  "unconfirmed success": async () => Response.json({ ok: false }),
  "possible spam": async () => Response.json({ ok: true, status: "possible_spam", submission_id: "id" }),
  "network error": async () => { throw new Error("offline"); },
})) {
  test(name + " shows an error, sets no lead cookie, and does not fall back", async () => {
    let calls = 0;
    const route = load(async (...args) => { calls++; return mock(...args); }, { LEAD_WEBHOOK_URL: "https://highlevel.example/hook" });
    await assertNoLead(await submit(route));
    assert.equal(calls, 1);
  });
}

test("accepts the original Growth OS confirmation and allows retry after failure", async () => {
  let calls = 0;
  const route = load(async () => ++calls === 1 ? new Response("", { status: 503 }) : Response.json({ ok: true }));
  await assertNoLead(await submit(route));
  const retry = await submit(route);
  assert.equal(retry.status, 303);
  assert.equal(cookie(retry).value, "contact-growth-audit");
});

test("honeypot and too-fast submissions are not delivered", async () => {
  let calls = 0;
  const route = load(async () => { calls++; return Response.json({ ok: true }); });
  for (const extra of [{ fax_number_2: "bot" }, { fs_e: "100" }]) {
    const res = await submit(route, { ...lead, ...extra });
    assert.equal(res.status, 303);
    assert.equal(cookie(res), undefined);
  }
  assert.equal(calls, 0);
});

test("LEAD_DESTINATION=highlevel restores the original delivery", async () => {
  const calls = [];
  const route = load(async (url, init) => {
    calls.push({ url: String(url), body: JSON.parse(init.body) });
    return new Response("", { status: 200 });
  }, { LEAD_DESTINATION: "highlevel", LEAD_WEBHOOK_URL: "https://highlevel.example/hook" });
  const res = await submit(route);
  assert.equal(res.status, 303);
  assert.equal(cookie(res).value, "contact-growth-audit");
  assert.equal(calls[0].url, "https://highlevel.example/hook");
  assert.equal(calls[0].body.source, "website");
  assert.equal(calls[0].body.name, lead.name);
});
