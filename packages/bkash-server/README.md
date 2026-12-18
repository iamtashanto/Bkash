# bkash-server

[Try a bKash payment without sandbox](https://bkash-sdk.tashanto.com/docs/demo/)

Run the local SDK demo with `npx --yes --package=bkash-server@0.1.3 bkash-demo`. It runs with a simulated gateway and needs no merchant credentials or Redis.


Type-safe server SDK for accepting [bKash](https://www.bkash.com) payments with the **Tokenized Checkout** API (v1.2.0-beta and v2) from Node.js.

[![CI](https://github.com/iamtashanto/Bkash/actions/workflows/ci.yml/badge.svg)](https://github.com/iamtashanto/Bkash/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/bkash-server)](https://www.npmjs.com/package/bkash-server)
[![license](https://img.shields.io/npm/l/bkash-server)](https://github.com/iamtashanto/Bkash/blob/main/LICENSE)

> **Unofficial.** Not affiliated with, endorsed by, or sponsored by bKash Limited. "bKash" is a trademark of bKash Limited.

**Documentation:** <https://bkash-sdk.tashanto.com/docs/> · **Issues:** <https://github.com/iamtashanto/Bkash/issues> · **Changelog:** <https://github.com/iamtashanto/Bkash/releases>

## Why

- **The server decides the price.** The HTTP handler ignores amounts, invoices and callback URLs sent by the browser.
- **Verified payments.** A payment is only confirmed if bKash's result matches the amount, currency and invoice you expected.
- **Honest outcomes.** Timeouts and error 2062 are reconciled with Query Payment; anything still uncertain is reported as `unknown`, never as `failed`.
- **Token limit safe.** bKash allows two Grant/Refresh Token calls per hour. One shared token (memory, Redis or Upstash) and a refresh lock keep every process inside it.
- **Zero runtime dependencies**, ESM and CommonJS, full types.

## Install

```bash
npm install bkash-server
```

Requires Node.js 18 or newer (CI runs 18, 20 and 22). Cloudflare Workers, Vercel Edge, Deno and Bun are not tested.

## Quickstart

```ts
import express from 'express';
import { BkashServer } from 'bkash-server';
import { createExpressHandler } from 'bkash-server/frameworks';

const app = express();
const bkash = new BkashServer({
  apiVersion: 'v1.2.0-beta', // or 'v2'
  appKey: process.env.BKASH_APP_KEY!,
  appSecret: process.env.BKASH_APP_SECRET!,
  username: process.env.BKASH_USERNAME!,
  password: process.env.BKASH_PASSWORD!,
  baseUrl: process.env.BKASH_BASE_URL!, // https://tokenized.sandbox.bka.sh
});

app.use('/api/bkash', createExpressHandler(bkash, {
  resolveOrder: async () => ({ amount: 1550, currency: 'BDT', invoiceNumber: 'INV_1001' }),
}));
app.listen(3000);
```

Pair it with [`bkash-client`](https://www.npmjs.com/package/bkash-client) in the browser or app.

## What is supported

<!-- status:start -->
<!-- Generated from website/src/data/status.json. Do not edit by hand. -->
| Feature | Status | Evidence |
| --- | --- | --- |
| Tokenized Checkout v1.2.0-beta | Beta | automated tests against a local mock; live sandbox create+query run on 2026-10-27 (execute needs a customer PIN and is NOT TESTED live) |
| Tokenized Checkout v2 | Experimental | automated tests against a strict mock of the documented paths and fields; NOT TESTED against the live v2 sandbox |
| Token cache, refresh and lock | Beta | automated tests for refresh request shape, lease contention and single-flight; real Redis tests run in CI |
| Amount and invoice verification | Beta | automated tests |
| Timeout and 2062 reconciliation | Beta | automated tests for timeouts, connection failures, code 2062, unavailable status queries and mismatched payment references |
| Web-standard HTTP handler | Beta | automated tests: tampering, allowlist, error mapping |
| Documented error-code table | Stable | automated tests compare the table with the published codes |
| Agreements (tokenized, v2) | Experimental | automated tests against a strict mock; NOT TESTED live. Not available with apiVersion v1.2.0-beta. |
| Refund and refund status | Experimental | strict mock tests for confirmed refunds; rejects missing or mismatched refund records; gateway UAT pending |
| Search transaction | Beta | automated tests |
| IPN / webhook (AWS SNS) verification | Experimental | automated tests with generated keys; NOT TESTED with a real bKash notification |
| Auth & Capture | Planned | Requires a verified merchant API contract for the supported checkout profile |
| Direct Charge / Linked Apps | Planned | Requires a verified merchant API contract for the supported checkout profile |
| Dynamic Charging | Planned | Requires a verified merchant API contract for the supported checkout profile |
| Disbursement, B2B and M2M payouts | Planned | Requires a verified merchant API contract for the supported checkout profile |
| Express adapter | Beta | tests inside real Express (with and without a body parser): server price used, browser callbackUrl ignored, unknown routes 404 |
| Next.js route handler | Beta | tests: route handler answers /create with the web-standard Request and Response |
| Fastify, Hono and Koa adapters | Beta | tests inside real Fastify, Hono and Koa |
| Remix, SvelteKit and Astro adapters | Beta | tests with the web-standard Request and Response these frameworks pass |
| Local bKash simulator and demo | Beta | both API versions tested with approval, decline and cancellation; no merchant account required |
<!-- status:end -->

## Entry points

| Import | Contents |
| --- | --- |
| `bkash-server` | `BkashServer`, handler, errors, memory and Upstash stores |
| `bkash-server/frameworks` | Express, Next.js, Fastify, Hono, Koa, Remix, SvelteKit, Astro adapters |
| `bkash-server/redis` | `RedisTokenStore`, `RedisSessionStore` |
| `bkash-server/webhook` | IPN (AWS SNS) verifier. Needs `node:crypto`. Experimental |

## Security

Read the [security guide and production checklist](https://bkash-sdk.tashanto.com/docs/security/) before going live. Report vulnerabilities privately through GitHub's "Report a vulnerability" form, not in public issues.

## License

MIT

---

Developed by [TA Shanto](https://tashanto.com) · [npm](https://www.npmjs.com/package/bkash-server) · [GitHub](https://github.com/iamtashanto/Bkash)
