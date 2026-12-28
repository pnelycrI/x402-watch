# The busiest x402 routes in Coinbase's Bazaar: do they serve a valid unpaid 402? (2026-12-28)

Coinbase's discovery API (`/platform/v2/x402/discovery/resources`) now returns a `quality` object on every listing: `l30DaysUniquePayers`, `l30DaysTotalCalls` and `lastCalledAt`. That gives payer data per route, not just per host. This note uses it to answer one question: of the routes buyers actually pay for, how many still answer an unpaid request with a usable x402 challenge?

## Catalog snapshot (pulled 2026-12-28 about 09:45 UTC)

| | |
|---|---|
| Listings | 58,926 on 3,703 hosts |
| Listings with ≥1 unique payer (30 days) | 58,772 (Bazaar inclusion follows a settlement) |
| Called in the last 24 h | 4,539 |
| ≥10 unique payers | **424 routes on 200 hosts** |
| ≥50 / ≥100 unique payers | 84 / 36 |
| Network of the 424 | Base 415, Solana 7, legacy `base` alias 1, BNB 1 |
| Declared method | GET 301, POST 123 |

## Live result for the 424 routes with ≥10 payers

Each route was probed once, unpaid, with [x402check](https://github.com/pnelycrI/x402-conformance-check) (GET then POST). Failures were re-checked with Coinbase's public validator (`/platform/v2/x402/validate`), using the method the listing declares.

**417 of 424 (98.3%) return a valid x402 challenge.** 358 answer the first request with a 402. 59 need the declared method: the other method gets a 405, 404 or a 200 info page.

| Route (payers, 30 d) | Unpaid result | Coinbase validator | Reading |
|---|---|---|---|
| laso.finance `/get-card` (49) | 400 `amount_required` | rejects (400 instead of 402) | Price depends on `?amount=`; the 400 names the missing input. A design choice: settlement still indexes it. |
| x402.dtelecom.org `/v1/credits/purchase` (26) | 400 on an empty POST | rejects | Validates the body before payment. |
| api.surplusintelligence.ai `/v1/chat/completions` (23) | 400 on an empty POST | rejects | Validates the body before payment. |
| charterhome.dev `/v1/rent` (16) | 415 on an empty POST | **valid** | Fine: the validator replays the example body. |
| twitr.sh `/api/tools/x_read` (13) | Vercel `DEPLOYMENT_DISABLED` | n/a | Hosting is off. Its 402 is Vercel's billing page, not x402. |
| x402-paid-api.vercel.app `/random` (13) | Vercel `DEPLOYMENT_DISABLED` | n/a | Hosting is off. |
| api.getanyapi.com `/v1/run/twitter.search` (12) | 401 / 400 | n/a | Auth or validation before payment. |

So among routes with real traffic, conformance isn't the problem it is in the long tail: the earlier [catalog-wide sweep](catalog-health-2026-12-27.md) found most failures in listings with no recent calls. Two of the seven are disabled deployments that still have paying history. For "validate before 402" sellers, the fix is in [fix-400-before-402](https://github.com/pnelycrI/x402-conformance-check/blob/main/docs/fix-400-before-402.md).

## A caveat on "unique payers"

`l30DaysUniquePayers` is not the same as demand.

- The two highest counts in the catalog (10,206 and 9,989, both on one host's `send-native`/`send-token` routes) have **calls = payers**: one paid call per wallet.
- Among the 424 routes, 75 have a calls/payers ratio ≤ 1.05. Together they hold 23,156 of the 42,500 summed payers (54%).
- At the other end, 25 routes average ≥200 calls per payer: a few wallets calling constantly, typical of agents and dashboards.
- The median route has 17 payers and 2.8 calls per payer.

If you rank sellers by payers (we do on the [x402 Watch board](https://pnelycri.github.io/x402-watch/)), a ratio near 1.0 across thousands of wallets is worth a second look before you read it as organic demand.

## Reproduce

```bash
# the whole sweep (x402check >= 0.5.3 filters while paging; the full catalog is about 200 MB of JSON)
python3 x402check.py --discovery https://api.cdp.coinbase.com/platform/v2/x402/discovery/resources --min-payers 10 --workers 8
# one route, with Coinbase's validator
python3 x402check.py --url https://laso.finance/get-card --cdp all
```

Data: [`data/cdp_top424_live_2026-12-28.json`](data/cdp_top424_live_2026-12-28.json) (424 rows: route, payers, calls, last call, live result). Board and per-host status API: https://pnelycri.github.io/x402-watch/
