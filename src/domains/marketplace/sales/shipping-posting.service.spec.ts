import { describe, expect, it, vi } from 'vitest';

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
  const service = new ShippingPostingService({ repository, logger });
  return { service, repository, logger };
}

const posting = (labelId: string, trackingCode: string | null = 'AA123456789BR') => ({
  labelId,
  at: new Date('2026-11-20T09:15:00Z'),
  trackingCode,
});

describe('ShippingPostingService (CCD109, R21)', () => {
  it('CA21: grava a data da postagem e o código da transportadora no pedido enviado daquela etiqueta', async () => {
    const { service, repository } = postingServiceWith();

    await service.apply(posting('fake-1'));

    expect(repository.orders[0]).toMatchObject({
      shippedAt: new Date('2026-11-20T09:15:00Z'),
      trackingCode: 'AA123456789BR',
      trackingUrl: 'https://www.melhorrastreio.com.br/rastreio/AA123456789BR',
    });
  });

  it('CA21: a etiqueta desconhecida não muda nada', async () => {
    const { service, repository, logger } = postingServiceWith();
    const before = { ...repository.orders[0] };

    await service.apply(posting('outra'));

    expect(repository.orders[0]).toEqual(before);
    expect(logger.info).toHaveBeenCalledWith(
      { labelId: 'outra', applied: false },
      'Postagem da etiqueta recebida',
    );
  });

  it('CA21: o evento repetido grava o mesmo resultado', async () => {
    const { service, repository } = postingServiceWith();

    await service.apply(posting('fake-1'));
    const first = { ...repository.orders[0] };
    await service.apply(posting('fake-1'));

    expect(repository.orders[0]).toEqual(first);
  });

  it('mantém o código atual quando a postagem não traz o da transportadora', async () => {
    const { service, repository } = postingServiceWith();

    await service.apply(posting('fake-1', null));

    expect(repository.orders[0]).toMatchObject({
      trackingCode: 'ME123',
      shippedAt: new Date('2026-11-20T09:15:00Z'),
    });
  });
});
