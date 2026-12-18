import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { BkashApiVersion } from "./types.js";
import { readObject, send } from "../bridge/http.mjs";

export interface BkashSimulator {
  readonly baseUrl: string;
  chooseOutcome(paymentId: string, decision: "approve" | "decline" | "cancel"): void;
  close(): Promise<void>;
}

export async function startBkashSimulator({
  apiVersion = "v1.2.0-beta",
  checkoutUrl,
}: {
  apiVersion?: BkashApiVersion;
  checkoutUrl?: (paymentId: string) => string;
} = {}): Promise<BkashSimulator> {
  if (apiVersion !== "v1.2.0-beta" && apiVersion !== "v2") throw new Error("Unsupported bKash simulator version");
  const payments = new Map<string, {
    amount: string;
    merchantInvoiceNumber: string;
    status: string;
    trxID?: string;
  }>();
  const v2 = apiVersion === "v2";
  const prefix = v2 ? "/v2/tokenized-checkout" : "/tokenized/checkout";
  const routes = {
    grant: prefix + (v2 ? "/auth/grant-token" : "/token/grant"),
    create: prefix + (v2 ? "/payment/create" : "/create"),
    execute: prefix + (v2 ? "/payment/execute" : "/execute"),
    query: prefix + (v2 ? "/query/payment" : "/payment/status"),
    agreementCreate: v2 ? prefix + "/payment-with-agreement/create" : undefined,
    agreementExecute: v2
      ? prefix + "/payment-with-agreement/execute"
      : undefined,
  };
  const server = createServer(async (req, res) => {
    if (req.method !== "POST") {
      send(res, 405, { statusCode: "DEMO_METHOD" });
      return;
    }
    try {
      const body = await readObject(req);
      if (req.url === routes.grant) {
        send(res, 200, {
          statusCode: "0000",
          id_token: "local-demo",
          expires_in: 3600,
        });
        return;
      }
      if (req.url === routes.create || req.url === routes.agreementCreate) {
        const paymentId = `DEMO_${randomUUID()}`;
        const redirectUrl = checkoutUrl?.(paymentId) ?? `https://checkout.example.invalid/?paymentId=${paymentId}`;
        payments.set(paymentId, {
          amount: String(body.amount),
          merchantInvoiceNumber: String(body.merchantInvoiceNumber),
          status: "Initiated",
        });
        send(res, 200, {
          statusCode: "0000",
          paymentID: paymentId,
          bkashURL: redirectUrl,
          amount: String(body.amount),
          merchantInvoiceNumber: String(body.merchantInvoiceNumber),
          callbackURL: body.callbackURL,
        });
        return;
      }
      if (
        ![routes.execute, routes.query, routes.agreementExecute].includes(
          req.url,
        )
      ) {
        send(res, 404, { statusCode: "DEMO_ROUTE" });
        return;
      }
      const paymentId = String(body.paymentID ?? body.paymentId ?? "");
      const payment = payments.get(paymentId);
      if (!payment) {
        send(res, 404, { statusCode: "DEMO_PAYMENT" });
        return;
      }
      if (req.url !== routes.query) {
        if (payment.status !== "Approved" && payment.status !== "Completed") {
          send(res, 409, {
            statusCode: "DEMO_UNPAID",
            statusMessage: "Demo checkout was not approved",
          });
          return;
        }
        payment.status = "Completed";
        payment.trxID ??= `TXN_${randomUUID()}`;
      }
      send(res, 200, {
        statusCode: "0000",
        paymentID: paymentId,
        transactionStatus: payment.status,
        trxID: payment.trxID,
        amount: payment.amount,
        currency: "BDT",
        merchantInvoiceNumber: payment.merchantInvoiceNumber,
      });
    } catch {
      send(res, 400, { statusCode: "DEMO_REQUEST" });
    }
  }).listen(0, "127.0.0.1");
  await once(server, "listening");
  return {
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () => new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve())),
    chooseOutcome(paymentId, decision) {
      if (!["approve", "decline", "cancel"].includes(decision)) throw new Error("Unknown demo decision");
      const payment = payments.get(paymentId);
      if (!payment || payment.status !== "Initiated")
        throw new Error("Unknown or finalized demo payment");
      payment.status = {
        approve: "Approved",
        decline: "Failed",
        cancel: "Cancelled",
      }[decision];
    },
  };
}
