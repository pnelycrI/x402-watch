# PayAI facilitator catalog: listing-level check, 2026-12-28

**Source:** `GET https://facilitator.payai.network/discovery/resources`.

**Snapshot:** 26,426 listings on 2,758 hosts. 269 are MCP listings, and 1,709 are x402 v1.

This follows the [host-level report of 2026-12-27](catalog-health-2026-12-27.md) and adds two things:
- an offline lint of **every** listing;
- a live probe of a **stratified sample**: up to 3 random distinct URLs per host, 5,158 URLs in total, probed unpaid between 08:45 and 09:00 UTC.

**Tool:** [`x402check`](https://github.com/pnelycrI/x402-conformance-check) v0.5.2:

```bash
python3 x402check.py --discovery https://facilitator.payai.network/discovery/resources --offline            # all listings, lint only
python3 x402check.py --discovery https://facilitator.payai.network/discovery/resources --host your.host     # your listings, live
```

The sample is per host, not per listing. A host with 1,000 listings counts the same as a host with 1, so the live percentages describe *hosts' routes*, not catalog rows.

## Headline

| | count | share |
|---|---:|---:|
| Listings with no catalog finding (offline, all 26,426) | **22,346** | 84.6 % |
| Sampled URLs answering unpaid with a usable x402 challenge | **4,332 / 5,158** | 84.0 % |
| Hosts where every sampled URL works | 2,280 / 2,758 | 82.7 % |
| Hosts where no sampled URL works (reachable, but no usable 402) | 352 | 12.8 % |
| Hosts unreachable during the probe | 55 | 2.0 % |
| Sampled URLs whose live payTo differs from the catalog | **215** (114 hosts) | 4.2 % |

**Comparison with 12-27:** the host-level report found 16.1 % of PayAI Bazaar hosts failing or down. Today the figure is 14.8 % (12.8 + 2.0), using a different method and a larger host set.

## Catalog findings (offline, every listing)

| finding | listings | hosts | biggest hosts |
|---|---:|---:|---|
| x402 v1 listing with v1 network names (`base`, `solana`) | 1,709 | 242 | x402.asrai.me 318, mpp.hyreagent.fun 176, exchangerebel.com 139 |
| No description | 1,586 | 224 | api.x402node.dev 477, x402.aurelianflo.com 178, www.cloudworldmodel.ai 59 |
| Description over 500 characters (CDP validator limit) | 839 | 165 | agents.writerslogic.com 205, veriton-pay402.vercel.app 85 |
| Plain `http://` URL | 689 | 147 | x402.asrai.me 318, apiv2.laevitas.ch 24, api.syraa.fun 19 |
| URL crawlers must not fetch (`is.gd`, `oast.live`, `webhook.site`) | 5 | 3 | |
| Algorand ID that isn't CAIP-2 (full genesis hash; see the [GoPlausible report §1](goplausible-catalog-health-2026-12-28.md)) | 2 | 2 | |

**A false lead, corrected:** a first pass counted about 2,200 "duplicate accepts entries". On inspection, these are the same price offered over **two transfer methods** (EIP-3009 and Permit2), with different `extra` and timeouts. That's legitimate. With an exact-copy check, the count is 0.

## Live findings (sample)

| response | sampled URLs |
|---|---:|
| usable x402 challenge | 4,332 |
| 404 | 284 |
| 400 before the 402 | 71 |
| 410 Gone | 54 |
| redirect (307/308) instead of a 402 | 56 |
| hosting 402, not x402 (Vercel `DEPLOYMENT_DISABLED`) | 52 |
| 405 (method) | 44 |
| 401/403 (auth or WAF in front of the paywall) | 48 |
| 5xx / 530 | 26 |
| other 4xx (409/415/422/429) | 11 |
| unreachable or timed out | 132 |
| MCP, not probed / unsafe URL, not probed | 34 / 5 |
| 402 without a usable `accepts` | 9 |

**Two of these are fixable on the seller side:**
- **400 before the 402:** a route that validates input before payment never shows an agent its price. See [the fix](https://github.com/pnelycrI/x402-conformance-check/blob/main/docs/fix-400-before-402.md).
- **401/403 behind a WAF:** usually a bot rule on the CDN that also blocks paying agents.

### payTo drift: 215 sampled URLs on 114 hosts

The route still answers with a 402 on the same network and asset, but to a **different payTo** from the one the catalog lists.

**It isn't per-request rotation:** each of the 114 hosts returned the same payTo on two consecutive probes. The changes are clustered:
- One operator moved 19 `*.traefik.me` services from `0x1E7E…2231` to `0x0DabD3…EAdB` after 2026-12-16.
- Another moved 6 `workers.dev` services from `0x222b…0726` to `0xe83C…644a`, adding a Solana address at the same time.

**Who it affects:** clients that pay from the live 402 are unaffected. Anything that **trusts the catalog's payTo**, such as reputation, revenue analytics or allow-lists, attributes payments to a stale address until the route settles again and gets re-indexed.

**Other drift:**
- 101 flagged listings differed only in spelling (a v1 alias vs CAIP-2), not in substance.
- 17 had a listed network the route no longer offers.
- 3 had a different asset.

## Suggestions for catalog operators

These are cheap and would make the catalog more trustworthy for agents:
1. **Expire on 410.** Drop a listing after two 410s a day apart.
2. **Re-read payTo from the live 402** when re-indexing, or show "last settled to" next to the listed payTo.
3. **Normalize network IDs** (v1 aliases and Algorand's full genesis hash) to CAIP-2 at ingest.
4. **Reject private, rebinding and shortener hosts at ingest.** These are already present in several public catalogs.

## Method and caveats

- **Offline lint** covers every listing. **Live probes** cover a seeded random sample: up to 3 distinct URLs per host, one probe each from one location. A route is "usable" when it returns a 402 with at least one complete `accepts` entry. Settlement isn't tested.
- **Drift:** each flagged listing was re-probed once to separate spelling from substance. Each payTo-drift host was probed twice more to rule out rotation.
- **Raw data** is in the x402 Watch workspace (`research/payai/`). Ask in an issue if you want your host's rows.

*Prepared with AI assistance by the maintainer of x402 Watch / x402check. Corrections welcome as issues on [pnelycrI/x402-watch](https://github.com/pnelycrI/x402-watch).*
