import type { CompletedPayment } from './order-payments.service';

export const LOCAL_PAYMENT_DELAY_MS = 3000;

export interface PaymentCompleter {
  complete(payment: CompletedPayment): Promise<void>;
}

export interface SimulatorLogger {
  error(details: object, message: string): void;
}

export function simulateLocalPayment(
  completer: PaymentCompleter,
  logger: SimulatorLogger,
  delayMs = LOCAL_PAYMENT_DELAY_MS,
) {
  return (sessionId: string): void => {
    setTimeout(() => {
      completer
        .complete({ id: `evt_local_${sessionId}`, sessionId, chargeId: `ch_local_${sessionId}` })
        .catch((error: unknown) => {
          logger.error({ err: error, sessionId }, 'Simulação de pagamento falhou');
        });
    }, delayMs);
  };
}

export interface PaymentRuntime {
  PAYMENT_DRIVER: string;
  NODE_ENV: string;
}

export function localPaymentFor(
  runtime: PaymentRuntime,
  completer: PaymentCompleter,
  logger: SimulatorLogger,
) {
  const simulates = runtime.PAYMENT_DRIVER === 'fake' && runtime.NODE_ENV === 'development';
  return simulates ? simulateLocalPayment(completer, logger) : undefined;
}
