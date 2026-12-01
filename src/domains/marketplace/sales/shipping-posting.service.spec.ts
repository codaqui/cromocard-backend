import { describe, expect, it, vi } from 'vitest';

import { logger } from '@/config/logger';
import {
  FAKE_WEBHOOK_SECRET,
  FakeShippingProvider,
} from '@/providers/shipping/fake.shipping-provider';
import { InvalidShippingSignatureError } from '@/providers/shipping/shipping.errors';
import { signShippingWebhook } from '@/providers/shipping/shipping-webhook';

import { localPostingFor, simulateLocalPosting } from './local-posting-simulator';
import { ShippingPostingService } from './shipping-posting.service';
import { InMemoryShippingLabels, storedLabelOrder } from './shipping-labels.doubles';

const shipped = () =>
  storedLabelOrder({
    status: 'SHIPPED',
    shippingLabelId: 'fake-1',
    trackingCode: 'ME123',
    trackingUrl: 'https://www.melhorrastreio.com.br/rastreio/ME123',
    shippedAt: new Date('2026-11-19T14:00:00Z'),
  });

function postingServiceWith(orders = [shipped()]) {
  const repository = new InMemoryShippingLabels(orders);
  const logger = { info: vi.fn() };
  const service = new ShippingPostingService({
    repository,
    provider: new FakeShippingProvider(),
    logger,
  });
  return { service, repository, logger };
}

const signed = (payload: unknown) => {
  const body = Buffer.from(JSON.stringify(payload));
  return { body, signature: signShippingWebhook(body, FAKE_WEBHOOK_SECRET) };
};

const postedEvent = (id: string) => ({
  event: 'order.posted',
  data: { id, tracking: 'AA123456789BR', posted_at: '2026-11-20T09:15:00Z' },
});

describe('ShippingPostingService (CCD109, R21)', () => {
  it('CA21: grava a data da postagem e o código da transportadora no pedido enviado daquela etiqueta', async () => {
    const { service, repository } = postingServiceWith();
    const { body, signature } = signed(postedEvent('fake-1'));

    await service.receive(body, signature);

    expect(repository.orders[0]).toMatchObject({
      shippedAt: new Date('2026-11-20T09:15:00Z'),
      trackingCode: 'AA123456789BR',
      trackingUrl: 'https://www.melhorrastreio.com.br/rastreio/AA123456789BR',
    });
  });

  it('CA21: a etiqueta desconhecida não muda nada', async () => {
    const { service, repository, logger } = postingServiceWith();
    const before = { ...repository.orders[0] };
    const { body, signature } = signed(postedEvent('outra'));

    await service.receive(body, signature);

    expect(repository.orders[0]).toEqual(before);
    expect(logger.info).toHaveBeenCalledWith(
      { labelId: 'outra', applied: false },
      'Postagem da etiqueta recebida',
    );
  });

  it('CA21: o evento repetido grava o mesmo resultado', async () => {
    const { service, repository } = postingServiceWith();
    const { body, signature } = signed(postedEvent('fake-1'));

    await service.receive(body, signature);
    const first = { ...repository.orders[0] };
    await service.receive(body, signature);

    expect(repository.orders[0]).toEqual(first);
  });

  it('mantém o código atual quando a postagem não traz o da transportadora', async () => {
    const { service, repository } = postingServiceWith();
    const { body, signature } = signed({
      event: 'order.posted',
      data: { id: 'fake-1', posted_at: '2026-11-20T09:15:00Z' },
    });

    await service.receive(body, signature);

    expect(repository.orders[0]).toMatchObject({
      trackingCode: 'ME123',
      shippedAt: new Date('2026-11-20T09:15:00Z'),
    });
  });

  it('ignora outro evento', async () => {
    const { service, logger } = postingServiceWith();
    const { body, signature } = signed({ event: 'order.delivered', data: { id: 'fake-1' } });

    await service.receive(body, signature);

    expect(logger.info).not.toHaveBeenCalled();
  });

  it('CA21: recusa a assinatura inválida sem mudar nada', async () => {
    const { service, repository } = postingServiceWith();
    const before = { ...repository.orders[0] };
    const { body } = signed(postedEvent('fake-1'));

    await expect(service.receive(body, 'assinatura-errada')).rejects.toBeInstanceOf(
      InvalidShippingSignatureError,
    );
    expect(repository.orders[0]).toEqual(before);
  });
});

describe('simulação local da postagem (R12)', () => {
  it('posta a etiqueta alguns segundos depois da compra, só com o frete falso em desenvolvimento', () => {
    vi.useFakeTimers();
    const applier = { apply: vi.fn().mockResolvedValue(undefined) };

    simulateLocalPosting(applier, 1000)('fake-1');
    vi.advanceTimersByTime(1000);

    expect(applier.apply).toHaveBeenCalledWith(
      expect.objectContaining({ labelId: 'fake-1', trackingCode: null }),
    );
    expect(
      localPostingFor({ SHIPPING_DRIVER: 'fake', NODE_ENV: 'development' }, applier),
    ).toBeTypeOf('function');
    expect(localPostingFor({ SHIPPING_DRIVER: 'fake', NODE_ENV: 'test' }, applier)).toBeUndefined();
    expect(
      localPostingFor({ SHIPPING_DRIVER: 'melhor-envio', NODE_ENV: 'development' }, applier),
    ).toBeUndefined();
    vi.useRealTimers();
  });

  it('registra no log a falha da postagem simulada, sem deixar a promessa rejeitada solta', async () => {
    vi.useFakeTimers();
    const error = vi.spyOn(logger, 'error').mockImplementation(() => undefined);
    const applier = { apply: vi.fn().mockRejectedValue(new Error('banco fora do ar')) };

    simulateLocalPosting(applier, 1000)('fake-1');
    await vi.advanceTimersByTimeAsync(1000);

    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ labelId: 'fake-1' }),
      'Falha ao simular a postagem',
    );
    error.mockRestore();
    vi.useRealTimers();
  });
});
