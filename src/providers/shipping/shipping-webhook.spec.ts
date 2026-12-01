import { describe, expect, it, vi } from 'vitest';

import { postingFromSignedBody, signShippingWebhook } from './shipping-webhook';
import { InvalidShippingSignatureError } from './shipping.errors';

const SECRET = 'segredo-teste';
const bodyOf = (payload: unknown) => Buffer.from(JSON.stringify(payload));
const posted = (data: Record<string, unknown>) => bodyOf({ event: 'order.posted', data });

describe('postingFromSignedBody (CCD109, R21)', () => {
  it('CA21: devolve a etiqueta, a data da postagem e o código da transportadora', () => {
    const body = posted({
      id: 'ord-123',
      tracking: 'AA123456789BR',
      posted_at: '2026-11-20 14:30:00',
    });

    expect(postingFromSignedBody(body, signShippingWebhook(body, SECRET), SECRET)).toEqual({
      labelId: 'ord-123',
      postedAt: new Date('2026-11-20T14:30:00'),
      trackingCode: 'AA123456789BR',
    });
  });

  it('usa a hora atual quando a postagem não traz a data, e fica sem código quando não há', () => {
    vi.useFakeTimers({ now: new Date('2026-11-21T10:00:00Z') });
    const body = posted({ id: 77, tracking: null });

    expect(postingFromSignedBody(body, signShippingWebhook(body, SECRET), SECRET)).toEqual({
      labelId: '77',
      postedAt: new Date('2026-11-21T10:00:00Z'),
      trackingCode: null,
    });
    vi.useRealTimers();
  });

  it('ignora o corpo assinado que não é JSON, em vez de lançar erro', () => {
    const body = Buffer.from('order.posted');

    expect(postingFromSignedBody(body, signShippingWebhook(body, SECRET), SECRET)).toBeNull();
  });

  it('ignora outro evento ou um corpo fora do formato', () => {
    const delivered = bodyOf({ event: 'order.delivered', data: { id: 'ord-123' } });
    const strange = bodyOf({ hello: 'world' });

    expect(
      postingFromSignedBody(delivered, signShippingWebhook(delivered, SECRET), SECRET),
    ).toBeNull();
    expect(postingFromSignedBody(strange, signShippingWebhook(strange, SECRET), SECRET)).toBeNull();
  });

  it.each([
    ['assinada com outro segredo', (body: Buffer) => signShippingWebhook(body, 'outro'), SECRET],
    ['sem assinatura', () => undefined, SECRET],
    ['com assinatura de outro tamanho', () => 'abc', SECRET],
    ['sem o segredo configurado', (body: Buffer) => signShippingWebhook(body, SECRET), undefined],
  ])('CA21: recusa a requisição %s', (_case, sign, secret) => {
    const body = posted({ id: 'ord-123' });

    expect(() => postingFromSignedBody(body, sign(body), secret)).toThrow(
      InvalidShippingSignatureError,
    );
  });
});
