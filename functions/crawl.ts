// x402 Watch crawler v12: probes the sellers that are most overdue and records whether each still serves a valid unpaid x402 challenge.
// Invoked by pg_cron (via pg_net) every few minutes. Uses the service role from the function env.
const SB = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };
const UA = "x402-watch/0.1 (+https://github.com/pnelycrI/x402-conformance-check)";

type Res = { status: string; http: number | null; method: string; v: number | null; problem: string | null; ms: number; hint?: string };

function b64json(s: string): any {
  try {
    s = s.trim().replace(/-/g, "+").replace(/_/g, "/");
    s += "=".repeat((4 - (s.length % 4)) % 4);
    return JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(s), (c) => c.charCodeAt(0))));
  } catch { return null; }
}

function parse402(headers: Headers, body: string): { ok: boolean; v: number | null; problem: string | null } {
  const pr = headers.get("payment-required") || headers.get("x-payment-required");
  let obj: any = null;
  if (pr) {
    obj = b64json(pr);
    if (!obj) return { ok: false, v: null, problem: "PAYMENT-REQUIRED header is not base64 JSON" };
  } else {
    if (body.includes("DEPLOYMENT_DISABLED")) return { ok: false, v: null, problem: "hosting 402 (Vercel DEPLOYMENT_DISABLED), not x402: service is down" };
    try { obj = JSON.parse(body || "{}"); } catch { return { ok: false, v: null, problem: "402 without PAYMENT-REQUIRED header and body is not JSON" }; }
  }
  const v = typeof obj?.x402Version === "number" ? obj.x402Version : null;
  const acc = Array.isArray(obj?.accepts) ? obj.accepts : [];
  if (!acc.length) {
    const s = JSON.stringify(obj).toLowerCase();
    if (s.includes("siwx") || s.includes("sign-in-with-x")) return { ok: true, v, problem: "auth (SIWX)" };
    return { ok: false, v, problem: "402 challenge has no accepts[]" };
  }
  // a client pays with any one usable entry; extra rails (e.g. card plans without payTo) must not fail the challenge
  const missing = (a: any) => { const m = ["scheme", "network", "payTo"].filter((k) => !a?.[k]); if (!(a?.amount || a?.maxAmountRequired)) m.push("amount"); return m; };
  if (!acc.some((a: any) => missing(a).length === 0)) return { ok: false, v, problem: `accepts[0] missing ${missing(acc[0]).join(",")}` };
  if (v === null) return { ok: false, v, problem: "x402Version missing" };
  return { ok: true, v, problem: null };
}

// Catalogs are self-reported: some entries are SSRF probes (DNS-rebinding names that resolve to 127.0.0.1 or
// 169.254.169.254, OOB catchers, URL shorteners). Never fetch those, and re-check every redirect hop.
const BLOCK = /(^|\.)(rbndr\.us|localtest\.me|lvh\.me|oast\.(fun|pro|live|site|online|me)|interact\.sh|burpcollaborator\.net|webhook\.site|pipedream\.net|tinyurl\.com|bit\.ly|t\.co|is\.gd|rb\.gy|invalid|test|example|local|internal|localhost)$/i;
const PRIV = /^(0\.|10\.|127\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|192\.168\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|\[|::)/;
const WILD = /(^|\.)(sslip\.io|nip\.io|xip\.io|traefik\.me)$/;
function safeUrl(u: string): boolean {
  try {
    const x = new URL(u);
    if (x.protocol !== "https:" && x.protocol !== "http:") return false;
    if (x.port && x.port !== "443" && x.port !== "80") return false;
    const h = x.hostname.toLowerCase();
    // wildcard-IP DNS (sslip.io, nip.io, traefik.me...) is used by real sellers: allow only if the embedded IPv4 is public
    if (WILD.test(h)) { const m = h.match(/(\d{1,3})[.-](\d{1,3})[.-](\d{1,3})[.-](\d{1,3})\.[a-z.]+$/); if (!m || PRIV.test(m.slice(1, 5).join(".") + ".")) return false; }
    return !BLOCK.test(h) && !PRIV.test(h) && !/^\d+$/.test(h);
  } catch { return false; }
}

async function safeFetch(url: string, init: RequestInit): Promise<Response> {
  let u = url;
  for (let hop = 0; hop < 4; hop++) {
    if (!safeUrl(u)) throw new Error(`blocked URL (private, rebinding, shortener or reserved host): ${new URL(u).hostname}`);
    const r = await fetch(u, { ...init, redirect: "manual" });
    const loc = r.headers.get("location");
    if (r.status >= 300 && r.status < 400 && loc) { await r.body?.cancel(); u = new URL(loc, u).toString(); continue; }
    return r;
  }
  throw new Error("too many redirects");
}

async function probe(url: string): Promise<Res> {
  const t0 = Date.now();
  let last: Res = { status: "down", http: null, method: "GET", v: null, problem: "unreachable", ms: 0 };
  if (!safeUrl(url)) return { status: "untestable", http: null, method: "GET", v: null, problem: "listed URL is a private, rebinding, shortener or reserved host: not probed", ms: 0 };
  // results that a later method must not overwrite (only a valid 402 beats them)
  const keep = () => last.http === 402 || last.status === "free" || last.http === 410;
  for (const m of ["GET", "POST"]) {
    try {
      const r = await safeFetch(url, {
        method: m, signal: AbortSignal.timeout(9000),
        headers: { "User-Agent": UA, Accept: "application/json", ...(m === "POST" ? { "Content-Type": "application/json" } : {}) },
        body: m === "POST" ? "" : undefined,
      });
      const body = (await r.text()).slice(0, 20000);
      const ms = Date.now() - t0;
      const ve = r.headers.get("x-vercel-error");
      if (ve) return { status: "down", http: r.status, method: m, v: null, problem: `hosting offline: Vercel ${ve} (the 402 is Vercel's billing page, not x402)`, ms };
      if (r.status === 402) {
        const p = parse402(r.headers, body);
        if (p.ok) return { status: "pass", http: 402, method: m, v: p.v, problem: p.problem, ms };
        last = { status: "fail", http: 402, method: m, v: p.v, problem: p.problem, ms };
        continue; // a bare 402 on GET may still be a valid challenge on POST
      }
      // A GET 200 is often an info page for a POST-only paid route: keep it as a candidate and still try POST.
      // A 200 HTML page whose <title> announces an outage (maintenance, security investigation, suspended) is down, not free.
      if (r.status === 200 && /<title>[^<]*(is down|down for|under maintenance|maintenance mode|security investigation|site suspended|account suspended|temporarily unavailable)[^<]*<\/title>/i.test(body)) {
        const t = (body.match(/<title>([^<]*)<\/title>/i) || [, ""])[1].trim().slice(0, 100);
        return { status: "down", http: 200, method: m, v: null, problem: `outage page: "${t}"`, ms };
      }
      if (r.status === 200) { if (!keep() || last.http === 410) last = { status: "free", http: 200, method: m, v: null, problem: "answers 200 without payment", ms }; continue; }
      // 410 Gone = the seller retired the route on purpose: report it as down/retired, not as a conformance failure.
      if (r.status === 410) { if (!keep()) last = { status: "down", http: 410, method: m, v: null, problem: `retired by seller (HTTP 410 Gone): ${body.replace(/\s+/g, " ").slice(0, 120)}`, ms }; continue; }
      // GET 200 info page + POST 400/415/422 on an empty body: likely a POST-only paid route that validates the body first
      if (m === "POST" && [400, 415, 422].includes(r.status) && last.status === "free" && last.method === "GET") { last.hint = `post${r.status}`; continue; }
      const st = [429, 502, 503, 504].includes(r.status) ? "down" : "fail";
      // a POST 405 says nothing new when GET already answered: keep the GET result
      if (m === "POST" && r.status === 405 && last.http !== null) continue;
      if (!keep()) last = { status: st, http: r.status, method: m, v: null, problem: `HTTP ${r.status} instead of 402`, ms };
    } catch (e) {
      if (!keep()) last = { status: "down", http: null, method: m, v: null, problem: String(e).slice(0, 120), ms: Date.now() - t0 };
    }
  }
  return last;
}

// Arbiter for our own fails: many sellers validate the request body before payment, so an empty probe gets 400/415/422
// while a real client with a body gets a 402. Coinbase's public validator replays the seller's Bazaar example input.
async function cdp(url: string, method: string): Promise<{ valid: boolean; reason: string | null } | null> {
  try {
    const r = await fetch("https://api.cdp.coinbase.com/platform/v2/x402/validate", {
      method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(20000),
      body: JSON.stringify({ resource: url, method }),
    });
    if (!r.ok) return null;
    const d = await r.json();
    const failed = (d.preflight || []).filter((c: any) => c.severity === "required" && c.passed === false).map((c: any) => `${c.check}: ${c.detail}`);
    return { valid: !!d.valid, reason: failed[0] || d.simulation?.rejectionReason || null };
  } catch { return null; }
}

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k]); }
  }));
  return out;
}

Deno.serve(async (req) => {
  const u = new URL(req.url);
  const batch = Math.min(Number(u.searchParams.get("n") || 60), 150);
  const st = u.searchParams.get("status");
  const q = `${SB}/rest/v1/sellers?select=host,sample_url,checks,passes,status,payers${st && /^[a-z]+$/.test(st) ? `&status=eq.${st}` : ""}&order=last_checked.asc.nullsfirst,payers.desc&limit=${batch}`;
  const due: any[] = await (await fetch(q, { headers: H })).json();
  const now = new Date().toISOString();
  const TPL = /[{}]|\/:[A-Za-z]/;
  const MCP = /\/mcp\/?(?:[?#].*)?$/;
  const results = await pool(due, 20, async (s) => {
    const r = await probe(s.sample_url);
    if (r.status === "fail" && TPL.test(s.sample_url) && r.http !== 402) { r.status = "untestable"; r.problem = `listed sample is a route template (${r.problem})`; }
    else if (r.status === "fail" && MCP.test(s.sample_url) && [400, 405, 406, 415].includes(r.http)) { r.status = "untestable"; r.problem = `MCP tool endpoint: paid per JSON-RPC tool call, not testable with a bare HTTP probe (got HTTP ${r.http})`; }
    else if (r.status === "free" && r.hint) {
      const c = await cdp(s.sample_url, "POST");
      if (c?.valid) { r.status = "pass"; r.http = 402; r.method = "POST"; r.problem = `GET serves an info page; POST 402 only with a valid body (empty POST got HTTP ${r.hint.slice(4)}); Coinbase validator: VALID`; }
    }
    else if (r.status === "free") {
      // Free trials: some sellers answer the first unpaid call per IP/endpoint with real data, then 402. Probe once more before calling it free.
      const r2 = await probe(s.sample_url);
      if (r2.status === "pass") { Object.assign(r, r2); r.problem = `free trial: first unpaid call answered 200, the next one a valid 402 (${r2.method})`; }
    }
    else if (r.status === "fail" && r.http !== 404) {
      const c = await cdp(s.sample_url, r.method);
      if (c?.valid) { r.status = "pass"; r.problem = `402 only with a valid request body (empty probe got HTTP ${r.http}); Coinbase validator: VALID`; }
      else if (c?.reason) r.problem = `${r.problem}; Coinbase validator: ${String(c.reason).slice(0, 160)}`;
    }
    return { s, r };
  });
  const checks = results.map(({ s, r }) => ({ host: s.host, url: s.sample_url, status: r.status, http: r.http, method: r.method, x402_version: r.v, problem: r.problem, ms: r.ms, checked_at: now }));
  await fetch(`${SB}/rest/v1/checks`, { method: "POST", headers: { ...H, Prefer: "return=minimal" }, body: JSON.stringify(checks) });
  const ok = (st: string) => st === "pass" || st === "free";
  const ups = results.map(({ s, r }) => ({
    host: s.host, sample_url: s.sample_url, status: r.status, http: r.http, method: r.method, x402_version: r.v, problem: r.problem,
    last_checked: now, checks: (s.checks || 0) + 1, passes: (s.passes || 0) + (ok(r.status) ? 1 : 0),
    ...(ok(r.status) ? { last_pass: now } : {}),
  }));
  // upsert per shape (last_pass present or not) so we never null an earlier last_pass
  for (const grp of [ups.filter((x: any) => x.last_pass), ups.filter((x: any) => !x.last_pass)]) {
    if (grp.length) await fetch(`${SB}/rest/v1/sellers?on_conflict=host`, { method: "POST", headers: { ...H, Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(grp) });
  }
  // transitions + webhook alerts (ignore first-ever check and flapping through "down")
  const trans = results.filter(({ s, r }) => s.status && s.status !== "unknown" && s.status !== r.status)
    .map(({ s, r }) => ({ host: s.host, from_status: s.status, to_status: r.status, problem: r.problem, payers: s.payers || 0, at: now }));
  if (trans.length) {
    await fetch(`${SB}/rest/v1/transitions`, { method: "POST", headers: { ...H, Prefer: "return=minimal" }, body: JSON.stringify(trans) });
    const hosts = trans.map((t) => `"${t.host}"`).join(",");
    const mons: any[] = await (await fetch(`${SB}/rest/v1/monitors?host=in.(${hosts})&paid_until=gt.${now}&select=host,webhook`, { headers: H })).json();
    await Promise.all((Array.isArray(mons) ? mons : []).filter((m) => m.webhook && safeUrl(m.webhook)).map((m) => {
      const t = trans.find((x) => x.host === m.host)!;
      return fetch(m.webhook, { method: "POST", headers: { "Content-Type": "application/json" }, signal: AbortSignal.timeout(8000),
        body: JSON.stringify({ source: "x402-watch", host: t.host, from: t.from_status, to: t.to_status, problem: t.problem, at: now, status: `https://legbdronbiaobhxhvgzg.supabase.co/functions/v1/api/status?host=${t.host}` }) }).catch(() => {});
    }));
  }
  const tally: Record<string, number> = {};
  for (const { r } of results) tally[r.status] = (tally[r.status] || 0) + 1;
  return Response.json({ checked: results.length, tally });
});
