---
title: bKash integration by language
description: Integrate bKash hosted checkout with JavaScript, TypeScript, Python, Django, FastAPI, PHP, Laravel, Go or Rust. Setup, version selection and verification.
section: Start here
order: 3
---

# bKash integration by language

[Try a payment demo without sandbox](../demo/) before configuring merchant credentials.

Use the TypeScript SDK directly from Node.js. Python, Django, FastAPI, PHP, Laravel, Go and Rust packages connect to a payment bridge you run with Node.js and Redis. The bridge keeps the merchant credentials, provider protocol and verification in one place.

| Stack | Gateway connection |
| --- | --- |
| [JavaScript / TypeScript](../getting-started/) | Direct from Node.js |
| [Python](https://github.com/iamtashanto/bkash-python) | Private bridge |
| [Django](https://github.com/iamtashanto/bkash-django) | Private bridge |
| [FastAPI](https://github.com/iamtashanto/bkash-fastapi) | Private bridge |
| [PHP](https://github.com/iamtashanto/bkash-php) | Private bridge |
| [Laravel](https://github.com/iamtashanto/bkash-laravel) | Private bridge |
| [Go SDK](https://github.com/iamtashanto/bkash-go) | Private bridge |
| [Rust](https://github.com/iamtashanto/bkash-rust) | Private bridge |

## Gateway API versions

| Version | Checkout flow | Verification evidence |
| --- | --- | --- |
| `v1.2.0-beta` | Tokenized checkout | Existing adapter and SDK test suite |
| `v2` | Tokenized checkout and payment with an existing agreement | Adapter covered by fixtures. Confirm the endpoint and credentials in your merchant sandbox. |

The bridge HTTP routes use `/v1` regardless of the gateway version. See the [feature status](../status/) for gateway validation and use your merchant onboarding documents for URLs and credentials.

## Run the payment bridge

Prepare a current Node.js LTS runtime and a Redis instance. Run one bridge per merchant configuration and gateway version. Keep Redis on a private network with authentication and TLS when it crosses hosts.

From your bridge deployment directory, install the published server package and Redis client.

```sh
npm install bkash-server@0.1.4 ioredis@5
cp node_modules/bkash-server/bridge/env.example .env.bridge
# Fill .env.bridge with the merchant settings below.
node --env-file=.env.bridge node_modules/bkash-server/bridge/start.mjs
```

You can also build it from the [source repository](https://github.com/iamtashanto/Bkash). Install the workspace dependencies with `pnpm install --frozen-lockfile`, then run `pnpm --filter bkash-server build`. The entry point and example configuration are in `packages/bkash-server/bridge/`.

Create `.env.bridge` locally or supply the following settings through your process manager.

| Variable | Value |
| --- | --- |
| `BRIDGE_TOKEN` | A random server-to-server credential. Generate one with `openssl rand -hex 32`. |
| `BRIDGE_NAMESPACE` | Unique Redis namespace for this merchant and environment, such as `shop-sandbox`. |
| `REDIS_URL` | Private Redis connection URL. |
| `BKASH_BASE_URL` | Gateway URL from your merchant onboarding material. |
| `BKASH_CALLBACK_URL` | Fixed HTTPS URL handled by your merchant backend. |
| `BKASH_API_VERSION` | `v1.2.0-beta` or `v2` |
| `BKASH_APP_KEY`, `BKASH_APP_SECRET`, `BKASH_USERNAME`, `BKASH_PASSWORD` | Credentials from your merchant account |
| `BRIDGE_HOST`, `BRIDGE_PORT` | Optional bind address and port. Default `127.0.0.1:8787`. |

Set `BKASH_BRIDGE_URL` and `BKASH_BRIDGE_TOKEN` in your application's server runtime. If the bridge is on a different host, terminate HTTPS at a private reverse proxy. The bridge accepts requests from your application. Point the provider callback to your own backend.

## Create and verify a checkout

1. Load an order from your database after authorizing the customer. Send its ID and amount as a BDT decimal string such as `"125.00"`.
2. Save the returned payment ID against the order before redirecting to the provider's hosted checkout URL.
3. The gateway returns the customer to your configured callback. Treat callback fields as untrusted. Match the callback reference (`paymentID` or `paymentId`) to your saved payment ID and call verify with that saved ID.
4. Fulfill only when the bridge returns `paid: true` and the payment ID, order ID, BDT amount and currency match your order. Record fulfillment exactly once in your database.

Use `options.payerReference` for checkout or `options.agreementId` for payment with an existing merchant agreement on v2. Aggregator merchants may also pass `subMerchantName` and `merchantAssociationInfo`. Use the TypeScript API for agreement creation and refund operations.

On an uncertain result, call `reconcile` to query the stored payment without trying to execute it. If the customer returns successfully and the payment still needs execution, use `verify`. Redis stores checkout sessions for a limited time. Keep the order and payment reference in your own database and preserve the merchant environment and gateway version associated with it. Do not retry create automatically after a timeout.

## Bridge HTTP contract

| Operation | JSON payload | Response |
| --- | --- | --- |
| `POST /v1/payments/create` | `orderId`, `amount`, optional `options` | HTTP 201 with `paymentId`, `orderId` and `redirectUrl` |
| `POST /v1/payments/verify` | `paymentId` | HTTP 200 with `paymentId`, `orderId`, `amount`, `currency`, `paid`, `status` and optional `transactionId` |
| `POST /v1/payments/reconcile` | `paymentId` | Same shape as verify |

Send `Content-Type: application/json` and `Authorization: Bearer <BRIDGE_TOKEN>`. A non-2xx response contains a machine-readable `error` value. HTTP 404 means the reference was unavailable in this bridge. HTTP 502 means the bridge could not confirm a result. It does not confirm a failed payment.
