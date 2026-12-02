import { describe, expect, it, vi } from 'vitest';

import { InMemoryMailProvider } from '@/providers/mail/memory.mail-provider';

import { ShippingDeliveryService } from './shipping-delivery.service';
import { InMemoryShippingLabels, storedLabelOrder } from './shipping-labels.doubles';

const DELIVERED_AT = new Date('2026-11-22T18:40:00Z');

const shipped = (overrides = {}) =>
  storedLabelOrder({ status: 'SHIPPED', shippingLabelId: 'fake-1', ...overrides });

function deliveryServiceWith(orders = [shipped()], releaseDays = 7) {
  const repository = new InMemoryShippingLabels(orders);
  const mail = new InMemoryMailProvider();
  const logger = { info: vi.fn(), error: vi.fn() };
  const service = new ShippingDeliveryService({
    repository,
    transaction: repository.transaction,
    mail,
    orderUrl: (id) => `https://cromocard.dev/pedidos/${id}`,
    releaseDays,
    logger,
  });
  return { service, repository, mail, logger };
}

describe('ShippingDeliveryService (CCD110, R1 e R3)', () => {
  it('CA1: marca o pedido enviado daquela etiqueta como entregue, com a data do aviso', async () => {
    const { service, repository, logger } = deliveryServiceWith();

    await service.apply({ labelId: 'fake-1', at: DELIVERED_AT });

    expect(repository.orders[0]).toMatchObject({ status: 'DELIVERED', deliveredAt: DELIVERED_AT });
    expect(logger.info).toHaveBeenCalledWith(
      { labelId: 'fake-1', applied: true },
      'Entrega da etiqueta recebida',
    );
  });

  it('CA1: avisa o comprador com o número do pedido, a data da liberação 7 dias depois e o link', async () => {
    const { service, mail } = deliveryServiceWith();

    await service.apply({ labelId: 'fake-1', at: DELIVERED_AT });

    expect(mail.sent).toHaveLength(1);
    expect(mail.sent[0]).toMatchObject({
      to: 'ana@cromocard.dev',
      subject: 'Sua carta Charizard VMAX foi entregue — confira e confirme o recebimento',
    });
    expect(mail.sent[0]?.text).toContain('Pedido #PED-00042 • Charizard VMAX');
    expect(mail.sent[0]?.text).toContain('liberado ao vendedor em 29/11/2026');
    expect(mail.sent[0]?.text).toContain('https://cromocard.dev/pedidos/charizard');
  });

  it('CA1: com PAYMENT_RELEASE_DAYS=0, a liberação é no mesmo dia', async () => {
    const { service, mail } = deliveryServiceWith([shipped()], 0);

    await service.apply({ labelId: 'fake-1', at: DELIVERED_AT });

    expect(mail.sent[0]?.text).toContain('liberado ao vendedor em 22/11/2026');
  });

  it('CA2: o mesmo aviso duas vezes muda o pedido uma vez e manda um e-mail só', async () => {
    const { service, repository, mail } = deliveryServiceWith();

    await service.apply({ labelId: 'fake-1', at: DELIVERED_AT });
    await service.apply({ labelId: 'fake-1', at: new Date('2026-11-23T10:00:00Z') });

    expect(repository.orders[0]?.deliveredAt).toEqual(DELIVERED_AT);
    expect(mail.sent).toHaveLength(1);
  });

  it('CA2: a etiqueta desconhecida não muda nada nem manda e-mail', async () => {
    const { service, repository, mail, logger } = deliveryServiceWith();
    const before = { ...repository.orders[0] };

    await service.apply({ labelId: 'outra', at: DELIVERED_AT });

    expect(repository.orders[0]).toEqual(before);
    expect(mail.sent).toEqual([]);
    expect(logger.info).toHaveBeenCalledWith(
      { labelId: 'outra', applied: false },
      'Entrega da etiqueta recebida',
    );
  });

  it('CA19: o pedido com problema relatado fica entregue, e o e-mail sai sem a data da liberação', async () => {
    const { service, repository, mail } = deliveryServiceWith([
      shipped({ problemReportedAt: new Date('2026-11-21T10:00:00Z') }),
    ]);

    await service.apply({ labelId: 'fake-1', at: DELIVERED_AT });

    expect(repository.orders[0]?.status).toBe('DELIVERED');
    expect(mail.sent[0]?.text).not.toContain('liberado ao vendedor');
  });

  it('a falha no e-mail vai para o log e não desfaz a entrega', async () => {
    const { service, repository, mail, logger } = deliveryServiceWith();
    vi.spyOn(mail, 'send').mockRejectedValue(new Error('SMTP fora do ar'));

    await service.apply({ labelId: 'fake-1', at: DELIVERED_AT });
    await vi.waitFor(() => expect(logger.error).toHaveBeenCalled());

    expect(repository.orders[0]?.status).toBe('DELIVERED');
  });
});
