import { describe, expect, it } from 'vitest';

import type { Prisma } from '@/generated/prisma/client';
import { PaymentProviderError } from '@/providers/payment/payment.errors';
import { STRIPE_TIMEOUT_MS } from '@/providers/payment/payment.factory';

import { ordersServiceWith } from './orders.doubles';

const input = {
  listingId: 'listing',
  addressId: 'casa',
  shippingServiceId: '2',
  cpf: '529.982.247-25',
};

describe('OrdersService.create', () => {
  it('CA2: grava o pedido aguardando pagamento com carta + frete, o pagamento com a sessão e reserva a carta', async () => {
    const { service, store, provider } = ordersServiceWith();

    const { order, checkoutUrl } = await service.create('buyer', input);

    const [stored] = store.state.orders;
    expect(order).toMatchObject({
      code: 1,
      status: 'AWAITING_PAYMENT',
      cardName: 'Lionel Messi',
      totalAmount: '1788.40',
    });
    expect(stored).toMatchObject({
      shippingMethod: 'Correios SEDEX',
      shippingService: '2',
      sellerId: 'seller',
      shippingAddressId: 'casa',
    });
    expect(String(stored?.shippingAmount as Prisma.Decimal)).toBe('38.4');
    const sessionId = store.state.payments[0]?.gatewayReference ?? '';
    expect(sessionId).toMatch(/^cs_fake_/);
    expect(store.state.stock).toBe(0);
    expect(checkoutUrl).toBe(`https://web/pedidos/${order.id}/pagamento?retorno=sucesso`);
    expect(provider.sessionById(sessionId)).toMatchObject({
      orderId: order.id,
      cancelUrl: `https://web/pedidos/${order.id}/pagamento?retorno=cancelado`,
      expiresAt: new Date('2026-11-28T15:30:00Z'),
      lineItems: [
        { name: 'Lionel Messi', amountInCents: 175000, quantity: 1 },
        { name: 'Frete Correios SEDEX', amountInCents: 3840, quantity: 1 },
      ],
    });
  });

  it('a transação do pedido dura mais que a chamada à Stripe com a nova tentativa, para não ser desfeita no meio', async () => {
    const { service, store } = ordersServiceWith();

    await service.create('buyer', input);

    expect(store.transactionTimeouts[0]).toBeGreaterThan(STRIPE_TIMEOUT_MS * 2);
  });

  it('CA5: sem CPF no cadastro e sem informar, recusa no campo cpf e nada é gravado', async () => {
    const { service, store } = ordersServiceWith();

    await expect(service.create('buyer', { ...input, cpf: undefined })).rejects.toMatchObject({
      statusCode: 400,
      details: [{ field: 'cpf', message: 'Informe o CPF.' }],
    });
    expect(store.state.orders).toHaveLength(0);
  });

  it('CA27: CPF com dígitos errados responde "CPF inválido." e nada é gravado', async () => {
    const { service, store } = ordersServiceWith();

    await expect(
      service.create('buyer', { ...input, cpf: '529.982.247-26' }),
    ).rejects.toMatchObject({
      details: [{ field: 'cpf', message: 'CPF inválido.' }],
    });
    expect([store.state.orders.length, store.state.stock]).toEqual([0, 1]);
  });

  it('CA5: o CPF informado fica gravado só com os dígitos', async () => {
    const { service, store } = ordersServiceWith();

    await service.create('buyer', input);

    expect(store.state.cpf).toBe('52998224725');
  });

  it('CA5: quem já tem CPF não precisa informar e o cadastro não muda', async () => {
    const { service, store } = ordersServiceWith({ cpf: '94670928244' });

    await service.create('buyer', { ...input, cpf: undefined });

    expect(store.state.cpf).toBe('94670928244');
  });

  it('CA27: CPF de outra conta responde 409 CPF_TAKEN e desfaz tudo', async () => {
    const { service, store } = ordersServiceWith({ takenCpfs: ['52998224725'] });

    await expect(service.create('buyer', input)).rejects.toMatchObject({
      statusCode: 409,
      code: 'CPF_TAKEN',
    });
    expect([store.state.orders.length, store.state.cpf]).toEqual([0, null]);
  });

  it('R10: outra falha ao gravar o CPF sobe como está, sem virar CPF_TAKEN, e nada é gravado', async () => {
    const { service, store } = ordersServiceWith();
    const failure = new Error('conexão com o banco caiu');
    store.saveCpf = () => Promise.reject(failure);

    await expect(service.create('buyer', input)).rejects.toBe(failure);
    expect(store.state.orders).toHaveLength(0);
  });

  it('CA9: a carta que esgotou antes do pagamento responde LISTING_UNAVAILABLE e não grava pedido nem CPF', async () => {
    const { service, store } = ordersServiceWith({ stock: 0 });

    await expect(service.create('buyer', input)).rejects.toMatchObject({
      code: 'LISTING_UNAVAILABLE',
    });
    expect([store.state.orders.length, store.state.cpf]).toEqual([0, null]);
  });

  it('CA2: se a Stripe falha, o pedido, o pagamento e a reserva são desfeitos', async () => {
    const failing = { createCheckoutSession: () => Promise.reject(new PaymentProviderError()) };
    const { service, store } = ordersServiceWith({ gateway: failing });

    await expect(service.create('buyer', input)).rejects.toMatchObject({
      statusCode: 502,
      code: 'PAYMENT_PROVIDER_ERROR',
    });
    expect(store.state).toMatchObject({ orders: [], payments: [], stock: 1, cpf: null });
  });

  it('CA14: avisa a sessão aberta só depois de gravar o pedido', async () => {
    const opened: string[] = [];
    const { service } = ordersServiceWith({ onSessionOpened: (id) => opened.push(id) });
    const failing = ordersServiceWith({ stock: 0, onSessionOpened: (id) => opened.push(id) });

    await service.create('buyer', input);
    await failing.service.create('buyer', input).catch(() => undefined);

    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(/^cs_fake_/);
  });

  it('CA10: frete que não existe mais para o endereço responde NO_SHIPPING_AVAILABLE', async () => {
    const { service } = ordersServiceWith();

    await expect(
      service.create('buyer', { ...input, shippingServiceId: '99' }),
    ).rejects.toMatchObject({
      code: 'NO_SHIPPING_AVAILABLE',
    });
  });
});

describe('OrdersService.findForBuyer', () => {
  it('CA3: o comprador lê o número, a carta e o total do pedido', async () => {
    const { service } = ordersServiceWith();
    const { order } = await service.create('buyer', input);

    await expect(service.findForBuyer(order.id, 'buyer')).resolves.toMatchObject({
      code: 1,
      cardName: 'Lionel Messi',
      totalAmount: '1788.40',
    });
  });

  it('R14: outra pessoa recebe ORDER_NOT_FOUND', async () => {
    const { service } = ordersServiceWith();
    const { order } = await service.create('buyer', input);

    await expect(service.findForBuyer(order.id, 'vendedor')).rejects.toMatchObject({
      code: 'ORDER_NOT_FOUND',
    });
  });
});
