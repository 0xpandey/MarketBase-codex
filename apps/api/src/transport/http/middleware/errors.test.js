import { describe, expect, it, vi } from 'vitest';
import { errorHandler } from './errors.js';

describe('central error handling', () => {
  it('returns a safe internal error and logs its request correlation ID', () => {
    const appLogger = { error: vi.fn() };
    const response = {
      headersSent: false,
      statusCode: null,
      body: null,
      getHeader: () => 'request-123',
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      },
    };

    errorHandler({ appLogger })(new Error('private database detail'), {}, response, vi.fn());

    expect(response.statusCode).toBe(500);
    expect(response.body.error.message).not.toContain('private database detail');
    expect(appLogger.error).toHaveBeenCalledWith(
      expect.objectContaining({ requestId: 'request-123', errorName: 'Error' }),
      'Request failed',
    );
    expect(appLogger.error.mock.calls[0][0]).not.toHaveProperty('err');
  });
});
