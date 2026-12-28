# GoPlausible facilitator catalog: health check, 2026-12-28

**Source:** `GET https://facilitator.goplausible.xyz/discovery/resources`, paged at 100.

**Snapshot:**
- 2,890 listings, 2,863 unique URLs, 255 hosts.
- Mostly Algorand; 105 listings also offer Base and 24 offer Solana.

**Method:** every listing was linted offline, then its URL was probed live once, unpaid, from one location, between 08:18 and 08:27 UTC. 344 listings were flagged stale; these were re-probed at about 08:50 UTC and classified.

**Tool:** [`x402check`](https://github.com/pnelycrI/x402-conformance-check) v0.5.1, which you can run yourself:

```bash
python3 x402check.py --discovery https://facilitator.goplausible.xyz/discovery/resources --offline        # catalog lint only
python3 x402check.py --discovery https://facilitator.goplausible.xyz/discovery/resources --host your.host  # your listings, live
```

This report covers the catalog, not GoPlausible's facilitator service. A failing listing usually means the *seller's* route has moved, been retired or been switched off since it was indexed.

## Headline

| | listings | share |
|---|---:|---:|
| Listed URL answers unpaid with a usable x402 challenge | **1,943** | 67.2 % |
| …and no finding other than the Algorand network spelling (§1) | **1,670** | 57.8 % |
| …and no finding at all | 453 | 15.7 % |
| Reachable but no usable 402 (404/410/400/redirect/hosting 402) | 656 | 22.7 % |
| Not probed: unreachable or rate-limited during the probe | 283 | 9.8 % |
| Not probed: unsafe URL (rebinding, out-of-band catcher, shortener, `.invalid`) | 7 | 0.2 % |
| Real drift: the live 402 no longer offers the listed payTo/network | **74** | 2.6 % |

**Hosts:** of the 255 hosts, 86 answered every listing correctly and 98 answered none.

## Findings

### 1. Algorand network IDs that aren't CAIP-2: 2,355 listings (81 %)

x402 v2 identifies networks with CAIP-2. The [Algorand CAIP-2 profile](https://namespaces.chainagnostic.org/algorand/caip2) uses the **first 32 characters of the URL-safe genesis hash**. So does x402's own AVM package (`ALGORAND_MAINNET_CAIP2` in `typescript/packages/mechanisms/avm/src/constants.ts`):

| | canonical CAIP-2 | seen in this catalog |
|---|---|---|
| MainNet | `algorand:wGHE2Pwdvd7S12BL5FaOP20EGYesN73k` | `algorand:wGHE2Pwdvd7S12BL5FaOP20EGYesN73ktiC1qzkkit8=` |
| TestNet | `algorand:SGO1GKSzyE7IEPItTxCByw9x8FmnrCDe` | `algorand:SGO1GKSzyE7IEPItTxCByw9x8FmnrCDexi9/cOUJOiI=` |

The longer form is the raw genesis hash. It isn't a valid CAIP-2 reference: references must match `[-_a-zA-Z0-9]{1,32}`, and the raw hash is 44 characters with `/` and `=`.

**Both spellings are in use:**
- **Catalog:** the full hash appears in 2,355 listings (2,145 MainNet, 359 TestNet, some with both); the canonical form appears in 433.
- **Live 402s:** 1,227 listings on 85 hosts send the full hash; 662 send the canonical ID.
- **The two disagree:** 257 listings send the canonical ID in their live 402, while the catalog lists the full hash for the same chain, asset and payTo. These include agent402.tools (198), coil.trade (21) and api.synergybcpacific.com (16).

**Where the long form comes from:**
- GoPlausible's `@x402-avm/avm` package (2.6.1, the latest on npm) exports `ALGORAND_MAINNET_CAIP2 = "algorand:wGHE2…kit8="`, the full hash. Its README documents the canonical form.
- The upstream `@x402/avm` package (2.35.0) uses only the canonical IDs.
- The facilitator's `/supported` endpoint advertises **both** spellings for MainNet and TestNet, so **payments settle either way**. The problem is limited to matching and discovery.

**Why it matters:** clients, wallets and indexers match `network` as a string. A client configured for `algorand:wGHE2…N73k` (what the x402 SDK exports) won't see these listings or offers as the chain it supports. Cross-catalog tools see the same chain under two IDs.

**Fix:**
- **Sellers:** emit the canonical ID. If you use `@x402-avm/*` or the x402 AVM mechanism, import the exported constant instead of building the ID from the genesis hash.
- **Catalogs:** normalize to the canonical ID when indexing, and accept both spellings when matching.
- **SDK:** export the canonical constant, and keep the full-hash form only as an accepted alias.

`x402check` now flags this in catalog and live mode: "network '…kit8=' is not valid CAIP-2 … the canonical id is 'algorand:wGHE2Pwdvd7S12BL5FaOP20EGYesN73k'". It also reports spelling-only differences separately from real drift.

### 2. Retired routes still listed: 656 listings

These URLs answer, but not with a usable x402 challenge:

| response | listings | biggest hosts |
|---|---:|---|
| 404 Not Found | 319 | api.synergybcpacific.com 32, api-testnet-production-a3ec.up.railway.app 30, moltworld.xyz 22, agentgram.onrender.com 22 |
| 410 Gone | 153 | agent402.tools 125, blocksigner.org 16 |
| 400 before the 402 | 49 | algorandtracker.com 32 |
| 530 (Cloudflare origin down) | 39 | canix402-api.compx.io 28, amarok-api.compx.io 7 |
| 402 from the host, not x402 (Vercel `DEPLOYMENT_DISABLED`) | 32 | eth-avm-light-client.vercel.app 18, gateway-x402.vercel.app 9 |
| 307/308 redirect instead of a 402 | 34 | several onrender.com demos |
| 503 / 405 / other | 30 | |

**What these mean:**
- **410:** a deliberate "this route is gone". Catalogs could drop a listing after repeated 410s.
- **400 before the 402:** the server validates the body or parameters before checking payment. Agents send an empty first request to learn the price, so they never see one. See [fix: your paywall works, but catalogs see a 400](https://github.com/pnelycrI/x402-conformance-check/blob/main/docs/fix-400-before-402.md).

### 3. Real drift: 74 listings

The route still answers with a 402, but it no longer offers what the catalog lists:

| kind | listings | hosts |
|---|---:|---|
| payTo changed (same network) | 16 | whaletape.xyz 9, agent402.tools 3, example.x402.goplausible.xyz 2 |
| a listed network is no longer offered | 35 | api.callrack.xyz 10, api.validex.space 7, sikho-ai-im1v.onrender.com 7 |
| both | 23 | whaletape.xyz 23 |

Two patterns account for nearly all of it:
- **TestNet dropped:** 55 of the 58 "network no longer offered" listings are TestNet entries. They were indexed during development, and the route now takes MainNet only.
- **MainNet payTo changed:** 37 listings (14 + 23). The MainNet receiving address moved, but the catalog still shows the old one.

Clients that pay from the live 402 are unaffected. Anyone who builds a payment from the catalog entry alone gets a payment the server rejects. 12 further flagged listings couldn't be re-probed, and 1 matched again on re-probe.

### 4. Testnet-only listings: 224

219 listings are Algorand TestNet only, and 5 are Base Sepolia only. Biggest hosts: api-testnet-production-a3ec.up.railway.app 30, finality-x402.onrender.com 19, and a `trycloudflare.com` tunnel with 19.

These can't take a production payment. A catalog filter for "MainNet only" would hide them from production agents.

### 5. Descriptions over 500 characters: 113 listings

Biggest hosts: api.glianalabs.com 28, agenthub-production-8c75.up.railway.app 16, api.synergybcpacific.com 15.

This doesn't matter for GoPlausible itself. It matters if the same routes are also meant to pass Coinbase's validator or be indexed by CDP Bazaar, which reject descriptions over 500 characters.

### 6. Plain `http://` and route-template URLs: 148 listings

- **Plain `http://`:** 116 listings. Agents would send signed payment headers in clear text. Biggest hosts: x402.ondapc.com 11, moltworld.xyz 7, algo.netintel.dev 7.
- **Route templates:** 32 listings use a template (`/:id`) as the resource URL instead of a concrete example. Biggest hosts: api.synergybcpacific.com 18, api.kocalgo.io 5.

**Live examples with placeholders instead of values:** api.synergybcpacific.com 9, api.kocalgo.io 8, proofmint.app 1. On api.kocalgo.io, `":eventId"` fails the route's own `^fb-\d+$` pattern.

### 7. No `extensions.bazaar` on the live 402: 52 listings

All 52 are on algo.netintel.dev. Without an input/output description, agents can't tell how to call the route from the catalog alone.

### 8. Entries crawlers must not fetch: 8 listings

The catalog is self-reported, and it contains entries that look aimed at whoever crawls it:
- DNS-rebinding names that resolve to `127.0.0.1` and `169.254.169.254` (cloud metadata) via `*.rbndr.us`;
- an out-of-band interaction catcher;
- `tinyurl.com` shorteners;
- an `.invalid` host.

`x402check` and the [x402 Watch](https://pnelycri.github.io/x402-watch/) crawler don't probe these. **If you crawl any public x402 catalog, filter hosts before fetching, and pin the resolved IP.**

## Method and caveats

- **One probe per listing, unpaid, from one location.** Each URL gets GET, then the listed method or POST when GET doesn't return a 402. Rate-limited and timed-out hosts are counted as *not probed*, not failed.
- **"Usable x402 challenge"** means a 402 with at least one `accepts` entry that has scheme, network, asset, payTo and an amount. It doesn't test settlement.
- **Stale comparison:** each catalog `accepts` entry is matched on scheme, network, asset and payTo against the live 402. The Algorand spelling difference (§1) is reported apart from real drift (§3).
- **No pass/fail judgment of GoPlausible's service.** Catalog freshness depends on how often sellers settle and re-index.
- **Raw data:** `research/goplausible_live_2026-12-28.json` (in the x402 Watch workspace) contains every listing with its findings. Ask in an issue if you want your host's rows.

*Prepared with AI assistance by the maintainer of x402 Watch / x402check. Corrections welcome as issues on [pnelycrI/x402-watch](https://github.com/pnelycrI/x402-watch).*
