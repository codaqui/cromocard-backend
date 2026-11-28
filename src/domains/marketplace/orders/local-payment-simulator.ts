import type { CompletedPayment } from './order-payments.service';

export const LOCAL_PAYMENT_DELAY_MS = 3000;

export interface PaymentCompleter {
  complete(payment: CompletedPayment): Promise<void>;
}

export function simulateLocalPayment(
  completer: PaymentCompleter,
  delayMs = LOCAL_PAYMENT_DELAY_MS,
) {
  return (sessionId: string): void => {
    setTimeout(() => {
      void completer.complete({
        id: `evt_local_${sessionId}`,
        sessionId,
        chargeId: `ch_local_${sessionId}`,
      });
    }, delayMs);
  };
}
