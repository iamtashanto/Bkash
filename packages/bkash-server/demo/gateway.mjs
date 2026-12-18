import { BkashServer } from "../dist/index.js";
import { startBkashSimulator } from "../dist/simulator.js";
import { checkoutOperations } from "../bridge/checkout.mjs";

export async function openGateway(origin, apiVersion) {
  const simulator = await startBkashSimulator({
    apiVersion,
    checkoutUrl: (paymentId) => `${origin}/checkout?paymentId=${paymentId}`,
  });
  const client = new BkashServer({
    apiVersion, baseUrl: simulator.baseUrl, appKey: "demo", appSecret: "demo",
    username: "demo", password: "demo",
  });
  return {
    operations: checkoutOperations(client, client.sessionStore, origin, { localRedirect: true }),
    chooseOutcome: simulator.chooseOutcome,
  };
}
