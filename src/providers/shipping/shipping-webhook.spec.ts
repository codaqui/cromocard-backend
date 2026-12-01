import { afterEach, describe, expect, it, vi } from 'vitest';

import { logger } from '@/config/logger';

import { shipmentEventFromSignedBody, signShippingWebhook } from './shipping-webhook';
import { InvalidShippingSignatureError } from './shipping.errors';

const SECRET = 'segredo-teste';
const bodyOf = (payload: unknown) => Buffer.from(JSON.stringify(payload));
const eventOf = (event: string, data: Record<string, unknown>) => bodyOf({ event, data });
const read = (body: Buffer) =>
  shipmentEventFromSignedBody(body, signShippingWebhook(body, SECRET), SECRET);

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('shipmentEventFromSignedBody: postagem (CCD109, R21)', () => {
  it('CA21: devolve a etiqueta, a data da postagem sem fuso lida como UTC e o código da transportadora', () => {
    const body = eventOf('order.posted', {
      id: 'ord-123',
      tracking: 'AA123456789BR',
      posted_at: '2026-11-20 14:30:00',
    });

    expect(read(body)).toEqual({
      type: 'posted',
      labelId: 'ord-123',
      at: new Date('2026-11-20T14:30:00Z'),
      trackingCode: 'AA123456789BR',
    });
  });

  it.each(['2026-11-20T09:15:00Z', '2026-11-20T09:15:00+00:00', '2026-11-20T06:15:00-03:00'])(
    'aceita a data com fuso explícito %s, o formato da documentação do webhook',
    (postedAt) => {
      const body = eventOf('order.posted', { id: 'ord-123', posted_at: postedAt });

      expect(read(body)).toMatchObject({
        at: new Date('2026-11-20T09:15:00Z'),
        trackingCode: null,
      });
    },
  );

  it.each([
    ['sem a data', { id: 77, tracking: null }],
    ['com a data inválida', { id: 77, posted_at: 'ontem' }],
  ])('usa a hora atual na postagem %s, e fica sem código quando não há', (_case, data) => {
    vi.useFakeTimers({ now: new Date('2026-11-21T10:00:00Z') });

    expect(read(eventOf('order.posted', data))).toEqual({
      type: 'posted',
      labelId: '77',
      at: new Date('2026-11-21T10:00:00Z'),
      trackingCode: null,
    });
  });
});

describe('shipmentEventFromSignedBody: entrega (CCD110, R1)', () => {
  it('CA1: devolve a etiqueta e a data da entrega sem fuso lida como UTC', () => {
    const body = eventOf('order.delivered', {
      id: 'ord-123',
      delivered_at: '2026-11-22 15:40:00',
    });

    expect(read(body)).toEqual({
      type: 'delivered',
      labelId: 'ord-123',
      at: new Date('2026-11-22T15:40:00Z'),
    });
  });

  it('ignora o corpo assinado que não é JSON, em vez de lançar erro', () => {
    expect(read(Buffer.from('order.delivered'))).toBeNull();
  });

  it('CA1: sem a data da entrega, usa a hora atual', () => {
    vi.useFakeTimers({ now: new Date('2026-11-22T20:00:00Z') });

    expect(read(eventOf('order.delivered', { id: 'ord-123' }))).toMatchObject({
      at: new Date('2026-11-22T20:00:00Z'),
    });
  });
});

describe('shipmentEventFromSignedBody: eventos ignorados (CCD110, R22)', () => {
  it.each(['order.undelivered', 'order.cancelled'])(
    'CA23: ignora %s e registra no log o tipo e a etiqueta',
    (event) => {
      const info = vi.spyOn(logger, 'info').mockReturnValue();

      expect(read(eventOf(event, { id: 'ord-123' }))).toBeNull();
      expect(info).toHaveBeenCalledWith(
        { event, labelId: 'ord-123' },
        'Evento do Melhor Envio ignorado',
      );
    },
  );

  it('ignora um corpo fora do formato', () => {
    expect(read(bodyOf({ hello: 'world' }))).toBeNull();
  });
});

describe('shipmentEventFromSignedBody: assinatura (CCD109, R21; CCD110, R1)', () => {
  it.each([
    ['assinada com outro segredo', (body: Buffer) => signShippingWebhook(body, 'outro'), SECRET],
    ['sem assinatura', () => undefined, SECRET],
    ['com assinatura de outro tamanho', () => 'abc', SECRET],
    ['sem o segredo configurado', (body: Buffer) => signShippingWebhook(body, SECRET), undefined],
  ])('CA2: recusa a requisição %s', (_case, sign, secret) => {
    const body = eventOf('order.delivered', { id: 'ord-123' });

    expect(() => shipmentEventFromSignedBody(body, sign(body), secret)).toThrow(
      InvalidShippingSignatureError,
    );
  });
});
