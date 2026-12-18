import { generateUUID } from './utils/crypto.js';
import type {
  AgreementResult,
  BkashPaymentStatus,
  BkashServerConfig,
  CancelAgreementParams,
  QueryAgreementParams,
  QueryAgreementResult,
  CapturePaymentParams,
  CaptureResult,
  CreateAgreementParams,
  CreateAgreementResult,
  CreatePaymentParams,
  CreatePaymentResult,
  ExpectedOrderDetails,
  ExecuteAgreementParams,
  ExecutePaymentParams,
  PaymentExecutionResult,
  PaymentSession,
  QueryPaymentParams,
  RefundParams,
  RefundResult,
  RefundStatusParams,
  RefundStatusResult,
  SearchTransactionParams,
  TokenData,
  TokenStore,
  VoidPaymentParams,
  VoidResult,
} from './types.js';
import type { BkashVersionAdapter } from './adapters/adapter.interface.js';
import { V1Adapter } from './adapters/v1-adapter.js';
import { V2Adapter } from './adapters/v2-adapter.js';
import { MemoryTokenStore } from './stores/memory-token-store.js';
import { MemorySessionStore } from './stores/memory-session-store.js';
import type { SessionStore } from './types.js';
import { BkashWebhookVerifier } from './webhook/webhook-verifier.js';
import { BkashHttpHandler, type BkashHandlerOptions } from './http/handler.js';
import {
  BkashApiError,
  BkashDuplicateExecutionError,
  BkashError,
  BkashFeatureNotSupportedError,
  BkashTimeoutError,
  BkashVerificationMismatchError,
} from './errors.js';
import { formatAmount, maskMsisdn } from './utils/sanitizer.js';

export class BkashServer {
  public readonly config: BkashServerConfig;
  public readonly adapter: BkashVersionAdapter;
  public readonly tokenStore: TokenStore;
  public readonly sessionStore: SessionStore;
  public readonly webhook: BkashWebhookVerifier;
  private activeRefreshPromise: Promise<string> | null = null;

  constructor(config: BkashServerConfig) {
    if (!config || !config.apiVersion) {
      throw new BkashError(
        'apiVersion is a required option in 0.x. Choose "v1.2.0-beta" (stable-in-practice) or "v2" (experimental).',
        'BKASH_CONFIG_ERROR'
      );
    }

    if (!config.appKey || !config.appSecret || !config.username || !config.password || !config.baseUrl) {
      throw new BkashError(
        'Missing required configuration parameters: appKey, appSecret, username, password, and baseUrl are mandatory.',
        'BKASH_CONFIG_ERROR'
      );
    }

    const isProd = typeof process !== 'undefined' && process.env?.NODE_ENV === 'production';
    if (!config.sessionStore && isProd) {
      console.warn(
        '[bkash-server] WARNING: Using default in-memory SessionStore in production. Multi-instance or serverless deployments require a shared store (Redis or Upstash) to prevent verification failures across instances.'
      );
    }
    if (!config.tokenStore && isProd) {
      console.warn(
        '[bkash-server] WARNING: Using default in-memory TokenStore in production. Multi-instance deployments require Redis or Upstash to prevent bKash 2 calls/hr lockout.'
      );
    }

    this.tokenStore = config.tokenStore ?? new MemoryTokenStore({ cipher: config.tokenCipher });
    this.sessionStore = config.sessionStore ?? new MemorySessionStore();

    this.config = {
      timeoutMs: 30000,
      debug: false,
      ...config,
      sessionStore: this.sessionStore,
    };

    this.webhook = new BkashWebhookVerifier(config.webhookOptions);

    if (config.apiVersion === 'v1.2.0-beta') {
      this.adapter = new V1Adapter({
        appKey: config.appKey,
        appSecret: config.appSecret,
        username: config.username,
        password: config.password,
        baseUrl: config.baseUrl,
        timeoutMs: this.config.timeoutMs!,
      });
    } else if (config.apiVersion === 'v2') {
      this.adapter = new V2Adapter({
        appKey: config.appKey,
        appSecret: config.appSecret,
        username: config.username,
        password: config.password,
        baseUrl: config.baseUrl,
        timeoutMs: this.config.timeoutMs!,
      });
    } else {
      throw new BkashError(`Unsupported apiVersion: "${config.apiVersion}". Supported versions: "v1.2.0-beta", "v2".`);
    }
  }

  /**
   * Retrieves a valid token from TokenStore or safely refreshes it.
   * Utilizes single-flight deduplication and proactive refresh at the 50th minute.
   */
  public async getValidToken(): Promise<string> {
    const cached = await this.tokenStore.get(this.config.appKey);
    if (cached && this.isFreshToken(cached)) return cached.idToken;

    // Single-flight deduplication: coalesce parallel requests into a single promise
    if (this.activeRefreshPromise) {
      return this.activeRefreshPromise;
    }

    this.activeRefreshPromise = this.executeTokenRefresh(cached).finally(() => {
      this.activeRefreshPromise = null;
    });

    return this.activeRefreshPromise;
  }

  private isFreshToken(token: TokenData): boolean {
    if (!token?.idToken) return false;
    const margin = Math.min(300, token.expiresIn / 10);
    const refreshAfter = Math.min(3000, token.expiresIn - margin);
    return Date.now() < token.obtainedAt + refreshAfter * 1000;
  }

  private async executeTokenRefresh(current?: TokenData | null): Promise<string> {
    const lockKey = this.config.appKey;
    const owner = generateUUID();
    const leaseMs = Math.max(15_000, 2 * (this.config.timeoutMs ?? 30_000) + 5_000);
    const acquired = await this.tokenStore.acquireLock(lockKey, owner, leaseMs);

    if (!acquired) {
      for (let attempt = 0; attempt < 15; attempt++) {
        const fresh = await this.tokenStore.get(lockKey);
        if (fresh && this.isFreshToken(fresh)) return fresh.idToken;
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
      const latest = await this.tokenStore.get(lockKey);
      if (latest?.idToken && Date.now() < latest.obtainedAt + latest.expiresIn * 1000) {
        return latest.idToken;
      }
      throw new BkashError('Another worker is refreshing the bKash token. Try again shortly.', 'BKASH_TOKEN_REFRESH_PENDING');
    }

    try {
      const latest = await this.tokenStore.get(lockKey);
      if (latest && this.isFreshToken(latest)) return latest.idToken;
      const refreshToken = (latest ?? current)?.refreshToken;
      const grant = () => this.adapter.grantToken();

      const freshData = refreshToken
        ? await this.adapter.refreshToken(refreshToken).catch((error: unknown) => {
            // Only a definite provider rejection can justify a new grant.
            if (!(error instanceof BkashApiError) || !error.externalCode ||
                (error.httpStatus !== undefined && (error.httpStatus >= 500 || error.httpStatus === 429))) {
              throw error;
            }
            return grant();
          })
        : await grant();

      if (!freshData.idToken?.trim()) {
        throw new BkashError('bKash did not return an access token.', 'BKASH_INVALID_TOKEN');
      }

      const tokenPayload: TokenData = {
        idToken: freshData.idToken,
        refreshToken: freshData.refreshToken,
        expiresIn: Number.isFinite(freshData.expiresIn) && freshData.expiresIn > 0 ? freshData.expiresIn : 3600,
        obtainedAt: Date.now(),
      };
      await this.tokenStore.set(lockKey, tokenPayload, Math.ceil(tokenPayload.expiresIn));
      return tokenPayload.idToken;
    } finally {
      await this.tokenStore.releaseLock(lockKey, owner);
    }
  }

  /**
   * Create a payment session and obtain redirect URL.
   */
  public async createPayment(params: CreatePaymentParams): Promise<CreatePaymentResult> {
    if (!params.amount || !params.invoiceNumber || !params.callbackUrl) {
      throw new BkashError('amount, invoiceNumber, and callbackUrl are required to create a payment.');
    }

    const token = await this.getValidToken();
    if (params.agreementId && !this.adapter.executeAgreement) {
      throw new BkashFeatureNotSupportedError('payment-with-agreement', this.adapter.version);
    }
    const result = await this.adapter.createPayment(token, params);

    // Save session if sessionStore is configured
    if (this.config.sessionStore) {
      const session: PaymentSession = {
        paymentId: result.paymentId,
        orderId: params.orderId,
        agreementId: params.agreementId,
        expectedOrder: {
          amount: params.amount,
          currency: 'BDT',
          invoiceNumber: params.invoiceNumber,
        },
        status: 'Initiated',
        createdAt: Date.now(),
        updatedAt: Date.now(),
      };
      await this.config.sessionStore.saveSession(session, 3600);
    }

    return result;
  }

  /**
   * Execute and verify a payment session.
   * Handles error 2062, timeouts, auto-reconciliation, and performs mandatory financial verification.
   */
  public async executePayment(params: ExecutePaymentParams): Promise<PaymentExecutionResult> {
    if (!params || !params.paymentId) {
      throw new BkashError('paymentId is required for executePayment.');
    }

    let expectedOrder: ExpectedOrderDetails | undefined = params.expectedOrder;
    let agreementId: string | undefined = params.agreementId;

    // Resolve expectedOrder (and agreementId) from SessionStore if not supplied directly
    if (this.config.sessionStore && (!expectedOrder || !agreementId)) {
      const session = await this.config.sessionStore.getSession(params.paymentId);
      if (session) {
        expectedOrder = expectedOrder ?? session.expectedOrder;
        agreementId = agreementId ?? session.agreementId;
      }
    }

    if (!expectedOrder) {
      throw new BkashError(
        'expectedOrder (amount, currency, invoiceNumber) must be provided directly or resolvable via SessionStore for execution verification.'
      );
    }

    const execLockKey = `exec:${params.paymentId}`;
    const executionOwner = generateUUID();
    const leaseMs = Math.max(30_000, this.config.timeoutMs! * 4 + 5_000);
    const acquired = await this.tokenStore.acquireLock(execLockKey, executionOwner, leaseMs);
    if (!acquired) {
      throw new BkashError(
        `Execution for paymentId "${params.paymentId}" is already in progress. Duplicate execution rejected.`
      );
    }

    try {
      const token = await this.getValidToken();
      let executionResult: PaymentExecutionResult;

      try {
        executionResult = await this.adapter.executePayment(token, params.paymentId, agreementId);
      } catch (err: unknown) {
        const isDuplicate = err instanceof BkashApiError && err.externalCode === '2062';
        const isTransportFailure = err instanceof Error && (
          err.name === 'TimeoutError' || err.name === 'AbortError' ||
          err instanceof TypeError || /timed out|socket hang up|ECONNRESET/i.test(err.message)
        );
        if (!isDuplicate && !isTransportFailure) {
          await this.config.sessionStore?.updateSessionStatus(params.paymentId, 'Failed');
          throw err;
        }

        await this.config.sessionStore?.updateSessionStatus(params.paymentId, 'PendingReconciliation');
        const queryResult = await this.adapter.queryPayment(token, params.paymentId).catch(() => undefined);
        if (queryResult?.transactionStatus !== 'Completed') {
          if (isDuplicate) {
            throw new BkashDuplicateExecutionError(params.paymentId, 'bKash reported duplicate execution and query could not confirm completion.');
          }
          throw new BkashTimeoutError(params.paymentId, this.config.timeoutMs || 30000);
        }
        executionResult = { ...queryResult, reconciled: true };
      }

      // Mandatory Financial Verification
      if (executionResult.paymentId !== params.paymentId) {
        throw new BkashVerificationMismatchError('paymentId', params.paymentId, executionResult.paymentId);
      }
      if (executionResult.transactionStatus !== 'Completed' && executionResult.transactionStatus !== 'Authorized') {
        throw new BkashError('bKash has not confirmed a completed or authorized payment.');
      }
      const expectedAmountFormatted = formatAmount(expectedOrder.amount);
      const actualAmountFormatted = formatAmount(executionResult.amount);

      if (actualAmountFormatted !== expectedAmountFormatted) {
        if (this.config.sessionStore) {
          await this.config.sessionStore.updateSessionStatus(params.paymentId, 'Failed');
        }
        throw new BkashVerificationMismatchError('amount', expectedAmountFormatted, actualAmountFormatted);
      }

      if (executionResult.currency !== 'BDT') {
        if (this.config.sessionStore) {
          await this.config.sessionStore.updateSessionStatus(params.paymentId, 'Failed');
        }
        throw new BkashVerificationMismatchError('currency', 'BDT', executionResult.currency);
      }

      if (executionResult.invoiceNumber !== expectedOrder.invoiceNumber) {
        if (this.config.sessionStore) {
          await this.config.sessionStore.updateSessionStatus(params.paymentId, 'Failed');
        }
        throw new BkashVerificationMismatchError(
          'invoiceNumber',
          expectedOrder.invoiceNumber,
          executionResult.invoiceNumber
        );
      }

      // Successful verification
      if (this.config.sessionStore) {
        await this.config.sessionStore.updateSessionStatus(
          params.paymentId, executionResult.transactionStatus === 'Completed' ? 'Completed' : 'Initiated'
        );
      }

      // Mask customer PII before returning
      return {
        ...executionResult,
        customerMsisdn: executionResult.customerMsisdn ? maskMsisdn(executionResult.customerMsisdn) : undefined,
      };
    } finally {
      await this.tokenStore.releaseLock(execLockKey, executionOwner);
    }
  }

  /**
   * Public reconciliation method for asynchronous jobs / cron workers.
   */
  public async reconcile(paymentId: string, expectedOrder?: ExpectedOrderDetails): Promise<PaymentExecutionResult> {
    let order = expectedOrder;
    if (!order && this.config.sessionStore) {
      const session = await this.config.sessionStore.getSession(paymentId);
      if (session) {
        order = session.expectedOrder;
      }
    }

    const token = await this.getValidToken();
    const result = await this.adapter.queryPayment(token, paymentId);
    if (result.paymentId !== paymentId) {
      throw new BkashVerificationMismatchError('paymentId', paymentId, result.paymentId);
    }

    if (order) {
      const expectedAmountFormatted = formatAmount(order.amount);
      const actualAmountFormatted = formatAmount(result.amount);
      if (actualAmountFormatted !== expectedAmountFormatted) {
        throw new BkashVerificationMismatchError('amount', expectedAmountFormatted, actualAmountFormatted);
      }
      if (result.currency !== 'BDT') {
        throw new BkashVerificationMismatchError('currency', 'BDT', result.currency);
      }
      if (result.invoiceNumber !== order.invoiceNumber) {
        throw new BkashVerificationMismatchError('invoiceNumber', order.invoiceNumber, result.invoiceNumber);
      }
    }

    if (this.config.sessionStore) {
      const newStatus: BkashPaymentStatus = result.transactionStatus === 'Completed' ? 'Completed' : 'Initiated';
      await this.config.sessionStore.updateSessionStatus(paymentId, newStatus);
    }

    return {
      ...result,
      customerMsisdn: result.customerMsisdn ? maskMsisdn(result.customerMsisdn) : undefined,
    };
  }

  /**
   * Query payment status by paymentId (accepts either string or { paymentId }).
   */
  public async queryPayment(params: QueryPaymentParams | string): Promise<PaymentExecutionResult> {
    const paymentId =
      typeof params === 'string' ? params.trim() : params?.paymentId ? String(params.paymentId).trim() : '';
    if (!paymentId) {
      throw new BkashError('paymentId is required for queryPayment.');
    }
    const token = await this.getValidToken();
    const result = await this.adapter.queryPayment(token, paymentId);
    if (result.paymentId !== paymentId) {
      throw new BkashVerificationMismatchError('paymentId', paymentId, result.paymentId);
    }
    return {
      ...result,
      customerMsisdn: result.customerMsisdn ? maskMsisdn(result.customerMsisdn) : undefined,
    };
  }

  /**
   * Search transaction status by TRX ID.
   */
  public async searchTransaction(params: SearchTransactionParams): Promise<Record<string, unknown>> {
    const token = await this.getValidToken();
    return this.adapter.searchTransaction(token, params.trxId);
  }

  /**
   * Refund a completed transaction.
   */
  public async refundPayment(params: RefundParams): Promise<RefundResult> {
    const token = await this.getValidToken();
    return this.adapter.refundPayment(token, params);
  }

  /**
   * Check status of a refund transaction.
   */
  public async refundStatus(params: RefundStatusParams): Promise<RefundStatusResult> {
    if (!this.adapter.refundStatus) {
      throw new BkashError(`refundStatus is not supported by adapter "${this.adapter.version}".`);
    }
    const token = await this.getValidToken();
    return this.adapter.refundStatus(token, params);
  }

  /**
   * Start account binding (agreement). v2 only. Redirect the customer to `redirectUrl`,
   * then call executeAgreement after the callback and store the agreementId.
   */
  public async createAgreement(params: CreateAgreementParams): Promise<CreateAgreementResult> {
    if (!this.adapter.createAgreement) throw new BkashFeatureNotSupportedError('agreements', this.adapter.version);
    if (!params?.payerReference || !params?.callbackUrl) {
      throw new BkashError('payerReference and callbackUrl are required to create an agreement.');
    }
    const token = await this.getValidToken();
    return this.adapter.createAgreement(token, params);
  }

  /**
   * Complete account binding after the customer verified wallet + OTP. v2 only.
   */
  public async executeAgreement(params: ExecuteAgreementParams): Promise<AgreementResult> {
    if (!this.adapter.executeAgreement) throw new BkashFeatureNotSupportedError('agreements', this.adapter.version);
    if (!params?.agreementId) throw new BkashError('agreementId is required to execute an agreement.');
    const token = await this.getValidToken();
    const result = await this.adapter.executeAgreement(token, params);
    return {
      ...result,
      customerMsisdn: result.customerMsisdn ? maskMsisdn(result.customerMsisdn) : undefined,
    };
  }

  /**
   * Look up an agreement, e.g. to reconcile after an Execute Agreement timeout. v2 only.
   */
  public async queryAgreement(params: QueryAgreementParams): Promise<QueryAgreementResult> {
    if (!this.adapter.queryAgreement) throw new BkashFeatureNotSupportedError('agreements', this.adapter.version);
    if (!params?.agreementId) throw new BkashError('agreementId is required to query an agreement.');
    const token = await this.getValidToken();
    const result = await this.adapter.queryAgreement(token, params);
    return {
      ...result,
      customerMsisdn: result.customerMsisdn ? maskMsisdn(result.customerMsisdn) : undefined,
    };
  }

  /**
   * Cancel a stored agreement. v2 only.
   */
  public async cancelAgreement(params: CancelAgreementParams): Promise<Record<string, unknown>> {
    if (!this.adapter.cancelAgreement) throw new BkashFeatureNotSupportedError('agreements', this.adapter.version);
    if (!params?.agreementId) throw new BkashError('agreementId is required to cancel an agreement.');
    const token = await this.getValidToken();
    return this.adapter.cancelAgreement(token, params);
  }

  /**
   * Capture an authorized payment.
   * @throws {BkashFeatureNotSupportedError} Auth and capture are not implemented.
   */
  public async capturePayment(_params: CapturePaymentParams): Promise<CaptureResult> {
    throw new BkashFeatureNotSupportedError(
      'auth-and-capture',
      undefined,
      'The capture/void endpoints are not in the public bKash documentation; request the specification from bKash.'
    );
  }

  /**
   * Void an authorized payment.
   * @throws {BkashFeatureNotSupportedError} Auth and capture are not implemented.
   */
  public async voidPayment(_params: VoidPaymentParams): Promise<VoidResult> {
    throw new BkashFeatureNotSupportedError(
      'auth-and-capture',
      undefined,
      'The capture/void endpoints are not in the public bKash documentation; request the specification from bKash.'
    );
  }

  /**
   * Creates a Web-Standard HTTP Request handler for this server instance.
   */
  public createHandler(options?: BkashHandlerOptions): BkashHttpHandler {
    return new BkashHttpHandler(this, options);
  }
}
