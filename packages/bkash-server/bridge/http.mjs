import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";

class BridgeError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
  }
}

export function send(response, status, body) {
  response.writeHead(status, {
    "Cache-Control": "no-store",
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
  });
  response.end(JSON.stringify(body));
}

export async function readObject(request) {
  if (request.headers["content-type"]?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new BridgeError(415, "json_required");
  }
  const chunks = [];
  let bytes = 0;
  for await (const chunk of request.iterator({ destroyOnReturn: false })) {
    bytes += chunk.length;
    if (bytes > 8192) {
      throw new BridgeError(413, "request_too_large");
    }
    chunks.push(chunk);
  }
  try {
    const data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (data && typeof data === "object" && !Array.isArray(data)) return data;
  } catch {
    // Report malformed JSON and non-object bodies using the same response.
  }
  throw new BridgeError(400, "invalid_request");
}

export function identifier(value, pattern = /^[a-zA-Z0-9_-]{1,128}$/) {
  if (typeof value !== "string" || !pattern.test(value)) {
    throw new BridgeError(400, "invalid_identifier");
  }
  return value;
}

export function absoluteUrl(value, { loopback = false } = {}) {
  const url = new URL(value);
  const local = loopback && url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((url.protocol !== "https:" && !local) || url.username || url.password || url.hash) {
    throw new Error("Expected an HTTPS URL without credentials or fragment");
  }
  return url.href;
}

export function requiredEnv(name) {
  const value = process.env[name];
  if (!value?.trim()) throw new Error(`Missing required setting ${name}`);
  return value;
}

export function createBridge({ token, create, verify, reconcile = verify }) {
  if (typeof token !== "string" || !/^[!-~]{32,256}$/.test(token)) {
    throw new Error("BRIDGE_TOKEN must contain 32 to 256 visible ASCII characters");
  }
  const expected = Buffer.from(`Bearer ${token}`);
  const server = createServer({ requestTimeout: 15_000, headersTimeout: 10_000 }, async (request, response) => {
    try {
      const actual = Buffer.from(request.headers.authorization ?? "");
      if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        throw new BridgeError(401, "unauthorized");
      }
      const route = request.url;
      if (!["/v1/payments/create", "/v1/payments/verify", "/v1/payments/reconcile"].includes(route)) {
        throw new BridgeError(404, "unknown_route");
      }
      if (request.method !== "POST") {
        response.setHeader("Allow", "POST");
        throw new BridgeError(405, "method_not_allowed");
      }
      const data = await readObject(request);
      if (route === "/v1/payments/create") {
        const orderId = identifier(data.orderId);
        if (typeof data.amount !== "string" || !/^\d{1,10}(?:\.\d{1,2})?$/.test(data.amount) || !/[1-9]/.test(data.amount)) {
          throw new BridgeError(400, "invalid_amount");
        }
        const options = data.options ?? {};
        if (!options || typeof options !== "object" || Array.isArray(options)) {
          throw new BridgeError(400, "invalid_options");
        }
        send(response, 201, await create({ orderId, amount: data.amount, options }));
        return;
      }
      const paymentId = identifier(data.paymentId);
      const operation = route.endsWith("/reconcile") ? reconcile : verify;
      const result = await operation(paymentId);
      if (!result) throw new BridgeError(404, "unknown_payment");
      send(response, 200, result);
    } catch (error) {
      if (error instanceof BridgeError) {
        send(response, error.status, { error: error.message });
      } else {
        // Provider errors can contain PII, signed data or credentials.
        send(response, 502, { error: "checkout_unconfirmed" });
      }
    }
  });
  return server;
}
