import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CompletedPayment } from './order-payments.service';
import { localPaymentFor, simulateLocalPayment } from './local-payment-simulator';

describe('simulateLocalPayment', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('CA14: no PC, confirma o pagamento da sessão depois do intervalo, sem chamar a Stripe', () => {
    const completed: CompletedPayment[] = [];
    const simulate = simulateLocalPayment(
      { complete: (payment) => Promise.resolve(void completed.push(payment)) },
      { error: vi.fn() },
      3000,
    );

    simulate('cs_fake_1');
    vi.advanceTimersByTime(2999);
    const before = completed.length;
    vi.advanceTimersByTime(1);

    expect(before).toBe(0);
    expect(completed).toEqual([
      { id: 'evt_local_cs_fake_1', sessionId: 'cs_fake_1', chargeId: 'ch_local_cs_fake_1' },
    ]);
  });
});

describe('simulateLocalPayment com falha', () => {
  it('a falha ao confirmar vai para o log e não derruba o processo', async () => {
    vi.useFakeTimers();
    const logged: { details: object; message: string }[] = [];
    const simulate = simulateLocalPayment(
      { complete: () => Promise.reject(new Error('banco fora')) },
      { error: (details, message) => logged.push({ details, message }) },
      10,
    );

    simulate('cs_fake_2');
    await vi.advanceTimersByTimeAsync(10);
    vi.useRealTimers();

    expect(logged).toEqual([
      expect.objectContaining({
        message: 'Simulação de pagamento falhou',
        details: expect.objectContaining({ sessionId: 'cs_fake_2' }) as object,
      }),
    ]);
  });
});

describe('localPaymentFor', () => {
  const completer = { complete: () => Promise.resolve() };

  it.each([
    { PAYMENT_DRIVER: 'fake', NODE_ENV: 'development', simulates: true },
    { PAYMENT_DRIVER: 'fake', NODE_ENV: 'test', simulates: false },
    { PAYMENT_DRIVER: 'stripe', NODE_ENV: 'development', simulates: false },
  ])(
    'CA14: com $PAYMENT_DRIVER em $NODE_ENV, simula o pagamento: $simulates',
    ({ simulates, ...runtime }) => {
      expect(typeof localPaymentFor(runtime, completer, { error: vi.fn() }) === 'function').toBe(
        simulates,
      );
    },
  );
});
