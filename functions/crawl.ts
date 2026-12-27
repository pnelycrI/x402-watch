// x402 Watch crawler: probes the sellers that are most overdue and records whether each still serves a valid unpaid x402 challenge.
// Invoked by pg_cron (via pg_net) every few minutes. Uses the service role from the function env.
const SB = Deno.env.get("SUPABASE_URL")!;
const KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const H = { apikey: KEY, Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" };
const UA = "x402-watch/0.1 (+https://github.com/pnelycrI/x402-conformance-check)";

type Res = { status: string; http: number | null; method: string; v: number | null; problem: string | null; ms: number };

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
  const a = acc[0] || {};
  const miss = ["scheme", "network", "payTo"].filter((k) => !a[k]);
  if (!(a.amount || a.maxAmountRequired)) miss.push("amount");
  if (miss.length) return { ok: false, v, problem: `accepts[0] missing ${miss.join(",")}` };
  if (v === null) return { ok: false, v, problem: "x402Version missing" };
  return { ok: true, v, problem: null };
}

async function probe(url: string): Promise<Res> {
  const t0 = Date.now();
  let last: Res = { status: "down", http: null, method: "GET", v: null, problem: "unreachable", ms: 0 };
  for (const m of ["GET", "POST"]) {
    try {
      const r = await fetch(url, {
        method: m, redirect: "follow", signal: AbortSignal.timeout(9000),
        headers: { "User-Agent": UA, Accept: "application/json", ...(m === "POST" ? { "Content-Type": "application/json" } : {}) },
        body: m === "POST" ? "" : undefined,
      });
      const body = (await r.text()).slice(0, 20000);
      const ms = Date.now() - t0;
      if (r.status === 402) {
        const p = parse402(r.headers, body);
        return { status: p.ok ? "pass" : "fail", http: 402, method: m, v: p.v, problem: p.problem, ms };
      }
      if (r.status === 200) return { status: "free", http: 200, method: m, v: null, problem: "answers 200 without payment", ms };
      const st = [429, 502, 503, 504].includes(r.status) ? "down" : "fail";
      last = { status: st, http: r.status, method: m, v: null, problem: `HTTP ${r.status} instead of 402`, ms };
    } catch (e) {
      last = { status: "down", http: null, method: m, v: null, problem: String(e).slice(0, 120), ms: Date.now() - t0 };
    }
  }
  return last;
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
  const q = `${SB}/rest/v1/sellers?select=host,sample_url,checks,passes&order=last_checked.asc.nullsfirst,payers.desc&limit=${batch}`;
  const due: any[] = await (await fetch(q, { headers: H })).json();
  const now = new Date().toISOString();
  const results = await pool(due, 20, async (s) => ({ s, r: await probe(s.sample_url) }));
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
  const tally: Record<string, number> = {};
  for (const { r } of results) tally[r.status] = (tally[r.status] || 0) + 1;
  return Response.json({ checked: results.length, tally });
});
