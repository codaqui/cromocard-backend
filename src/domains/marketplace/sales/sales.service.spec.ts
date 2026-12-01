import { describe, expect, it } from 'vitest';

import { OrderNotFoundError } from '@/domains/marketplace/orders/orders.errors';

import { elisaSender, hoursAgo, salesServiceWith, storedSale } from './sales.doubles';
import { listSalesQuerySchema } from './sales.validator';

const query = (input: Record<string, string> = {}) => listSalesQuerySchema.parse(input);

const elisaSales = () => [
  storedSale({ id: 'pago-1', code: 1, createdAt: hoursAgo(2), paidAt: hoursAgo(1) }),
  storedSale({
    id: 'pago-2',
    code: 2,
    createdAt: hoursAgo(30),
    paidAt: hoursAgo(29),
    itemsAmount: '720.00',
  }),
  storedSale({
    id: 'enviado',
    code: 3,
    status: 'SHIPPED',
    shippingMethod: 'Jadlog .Package',
    itemsAmount: '235.00',
    trackingCode: 'JD1',
    trackingUrl: 'https://rastreio/JD1',
  }),
  storedSale({
    id: 'entregue',
    code: 4,
    status: 'DELIVERED',
    deliveredAt: hoursAgo(72),
    itemsAmount: '100.00',
  }),
  storedSale({
    id: 'concluido',
    code: 5,
    status: 'COMPLETED',
    deliveredAt: hoursAgo(300),
    createdAt: hoursAgo(320),
  }),
  storedSale({ id: 'cancelado', code: 6, status: 'CANCELED' }),
  storedSale({ id: 'aguardando', code: 7, status: 'AWAITING_PAYMENT', paidAt: null }),
  storedSale({
    id: 'antigo',
    code: 8,
    status: 'COMPLETED',
    createdAt: hoursAgo(40 * 24),
    deliveredAt: hoursAgo(38 * 24),
  }),
  storedSale({ id: 'do-fabio', code: 9, sellerId: 'fabio' }),
];

describe('SalesService.list (CCD109)', () => {
  it('CA1: abre em "Aguardando envio" com as contagens das abas, sem o aguardando pagamento', async () => {
    const { service } = salesServiceWith(elisaSales());

    const { items, meta } = await service.list('elisa', query());

    expect(items.map(({ id }) => id)).toEqual(['pago-1', 'pago-2']);
    expect(meta.counts).toEqual({ PAID: 2, SHIPPED: 1, DELIVERED: 2, CANCELED: 1 });
    expect(meta).toMatchObject({ page: 1, pageSize: 20, total: 2, totalPages: 1 });
  });

  it('CA1: cada venda paga traz o fim do prazo de 48 h, e a lista traz o comprador com a inicial do sobrenome', async () => {
    const { service } = salesServiceWith(elisaSales());

    const { items } = await service.list('elisa', query());

    expect(items[0]).toMatchObject({
      code: 1,
      shipBy: new Date(hoursAgo(1).getTime() + 48 * 3_600_000),
      itemsAmount: '1750.00',
      card: { name: 'Charizard VMAX', number: 'SV107', conditionName: 'Mint' },
      buyer: { displayName: 'Ana Beatriz L.', city: 'São Paulo', state: 'SP' },
    });
  });

  it('R2: a aba "Entregues" junta o entregue e o concluído, do mais recente para o mais antigo', async () => {
    const { service } = salesServiceWith(elisaSales());

    const { items } = await service.list('elisa', query({ tab: 'DELIVERED' }));

    expect(items.map(({ id, status }) => `${id}:${status}`)).toEqual([
      'entregue:DELIVERED',
      'concluido:COMPLETED',
    ]);
  });

  it('CA15: o pedido de 40 dias só aparece no período de 90 dias, e as contagens das abas seguem o período', async () => {
    const { service } = salesServiceWith(elisaSales());

    const thirty = await service.list('elisa', query({ tab: 'DELIVERED' }));
    const ninety = await service.list('elisa', query({ tab: 'DELIVERED', period: '90' }));

    expect(thirty.items.map(({ id }) => id)).not.toContain('antigo');
    expect(ninety.items.map(({ id }) => id)).toContain('antigo');
    expect(ninety.meta.counts.DELIVERED).toBe(3);
    expect(ninety.meta.summary).toEqual(thirty.meta.summary);
  });

  it('CA14: os cartões contam aguardando envio, em trânsito com as transportadoras, entregues no mês e na semana, e o valor retido', async () => {
    const { service } = salesServiceWith(elisaSales());

    const { meta } = await service.list('elisa', query({ period: '7' }));

    expect(meta.summary).toEqual({
      awaitingShipment: 2,
      inTransit: 1,
      inTransitCarriers: ['Jadlog'],
      deliveredThisMonth: 2,
      deliveredThisWeek: 1,
      retainedAmount: '2664.75',
    });
  });

  it('pagina de 20 em 20', async () => {
    const many = Array.from({ length: 25 }, (_, index) =>
      storedSale({ id: `pago-${index}`, code: index, createdAt: hoursAgo(index + 1) }),
    );
    const { service } = salesServiceWith(many);

    const second = await service.list('elisa', query({ page: '2' }));

    expect(second.items).toHaveLength(5);
    expect(second.meta).toMatchObject({ page: 2, total: 25, totalPages: 2 });
  });
});

describe('SalesService.findDetail (CCD109)', () => {
  it('CA2, CA17: traz o endereço com o nome completo, o frete, o pacote, o remetente, o líquido e os dias de liberação', async () => {
    const { service } = salesServiceWith(elisaSales());

    const detail = await service.findDetail('pago-1', 'elisa');

    expect(detail).toMatchObject({
      shippingMethod: 'Correios SEDEX',
      shippingAmount: '38.40',
      shippingAddress: {
        recipientName: 'Ana Beatriz Lima',
        street: 'Rua Augusta',
        zipCode: '01304-001',
      },
      package: { lengthCm: 16, widthCm: 11, heightCm: 2, weightKg: 0.1, declaredValue: '1750.00' },
      sender: { street: 'Rua Augusta', number: '900', city: 'São Paulo', state: 'SP' },
      senderMissing: [],
      requiresAgency: false,
      platformFee: '87.50',
      netAmount: '1662.50',
      releaseDays: 7,
    });
  });

  it('CA20: o vendedor sem endereço principal fica sem remetente e com o endereço na lista do que falta', async () => {
    const { service } = salesServiceWith([
      storedSale({ seller: { ...elisaSender, addresses: [], phone: null } }),
    ]);

    await expect(service.findDetail('charizard', 'elisa')).resolves.toMatchObject({
      sender: null,
      senderMissing: ['phone', 'address'],
    });
  });

  it('o cancelado sem pagamento fica sem prazo, e a carta sem condição fica sem o nome dela', async () => {
    const { service } = salesServiceWith([
      storedSale({
        status: 'CANCELED',
        paidAt: null,
        listing: { card: { name: 'Pikachu', number: null, frontImageUrl: null }, condition: null },
      }),
    ]);

    const { items } = await service.list('elisa', query({ tab: 'CANCELED' }));

    expect(items[0]).toMatchObject({
      shipBy: null,
      card: { name: 'Pikachu', conditionName: null },
    });
  });

  it('CA19: o pedido da Jadlog pede a agência', async () => {
    const { service } = salesServiceWith(elisaSales());

    await expect(service.findDetail('enviado', 'elisa')).resolves.toMatchObject({
      requiresAgency: true,
    });
  });

  it.each([
    ['de outro vendedor', 'do-fabio'],
    ['aguardando pagamento', 'aguardando'],
    ['que não existe', 'nenhum'],
  ])('CA8: responde 404 ao pedido %s', async (_case, id) => {
    const { service } = salesServiceWith(elisaSales());

    await expect(service.findDetail(id, 'elisa')).rejects.toBeInstanceOf(OrderNotFoundError);
  });
});
