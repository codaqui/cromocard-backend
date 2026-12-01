import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  FAKE_WEBHOOK_SECRET,
  FakeShippingProvider,
} from '@/providers/shipping/fake.shipping-provider';
import { InvalidShippingSignatureError } from '@/providers/shipping/shipping.errors';
import { signShippingWebhook } from '@/providers/shipping/shipping-webhook';

import {
  localShipmentFor,
  type ShipmentEventApplier,
  simulateLocalShipment,
} from './local-posting-simulator';
import { ShippingEventsService } from './shipping-events.service';

function eventsServiceWith() {
  const postings = { apply: vi.fn(() => Promise.resolve()) };
  const deliveries = { apply: vi.fn(() => Promise.resolve()) };
  const log = { info: vi.fn() };
  const service = new ShippingEventsService({
    provider: new FakeShippingProvider(),
    postings,
    deliveries,
    logger: log,
  });
  return { service, postings, deliveries, log };
}

const signed = (event: string, data: Record<string, unknown>) => {
  const body = Buffer.from(JSON.stringify({ event, data }));
  return { body, signature: signShippingWebhook(body, FAKE_WEBHOOK_SECRET) };
};

afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('ShippingEventsService (CCD109, R21; CCD110, R1 e R22)', () => {
  it('CCD109 CA21: manda o order.posted para a postagem', async () => {
    const { service, postings, deliveries } = eventsServiceWith();
    const { body, signature } = signed('order.posted', {
      id: 'fake-1',
      tracking: 'AA123456789BR',
      posted_at: '2026-11-20T09:15:00+00:00',
    });

    await service.receive(body, signature);

    expect(postings.apply).toHaveBeenCalledWith({
      type: 'posted',
      labelId: 'fake-1',
      at: new Date('2026-11-20T09:15:00Z'),
      trackingCode: 'AA123456789BR',
    });
    expect(deliveries.apply).not.toHaveBeenCalled();
  });

  it('CA1: manda o order.delivered para a entrega', async () => {
    const { service, postings, deliveries } = eventsServiceWith();
    const { body, signature } = signed('order.delivered', {
      id: 'fake-1',
      delivered_at: '2026-11-22T18:40:00+00:00',
    });

    await service.receive(body, signature);

    expect(deliveries.apply).toHaveBeenCalledWith({
      type: 'delivered',
      labelId: 'fake-1',
      at: new Date('2026-11-22T18:40:00Z'),
    });
    expect(postings.apply).not.toHaveBeenCalled();
  });

  it.each(['order.undelivered', 'order.cancelled'])(
    'CA23: ignora o %s sem mudar nada e registra no log o tipo e a etiqueta',
    async (event) => {
      const { service, postings, deliveries, log } = eventsServiceWith();
      const { body, signature } = signed(event, { id: 'fake-1' });

      await service.receive(body, signature);

      expect(postings.apply).not.toHaveBeenCalled();
      expect(deliveries.apply).not.toHaveBeenCalled();
      expect(log.info).toHaveBeenCalledWith(
        { event, labelId: 'fake-1' },
        'Evento do Melhor Envio ignorado',
      );
    },
  );

  it('ignora o corpo assinado fora do formato, sem aplicar nem registrar nada', async () => {
    const { service, postings, deliveries, log } = eventsServiceWith();
    const body = Buffer.from('não é json');

    await service.receive(body, signShippingWebhook(body, FAKE_WEBHOOK_SECRET));

    expect(postings.apply).not.toHaveBeenCalled();
    expect(deliveries.apply).not.toHaveBeenCalled();
    expect(log.info).not.toHaveBeenCalled();
  });

  it('CA2: recusa a assinatura inválida sem chamar a postagem nem a entrega', async () => {
    const { service, postings, deliveries } = eventsServiceWith();
    const { body } = signed('order.delivered', { id: 'fake-1' });

    await expect(service.receive(body, 'assinatura-errada')).rejects.toBeInstanceOf(
      InvalidShippingSignatureError,
    );
    expect(postings.apply).not.toHaveBeenCalled();
    expect(deliveries.apply).not.toHaveBeenCalled();
  });
});

describe('simulação local do frete (CCD109, R12; CCD110, R21)', () => {
  const failures = { error: vi.fn() };
  const delays = { postingMs: 1000, deliveryMs: 2000 };

  it('CA22: posta alguns segundos depois da compra e entrega alguns segundos depois da postagem', async () => {
    vi.useFakeTimers();
    const applied: string[] = [];
    const events: ShipmentEventApplier = {
      apply: (event) => {
        applied.push(`${event.type}:${event.labelId}`);
        return Promise.resolve();
      },
    };

    simulateLocalShipment(events, failures, delays)('fake-1');
    await vi.advanceTimersByTimeAsync(1000);
    const afterPosting = [...applied];
    await vi.advanceTimersByTimeAsync(2000);

    expect(afterPosting).toEqual(['posted:fake-1']);
    expect(applied).toEqual(['posted:fake-1', 'delivered:fake-1']);
  });

  it('registra no log a falha da simulação e não entrega o que não foi postado', async () => {
    vi.useFakeTimers();
    const logged = { error: vi.fn() };
    const events = { apply: vi.fn(() => Promise.reject(new Error('banco fora do ar'))) };

    simulateLocalShipment(events, logged, delays)('fake-1');
    await vi.advanceTimersByTimeAsync(3000);

    expect(events.apply).toHaveBeenCalledTimes(1);
    expect(logged.error).toHaveBeenCalledWith(
      expect.objectContaining({ labelId: 'fake-1' }),
      'Falha na simulação local do frete',
    );
  });

  it('CA22: só simula com o frete falso em desenvolvimento', () => {
    const events = { apply: vi.fn(() => Promise.resolve()) };

    expect(
      localShipmentFor({ SHIPPING_DRIVER: 'fake', NODE_ENV: 'development' }, events, failures),
    ).toBeTypeOf('function');
    expect(
      localShipmentFor({ SHIPPING_DRIVER: 'fake', NODE_ENV: 'test' }, events, failures),
    ).toBeUndefined();
    expect(
      localShipmentFor(
        { SHIPPING_DRIVER: 'melhor-envio', NODE_ENV: 'development' },
        events,
        failures,
      ),
    ).toBeUndefined();
  });
});
