import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import { createBridge, readObject, send } from "../bridge/http.mjs";

const assets = {
  "/": ["index.html", "text/html; charset=utf-8"],
  "/checkout": ["index.html", "text/html; charset=utf-8"],
  "/app.js": ["app.js", "text/javascript; charset=utf-8"],
  "/style.css": ["style.css", "text/css; charset=utf-8"],
};

export async function startDemo({ provider, port, openGateway }) {
  const token = randomBytes(32).toString("hex");
  const outcomes = new Map();
  const files = Object.fromEntries(
    await Promise.all(
      Object.entries(assets).map(async ([route, [file, type]]) => {
        const content = await readFile(new URL(file, import.meta.url), "utf8");
        return [
          route,
          {
            content: content
              .replace('data-mode="preview"', 'data-mode="local"')
              .replace("DEMO_BRIDGE_TOKEN", token),
            type,
          },
        ];
      }),
    ),
  );

  let origin;
  let gateway;
  let bridge;
  const server = createServer(
    { headersTimeout: 10_000, requestTimeout: 15_000 },
    async (req, res) => {
      if (
        !origin ||
        req.headers.host !== new URL(origin).host ||
        (req.headers.origin && req.headers.origin !== origin)
      ) {
        send(res, 403, { error: "local_demo_only" });
        return;
      }
      if (req.url.startsWith("/v1/") && bridge) {
        bridge.emit("request", req, res);
        return;
      }
      const pathname = new URL(req.url, origin).pathname;
      if (req.method === "GET" && Object.hasOwn(files, pathname)) {
        const { content, type } = files[pathname];
        res.writeHead(200, {
          "Content-Type": type,
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy":
            "default-src 'none'; script-src 'self'; connect-src 'self'; style-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
        });
        res.end(content);
        return;
      }
      if (req.method === "POST" && pathname === "/demo/decision" && gateway) {
        if (req.headers.authorization !== `Bearer ${token}`) {
          send(res, 401, { error: "unauthorized" });
          return;
        }
        try {
          const input = await readObject(req);
          if (
            typeof input.paymentId !== "string" ||
            !/^[A-Za-z0-9_-]{1,128}$/.test(input.paymentId) ||
            !["approve", "decline", "cancel"].includes(input.decision)
          ) {
            send(res, 400, { error: "invalid_demo_decision" });
            return;
          }
          const previous = outcomes.get(input.paymentId);
          if (previous && previous !== input.decision) {
            send(res, 409, { error: "decision_already_set" });
            return;
          }
          if (!previous) {
            gateway.chooseOutcome(input.paymentId, input.decision);
            outcomes.set(input.paymentId, input.decision);
          }
          if (input.decision !== "approve") {
            send(res, 200, {
              simulated: true,
              paid: false,
              status: input.decision === "cancel" ? "Cancelled" : "Declined",
            });
            return;
          }
          const result = await gateway.operations.verify(input.paymentId);
          if (!result?.paid) throw new Error("Demo payment did not verify");
          send(res, 200, { ...result, simulated: true });
        } catch (error) {
          const status = Number.isInteger(error?.status) ? error.status : 502;
          send(res, status, {
            error: status < 500 ? error.message : "demo_payment_unconfirmed",
          });
        }
        return;
      }
      send(res, 404, { error: "unknown_demo_route" });
    },
  );

  server.listen(port, "127.0.0.1");
  await once(server, "listening");
  origin = `http://127.0.0.1:${server.address().port}`;
  try {
    gateway = await openGateway(origin);
    const operations = Object.fromEntries(
      Object.entries(gateway.operations).map(([name, operation]) => [
        name,
        async (value) => {
          const result = await operation(value);
          return result ? { ...result, simulated: true } : null;
        },
      ]),
    );
    bridge = createBridge({ token, ...operations });
  } catch (error) {
    server.close();
    throw error;
  }

  console.log(
    `\n${provider} demo: ${origin}/\nSimulated payments only. No wallet or money is involved.\n`,
  );
  console.log(
    `${provider.toUpperCase()}_BRIDGE_URL=${origin}\n${provider.toUpperCase()}_BRIDGE_TOKEN=${token}\n`,
  );
}

export function demoPort(args, fallback) {
  if (args.length === 0) return fallback;
  if (
    args.length !== 2 ||
    args[0] !== "--port" ||
    !/^\d{1,5}$/.test(args[1]) ||
    Number(args[1]) > 65535
  ) {
    throw new Error("Usage: --port <0–65535>");
  }
  return Number(args[1]);
}
