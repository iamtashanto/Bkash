import Redis from "ioredis";
import { BkashServer } from "../dist/index.js";
import { RedisSessionStore, RedisTokenStore } from "../dist/redis.js";
import { absoluteUrl, createBridge, identifier, requiredEnv } from "./http.mjs";
import { checkoutOperations } from "./checkout.mjs";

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
  lazyConnect: true,
  enableOfflineQueue: false,
  maxRetriesPerRequest: 1,
});
const scope = `bkash-bridge:${namespace}:${apiVersion}:`;
const sessionStore = new RedisSessionStore({
  redis,
  keyPrefix: `${scope}session:`,
});
const tokenStore = new RedisTokenStore({ redis, keyPrefix: `${scope}token:` });
const client = new BkashServer({
  tokenStore,
  sessionStore,
  apiVersion,
  baseUrl,
  appKey,
  appSecret,
  username,
  password,
  timeoutMs: 6000,
});

const server = createBridge({
  token,
  ...checkoutOperations(client, sessionStore, callbackUrl),
});
await redis.connect();
await redis.ping();
server.listen(
  Number(process.env.BRIDGE_PORT ?? 8787),
  process.env.BRIDGE_HOST ?? "127.0.0.1",
);
