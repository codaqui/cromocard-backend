import { describe, expect, it, vi } from 'vitest';

import { FakePaymentProvider } from '@/providers/payment/fake.payment-provider';
import { InvalidSignatureError, PaymentProviderError } from '@/providers/payment/payment.errors';

import { PaymentsWebhookService } from './payments-webhook.service';

function setup(applied = true) {
  const provider = new FakePaymentProvider();
  const applyAccountUpdate = vi.fn().mockResolvedValue(applied);
  const orders = {
    complete: vi.fn().mockResolvedValue(undefined),
    expire: vi.fn().mockResolvedValue(undefined),
  };
  const service = new PaymentsWebhookService({
    provider,
    connectedAccounts: { applyAccountUpdate },
    orders,
  });
  return { provider, applyAccountUpdate, orders, service };
}

describe('PaymentsWebhookService', () => {
  it.each(['completed', 'expired'] as const)(
    'CA3/CA11: o checkout.session.%s vai para os pedidos',
    async (type) => {
      const { provider, orders, service } = setup();
      const { id: sessionId } = await provider.createCheckoutSession({
        orderId: 'order-1',
        lineItems: [],
        successUrl: 'https://web/ok',
        cancelUrl: 'https://web/cancelado',
        expiresAt: new Date(),
      });
      const { rawBody, signature } = provider.webhookFor(sessionId, type);

      await service.handle(rawBody, signature);

      const handled = type === 'completed' ? orders.complete : orders.expire;
      const other = type === 'completed' ? orders.expire : orders.complete;
      expect(handled).toHaveBeenCalledWith(
        expect.objectContaining({ sessionId, orderId: 'order-1' }),
      );
      expect(other).not.toHaveBeenCalled();
    },
  );

  it('CA4: o account.updated reconsulta a conta e aplica o estado atual', async () => {
    const { provider, applyAccountUpdate, service } = setup();
    const { rawBody, signature } = provider.accountUpdatedWebhook('acct_1', {
      transfersEnabled: true,
    });

    await service.handle(rawBody, signature);

    expect(applyAccountUpdate).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'acct_1', transfersEnabled: true }),
    );
  });

  it('R6: um evento antigo que chega depois do novo aplica o estado atual, sem rebaixar a conta', async () => {
    const { provider, applyAccountUpdate, service } = setup();
    const old = provider.accountUpdatedWebhook('acct_1', { detailsSubmitted: true });
    const recent = provider.accountUpdatedWebhook('acct_1', { transfersEnabled: true });

    await service.handle(recent.rawBody, recent.signature);
    await service.handle(old.rawBody, old.signature);

    const current = expect.objectContaining({ id: 'acct_1', transfersEnabled: true }) as unknown;
    expect(applyAccountUpdate).toHaveBeenNthCalledWith(1, current);
    expect(applyAccountUpdate).toHaveBeenNthCalledWith(2, current);
  });

  it('R6: o mesmo evento entregue duas vezes aplica o mesmo estado', async () => {
    const { provider, applyAccountUpdate, service } = setup();
    const { rawBody, signature } = provider.accountUpdatedWebhook('acct_1', {
      transfersEnabled: true,
    });

    await service.handle(rawBody, signature);
    await service.handle(rawBody, signature);

    expect(applyAccountUpdate).toHaveBeenCalledTimes(2);
    expect(applyAccountUpdate.mock.calls[1]).toEqual(applyAccountUpdate.mock.calls[0]);
  });

  it('account.updated de conta sem vendedor é aceito sem erro', async () => {
    const { provider, service } = setup(false);
    const { rawBody, signature } = provider.accountUpdatedWebhook('acct_ninguem', {});

    await expect(service.handle(rawBody, signature)).resolves.toBeUndefined();
  });

  it('com a Stripe fora do ar na reconsulta, falha para a Stripe reenviar o evento', async () => {
    const { provider, applyAccountUpdate, service } = setup();
    const { rawBody, signature } = provider.accountUpdatedWebhook('acct_1', {});
    provider.getConnectedAccount = () => Promise.reject(new PaymentProviderError());

    await expect(service.handle(rawBody, signature)).rejects.toBeInstanceOf(PaymentProviderError);
    expect(applyAccountUpdate).not.toHaveBeenCalled();
  });

  it('ignora os eventos que ainda não têm tratamento (checkout da CCD072)', async () => {
    const { provider, applyAccountUpdate, service } = setup();
    const { id } = await provider.createCheckoutSession({
      orderId: 'pedido-1',
      lineItems: [],
      successUrl: 'http://x',
      cancelUrl: 'http://y',
      expiresAt: new Date(),
    });
    const { rawBody, signature } = provider.webhookFor(id, 'completed');

    await expect(service.handle(rawBody, signature)).resolves.toBeUndefined();
    expect(applyAccountUpdate).not.toHaveBeenCalled();
  });

  it('CA5: recusa a assinatura inválida sem aplicar nada', async () => {
    const { provider, applyAccountUpdate, service } = setup();
    const { rawBody } = provider.accountUpdatedWebhook('acct_1', { transfersEnabled: true });

    await expect(service.handle(rawBody, 'assinatura-falsa')).rejects.toBeInstanceOf(
      InvalidSignatureError,
    );
    expect(applyAccountUpdate).not.toHaveBeenCalled();
  });
});
