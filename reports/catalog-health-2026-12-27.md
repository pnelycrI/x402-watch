# x402 catalog health: Coinbase CDP Bazaar vs PayAI Bazaar (2026-12-27)

x402 Watch tracks 5894 x402 seller hosts: the public x402 payer index plus every host in the two public discovery catalogs, Coinbase CDP Bazaar (`api.cdp.coinbase.com/platform/v2/x402/discovery/resources`) and PayAI Bazaar (`facilitator.payai.network/discovery/resources`). Each host is re-probed several times a day without paying. A catalog listing helps a buyer only if the seller still answers with a usable 402 challenge.

**Method.** We take one concrete listed resource per host (route templates are skipped) and send an unpaid GET, then POST. *Pass* means HTTP 402 with an x402 challenge (`x402Version` plus `accepts[]` with scheme, network, amount and payTo). Before a non-402 answer is counted as *fail*, it is replayed through the public Coinbase x402 validator, which sends the seller's example input. If that validator gets a valid 402, the host passes, so sellers that validate the request body before payment are not penalised. *Down* means timeouts, 429, 502–504, or a disabled hosting deployment (Vercel `x-vercel-error`). These results are host-level: a host can fail on the sampled route and still serve other routes. The two unambiguous classes are a disabled deployment and `410 Gone`, which affect every route.

> **Refresh, 2026-12-27 17:50 UTC.** After this report was first published we made three accuracy fixes, and the figures below replace the headline table:
> 1. Hosts whose catalog sample URL had gone stale were re-sampled from their live `/.well-known/x402` manifest (45 hosts).
> 2. MCP tool endpoints (`/mcp`, paid per JSON-RPC tool call) are now *untestable* rather than *failing*, because a bare HTTP probe cannot test them. This removes `mcp.xrpl-utilities.io` and `pagetext-mcp.yashil.workers.dev` from the CDP top list.
> 3. Challenges that offer several payment rails pass if any one `accepts[]` entry is usable.
>
> We also report rate-limited hosts (HTTP 429) separately: a 429 shows the host is alive but throttling our probe, not that it is broken.
>
> | Catalog | Hosts | Listings | Hosts failing or down | Listings on those hosts | Rate-limited (429), excluded |
> |---|---:|---:|---:|---:|---:|
> | Coinbase CDP Bazaar | 3734 | 58805 | **58 (1.6%)** | 209 (0.4%) | 40 hosts / 854 listings |
> | PayAI Bazaar | 2740 | 26191 | **368 (13.4%)** | 1632 (6.2%) | 36 hosts / 140 listings |
>
> The conclusion holds: a PayAI listing is about eight times as likely as a CDP listing to point at a host that does not answer with a usable 402. The class tables below are from the first run. Live per-host status is at [`/feed`](https://legbdronbiaobhxhvgzg.supabase.co/functions/v1/api/feed).

## Headline

*First run (superseded by the refresh above):*

| Catalog | Hosts | Listings | Hosts failing or down | Listings on those hosts |
|---|---:|---:|---:|---:|
| Coinbase CDP Bazaar | 3734 | 58805 | **113 (3.0%)** | 583 (1.0%) |
| PayAI Bazaar | 2740 | 26191 | **441 (16.1%)** | 2008 (7.7%) |

The catalogs overlap less than you might expect: **668 hosts are in both**, 2072 are only in PayAI, and 3066 are only in CDP. A buyer agent that reads one catalog misses most of the other.

## PayAI Bazaar: why hosts fail

| Class | Hosts | Listings |
|---|---:|---:|
| sampled route 404 | 168 | 587 |
| down (timeout/429/502-504) | 86 | 487 |
| no valid 402 | 62 | 316 |
| hosting disabled (Vercel) | 61 | 172 |
| auth runs before x402 | 29 | 85 |
| method not allowed | 17 | 150 |
| retired (410 Gone) | 16 | 206 |
| server error | 2 | 5 |

Largest affected hosts: `fastx402.tools` (154, retired (410 Gone)), `mcp.f1ow.com` (75, no valid 402), `chainray.online` (50, auth runs before x402), `market2000.xyz` (47, no valid 402), `api.syntalic.com` (46, method not allowed), `padelmaps.org` (38, method not allowed), `webinstudio-x402-mcp-gateway.thenthenthen.workers.dev` (36, sampled route 404), `nervebane.restockalarm.workers.dev` (32, down (timeout/429/502-504)), `coinlight-app.vercel.app` (31, hosting disabled (Vercel)), `solpulsedata.duckdns.org` (25, down (timeout/429/502-504)).

Full list: [`payai-catalog-failing-2026-12-27.csv`](./payai-catalog-failing-2026-12-27.csv)

## Coinbase CDP Bazaar: why hosts fail

| Class | Hosts | Listings |
|---|---:|---:|
| down (timeout/429/502-504) | 52 | 210 |
| method not allowed | 18 | 110 |
| hosting disabled (Vercel) | 18 | 70 |
| no valid 402 | 13 | 108 |
| sampled route 404 | 7 | 26 |
| server error | 3 | 12 |
| retired (410 Gone) | 1 | 39 |
| auth runs before x402 | 1 | 8 |

Largest affected hosts: `www.moneyglitch.io` (70, method not allowed), `mcp.xrpl-utilities.io` (55, no valid 402), `strawberryking.synology.me` (39, retired (410 Gone)), `nervebane.restockalarm.workers.dev` (31, down (timeout/429/502-504)), `pagetext-mcp.yashil.workers.dev` (27, no valid 402), `x402stock.xyz` (25, hosting disabled (Vercel)), `ens-resolve.restockalarm.workers.dev` (20, down (timeout/429/502-504)), `agentshield.live` (15, sampled route 404), `auto-calls.restockalarm.workers.dev` (14, down (timeout/429/502-504)), `x402-agent-api.onrender.com` (13, down (timeout/429/502-504)).

Full list: [`cdp-catalog-failing-2026-12-27.csv`](./cdp-catalog-failing-2026-12-27.csv)

## What this means

- **For catalog operators:** listings on disabled or `410` hosts can be retired automatically. x402 Watch publishes every status change at `/feed` (JSON) and per-host status at `/status?host=`. Both are free.
- **For sellers:** check your host at https://pnelycri.github.io/x402-watch/ or run the open-source checker on your whole manifest: https://github.com/pnelycrI/x402-conformance-check
- **For buyer agents:** call the method the catalog declares, and treat a 402 without a challenge, especially one carrying `x-vercel-error`, as down.

All tracked sellers right now: pass 5125, fail 348, down 201, free 196, untestable 24.

*Data: x402 Watch, 2026-12-27 ~17:25 UTC. Corrections welcome via issues.*
