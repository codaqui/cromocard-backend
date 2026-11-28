import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { CompletedPayment } from './order-payments.service';
import { simulateLocalPayment } from './local-payment-simulator';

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
