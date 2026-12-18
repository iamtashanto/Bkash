---
title: Try the bKash payment demo without sandbox
description: Run a simulated bKash checkout in your browser or use the local SDK demo without real payments, credentials or Redis.
section: Start here
order: 2
---

# Try a bKash payment without sandbox

[Open the interactive browser demo](../../assets/demo/index.html). Set a BDT amount, create a checkout, and try approval, decline or cancellation. This browser preview illustrates the flow entirely on the page.

## Run the actual SDK locally

Use Node.js 22 or later and run the demo bundled with the server package.

```sh
npx --yes --package=bkash-server@0.1.4 bkash-demo
```

Open the localhost URL printed in your terminal. The local demo uses the real server SDK against a simulated gateway, keeps payment sessions in memory and requires no provider sandbox credentials, Redis or wallet. Everything resets when you stop the process with Ctrl+C.

Add `--api-version v2` to run the bKash Tokenized Checkout v2 adapter. The default is `v1.2.0-beta`.

You can also run the same demo from the GitHub release archive.

```sh
npx --yes --package=https://github.com/iamtashanto/Bkash/releases/download/v0.1.4/bkash-server-0.1.4.tgz bkash-demo
```

The default port is 8787. Pass `--port 9000` for a different port, or `--port 0` to pick a free port.

## Try your language SDK against the demo

1. Install the package for your language from the [integration guide](../integrations/).
2. Use the `BKASH_BRIDGE_URL` and `BKASH_BRIDGE_TOKEN` printed by the demo in your application. The demo serves the same create, verify and reconcile endpoints as the merchant bridge.
3. Create an order with a unique ID and a BDT decimal amount. Visit the returned local checkout URL to select an outcome.
4. Verify the saved reference. Approved payments can return `paid: true` in this simulator; use the result only in local development and tests.

The local demo is loopback-only and does not contact the provider. Use the merchant sandbox and the [going-live guide](../going-live/) for real gateway compatibility.

## Start the simulator in automated tests

Use the fixture directly when your test runner needs to select the outcome and close the server itself.

```ts
import { BkashServer } from "bkash-server";
import { startBkashSimulator } from "bkash-server/simulator";

const simulator = await startBkashSimulator({ apiVersion: "v2" });
try {
  const client = new BkashServer({
    apiVersion: "v2",
    baseUrl: simulator.baseUrl,
    appKey: "demo",
    appSecret: "demo",
    username: "demo",
    password: "demo",
  });
  const expectedOrder = { amount: "125.00", invoiceNumber: "ORDER001", currency: "BDT" as const };
  const payment = await client.createPayment({
    ...expectedOrder,
    callbackUrl: "https://merchant.example.invalid/callback",
  });
  simulator.chooseOutcome(payment.paymentId, "approve");
  const result = await client.executePayment({ paymentId: payment.paymentId, expectedOrder });
  console.log(result.transactionStatus); // Completed in the simulator
} finally {
  await simulator.close();
}
```
