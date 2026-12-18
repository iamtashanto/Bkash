import assert from "node:assert/strict";
import { once } from "node:events";
import test from "node:test";
import { createBridge, absoluteUrl } from "./http.mjs";

test("private bridge exposes authenticated checkout, verification and reconciliation", async (test) => {
  const token = "t".repeat(32);
  const checkout = { orderId: "ORDER001", paymentId: "PAY_01", redirectUrl: "https://merchant.example" };
  const server = createBridge({
    token,
    create: async ({ orderId, amount, options }) => {
      assert.equal(orderId, checkout.orderId);
      assert.equal(amount, "100.25");
      assert.deepEqual(options, {});
      return checkout;
    },
    verify: async (id) => id === checkout.paymentId ? { ...checkout, paid: true } : null,
    reconcile: async () => { throw new Error("gateway details must stay private"); },
  }).listen(0, "127.0.0.1");
  test.after(() => server.close());
  await once(server, "listening");
  const origin = `http://127.0.0.1:${server.address().port}`;
  const post = (route, body, bearer = token, headers = {}) => fetch(`${origin}/v1/payments/${route}`, {
    method: "POST",
    headers: { authorization: `Bearer ${bearer}`, "content-type": "application/json", ...headers },
    body: JSON.stringify(body),
  });
  const payload = { orderId: checkout.orderId, amount: "100.25" };
  assert.equal((await post("create", payload, "wrong")).status, 401);
  assert.equal((await post("create", payload, token, { "content-type": "text/plain" })).status, 415);
  assert.equal((await post("create", { ...payload, amount: 100.25 })).status, 400);
  assert.equal((await post("create", { ...payload, amount: "0.00" })).status, 400);
  assert.equal((await post("create", { ...payload, ignored: "x".repeat(9000) })).status, 413);
  const created = await post("create", payload);
  assert.equal(created.status, 201);
  assert.equal(created.headers.get("cache-control"), "no-store");
  assert.deepEqual(await created.json(), checkout);
  assert.equal((await post("verify", { paymentId: "a/b" })).status, 400);
  assert.equal((await post("verify", { paymentId: "missing" })).status, 404);
  assert.equal((await (await post("verify", checkout)).json()).paid, true);
  assert.deepEqual(await (await post("reconcile", checkout)).json(), { error: "checkout_unconfirmed" });
});

test("bridge URLs require HTTPS outside localhost", () => {
  assert.equal(absoluteUrl("https://example.test/callback"), "https://example.test/callback");
  assert.throws(() => absoluteUrl("http://example.test", { loopback: true }));
  assert.throws(() => absoluteUrl("https://secret@example.test"));
});
