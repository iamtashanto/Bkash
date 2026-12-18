import Redis from "ioredis";
import { BkashServer, formatAmount } from "../dist/index.js";
import { RedisSessionStore, RedisTokenStore } from "../dist/redis.js";
import { absoluteUrl, createBridge, identifier, requiredEnv } from "./http.mjs";

const token = requiredEnv("BRIDGE_TOKEN");
const callbackUrl = absoluteUrl(requiredEnv("BKASH_CALLBACK_URL"));
const baseUrl = absoluteUrl(requiredEnv("BKASH_BASE_URL"), { loopback: true });
const apiVersion = requiredEnv("BKASH_API_VERSION");
const appKey = requiredEnv("BKASH_APP_KEY");
const appSecret = requiredEnv("BKASH_APP_SECRET");
const username = requiredEnv("BKASH_USERNAME");
const password = requiredEnv("BKASH_PASSWORD");
const namespace = identifier(requiredEnv("BRIDGE_NAMESPACE"));
const redis = new Redis(requiredEnv("REDIS_URL"), {
  lazyConnect: true, enableOfflineQueue: false, maxRetriesPerRequest: 1,
});
const scope = `bkash-bridge:${namespace}:${apiVersion}:`;
const sessionStore = new RedisSessionStore({ redis, keyPrefix: `${scope}session:` });
const tokenStore = new RedisTokenStore({ redis, keyPrefix: `${scope}token:` });
const client = new BkashServer({
  tokenStore, sessionStore, apiVersion, baseUrl, appKey, appSecret, username, password,
  timeoutMs: 6000,
});

function paymentResult(session, result) {
  if (result.paymentId !== session.paymentId) throw new Error("Payment reference mismatch");
  return {
    paymentId: result.paymentId,
    orderId: session.expectedOrder.invoiceNumber,
    amount: result.amount,
    currency: result.currency,
    paid: result.transactionStatus === "Completed" && Boolean(result.trxId),
    status: result.transactionStatus,
    transactionId: result.trxId || null,
  };
}

const server = createBridge({
  token,
  async create({ orderId, amount, options }) {
    const result = await client.createPayment({
      invoiceNumber: orderId, amount, callbackUrl,
      payerReference: typeof options.payerReference === "string" ? options.payerReference : undefined,
      agreementId: options.agreementId === undefined ? undefined : identifier(options.agreementId),
      subMerchantName: typeof options.subMerchantName === "string" ? options.subMerchantName : undefined,
      merchantAssociationInfo: typeof options.merchantAssociationInfo === "string" ? options.merchantAssociationInfo : undefined,
    });
    return { paymentId: identifier(result.paymentId), orderId, redirectUrl: absoluteUrl(result.redirectUrl) };
  },
  async verify(paymentId) {
    const session = await sessionStore.getSession(paymentId);
    if (!session) return null;
    const result = session.status === "Completed"
      ? await client.reconcile(paymentId, session.expectedOrder)
      : await client.executePayment({ paymentId });
    return paymentResult(session, result);
  },
  async reconcile(paymentId) {
    const session = await sessionStore.getSession(paymentId);
    if (!session) return null;
    const result = await client.queryPayment(paymentId);
    if (result.transactionStatus === "Completed" && (
      formatAmount(result.amount) !== formatAmount(session.expectedOrder.amount) ||
      result.invoiceNumber !== session.expectedOrder.invoiceNumber || result.currency !== "BDT"
    )) throw new Error("Payment details mismatch");
    return paymentResult(session, result);
  },
});
await redis.connect();
await redis.ping();
server.listen(Number(process.env.BRIDGE_PORT ?? 8787), process.env.BRIDGE_HOST ?? "127.0.0.1");
