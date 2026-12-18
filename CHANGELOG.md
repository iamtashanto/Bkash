# Changelog

## Server 0.1.4 and client 0.1.2

- Add the reusable local simulator export and v1.2.0-beta refresh-token support.
- Harden token lock contention, refund status, payment reconciliation, and React Native callback matching.

## 0.1.3

- Add a browser checkout preview and the `bkash-demo` local SDK command with simulated approval, decline and cancellation.

## 0.1.2 (2026-12-18)

- Add an authenticated checkout bridge for Python, Django, FastAPI, PHP, Laravel, Go and Rust, using the existing bkash-server SDK and Redis.
- Strengthen payment verification and callback handling.
- Publish integration guides and improve documentation navigation, search metadata and optional GA4.

## 0.1.1 (2026-10-29)

- Package READMEs and npm pages link to the documentation, npm and GitHub, with the developer credit.
- Website: npm and GitHub links, readable release banner, removed unproven "production-hardened" wording. The site is now indexable by search engines.
- No code changes to `bkash-server` or `bkash-client`.

## 0.1.0 (2026-10-27)

First non-alpha release of `bkash-server` and `bkash-client`. It is **not yet validated end to end against the live bKash gateway** (see the feature status in the documentation).

### Security and correctness
- `POST /create` ignores the browser's `callbackUrl` unless its origin is allowlisted; `orderId` and `payerReference` are never read from the browser.
- Unconfirmed outcomes (timeouts) are reported as `status: "unknown"` (HTTP 202), not as failures; raw internal errors are not returned; unverified webhooks get 401.
- The error table now contains all 87 published bKash codes; several descriptions were wrong.

### Features
- v2 adapter aligned with the published API (endpoints, field names, refund history, refundable-amount fields).
- Agreements (v2): create, execute, query, cancel, and payments with an agreement.
- `bkash-server` adds `/v1.2.0-beta` on bka.sh hosts. `bkash-client` `checkout()` needs no amount.

### Documentation
- New documentation site, package READMEs and a generated feature-status table.

### Known gaps
- Auth & Capture, Direct Charge, Dynamic Charging and payouts are not implemented (no public specification).
- Webhook (IPN) verification and React Native on devices are untested against real inputs.

## 0.1.0-alpha.1

First public alpha (deprecated; superseded by 0.1.0).
