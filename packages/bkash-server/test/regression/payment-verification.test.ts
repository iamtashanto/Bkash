import { describe, expect, it, vi } from 'vitest';
import { BkashServer } from '../../src/server.js';
import { BkashApiError } from '../../src/errors.js';
import type { BkashApiVersion } from '../../src/types.js';

const create = (apiVersion: BkashApiVersion = 'v1.2.0-beta') => new BkashServer({
  apiVersion, baseUrl: 'https://mock.example.invalid', appKey: 'mock',
  appSecret: 'mock', username: 'mock', password: 'mock',
});

describe('payment and refund verification', () => {
  it.each(['v1.2.0-beta', 'v2'] as const)('rejects empty refund data for %s', async (version) => {
    const server = create(version);
    vi.spyOn(server, 'getValidToken').mockResolvedValue('token');
    const stub = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ statusCode: '0000' }));
    try {
      await expect(server.refundStatus({ paymentId: 'PAY01', trxId: 'TRX01' }))
        .rejects.toMatchObject({ code: 'BKASH_REFUND_UNCONFIRMED' });
    } finally {
      stub.mockRestore();
    }
  });

  it.each([
    [new TypeError('fetch failed'), 'BKASH_TIMEOUT'],
    [new BkashApiError('already completed', { externalCode: '2062' }), 'BKASH_DUPLICATE_EXECUTION'],
  ])('reports an uncertain outcome when the reconciliation query also fails', async (executionError, code) => {
    const server = create();
    vi.spyOn(server, 'getValidToken').mockResolvedValue('token');
    vi.spyOn(server.adapter, 'executePayment').mockRejectedValue(executionError);
    vi.spyOn(server.adapter, 'queryPayment').mockRejectedValue(new Error('gateway unavailable'));
    await expect(server.executePayment({
      paymentId: 'PAY01', expectedOrder: { amount: '125.00', invoiceNumber: 'ORDER01', currency: 'BDT' },
    })).rejects.toMatchObject({ code });
  });

  it('rejects reconciliation with a mismatched provider payment ID', async () => {
    const server = create();
    vi.spyOn(server, 'getValidToken').mockResolvedValue('token');
    vi.spyOn(server.adapter, 'queryPayment').mockResolvedValue({
      paymentId: 'WRONG01', invoiceNumber: 'ORDER01', amount: '125.00', currency: 'BDT',
      transactionStatus: 'Completed', reconciled: false, trxId: 'TRX01',
      completedAt: new Date().toISOString(), rawResponse: {},
    });
    await expect(server.reconcile('PAY01')).rejects.toMatchObject({ field: 'paymentId' });
  });
});
