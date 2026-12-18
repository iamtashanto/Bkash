import { describe, expect, it, vi } from 'vitest';
import { BkashServer } from '../../src/server.js';

const create = () => new BkashServer({
  apiVersion: 'v1.2.0-beta', baseUrl: 'https://mock.example.invalid',
  appKey: 'mock', appSecret: 'mock-secret', username: 'demo', password: 'demo',
});

describe('token refresh and contention', () => {
  it('sends the documented v1.2.0-beta refresh request', async () => {
    const server = create();
    await server.tokenStore.set('mock', {
      obtainedAt: Date.now() - 3100_000,
      expiresIn: 3600, idToken: 'old', refreshToken: 'refresh-me',
    }, 600);
    const fetch = vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      id_token: 'new', expires_in: 3600,
    }));
    try {
      await expect(server.getValidToken()).resolves.toBe('new');
      expect(fetch).toHaveBeenCalledOnce();
      expect(fetch.mock.calls[0][0]).toBe('https://mock.example.invalid/tokenized/checkout/token/refresh');
      const init = fetch.mock.calls[0][1]!;
      expect(JSON.parse(String(init.body))).toEqual({
        app_key: 'mock', app_secret: 'mock-secret', refresh_token: 'refresh-me',
      });
    } finally {
      fetch.mockRestore();
    }
  });

  it('does not grant or release a lock while another worker owns it', async () => {
    const server = create();
    const grant = vi.spyOn(server.adapter, 'grantToken');
    const release = vi.spyOn(server.tokenStore, 'releaseLock');
    vi.spyOn(server.tokenStore, 'acquireLock').mockResolvedValue(false);
    vi.useFakeTimers();
    try {
      const rejected = expect(server.getValidToken()).rejects.toMatchObject({ code: 'BKASH_TOKEN_REFRESH_PENDING' });
      await vi.advanceTimersByTimeAsync(3200);
      await rejected;
      expect(grant).not.toHaveBeenCalled();
      expect(release).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });
});
