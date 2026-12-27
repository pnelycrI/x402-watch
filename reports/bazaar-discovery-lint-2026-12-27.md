# Bazaar discovery lint: 2026-12-27

**Scope:** every x402 seller that returned a valid unpaid 402 on the x402 Watch crawl (5,300 hosts from the CDP Bazaar, PayAI and seed indexes). Each challenge was parsed and linted offline with `x402check` v0.3.1 (`lint_bazaar`). The lint checks for the failures that Coinbase's public validator (`POST https://api.cdp.coinbase.com/platform/v2/x402/validate`) reports as **"invalid discovery configuration"**. The top findings were then confirmed against that validator one host at a time, using each route's declared method.

## Headline

**431 of 5,300 working paywalls (8%)** ship discovery metadata that Coinbase's Bazaar validator rejects, or that is too thin to describe the route at all. The payment side is fine on all of them: buyers can pay. The problem is that crawlers and agents can't validate or describe the route, so a re-crawl can drop or freeze the listing. PayAI also validates `info` against `schema`, and silently skips routes whose example fails.

| Finding | Hosts | Validator message |
|---|---:|---|
| No `extensions.bazaar` block | 171 | `has_bazaar_extension` / "no bazaar discovery extension found" |
| `info.input.method` missing | 95 | `bazaar.info.input.method: Missing info.input.method, required for HTTP resources` |
| `resource.description` over 500 chars | 68 | `resource.description: maximum string length is 500` |
| Example fails its own schema (required field, enum, pattern) | 64 | `v2 discovery extension validation failed: [(root).… is required]` |
| Route placeholders as example values (`":id"`, `"{wallet}"`) | 31 | pathParams pattern/enum failures on replay |

## What it looks like (CDP-confirmed, anonymised by category)

- **A fleet of 88 services on one template**, all missing `info.input.method`. A one-field fix in the shared middleware covers the whole fleet.
- **Wallet-simulation API:** example body `{}`, but the schema requires `transaction` and `address`. The route is not indexed.
- **Market-data API:** pathParams examples are `":multiplier"` and `":direction"`, which fail its own `^[0-9]+$` pattern and its `gainers|losers` enum.
- **Several high-traffic routes** where the 402's `resource.description` runs 675 to 4,569 characters (tool lists or licence text inlined).
- **Output example** `{"code":0,"status":"ok"}` against a schema that requires `data`.
- **Output schema written as the response body** instead of the `{type, example}` wrapper.

All affected sellers with a reachable contact were sent the exact diff privately before this report.

## Fixes (each is one line)

1. Always send `extensions.bazaar` with `info.input` (`type`, `method`, and example `queryParams`/`body`) plus `schema`.
2. Put the HTTP method in `info.input.method`.
3. Keep `resource.description` to 500 characters or fewer. Move tool lists and licence text into `info` or your docs.
4. Make examples pass your own schema, and use stable real values, not `":id"`.
5. Re-check on every deploy: `python3 x402check.py --manifest https://your.host/.well-known/x402 --cdp fail`

**Tool:** https://github.com/pnelycrI/x402-conformance-check (MIT). See its "Bazaar discovery lint (offline)" section.
**Live board:** https://pnelycri.github.io/x402-watch/. Lint findings show as "free fix →" on each seller.
