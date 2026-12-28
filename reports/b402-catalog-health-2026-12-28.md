# Binance B402 Bazaar: catalog health, 2026-12-28

The [B402 Bazaar](https://developers.binance.com/docs/onchainpay-x402/b402-bazaar) is Binance's x402 facilitator and discovery catalog for BNB Chain (eip155:56). This report covers every listing in its public API: **1,015 listings, 93 hostnames, 12 payTo addresses**. The listings' `lastUpdated` dates run from 2026-06-23 to 2026-12-25.

Tool: [`x402check --b402`](https://github.com/pnelycrI/x402-conformance-check) v0.4.0 (stdlib Python, MIT). It checks every catalog entry offline, then sends one unpaid probe to each listed URL. Coinbase's validator doesn't cover eip155:56, so this is the only automated conformance view of B402 we know of.

```bash
python3 x402check.py --b402 --workers 8 --json b402.json
```

## Headline

| | listings | share |
|---|---:|---:|
| Listed URL answers unpaid with a usable x402 challenge | **984** | 96.9 % |
| …and no catalog or discovery finding at all | **725** | 71.4 % |
| Unreachable (timeout / DNS / loopback) | 18 | 1.8 % |
| Reachable but no 402 (404, or 400 before the 402) | 3 | 0.3 % |
| MCP listings (paid per tool call over JSON-RPC, not probed) | 10 | 1.0 % |
| Stale: live 402 no longer offers the catalog's scheme/network/asset/payTo | **0** | 0 % |

**The catalog is extremely concentrated.** A single payTo (`0x50ab…12fc`, The Aslan Group LLC's `*.theaslangroupllc.com` "pulse" family, 78 subdomains) owns **943 of the 1,015 listings (93 %)**. The other 72 listings belong to 11 merchants, including Nansen, CoinMarketCap, Xona, ChainHelix, HyreAgent and Syraa. Treat any headline B402 number mainly as a statement about one seller.

The payment layer is in good shape. Every reachable listing still offers exactly what the catalog says (zero stale entries), and settlement data matches the live 402s. Most problems are **discovery metadata**: what an agent sees when it searches or tries to call the route.

## Findings

### 1. Input examples missing required parameters: 181 listings, one merchant

On 181 pulse routes (35 subdomains), the live 402's `extensions.bazaar.info.input` example leaves out query parameters that the route's own `schema` marks as `required`. For example, `edupulse…/api/exam/grade` requires `exam`, `question` and `response`, but the example only sends `exam`.

This matters beyond B402. The same 402s also offer USDC on Base, and **Coinbase's validator rejects them for exactly this reason**:

```
POST api.cdp.coinbase.com/platform/v2/x402/validate  {"resource":"https://edupulse.theaslangroupllc.com/api/exam/grade","method":"GET"}
→ valid: false
  parse: v2 discovery extension validation failed:
         (root).input.queryParams: question is required
         (root).input.queryParams: response is required
  index: null   (not in the CDP Bazaar)
```

A sibling route with a complete example (`macropulse…/api/calendar`) returns `valid: true`, and CDP has it indexed. The fix is a one-line change in the route builder: fill every `required` key in `info.input.queryParams`. Then those routes become eligible for the CDP Bazaar as well as B402.

### 2. No description: 66 listings

B402 treats `description` as optional and falls back to the resource URL, so catalog search has no words to match. Affected: pulse family 53, Nansen 7, CoinMarketCap 4, Syraa 2.

Fix: put `description` in the bazaar blob you attach to the settle:

```json
"extensions": { "bazaar": { "info": { … }, "schema": { … }, "description": "Smart-money netflow by token, 24h/7d/30d" } }
```

### 3. No `extensions.bazaar` on the live 402: 16 listings

These routes were indexed through a settle that carried a blob, but their unpaid 402 has no discovery block. An agent that reads the 402 therefore learns the price but not how to call the route. Affected: HyreAgent 11, CoinMarketCap 4, BortAgent 1.

### 4. Lower-case asset address: 17 listings

USD1 is listed as `0x8d0d000e…` (no EIP-55 checksum) instead of `0x8d0D000Ee44948FC98c9B98A4FA4921476f08B0d`. Clients that compare addresses as strings see two different tokens. Affected: HyreAgent 11, Nansen 6.

### 5. Dev URLs and plain HTTP in the catalog: 6 listings

- `http://127.0.0.1:8402/v1/flap/status` and `http://localhost:4173/x402/league?stock=SPY` were indexed from development settles. B402 indexes whatever `resource` the settle carries, so test against the facilitator with your production URL, or without a bazaar blob.
- 4 listings use plain `http://`: newbeebnb.cn 3, Syraa 1.

### 6. Dead or unreachable: 21 listings

- newbeebnb (`api.newbeebnb.cn`, `newbeebnb.cn`): 14 listings, timing out since at least 2026-12-27.
- `stockyardbnb.duckdns.org` and `dev.cournot.ai`: unreachable.
- `pro.cournot.ai/intelligence/v1/probability`: 404 on GET and POST.
- BortAgent: 2 chat-completion routes return 400 (validation) before the 402.

B402 has no visible de-listing, so these stay in search results.

## Asset and scheme mix

- Every listing is on eip155:56.
- **Accepts entries (1,027 across 1,015 listings; 4 listings offer more than one):** `eip3009` 991, `permit2-exact` 36. No `permit2-upto`.
- **Assets:** USD1 967 (17 of them lower-case), USDT 30, U 27, USDC 3.
- **Typical price:** 0.05–0.25 USD1 per call. The most common price is 0.10 USD1.

## Method and caveats

- **Catalog source:** `GET https://www.binance.com/bapi/ramp/v1/public/ramp/b402/bazaar/resources` (pages of 100). Per-merchant view: `/bazaar/merchant?payTo=` returns `data.resources`.
- **Probe:** one unpaid GET, then an empty POST. No payment headers, no request bodies, 8 workers.
- **Stale check:** B402 records the *transfer method* (`eip3009`, `permit2-exact`, `permit2-upto`) where a 402 carries the x402 *scheme*. The check therefore compares `eip3009`/`permit2-exact` against `exact`, and `permit2-upto` against `upto`, along with network, asset and payTo.
- **Discovery lint:** the same offline rules that x402check applies to CDP sellers. On the sampled routes, the CDP validator agreed with it.
- **Limits:** a single run from one region. Timeouts can be transient; we re-ran the full sweep twice with the same result. MCP listings aren't probed.

Raw results: run the command above (≈90 s for the whole catalog).

---
*x402 Watch · [board](https://pnelycri.github.io/x402-watch/) · tool: [x402-conformance-check](https://github.com/pnelycrI/x402-conformance-check)*
