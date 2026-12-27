// x402 Watch public API.
//   GET /api                      -> service description
//   GET /api/.well-known/x402     -> discovery manifest
//   GET /api/status?host=H        -> latest status + recent history (free)
//   GET /api/badge?host=H         -> SVG badge (free)
//   GET /api/check?url=U          -> deep conformance check of a resource or manifest (PAID, x402, $0.01 USDC on Base)
const SB = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const DB = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };
const PAY_TO = "0x11D6A13e297628d7b6701f85826a139829ABA39B";
const USDC = "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913";
const FACILITATOR = "https://facilitator.payai.network";
const PRICE = "10000"; // 0.01 USDC (6 decimals)
const BASE = "https://legbdronbiaobhxhvgzg.supabase.co/functions/v1/api";
const UA = "x402-watch/0.1 (+https://github.com/pnelycrI/x402-conformance-check)";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Expose-Headers": "PAYMENT-REQUIRED, PAYMENT-RESPONSE, X-PAYMENT-RESPONSE",
};
const j = (o: unknown, status = 200, extra: Record<string, string> = {}) =>
  new Response(JSON.stringify(o, null, 2), { status, headers: { "Content-Type": "application/json", ...CORS, ...extra } });
const b64 = (o: unknown) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(o))));
function unb64(s: string): any {
  try {
    s = s.trim().replace(/-/g, "+").replace(/_/g, "/");
    s += "=".repeat((4 - (s.length % 4)) % 4);
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))));
  } catch { return null; }
}

// ---------- probing ----------
function parse402(headers: Headers, body: string) {
  const pr = headers.get("payment-required") || headers.get("x-payment-required");
  let obj: any = null;
  if (pr) { obj = unb64(pr); if (!obj) return { ok: false, v: null, problem: "PAYMENT-REQUIRED header is not base64 JSON" }; }
  else {
    if (body.includes("DEPLOYMENT_DISABLED")) return { ok: false, v: null, problem: "hosting 402 (Vercel DEPLOYMENT_DISABLED), not x402" };
    try { obj = JSON.parse(body || "{}"); } catch { return { ok: false, v: null, problem: "402 body is not JSON and no PAYMENT-REQUIRED header" }; }
  }
  const v = typeof obj?.x402Version === "number" ? obj.x402Version : null;
  const acc = Array.isArray(obj?.accepts) ? obj.accepts : [];
  if (!acc.length) {
    const s = JSON.stringify(obj).toLowerCase();
    if (s.includes("siwx") || s.includes("sign-in-with-x")) return { ok: true, v, problem: "auth (SIWX)" };
    return { ok: false, v, problem: "402 challenge has no accepts[]" };
  }
  const a = acc[0] || {};
  const miss = ["scheme", "network", "payTo"].filter((k) => !a[k]);
  if (!(a.amount || a.maxAmountRequired)) miss.push("amount");
  if (miss.length) return { ok: false, v, problem: `accepts[0] missing ${miss.join(",")}` };
  if (v === null) return { ok: false, v, problem: "x402Version missing" };
  return { ok: true, v, problem: null, networks: acc.map((x: any) => x.network), bazaar: !!obj?.extensions?.bazaar, description: !!(obj?.resource?.description || a.description) };
}

async function probe(url: string, method?: string) {
  const tries: any[] = [];
  const order = method ? [method.toUpperCase(), ...["GET", "POST"].filter((m) => m !== method.toUpperCase())] : ["GET", "POST"];
  for (const m of order) {
    try {
      const r = await fetch(url, {
        method: m, redirect: "follow", signal: AbortSignal.timeout(10000),
        headers: { "User-Agent": UA, Accept: "application/json", ...(m === "POST" ? { "Content-Type": "application/json" } : {}) },
        body: m === "POST" ? "" : undefined,
      });
      const body = (await r.text()).slice(0, 30000);
      const ve = r.headers.get("x-vercel-error");
      if (ve) { tries.push({ method: m, http: r.status, problem: `Vercel ${ve}` }); return { url, status: "down", method: m, problem: `hosting offline: Vercel ${ve} (the 402 is Vercel's billing page, not x402)`, tries }; }
      if (r.status === 402) {
        const p: any = parse402(r.headers, body);
        tries.push({ method: m, http: 402, problem: p.problem });
        if (p.ok || m === order[order.length - 1]) return { url, status: p.ok ? "pass" : "fail", method: m, x402Version: p.v, networks: p.networks, bazaar: p.bazaar, problem: p.problem, tries };
        continue;
      }
      tries.push({ method: m, http: r.status });
      if (r.status === 200) return { url, status: "free", method: m, problem: "answers 200 without payment", tries };
    } catch (e) { tries.push({ method: m, http: null, error: String(e).slice(0, 100) }); }
  }
  const sts = tries.map((t) => t.http);
  const hints: string[] = [];
  if (/[{}]|\/:[A-Za-z]/.test(url)) hints.push("route template listed as a URL: list a concrete example or answer templates with the 402");
  if (sts.some((s) => [400, 415, 422].includes(s))) hints.push("params/body validated before payment: return the 402 first when no payment header is present");
  if (sts.some((s) => [404, 405].includes(s))) hints.push("route not reachable with this method: answer GET/HEAD with the same 402, or list the method");
  const down = sts.every((s) => s === null || [429, 502, 503, 504].includes(s));
  return { url, status: down ? "inconclusive" : "fail", problem: hints.join("; ") || `HTTP ${sts.join("/")}`, tries };
}

async function manifestTargets(url: string): Promise<{ urls: { url: string; method?: string }[]; isManifest: boolean }> {
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
    if (r.status !== 200) return { urls: [{ url }], isManifest: false };
    const jd = JSON.parse((await r.text()).slice(0, 5_000_000));
    const base = (url.match(/^https?:\/\/[^/]+/) || [""])[0];
    const out: { url: string; method?: string }[] = [];
    for (const key of ["resources", "items", "data", "endpoints"]) {
      const arr = jd?.[key];
      if (!Array.isArray(arr)) continue;
      for (const e of arr) {
        let u: string | undefined, m: string | undefined;
        if (typeof e === "string") u = e;
        else if (e && typeof e === "object") { u = e.resource || e.url || e.path || e.endpoint; m = e.method; }
        if (typeof u !== "string") continue;
        const mm = u.match(/^(GET|POST|PUT|PATCH|DELETE)\s+(.*)$/i);
        if (mm) { m = m || mm[1]; u = mm[2]; }
        if (u.startsWith("/")) u = base + u;
        if (u.startsWith("http") && !out.find((x) => x.url === u)) out.push({ url: u, method: m });
      }
      if (out.length) break;
    }
    return out.length ? { urls: out, isManifest: true } : { urls: [{ url }], isManifest: false };
  } catch { return { urls: [{ url }], isManifest: false }; }
}

async function cdpValidate(url: string, method: string) {
  try {
    const r = await fetch("https://api.cdp.coinbase.com/platform/v2/x402/validate", {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ resource: url, method }), signal: AbortSignal.timeout(30000),
    });
    const d = await r.json();
    const failed = (d.preflight || []).filter((c: any) => !c.passed && c.severity === "required" && !String(c.detail || "").startsWith("Skipped")).map((c: any) => `${c.check}: ${c.detail}`);
    return { valid: d.valid, bazaarIndexed: !!d?.index?.active, failedRequired: failed.slice(0, 3), rejection: d?.simulation?.rejectionReason || null };
  } catch (e) { return { error: String(e).slice(0, 100) }; }
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length); let i = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

async function deepCheck(target: string) {
  const { urls, isManifest } = await manifestTargets(target);
  const list = urls.slice(0, 80);
  const results: any[] = await pool(list, 12, (x) => probe(x.url, x.method));
  const fails = results.filter((r) => r.status === "fail").slice(0, 8);
  await pool(fails, 4, async (r) => {
    const m = r.method || ([...(r.tries || [])].reverse().find((t: any) => t.http && ![404, 405].includes(t.http))?.method) || "GET";
    r.coinbaseValidator = await cdpValidate(r.url, m);
    if (r.coinbaseValidator?.valid) { r.status = "pass"; r.problem = `402 only with a valid request body (empty probe got ${r.tries.map((t: any) => t.http).join("/")}); Coinbase validator: VALID. Optional: return the 402 before validating the body so simple clients and indexes see it too.`; }
  });
  const tally: Record<string, number> = {};
  for (const r of results) tally[r.status] = (tally[r.status] || 0) + 1;
  return {
    target, isManifest, resourcesListed: urls.length, resourcesChecked: list.length, summary: tally,
    verdict: (tally.fail || 0) === 0 ? "conformant" : `${tally.fail} resource(s) do not return a usable unpaid 402`,
    results, checkedAt: new Date().toISOString(),
    tool: "https://github.com/pnelycrI/x402-conformance-check",
  };
}

// ---------- x402 seller side ----------
const CHECK_DESC = "x402 conformance check: probes an x402 resource or a whole /.well-known/x402 manifest (up to 80 routes) the way agents and indexes do (unpaid GET/POST), and reports per route whether it returns a usable 402 challenge, why not, how to fix it, and Coinbase's Bazaar-validator verdict for failures. $0.01 USDC.";
const MON_DESC = "x402 uptime monitor: 30 days of webhook alerts whenever the host's x402 challenge breaks or recovers (checked several times a day), plus a public status page and README badge. $5 USDC per 30 days.";
function requirements(resourceUrl: string, price = PRICE, description = CHECK_DESC, query: Record<string, string> = { url: "https://api.tickersfeed.net/.well-known/x402" }, example: unknown = null) {
  const props: Record<string, unknown> = {};
  for (const k of Object.keys(query)) props[k] = { type: "string" };
  return {
    x402Version: 2,
    error: "PAYMENT-SIGNATURE header is required",
    resource: { url: resourceUrl, description, mimeType: "application/json" },
    accepts: [{
      scheme: "exact", network: "eip155:8453", amount: price, asset: USDC, payTo: PAY_TO, maxTimeoutSeconds: 300,
      extra: { name: "USD Coin", version: "2" },
    }],
    extensions: {
      bazaar: {
        info: {
          input: { type: "http", method: "GET", queryParams: query },
          output: { type: "json", example: example ?? { target: "https://api.example.com/.well-known/x402", isManifest: true, resourcesListed: 12, summary: { pass: 10, fail: 2 }, verdict: "2 resource(s) do not return a usable unpaid 402", results: [{ url: "https://api.example.com/v1/quote/{symbol}", status: "fail", problem: "route template listed as a URL: list a concrete example or answer templates with the 402" }] } },
        },
        schema: {
          $schema: "https://json-schema.org/draft/2020-12/schema", type: "object",
          properties: { input: { type: "object", properties: { type: { type: "string", const: "http" }, method: { type: "string", enum: ["GET"] }, queryParams: { type: "object", properties: props, required: Object.keys(query).slice(0, 1) } }, required: ["type", "method"] } },
        },
      },
    },
  };
}

// Verify -> work -> settle. Returns a Response.
async function paid(req: Request, reqs: any, work: (payer: string) => Promise<unknown>) {
  const hdr = req.headers.get("payment-signature") || req.headers.get("x-payment");
  if (!hdr) return j(reqs, 402, { "PAYMENT-REQUIRED": b64(reqs) });
  const payload = unb64(hdr);
  if (!payload) return j({ ...reqs, error: "payment header is not base64 JSON" }, 402, { "PAYMENT-REQUIRED": b64(reqs) });
  const accepted = reqs.accepts[0];
  const ver = await facilitator("/verify", payload, accepted);
  if (!ver.isValid) return j({ ...reqs, error: `payment invalid: ${ver.invalidReason || ver.error || ver.raw || ver.http}` }, 402, { "PAYMENT-REQUIRED": b64(reqs) });
  const out = await work(ver.payer || "");
  const st = await facilitator("/settle", payload, accepted);
  if (!st.success) return j({ ...reqs, error: `settlement failed: ${st.errorReason || st.error || st.raw || st.http}` }, 402, { "PAYMENT-REQUIRED": b64(reqs) });
  await fetch(`${SB}/rest/v1/paid_calls`, { method: "POST", headers: { ...DB, Prefer: "return=minimal" }, body: JSON.stringify({ payer: st.payer || ver.payer, target: reqs.resource.url, amount: accepted.amount, tx: st.transaction, network: st.network }) }).catch(() => {});
  const pr = b64({ success: true, transaction: st.transaction, network: st.network, payer: st.payer || ver.payer });
  return j(out, 200, { "PAYMENT-RESPONSE": pr, "X-PAYMENT-RESPONSE": pr });
}

async function facilitator(path: string, payload: any, reqs: any) {
  const r = await fetch(FACILITATOR + path, {
    method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(45000),
    body: JSON.stringify({ x402Version: payload?.x402Version ?? 2, paymentPayload: payload, paymentRequirements: reqs }),
  });
  const t = await r.text();
  try { return { http: r.status, ...JSON.parse(t) }; } catch { return { http: r.status, raw: t.slice(0, 300) }; }
}

function badge(label: string, msg: string, color: string) {
  const w = (s: string) => Math.round(s.length * 6.6 + 12);
  const lw = w(label), mw = w(msg);
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${lw + mw}" height="20" role="img" aria-label="${label}: ${msg}"><linearGradient id="s" x2="0" y2="100%"><stop offset="0" stop-color="#bbb" stop-opacity=".1"/><stop offset="1" stop-opacity=".1"/></linearGradient><clipPath id="r"><rect width="${lw + mw}" height="20" rx="3" fill="#fff"/></clipPath><g clip-path="url(#r)"><rect width="${lw}" height="20" fill="#555"/><rect x="${lw}" width="${mw}" height="20" fill="${color}"/><rect width="${lw + mw}" height="20" fill="url(#s)"/></g><g fill="#fff" text-anchor="middle" font-family="Verdana,Geneva,DejaVu Sans,sans-serif" font-size="11"><text x="${lw / 2}" y="14">${label}</text><text x="${lw + mw / 2}" y="14">${msg}</text></g></svg>`;
}

async function seller(host: string) {
  const r = await fetch(`${SB}/rest/v1/sellers?host=eq.${encodeURIComponent(host)}&select=*`, { headers: DB });
  const a = await r.json();
  return Array.isArray(a) && a.length ? a[0] : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: CORS });
  const u = new URL(req.url);
  const path = u.pathname.replace(/^.*\/api/, "") || "/";

  if (path === "/" || path === "") {
    return j({
      name: "x402 Watch", description: "Continuous conformance monitoring for the x402 economy. Every listed seller is probed several times a day for a usable unpaid 402.",
      endpoints: {
        status: `${BASE}/status?host=api.example.com (free)`, badge: `${BASE}/badge?host=api.example.com (free, SVG)`,
        check: `${BASE}/check?url=<resource or /.well-known/x402 URL> (x402: $0.01 USDC on Base)`,
        monitor: `${BASE}/monitor?host=<your host>&webhook=<https URL> (x402: $5 USDC on Base = 30 days of alerts)`,
        feed: `${BASE}/feed (free: recent status changes)`,
        board: "https://pnelycri.github.io/x402-watch/",
      },
      source: "https://github.com/pnelycrI/x402-conformance-check", contact: "pnelycrimstl@gmail.com",
    });
  }

  if (path === "/.well-known/x402") {
    return j({ version: 1, x402Version: 2, name: "x402 Watch", resources: [`${BASE}/check?url=https%3A%2F%2Fapi.tickersfeed.net%2F.well-known%2Fx402`, `${BASE}/monitor?host=api.example.com`], contact: "pnelycrimstl@gmail.com" });
  }

  if (path === "/status") {
    const host = (u.searchParams.get("host") || "").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (!host) return j({ error: "pass ?host=" }, 400);
    const s = await seller(host);
    if (!s) return j({ host, tracked: false, hint: "Not in the index yet. Run a paid deep check (/check?url=) or open an issue to be added." }, 404);
    const h = await (await fetch(`${SB}/rest/v1/checks?host=eq.${encodeURIComponent(host)}&select=status,http,method,problem,checked_at&order=checked_at.desc&limit=30`, { headers: DB })).json();
    const uptime = s.checks ? Math.round((1000 * s.passes) / s.checks) / 10 : null;
    return j({ host, tracked: true, status: s.status, problem: s.problem, sampleUrl: s.sample_url, lastChecked: s.last_checked, lastPass: s.last_pass, checks: s.checks, conformanceUptimePct: uptime, payers30d: s.payers, history: h, badge: `${BASE}/badge?host=${host}` });
  }

  if (path === "/badge") {
    const host = (u.searchParams.get("host") || "").toLowerCase();
    const s = host ? await seller(host) : null;
    let msg = "untracked", color = "#9f9f9f";
    if (s && s.status === "pass") { msg = s.checks ? `passing ${Math.round((100 * s.passes) / s.checks)}%` : "passing"; color = "#4c1"; }
    else if (s && s.status === "free") { msg = "free"; color = "#007ec6"; }
    else if (s && s.status === "fail") { msg = "failing"; color = "#e05d44"; }
    else if (s && s.status === "down") { msg = "down"; color = "#fe7d37"; }
    return new Response(badge("x402", msg, color), { headers: { "Content-Type": "image/svg+xml", "Cache-Control": "max-age=600", ...CORS } });
  }

  if (path === "/check") {
    const target = u.searchParams.get("url") || "";
    const reqs = requirements(`${BASE}/check${u.search}`);
    if (target && !/^https?:\/\/[^/]+\.[^/]+/.test(target)) return j({ error: "pass ?url=<https resource or manifest URL>" }, 400);
    if (!target && (req.headers.get("payment-signature") || req.headers.get("x-payment"))) return j({ error: "pass ?url=<https resource or manifest URL>" }, 400);
    return await paid(req, reqs, () => deepCheck(target));
  }

  if (path === "/monitor") {
    const host = (u.searchParams.get("host") || "").toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    const webhook = u.searchParams.get("webhook") || "";
    const reqs = requirements(`${BASE}/monitor${u.search}`, "5000000", MON_DESC, { host: "api.example.com", webhook: "https://hooks.example.com/x402-alerts" },
      { host: "api.example.com", monitoring: true, paidUntil: "2027-01-26T00:00:00Z", status: "pass", statusPage: `${BASE}/status?host=api.example.com`, badge: `${BASE}/badge?host=api.example.com` });
    const hasPay = req.headers.get("payment-signature") || req.headers.get("x-payment");
    if (hasPay && (!/^[a-z0-9.-]+\.[a-z]{2,}$/.test(host) || (webhook && !/^https:\/\//.test(webhook)))) return j({ error: "pass ?host=<your api host>&webhook=<https URL> (webhook optional)" }, 400);
    return await paid(req, reqs, async (payer) => {
      const cur = await seller(host);
      const until = new Date(Date.now() + 30 * 86400_000).toISOString();
      if (!cur) {
        await fetch(`${SB}/rest/v1/sellers`, { method: "POST", headers: { ...DB, Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify({ host, sample_url: `https://${host}/`, source: "monitor" }) });
      }
      await fetch(`${SB}/rest/v1/monitors`, { method: "POST", headers: { ...DB, Prefer: "return=minimal" }, body: JSON.stringify({ host, target: host, webhook: webhook || null, payer, paid_until: until }) });
      return { host, monitoring: true, paidUntil: until, webhook: webhook || null, status: cur?.status ?? "queued", statusPage: `${BASE}/status?host=${host}`, badge: `${BASE}/badge?host=${host}`,
        note: cur ? "Alerts fire on every status change (pass/fail/down)." : "Host was not in the index; it is queued with its root URL. Reply to pnelycrimstl@gmail.com with your best sample resource and it will be set within a day." };
    });
  }

  if (path === "/feed") {
    const rows = await (await fetch(`${SB}/rest/v1/transitions?select=host,from_status,to_status,problem,payers,at&order=at.desc&limit=100`, { headers: DB })).json();
    return j({ description: "Recent x402 status changes across all tracked sellers", items: rows });
  }

  return j({ error: "not found", see: BASE }, 404);
});
