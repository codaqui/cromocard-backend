import { describe, expect, it } from 'vitest';

import { OrderStatus, PaymentStatus } from '@/generated/prisma/enums';

import {
  buyerOrdersServiceWith,
  deliveredMessi,
  type StoredBuyerOrder,
} from './buyer-orders.doubles';
import { OrderNotFoundError } from './orders.errors';

const page = { page: 1, pageSize: 20 };

const order = (id: string, status: OrderStatus, day: number): StoredBuyerOrder =>
  deliveredMessi({ id, status, code: day, createdAt: new Date(Date.UTC(2026, 10, day)) });

const fiveOrders = () => [
  order('entregue', OrderStatus.DELIVERED, 18),
  order('enviado', OrderStatus.SHIPPED, 17),
  order('pago', OrderStatus.PAID, 15),
  order('concluido', OrderStatus.COMPLETED, 10),
  order('cancelado', OrderStatus.CANCELED, 9),
  { ...order('de-outro', OrderStatus.SHIPPED, 20), buyerId: 'bruno' },
];

describe('BuyerOrdersService.list', () => {
  it('CA1: devolve só os pedidos do comprador, do mais recente ao mais antigo, com número, carta, vendedor, data, total e status', async () => {
    const { service } = buyerOrdersServiceWith(fiveOrders());

    const { items } = await service.list('ana', page);

    expect(items.map(({ id }) => id)).toEqual([
      'entregue',
      'enviado',
      'pago',
      'concluido',
      'cancelado',
    ]);
    expect(items[0]).toEqual({
      id: 'entregue',
      code: 18,
      status: OrderStatus.DELIVERED,
      createdAt: new Date(Date.UTC(2026, 10, 18)),
      totalAmount: '1788.40',
      card: { name: 'Lionel Messi', frontImageUrl: 'https://img/messi.png' },
      seller: { username: 'tiago_trocas', name: 'Tiago' },
    });
  });

  it('CA2: a aba Enviado traz só o enviado, e as contagens valem para todas as abas', async () => {
    const { service } = buyerOrdersServiceWith(fiveOrders());

    const { items, meta } = await service.list('ana', { ...page, status: OrderStatus.SHIPPED });

    expect(items.map(({ id }) => id)).toEqual(['enviado']);
    expect(meta.total).toBe(1);
    expect(meta.counts).toEqual({
      ALL: 5,
      AWAITING_PAYMENT: 0,
      PAID: 1,
      SHIPPED: 1,
      DELIVERED: 1,
      COMPLETED: 1,
      CANCELED: 1,
    });
  });

  it('CA12: com 25 pedidos, a página 1 traz os 20 mais recentes e a página 2 os 5 restantes', async () => {
    const orders = Array.from({ length: 25 }, (_, index) =>
      order(`p${index + 1}`, OrderStatus.PAID, index + 1),
    );
    const { service } = buyerOrdersServiceWith(orders);

    const first = await service.list('ana', page);
    const second = await service.list('ana', { ...page, page: 2 });

    expect(first.items).toHaveLength(20);
    expect(first.items[0]?.id).toBe('p25');
    expect(first.meta).toMatchObject({ page: 1, pageSize: 20, total: 25, totalPages: 2 });
    expect(second.items.map(({ id }) => id)).toEqual(['p5', 'p4', 'p3', 'p2', 'p1']);
  });

  it('CA6: sem pedidos, a lista vem vazia e todas as contagens em zero', async () => {
    const { service } = buyerOrdersServiceWith([]);

    const { items, meta } = await service.list('ana', page);

    expect(items).toEqual([]);
    expect(meta).toMatchObject({ total: 0, totalPages: 0, counts: { ALL: 0, DELIVERED: 0 } });
  });
});

describe('BuyerOrdersService.findDetail', () => {
  it('CA3, CA16: o pedido entregue traz linha do tempo, rastreio, endereço, carta com coleção e condição, vendedor com cidade e os valores', async () => {
    const { service } = buyerOrdersServiceWith([deliveredMessi()]);

    const detail = await service.findDetail('messi', 'ana');

    expect(detail).toMatchObject({
      code: 88213,
      cardName: 'Lionel Messi',
      listingId: 'listing-messi',
      shippingMethod: 'Correios SEDEX',
      trackingCode: 'AA123456789BR',
      trackingUrl: 'https://rastreio/AA123456789BR',
      itemsAmount: '1750.00',
      shippingAmount: '38.40',
      totalAmount: '1788.40',
      card: {
        name: 'Lionel Messi',
        number: '10',
        albumName: 'Copa do Mundo 2026',
        condition: 'Bom',
      },
      seller: { username: 'tiago_trocas', name: 'Tiago', city: 'São Paulo', state: 'SP' },
      buyerName: 'Gabriel Nascimento',
      shippingAddress: { street: 'Av. Paulista', number: '1800', zipCode: '01310-200' },
      timeline: {
        paidAt: new Date('2026-11-18T17:32:00Z'),
        shippedAt: new Date('2026-11-19T12:12:00Z'),
        deliveredAt: new Date('2026-11-20T13:05:00Z'),
        releasedAt: null,
      },
      refunded: false,
      refundedAt: null,
    });
  });

  it('CA4: entregue em 20/11 libera em 27/11 e permite confirmar o recebimento', async () => {
    const { service } = buyerOrdersServiceWith([deliveredMessi()]);

    const detail = await service.findDetail('messi', 'ana');

    expect(detail.releaseAt).toEqual(new Date('2026-11-27T13:05:00Z'));
    expect(detail.canConfirmReceipt).toBe(true);
  });

  it('CA4: concluído mostra a data da liberação na linha do tempo e não oferece o botão', async () => {
    const releasedAt = new Date('2026-11-27T13:05:00Z');
    const { service } = buyerOrdersServiceWith([
      deliveredMessi({ status: OrderStatus.COMPLETED, releasedAt }),
    ]);

    const detail = await service.findDetail('messi', 'ana');

    expect(detail.timeline.releasedAt).toEqual(releasedAt);
    expect(detail).toMatchObject({ releaseAt: null, canConfirmReceipt: false });
  });

  it('CA7: cancelado por expiração traz o motivo e nenhum reembolso', async () => {
    const expired = deliveredMessi({
      status: OrderStatus.CANCELED,
      cancelReason: 'pagamento não concluído',
      paidAt: null,
      payment: { status: PaymentStatus.REJECTED, refundedAt: null },
    });
    const { service } = buyerOrdersServiceWith([expired]);

    const detail = await service.findDetail('messi', 'ana');

    expect(detail).toMatchObject({
      cancelReason: 'pagamento não concluído',
      refunded: false,
      refundedAt: null,
    });
  });

  it('CA7: cancelado pelo administrador depois de pago traz o motivo e o reembolso no cartão', async () => {
    const refundedAt = new Date('2026-11-21T10:00:00Z');
    const canceled = deliveredMessi({
      status: OrderStatus.CANCELED,
      cancelReason: 'Vendedor não enviou a carta no prazo.',
      payment: { status: PaymentStatus.REFUNDED, refundedAt },
    });
    const { service } = buyerOrdersServiceWith([canceled]);

    const detail = await service.findDetail('messi', 'ana');

    expect(detail).toMatchObject({
      refunded: true,
      refundedAt,
      cancelReason: 'Vendedor não enviou a carta no prazo.',
    });
  });

  it('mostra a carta sem coleção e sem condição, e o vendedor sem cidade, quando esses dados faltam', async () => {
    const bare = deliveredMessi({
      listing: {
        card: { name: 'Carta', number: null, frontImageUrl: null, album: null },
        condition: null,
      },
      seller: { username: null, name: 'Tiago', addresses: [] },
      payment: null,
    });
    const { service } = buyerOrdersServiceWith([bare]);

    const detail = await service.findDetail('messi', 'ana');

    expect(detail.card).toEqual({
      name: 'Carta',
      number: null,
      frontImageUrl: null,
      albumName: null,
      condition: null,
    });
    expect(detail.seller).toEqual({ username: null, name: 'Tiago', city: null, state: null });
    expect(detail.refunded).toBe(false);
  });

  it('CA8: o pedido de outro comprador responde não encontrado', async () => {
    const { service } = buyerOrdersServiceWith([deliveredMessi({ buyerId: 'bruno' })]);

    await expect(service.findDetail('messi', 'ana')).rejects.toBeInstanceOf(OrderNotFoundError);
  });
});
