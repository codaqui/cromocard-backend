import { describe, expect, it } from 'vitest';

import { Prisma } from '@/generated/prisma/client';
import { OrderStatus, PaymentStatus, StripeAccountStatus } from '@/generated/prisma/enums';

import { tabCountsOf, toAdminOrderDetail, toAdminOrderListItem } from './admin-order.view';
import { adminOrder, hoursAgo, NOW, ORDER_ID, RELEASE_DAYS } from './admin-orders.doubles';

const DAY_IN_MS = 24 * 60 * 60 * 1000;
const context = { now: NOW, releaseDays: RELEASE_DAYS };

describe('toAdminOrderListItem (CCD111, R4)', () => {
  it('CA1: traz o número cru, a data, a carta, comprador e vendedor sem e-mail, o valor e o status', () => {
    expect(toAdminOrderListItem(adminOrder(), context)).toEqual({
      id: ORDER_ID,
      code: 42,
      createdAt: hoursAgo(80),
      status: OrderStatus.DELIVERED,
      card: { name: 'Charizard VMAX Shiny', frontImageUrl: 'https://cdn/charizard.png' },
      buyer: {
        id: '0193a000-0000-7000-8000-0000000000b1',
        name: 'Carla Souza',
        username: 'carla_cards',
      },
      seller: {
        id: '0193a000-0000-7000-8000-0000000000c1',
        name: 'Elisa Martins',
        username: 'elisa_tcg',
      },
      totalAmount: '1788.40',
      late: false,
      releasePending: false,
      problemReported: false,
      statusDetail: {
        kind: 'RELEASES_ON',
        at: new Date(hoursAgo(20).getTime() + RELEASE_DAYS * DAY_IN_MS),
      },
    });
  });
});

describe('toAdminOrderDetail (CCD111, R7, R18)', () => {
  it('CA3: mostra a taxa de 5% e o líquido de prévia, a cobrança e "Aguardando liberação"', () => {
    const detail = toAdminOrderDetail(adminOrder(), context);

    expect(detail.payment).toEqual({
      itemsAmount: '1750.00',
      shippingAmount: '38.40',
      shippingMethod: 'Correios SEDEX',
      totalAmount: '1788.40',
      platformFee: '87.50',
      sellerNetAmount: '1662.50',
      chargeId: 'ch_fake_42',
      transferId: null,
    });
    expect(detail.releaseDays).toBe(7);
    expect(detail.timeline).toEqual({
      paidAt: hoursAgo(76),
      shippedAt: hoursAgo(60),
      deliveredAt: hoursAgo(20),
      releaseAt: new Date(hoursAgo(20).getTime() + 7 * DAY_IN_MS),
      releasedAt: null,
      canceledAt: null,
    });
    expect(detail.shipping).toEqual({
      method: 'Correios SEDEX',
      trackingCode: 'AA123456789BR',
      trackingUrl: 'https://www.melhorrastreio.com.br/rastreio/AA123456789BR',
    });
  });

  it('CA3: a carta traz a categoria do álbum, o álbum e a condição; o vendedor, a conta Stripe pronta', () => {
    const detail = toAdminOrderDetail(adminOrder(), context);

    expect(detail.card).toEqual({
      name: 'Charizard VMAX Shiny',
      frontImageUrl: 'https://cdn/charizard.png',
      category: 'Pokémon TCG',
      album: 'Destinos Brilhantes',
      condition: 'Near Mint',
    });
    expect(detail.seller).toEqual({
      id: '0193a000-0000-7000-8000-0000000000c1',
      name: 'Elisa Martins',
      username: 'elisa_tcg',
      stripeAccountReady: true,
    });
    expect(detail.buyer).not.toHaveProperty('email');
  });

  it('a carta avulsa usa a categoria da carta, e sem condição a condição fica vazia', () => {
    const detail = toAdminOrderDetail(
      adminOrder({
        listing: {
          card: {
            name: 'Black Lotus',
            frontImageUrl: null,
            album: null,
            category: { name: 'Magic' },
          },
          condition: null,
        },
      }),
      context,
    );

    expect(detail.card).toMatchObject({ category: 'Magic', album: null, condition: '' });
  });

  it('a carta sem álbum nem categoria fica sem categoria', () => {
    const detail = toAdminOrderDetail(
      adminOrder({
        listing: {
          card: { name: 'Sem nada', frontImageUrl: null, album: null, category: null },
          condition: { name: 'Bom' },
        },
      }),
      context,
    );

    expect(detail.card.category).toBeNull();
  });

  it('R18: o vendedor com a conta ainda em verificação não tem a conta Stripe pronta', () => {
    const order = adminOrder();
    const seller = { ...order.seller, stripeAccountStatus: StripeAccountStatus.VERIFYING };

    expect(toAdminOrderDetail({ ...order, seller }, context).seller.stripeAccountReady).toBe(false);
  });

  it('CA6: o concluído mostra a taxa gravada na liberação, a transferência e a data, sem ações', () => {
    const detail = toAdminOrderDetail(
      adminOrder({
        status: OrderStatus.COMPLETED,
        platformFee: new Prisma.Decimal('90.00'),
        stripeTransferId: 'tr_fake_42',
        releasedAt: hoursAgo(2),
      }),
      context,
    );

    expect(detail.payment).toMatchObject({
      platformFee: '90.00',
      sellerNetAmount: '1660.00',
      transferId: 'tr_fake_42',
    });
    expect(detail.timeline).toMatchObject({ releaseAt: null, releasedAt: hoursAgo(2) });
    expect(detail.actions).toEqual({ canCancel: false, canRelease: false });
  });

  it('CA4: o cancelado mostra o motivo e a data do reembolso, sem ações', () => {
    const detail = toAdminOrderDetail(
      adminOrder({
        status: OrderStatus.CANCELED,
        cancelReason: 'Carta danificada',
        payment: {
          status: PaymentStatus.REFUNDED,
          chargeId: 'ch_fake_42',
          refundedAt: hoursAgo(1),
        },
      }),
      context,
    );

    expect(detail).toMatchObject({
      cancelReason: 'Carta danificada',
      statusDetail: { kind: 'REFUNDED' },
      actions: { canCancel: false, canRelease: false },
    });
    expect(detail.timeline.canceledAt).toEqual(hoursAgo(1));
  });

  it('CA22: o problema relatado aparece com a descrição e a data em qualquer status', () => {
    const problem = { problemDescription: 'Borda dobrada', problemReportedAt: hoursAgo(5) };

    expect(toAdminOrderDetail(adminOrder(problem), context).problem).toEqual({
      description: 'Borda dobrada',
      reportedAt: hoursAgo(5),
    });
    expect(
      toAdminOrderDetail(adminOrder({ ...problem, status: OrderStatus.COMPLETED }), context)
        .problem,
    ).not.toBeNull();
    expect(toAdminOrderDetail(adminOrder(), context).problem).toBeNull();
  });

  it('o pedido sem pagamento fica sem cobrança e sem data de cancelamento', () => {
    const detail = toAdminOrderDetail(adminOrder({ payment: null }), context);

    expect(detail.payment.chargeId).toBeNull();
    expect(detail.timeline.canceledAt).toBeNull();
  });

  it.each([
    [OrderStatus.PAID, { canCancel: true, canRelease: false }],
    [OrderStatus.DELIVERED, { canCancel: true, canRelease: true }],
    [OrderStatus.AWAITING_PAYMENT, { canCancel: false, canRelease: false }],
  ])('CA7 e CA8: o detalhe do pedido %s oferece %o', (status, actions) => {
    expect(toAdminOrderDetail(adminOrder({ status }), context).actions).toEqual(actions);
  });
});

describe('tabCountsOf (CCD111, R6)', () => {
  it('CA22: soma os status em "Todos", zera os que faltam e traz o problema relatado', () => {
    const counts = tabCountsOf({
      statuses: [
        { status: OrderStatus.PAID, count: 6 },
        { status: OrderStatus.DELIVERED, count: 9 },
      ],
      problemReported: 1,
    });

    expect(counts).toEqual({
      ALL: 15,
      AWAITING_PAYMENT: 0,
      PAID: 6,
      SHIPPED: 0,
      DELIVERED: 9,
      COMPLETED: 0,
      CANCELED: 0,
      PROBLEM_REPORTED: 1,
    });
  });
});
