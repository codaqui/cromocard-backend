import { describe, expect, it, vi } from 'vitest';

import { Prisma } from '@/generated/prisma/client';
import { OrderStatus, StripeAccountStatus } from '@/generated/prisma/enums';
import { FAKE_REJECTED_TRANSFER_ACCOUNT } from '@/providers/payment/fake.payment-provider';
import { PaymentProviderError } from '@/providers/payment/payment.errors';

import {
  InvalidOrderStatusError,
  OrderNotFoundError,
  PaymentChargeMissingError,
  SellerAccountNotReadyError,
} from './orders.errors';
import {
  NOW,
  paymentReleaseServiceWith,
  releasableOrder,
  SELLER_ORDERS_URL,
  type StoredReleaseOrder,
} from './payment-release.doubles';
import { isReleasePending } from './order-release';
import { RELEASE_TRANSACTION_TIMEOUT_MS } from './payment-release.service';

const DAY = 24 * 60 * 60 * 1000;
const deliveredDaysAgo = (days: number) => new Date(NOW.getTime() - days * DAY);
const withPlainSpaces = (text = '') => text.replaceAll(' ', ' ');
const notReadySeller = (changes: Partial<StoredReleaseOrder['seller']>) => ({
  ...releasableOrder().seller,
  ...changes,
});

describe('PaymentReleaseService.release', () => {
  it('CA4: transfere ao vendedor a carta menos 5%, com a cobrança de origem, e conclui o pedido', async () => {
    const { service, repository, payments } = paymentReleaseServiceWith();

    await service.release('messi');

    expect(payments.transferOf('messi')).toMatchObject({
      amountInCents: 166250,
      destinationAccountId: 'acct_fake_tiago',
      sourceChargeId: 'ch_fake_messi',
    });
    expect(repository.find('messi')).toMatchObject({
      status: OrderStatus.COMPLETED,
      platformFee: '87.50',
      stripeTransferId: payments.transferOf('messi')?.id,
      releasedAt: NOW,
      releaseFailedAt: null,
    });
  });

  it('CA4: avisa o vendedor com a carta, o valor, a taxa, o líquido e o link dos pedidos', async () => {
    const { service, mail } = paymentReleaseServiceWith();

    await service.release('messi');

    expect(mail.sent.map(({ to, subject }) => [to, subject])).toEqual([
      ['tiago@cromocard.dev', 'Pagamento liberado — pedido #PED-00001'],
    ]);
    const text = withPlainSpaces(mail.sent[0]?.text);
    expect(text).toContain('Lionel Messi');
    expect(text).toContain('Valor da carta: R$ 1.750,00');
    expect(text).toContain('Taxa da CromoCard (5%): R$ 87,50');
    expect(text).toContain('Você recebe: R$ 1.662,50');
    expect(text).toContain(SELLER_ORDERS_URL);
  });

  it('CA5: com a carta de R$ 10,99, a taxa é R$ 0,54 e o vendedor recebe R$ 10,45', async () => {
    const { service, repository, payments } = paymentReleaseServiceWith([
      releasableOrder({ itemsAmount: new Prisma.Decimal('10.99') }),
    ]);

    await service.release('messi');

    expect(payments.transferOf('messi')?.amountInCents).toBe(1045);
    expect(repository.find('messi')?.platformFee).toBe('0.54');
  });

  it('R26: chama a Stripe dentro da trava, com o tempo-limite de 3 × STRIPE_TIMEOUT_MS', async () => {
    const { service, repository } = paymentReleaseServiceWith();

    await service.release('messi');

    expect(repository.timeouts).toEqual([RELEASE_TRANSACTION_TIMEOUT_MS]);
    expect(RELEASE_TRANSACTION_TIMEOUT_MS).toBe(30_000);
  });

  it('CA9: a recusa da Stripe mantém o pedido entregue, sem transferência, com a falha registrada', async () => {
    const { service, repository, mail, logger } = paymentReleaseServiceWith([
      releasableOrder({
        seller: notReadySeller({ stripeAccountId: FAKE_REJECTED_TRANSFER_ACCOUNT }),
      }),
    ]);

    await expect(service.release('messi')).rejects.toBeInstanceOf(PaymentProviderError);

    const order = repository.find('messi');
    expect(order).toMatchObject({
      status: OrderStatus.DELIVERED,
      stripeTransferId: null,
      releaseFailedAt: NOW,
    });
    expect(isReleasePending(order as StoredReleaseOrder)).toBe(true);
    expect(mail.sent).toEqual([]);
    expect(logger.entries.at(-1)).toMatchObject({
      level: 'error',
      details: { orderId: 'messi', outcome: 'failed' },
    });
  });

  it.each([
    [
      'a conta do vendedor sem READY',
      { seller: notReadySeller({ stripeAccountStatus: StripeAccountStatus.VERIFYING }) },
      SellerAccountNotReadyError,
    ],
    [
      'o vendedor sem conta conectada',
      { seller: notReadySeller({ stripeAccountId: null, stripeAccountStatus: null }) },
      SellerAccountNotReadyError,
    ],
    ['o pagamento sem charge_id', { payment: { chargeId: null } }, PaymentChargeMissingError],
    ['o pedido sem pagamento', { payment: null }, PaymentChargeMissingError],
  ])(
    'CA21: com %s, não chama a Stripe e grava a falha',
    async (_case, overrides: Partial<StoredReleaseOrder>, expected) => {
      const { service, repository, payments } = paymentReleaseServiceWith([
        releasableOrder(overrides),
      ]);

      await expect(service.release('messi')).rejects.toBeInstanceOf(expected);

      expect(payments.transfers).toEqual([]);
      expect(repository.find('messi')).toMatchObject({
        status: OrderStatus.DELIVERED,
        releaseFailedAt: NOW,
      });
    },
  );

  it.each([OrderStatus.SHIPPED, OrderStatus.COMPLETED, OrderStatus.CANCELED, OrderStatus.PAID])(
    'CA8 e CA10: o pedido %s responde INVALID_ORDER_STATUS e não cria transferência',
    async (status) => {
      const { service, repository, payments } = paymentReleaseServiceWith([
        releasableOrder({ status }),
      ]);

      await expect(service.release('messi')).rejects.toBeInstanceOf(InvalidOrderStatusError);

      expect(payments.transfers).toEqual([]);
      expect(repository.find('messi')).toMatchObject({ status, releaseFailedAt: null });
    },
  );

  it('R11: o pedido é liberado uma vez só', async () => {
    const { service, payments, mail } = paymentReleaseServiceWith();

    await service.release('messi');
    await expect(service.release('messi')).rejects.toBeInstanceOf(InvalidOrderStatusError);

    expect(payments.transfers).toHaveLength(1);
    expect(mail.sent).toHaveLength(1);
  });

  it('CA18: com problema relatado, a liberação pedida libera como no CA4', async () => {
    const { service, repository } = paymentReleaseServiceWith([
      releasableOrder({ problemReportedAt: new Date('2026-11-21T10:00:00Z') }),
    ]);

    await service.release('messi');

    expect(repository.find('messi')?.status).toBe(OrderStatus.COMPLETED);
  });

  it('responde ORDER_NOT_FOUND ao pedido que não existe', async () => {
    const { service } = paymentReleaseServiceWith();

    await expect(service.release('outro')).rejects.toBeInstanceOf(OrderNotFoundError);
  });

  it('um erro inesperado do provider desfaz a transação, sem registrar a falha do repasse', async () => {
    const { service, repository, payments } = paymentReleaseServiceWith();
    const unexpected = new TypeError('bug');
    vi.spyOn(payments, 'createTransfer').mockRejectedValue(unexpected);

    await expect(service.release('messi')).rejects.toBe(unexpected);

    expect(repository.find('messi')).toMatchObject({
      status: OrderStatus.DELIVERED,
      releaseFailedAt: null,
    });
  });

  it('a falha no e-mail ao vendedor vai para o log e não desfaz a liberação', async () => {
    const { service, repository, mail, logger } = paymentReleaseServiceWith();
    vi.spyOn(mail, 'send').mockRejectedValue(new Error('SMTP fora do ar'));

    await service.release('messi');
    await vi.waitFor(() =>
      expect(logger.entries.some(({ level }) => level === 'error')).toBe(true),
    );

    expect(repository.find('messi')?.status).toBe(OrderStatus.COMPLETED);
  });

  it('CA26: duas liberações simultâneas criam uma transferência só, e a segunda recebe 422', async () => {
    const { service, repository, payments, mail } = paymentReleaseServiceWith();

    const results = await Promise.allSettled([service.release('messi'), service.release('messi')]);

    expect(results.map(({ status }) => status)).toEqual(['fulfilled', 'rejected']);
    expect((results[1] as PromiseRejectedResult).reason).toBeInstanceOf(InvalidOrderStatusError);
    expect(payments.transfers).toHaveLength(1);
    expect(mail.sent).toHaveLength(1);
    expect(repository.find('messi')?.status).toBe(OrderStatus.COMPLETED);
  });
});

describe('PaymentReleaseService.release com o gancho onReleased (CCD111)', () => {
  it('CCD111 CA6: chama o gancho dentro da transação, depois de gravar o COMPLETED, com a transferência e os valores', async () => {
    const { service, repository, payments } = paymentReleaseServiceWith();
    const seen: unknown[] = [];

    await service.release('messi', {
      onReleased: (_tx, released) => {
        seen.push({ released, status: repository.find('messi')?.status });
        return Promise.resolve();
      },
    });

    expect(seen).toEqual([
      {
        released: {
          orderId: 'messi',
          transferId: payments.transferOf('messi')?.id,
          platformFee: '87.50',
          netAmount: '1662.50',
        },
        status: OrderStatus.COMPLETED,
      },
    ]);
  });

  it('CCD111 R11: a falha do gancho desfaz a liberação e não avisa o vendedor', async () => {
    const { service, repository, mail } = paymentReleaseServiceWith();

    await expect(
      service.release('messi', { onReleased: () => Promise.reject(new Error('auditoria caiu')) }),
    ).rejects.toThrow('auditoria caiu');

    expect(repository.find('messi')).toMatchObject({
      status: OrderStatus.DELIVERED,
      stripeTransferId: null,
    });
    expect(mail.sent).toEqual([]);
  });

  it('CCD111 CA26 e CA27: sem liberar, o gancho não é chamado', async () => {
    const { service } = paymentReleaseServiceWith([
      releasableOrder({
        seller: notReadySeller({ stripeAccountStatus: StripeAccountStatus.PENDING }),
      }),
    ]);
    const onReleased = vi.fn(() => Promise.resolve());

    await expect(service.release('messi', { onReleased })).rejects.toBeInstanceOf(
      SellerAccountNotReadyError,
    );
    expect(onReleased).not.toHaveBeenCalled();
  });
});

describe('PaymentReleaseService.releaseDue', () => {
  it('CA7: libera o entregue há 7 dias e deixa o de 6 dias', async () => {
    const { service, repository } = paymentReleaseServiceWith([
      releasableOrder({ id: 'vencido', deliveredAt: deliveredDaysAgo(7) }),
      releasableOrder({ id: 'no-prazo', deliveredAt: deliveredDaysAgo(6) }),
    ]);

    const summary = await service.releaseDue();

    expect(summary).toEqual({ released: 1, failed: 0, skipped: 0 });
    expect(repository.find('vencido')?.status).toBe(OrderStatus.COMPLETED);
    expect(repository.find('no-prazo')?.status).toBe(OrderStatus.DELIVERED);
  });

  it('CA7 e CA18: com problema relatado, não libera mesmo com o prazo vencido', async () => {
    const { service, repository } = paymentReleaseServiceWith([
      releasableOrder({ deliveredAt: deliveredDaysAgo(30), problemReportedAt: NOW }),
    ]);

    expect(await service.releaseDue()).toEqual({ released: 0, failed: 0, skipped: 0 });
    expect(repository.find('messi')?.status).toBe(OrderStatus.DELIVERED);
  });

  it('CA9: tenta de novo a falha registrada antes do prazo e volta release_failed_at a nulo', async () => {
    const { service, repository } = paymentReleaseServiceWith([
      releasableOrder({ deliveredAt: deliveredDaysAgo(1), releaseFailedAt: deliveredDaysAgo(1) }),
    ]);

    expect(await service.releaseDue()).toEqual({ released: 1, failed: 0, skipped: 0 });
    expect(repository.find('messi')).toMatchObject({
      status: OrderStatus.COMPLETED,
      releaseFailedAt: null,
    });
  });

  it('CA21: libera depois que a conta do vendedor fica pronta', async () => {
    const { service, repository } = paymentReleaseServiceWith([
      releasableOrder({
        seller: notReadySeller({ stripeAccountStatus: StripeAccountStatus.PENDING }),
      }),
    ]);
    await expect(service.release('messi')).rejects.toBeInstanceOf(SellerAccountNotReadyError);

    Object.assign(repository.find('messi') ?? {}, { seller: notReadySeller({}) });
    const summary = await service.releaseDue();

    expect(summary.released).toBe(1);
    expect(repository.find('messi')?.status).toBe(OrderStatus.COMPLETED);
  });

  it('pula sem erro o pedido que recebeu um relato entre a busca e a trava', async () => {
    const { service, repository, payments } = paymentReleaseServiceWith([
      releasableOrder({ deliveredAt: deliveredDaysAgo(8), problemReportedAt: NOW }),
    ]);
    vi.spyOn(repository, 'findDueIds').mockResolvedValue(['messi', 'apagado']);

    expect(await service.releaseDue()).toEqual({ released: 0, failed: 0, skipped: 2 });
    expect(payments.transfers).toEqual([]);
  });

  it('o erro de um pedido não para os outros, e o log conta cada resultado', async () => {
    const { service, repository, logger } = paymentReleaseServiceWith([
      releasableOrder({
        id: 'recusado',
        deliveredAt: deliveredDaysAgo(9),
        seller: notReadySeller({ stripeAccountId: FAKE_REJECTED_TRANSFER_ACCOUNT }),
      }),
      releasableOrder({ id: 'banco-caiu', deliveredAt: deliveredDaysAgo(8) }),
      releasableOrder({ id: 'ok', deliveredAt: deliveredDaysAgo(7) }),
    ]);
    const lock = repository.lockForRelease.bind(repository);
    vi.spyOn(repository, 'lockForRelease').mockImplementation((tx, orderId) =>
      orderId === 'banco-caiu' ? Promise.reject(new Error('conexão perdida')) : lock(tx, orderId),
    );

    const summary = await service.releaseDue();

    expect(summary).toEqual({ released: 1, failed: 2, skipped: 0 });
    expect(repository.find('ok')?.status).toBe(OrderStatus.COMPLETED);
    expect(repository.find('recusado')?.releaseFailedAt).toEqual(NOW);
    expect(logger.entries.map(({ details }) => details)).toEqual([
      expect.objectContaining({ orderId: 'recusado', outcome: 'failed' }),
      expect.objectContaining({ orderId: 'banco-caiu', outcome: 'failed' }),
      expect.objectContaining({ orderId: 'ok', outcome: 'released' }),
    ]);
  });

  it('CA26: a confirmação e o job ao mesmo tempo criam uma transferência só', async () => {
    const { service, repository, payments } = paymentReleaseServiceWith([
      releasableOrder({ deliveredAt: deliveredDaysAgo(7) }),
    ]);

    const [confirmation, job] = await Promise.allSettled([
      service.release('messi'),
      service.releaseDue(),
    ]);

    expect(confirmation.status).toBe('fulfilled');
    expect(job).toEqual({ status: 'fulfilled', value: { released: 0, failed: 0, skipped: 1 } });
    expect(payments.transfers).toHaveLength(1);
    expect(repository.find('messi')?.status).toBe(OrderStatus.COMPLETED);
  });
});
