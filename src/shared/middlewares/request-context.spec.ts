import express from 'express';
import request from 'supertest';
import { describe, expect, it } from 'vitest';

import { currentIpAddress, requestContext, runWithIpAddress } from './request-context';

describe('requestContext', () => {
  it('expõe o IP do request para o código que roda dentro dele', async () => {
    const app = express();
    app.use(requestContext);
    app.get('/', async (_req, res) => {
      await Promise.resolve();
      res.json({ ip: currentIpAddress() });
    });

    const res = await request(app).get('/');

    expect((res.body as { ip: string }).ip).toMatch(/127\.0\.0\.1|::1/);
  });

  it('corta o IP em 45 caracteres', () => {
    const longIp = 'f'.repeat(60);
    let captured: string | undefined;
    requestContext({ ip: longIp } as express.Request, {} as express.Response, () => {
      captured = currentIpAddress();
    });

    expect(captured).toHaveLength(45);
  });

  it('fora de um request não há IP', () => {
    expect(currentIpAddress()).toBeUndefined();
    expect(runWithIpAddress('203.0.113.1', currentIpAddress)).toBe('203.0.113.1');
  });
});
