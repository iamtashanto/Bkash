import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";

for (const version of ["v1.2.0-beta", "v2"]) {
  const provider = "bkash";
  const child = spawn(process.execPath, [
    fileURLToPath(new URL("./start.mjs", import.meta.url)), "--port", "0",
    ...(version ? ["--api-version", version] : []),
  ], { stdio: ["ignore", "pipe", "inherit"] });
  try {
    let url, token;
    for await (const line of createInterface({ input: child.stdout })) {
      if (line.startsWith(`${provider.toUpperCase()}_BRIDGE_URL=`)) url = line.split("=")[1];
      if (line.startsWith(`${provider.toUpperCase()}_BRIDGE_TOKEN=`)) {
        token = line.split("=")[1];
        break;
      }
    }
    assert.match(url, /^http:\/\/127\.0\.0\.1:\d+$/);
    const post = (route, body, bearer = token, extra = {}) => fetch(url + route, {
      method: "POST", headers: { Authorization: "Bearer " + bearer, "Content-Type": "application/json", ...extra },
      body: JSON.stringify(body),
    });
    assert.equal((await post("/v1/payments/create", {}, "incorrect")).status, 401);
    assert.equal((await post("/v1/payments/create", {}, token, { Origin: "https://example.test" })).status, 403);
    for (const decision of ["approve", "decline", "cancel"]) {
      const res = await post("/v1/payments/create", { orderId: "TEST" + decision.toUpperCase(), amount: "125.50" });
      assert.equal(res.status, 201, await res.clone().text());
      const checkout = await res.json();
      assert.equal(checkout.simulated, true);
      assert.equal(new URL(checkout.redirectUrl).origin, url);
      assert.match(await (await fetch(checkout.redirectUrl)).text(), /data-mode="local"/);
      const input = { paymentId: checkout.paymentId };
      const early = await post("/v1/payments/reconcile", input);
      assert.equal(early.ok && (await early.json()).paid, false);
      const decided = await post("/demo/decision", { ...input, decision });
      assert.equal(decided.status, 200, await decided.clone().text());
      const verified = await post("/v1/payments/verify", input);
      if (decision === "approve") {
        assert.equal(verified.status, 200, await verified.clone().text());
        const result = await verified.json();
        assert.equal(result.paid, true);
        assert.equal(result.amount, "125.50");
        assert.equal(result.simulated, true);
      } else {
        assert.equal(verified.ok && (await verified.json()).paid, false);
      }
    }
    console.log(provider, version ?? "v-0.2.0", "all outcomes passed");
  } finally {
    child.kill();
  }
}
