import { formatAmount } from "../dist/index.js";
import { absoluteUrl, identifier } from "./http.mjs";

function paymentResult(session, result) {
  if (result.paymentId !== session.paymentId)
    throw new Error("Payment reference mismatch");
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

export function checkoutOperations(
  client,
  sessionStore,
  callbackUrl,
  { localRedirect = false } = {},
) {
  return {
    async create({ orderId, amount, options }) {
      const result = await client.createPayment({
        invoiceNumber: orderId,
        amount,
        callbackUrl,
        payerReference:
          typeof options.payerReference === "string"
            ? options.payerReference
            : undefined,
        agreementId:
          options.agreementId === undefined
            ? undefined
            : identifier(options.agreementId),
        subMerchantName:
          typeof options.subMerchantName === "string"
            ? options.subMerchantName
            : undefined,
        merchantAssociationInfo:
          typeof options.merchantAssociationInfo === "string"
            ? options.merchantAssociationInfo
            : undefined,
      });
      return {
        paymentId: identifier(result.paymentId),
        orderId,
        redirectUrl: absoluteUrl(result.redirectUrl, {
          loopback: localRedirect,
        }),
      };
    },
    async verify(paymentId) {
      const session = await sessionStore.getSession(paymentId);
      if (!session) return null;
      const result =
        session.status === "Completed"
          ? await client.reconcile(paymentId, session.expectedOrder)
          : await client.executePayment({ paymentId });
      return paymentResult(session, result);
    },
    async reconcile(paymentId) {
      const session = await sessionStore.getSession(paymentId);
      if (!session) return null;
      const result = await client.queryPayment(paymentId);
      if (
        result.transactionStatus === "Completed" &&
        (formatAmount(result.amount) !==
          formatAmount(session.expectedOrder.amount) ||
          result.invoiceNumber !== session.expectedOrder.invoiceNumber ||
          result.currency !== "BDT")
      )
        throw new Error("Payment details mismatch");
      return paymentResult(session, result);
    },
  };
}
