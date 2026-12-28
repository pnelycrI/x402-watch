# x402 Watch

**Live conformance board for the x402 economy:** https://pnelycri.github.io/x402-watch/

Every known x402 seller (about 5,900 hosts: the public x402 payer index plus the full Coinbase CDP Bazaar and PayAI Bazaar catalogs) is probed around the clock, the way agents and indexes see it. An unpaid request must return a usable `402` challenge, and many don't. When that breaks, buyers never see a price and Bazaar-style indexes drop the route.

## Free

- **Status API:** `GET https://legbdronbiaobhxhvgzg.supabase.co/functions/v1/api/status?host=api.example.com`
  Returns the latest verdict, problem, conformance uptime % and the last 30 checks.
- **Badge:** `![x402](https://legbdronbiaobhxhvgzg.supabase.co/functions/v1/api/badge?host=api.example.com)`
- **Open data:** sellers and checks are readable through the public REST endpoint (see `site/index.html`).

## Paid over x402: $0.01 USDC on Base

`GET https://legbdronbiaobhxhvgzg.supabase.co/functions/v1/api/check?url=<resource or /.well-known/x402 URL>`

This is a deep check of a resource or a whole manifest (up to 80 routes). You get a per-route verdict, fix hints, and Coinbase's Bazaar-validator verdict for failing routes. It's a standard x402 v2 `exact` payment, settled through the PayAI facilitator, so any x402 client can pay it. The endpoint itself passes Coinbase's x402 validator.

## How it works

- Supabase Postgres stores `sellers` and `checks`. `pg_cron` calls the `crawl` edge function every 5 minutes, which probes the 60 most overdue sellers (GET, then POST with an empty body).
- The verdict rules match the open-source CLI and GitHub Action: [pnelycrI/x402-conformance-check](https://github.com/pnelycrI/x402-conformance-check).
- Source: `functions/crawl.ts`, `functions/api.ts`, `site/index.html`.

Wrong result for your host? Open an issue and it gets fixed within a day.

## Reports

- [x402 catalog health: Coinbase CDP Bazaar vs PayAI Bazaar (2026-12-27)](reports/catalog-health-2026-12-27.md): 16.1% of PayAI Bazaar hosts and 3.0% of CDP Bazaar hosts fail or are down, plus a per-host CSV for each catalog.
- [Binance B402 Bazaar catalog health (2026-12-28)](reports/b402-catalog-health-2026-12-28.md): 984/1,015 listings answer with a usable challenge; 181 have input examples missing required params.
- [GoPlausible facilitator catalog health (2026-12-28)](reports/goplausible-catalog-health-2026-12-28.md): 1,943/2,890 listings answer with a usable challenge; 81% list Algorand under a non-CAIP-2 network ID; 74 show real payTo/network drift.
- [PayAI facilitator catalog, listing-level (2026-12-28)](reports/payai-catalog-listings-2026-12-28.md): 84.6% of 26,426 listings lint-clean; 84.0% of a 5,158-URL per-host sample answer with a usable challenge; 114 hosts' live payTo differs from the catalog.
- [Busiest CDP Bazaar routes (2026-12-28)](reports/cdp-top-routes-2026-12-28.md): 417 of the 424 routes with ≥10 unique payers in 30 days serve a valid unpaid 402. Includes a caveat on reading `l30DaysUniquePayers` (75 routes show exactly one call per payer).
